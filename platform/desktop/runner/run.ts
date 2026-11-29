/**
 * A run at this device (`device-runner.md` §3 and §6, `device-shell.md`): the start the link's
 * `launch` handed, run over the runner's core as the user, in the agent's folder of the
 * owner's files here, by the record's own unattended flags and permissions as the sandbox's
 * run takes them (the start's `unattended`; never a code mode or an "always allow").
 *
 * 1. Its posts begin at once, its first heartbeat before anything slow; they carry the
 *    device's key and the run's secret (`DeviceRunner`'s `send`), and never lapse (`Poster`'s
 *    `lapses`): while the link is down the run is `away` at the object and its frames wait in
 *    the outbox, posted at the reattach. A post the object refuses (the run settled) ends it.
 * 2. Its engine's CLI must be installed here, its record's pinned package (`engineBin`); one
 *    that is not is refused, never a CLI found on the user's `PATH`.
 * 3. A run that carries a hook (the owner's rules naming a tool its CLI's hook matches, or the
 *    agent's own hooks) is refused here until the device's hook files by place land
 *    (`untangle/device-hooks`), so no rule is skipped at a device.
 * 4. The owner's files are synced in (the core's `syncIn`, by the device's own credential),
 *    and the agent's skills projected, one sync at a time here.
 * 5. Its home: the engine's one home for a vendor sign-in, whose per-run files (Claude Code's
 *    MCP file) make its runs here go one at a time, a ceiling `device-hooks` lifts by moving
 *    them under each run's own folder; a key run's own, made fresh and kept back into the
 *    engine's store at its end, as the sandbox's.
 * 6. Its CLI's doors are the forwarder's (`relocated`); its frames are its lines, its session
 *    id read from them.
 * 7. At its end, its files are synced out, what the sync reported said, and its end posted.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { FRAME_UNITS_MAX } from "../../contract/src/run-events.ts";
import { EGRESS_ORIGIN, decideDoor } from "../../contract/src/egress.ts";
import { type Served, served } from "../../sources/src/served.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import { hookTools } from "../../sandbox/runner/core/decide.ts";
import { invocation, isKept, keptPaths } from "../../sandbox/runner/core/engine.ts";
import {
  FLUSH_MS, HEARTBEAT_MS, lineEvent, Outbox, Poster,
} from "../../sandbox/runner/core/frames.ts";
import { remove, safeDirs, safeRead, safeWrite } from "../../sandbox/runner/core/fsafe.ts";
import { secretAtoms } from "../../sandbox/runner/core/guards.ts";
import { project, skillsOf } from "../../sandbox/runner/core/project.ts";
import type { Send } from "../../sandbox/runner/core/send.ts";
import {
  type Bounded, dropHome, homeOf, keepHome, KILLED_BY_TERM, makeHome, record, sortedWalk,
  spawnBounded, storeDir, systemOf,
} from "../../sandbox/runner/core/session.ts";
import {
  openMirror, type Place, reportSync, sessionsIn, sessionsOut, SyncClient, SyncFenced, syncIn,
  syncOut, type SyncReport,
} from "../../sandbox/runner/core/sync.ts";

import { relocated } from "./forwarder.ts";
import { type DeviceLayout, engineHomeName } from "./layout.ts";
import { engineHome } from "./signins.ts";

/** Work that runs one at a time by its key (one sync here; one run in an engine's home). */
export class Serial {
  readonly #tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.#tails.get(key) ?? Promise.resolve();
    const done = before.then(work, work);
    const tail = done.then(() => undefined, () => undefined);
    this.#tails.set(key, tail);
    try {
      return await done;
    } finally {
      if (this.#tails.get(key) === tail) {
        this.#tails.delete(key);
      }
    }
  }
}

/** What a run here is handed by its device. */
export interface RunPlace {
  readonly layout: DeviceLayout;
  /** The run's calls to the doors, the device's key and the run's secret put on. */
  readonly send: Send;
  /** Where its CLI calls its doors here (the forwarder's origin). */
  readonly doors: string;
  readonly serial: Serial;
}

/** A run refused before its CLI ran, its reason already in its frames. */
class RunRefused extends Error {
  override readonly name = "RunRefused";
}

