/**
 * The agents' scratch let go when its disk is low (`scratch.ts`), the rule every place runs
 * with its layout, on real disks (a tmpfs each, in the suite's own mount namespace: `statfs`
 * reads it exactly): old scratch goes least recently used while the disk is low, never by age
 * alone and never a live run's agent, each agent's folder its layout's (`scratchOf`), and what
 * went is told with the place it went at.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SANDBOX } from "../sandbox";
import { asUser, giveUser, racing } from "../test/as-user";
import { disk } from "../test/harness";

import { removeWithin, type RunnerOnly } from "./fsafe";
import { type Layout, runnerOnly } from "./layout";
import { markUsed, pruneScratch, readIndex } from "./scratch";

/** This folder, which the code run as the user names its imports from. */
const HERE = import.meta.dirname;

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const PAGE = 4096;

const disks: { remove(): void }[] = [];
afterEach(() => {
  for (const each of disks.splice(0)) {
    each.remove();
  }
});

/**
 * A place's layout on a disk of 8 MiB, its scratch area holding each agent's `pages` of files
 * and its state the stamps, and `filler` pages beside them. 8 MiB is 2048 pages, so under
 * 204.8 free is low.
 */
function place(agents: Readonly<Record<string, number>>, filler = 0,
               kind: Layout["place"] = "sandbox") {
  const made = disk("8m");
  disks.push(made);
  const layout: Layout = { ...SANDBOX, place: kind, scratch: join(made.dir, "scratch"),
                           state: join(made.dir, "state") };
  for (const [agent, pages] of Object.entries(agents)) {
    mkdirSync(join(layout.scratch, agent, "repo"), { recursive: true });
    writeFileSync(join(layout.scratch, agent, "repo", "file"), Buffer.alloc(pages * PAGE, 1));
  }
  if (filler > 0) {
    writeFileSync(join(made.dir, "other"), Buffer.alloc(filler * PAGE, 2));
  }
  return { layout, index: readIndex(layout) };
}

/** The index's stamps, as the agents' last uses. */
function used(index: ReturnType<typeof readIndex>, at: Readonly<Record<string, number>>): void {
  for (const [agent, when] of Object.entries(at)) {
    markUsed(index, agent, when);
  }
}

describe("old scratch let go", () => {
  it("keeps scratch of any age while the disk has room", () => {
    const { layout, index } = place({ old: 1 });
    used(index, { old: NOW - 3650 * DAY });
    expect(pruneScratch(layout, index, NOW, new Set())).toBeNull();
    expect(readdirSync(layout.scratch)).toEqual(["old"]);
  });

  it("frees the least recently used while the disk is low, never a live run's agent, and " +
     "tells what went at which place", () => {
    // Four agents of 77 pages and 1650 pages beside them leave 90 free: one agent gone
    // leaves 167 (still low), two leave 244.
    const { layout, index } = place({ a: 77, b: 77, c: 77, d: 77 }, 1650, "device");
    used(index, { a: NOW - 1, b: NOW - 4, c: NOW - 3, d: NOW - 2 });
    const cleared = pruneScratch(layout, index, NOW, new Set(["b"]));
    // b is the oldest but live: c goes, then d.
    expect(cleared).toEqual({ type: "ta.scratch_cleared", place: "device", evicted: ["c", "d"],
                              uncleared: [], freed_bytes: 2 * 77 * PAGE, free_bytes: 244 * PAGE,
                              total_bytes: 2048 * PAGE });
    expect(readdirSync(layout.scratch).sort()).toEqual(["a", "b"]);
    expect(readdirSync(index.dir).sort()).toEqual(["a", "b"]);  // their stamps gone with them
  });

  it("keeps a live run's agent while the disk stays low after every other went", () => {
    // Two agents of 77 pages and 1800 beside them leave 94 free: a gone leaves 171, still low.
    const { layout, index } = place({ a: 77, b: 77 }, 1800);
    used(index, { a: NOW - 1, b: NOW - 2 });
    expect(pruneScratch(layout, index, NOW, new Set(["b"]))?.evicted).toEqual(["a"]);
    expect(readdirSync(layout.scratch)).toEqual(["b"]);
  });

  it("counts an agent the index never saw, and a live run's agent, as used now", () => {
    const { layout, index } = place({ new: 1, live: 1, idle: 1 });
    used(index, { live: NOW - DAY, idle: NOW - DAY });
    pruneScratch(layout, index, NOW, new Set(["live", "absent"]));
    expect(index.used).toEqual({ new: NOW, live: NOW, idle: NOW - DAY });
    expect(statSync(join(index.dir, "live")).mtimeMs).toBe(NOW);
  });

  it("forgets the stamp of scratch gone, and reads no disk with none to let go", () => {
    const { layout, index } = place({});
    used(index, { gone: NOW - DAY });
    // The area is not made: there is nothing to let go and no disk under it to read.
    expect(pruneScratch({ ...layout, scratch: join(layout.scratch, "unmade") }, index, NOW,
                        new Set())).toBeNull();
    expect(readdirSync(index.dir)).toEqual([]);
  });
});

