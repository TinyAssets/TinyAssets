/**
 * A small disk of a Mac's own kind for a suite's tests, never the runner's boot volume: an APFS
 * image made with `hdiutil`, so only macOS has one. `fold.test.ts` syncs on disks that fold
 * names, and `scratch-disk.test.ts` runs a device on a disk it fills until it is low.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll } from "vitest";

function hdiutil(...args: string[]): void {
  const done = spawnSync("hdiutil", args, { encoding: "utf8" });
  if (done.status !== 0) {
    throw new Error(`hdiutil ${args[0]} failed: ${done.stderr || String(done.error)}`);
  }
}

/**
 * A 32 MiB APFS image of `format`, made and attached for the calling suite's tests and detached
 * after them: where it is mounted. Each image is made in hooks of its own, since `hdiutil` takes
 * a few seconds to make and attach one: within one hook's budget (`ci/classes.ts`, never under
 * 10 s), which two in one hook would not leave room in.
 */
export function diskImage(format: "APFS" | "Case-sensitive APFS"): () => string {
  let root = "";
  let mount = "";
  let attached = false;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "disk-"));
    mount = join(root, "disk");
    mkdirSync(mount);
    const file = join(root, "disk.sparseimage");
    hdiutil("create", "-quiet", "-size", "32m", "-type", "SPARSE", "-fs", format,
            "-volname", "disk", file);
    hdiutil("attach", "-quiet", "-nobrowse", "-mountpoint", mount, file);
    attached = true;
  });
  afterAll(() => {
    if (attached) {
      hdiutil("detach", "-quiet", "-force", mount);
    }
    rmSync(root, { recursive: true, force: true });
  });
  return () => mount;
}
