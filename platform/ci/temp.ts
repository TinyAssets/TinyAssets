/**
 * The temp folder of a run of the tests, chosen once, in the process that starts the run, so
 * every process it starts inherits it: in memory on Linux, unless the run's caller named one.
 * A Workers pool's miniflare keeps every Durable Object, KV namespace, R2 bucket and cache as
 * SQLite files in a folder it makes under `os.tmpdir()`, and takes no other (the pool sets its
 * persist options); the tests, and the runner's boxes (`sandbox/runner/test/harness.ts`), make
 * their own temp folders there too. On a runner's disk they are as slow as its busiest
 * neighbour, which the calibration (`classes.ts`, CPU alone) never reads
 * (`docs/decisions/untangle-2026-11/ci-runner-drift.md`). Each project's config chooses it
 * (`project.ts`), and so does `sandbox/root-tests.mjs`, before its preflight and its boxes'
 * Node, so the preflight checks the folder the boxes use. macOS and Windows mount no memory
 * folder by default, and keep theirs.
 */
import { statfsSync } from "node:fs";

/** Linux's memory-backed folder, which every Linux host mounts. */
const MEMORY = "/dev/shm";
/** tmpfs's filesystem type, as `statfs(2)` gives it (`linux/magic.h` `TMPFS_MAGIC`). */
export const TMPFS = 0x01021994;
/**
 * The most a run keeps in its temp folder at once, in MiB: the owner's third sizes shard, the
 * largest measured (`ci-runner-drift.md`).
 */
const PEAK_MIB = 1194;
const MIB = 1024 * 1024;

type Statfs = (dir: string) => { type: number; bavail: number; bsize: number };

/**
 * The folder the run's caller named as its temp folder, as `os.tmpdir()` reads it (`TMPDIR`,
 * then `TMP`, then `TEMP`), or undefined when it named none.
 */
export function callersFolder(env: NodeJS.ProcessEnv): string | undefined {
  return [env["TMPDIR"], env["TMP"], env["TEMP"]].find((dir) => (dir ?? "") !== "");
}

/**
 * Sets `env`'s `TMPDIR` to Linux's memory folder when its caller named no temp folder, after
 * checking it is in memory and has room for the run; a folder the caller named is theirs, and
 * kept. Throws, naming the folder, the run's peak and the fix, when it has not: Docker gives a
 * container 64 MiB there by default, and a full one fails miniflare's writes as SQLite's
 * "database or disk is full", which names no folder.
 */
export function tempFolder(env: NodeJS.ProcessEnv = process.env,
                           platform: NodeJS.Platform = process.platform,
                           statfs: Statfs = statfsSync): void {
  if (platform !== "linux" || callersFolder(env) !== undefined) {
    return;
  }
  const found = statfs(MEMORY);
  const free = Math.floor((found.bavail * found.bsize) / MIB);
  if (found.type !== TMPFS || free < PEAK_MIB) {
    throw new Error(
      `the tests' temp folder, ${MEMORY}, ` +
      (found.type === TMPFS ? `has ${free} MiB free` : "is not in memory (not a tmpfs)") +
      `, and a run keeps up to ${PEAK_MIB} MiB there (miniflare's storage and the tests' ` +
      "temp files, untangle-2026-11/ci-runner-drift.md). Set TMPDIR to a folder with room " +
      `(in memory, or they wait on the disk), or give ${MEMORY} more (Docker: --shm-size=2g).`);
  }
  env["TMPDIR"] = MEMORY;
}