/** A tree `remove` held aside to be removed (`fsafe.ts`), as a crash leaves it. */
const ASIDE = ".going-0123456789abcdef";

describe("a tree held aside to be removed", () => {
  // b's 77 pages and the left tree's 77 with 1720 beside them leave 174 free: low; with the
  // left tree gone, 251, not low.
  it("is swept as the scratch is pruned, so the disk it took is free and no agent need go",
     () => {
    const { layout, index } = place({ b: 77 }, 1720, "device");
    used(index, { b: NOW - 1 });
    mkdirSync(join(layout.scratch, ASIDE, "tree"), { recursive: true });
    writeFileSync(join(layout.scratch, ASIDE, "tree", "file"), Buffer.alloc(77 * PAGE, 4));
    expect(pruneScratch(layout, index, NOW, new Set())).toBeNull();
    expect(readdirSync(layout.scratch)).toEqual(["b"]);
  });
});

/** The place's scratch and state made the user's (`USER`), as a device's runner is. */
function owned(layout: Layout): void {
  giveUser(layout.scratch, layout.state);
}

/**
 * `pruneScratch` at `layout` run as `USER` (`asUser`), with `live`: what it returned, the index
 * after, and what it logged.
 */
function prunedAsUser(layout: Layout, live: readonly string[]) {
  const ran = asUser(HERE, `import { pruneScratch, readIndex } from "./scratch.ts";
const layout = JSON.parse(process.argv[2]);
const index = readIndex(layout);
const cleared = pruneScratch(layout, index, ${NOW}, new Set(JSON.parse(process.argv[3])));
console.log(JSON.stringify({ cleared, used: index.used }));`,
                     [JSON.stringify({ scratch: layout.scratch, state: layout.state,
                                       place: layout.place }), JSON.stringify(live)]);
  return { ...JSON.parse(ran.out) as { cleared: { evicted: string[];
                                                  uncleared: string[] } | null;
                                       used: Record<string, number> },
           logged: ran.logged };
}

