/**
 * The core's process starter: each process the runner, the template's probes or an install
 * starts is started here (`spawnBounded`), so a probe judges the code a run runs. It reads no
 * record and no wire, so what starts a process carries nothing else of the runner.
 */
import { type ChildProcess, spawn, type SpawnOptions } from "node:child_process";

import { HEARTBEAT_MS } from "../../../contract/src/limits";

/** The exit of a CLI killed (by `spawnBounded`'s stop or its bound): SIGTERM's. */
export const KILLED_BY_TERM = 128 + 15;
/**
 * A stopped CLI's grace between its SIGTERM and its group's SIGKILL: one heartbeat, so a
 * cancelled run's end reaches the object well inside the lease's TTL (`LEASE_TTL_MS`), its
 * runner's last post included.
 */
export const KILL_GRACE_MS = HEARTBEAT_MS;

/** A process `spawnBounded` started: its exit, and its stop. */
export interface Bounded {
  readonly child: ChildProcess;
  /** Its exit code once it closed (`KILLED_BY_TERM` when a signal ended it). */
  readonly exit: Promise<number>;
  /** SIGTERM to its process group, then SIGKILL of the group after `KILL_GRACE_MS`. */
  stop(): void;
}

/**
 * `argv` started in a process group of its own, stopped at `ms` (`Infinity`: never, as
 * `withLock`'s wait) as `stop` stops it. No kill outlives its close, so none reaches a
 * group that reused its id.
 */
export function spawnBounded(argv: readonly string[], opts: SpawnOptions, ms: number): Bounded {
  const child = spawn(argv[0]!, argv.slice(1), { ...opts, detached: true });
  let kill: ReturnType<typeof setTimeout> | null = null;
  // Its close, not its own exit: a child of it holding its output keeps the group live.
  let closed = false;
  const signal = (name: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, name);
    } catch {
      // gone already
    }
  };
  const stop = () => {
    if (child.pid === undefined || closed || kill !== null) {
      return;
    }
    signal("SIGTERM");
    kill = setTimeout(() => signal("SIGKILL"), KILL_GRACE_MS);
  };
  const bound = Number.isFinite(ms) ? setTimeout(stop, ms) : null;
  const exit = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      closed = true;
      if (bound !== null) {
        clearTimeout(bound);
      }
      if (kill !== null) {
        clearTimeout(kill);
      }
      resolve(code ?? KILLED_BY_TERM);
    });
  });
  return { child, exit, stop };
}
