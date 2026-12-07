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
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";

import { FRAME_UNITS_MAX, type RunRefusalCode } from "../../contract/src/run-events.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { EGRESS_ORIGIN, decideDoor } from "../../contract/src/egress.ts";
import { CODE_LOADING_ENV } from "../../sources/src/run-env.ts";
import type { Decide, DefinitionHooks } from "../../sources/src/schema.ts";
import { placesAt, type Served, served, tierCovers } from "../../sources/src/served.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import {
  type CheckAt, envFiles, hooksCheck, startCheck,
} from "../../sandbox/runner/core/checks.ts";
import { DECIDE_ENV, hookTools } from "../../sandbox/runner/core/decide.ts";
import {
  type Invocation, invocation, isKept, keptPaths,
} from "../../sandbox/runner/core/engine.ts";
import { SkillRefused } from "../../sandbox/runner/core/plugin.ts";
import { WORKSPACE } from "../../contract/src/paths.ts";
import { relocated } from "../../sandbox/runner/core/forwarder.ts";
import {
  FLUSH_MS, HEARTBEAT_MS, lineEvent, Outbox, Poster,
} from "../../sandbox/runner/core/frames.ts";
import { remove, safeDirs, safeRead, safeWrite } from "../../sandbox/runner/core/fsafe.ts";
import {
  definitionRefusal, homeEnvFile, projectEnvRefusal, secretAtoms,
} from "../../sandbox/runner/core/guards.ts";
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

import { Fence } from "./fence.ts";
import { type DeviceLayout, type DeviceSystem, deviceSystem, engineHomeName } from "./layout.ts";
import { engineHome, policyTier } from "./signins.ts";

/** Whether a start carries the agent's own hooks. */
function ownHooks(start: Pick<StartDoc, "hooks">): boolean {
  return Object.values(start.hooks).some((hooks) => hooks.length > 0);
}

/** Work that runs one at a time by its key (one sync here). */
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
  /** The hook program's text (built into the runner's bundle) and its SHA-256. */
  readonly program: HookProgram;
}

