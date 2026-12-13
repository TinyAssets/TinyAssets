/**
 * A run's temp folder is in memory on Linux, where every Workers pool keeps its bindings'
 * storage (`ci/project.ts` `inMemory`). This file imports nothing that makes a project, so
 * what it reads is what its run's config set before this worker started.
 *
 * Merge group 49120780847's doors leg and run 49121489777's dry-run ci leg failed at their
 * class timeouts on a runner whose disk was slow and whose CPU was not: the calibration read
 * them as usual, their guards ran at their usual times, and the tests that store were 6 to 25
 * times slower (`docs/decisions/untangle-2026-11/ci-runner-drift.md`).
 */
import { statfsSync } from "node:fs";
import { tmpdir } from "node:os";

import { expect, it } from "vitest";

/** tmpfs's filesystem type, as `statfs(2)` gives it (`linux/magic.h` `TMPFS_MAGIC`). */
const TMPFS = 0x01021994;

it("is in memory in a run on Linux, so no test's storage waits on the runner's disk", () => {
  expect(statfsSync(tmpdir()).type === TMPFS, tmpdir()).toBe(process.platform === "linux");
});
