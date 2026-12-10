/**
 * The device runner, hosted (`runner/main.ts`; `docs/decisions/untangle-2026-11/
 * device-shell.md`): while this computer is paired, the runner runs in a utility process of
 * the app's (Electron's `utilityProcess.fork`, a Node child the app's main process starts and
 * stops), handed the device's key by message, so it is in no environment or argument of any
 * process; the link's frames and state go down to it as they come, and its asks for a fresh
 * link (`reattach`) come up. A runner that exits is started again after a capped backoff, and
 * its start reattaches the link, since a fresh runner holds no run of the old one's. One runner
 * runs at a time: a runner is forked only once the last one's exit is seen (`#end`), so the
 * new one's open (`reclaimHomes`) never meets a run of the old one's. A runner is stopped by
 * its `stop` message, never a signal (`docs/decisions/untangle-2026-11/desktop-quit-settles.md`),
 * so it ends its runs, each posting its end, then exits; past `END_MS`, SIGKILL.
 *
 * The runner's bytes are the built bundle (`runner-bundle.ts`: from this tree for a dev run,
 * staged in a packaged app), checked against the SHA-256 it was built with as the host is made,
 * paired or not, so an app whose runner is not its own stops at its start, and again before
 * each start: a bundle found changed is not started, and the app is told (`refused`), which
 * stops it. The fork reads the file again by path, so this guards against an accidental or
 * stale bundle, not a writer on the user's account (`desktop-release.md`, "The runner's
 * bundle"). With none built, this computer runs no agents and never reports, so it is no place
 * a run is sent to, and the app says why in its log. That bound is a stated ceiling until the
 * signed path (`desktop-release.md`, "The runner's bundle"); a runner fetched by digest into a
 * place the user cannot write is the protected install's (`device-root-install.md`).
 *
 * The runner is handed the owner's runs at once (`capacity.ts`) at its open, and again at
 * each change the owner makes, by its `capacity` message: null for off.
 *
 * The runner is handed the Node its hooks run on at its open, and runs on a PATH with that
 * Node's folder first (`runnerPath`), so the engines it starts by `#!/usr/bin/env node` run on
 * it too, whatever PATH the app was opened with (`docs/decisions/untangle-2026-11/
 * device-node.md`).
 *
 * The engines the runner installs here go up as it tells them (`engines`, each as the window
 * shows it, none while no runner runs), and so do the last report of a sign-in or sign-out
 * (`signin`) and how many runs it holds (`live`, 0 once it exits, since a runner that exits
 * holds no run, so no count outlives it); the owner's asks go down to it (`ask`: Install,
 * Sign in, a pasted code, Cancel, Sign out); each change is said (`changed`). The sign-in's
 * page reaches the owner's browser only through `signinPage`, held again to its record's
 * device page.
 */
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";

import { type UtilityProcess, utilityProcess } from "electron";

import { runCount } from "../../contract/src/device.ts";
import { signinShape } from "../../sources/src/signin.ts";
import { servedRecord } from "../../sources/src/served.ts";
import { runnerPath } from "../install/env.ts";
import type { Ask } from "../runner/device.ts";
import { END_MS } from "../runner/stop.ts";
import type { RunsAtOnce } from "./capacity.ts";
import type { Frame, Link, LinkState } from "./link.ts";
import type { Pairing } from "./pairing.ts";
import { checkRunner, type RunnerAt, RunnerUnfit } from "./runner-bundle.ts";

const FIRST_S = 1;
const MOST_S = 60;

/** A sign-in's report as the runner tells it (`runner/signin.ts` `SigninReport`). */
interface Signin {
  readonly engine?: unknown;
  readonly state?: unknown;
  readonly url?: unknown;
}

export class RunnerHost extends EventEmitter<{ changed: [] }> {
  readonly #pairing: Pairing;
  readonly #runner: RunnerAt;
  readonly #capacity: RunsAtOnce;
  readonly #refused: (error: RunnerUnfit) => void;
  #child: UtilityProcess | null = null;
  #link: Link | null = null;
  #retry: NodeJS.Timeout | null = null;
  #failures = 0;
  /** A stopped runner's exit, while it is awaited: no runner is forked meanwhile. */
  #ending: Promise<void> | null = null;
  #stopped = false;
  /** The engines as the running runner last told them; none while no runner runs. */
  #engines: unknown = null;
  /** The last report of a sign-in or sign-out the running runner told; none before one. */
  #signin: Signin | null = null;
  /** How many runs the running runner holds, as it last told; 0 while none runs. */
  #live = 0;
  readonly #frame = (frame: Frame) => this.#child?.postMessage({ type: "frame", frame });
  readonly #state = (state: LinkState) =>
    this.#child?.postMessage({ type: "link", up: state.kind === "online" });
  readonly #changed = () => this.#follow();
  readonly #capacitySet = () =>
    this.#child?.postMessage({ type: "capacity", capacity: this.#capacity.value });

