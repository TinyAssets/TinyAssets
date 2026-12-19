/**
 * The sandbox's disk past its scratch (`scratch.ts`; the scratch's own rule is the core's,
 * `core/scratch.test.ts`), on real disks (a tmpfs each, in the suite's own mount namespace:
 * `statfs` reads it exactly, and a write past it meets a real `ENOSPC`): the stores' copies
 * go least recently changed while the disk is low, a disk still low is told plainly, never
 * with an upgrade, and a full disk never leaves the runner's state unwritten while its
 * reserve can go.
 */
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { diskOf } from "./core/scratch";
import { diskLow, keepReserve, letGoSessions, RESERVE_BYTES, writeOrRelease } from "./scratch";
import { disk } from "./test/harness";

const PAGE = 4096;

const disks: { remove(): void }[] = [];
afterEach(() => {
  for (const each of disks.splice(0)) {
    each.remove();
  }
});

/** A disk of `size`, where its root is. */
function room(size = "8m"): { root: string } {
  const made = disk(size);
  disks.push(made);
  return { root: made.dir };
}

describe("store copies let go", () => {
  /** Four held copies of 77 pages beside a file, leaving 90 of 2048 pages free: low. */
  function held() {
    const { root } = room();
    writeFileSync(join(root, "other"), Buffer.alloc(1650 * PAGE, 2));
    const copies = ([["old", 1], ["older", 0], ["new", 2], ["newer", 3]] as const).map(([name, mtime]) => {
      const local = join(root, name);
      writeFileSync(local, Buffer.alloc(77 * PAGE, 3));
      return { local, size: 77 * PAGE, mtime_ms: mtime };
    });
    return { root, copies };
  }

  it("lets the least recently changed go while the disk is low, and stops once it is not", () => {
    const { root, copies } = held();
    expect(letGoSessions(root, copies)).toBe(2 * 77 * PAGE);
    expect(copies.map((copy) => existsSync(copy.local))).toEqual([false, false, true, true]);
    expect(diskLow(0, diskOf(root))).toBeNull();
  });

  it("lets none go while the disk has room, and says a disk still low with the store's bytes",
     () => {
    const { root, copies } = held();
    expect(letGoSessions(root, [])).toBe(0);
    expect(diskLow(9, diskOf(root))).toEqual({ type: "ta.disk_low", store_bytes: 9,
                                               free_bytes: diskOf(root).free_bytes,
                                               total_bytes: 2048 * PAGE });
    rmSync(join(root, "other"));
    expect(letGoSessions(root, copies)).toBe(0);
    expect(copies.every((copy) => existsSync(copy.local))).toBe(true);
  });
});

describe("the runner's room on the disk", () => {
  /** The disk filled to its last byte, past what is already on it. */
  const fill = (dir: string) => {
    for (let n = 0; ; n++) {
      try {
        writeFileSync(join(dir, `fill-${n}`), Buffer.alloc(1024 * 1024));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOSPC") {
          throw error;
        }
        return;
      }
    }
  };

  it("lets its reserve go and writes again when the disk is full", () => {
    // Room for the reserve and as much again: it is made, at its whole size.
    const { root } = room("520m");
    const reserve = join(root, "reserve");
    expect(keepReserve(reserve)).toBe(true);
    expect(statSync(reserve).size).toBe(RESERVE_BYTES);
    fill(root);
    let tries = 0;
    expect(writeOrRelease(() => {
      tries += 1;
      writeFileSync(join(root, "state.json"), Buffer.alloc(64 * 1024));
    }, reserve)).toBe(true);
    expect([tries, existsSync(reserve), statSync(join(root, "state.json")).size])
      .toEqual([2, false, 64 * 1024]);
  });

  it("goes on with its state in memory when even that is not enough", () => {
    const { root } = room();
    fill(root);
    expect(writeOrRelease(() => {
      writeFileSync(join(root, "state.json"), Buffer.alloc(64 * 1024));
    }, join(root, "reserve"))).toBe(false);
    expect(() => writeOrRelease(() => { throw new Error("EACCES"); }, join(root, "reserve")))
      .toThrow("EACCES");
  });

  it("is made only when the disk has room for it and more", () => {
    // Under twice the reserve: none is made, and nothing is written.
    const { root } = room("500m");
    const reserve = join(root, "reserve");
    expect(keepReserve(reserve)).toBe(false);
    expect(existsSync(reserve)).toBe(false);
    expect(readdirSync(root)).toEqual([]);
  });
});
