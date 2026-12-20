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
 *    that is not is refused, never a CLI found on the user's `PATH`. A runner that can't keep
 *    a run to its own paths refuses every run (`device_unconfined`, `confine.ts`).
 * 3. Old scratch is let go while the disk is low, as at the sandbox (the core's
 *    `pruneScratch`), never a live run's agent, and what went told (`ta.scratch_cleared`):
 *    before anything the run writes, its hook's checks, its sync-in and its CLI among them.
 * 4. A run that carries a hook (the owner's rules naming a tool its CLI's hook matches, or the
 *    agent's own hooks) runs only where its record places that hook at a device and the
 *    device's policy tier holds for its credential (`placesAt`, `tierCovers`); any other is
 *    refused `device_hooks_owed`, so no rule is skipped at a device.
 * 5. The owner's files are synced in (the core's `syncIn`, by the device's own credential),
 *    and the agent's skills projected, one sync at a time here.
 * 6. Its home: the engine's one home for a vendor sign-in, which its runs here share, at once,
 *    each run's own files under its own folder (`{system}`); a key run's own, made fresh from
 *    the engine's store and kept back into it at its end, as the sandbox's. The vendor home
 *    and the store are the device's two session homes of an engine (`sessionHomes`): a
 *    resume's session is gathered into the run's and fetched in from the owner's files before
 *    its CLI starts (the core's `storeResume`).
 * 7. Its CLI's doors are the forwarder's (`relocated`); its frames are its lines, its session
 *    ids read from them, each owed (`#owe`) as it arrives, as the start's is before its resume.
 *    Its CLI, and each hook check run before it, is kept to the run's own paths (`runReach`),
 *    its agent's scratch in the device's cache folder (`layout.ts`) and the folders the owner
 *    granted this computer's runs among them, each folder also handed to its CLI as its record
 *    says (`cli.folders`).
 * 8. At its end, its sessions are staged out by id (`#stage`), its files synced out, what the
 *    sync reported said, and its end posted.
 */
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import {
  answerFields, FRAME_UNITS_MAX, readEvent, type RunRefusalCode, SESSION_ID,
} from "../../contract/src/run-events.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { EGRESS_ORIGIN, decideDoor } from "../../contract/src/egress.ts";
import { RUN_ID } from "../../contract/src/ids.ts";
import { HEARTBEAT_MS } from "../../contract/src/limits.ts";
import { CODE_LOADING_ENV } from "../../sources/src/run-env.ts";
import type { Decide, DefinitionHooks } from "../../sources/src/schema.ts";
import { placesAt, type Served, served, tierCovers } from "../../sources/src/served.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import {
  type CheckAt, envFiles, hooksCheck, startCheck,
} from "../../sandbox/runner/core/checks.ts";
import { DECIDE_ENV, hookTools } from "../../sandbox/runner/core/decide.ts";
import {
  type Invocation, invocation, isKept, keptPaths, resumePaths,
} from "../../sandbox/runner/core/engine.ts";
import { SkillRefused } from "../../sandbox/runner/core/plugin.ts";
import { WORKSPACE } from "../../contract/src/paths.ts";
import { relocated } from "../../sandbox/runner/core/forwarder.ts";
import { FLUSH_MS, lineEvent, Outbox, Poster } from "../../sandbox/runner/core/frames.ts";
import { listed, remove, safeDirs, safeRead, safeWrite, sweepAside }
  from "../../sandbox/runner/core/fsafe.ts";
import { holdRun } from "../../sandbox/runner/core/hooks.ts";
import { installedAt, runnerOnly, scratchOf } from "../../sandbox/runner/core/layout.ts";
import { markUsed, pruneScratch, readIndex } from "../../sandbox/runner/core/scratch.ts";
import {
  alive, bootId, processLine, processNamed,
} from "../../sandbox/runner/core/pid-lock.ts";
import {
  definitionRefusal, homeEnvFile, projectEnvRefusal, secretAtoms,
} from "../../sandbox/runner/core/guards.ts";
import { agentFolder, project, skillsOf } from "../../sandbox/runner/core/project.ts";
import type { Send } from "../../sandbox/runner/core/send.ts";
import {
  dropHome, homeOf, keepHome, makeHome, readJson, record, type SessionHome, sortedWalk, storeDir,
  storeHome, systemOf, withLocked,
} from "../../sandbox/runner/core/session.ts";
import { spawnFollowed, stdoutOf } from "../../sandbox/runner/core/follow.ts";
import { type Bounded, KILL_GRACE_MS, KILLED_BY_TERM } from "../../sandbox/runner/core/spawn.ts";
import {
  fetchSessions, heldOf, type Mirror, openMirror, type Place, reportSync, type SessionSource,
  reportUnmade, sessionsIn, sessionsOut, stageSessions, storeResume, SyncClient, SyncFenced,
  syncIn, syncOut, type SyncReport, tookSessions,
} from "../../sandbox/runner/core/sync.ts";

import { type Confinement, type Reach, runReach } from "./confine.ts";
import { heldFolders, ownPaths, runnerOwn } from "./folders.ts";
import { Fence } from "./fence.ts";
import { type DeviceLayout, type DeviceSystem, deviceSystem, engineHomeName } from "./layout.ts";
import type { Serial } from "./serial.ts";
import { engineHome, homeKeychain, policyTier, statusesOnce } from "./signins.ts";

/** Whether a start carries the agent's own hooks. */
function ownHooks(start: Pick<StartDoc, "hooks">): boolean {
  return Object.values(start.hooks).some((hooks) => hooks.length > 0);
}

/**
 * A device's two session homes of an engine (`device-sync.md`): its vendor sign-in's one home
 * (`engine`, under its own lock) and its store (`store`, a key run's), each a cache of the
 * owner's files.
 */
type HomeKind = "engine" | "store";

function sessionHomes(layout: DeviceLayout, rec: Served): Record<HomeKind, SessionHome> {
  const name = engineHomeName(rec);
  return { engine: { dir: homeOf(layout, name), hold: (act) => withLocked(layout, name, act) },
           store: storeHome(layout, rec) };
}

/**
 * A session this device ran whose staging has not landed, by its engine and its id
 * (`state/sessions-owed.json`): owed from the moment it can have bytes here (`#owe`), and
 * staged again at each of the device's runs until every file of it, in either of the engine's
 * homes, is synced as it is, and no key run's home here holds one (`unkept`). So the set
 * holds the sessions with bytes unsent, those live runs write now (`Writing`), and those a
 * key run's home not yet kept back holds, no more.
 */
interface Owed {
  readonly engine: string;
  readonly sid: string;
}

const owedKey = (each: Owed) => JSON.stringify([each.engine, each.sid]);
const owedAt = (layout: DeviceLayout) => `${layout.state}/sessions-owed.json`;

/** The device's owed set, read under the sync's turn. */
function readOwed(layout: DeviceLayout): Owed[] {
  return existsSync(owedAt(layout)) ? readJson<Owed[]>(owedAt(layout)) : [];
}

/**
 * The device's owed set written under the sync's turn, whole or not at all (`safeWrite`: a
 * temporary file renamed over it), so a runner stopped mid-write leaves the set it had.
 */
function writeOwed(layout: DeviceLayout, owed: readonly Owed[]): void {
  safeDirs("/", layout.state, 0o700);
  safeWrite(layout.state, owedAt(layout), new TextEncoder().encode(JSON.stringify(owed)), 0o600);
}

/**
 * The sessions this device's live runs write now, each counted once for each run that owes it
 * (`#owe`): no other run's staging sends one mid-write or lets its id go, so it stays owed
 * until the run writing it stages it at its end, or, that run cut short, the device's next run
 * does.
 */
export class Writing {
  readonly #runs = new Map<string, number>();

  add(each: Owed): void {
    this.#runs.set(owedKey(each), this.count(each) + 1);
  }

  delete(each: Owed): void {
    const left = this.count(each) - 1;
    if (left > 0) {
      this.#runs.set(owedKey(each), left);
    } else {
      this.#runs.delete(owedKey(each));
    }
  }

  count(each: Owed): number {
    return this.#runs.get(owedKey(each)) ?? 0;
  }
}

/**
 * A key run's own home's name here, its engine's and its run's (`KEY_HOME`), so a home a
 * stopped runner left names the store it is kept back into (`reclaimHomes`). An engine's own
 * home is `engine-<id>` (`engineHomeName`), never one.
 */
const keyHomeName = (rec: Served, run: string) => `key-${rec.id}-${run}`;
/** `keyHomeName`'s form, its run's the contract's (`RUN_ID`, its anchors dropped). */
const KEY_HOME = new RegExp(`^key-(.+)-(${RUN_ID.source.replace(/^\^|\$$/g, "")})$`);

/**
 * Where a run's CLI is named while it runs (`#spawn`): `processLine` of its process group's
 * leader, then its run's agent on a line of its own (`readRecord`), in the runner's own state,
 * never a home its CLI may write.
 */
const cliRecord = (layout: DeviceLayout, run: string) => `${layout.state}/clis/${run}`;

/**
 * A CLI's record as it stands: its process's line, and the agent it runs for (null in one
 * written before records named it). Gone, an empty line.
 */
function readRecord(record: string): { readonly line: string; readonly agent: string | null } {
  const [line = "", agent = ""] = (existsSync(record) ? readFileSync(record, "utf8") : "")
    .split("\n");
  return { line, agent: agent === "" ? null : agent };
}

/**
 * What is left in this boot of the process group a CLI's record names (`cliRecord`): its
 * leader, shown to be that very process (`processNamed`: its pid, boot and start as named),
 * which alone is ever signalled; `gone`, when nothing of it can be (the record removed by its
 * runner at its CLI's end, or of another boot, or its leader dead with no group of its id, or
 * its leader's id another process's: an id is never taken again while a group of it is
 * there); or `unknown`: a group of its id with no leader, or a leader not shown to be the
 * CLI's (its start unread). A leaderless group may be the CLI's own, its leader gone while
 * its children write, or another process's that took its id after the CLI's group ended (a
 * daemon's `setsid`, fork and exit), which no check here tells apart, so it is never signalled.
 */
function groupLeft(record: string): number | "gone" | "unknown" {
  const text = readRecord(record).line;
  const [pid, boot] = text.split(" ");
  const leader = Number(pid);
  if (boot !== bootId() || !Number.isSafeInteger(leader) || leader <= 1) {
    return "gone";
  }
  const named = processNamed(text);
  if (named !== "gone") {
    return named === "same" ? leader : "unknown";
  }
  if (alive(leader)) {
    return "gone";
  }
  try {
    process.kill(-leader, 0);
    return "unknown";
  } catch {
    return "gone";
  }
}

/**
 * A stopped runner's CLI ended, if it is shown to be left (`groupLeft`): its group sent
 * SIGTERM, then SIGKILL after `KILL_GRACE_MS`, each only while its leader is still shown to be
 * the CLI, and waited for. True once nothing of it is left; false while what is left is not
 * shown to be the CLI's, or outlives both, so its home is not kept back under it.
 */
async function endGroup(record: string): Promise<boolean> {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    const left = groupLeft(record);
    if (left === "gone") {
      return true;
    }
    if (left === "unknown") {
      return false;
    }
    try {
      process.kill(-left, signal);
    } catch {
      // gone meanwhile
    }
    // Only while its leader is still the CLI: a group gone, or left with none, is not waited on.
    for (const until = Date.now() + KILL_GRACE_MS; typeof groupLeft(record) === "number";) {
      if (Date.now() >= until) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  return groupLeft(record) === "gone";
}

/**
 * Each key run's home a stopped runner left here (the app quit, the computer shut down, before
 * its run's end kept it back), kept back into its engine's store and dropped, as the sandbox's
 * `recover` keeps a rebooted run's: as the device's runner opens (`DeviceRunner.open`), and
 * again before each run's staging, under the sync's turn (`#stage`), so the session it owes
 * (`Owed`) is in the store, and that staging sends it. A run live in this runner (`live`) is
 * its own: its CLI and its home are left alone, and one runner holds the device's layout (the
 * app's single-instance lock, and its host forks a runner only once the last has exited,
 * `RunnerHost`), so each other key run's home here is a stopped runner's. Its CLI may outlive
 * it (in a process group of its own, `spawnBounded`), so each CLI a stopped runner named
 * (`cliRecord`) is ended first (`endGroup`), its last write in its home before the home is
 * kept back, and its stdout's file (`stdoutOf`) goes with its record. One not shown to be
 * ended (`groupLeft`'s `unknown`) is never signalled: its home, its record and its stdout's
 * file stay, said loudly, for the next run's staging or open to take once nothing of its
 * group is left (the next boot's at the latest), and its sessions stay owed till then,
 * since its home holds them (`unkept`). A runner killed between its CLI's spawn and its
 * record (a few calls with no await) leaves that CLI unnamed, and its home is kept back under
 * it and its stdout's file removed, as any no record names. A secret goes back only by
 * `keepHome`'s compare-and-swap, so a stale copy never wins (a key run's home carries
 * none). One whose engine is not served here, or named otherwise (an
 * earlier runner's, `run_<id>`), is left as it is, never guessed at.
 */
export async function reclaimHomes(layout: DeviceLayout,
                                   live: readonly Pick<StartDoc, "run">[]): Promise<void> {
  const own = new Set(live.map((each) => each.run));
  const clis = dirname(cliRecord(layout, "x"));
  const left = new Set<string>();
  for (const run of existsSync(clis) ? readdirSync(clis).sort() : []) {
    if (own.has(run)) {
      continue;
    }
    if (await endGroup(`${clis}/${run}`)) {
      remove(stdoutOf(layout, run));
      remove(`${clis}/${run}`);
    } else {
      left.add(run);
      console.error(`run ${run}'s CLI may still run: its record names a process group not ` +
                    "shown to be that CLI's, or one that outlived its SIGKILL, so nothing is " +
                    "signalled and its home stays until a later reclaim finds it gone");
    }
  }
  // A stdout's file no record names: its runner killed between its CLI's spawn and its
  // record (`spawnFollowed` makes the file first), so it goes as that CLI's home does.
  const outs = dirname(stdoutOf(layout, "x"));
  for (const run of existsSync(outs) ? readdirSync(outs).sort() : []) {
    if (!own.has(run) && !left.has(run)) {
      remove(stdoutOf(layout, run));
    }
  }
  const records = served();
  sweepAside(runnerOnly(layout, "homes"));
  for (const name of listed(layout.homes).sort()) {
    const [, engine = "", run = ""] = KEY_HOME.exec(name) ?? [];
    const rec = records.get(engine);
    if (rec !== undefined && !left.has(run) && !own.has(run)) {
      const home = homeOf(layout, name);
      await keepHome(layout, home, rec);
      dropHome(layout, home);
    }
  }
}

/**
 * The files each key run's home here holds, by its engine: a home not yet kept back into the
 * engine's store, a live run's or one a stopped runner left while its CLI's group may still
 * run (`reclaimHomes`). A key run's home holds only its run's sessions (`makeHome`), and goes
 * only once kept back (`keepHome`, then `dropHome`), so an id with a file in one is not yet in
 * the store, and stays owed (`Owed`); no staging reads one.
 */
function unkept(layout: DeviceLayout): Map<string, string[]> {
  const held = new Map<string, string[]>();
  for (const name of listed(layout.homes)) {
    const engine = KEY_HOME.exec(name)?.[1];
    if (engine !== undefined) {
      held.set(engine, [...(held.get(engine) ?? []), ...sortedWalk(homeOf(layout, name))]);
    }
  }
  return held;
}

/**
 * The agents whose scratch is in use here: each live run's (`live`), and each a stopped
 * runner's CLI may still be writing for, its record's group not shown gone (`groupLeft`), as
 * `reclaimHomes` keeps that CLI's home. So pruning never lets either go.
 */
function busyAgents(layout: DeviceLayout, live: readonly StartDoc[]): Set<string> {
  const clis = dirname(cliRecord(layout, "x"));
  const agents = new Set(live.map((each) => each.agent));
  for (const run of existsSync(clis) ? readdirSync(clis) : []) {
    const { agent } = readRecord(`${clis}/${run}`);
    if (agent !== null && groupLeft(`${clis}/${run}`) !== "gone") {
      agents.add(agent);
    }
  }
  return agents;
}

/** What a run here is handed by its device. */
export interface RunPlace {
  readonly layout: DeviceLayout;
  /** The run's calls to the doors, the device's key and the run's secret put on. */
  readonly send: Send;
  /** Where its CLI calls its doors here (the forwarder's origin). */
  readonly doors: string;
  readonly serial: Serial;
  /** The sessions the device's live runs write now. */
  readonly writing: Writing;
  /**
   * The starts of the runs live in this runner now (`DeviceRunner#runs`), this one among them:
   * their CLIs and homes their own (`reclaimHomes`), their agents' scratch in use
   * (`pruneScratch`).
   */
  readonly live: () => readonly StartDoc[];
  /** The hook program's text (built into the runner's bundle) and its SHA-256. */
  readonly program: HookProgram;
  /** How this computer keeps a run to its own paths, or why it can't (`confine.ts`). */
  readonly confinement: Confinement;
  /**
   * The folders the owner granted this computer's runs as the run was launched, each taken
   * at its start only while `heldFolders` lets it through (`folders.ts`).
   */
  readonly folders: readonly string[];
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
  /**
   * The sessions it owes (`#owe`), by `owedKey`: its start's, and each its CLI reported
   * (`readEvent`), a new conversation's or a pi fork's.
   */
  readonly #owed = new Map<string, Owed>();
  /** Its CLI's reported ids being owed, in the sync's turn; its end awaits them. */
  #owing: Promise<unknown> = Promise.resolve();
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
    let rec: Served | null = null;
    try {
      if (this.#place.confinement.state !== "held") {
        this.#refuse("device_unconfined");
      }
      rec = record(this.start.engine);
      if (!installedAt(layout.engines, rec)) {
        this.#refuse("engine_not_installed");
      }
      // The room first, before anything the run writes (its hook's checks, its sync-in's
      // mirror, its CLI): on a disk its scratch filled, the user's writes fail where root's
      // (the sandbox's runner) would not, and a run failing before the pruning would never let
      // that scratch go (`device-scratch-disk.md`).
      const cleared = pruneScratch(layout, readIndex(layout), Date.now(),
                                   busyAgents(layout, this.#place.live()));
      if (cleared !== null) {
        this.outbox.push(cleared);
      }
      const hook = await this.#hookOf(rec);
      await serial.run("sync", () => this.#syncIn(client, place, rec!));
      synced = true;
      await this.#owe(rec, this.start.session_id);
      await this.#resume(client, place, rec);
      exitCode = this.#kind() === "engine"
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
        const owing = await this.#owing.then(() => null, (error: unknown) => error);
        if (synced) {
          await this.#mirrored(async (mirror) => {
            const atoms = this.#atoms();
            await this.#stage(mirror, atoms);
            const startedAt = Date.now();
            reportSync(this.outbox, await syncOut(client, place, mirror, this.start.lease,
                                                  atoms) as SyncReport | null, startedAt);
            remove(place.sessionsOut);
          });
        }
        if (owing !== null) {
          throw owing;
        }
      } catch (error) {
        this.outbox.push(error instanceof SyncFenced ? { type: "ta.sync_fenced" }
          : { type: "ta.runner_error", message: String(error) });
        exitCode = exitCode === 0 ? 1 : exitCode;
      } finally {
        for (const each of this.#owed.values()) {
          this.#place.writing.delete(each);
        }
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
              hook: { tools: string[]; digest: string } | undefined, reach: Reach):
      Promise<void> {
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
    const at: CheckAt = { layout: this.#place.layout, digest: hook.digest,
                          as: (argv) => this.#confined(reach, argv) };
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

  /** `act` on the device's mirror, under the sync's turn. */
  #mirrored<T>(act: (mirror: Mirror) => T | Promise<T>): Promise<T> {
    return this.#place.serial.run("sync", async () => {
      const mirror = openMirror(this.#mirror());
      try {
        return await act(mirror);
      } finally {
        mirror.close();
      }
    });
  }

  /** Which of its engine's session homes the run's sessions stay in between runs. */
  #kind(): HomeKind {
    return this.start.credential === "vendor_login" ? "engine" : "store";
  }

  /**
   * A resume's session in the run's session home before its CLI starts (the core's
   * `storeResume`): gathered from the engine's other home here, then fetched from the owner's
   * files where the home lacks it or holds it stale, by the device's own calls under the
   * sync's turn.
   */
  async #resume(client: SyncClient, place: Place, rec: Served): Promise<void> {
    const { layout } = this.#place;
    const homes = sessionHomes(layout, rec);
    const kind = this.#kind();
    const session = this.start.session_id;
    reportUnmade(this.outbox, await storeResume(
      layout, this.start.run, rec, this.start.authority, session,
      agentFolder(layout.workspace, this.start.agent), homes[kind],
      homes[kind === "engine" ? "store" : "engine"], {
      fetch: (have) => this.#mirrored(async (mirror) => {
        safeDirs("/", place.sessionsIn, 0o700);
        return await fetchSessions(client, place, mirror, rec.id, resumePaths(rec, session),
                                   new Map(Object.entries(have)));
      }),
      took: (took, cursor) => this.#mirrored((mirror) => tookSessions(mirror, took, cursor)),
      known: (paths) => this.#mirrored((mirror) => heldOf(mirror, paths)),
    }));
  }

  /**
   * `sid`'s session owed (`Owed`) from the moment it can have bytes here, under the sync's
   * turn: the start's before its resume and CLI, each its CLI reports as its line arrives. A
   * run cut short before its staging (the app quit, the computer shut down) so leaves it owed:
   * a vendor run's is staged from the engine's home at the device's next run of any
   * conversation; a key run's from the store once its own home is kept back into it
   * (`reclaimHomes`, as a runner opens or a run stages and finds its CLI ended), and it stays
   * owed till then, however many runs stage meanwhile (`unkept`).
   */
  #owe(rec: Served, sid: string | null): Promise<void> {
    // An id no session file can be named by (`SESSION_ID`) has none to stage.
    if (sid === null || !SESSION_ID.test(sid)) {
      return Promise.resolve();
    }
    const each: Owed = { engine: rec.id, sid };
    if (this.#owed.has(owedKey(each))) {
      return Promise.resolve();
    }
    this.#owed.set(owedKey(each), each);
    this.#place.writing.add(each);
    const { layout, serial } = this.#place;
    return serial.run("sync", async () => {
      const owed = readOwed(layout);
      if (!owed.some((one) => owedKey(one) === owedKey(each))) {
        writeOwed(layout, [...owed, each]);
      }
    });
  }

  /**
   * The run's sessions staged out by their ids (`device-sync.md`), never the rest of a home
   * the user's own CLI may share: those it owes (`#owe`) and each the owed set names, from
   * both of its engine's homes here, but one another live run here writes (`Writing`), which
   * is that run's to stage. An id stays owed while a file of it is unsent, or a key run's home
   * here not yet kept back holds one (`unkept`), which is never read: so a staging refused or
   * cut short is offered again at this device's next run of any conversation, and a cut-short
   * key run's session once its home is kept back. A session holding a secret's bytes is
   * refused, as the sandbox's is.
   */
  async #stage(mirror: Mirror, atoms: readonly string[]): Promise<void> {
    const { layout, writing } = this.#place;
    safeDirs("/", layout.state, 0o700);  // the staging's seen files and the owed set
    // A key run's home left while its CLI's group may live, kept back once it is gone.
    await reclaimHomes(layout, this.#place.live());
    const records = served();
    const entries = [...new Map([...readOwed(layout), ...this.#owed.values()]
      .filter((each) => records.has(each.engine))
      .map((each) => [owedKey(each), each])).values()];
    const others = (each: Owed) =>
      writing.count(each) > (this.#owed.has(owedKey(each)) ? 1 : 0);
    const ours = entries.filter((each) => !others(each));
    const sources = [...new Set(ours.map((each) => each.engine))].flatMap((engine) => {
      const own = records.get(engine)!;
      const kept = ours.filter((each) => each.engine === engine)
        .flatMap((each) => resumePaths(own, each.sid));
      return Object.values(sessionHomes(layout, own))
        .map((home): SessionSource => ({ rec: own, home, kept }));
    });
    const staged = await stageSessions(
      layout, this.start.authority, this.start.run, atoms,
      (paths) => Promise.resolve(heldOf(mirror, paths)), sources);
    for (const path of staged.refused) {
      this.outbox.push({ type: "ta.sync_refused", path, code: "secret_bytes" });
    }
    reportUnmade(this.outbox, staged);
    const { unsent } = staged;
    const held = unkept(layout);
    writeOwed(layout, [...entries.filter(others), ...ours.filter((each) =>
      (held.get(each.engine) ?? []).some((rel) =>
        isKept(resumePaths(records.get(each.engine)!, each.sid), rel))
      || unsent.some((session) => session.rec.id === each.engine
        && isKept(resumePaths(session.rec, each.sid), session.rel)))]);
  }

  /**
   * The owner's files synced in and the agent's skills projected, under the sync's turn, what
   * of either could not be made here told.
   */
  async #syncIn(client: SyncClient, place: Place, rec: Served): Promise<void> {
    const { layout } = this.#place;
    safeDirs("/", layout.sync, 0o700);
    safeDirs("/", layout.workspace, 0o700);
    const mirror = openMirror(this.#mirror());
    const left = await syncIn(client, place, mirror).finally(() => { mirror.close(); });
    const projected = `${layout.sync}/projected-${this.start.agent}.json`;
    const previous = existsSync(projected)
      ? JSON.parse(readFileSync(projected, "utf8")) as string[] : [];
    const made = project(layout.workspace, this.start.agent, rec.cli.definition.skills.paths,
                         previous, left);
    safeWrite(layout.sync, projected, new TextEncoder().encode(JSON.stringify(made)), 0o600);
    reportUnmade(this.outbox, left.report());
  }

  /**
   * A key run's own home, made fresh from the engine's store, given the system's keychain view
   * as the engine's home is (`homeKeychain`), and kept back into the store.
   */
  async #keyRun(rec: Served, hook: { tools: string[]; digest: string } | undefined):
      Promise<number> {
    const { layout } = this.#place;
    const home = await makeHome(layout, keyHomeName(rec, this.start.run), rec, false,
                                this.start.session_id);
    try {
      homeKeychain(home);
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
    const { layout, confinement } = this.#place;
    return (await policyTier(deviceSystem(), statusesOnce(layout, confinement)))
      .includes(rec.id);
  }

  /**
   * `argv` kept to `reach` (`confine.ts`); a runner that can't keep it refused the run as it
   * began (`run`), so here one throws.
   */
  #confined(reach: Reach, argv: readonly string[]): string[] {
    const { confinement } = this.#place;
    if (confinement.state !== "held") {
      throw new Error(`a run here is never started unconfined (${confinement.state})`);
    }
    return confinement.wrap(reach, argv);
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
    const folders = heldFolders(this.#place.folders,
                                ownPaths(runnerOwn(layout)));
    // Its agent's scratch, the user's alone, kept between its runs as a cache, made and marked
    // used (old scratch was let go at the run's start, `run`).
    const scratch = scratchOf(layout, this.start.agent);
    safeDirs("/", scratch, 0o700);
    markUsed(readIndex(layout), this.start.agent, Date.now());
    const call = this.#invoked(() => invocation(rec, relocated(this.start, this.#place.doors),
                                                process.env, {
      layout, home, sessions: sessionHomes(layout, rec)[this.#kind()].dir, system, folders,
      skills: [...skillsOf(layout.workspace, this.start.agent).values()],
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
    const reach = runReach(layout, home, scratch, system, program, folders);
    await this.#held(rec, call, home, system, hook, reach);
    let altered = false;
    const fenced = fencedPaths(rec, home, deviceSystem(), hook !== undefined);
    const holds = async () => {
      const reported = await this.#tier(rec);
      return tierCovers(rec.cli.decide, this.start.credential, reported)
        && tierCovers(rec.cli.definition.hooks, this.start.credential, reported);
    };
    // Held until its CLI's end: its hooks' dispatchers end at its close, wherever its engine
    // put them (a session of their own, outside the CLI's group, `core/hooks.ts`).
    const release = await holdRun(system, null);
    // The fence first: who is signed in, the files' digests and their watches are its
    // baseline, so a change from here on is a change it sees.
    let fence: Fence;
    try {
      fence = new Fence([system, ...(program === null ? [] : [program]), ...fenced.paths], () => {
        altered = true;
        this.cancel();
      }, undefined, fenced.signin.length === 0 ? null : {
        paths: fenced.signin, holds, ...(fenced.who === null ? {} : { who: fenced.who }) });
    } catch (error) {
      release();
      throw error;
    }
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
      const code = await this.#spawn(call, rec, reach);
      if (altered || !await fence.held()) {
        this.#refuse("rules_altered");
      }
      return code;
    } finally {
      fence.close();
      release();
    }
  }

  /**
   * The CLI spawned by `call`, kept to `reach`, its lines its frames and its session ids, to
   * its exit.
   */
  async #spawn(call: Invocation, rec: Served, reach: Reach): Promise<number> {
    const cli = spawnFollowed(this.#confined(reach, call.argv), {
      cwd: call.cwd, env: call.env, stdin: call.stdin === null ? "ignore" : "pipe" },
    Number.POSITIVE_INFINITY, stdoutOf(this.#place.layout, this.start.run), (line) => {
      if (line.trim() !== "") {
        const event = lineEvent(line);
        this.outbox.push(event, Date.now(), answerFields(rec.cli.engine.events));
        const { session_id } = readEvent(rec.cli.engine.events, event);
        this.#owing = Promise.all([this.#owing, this.#owe(rec, session_id)]);
      }
    });
    // Named at once, with no await before it, so a runner stopped from here on leaves it named
    // for the next to end (`reclaimHomes`); a spawn that failed has no process to name.
    this.#cli = cli;
    const named = cliRecord(this.#place.layout, this.start.run);
    try {
      if (cli.child.pid !== undefined) {
        safeDirs("/", dirname(named), 0o700);
        safeWrite(dirname(named), named, new TextEncoder().encode(
          `${processLine(cli.child.pid)}\n${this.start.agent}\n`), 0o600);
      }
    } catch (error) {
      // Unnamed, it would outlive a stopped runner unseen, and a key run's home would be kept
      // back under it: it is stopped, its stderr let run out so its close comes, and its end
      // awaited before the run's.
      cli.child.stdin?.on("error", () => undefined);
      cli.child.stderr?.resume();
      cli.stop();
      await cli.exit.catch(() => undefined);
      this.#cli = null;
      throw error;
    }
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
    const code = await cli.exit;
    remove(named);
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