/** The hook program the runner carries (`hook-entry.ts`), and its digest, which names it. */
export interface HookProgram {
  readonly text: string;
  readonly digest: string;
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
        this.#refuse("engine_not_installed");
      }
      const hook = await this.#hookOf(rec);
      await serial.run("sync", () => this.#syncIn(client, place, rec));
      synced = true;
      exitCode = this.start.credential === "vendor_login"
        ? await this.#runCli(rec, engineHome(layout, rec), hook)
        : await this.#keyRun(rec, hook);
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
              const startedAt = Date.now();
              reportSync(this.outbox, await syncOut(client, place, mirror, this.start.lease,
                                                    this.#atoms()) as SyncReport | null,
                         startedAt);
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

  /** Refused by its code alone, which the object repeats and the app says (`RUN_REFUSALS`). */
  #refuse(code: RunRefusalCode): never {
    this.outbox.push({ type: "ta.refused", code });
    throw new RunRefused(code);
  }

  /**
   * The hook the run carries, or none: the tools the owner's rules name that its CLI's hook
   * matches (the decide door's check), and the agent's own hooks. What it carries must be
   * placed at a device by its record (`placesAt`), or it is refused: the object keeps such a
   * run away (`runs.ts` `takes`), so this is only a race with a changed rule.
   */
  async #hookOf(rec: Served): Promise<{ tools: string[]; digest: string } | undefined> {
    const decide = rec.cli.decide;
    const own = ownHooks(this.start);
    const door = decideDoor(relocated(this.start, this.#place.doors).urls.mcp);
    const tools = "unsupported" in decide ? []
      : (await hookTools(door.url, door.credential, fetch)).tools;
    if (!own && tools.length === 0) {
      return undefined;
    }
    // Its tier read again here, once, at the start, for this run's own credential: a policy
    // source added since the report counts, and a key run is never covered (`tierCovers`).
    const reported = await this.#tier(rec);
    if ((tools.length > 0
         && !placesAt(decide, "device", [], tierCovers(decide, this.start.credential, reported)))
        || (own && !placesAt(rec.cli.definition.hooks, "device", [],
                             tierCovers(rec.cli.definition.hooks, this.start.credential,
                                        reported)))) {
      this.#refuse("device_hooks_owed");
    }
    return { tools, digest: this.#place.program.digest };
  }

  /**
   * The hook program at its layout, its bytes the runner's own (`program`), written again
   * whenever what stands there is not them: an agent's change to it never reaches a start.
   */
  #program(): string {
    const { layout, program } = this.#place;
    const path = layout.hookProgram(program.digest);
    const there = safeRead(dirname(path), path);
    if (there === null || sha256Hex(there) !== program.digest) {
      safeDirs("/", dirname(path), 0o700);
      safeWrite(dirname(path), path, new TextEncoder().encode(program.text), 0o600);
    }
    return path;
  }

  /**
   * The checks a run's CLI passes before it starts, as the sandbox's (`core/checks.ts`,
   * `guards.ts`): the env files it would load, its definition's folder, then its hooks' start
   * checks, each run as the CLI will run it, in its own environment.
   */
  async #held(rec: Served, call: Invocation, home: string, system: string,
              hook: { tools: string[]; digest: string } | undefined): Promise<void> {
    const cli = rec.cli;
    const hooked = hook !== undefined && hook.tools.length > 0;
    const forbid = [...cli.per_credential?.[this.start.credential]?.forbid_env ?? [],
                    ...(hooked ? [DECIDE_ENV, ...CODE_LOADING_ENV] : [])];
    const found = envFiles(home, call.cwd, call.files);
    const refused = projectEnvRefusal(found.home, forbid, homeEnvFile)
      ?? projectEnvRefusal(found.project, forbid)
      ?? projectEnvRefusal(found.above, forbid, () => "dotenv")
      ?? definitionRefusal(cli.definition, this.#place.layout.workspace, call.cwd, (path) =>
        lstatSync(path, { throwIfNoEntry: false })?.size ?? null);
    if (refused !== null) {
      this.outbox.push({ type: "ta.refused", ...refused });
      throw new RunRefused(refused.code);
    }
    if (hook === undefined) {
      return;
    }
    if (call.shared !== null) {
      this.#refuse("device_hooks_owed");  // a file every run would share: none at a device
    }
    const at: CheckAt = { layout: this.#place.layout, digest: hook.digest, as: (argv) => argv };
    const decide = cli.decide;
    if (hooked && !("unsupported" in decide)) {
      await startCheck(at, call, decide,
                       decideDoor(relocated(this.start, this.#place.doors).urls.mcp).url, fetch);
    }
    if (ownHooks(this.start) && !("unsupported" in cli.definition.hooks)) {
      await hooksCheck(at, call, cli.definition.hooks, system);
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
  async #keyRun(rec: Served, hook: { tools: string[]; digest: string } | undefined):
      Promise<number> {
    const { layout } = this.#place;
    const home = await makeHome(layout, this.start.run, rec, false, this.start.session_id);
    try {
      return await this.#runCli(rec, home, hook);
    } finally {
      await keepHome(layout, home, rec);
      dropHome(layout, home);
    }
  }

  /**
   * The run's invocation (`invocation`); a skill of the agent's that the projection refuses
   * refuses the run, naming the skill's `SKILL.md` by its `/workspace` path (`skill_refused`).
   */
  #invoked(make: () => Invocation): Invocation {
    try {
      return make();
    } catch (error) {
      if (error instanceof SkillRefused) {
        this.outbox.push({ type: "ta.refused", code: "skill_refused",
                           path: join(WORKSPACE, relative(this.#place.layout.workspace,
                                                          error.path)) });
        throw new RunRefused("skill_refused");
      }
      throw error;
    }
  }

  /** Whether `rec`'s device tier holds here now (`policyTier`), its status checked once. */
  async #tier(rec: Served): Promise<boolean> {
    return (await policyTier(deviceSystem(), this.#place.layout)).includes(rec.id);
  }

  /**
   * Its CLI, run in `home` as the record says, to its exit, its rule files fenced while it
   * runs (`Fence`): a change to them stops it, refused `rules_altered`. So are the policy
   * sources its tier depends on: a machine's own appearing, or its sign-in changing to one the
   * tier no longer covers (judged again at each change, `Recheck`).
   */
  async #runCli(rec: Served, home: string,
                hook: { tools: string[]; digest: string } | undefined): Promise<number> {
    const { layout } = this.#place;
    if (this.#stopped) {
      return KILLED_BY_TERM;
    }
    const system = systemOf(layout, this.start.run);
    safeDirs("/", system, 0o700);
    const program = hook === undefined ? null : this.#program();
    const call = this.#invoked(() => invocation(rec, relocated(this.start, this.#place.doors),
                                                process.env, {
      layout, home, system, skills: [...skillsOf(layout.workspace, this.start.agent).values()],
      ...(hook === undefined ? {} : { hook }) }));
    if (!existsSync(join(call.cwd, "agent.json"))) {
      this.#refuse("agent_missing");
    }
    for (const [path, text] of call.files) {
      safeWrite(path.startsWith(`${home}/`) ? home : system, path,
                new TextEncoder().encode(text), 0o600);
    }
    // The skills' copies, the run's own plugin, in its `{system}`, which the fence holds.
    for (const [path, bytes] of call.copies) {
      if (!path.startsWith(`${system}/`)) {
        throw new Error("a run's skill copies are under its system directory alone");
      }
      safeWrite(system, path, bytes, 0o600);
    }
    await this.#held(rec, call, home, system, hook);
    let altered = false;
    const fenced = fencedPaths(rec, home, deviceSystem(), hook !== undefined);
    const holds = async () => {
      const reported = await this.#tier(rec);
      return tierCovers(rec.cli.decide, this.start.credential, reported)
        && tierCovers(rec.cli.definition.hooks, this.start.credential, reported);
    };
    // The fence first: who is signed in, the files' digests and their watches are its
    // baseline, so a change from here on is a change it sees.
    const fence = new Fence([system, ...(program === null ? [] : [program]), ...fenced.paths],
                            () => {
      altered = true;
      this.cancel();
    }, undefined, fenced.signin.length === 0 ? null : {
      paths: fenced.signin, holds, ...(fenced.who === null ? {} : { who: fenced.who }) });
    try {
      // Then the start's judgement of its tier, the one that counts (`#hookOf`'s is the fast
      // refusal): a switch before the baseline, during the sync-in, is read here. No await
      // stands between it and the spawn, and a change during it is the fence's.
      if (fenced.signin.length > 0 && !await holds()) {
        this.#refuse("device_hooks_owed");
      }
      if (altered || !fence.now()) {
        this.#refuse("rules_altered");
      }
      const code = await this.#spawn(call, home);
      if (altered || !await fence.held()) {
        this.#refuse("rules_altered");
      }
      return code;
    } finally {
      fence.close();
    }
  }

  /** The CLI spawned by `call`, its lines its frames, to its exit. */
  async #spawn(call: Invocation, home: string): Promise<number> {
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

/**
 * What a hooked run of `rec` fences besides its own files (`paths`): the engine home's files
 * its CLI would load hooks, skills or settings from (`DevicePlacement.fence`), and each policy
 * source of the machine's own its tier depends on (`admin_sources`, by `system`), so one that
 * appears stops it; and its sign-in's files (`secret_paths`, `signin`), each change to which is
 * judged again. An unhooked run fences none of them.
 */
export function fencedPaths(rec: Served, home: string, system: DeviceSystem, hooked: boolean):
    { paths: string[]; signin: string[]; who: (() => string) | null } {
  const placements = [rec.cli.decide, rec.cli.definition.hooks].flatMap((spec) =>
    "unsupported" in spec || spec.device === undefined ? [] : [spec.device]);
  if (!hooked || placements.length === 0) {
    return { paths: [], signin: [], who: null };
  }
  const home_ = (path: string) => path.replaceAll("{home}", home);
  const signin = placements.find((device) => device.policy !== undefined)?.policy?.signin;
  return {
    paths: [...new Set(placements.flatMap((device) => [
      ...device.fence.map(home_), ...device.policy?.admin_sources[system] ?? []]))],
    signin: signin === undefined ? [] : rec.cli.secret_paths.map(home_),
    who: signin === undefined ? null : () => whoIn(home_(signin.who.file), signin.who.keys),
  };
}

/**
 * Who is signed in by `file` (the engine's own, under its home): its dotted `keys`' values, or
 * none where it can't be read. Only those keys are read from it, never a secret.
 */
export function whoIn(file: string, keys: readonly string[]): string {
  let found: unknown = null;
  try {
    found = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    found = null;
  }
  return JSON.stringify(keys.map((key) => key.split(".").reduce<unknown>((at, part) =>
    typeof at === "object" && at !== null ? (at as Record<string, unknown>)[part] ?? null
      : null, found)));
}
