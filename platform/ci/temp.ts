/**
 * The temp folder of a run of the tests, chosen once, in the process that starts the run, so
 * every process it starts inherits it: in memory on Linux, unless the run's caller named one.
 * A Workers pool's miniflare keeps every Durable Object, KV namespace, R2 bucket and cache as
 * SQLite files in a folder it makes under `os.tmpdir()`, and takes no other (the pool sets its
 * persist options); the tests, and the runner's boxes (`sandbox/runner/test/harness.ts`), make
 * their own temp folders there too. On a runner's disk they are as slow as its busiest
 * neighbour, which the calibration (`classes.ts`, CPU alone) never reads
 * (`docs/decisions/untangle-2026-11/ci-runner-drift.md`). Each project's config chooses it
 * (`project.ts`), and so does `sandbox/root-tests.mjs`, before its sweep, its preflight and its
 * boxes' Node, which it asks of the folder through `runsPrograms` (its preflight mounts a tmpfs
 * of its own there, and checks nothing of the folder). Each workerd outside Vitest has its
 * storage's home made where it is chosen: a memory leg's folder (`own-workerd.mjs`
 * `legFolder`) and the end-to-end tests' doors (`doors/test/e2e-doors.mjs` `startDoors`)
 * (`untangle-2026-11/legs-storage-memory.md`). A second call keeps the first's choice, as the
 * folder is then named. macOS and Windows mount no memory folder by default, and keep theirs.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Linux's memory-backed folder, which most Linux hosts mount. */
const MEMORY = "/dev/shm";
/** tmpfs's filesystem type, as `statfs(2)` gives it (`linux/magic.h` `TMPFS_MAGIC`). */
export const TMPFS = 0x01021994;
/**
 * The room a run needs in its temp folder, in MiB: the most one was measured to keep there at
 * once, 1,194 (the owner's third sizes shard, `ci-runner-drift.md`), and a fifth more, the
 * untangle skill's margin from a ceiling, so a run a little past the measured peak is refused
 * here, naming the fix, and does not fill the folder and fail as SQLite's "disk is full". It
 * is checked against what is free as the run starts and reserves nothing, so it covers one run
 * at a time: two started together on one host can each pass and fill it between them (heavy
 * runs take the host's run lock, the untangle skill).
 */
const NEED_MIB = 1433;
const MIB = 1024 * 1024;

type Statfs = (dir: string) => { type: number; bavail: number; bsize: number };

/**
 * Why a program in `dir` cannot be run, or null when one runs: a script of its own, 0755,
 * written in a folder of its own there, run once and removed. Some tests write tools in the
 * temp folder and run them (fake tools first on `PATH`, the runner's hooks, the boxes' Node);
 * in a folder mounted `noexec`, which Docker's `/dev/shm` is by default, each fails with
 * EACCES on an assertion that names no folder. Running one is what they do, so it is asked
 * directly, whatever forbids it: a mount option, a security module's policy, or a sandbox
 * kernel's own rules (`ci-runner-drift.md`).
 */
export function runsPrograms(dir: string): string | null {
  let probe: string | null = null;
  try {
    probe = mkdtempSync(join(dir, "ta-exec-"));
    const program = join(probe, "probe");
    writeFileSync(program, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const ran = spawnSync(program, [], { stdio: "ignore" });
    return ran.error === undefined && ran.status === 0 ? null
      : (ran.error?.message ?? `exit ${ran.status}`);
  } catch (error) {
    return String(error);
  } finally {
    if (probe !== null) {
      rmSync(probe, { recursive: true, force: true });
    }
  }
}

/**
 * The folder the run's caller named as its temp folder, as `os.tmpdir()` reads it (`TMPDIR`,
 * then `TMP`, then `TEMP`), or undefined when it named none.
 */
export function callersFolder(env: NodeJS.ProcessEnv): string | undefined {
  return [env["TMPDIR"], env["TMP"], env["TEMP"]].find((dir) => (dir ?? "") !== "");
}

/**
 * Sets `env`'s `TMPDIR` to Linux's memory folder when its caller named no temp folder, after
 * checking it is there, in memory, with room for the run, and runs programs; a folder the
 * caller named is theirs, and kept as it is, unchecked, as it was the run's folder before
 * this chose any. Throws, naming the folder, what a run needs and the fix, when it is not: a
 * minimal container or chroot may have none, Docker gives a container 64 MiB there, `noexec`,
 * by default, and a full one fails miniflare's writes as SQLite's "database or disk is full",
 * which names no folder.
 */
export function tempFolder(env: NodeJS.ProcessEnv = process.env,
                           platform: NodeJS.Platform = process.platform,
                           statfs: Statfs = statfsSync,
                           runs: (dir: string) => string | null = runsPrograms): void {
  if (platform !== "linux" || callersFolder(env) !== undefined) {
    return;
  }
  let problem: string | null;
  try {
    const found = statfs(MEMORY);
    const free = Math.floor((found.bavail * found.bsize) / MIB);
    problem = found.type !== TMPFS ? "is not in memory (not a tmpfs)"
      : free < NEED_MIB ? `has ${free} MiB free` : null;
  } catch (error) {
    problem = `cannot be read (${String(error)})`;
  }
  if (problem === null) {
    const why = runs(MEMORY);
    problem = why === null ? null : `runs no programs (${why})`;
  }
  if (problem !== null) {
    throw new Error(
      `the tests' temp folder, ${MEMORY}, ${problem}. A run needs ${NEED_MIB} MiB there, in ` +
      "memory, that runs programs (miniflare's storage and the tests' temp files at their " +
      "measured peak and a fifth more, and the tools some tests write there and run: " +
      "untangle-2026-11/ci-runner-drift.md). Set TMPDIR to such a folder (in memory, or they " +
      `wait on the disk), or give ${MEMORY} the room and exec (Docker: ` +
      `--tmpfs ${MEMORY}:exec,size=2g, as --shm-size keeps it noexec).`);
  }
  env["TMPDIR"] = MEMORY;
}