  /**
   * The runner kept running while `pairing` is paired, from its bundle (`runner`), with the
   * owner's runs at once (`capacity`); one found at a check not to be the bundle it was built
   * with is not started, and `refused` is told, once.
   */
  constructor(pairing: Pairing, runner: RunnerAt, capacity: RunsAtOnce,
              refused: (error: RunnerUnfit) => void) {
    super();
    this.#pairing = pairing;
    this.#runner = runner;
    this.#capacity = capacity;
    this.#refused = refused;
    if (existsSync(runner.bundle) && this.#unfit()) {
      return;
    }
    pairing.on("changed", this.#changed);
    capacity.on("changed", this.#capacitySet);
    this.#follow();
  }

  /** Each engine the runner installs here, as it last told them; null while none runs. */
  get engines(): unknown {
    return this.#engines;
  }

  /** The last sign-in's or sign-out's report, as the running runner told it; null if none. */
  get signin(): unknown {
    return this.#signin;
  }

  /** How many runs the running runner holds now, as it told; 0 while none runs. */
  get live(): number {
    return this.#live;
  }

  /** The owner's ask, of the running runner (none: nothing to ask). */
  ask(ask: Ask): void {
    this.#child?.postMessage(ask);
  }

  /**
   * The page the going sign-in showed, to open in the owner's browser: only while it waits on
   * the owner, and only the record's own device page (`signinShape`), else refused, loudly.
   */
  signinPage(): string {
    const shown = this.#signin;
    const rec = typeof shown?.engine === "string" ? servedRecord(shown.engine) : undefined;
    if (rec === undefined || typeof shown?.url !== "string"
        || !["open", "code_sent"].includes(String(shown.state))
        || signinShape(rec, "device", shown.url, null) !== null) {
      throw new Error("no sign-in here shows its vendor's own page now");
    }
    return shown.url;
  }

  /** The runner stopped for good, at the app's quit: resolves at its exit (`#end`). */
  stop(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#retry ?? undefined);
    this.#pairing.off("changed", this.#changed);
    this.#capacity.off("changed", this.#capacitySet);
    return this.#end();
  }

  /**
   * The runner started while paired, and stopped once not (or once the link is another): the
   * next forked only once the last has exited, its exit following the pairing again.
   */
  #follow(): void {
    if (this.#ending !== null || this.#stopped) {
      return;
    }
    const key = this.#pairing.key;
    const link = this.#pairing.link;
    if (key === null || link === null) {
      this.#end();
      return;
    }
    if (this.#child !== null) {
      if (this.#link !== link) {
        this.#end();
      }
      return;
    }
    const missing = [this.#runner.bundle, this.#runner.node].filter((path) => !existsSync(path));
    if (missing.length > 0) {
      console.error("this computer runs no agents: its runner is not built at " +
                    `${missing.join(" and ")} (\`npm run build:runner -w desktop\`)`);
      return;
    }
    let path: string;
    try {
      path = runnerPath(this.#runner.node);
    } catch (error) {
      // An app moved into a folder whose name holds a ":" (a "/" in Finder): no PATH can name
      // its Node's folder, so this computer runs no agents, and the app runs on.
      console.error(`this computer runs no agents: ${(error as Error).message}`);
      return;
    }
    if (this.#unfit()) {
      return;
    }
    const child = utilityProcess.fork(this.#runner.bundle, [], {
      serviceName: "TinyAssets runner", stdio: "inherit",
      // The user's own environment, which the key is never in, on the runner's PATH; each
      // CLI's is its record's allow-list alone (`invocation`).
      env: { ...process.env, PATH: path } });
    this.#child = child;
    this.#link = link;
    child.postMessage({ type: "open", key, node: this.#runner.node,
                        capacity: this.#capacity.value });
    child.postMessage({ type: "link", up: link.state.kind === "online" });
    link.on("frame", this.#frame);
    link.on("state", this.#state);
    child.on("message", (message: { type?: unknown }) => {
      if (message.type === "reattach" && this.#link === link) {
        link.reattach();
      } else if (message.type === "ready") {
        this.#failures = 0;
      } else if (message.type === "engines" && this.#child === child) {
        this.#engines = (message as { engines?: unknown }).engines ?? null;
        this.emit("changed");
      } else if (message.type === "signin" && this.#child === child) {
        this.#signin = message as Signin;
        this.emit("changed");
      } else if (message.type === "runs" && this.#child === child) {
        const { live } = message as { live?: unknown };
        if (runCount(live)) {
          this.#live = live;
          this.emit("changed");
        }
      }
    });
    child.once("exit", () => {
      if (this.#child !== child) {
        return;
      }
      this.#unhook();
      this.#child = null;
      this.#failures += 1;
      const ceiling = Math.min(MOST_S, FIRST_S * 2 ** this.#failures);
      this.#retry = setTimeout(() => this.#follow(), Math.random() * ceiling * 1000);
    });
  }

  /** Whether the runner's bundle is not the one it was built with: if so, refused for good. */
  #unfit(): boolean {
    try {
      checkRunner(this.#runner);
      return false;
    } catch (error) {
      if (!(error instanceof RunnerUnfit)) {
        throw error;
      }
      void this.stop();
      this.#refused(error);
      return true;
    }
  }

  #unhook(): void {
    this.#link?.off("frame", this.#frame);
    this.#link?.off("state", this.#state);
    this.#link = null;
    if (this.#engines !== null || this.#signin !== null || this.#live !== 0) {
      this.#engines = null;
      this.#signin = null;
      this.#live = 0;
      this.emit("changed");
    }
  }

  /**
   * The runner stopped: sent `stop`, then SIGKILL past `END_MS`, and its exit awaited before
   * the pairing is followed again (`#follow`); how long it took is said. Resolves at that exit,
   * or the one already awaited.
   */
  #end(): Promise<void> {
    clearTimeout(this.#retry ?? undefined);
    const child = this.#child;
    this.#unhook();
    this.#child = null;
    if (child === null) {
      return this.#ending ?? Promise.resolve();
    }
    const asked = Date.now();
    const kill = setTimeout(() => {
      try {
        process.kill(child.pid!, "SIGKILL");
      } catch {
        // exited meanwhile: its exit comes
      }
    }, END_MS);
    this.#ending = new Promise((resolve) => child.once("exit", (code) => {
      clearTimeout(kill);
      console.log(`this computer's runner stopped ${Date.now() - asked} ms after it was asked ` +
                  `(exit ${code})`);
      this.#ending = null;
      resolve();
      this.#follow();
    }));
    child.postMessage({ type: "stop" });
    return this.#ending;
  }
}