describe("a tree removed by its own user, refused an entry", () => {
  it("in a folder only the runner reaches, sweeps first a tree held aside there that a crash " +
     "left, though its folders are 0555", () => {
    const { layout } = place({ go: 1 }, 0, "device");
    const stuck = join(layout.scratch, ASIDE, "tree", "pkg");
    mkdirSync(stuck, { recursive: true });
    const tree = join(layout.scratch, "go", "repo");
    owned(layout);
    chmodSync(stuck, 0o555);
    chmodSync(tree, 0o555);
    asUser(HERE, `import { removeWithin } from "./fsafe.ts";
import { runnerOnly } from "./layout.ts";
const layout = JSON.parse(process.argv[2]);
removeWithin(runnerOnly(layout, "scratch"), process.argv[3]);`,
           [JSON.stringify({ scratch: layout.scratch }), join(layout.scratch, "go")]);
    expect(readdirSync(layout.scratch)).toEqual([]);
  });

  it("anywhere else is refused it loudly, every mode as it was (`remove`, the sync's)", () => {
    const { layout } = place({ go: 1 }, 0, "device");
    const tree = join(layout.scratch, "go", "repo");
    owned(layout);
    chmodSync(tree, 0o555);
    const ran = asUser(HERE, `import { remove } from "./fsafe.ts";
try {
  remove(process.argv[2]);
  console.log("removed");
} catch (error) {
  console.log(error.code);
}`,
                       [join(layout.scratch, "go")]);
    expect(ran.out.trim()).toBe("EACCES");
    expect([statSync(tree).mode & 0o777, readdirSync(layout.scratch)]).toEqual([0o555, ["go"]]);
  });

  it("is only ever an entry of that folder, the folder a layout's scratch area or homes", () => {
    const { layout } = place({ go: 1 }, 0, "device");
    const area = runnerOnly(layout, "scratch");
    for (const tree of [join(area, "go", "repo"), join(area, "..", "state"), join(area, ASIDE),
                        layout.scratch, `${area}x/go`, join(layout.workspace, "go")]) {
      expect(() => removeWithin(area, tree)).toThrow("is not an entry of");
    }
    // @ts-expect-error: a path (the workspace's) is no folder only the runner reaches.
    const workspace: RunnerOnly = layout.workspace;
    expect([workspace, readdirSync(layout.scratch)]).toEqual([layout.workspace, ["go"]]);
  });

  it("is a home's as its run ends (`dropHome`), its CLI's cache in it 0555", () => {
    const { layout } = place({}, 0, "device");
    const homes = join(layout.scratch, "..", "homes");
    const cache = join(homes, "key-claude-code-r1", "go", "pkg");
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "go.mod"), "module example.com");
    giveUser(homes, layout.state);
    chmodSync(cache, 0o555);
    asUser(HERE, `import { dropHome } from "./session.ts";
dropHome(JSON.parse(process.argv[2]), process.argv[3]);`,
           [JSON.stringify({ homes, state: layout.state }), join(homes, "key-claude-code-r1")]);
    expect(readdirSync(homes)).toEqual([]);
  });
});

