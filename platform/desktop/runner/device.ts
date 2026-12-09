/**
 * This computer's runner (`device-run.md` §2, `device-egress.md` §7, `device-shell.md`): what
 * the link's frames ask of the device, and its answers. It runs in the desktop app's utility
 * process (`main.ts`), handed the device's key by message, never in an environment or an
 * argument, so the key is in no CLI's process, environment or files.
 *
 * - **`signin-check`**, sent at each attach: answered once with the report (`POST
 *   DEVICE_REPORT_PATH`, the key its bearer): the check's epoch, the device's capacity, each
 *   signing engine's sign-in here (status only), its live runs with their lease epochs, and
 *   what runs it takes (the engines installed here, and the runs' hooks).
 *   A report the doors could not take is sent again, its wait doubling to a heartbeat, while
 *   that check is the latest; any refusal is the end of that check (a newer one answers).
 * - **`launch`**: the start run here (`DeviceRun`), once; the same start sent again is the
 *   same run. **`cancel`**: the run stopped, its end posted.
 * - **Reattach** (a fresh link, so a fresh check, since each check is answered once): when the
 *   runner starts (its host opens the link afresh for it), when its capacity is set, and when
 *   an engine's sign-in or install here changes, which it reads again at each run's end, at
 *   each install's end, and when its host says a sign-in happened.
 * - **Install**, the owner's, from the app's window: an engine's CLI installed here by its
 *   record's lock (`installEngine`), its progress told as it goes (`engines`).
 * - **Away.** While the link is down every run's posts are held, and posted at the reattach.
 * - **Every call to the doors** goes by `fetch`, the app's own network: the report, each
 *   run's posts and sync (the key and the run's secret put on, `send`), and the forwarder's;
 *   and so does an install's fetch from its record's registry.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

import { RUNS_CEILING } from "../../contract/src/control.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { npmInstalled, served, servedRecord } from "../../sources/src/served.ts";
import {
  DEVICE_REPORT_PATH, type DeviceReport, type InstallState, LINK_VERSION, type ReportedRun,
} from "../../contract/src/device.ts";
import { DEVICE_HEADER, RUN_HEADER } from "../../contract/src/egress.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { HEARTBEAT_MS } from "../../sandbox/runner/core/frames.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import { Forwarder } from "../../sandbox/runner/core/forwarder.ts";
import { installEngine, type Progress } from "../../sandbox/runner/core/install.ts";
import { installedAt } from "../../sandbox/runner/core/layout.ts";
import type { Fetch, Send } from "../../sandbox/runner/core/send.ts";

import { type DeviceLayout, deviceSystem } from "./layout.ts";
import {
  DeviceRun, type HookProgram, reclaimHomes, runSecret, Serial, Writing,
} from "./run.ts";
import { launchStart } from "./start.ts";
import { installed, policyTier, type Signin, signins, statusesOnce } from "./signins.ts";

/** A frame down the link, as the app's link hands it (`app/link.ts` `Frame`). */
export interface Frame {
  readonly v: number;
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * An engine this computer installs, as the app's window shows it: installed as its record pins
 * it now, another version installed, none, being installed (`done` of `of` packages), or its
 * last install failed (`said`, why).
 */
export type EngineRow = { readonly engine: string; readonly name: string;
                          readonly version: string } & (
  | { readonly state: "installed" | "outdated" | "missing" }
  | { readonly state: "installing"; readonly done: number; readonly of: number }
  | { readonly state: "failed"; readonly said: string });

/** What the runner is handed by its host. */
export interface DeviceOptions {
  readonly layout: DeviceLayout;
  /** The device's key (`ta_key_<id>_<secret>`), by message from the app's keychain. */
  readonly key: string;
  readonly fetch: Fetch;
  /** Opens the link afresh, so the object asks a fresh `signin-check`. */
  readonly reattach: () => void;
  /** How many runs at once (the owner's own setting here); off: the platform's ceiling. */
  readonly capacity?: number;
  /** The hook program it carries, which its runs' hooks start (`hook-entry.ts`). */
  readonly program: HookProgram;
  /**
   * Where the protected install stands, as its host proved it before this start
   * (`install/proof.ts`): only `proven` names any engine's tier (`device-root-install.md` §6).
   */
  readonly install: InstallState;
}

export class DeviceRunner {
  readonly #o: DeviceOptions;
  readonly #forwarder: Forwarder;
  readonly #runs = new Map<string, DeviceRun>();
  readonly #serial = new Serial();
  readonly #writing = new Writing();
  #capacity: number;
  /** The sign-ins and installs the last report named, to tell a change from none. */
  #reported: { readonly signins: readonly Signin[]; readonly installed: readonly string[] }
    | null = null;
  /** The latest check's epoch: an older one's report is no longer sent. */
  #check = -1;
  /** Each engine being installed here, and how far. */
  readonly #installing = new Map<string, Progress>();
  /** Why each engine's last install here failed, until it is installed again. */
  readonly #failed = new Map<string, string>();
  #up = false;

