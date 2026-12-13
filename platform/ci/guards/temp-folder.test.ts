/**
 * A run's temp folder, where every Workers pool keeps its bindings' storage, is in memory on
 * Linux unless the run's caller named its own (`ci/temp.ts` `tempFolder`, which refuses a
 * memory folder without room). This file imports nothing that makes a project, so what it
 * reads is what its run's config set before this worker started.
 *
 * Merge group 49120780847's doors leg and run 49121489777's dry-run ci leg failed at their
 * class timeouts on a runner whose disk was slow and whose CPU was not: the calibration read
 * them as usual, their guards ran at their usual times, and the tests that store were 6 to 25
 * times slower (`docs/decisions/untangle-2026-11/ci-runner-drift.md`).
 */
import { statfsSync } from "node:fs";
import { tmpdir } from "node:os";

import { expect, it } from "vitest";

import { callersFolder, tempFolder, TMPFS } from "../temp.ts";

/** `statfs` of a memory folder with `mib` MiB free. */
const memory = (mib: number) => () => ({ type: TMPFS, bavail: mib * 256, bsize: 4096 });

it("is in memory in a run on Linux, so no test's storage waits on the runner's disk", () => {
  // In memory, or named: by the run's caller, whose folder is theirs, or by the run's config,
  // which named Linux's memory folder once `tempFolder` found it a tmpfs with room.
  const named = callersFolder(process.env) !== undefined;
  expect(process.platform !== "linux" || statfsSync(tmpdir()).type === TMPFS || named,
         tmpdir()).toBe(true);
});

it("puts a run on Linux in memory when its caller named no temp folder", () => {
  const env: NodeJS.ProcessEnv = {};
  tempFolder(env, "linux", memory(2048));
  expect(env["TMPDIR"]).toBe("/dev/shm");
});

it("keeps the temp folder a run's caller named, and changes nothing off Linux", () => {
  const unread = () => {
    throw new Error("statfs read");
  };
  for (const named of [{ TMPDIR: "/theirs" }, { TMP: "/theirs" }, { TEMP: "/theirs" }]) {
    const env: NodeJS.ProcessEnv = { ...named };
    tempFolder(env, "linux", unread);
    expect(env).toEqual(named);
  }
  const env: NodeJS.ProcessEnv = {};
  tempFolder(env, "darwin", unread);
  expect(env).toEqual({});
});

it("refuses a memory folder with less room than a run's peak, naming it, the peak and the fix",
   () => {
  const env: NodeJS.ProcessEnv = {};
  // Docker's default `--shm-size`.
  expect(() => tempFolder(env, "linux", memory(64))).toThrow(
    /\/dev\/shm, has 64 MiB free, and a run keeps up to 1194 MiB there .*Set TMPDIR .*--shm-size/);
  expect(() => tempFolder(env, "linux", memory(1193))).toThrow(/has 1193 MiB free/);
  expect(() => tempFolder(env, "linux", () => ({ type: 0xef53, bavail: 1 << 20, bsize: 4096 })))
    .toThrow(/\/dev\/shm, is not in memory \(not a tmpfs\)/);
  expect(env).toEqual({});
  tempFolder(env, "linux", memory(1194));
  expect(env["TMPDIR"]).toBe("/dev/shm");
});
