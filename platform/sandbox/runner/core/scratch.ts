/**
 * The agents' scratch let go when its disk is low, at every place a run runs on (the
 * scratch-versus-storage design, 2026-11-03; `device-scratch-clear.md`): one rule, which the
 * sandbox's shell (`../runner.ts` `scratchFor`) and the device's (`desktop/runner/run.ts`) run
 * before each run, each with its `Layout`.
 *
 * - **Scratch** is one folder an agent (`scratchOf`), outside the owner's files: never synced
 *   nor counted, kept between runs as a cache.
 * - **Pressure.** Before a run starts, the free space of the disk the scratch is on is read
 *   (`statfs`, the room a user may take). Below the low water (a tenth of that disk), the least
 *   recently used agents' scratch goes first, never a live run's agent, until the free space is
 *   back above it. Nothing goes by age alone: scratch is a cache, and only the disk's own
 *   pressure lets it go. What went is told to the agent and the owner (`ScratchCleared`, which
 *   the app says in words by its place), and their storage is unaffected.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync, statSync, utimesSync,
         writeFileSync } from "node:fs";
import { join } from "node:path";

import type { EnginePlace } from "../../../contract/src/sandbox";

// Spelled with its `.ts`: the desktop's scripts load the core in Node as it is
// (`desktop/guards/node.test.ts`).
import { listed, removeWithin, sweepAside } from "./fsafe.ts";
import { type Layout, runnerOnly, scratchOf } from "./layout.ts";

/**
 * The free share of the disk below which old scratch is let go before a run: a tenth. A
 * chosen threshold (`limits-audit.md`, "Not listed": it refuses nothing), the same at every
 * place: room for a run's working files (on the sandbox's 14.4 GB, about 1.4 GB, a large clone
 * and its build) before it starts; on the user's computer, the share below which their disk
 * is short and our cache gives way first.
 */
const LOW_WATER_SHARE = 0.1;

export interface Disk {
  readonly free_bytes: number;
  readonly total_bytes: number;
  readonly free_inodes: number;
  readonly total_inodes: number;
}

/** The disk `path` is on, as `statfs` reads it (space an unprivileged user may take). */
export function diskOf(path: string): Disk {
  const fs = statfsSync(path);
  return { free_bytes: fs.bavail * fs.bsize, total_bytes: fs.blocks * fs.bsize,
           free_inodes: fs.ffree, total_inodes: fs.files };
}

/** Whether the disk's free space is under the low water. */
export function low(disk: Disk): boolean {
  return disk.free_bytes < disk.total_bytes * LOW_WATER_SHARE;
}

/**
 * When each agent's scratch was last used: one stamp file an agent in the place's own state
 * (`dir`), its modification time the last use. Each stamp is written alone, so runs at once
 * never lose each other's (no file read, changed and written back).
 */
export interface ScratchIndex {
  readonly dir: string;
  used: Record<string, number>;
}

/** The place's stamps (`<state>/scratch-used`), made when missing. */
export function readIndex(layout: Layout): ScratchIndex {
  const dir = `${layout.state}/scratch-used`;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const used: Record<string, number> = {};
  for (const agent of readdirSync(dir)) {
    try {
      used[agent] = statSync(join(dir, agent)).mtimeMs;
    } catch {
      // gone meanwhile: another run let that scratch go
    }
  }
  return { dir, used };
}

/** `agent`'s scratch used at `now`: its stamp alone written. */
export function markUsed(index: ScratchIndex, agent: string, now: number): void {
  index.used[agent] = now;
  const stamp = join(index.dir, agent);
  writeFileSync(stamp, "", { mode: 0o600 });
  utimesSync(stamp, now / 1000, now / 1000);
}

function forget(index: ScratchIndex, agent: string): void {
  delete index.used[agent];
  rmSync(join(index.dir, agent), { force: true });
}

/**
 * When scratch was let go to free the disk: at which place, whose went, whose could not, and
 * the disk after, which the app says in words.
 */
export interface ScratchCleared {
  readonly type: "ta.scratch_cleared";
  readonly place: EnginePlace;
  /** Agents whose scratch went, least recently used first, to free the disk. */
  readonly evicted: readonly string[];
  /**
   * Agents whose scratch could not go: it holds what its user may not remove (a folder another
   * user owns), so the disk stays low until its owner removes that.
   */
  readonly uncleared: readonly string[];
  readonly freed_bytes: number;
  readonly free_bytes: number;
  readonly total_bytes: number;
}

/**
 * Old scratch at `layout` let go while its disk's free space is under the low water: the
 * least recently used first, never an agent in `live`. A live agent's scratch is in use, so it
 * is marked used `now`, as is one the index has never seen (its scratch came before the index
 * did). What the agent and the owner are told (the app's words, `doors/app/view.js`, say their
 * storage is unaffected and never offer an upgrade), or null when no agent's scratch went or
 * failed to.
 */
export function pruneScratch(layout: Layout, index: ScratchIndex, now: number,
                             live: ReadonlySet<string>): ScratchCleared | null {
  const area = runnerOnly(layout, "scratch");
  sweepAside(area);
  const agents = listed(layout.scratch);
  for (const agent of agents) {
    if (index.used[agent] === undefined || live.has(agent)) {
      markUsed(index, agent, now);
    }
  }
  for (const known of Object.keys(index.used)) {
    if (!agents.includes(known)) {
      forget(index, known);
    }
  }
  const oldest = Object.entries(index.used).filter(([agent]) => !live.has(agent))
    .sort(([, a], [, b]) => a - b).map(([agent]) => agent);
  if (oldest.length === 0) {
    return null;  // nothing to let go, so no disk to read: the area may not be made yet
  }
  const before = diskOf(layout.scratch);
  const evicted: string[] = [];
  const uncleared: string[] = [];
  for (const agent of oldest) {
    if (!low(diskOf(layout.scratch))) {
      break;
    }
    try {
      removeWithin(area, scratchOf(layout, agent));
    } catch (error) {
      // Its folder holds what its user may not remove (another's files): told, its error in
      // the log, and the agent marked used, so the next agent's goes and the next run is not
      // stopped at it.
      console.error(`${agent}'s scratch could not be cleared: ${String(error)}`);
      markUsed(index, agent, now);
      uncleared.push(agent);
      continue;
    }
    forget(index, agent);
    evicted.push(agent);
  }
  if (evicted.length === 0 && uncleared.length === 0) {
    return null;
  }
  const after = diskOf(layout.scratch);
  return { type: "ta.scratch_cleared", place: layout.place, evicted, uncleared,
           freed_bytes: Math.max(0, after.free_bytes - before.free_bytes),
           free_bytes: after.free_bytes, total_bytes: after.total_bytes };
}