  private constructor(o: DeviceOptions, forwarder: Forwarder) {
    this.#o = o;
    this.#forwarder = forwarder;
    this.#capacity = o.capacity ?? RUNS_CEILING;
  }

  static async open(o: DeviceOptions): Promise<DeviceRunner> {
    // Before it takes any run (so none is live): the key runs' homes a stopped runner left,
    // kept back.
    await reclaimHomes(o.layout, () => false);
    let runner: DeviceRunner | null = null;
    const forwarder = await Forwarder.open(o.layout.doorsPort, { [DEVICE_HEADER]: o.key },
                                           o.fetch, (run) => runner!.#runs.has(run));
    runner = new DeviceRunner(o, forwarder);
    return runner;
  }

  /** The runs live here, by id. */
  get runs(): ReadonlyMap<string, DeviceRun> {
    return this.#runs;
  }

  /** The owner's capacity set here: said at once, by a fresh check. */
  set capacity(capacity: number) {
    this.#capacity = Math.max(0, Math.min(RUNS_CEILING, Math.trunc(capacity)));
    this.#o.reattach();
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

  /** The sign-ins and installs read again (one changed here): a change reattaches. */
  async signinsChanged(): Promise<void> {
    const now = { signins: await signins(this.#o.layout), installed: installed(this.#o.layout) };
    if (this.#reported !== null && JSON.stringify(now) !== JSON.stringify(this.#reported)) {
      this.#o.reattach();
    }
  }

  /** Each engine this computer installs (a record npm installs), in the records' order. */
  engines(): EngineRow[] {
    const root = this.#o.layout.engines;
    return [...served().values()].filter(npmInstalled).map((rec): EngineRow => {
      const row = { engine: rec.id, name: rec.display_name, version: rec.cli.install.version };
      const progress = this.#installing.get(rec.id);
      const said = this.#failed.get(rec.id);
      return progress !== undefined ? { ...row, state: "installing", ...progress }
        : said !== undefined ? { ...row, state: "failed", said }
          : { ...row, state: installedAt(root, rec) ? "installed"
                : existsSync(join(root, rec.id)) ? "outdated" : "missing" };
    });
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
        progress: (progress) => {
          this.#installing.set(engine, progress);
          changed();
        } });
    } catch (error) {
      this.#failed.set(engine, error instanceof Error ? error.message : String(error));
      console.error(`${engine} was not installed here`, error);
    } finally {
      this.#installing.delete(engine);
      changed();
    }
    await this.signinsChanged();
  }

  /**
   * Every live run's CLI stopped at once (its group sent SIGTERM, `cancel`), as the runner's
   * process exits: a CLI that outlives it anyway stays named, and the next runner ends it
   * before its home is kept back (`reclaimHomes`).
   */
  halt(): void {
    for (const run of this.#runs.values()) {
      run.cancel();
    }
  }

  async close(): Promise<void> {
    this.halt();
    await this.#forwarder.close();
  }

  #launch(start: StartDoc): void {
    if (this.#runs.has(start.run)) {
      return;
    }
    const secret = runSecret(start);
    const key = this.#o.key;
    const send: Send = (url, init) =>
      this.#o.fetch(url, { ...init, headers: { ...init.headers, [DEVICE_HEADER]: key,
                                               [RUN_HEADER]: secret } });
    const run = new DeviceRun(start, { layout: this.#o.layout, send, serial: this.#serial,
                                       writing: this.#writing, doors: this.#forwarder.origin,
                                       live: (each) => this.#runs.has(each),
                                       program: this.#o.program });
    run.away = !this.#up;
    this.#runs.set(start.run, run);
    void run.run().catch((error: unknown) => console.error("a run here failed", error))
      .finally(() => {
        this.#runs.delete(start.run);
        void this.signinsChanged();
      });
  }

  /** A check's report, sent until taken or refused, while it is the latest check. */
  async #answer(epoch: number): Promise<void> {
    this.#check = epoch;
    // Each engine's status check run once, read by its sign-in and by its policy tier.
    const status = statusesOnce(this.#o.layout);
    const found = await signins(this.#o.layout, status);
    const runs: ReportedRun[] = [...this.#runs.values()].map((run) =>
      ({ run_id: run.start.run, epoch: run.start.lease.epoch }));
    // What it takes: the engines installed here, and the runs' hooks, each as its record
    // places them at a device (`device-hooks.md`), which `choose` reads beside this.
    const here = installed(this.#o.layout);
    // A runner its host could not prove started from the protected install names no tier,
    // so the device holds no rule kind (`device-root-install.md` §6).
    const report: DeviceReport = { epoch, capacity: this.#capacity, signins: found, runs,
                                   installed: here, hooks: true,
                                   parent_tier: this.#o.install !== "proven" ? []
                                     : await policyTier(deviceSystem(), this.#o.layout,
                                                        undefined, status),
                                   install: this.#o.install };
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
