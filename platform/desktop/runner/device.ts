/**
 * This computer's runner (`device-run.md` §2, `device-egress.md` §7, `device-shell.md`): what
 * the link's frames ask of the device, and its answers. It runs in the desktop app's utility
 * process (`main.ts`), handed the device's key by message, never in an environment or an
 * argument, so the key is in no CLI's process, environment or files.
 *
 * - **`signin-check`**, sent at each attach: answered once with the report (`POST
 *   DEVICE_REPORT_PATH`, the key its bearer): the check's epoch, the device's capacity, each
 *   signing engine's sign-in here (status only), its live runs with their lease epochs, and
 *   what runs it takes (the engines installed here, the runs' hooks, and whether it keeps
 *   each run to its own paths, `confined`: none where it can't, `confine.ts`).
 *   A report the doors could not take is sent again, its wait doubling to a heartbeat, while
 *   that check is the latest; any refusal is the end of that check (a newer one answers).
 * - **`launch`**: the start run here (`DeviceRun`), once, kept to its own paths and the
 *   folders the owner granted this computer's runs as it is launched (`folders`); the same
 *   start sent again is the same run. **`cancel`**: the run stopped, its end posted.
 * - **Stop** (`stop`), its host's at a quit, or the system's SIGTERM: each live run told
 *   TinyAssets quit here, then ended through its own end, no launch taken meanwhile, then the
 *   runner's exit (`stop.ts`), bounded by its host (`END_MS`).
 * - **Reattach** (a fresh link, so a fresh check, since each check is answered once): when the
 *   runner starts (its host opens the link afresh for it), when its capacity is set, and when
 *   an engine's sign-in or install here changes, which it reads again at each run's end, at
 *   each install's end, and at each sign-in's and sign-out's end.
 * - **Install**, the owner's, from the app's window: an engine's CLI installed here by its
 *   record's lock (`installEngine`), its progress told as it goes (`engines`). An install
 *   an update cut short left aside is put back as the runner opens (`putBack`).
 * - **Sign-in and sign-out**, the owner's, from the app's window: an engine's vendor sign-in
 *   or sign-out (`signin.ts`), one of either at a time, each of its reports told as it goes.
 * - **Away.** While the link is down every run's posts are held, and posted at the reattach.
 * - **How many runs are live here**, told to its host at each launch and each end (`live`).
 * - **Every call to the doors** goes by `fetch`, the app's own network: the report, each
 *   run's posts and sync (the key and the run's secret put on, `send`), and the forwarder's;
 *   and so does an install's fetch from its record's registry.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { RUNS_CEILING } from "../../contract/src/control.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import {
  npmInstalled, served, servedRecord, type SignsIn, signsIn,
} from "../../sources/src/served.ts";
import {
  DEVICE_REPORT_PATH, type DeviceReport, type InstallState, LINK_VERSION, type ReportedRun,
} from "../../contract/src/device.ts";
import { DEVICE_HEADER, RUN_HEADER } from "../../contract/src/egress.ts";
import { QUIT_FRAME } from "../../contract/src/run-events.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { HEARTBEAT_MS } from "../../contract/src/limits.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import { Forwarder } from "../../sandbox/runner/core/forwarder.ts";
import { installEngine, type Progress, putBack } from "../../sandbox/runner/core/install.ts";
import { installedAt } from "../../sandbox/runner/core/layout.ts";
import type { Fetch, Send } from "../../sandbox/runner/core/send.ts";
import { runnerPath } from "../install/env.ts";

import type { Confinement } from "./confine.ts";
import { type DeviceLayout, deviceSystem } from "./layout.ts";
import {
  DeviceRun, type HookProgram, reclaimHomes, runSecret, Writing,
} from "./run.ts";
import { Serial } from "./serial.ts";
import { launchStart } from "./start.ts";
import { type Signing, signIn, type SigninReport, signOut, signsInHere } from "./signin.ts";
import {
  installed, policyTier, type Signin, signins, type Statuses, statusesOnce,
} from "./signins.ts";

/** A frame down the link, as the app's link hands it (`app/link.ts` `Frame`). */
export interface Frame {
  readonly v: number;
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * An engine this computer installs, as the app's window shows it: installed as its record pins
 * it now, another version installed, none, being installed (`done` of `of` packages), or its
 * last install failed (`said`, why); and whether it is signed in here, as the runner last read
 * it (null for one whose vendor sign-in is not made on a device).
 */
export type EngineRow = { readonly engine: string; readonly name: string;
                          readonly version: string; readonly signed_in: boolean | null } & (
  | { readonly state: "installed" | "outdated" | "missing" }
  | { readonly state: "installing"; readonly done: number; readonly of: number }
  | { readonly state: "failed"; readonly said: string });

/**
 * The owner's asks of an engine's sign-in here, from the app's window: a sign-in or sign-out,
 * a code pasted for the sign-in going, or its cancel. The protected install's helper relays
 * these alone, down the pipe to the asking user's own runner (`helper.ts`, `relay.ts`).
 */
export type SigninAsk =
  | { readonly type: "login" | "logout"; readonly engine: string }
  | { readonly type: "code"; readonly engine: string; readonly code: string }
  | { readonly type: "cancel-login" };

/**
 * What the owner asks of this runner from the app's window, by its host (`runner-host.ts`
 * `askRunner`, `main.ts`): an engine's install, or its sign-in's asks.
 */
export type Ask = { readonly type: "install"; readonly engine: string } | SigninAsk;

/**
 * What the runner tells its host of the owner's asks (`ask`): each engine as the window shows
 * it, and each report of a sign-in or sign-out.
 */
export type Told =
  | { readonly type: "engines"; readonly engines: EngineRow[] }
  | ({ readonly type: "signin" } & SigninReport);

/** What the runner is handed by its host. */
export interface DeviceOptions {
  readonly layout: DeviceLayout;
  /** The device's key (`ta_key_<id>_<secret>`), by message from the app's keychain. */
  readonly key: string;
  readonly fetch: Fetch;
  /** Opens the link afresh, so the object asks a fresh `signin-check`. */
  readonly reattach: () => void;
  /**
   * Told how many runs are live here at each launch and each end, so its host keeps this
   * computer awake while one is (`app/awake.ts`), and asks before a quit stops one.
   */
  readonly live: (count: number) => void;
  /**
   * The owner's own runs at once here, as its host hands it at the open (`runsAtOnce`, which
   * the app and the helper hold it to); null, off: the platform's ceiling.
   */
  readonly capacity: number | null;
  /** The hook program it carries, which its runs' hooks start (`hook-entry.ts`). */
  readonly program: HookProgram;
  /**
   * Where the protected install stands, as its host proved it before this start
   * (`install/proof.ts`): only `proven` names any engine's tier (`device-root-install.md` §6).
   */
  readonly install: InstallState;
  /**
   * This computer's confinement, as its host proved it at this start (`confine.ts`
   * `confinement`): each run, sign-in and status check kept to its own paths, or, where it
   * can't be, no run taken, and its report saying why.
   */
  readonly confinement: Confinement;
  /**
   * The folders the owner granted this computer's runs, as its host hands them at the open
   * (`grantedFolders`, which the app and the helper hold them to); none, empty.
   */
  readonly folders: readonly string[];
}

export class DeviceRunner {
  readonly #o: DeviceOptions;
  readonly #forwarder: Forwarder;
  readonly #runs = new Map<string, DeviceRun>();
  /** Each live run's end, by id, which a stop awaits. */
  readonly #ends = new Map<string, Promise<unknown>>();
  /** The stop under way, once asked: no launch is taken from then on. */
  #stopping: Promise<void> | null = null;
  readonly #serial = new Serial();
  readonly #writing = new Writing();
  #capacity: number;
  #folders: readonly string[];
  /** The sign-ins and installs the last report named, to tell a change from none. */
  #reported: { readonly signins: readonly Signin[]; readonly installed: readonly string[] }
    | null = null;
  /** The latest check's epoch: an older one's report is no longer sent. */
  #check = -1;
  /** Each engine being installed here, and how far. */
  readonly #installing = new Map<string, Progress>();
  /** Why each engine's last install here failed, until it is installed again. */
  readonly #failed = new Map<string, string>();
  /** The sign-ins as last read here, which the window shows. */
  #signins: readonly Signin[] = [];
  /** The sign-in or sign-out going here, the owner's, if one is: one at a time (`#hold`). */
  #signing: Signing | null = null;
  #up = false;

