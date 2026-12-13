/**
 * A run's temp folder, where every Workers pool keeps its bindings' storage, is in memory on
 * Linux unless the run's caller named its own (`ci/temp.ts` `tempFolder`, which refuses a
 * memory folder that is missing or unreadable, not a tmpfs, under the room a run needs, or
 * runs no programs). This file imports nothing that makes a project, so what it reads is what
 * its run's config set before this worker started.
 *
 * Merge group 49120780847's doors leg and run 49121489777's dry-run ci leg failed at their
 * class timeouts on a runner whose disk was slow and whose CPU was not: the calibration read
 * them as usual, their guards ran at their usual times, and the tests that store were 6 to 25
 * times slower (`docs/decisions/untangle-2026-11/ci-runner-drift.md`).
 */
import { mkdtempSync, readdirSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { callersFolder, runsPrograms, tempFolder, TMPFS } from "../temp.ts";

/** `statfs` of a memory folder with `mib` MiB free. */
const memory = (mib: number) => () => ({ type: TMPFS, bavail: mib * 256, bsize: 4096 });
/** A folder that runs programs. */
const runs = () => null;

it("is in memory in a run on Linux, so no test's storage waits on the runner's disk", () => {
  // In memory, or named: by the run's caller, whose folder is theirs, or by the run's config,
  // which named Linux's memory folder once `tempFolder` found it a tmpfs with room.
  const named = callersFolder(process.env) !== undefined;
  expect(process.platform !== "linux" || statfsSync(tmpdir()).type === TMPFS || named,
         tmpdir()).toBe(true);
});

it("puts a run on Linux in memory when its caller named no temp folder", () => {
  const env: NodeJS.ProcessEnv = {};
  tempFolder(env, "linux", memory(2048), runs);
  expect(env["TMPDIR"]).toBe("/dev/shm");
});

it("runs a program of its own in a folder that allows it, and leaves nothing there", () => {
  const dir = mkdtempSync(join(tmpdir(), "ta-runs-"));
  try {
    expect(runsPrograms(dir)).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  expect(runsPrograms(join(tmpdir(), "ta-no-such-folder"))).toMatch(/ENOENT/);
});

it("keeps the temp folder a run's caller named, and changes nothing off Linux", () => {
  const unread = () => {
    throw new Error("statfs read");
  };
  for (const named of [{ TMPDIR: "/theirs" }, { TMP: "/theirs" }, { TEMP: "/theirs" }]) {
    const env: NodeJS.ProcessEnv = { ...named };
    tempFolder(env, "linux", unread, unread);
    expect(env).toEqual(named);
  }
  const env: NodeJS.ProcessEnv = {};
  tempFolder(env, "darwin", unread, unread);
  expect(env).toEqual({});
});

it("refuses a memory folder with less room than a run needs, naming it, the room and the fix",
   () => {
  const env: NodeJS.ProcessEnv = {};
  // Docker's default `--shm-size`.
  expect(() => tempFolder(env, "linux", memory(64), runs)).toThrow(
    /\/dev\/shm, has 64 MiB free\. A run needs 1433 MiB there, .*Set TMPDIR .*size=2g/);
  // The measured peak, 1,194 MiB, with less than a fifth more.
  expect(() => tempFolder(env, "linux", memory(1432), runs)).toThrow(/has 1432 MiB free/);
  expect(() => tempFolder(env, "linux", () => ({ type: 0xef53, bavail: 1 << 20, bsize: 4096 }),
                          runs)).toThrow(/\/dev\/shm, is not in memory \(not a tmpfs\)/);
  expect(env).toEqual({});
  tempFolder(env, "linux", memory(1433), runs);
  expect(env["TMPDIR"]).toBe("/dev/shm");
});

it("refuses a memory folder that runs no programs, naming it and the fix", () => {
  const env: NodeJS.ProcessEnv = {};
  // Docker's `/dev/shm`, mounted noexec.
  const noexec = () => "spawnSync /dev/shm/ta-exec-AbC123/probe EACCES";
  expect(() => tempFolder(env, "linux", memory(2048), noexec)).toThrow(
    /\/dev\/shm, runs no programs \(.*EACCES\)\. .*Set TMPDIR .*:exec,size=2g/);
  expect(env).toEqual({});
});

it("refuses a host with no memory folder, naming it and the fix", () => {
  const env: NodeJS.ProcessEnv = {};
  const none = () => {
    throw Object.assign(new Error("ENOENT: no such file or directory, statfs '/dev/shm'"),
                        { code: "ENOENT" });
  };
  expect(() => tempFolder(env, "linux", none, runs)).toThrow(
    /\/dev\/shm, cannot be read \(Error: ENOENT: .*\)\. A run needs 1433 MiB .*Set TMPDIR /);
  expect(env).toEqual({});
});