/** The run's own secret, from its MCP door's URL (`runUrls`). */
export function runSecret(start: Pick<StartDoc, "urls">): string {
  return decideDoor(start.urls.mcp).credential.split(":")[1]!;
}

export class DeviceRun {
  readonly start: StartDoc;
  readonly outbox = new Outbox();
  readonly poster: Poster;
  readonly #place: RunPlace;
  #cli: Bounded | null = null;
  #stopped = false;
  #pump: ReturnType<typeof setInterval> | null = null;

  constructor(start: StartDoc, place: RunPlace) {
    this.start = start;
    this.#place = place;
    this.poster = new Poster(start.urls.events, place.send, this.outbox, () => this.cancel(),
                             false);
  }

  /** The run stopped: its CLI's group stopped, and none started after (a `cancel`). */
  cancel(): void {
    this.#stopped = true;
    this.#cli?.stop();
  }

  /** Its posts held while the link is down (`away`), and posted again once it is up. */
  set away(away: boolean) {
    this.poster.holding = away;
  }

  /** The run, start to end; its CLI's exit code, or 1 when it never ran. */
  async run(): Promise<number> {
    await this.poster.tick();
    this.#pump = setInterval(() => { void this.poster.tick(); }, FLUSH_MS);
    const { layout, serial } = this.#place;
    let exitCode = 1;
    let synced = false;
    const client = new SyncClient(EGRESS_ORIGIN, this.#place.send, FLUSH_MS, HEARTBEAT_MS);
    const place: Place = { local: layout.workspace, sessionsIn: sessionsIn(layout, this.start.run),
                           sessionsOut: sessionsOut(layout, this.start.run),
                           authority: this.start.authority, records: served() };
    try {
      const rec = record(this.start.engine);
      if (!existsSync(layout.bin(rec))) {
        this.#refuse("engine_not_installed", `${rec.id} is not installed on this computer`);
      }
      await this.#hooksRefused(rec);
      await serial.run("sync", () => this.#syncIn(client, place, rec));
      synced = true;
      const vendor = this.start.credential === "vendor_login";
      exitCode = vendor
        ? await serial.run(engineHomeName(rec), () => this.#runCli(rec, engineHome(layout, rec)))
        : await this.#keyRun(rec);
    } catch (error) {
      if (error instanceof SyncFenced) {
        this.outbox.push({ type: "ta.sync_fenced" });
      } else if (!(error instanceof RunRefused)) {
        this.outbox.push({ type: "ta.runner_error", message: String(error) });
      }
      exitCode = exitCode === 0 ? 1 : exitCode;
    } finally {
      try {
        remove(systemOf(layout, this.start.run));
        if (synced) {
          await serial.run("sync", async () => {
            const mirror = openMirror(this.#mirror());
            try {
              reportSync(this.outbox, await syncOut(client, place, mirror, this.start.lease,
                                                    this.#atoms()) as SyncReport | null);
            } finally {
              mirror.close();
            }
          });
        }
      } catch (error) {
        this.outbox.push(error instanceof SyncFenced ? { type: "ta.sync_fenced" }
          : { type: "ta.runner_error", message: String(error) });
        exitCode = exitCode === 0 ? 1 : exitCode;
      } finally {
        clearInterval(this.#pump ?? undefined);
        await this.poster.finish(exitCode);
      }
    }
    return exitCode;
  }

  #refuse(code: string, reason: string): never {
    this.outbox.push({ type: "ta.refused", code, reason });
    throw new RunRefused(code);
  }

  /** A run with a hook to carry, refused until a device carries hooks (`device-hooks`). */
  async #hooksRefused(rec: Served): Promise<void> {
    if (Object.values(this.start.hooks).some((hooks) => hooks.length > 0)) {
      this.#refuse("device_hooks_owed", "the agent's own hooks do not run on a computer yet");
    }
    if ("unsupported" in rec.cli.decide) {
      return;
    }
    const door = decideDoor(relocated(this.start, this.#place.doors).urls.mcp);
    if ((await hookTools(door.url, door.credential)).tools.length > 0) {
      this.#refuse("device_hooks_owed", "the owner's rules on tool calls are not held on a " +
                   "computer yet, so a run they name does not run on one");
    }
  }

  #mirror(): string {
    return `${this.#place.layout.sync}/mirror.db`;
  }

  /** The owner's files synced in, and the agent's skills projected, under the sync's turn. */
  async #syncIn(client: SyncClient, place: Place, rec: Served): Promise<void> {
    const { layout } = this.#place;
    safeDirs("/", layout.sync, 0o700);
    safeDirs("/", layout.workspace, 0o700);
    const mirror = openMirror(this.#mirror());
    try {
      await syncIn(client, place, mirror);
    } finally {
      mirror.close();
    }
    const projected = `${layout.sync}/projected-${this.start.agent}.json`;
    const previous = existsSync(projected)
      ? JSON.parse(readFileSync(projected, "utf8")) as string[] : [];
    const made = project(layout.workspace, this.start.agent, rec.cli.definition.skills.paths,
                         previous);
    safeWrite(layout.sync, projected, new TextEncoder().encode(JSON.stringify(made)), 0o600);
  }

  /** A key run's own home, made fresh from the engine's store and kept back into it. */
  async #keyRun(rec: Served): Promise<number> {
    const { layout } = this.#place;
    const home = await makeHome(layout, this.start.run, rec, false, this.start.session_id);
    try {
      return await this.#runCli(rec, home);
    } finally {
      await keepHome(layout, home, rec);
      dropHome(layout, home);
    }
  }

  /** Its CLI, run in `home` as the record says, to its exit. */
  async #runCli(rec: Served, home: string): Promise<number> {
    const { layout } = this.#place;
    if (this.#stopped) {
      return KILLED_BY_TERM;
    }
    const system = systemOf(layout, this.start.run);
    safeDirs("/", system, 0o700);
    const call = invocation(rec, relocated(this.start, this.#place.doors), process.env, {
      layout, home, system, skills: [...skillsOf(layout.workspace, this.start.agent).values()] });
    if (!existsSync(join(call.cwd, "agent.json"))) {
      this.#refuse("agent_missing", `the agent ${this.start.agent} has no definition here`);
    }
    for (const [path, text] of call.files) {
      safeWrite(path.startsWith(`${home}/`) ? home : system, path,
                new TextEncoder().encode(text), 0o600);
    }
    const cli = spawnBounded(call.argv, {
      cwd: call.cwd, env: { ...call.env, TMPDIR: join(home, "tmp") },
      stdio: [call.stdin === null ? "ignore" : "pipe", "pipe", "pipe"] },
    Number.POSITIVE_INFINITY);
    this.#cli = cli;
    if (this.#stopped) {
      cli.stop();
    }
    if (call.stdin !== null) {
      cli.child.stdin!.on("error", () => undefined);
      cli.child.stdin!.end(call.stdin);
    }
    let stderr = "";
    cli.child.stderr!.on("data", (data: Buffer) => {
      // Its tail, as much as one frame shows (`FRAME_UNITS_MAX`; the frame cuts the rest).
      stderr = (stderr + data.toString("utf8")).slice(-FRAME_UNITS_MAX);
    });
    createInterface({ input: cli.child.stdout! }).on("line", (line) => {
      if (line.trim() !== "") {
        this.outbox.push(lineEvent(line));
      }
    });
    const code = await cli.exit;
    this.#cli = null;
    if (code !== 0 && stderr !== "") {
      this.outbox.push({ type: "ta.stderr", text: stderr });
    }
    return code;
  }

  /** Every secret's atoms here, from each engine's home and store (its `secret_paths`). */
  #atoms(): string[] {
    const { layout } = this.#place;
    const found: string[] = [];
    for (const rec of served().values()) {
      for (const dir of [homeOf(layout, engineHomeName(rec)), `${storeDir(layout)}/${rec.id}`]) {
        if (!existsSync(dir)) {
          continue;
        }
        for (const rel of sortedWalk(dir)) {
          if (isKept(keptPaths(rec).secrets, rel)) {
            const bytes = safeRead(dir, join(dir, rel));
            if (bytes !== null) {
              found.push(...secretAtoms(bytes.toString("utf8")));
            }
          }
        }
      }
    }
    return found;
  }
}