describe("old scratch let go by its own user, not root", () => {
  // Two agents of 77 pages and 1750 beside them leave 144 free: one gone leaves 221, not low.
  it("frees a tree whose folders it may not write, as Go's module cache makes them (0555)",
     () => {
    const { layout, index } = place({ go: 77, b: 77 }, 1750, "device");
    used(index, { go: NOW - 2, b: NOW - 1 });
    const cache = join(layout.scratch, "go", "pkg", "mod", "example.com@v1.0.0");
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "go.mod"), "module example.com");
    owned(layout);
    chmodSync(cache, 0o555);
    expect(prunedAsUser(layout, []).cleared?.evicted).toEqual(["go"]);
    expect(readdirSync(layout.scratch)).toEqual(["b"]);
  });

  it("tells what it could not free, left where it was, and lets the next go, the agent " +
     "marked used", () => {
    const { layout, index } = place({ b: 77 }, 1750, "device");
    const locked = join(layout.scratch, "theirs", "locked");
    mkdirSync(locked, { recursive: true });
    used(index, { theirs: NOW - 2, b: NOW - 1 });
    owned(layout);
    // Another's folder in its scratch (root's here), holding its 77 pages.
    expect(spawnSync("chown", ["0:0", locked]).status).toBe(0);
    writeFileSync(join(locked, "file"), Buffer.alloc(77 * PAGE, 3));
    const ran = prunedAsUser(layout, []);
    expect([ran.cleared?.evicted, ran.cleared?.uncleared]).toEqual([["b"], ["theirs"]]);
    expect(ran.used["theirs"]).toBe(NOW);
    expect(ran.logged).toContain("theirs's scratch could not be cleared");
    expect(existsSync(join(locked, "file"))).toBe(true);
    expect(readdirSync(layout.scratch)).toEqual(["theirs"]);  // none held aside left
  });

  it("never reads a tree held aside that it cannot remove as an agent's, and says it", () => {
    const { layout, index } = place({ b: 77 }, 1750, "device");
    used(index, { b: NOW - 1 });
    const locked = join(layout.scratch, ASIDE, "tree", "locked");
    mkdirSync(locked, { recursive: true });
    owned(layout);
    expect(spawnSync("chown", ["0:0", locked]).status).toBe(0);
    writeFileSync(join(locked, "file"), Buffer.alloc(77 * PAGE, 3));
    const ran = prunedAsUser(layout, []);
    expect([ran.cleared?.evicted, ran.cleared?.uncleared]).toEqual([["b"], []]);
    expect(Object.keys(ran.used)).toEqual([]);
    expect(ran.logged).toContain(`${ASIDE}, a tree held aside to be removed, is still there`);
    expect(readdirSync(layout.scratch)).toEqual([ASIDE]);
  });

  it("tells a scratch it could not free when none went", () => {
    const { layout, index } = place({}, 1800, "device");
    const locked = join(layout.scratch, "theirs", "locked");
    mkdirSync(locked, { recursive: true });
    used(index, { theirs: NOW - 2 });
    owned(layout);
    expect(spawnSync("chown", ["0:0", locked]).status).toBe(0);
    writeFileSync(join(locked, "file"), Buffer.alloc(77 * PAGE, 3));
    expect(prunedAsUser(layout, []).cleared).toMatchObject({ evicted: [],
                                                              uncleared: ["theirs"],
                                                              freed_bytes: 0 });
  });

  // A process still writing in the scratch (a CLI a stopped runner left, kept to its agent's
  // folder) swaps a folder for a link to the user's own folders the moment the folder's mode
  // changes, while its many entries are walked.
  it("changes no mode outside the tree, a folder of it swapped for a link mid-walk", async () => {
    const { layout, index } = place({ go: 77, b: 77 }, 1750, "device");
    used(index, { go: NOW - 2, b: NOW - 1 });
    const a = join(layout.scratch, "go", "a");
    const outside = join(layout.scratch, "..", "documents");
    const names = Array.from({ length: 4000 }, (_, i) => `d${i}`);
    for (const name of names) {
      mkdirSync(join(a, name), { recursive: true });
      mkdirSync(join(outside, name), { recursive: true });
    }
    owned(layout);
    giveUser(outside);
    for (const name of names) {
      chmodSync(join(outside, name), 0o555);  // the user's, read-only by their choice
    }
    chmodSync(a, 0o555);
    const swapper = await racing(`const fs = require("node:fs");
const [a, outside] = process.argv.slice(1);
const watcher = fs.watch(a, () => {
  watcher.close();
  try { fs.renameSync(a, a + "-was"); fs.symlinkSync(outside, a); } catch {}
});
console.log("watching");`, [a, outside]);
    try {
      const ran = prunedAsUser(layout, []);
      const changed = names.filter((name) =>
        (statSync(join(outside, name)).mode & 0o777) !== 0o555);
      expect(changed).toEqual([]);
      expect(ran.cleared?.evicted).toEqual(["go"]);
      expect(readdirSync(layout.scratch)).toEqual(["b"]);
    } finally {
      swapper.kill("SIGKILL");
    }
  });
});

describe("the scratch's last uses", () => {
  it("are one stamp an agent in the place's state, so runs at once never lose each other's",
     () => {
    const { layout } = place({});
    const one = readIndex(layout);
    const other = readIndex(layout);
    markUsed(one, "a", NOW);
    markUsed(other, "b", NOW + 1_000);
    expect(readIndex(layout)).toEqual({ dir: join(layout.state, "scratch-used"),
                                        used: { a: NOW, b: NOW + 1_000 } });
  });
});
