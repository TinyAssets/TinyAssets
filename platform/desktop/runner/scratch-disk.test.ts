/**
 * A device run on a real disk that is low (`device-scratch-disk.md`): before its CLI starts,
 * the device lets its agents' scratch go by the core's rule (`sandbox/runner/core/scratch.ts`
 * `pruneScratch`, `run.ts` `#runCli`), the least recently used first until the disk has room,
 * never a live run's agent, and tells the owner and agent what went and what could not
 * (`ta.scratch_cleared`). The device's data and cache folders are on a small APFS image
 * (`test/disk-image.ts`), as on a Mac both are on the user's one disk, filled until the rule's
 * own `low` reads it low, so the threshold is the code's alone. Only macOS has the image; the
 * device's runs of the rule on a disk with room are `device.test.ts`'s, and the rule's let-go
 * on a Linux disk the core's (`core/scratch.test.ts`).
 */
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync,
         writeSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { until } from "../../ci/wait.ts";
import { scratchOf } from "../../sandbox/runner/core/layout.ts";
import { diskOf, low, markUsed, readIndex } from "../../sandbox/runner/core/scratch.ts";

import { DeviceRunner } from "./device.ts";
import { deviceLayout } from "./layout.ts";
import { diskImage } from "./test/disk-image.ts";
import { FakeDoors, installFake, KEY, keyStart, launch, PROGRAM, SECRET } from "./test/fakes.ts";
import { runUrls } from "../../contract/src/egress.ts";
import { HELD } from "./test/standins.ts";

const MIB = 1024 * 1024;

/** `file` written a MiB at a time, each on the disk before the next, until `enough()`. */
function write(file: string, enough: (written: number) => boolean): void {
  const fd = openSync(file, "a", 0o600);
  try {
    for (let written = 0; !enough(written); written += MIB) {
      writeSync(fd, Buffer.alloc(MIB, 0x5a));
      fsyncSync(fd);
    }
  } finally {
    closeSync(fd);
  }
}

// runs-in=platform-desktop-macos.yml:scratch-disk
describe.skipIf(process.platform !== "darwin")(
  "a device run on a low disk (needs a small APFS image: macOS, proved by " +
  "platform-desktop-macos.yml scratch-disk)", () => {
  const disk = diskImage("APFS");
  const doors = new FakeDoors();
  beforeAll(() => doors.open());
  afterAll(() => doors.close());

  it("lets the least recently used scratch go first until the disk has room, never its own " +
     "agent's, and tells what went and what could not", async () => {
    const layout = deviceLayout(join(disk(), "data"), join(disk(), "cache"), process.execPath);
    installFake(layout, "pi");
    // DIAGNOSTIC (to be removed): a run on the image while it has room.
    const first = `run_${"7".repeat(32)}`;
    const warm = await DeviceRunner.open({ layout, key: KEY, fetch: doors.fetch,
                                           program: PROGRAM, reattach: () => undefined,
                                           install: "proven", capacity: null,
                                           live: () => undefined, confinement: HELD,
                                           folders: [] });
    try {
      warm.link(true);
      await warm.frame(launch(keyStart("pi", "openai", { run: first,
                                                         urls: runUrls(first, SECRET) })));
      await until("the first run's end posted", () => doors.posted(first).end !== undefined);
    } finally {
      await warm.stop();
    }
    const roomy = { end: doors.posted(first).end, disk: diskOf(layout.scratch),
                    failed: doors.posted(first).frames.map((frame) => frame.event)
                      .filter((event) => String(event["type"]).startsWith("ta.")) };
    /** `agent`'s scratch, made and last used at `at`. */
    const scratch = (agent: string, at: number) => {
      const dir = scratchOf(layout, agent);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      markUsed(readIndex(layout), agent, at);
      return dir;
    };
    // Least recently used first: the run's own agent, live at its start; one holding a file
    // its user locked (Finder's Locked, `chflags uchg`), which no unprivileged user may
    // remove; one idle, holding half the disk; one used since.
    const OLD = Date.now() - 86_400_000;
    const own = join(scratch("main", OLD), "repo");
    write(own, (written) => written >= MIB);
    const locked = join(scratch("locked", OLD + 1000), "locked");
    write(locked, (written) => written >= MIB);
    execFileSync("/usr/bin/chflags", ["uchg", locked]);
    const half = diskOf(layout.scratch).total_bytes / 2;
    write(join(scratch("idle", OLD + 2000), "build"), (written) => written >= half);
    // Filled until the rule reads the disk low, then a MiB past it, so nothing the run writes
    // or removes before its prune (its sync-in, its home) lifts it back.
    const recent = join(scratch("recent", OLD + 3000), "build");
    write(recent, () => low(diskOf(layout.scratch)));
    write(recent, (written) => written >= MIB);
    expect(low(diskOf(layout.scratch))).toBe(true);

    const device = await DeviceRunner.open({ layout, key: KEY, fetch: doors.fetch,
                                             program: PROGRAM, reattach: () => undefined,
                                             install: "proven", capacity: null,
                                             live: () => undefined, confinement: HELD,
                                             folders: [] });
    try {
      device.link(true);
      await device.frame(launch(keyStart("pi", "openai")));
      await until("the run's end posted", () => doors.posted().end !== undefined);
    } finally {
      await device.stop();
    }

    const posted = doors.posted();
    const events = posted.frames.map((frame) => frame.event);
    // Its end, beside why it failed when it did: read, not guessed.
    expect({ roomy, low: diskOf(layout.scratch), end: posted.end, failed: events.filter((event) =>
      ["ta.runner_error", "ta.refused", "ta.sync_fenced"].includes(String(event["type"]))) })
      .toEqual({ end: { exit_code: 0 }, failed: [], roomy, low: diskOf(layout.scratch) });
    const after = diskOf(layout.scratch);
    const told = events.filter((event) => event["type"] === "ta.scratch_cleared");
    expect(told).toEqual([{ type: "ta.scratch_cleared", place: "device", evicted: ["idle"],
                            uncleared: ["locked"], freed_bytes: expect.any(Number),
                            free_bytes: expect.any(Number), total_bytes: after.total_bytes }]);
    expect(told[0]?.["freed_bytes"] as number).toBeGreaterThan(0);
    expect(low(after)).toBe(false);
    // The idle scratch and its stamp gone; the rest kept where they were, the locked file in
    // its folder, and nothing held aside.
    expect(readdirSync(layout.scratch).sort()).toEqual(["locked", "main", "recent"]);
    expect([existsSync(own), existsSync(locked), existsSync(recent)]).toEqual([true, true, true]);
    expect(Object.keys(readIndex(layout).used).sort()).toEqual(["locked", "main", "recent"]);
  });
});
