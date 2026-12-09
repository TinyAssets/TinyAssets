/**
 * The runner's lock (`pid-lock.ts`) refused by a taker that cannot read its boot's id. Linux
 * alone can hide the id from one process (a mount namespace over `/proc/sys/kernel/random`), so
 * this runs in the root suite only; the cases every system runs are `pid-lock.test.ts`'s.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { bootId } from "./pid-lock";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("the runner's lock", () => {
  it("is refused loudly, taking nothing over, by a taker that cannot read its boot id", () => {
    const dir = mkdtempSync(join(tmpdir(), "ta-lock-"));
    dirs.push(dir);
    const lock = join(dir, "lock");
    writeFileSync(lock, `1 ${bootId()}`);  // a live holder of this boot
    // The taker in a mount namespace of its own, its boot id hidden under a tmpfs.
    const taker = "const { tryLock } = await import(process.argv[1]); tryLock(process.argv[2]);";
    const done = spawnSync("unshare", [
      "--mount", "--propagation", "private", "--", "/bin/sh", "-c",
      'mount -t tmpfs tmpfs /proc/sys/kernel/random && exec "$0" --input-type=module -e "$1" ' +
        '"$2" "$3"',
      process.execPath, taker, join(import.meta.dirname, "pid-lock.ts"), lock,
    ], { encoding: "utf8" });
    expect(done.status, done.stderr).not.toBe(0);
    expect(done.stderr).toContain("boot_id");
    expect(readFileSync(lock, "utf8")).toBe(`1 ${bootId()}`);
    expect(readdirSync(dir)).toEqual(["lock"]);
  });
});