  private constructor(o: DeviceOptions, forwarder: Forwarder) {
    this.#o = o;
    this.#forwarder = forwarder;
    this.#capacity = o.capacity ?? RUNS_CEILING;
    this.#folders = o.folders;
  }

  static async open(o: DeviceOptions): Promise<DeviceRunner> {
    // Before it takes any run (so none is live): the key runs' homes a stopped runner left,
    // kept back, and each install an update cut short between its renames left aside.
    await reclaimHomes(o.layout, []);
    for (const rec of served().values()) {
      if (npmInstalled(rec)) {
        putBack(o.layout.engines, rec);
      }
    }
    let runner: DeviceRunner | null = null;
    const forwarder = await Forwarder.open(o.layout.doorsPort, { [DEVICE_HEADER]: o.key },
                                           o.fetch, (run) => runner!.#runs.has(run));
    runner = new DeviceRunner(o, forwarder);
    runner.#signins = await signins(o.layout, runner.#statuses());
    return runner;
  }

  /** The runs live here, by id. */
  get runs(): ReadonlyMap<string, DeviceRun> {
    return this.#runs;
  }

  /** The owner's runs at once set here (as `DeviceOptions.capacity`), said by a fresh check. */
  set capacity(capacity: number | null) {
    this.#capacity = capacity ?? RUNS_CEILING;
    this.#o.reattach();
  }

  /**
   * The folders the owner granted set here (as `DeviceOptions.folders`): each run launched from
   * now takes them, and a live run keeps those it started with, since its profile is fixed at
   * its start. Nothing is reported: the doors never learn them.
   */
  set folders(folders: readonly string[]) {
    this.#folders = folders;
  }

  /** Whether the link is up: every run's posts held while it is down, and sent once up. */
  link(up: boolean): void {
    this.#up = up;
    for (const run of this.#runs.values()) {
      run.away = !up;
    }
  }

  /** One frame down the link. */
  async frame(frame: Frame): Promise<void> {
    if (frame.v !== LINK_VERSION) {
      return;
    }
    if (frame.type === "attached") {
      this.link(true);
    } else if (frame.type === "signin-check" && typeof frame["epoch"] === "number") {
      await this.#answer(frame["epoch"]);
    } else if (frame.type === "launch") {
      const start = launchStart(frame["start"]);
      if (start === null) {
        console.error("a launch down the link is no run this computer may run");
        return;
      }
      this.#launch(start);
    } else if (frame.type === "cancel" && typeof frame["run"] === "string") {
      this.#runs.get(frame["run"])?.cancel();
    }
  }

  /** Each engine's status check here, each run once, kept as this computer keeps them. */
  #statuses(): Statuses {
    return statusesOnce(this.#o.layout, this.#o.confinement);
  }

  /** The sign-ins and installs read again (one changed here): a change reattaches. */
  async signinsChanged(): Promise<void> {
    const now = { signins: await signins(this.#o.layout, this.#statuses()),
                  installed: installed(this.#o.layout) };
    this.#signins = now.signins;
    if (this.#reported !== null && JSON.stringify(now) !== JSON.stringify(this.#reported)) {
      this.#o.reattach();
    }
  }

  /** Each engine this computer installs (a record npm installs), in the records' order. */
  engines(): EngineRow[] {
    const root = this.#o.layout.engines;
    return [...served().values()].filter(npmInstalled).map((rec): EngineRow => {
      const row = { engine: rec.id, name: rec.display_name, version: rec.cli.install.version,
                    signed_in: !signsIn(rec) || !signsInHere(rec) ? null
                      : this.#signins.some((each) => each.engine === rec.id && each.signed_in) };
      const progress = this.#installing.get(rec.id);
      const said = this.#failed.get(rec.id);
      return progress !== undefined ? { ...row, state: "installing", ...progress }
        : said !== undefined ? { ...row, state: "failed", said }
          : { ...row, state: installedAt(root, rec) ? "installed"
                : existsSync(join(root, rec.id)) ? "outdated" : "missing" };
    });
  }

  /**
   * The owner's ask, `tell` told each engine's row at each step of an install and at a
   * sign-in's or sign-out's end, and each report of a sign-in or sign-out as it goes. A throw
   * in a sign-in or sign-out is said in the log, never left unhandled.
   */
  ask(ask: Ask, tell: (told: Told) => void): void {
    const engines = () => tell({ type: "engines", engines: this.engines() });
    const signin = (report: SigninReport) => tell({ type: "signin", ...report });
    if (ask.type === "install") {
      void this.install(ask.engine, engines);
    } else if (ask.type === "login") {
      void this.login(ask.engine, signin).catch((error: unknown) =>
        console.error("a sign-in here failed", error)).then(engines);
    } else if (ask.type === "code") {
      this.code(ask.engine, ask.code);
    } else if (ask.type === "cancel-login") {
      this.cancelLogin();
    } else {
      void this.logout(ask.engine, signin).catch((error: unknown) =>
        console.error("a sign-out here failed", error)).then(engines);
    }
  }

  /**
   * `engine`'s CLI installed here by its record's lock, `changed` told at each step (`engines`
   * then says how far), then the installs read again, so a change reattaches and the next
   * report names it. One being installed is not started again, and one a live run here runs
   * is not replaced under it.
   */
  async install(engine: string, changed: () => void): Promise<void> {
    const rec = servedRecord(engine);
    if (rec === undefined || !npmInstalled(rec)) {
      console.error(`${JSON.stringify(engine)} is no engine this computer installs`);
      return;
    }
    if (this.#installing.has(engine)) {
      return;
    }
    if ([...this.#runs.values()].some((run) => run.start.engine === engine)) {
      this.#failed.set(engine, `A run of ${rec.display_name} is going here now: install it ` +
                               "again once that run ends.");
      changed();
      return;
    }
    this.#failed.delete(engine);
    this.#installing.set(engine, { done: 0, of: 0 });
    changed();
    try {
      await installEngine({
        engines: this.#o.layout.engines, record: rec, lock: LOCKS[engine], fetch: this.#o.fetch,
        // As this runner runs it: as the user, on the PATH its starter gives it.
        runs: { uid: process.getuid!(), gid: process.getgid!(),
                path: runnerPath(this.#o.layout.node[0]!) },
        progress: (progress) => {
          this.#installing.set(engine, progress);
          changed();
        } });
    } catch (error) {
      this.#failed.set(engine, error instanceof Error ? error.message : String(error));
      console.error(`${engine} was not installed here`, error);
    } finally {
      this.#installing.delete(engine);
    }
    await this.signinsChanged();
    changed();
  }

  /**
   * The owner's sign-in of `engine` here, by its vendor's own login, `told` each of its
   * reports: in the one slot a sign-in or a sign-out holds here (`#hold`).
   */
  async login(engine: string, told: (report: SigninReport) => void): Promise<void> {
    await this.#hold(engine, told,
                     (rec) => signIn(this.#o.layout, this.#o.confinement, rec, told));
  }

  /** A code the owner pasted for the sign-in of `engine` going here, to its CLI alone. */
  code(engine: string, pasted: string): void {
    if (this.#signing?.engine === engine) {
      this.#signing.code(pasted);
    }
  }

  /** The sign-in or sign-out going here stopped, the owner's cancel. */
  cancelLogin(): void {
    this.#signing?.cancel();
  }

  /** The owner's sign-out of `engine` here, as `login`, in the same slot. */
  async logout(engine: string, told: (report: SigninReport) => void): Promise<void> {
    await this.#hold(engine, told,
                     (rec) => signOut(this.#o.layout, this.#o.confinement, rec, told));
  }

  /**
   * `engine`'s sign-in or sign-out, `start`ed only when the owner may make one here now
   * (`#signer`), and held in the one slot (`#signing`) until it ends, so a second one, of
   * either kind, is refused meanwhile. At its end the sign-ins are read again, so a change
   * reattaches and the next report names it, and then its end is `told`.
   */
  async #hold(engine: string, told: (report: SigninReport) => void,
              start: (rec: SignsIn) => Signing): Promise<void> {
    const rec = this.#signer(engine);
    if (rec === null) {
      return;
    }
    const signing = start(rec);
    this.#signing = signing;
    let end: SigninReport;
    try {
      end = await signing.end;
    } finally {
      this.#signing = null;
    }
    await this.signinsChanged();
    told(end);
  }

  /**
   * `engine`'s record, when the owner may sign it in or out here now: its sign-in one a device
   * may make, its CLI installed here, and no other sign-in or sign-out going; else null, said
   * why.
   */
  #signer(engine: string): SignsIn | null {
    const rec = servedRecord(engine);
    if (rec === undefined || !signsIn(rec) || !signsInHere(rec)
        || !installedAt(this.#o.layout.engines, rec)) {
      console.error(`${JSON.stringify(engine)} is no engine installed here that signs in here`);
      return null;
    }
    if (this.#signing !== null) {
      console.error(`a sign-in or sign-out of ${this.#signing.engine} is going here now`);
      return null;
    }
    return rec;
  }

  /**
   * Every live run's CLI stopped at once (its group sent SIGTERM, `cancel`), each run's end then
   * its own (`stop`), or none where the process exits at once (its helper gone, `helped.ts`): a
   * CLI that outlives it anyway stays named, and the next runner ends it before its home is kept
   * back (`reclaimHomes`). The sign-in or sign-out going is stopped alike, by its group's SIGTERM
   * alone, since `spawnBounded`'s SIGKILL after it dies with this process: `script` ends at it,
   * and the CLI with the terminal `script` held.
   */
  halt(): void {
    for (const run of this.#runs.values()) {
      run.cancel();
    }
    this.#signing?.cancel();
  }

  /**
   * The runner stopped, its runs ended honestly (`desktop-quit-settles.md`): no launch is taken
   * from here on (the object settles one sent meanwhile by its usual paths); each live run is
   * told that TinyAssets quit (`QUIT_FRAME`, in its next post, which settles it for the quit if
   * its end never comes), then stopped (`halt`), each going on through its own end (its sessions
   * staged, its sync out and its end posted); once every run has ended, the forwarder closed.
   * No clock of its own: its host bounds it (`stop.ts` `END_MS`). Asked again, the same stop.
   */
  stop(): Promise<void> {
    this.#stopping ??= (async () => {
      for (const run of this.#runs.values()) {
        run.outbox.push({ type: QUIT_FRAME });
      }
      this.halt();
      await Promise.all(this.#ends.values());
      await this.#forwarder.close();
    })();
    return this.#stopping;
  }

  #launch(start: StartDoc): void {
    if (this.#runs.has(start.run) || this.#stopping !== null) {
      return;
    }
    const secret = runSecret(start);
    const key = this.#o.key;
    const send: Send = (url, init) =>
      this.#o.fetch(url, { ...init, headers: { ...init.headers, [DEVICE_HEADER]: key,
                                               [RUN_HEADER]: secret } });
    const run = new DeviceRun(start, { layout: this.#o.layout, send, serial: this.#serial,
                                       writing: this.#writing, doors: this.#forwarder.origin,
                                       live: () => [...this.#runs.values()]
                                         .map((each) => each.start),
                                       program: this.#o.program,
                                       confinement: this.#o.confinement,
                                       folders: this.#folders });
    run.away = !this.#up;
    this.#runs.set(start.run, run);
    this.#o.live(this.#runs.size);
    this.#ends.set(start.run, run.run()
      .catch((error: unknown) => console.error("a run here failed", error))
      .finally(() => {
        this.#runs.delete(start.run);
        this.#ends.delete(start.run);
        this.#o.live(this.#runs.size);
        void this.signinsChanged();
      }));
  }

  /** A check's report, sent until taken or refused, while it is the latest check. */
  async #answer(epoch: number): Promise<void> {
    this.#check = epoch;
    // Each engine's status check run once, read by its sign-in and by its policy tier.
    const status = this.#statuses();
    const found = await signins(this.#o.layout, status);
    const runs: ReportedRun[] = [...this.#runs.values()].map((run) =>
      ({ run_id: run.start.run, epoch: run.start.lease.epoch }));
    // What it takes: the engines installed here, and the runs' hooks, each as its record
    // places them at a device (`device-hooks.md`), which `choose` reads beside this; and
    // none where it can't keep a run to its own paths (`confined`).
    const here = installed(this.#o.layout);
    // A runner its host could not prove started from the protected install names no tier,
    // so the device holds no rule kind (`device-root-install.md` §6).
    const report: DeviceReport = { epoch, capacity: this.#capacity, signins: found, runs,
                                   installed: here, hooks: true,
                                   parent_tier: this.#o.install !== "proven" ? []
                                     : await policyTier(deviceSystem(), status),
                                   install: this.#o.install,
                                   confined: this.#o.confinement.state };
    for (let wait = HEARTBEAT_MS / 20; this.#check === epoch; wait = Math.min(wait * 2,
                                                                                HEARTBEAT_MS)) {
      let status: number;
      try {
        const answer = await this.#o.fetch(`${ORIGIN}${DEVICE_REPORT_PATH}`, {
          method: "POST", body: JSON.stringify(report),
          headers: { "content-type": "application/json",
                     authorization: `Bearer ${this.#o.key}` } });
        await answer.arrayBuffer();
        status = answer.status;
      } catch {
        status = 0;
      }
      if (status === 200) {
        this.#reported = { signins: found, installed: here };
        console.log(`this computer answered its check ${epoch}`);
        return;
      }
      if (status >= 400 && status < 500 && status !== 429) {
        console.error(`the doors refused this computer's report (${status})`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
