/**
 * The sync agent against a stand-in sync door, and the attacks it must answer:
 * - a refusal of one file is that file's, with the object's whole message, and never the
 *   sync's: a full storage at an upload's begin, a `file_quota` refusal never read as a fence;
 * - the mirror is written as each batch commits, from each file's identity when it was
 *   offered, so a change made meanwhile is sent next time and a file gone meanwhile is noted;
 * - an upload given up (its file changed mid-sync) is aborted at once;
 * - the sync-ignore never hides itself, and its defaults never stop a path already kept;
 * - lines past the matcher's ceilings keep their files syncing, and are said (the matcher
 *   itself, as git reads a .gitignore, is `contract/guards/sync-ignore.test.ts`);
 * - memory stays bounded both ways: sync-in of a file larger than the sandbox's memory, and
 *   sync-out over many paths; the matcher's, at `LIST_BYTES` of any class and
 *   `AUTOMATON_STATES` at the deepest path, within what the sandbox's heap leaves beside the
 *   agent (`../sizing.ts`).
 */
import { chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
         rmdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AUTOMATON_STATES, ignoredBy, LIST_BYTES, REMEMBERED_NAME_BYTES, SYNC_IGNORE,
} from "../../../contract/src/sync-ignore";
import { CHUNK_BYTES, INLINE_BYTES, INTENT_ID_BYTES, MAX_PATH_BYTES, MAX_SYNC_OPS,
         SYNC_BODY_MAX } from "../../../contract/src/limits";
import { sha256Hex } from "../../../contract/src/digest";
import { WORKSPACE } from "../../../contract/src/paths";
import { served } from "../../../sources/src/served";
import { folderId, homeRel, isKept, keptFiles, ownerRel, resumePaths } from "./engine";
import { walkFiles } from "./fsafe";
import { AGENT_PEAK, HEAP_PER_LIST_BYTE, SANDBOX_HEAP } from "../sizing";
import { Outbox } from "./frames";
import { fetchSessions, openMirror, reportSync, SyncClient, SyncFenced, syncIn, syncOut,
         tookSessions } from "./sync";
import { type Answer, client, commitAll, feedOf, Files, FULL, LEASE, mirrorOf, nextVersion,
         place, serve } from "../test/sync-door";
import { asUser, giveUser, racing } from "../test/as-user";

/** An upload's intent id, as the object makes it: `INTENT_ID_BYTES` as hex. */
const INTENT_ID_CHARS = 2 * INTENT_ID_BYTES;

/**
 * Each folder's listing as it closes (an `opendirSync` handle's `closeSync`), told to
 * `listed.closed`: the moment a walk has read past every entry of that folder, so a run's
 * write made then is one the walk cannot have seen.
 */
const listed = vi.hoisted(() => ({ closed: (_dir: string): void => {} }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs") & { default: object }>();
  const opendirSync = (...args: Parameters<typeof fs.opendirSync>) => {
    const dir = fs.opendirSync(...args);
    const close = dir.closeSync.bind(dir);
    dir.closeSync = () => {
      close();
      listed.closed(String(args[0]));
    };
    return dir;
  };
  return { ...fs, default: { ...fs.default, opendirSync }, opendirSync };
});
afterEach(() => { listed.closed = () => {}; });

const HERE = dirname(fileURLToPath(import.meta.url));
/** A sync's report of what it could not write: nothing. */
const NONE_UNWRITTEN = { unwritten: [], unwritten_count: 0 };

/** A text's hash, as the mirror keeps a file's. */
const sha = (text: string) => sha256Hex(text);

describe("the sync client's calls", () => {
  it("are asked again until answered, why one was not sent named in the log once a kind, and " +
     "nothing of the request", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = (code: string) => new TypeError("fetch failed", {
      cause: Object.assign(new Error(`${code} at https://egress.test/sync/commit`), { code }) });
    const answers: (Error | Response)[] = [
      failed("UND_ERR_SOCKET"), failed("ECONNREFUSED"), failed("UND_ERR_SOCKET"),
      new Response(JSON.stringify({ outcomes: [] }), { status: 200 })];
    const client = new SyncClient("https://egress.test", async () => {
      const next = answers.shift()!;
      if (next instanceof Error) {
        throw next;
      }
      return next;
    }, 1, 2);
    try {
      expect(await client.post("commit", { ops: [] })).toEqual({ outcomes: [] });
      const lines = logged.mock.calls.map((call) => String(call[0]));
      expect(lines).toHaveLength(2);
      expect(lines[0]).toContain("UND_ERR_SOCKET");
      expect(lines[1]).toContain("ECONNREFUSED");
      for (const line of lines) {
        expect(line).not.toContain("egress.test");
      }
    } finally {
      logged.mockRestore();
    }
  });
});

describe("a refusal of one file", () => {
  it("at an upload's begin (the storage full) is that file's, the sync going on", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "small.txt"), "small");
    writeFileSync(join(local, "big.bin"), Buffer.alloc(10_000, 7));
    const sent: string[] = [];
    const mirror = mirrorOf();
    const report = await syncOut(await client((door, body) => {
      if (door === "upload_begin") {
        return { status: 507, body: { error: { code: "storage_full", message: FULL } } };
      }
      return door === "commit" ? commitAll(body, sent) : { status: 404, body: {} };
    }), p, mirror, LEASE, []);
    expect(report.refused).toEqual([{ path: "/workspace/big.bin", reason: FULL,
                                      code: "storage_full" }]);
    expect(sent).toContain("/workspace/small.txt");
    // What landed is mirrored; what was refused is not, so the next sync offers it again.
    expect(mirror.get("/workspace/small.txt")).toBeDefined();
    expect(mirror.get("/workspace/big.bin")).toBeUndefined();
  });

  it("refused file_quota (403) is never read as a fence", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "big.bin"), Buffer.alloc(10_000, 7));
    const quota = "file_quota: too many uploads are open; commit or abort one first";
    const report = await syncOut(await client((door, body) => door === "upload_begin"
      ? { status: 403, body: { error: { code: "file_quota", message: quota } } }
      : door === "commit" ? commitAll(body) : { status: 404, body: {} }),
                                 p, mirrorOf(), LEASE, []);
    expect(report.refused).toEqual([{ path: "/workspace/big.bin", reason: quota,
                                      code: "file_quota" }]);
    // A lost lease still is a fence.
    await expect(syncOut(await client(() => ({ status: 403, body: { error: {
      code: "sync_fenced", message: "sync_fenced: the sync lease was lost" } } })),
                         p, mirrorOf(), LEASE, [])).rejects.toBeInstanceOf(SyncFenced);
  });
});

describe("the mirror, from each file's identity when it was offered", () => {
  it("goes on when a file another run deletes meanwhile", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "a.txt"), "aaaa");
    writeFileSync(join(local, "b.txt"), "bbbb");
    const mirror = mirrorOf();
    const sent: string[] = [];
    const report = await syncOut(await client((door, body) => {
      if (door === "commit") {
        rmSync(join(local, "a.txt"), { force: true });
        return commitAll(body, sent);
      }
      return { status: 404, body: {} };
    }), p, mirror, LEASE, []);
    expect(report.committed).toBeGreaterThanOrEqual(2);
    // Gone once its write landed: its removal follows, by this sync's scan or the next's.
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(sent.filter((path) => path === "/workspace/a.txt")).toHaveLength(2);
    expect(mirror.get("/workspace/a.txt")).toBeUndefined();
  });

  it("sends again a same-size change made between offer and commit", async () => {
    const { place: p, local } = place();
    const file = join(local, "notes.md");
    writeFileSync(file, "version-1");
    let changed = false;
    const mirror = mirrorOf();
    await syncOut(await client((door, body) => {
      if (door === "commit" && !changed) {
        changed = true;
        writeFileSync(file, "version-2");  // the same size, by a concurrent run
        const later = new Date(Date.now() + 5_000);
        utimesSync(file, later, later);
      }
      return door === "commit" ? commitAll(body) : { status: 404, body: {} };
    }), p, mirror, LEASE, []);
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(statSync(file).size).toBe(9);
    expect(sent).toContain("/workspace/notes.md");
  });

  it("aborts an upload whose file changed mid-sync, and notes it for the next sync",
     async () => {
    const { place: p, local } = place();
    const file = join(local, "log.bin");
    writeFileSync(file, Buffer.alloc(10_000, 1));
    const aborted: string[] = [];
    const committed: string[] = [];
    const report = await syncOut(await client((door, body) => {
      if (door === "upload_begin") {
        writeFileSync(file, Buffer.alloc(10_000, 2));  // the file changes mid-sync
        return { status: 200, body: { intent_id: "1".repeat(INTENT_ID_CHARS),
                                      missing: body["chunks"] } };
      }
      if (door === "upload_abort") {
        aborted.push(body["intent_id"] as string);
        return { status: 200, body: { aborted: true } };
      }
      if (door === "commit") {
        committed.push(...(body["ops"] as { intent_id?: string }[])
          .flatMap((op) => op.intent_id === undefined ? [] : [op.intent_id]));
        return commitAll(body);
      }
      return { status: 200, body: {} };
    }), p, mirrorOf(), LEASE, []);
    expect(aborted).toEqual(["1".repeat(INTENT_ID_CHARS)]);
    expect(committed).toEqual([]);
    expect(report.skipped.map((each) => each.path)).toEqual(["/workspace/log.bin"]);
  });

  it("is written as each batch commits, so a sync cut short keeps what it sent", async () => {
    const { place: p, local, root } = place();
    for (let i = 0; i < 1_500; i++) {
      writeFileSync(join(local, `f${i}.txt`), `file ${i}`);
    }
    const mirror = openMirror(join(root, "mirror.db"));
    let commits = 0;
    await expect(syncOut(await client((door, body) => {
      if (door === "commit" && ++commits === 2) {
        return { status: 500, body: { error: { code: "boom", message: "the door failed" } } };
      }
      return door === "commit" ? commitAll(body) : { status: 404, body: {} };
    }), p, mirror, LEASE, [])).rejects.toThrow("the door failed");
    // The first batch (1,000 ops) stands in the mirror on disk.
    let known = 0;
    for (let after = "", page = mirror.page(after, 500); page.length > 0;
         page = mirror.page(after, 500)) {
      known += page.length;
      after = page.at(-1)!;
    }
    expect(known).toBe(1_000);
    mirror.close();
  });
});

describe("the sync-ignore", () => {
  it("never hides itself, so a run's edit of it reaches the owner", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, ".ta"), { recursive: true });
    writeFileSync(join(local, ".ta", "sync-ignore"), "*\n");
    writeFileSync(join(local, "report.md"), "the work the owner asked for");
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(sent).toEqual(["/workspace/.ta/sync-ignore"]);
  });

  it("never stops syncing a path already kept by a default line, only new ones", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, "build"), { recursive: true });
    writeFileSync(join(local, "build", "kept.txt"), "v1");
    writeFileSync(join(local, "build", "new.txt"), "new");
    const mirror = mirrorOf();
    mirror.put("/workspace/build/kept.txt", { version: 1, size: 1, mtime_ms: 0, sha256: "x",
                                              unread: false });
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(sent).toContain("/workspace/build/kept.txt");
    expect(sent).not.toContain("/workspace/build/new.txt");
  });

});

describe("memory, whatever the tree holds", () => {
  // A sample is the live set: the heap and the byte arrays' backing stores, read right after
  // full collections, at a checkpoint where sync-in is parked on a door's call (the owner
  // memory leg's sampler, `owner/memory/leg.mjs`). Never RSS: it counts garbage not yet
  // collected and pages the allocator keeps, so it reads the collector's timing, not the code.
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const live = () => {
    gc();
    gc();
    const usage = process.memoryUsage();
    return usage.heapUsed + usage.arrayBuffers;
  };
  // One door for every measurement, its answer each run's: the client's own state for its
  // door (its connection) is made once, before any measurement, never inside one.
  let answer: Answer = () => ({ status: 404, text: "{}" });
  let shared: SyncClient | null = null;
  const door = async (next: Answer): Promise<SyncClient> => {
    shared ??= await serve((name, raw) => answer(name, raw), true);
    answer = next;
    return shared;
  };

  /**
   * Sync-in of one file of `chunks` chunks from a stand-in door, sampled at every call: the
   * peak over the live set before it, the most calls open at once (each answered after a
   * turn of the loop, so calls made together overlap) and the largest reply. `keep` is the
   * control: a client that keeps every reply it is given.
   */
  async function syncInMemory(chunks: number, keep = false) {
    const { place: p, local } = place();
    const piece = Buffer.alloc(CHUNK_BYTES, 3).toString("base64");
    const kept: string[] = [];
    const mirror = mirrorOf();
    let open = 0;
    let inFlight = 0;
    let reply = 0;
    let peak = 0;
    const answered = await door(async (name, raw) => {
      open += 1;
      inFlight = Math.max(inFlight, open);
      await new Promise((resolve) => setImmediate(resolve));
      peak = Math.max(peak, live() - base);
      const body = JSON.parse(raw) as Record<string, unknown>;
      const text = JSON.stringify(name === "changes"
        ? { cursor: 5, changes: [{ path: "/workspace/video.bin", kind: "file", version: 1 }] }
        : name === "read"
        ? { entry: { version: 1, mode: 0, kind: "file" },
            chunks: Array.from({ length: chunks }, (_, i) => ({
              sha256: i.toString(16).padStart(64, "0"), size: CHUNK_BYTES })) }
        : { chunks: Array.from({ length: body["count"] as number }, () => piece) });
      reply = Math.max(reply, text.length);
      if (keep) {
        kept.push(text);
      }
      open -= 1;
      return { status: 200, text };
    });
    const base = live();
    await syncIn(answered, p, mirror);
    expect(statSync(join(local, "video.bin")).size).toBe(CHUNK_BYTES * chunks);
    expect(mirror.get("/workspace/video.bin")!.size).toBe(CHUNK_BYTES * chunks);
    rmSync(join(local, "video.bin"));
    return { peak, inFlight, reply };
  }

  it("sync-in streams a file larger than the sandbox's memory (1 GiB) to disk", { tags: ["large"] }, async () => {
    const LARGE = 320;  // 1.25 GiB
    const SMALL = LARGE / 4;
    // The steps' own objects (the file's list of chunks among them): a quarter chunk, as the
    // owner memory leg allows each step and the difference of two sizes (ADR-037).
    const QUARTER = CHUNK_BYTES / 4;
    // Each size the least of two runs, as the leg reads it: a run's peak is the path's own
    // plus whatever the process made for a moment beside it.
    const runs = [await syncInMemory(SMALL), await syncInMemory(LARGE),
                  await syncInMemory(SMALL), await syncInMemory(LARGE)];
    const small = Math.min(runs[0]!.peak, runs[2]!.peak);
    const large = Math.min(runs[1]!.peak, runs[3]!.peak);
    // What the code holds by its shape: the replies it has open at once (one: each call is
    // awaited before the next), each at most a call's chunks (the count it asks for, as
    // base64), and the steps' own objects.
    const bound = Math.max(...runs.map((run) => run.inFlight)) *
      Math.max(...runs.map((run) => run.reply)) + QUARTER;
    // The control: a client that keeps every reply reads as growing, past the bound, or the
    // samples prove nothing.
    const kept = [await syncInMemory(LARGE / 16, true), await syncInMemory(LARGE / 8, true)];
    expect(kept[1]!.peak - kept[0]!.peak).toBeGreaterThan(QUARTER);
    expect(kept[0]!.peak).toBeGreaterThan(bound);
    // Each step within the bound, and O(1) in the file's size: four times the file holds no
    // more than a quarter chunk more.
    expect(large).toBeLessThanOrEqual(bound);
    expect(large - small).toBeLessThanOrEqual(QUARTER);
  });

  /**
   * Sync-out of a tree of `modules` folders of 100 files each, sampled at every call as
   * sync-in is: the peak over the live set before it, the most calls open at once, the most
   * ops a commit carried and its largest body. `keep` is the control: a client that keeps
   * every op it is sent.
   */
  async function syncOutMemory(modules: number, keep = false) {
    const { place: p, local, root } = place();
    for (let d = 0; d < modules; d++) {
      const dir = join(local, "a-fairly-ordinary-project-folder", `module-${d}`, "src");
      mkdirSync(dir, { recursive: true });
      for (let f = 0; f < 100; f++) {
        writeFileSync(join(dir, `component-file-number-${f}.ts`), "");
      }
    }
    const mirror = openMirror(join(root, "mirror.db"));
    const kept: unknown[] = [];
    let open = 0;
    let inFlight = 0;
    let ops = 0;
    let body = 0;
    let peak = 0;
    const answered = await door(async (name, raw) => {
      open += 1;
      inFlight = Math.max(inFlight, open);
      await new Promise((resolve) => setImmediate(resolve));
      peak = Math.max(peak, live() - base);
      body = Math.max(body, raw.length);
      const sent = JSON.parse(raw) as Record<string, unknown>;
      open -= 1;
      if (name !== "commit") {
        return { status: 404, text: "{}" };
      }
      ops = Math.max(ops, (sent["ops"] as unknown[]).length);
      if (keep) {
        kept.push(...(sent["ops"] as unknown[]));
      }
      return { status: 200, text: JSON.stringify(commitAll(sent).body) };
    });
    const base = live();
    await syncOut(answered, p, mirror, LEASE, []);
    mirror.close();
    rmSync(local, { recursive: true, force: true });
    return { peak, inFlight, ops, body };
  }

  it("sync-out over many paths holds about what it holds over few", { tags: ["large"] }, async () => {
    // One batch: `MAX_SYNC_OPS` files, which sync-out sends as one commit. A batch's live set,
    // measured, is the unit; the steps' own objects are a quarter of it (the owner memory
    // leg's allowance, a quarter unit, ADR-037).
    const BATCH = MAX_SYNC_OPS / 100;
    const FEW = 10 * BATCH;
    const MANY = 100 * BATCH;
    // Each size the least of two runs (a run's peak is the path's own plus whatever the
    // process made for a moment beside it).
    const least = (runs: Awaited<ReturnType<typeof syncOutMemory>>[]) =>
      runs.reduce((best, run) => run.peak < best.peak ? run : best);
    const all: Awaited<ReturnType<typeof syncOutMemory>>[] = [];
    const sized = async (modules: number) => {
      const runs = [await syncOutMemory(modules), await syncOutMemory(modules)];
      all.push(...runs);
      return least(runs);
    };
    const batch = await sized(BATCH);
    const few = await sized(FEW);
    const many = await sized(MANY);
    const QUARTER = batch.peak / 4;
    // Its shape, from the code's constants: one commit open at once, each at most
    // `MAX_SYNC_OPS` ops in a body of at most `SYNC_BODY_MAX`.
    const inFlight = Math.max(...all.map((run) => run.inFlight));
    expect(inFlight).toBe(1);
    expect(Math.max(...all.map((run) => run.ops))).toBe(MAX_SYNC_OPS);
    expect(Math.max(...all.map((run) => run.body))).toBeLessThanOrEqual(SYNC_BODY_MAX);
    // What a tree may cost past one batch is the sync-ignore matcher's memory of names,
    // `REMEMBERED_NAME_BYTES` at most (of folders it keeps only the path's own,
    // `sync-ignore.test.ts`), never its paths: the walk holds one directory a level, and the
    // mirror and the removals are read a page at a time.
    const bound = inFlight * batch.peak + REMEMBERED_NAME_BYTES + QUARTER;
    // The control: a client that keeps every op it is sent reads as growing, past the
    // bound, or the samples prove nothing.
    const kept = [await syncOutMemory(FEW, true), await syncOutMemory(2 * FEW, true)];
    expect(kept[1]!.peak - kept[0]!.peak).toBeGreaterThan(QUARTER);
    expect(kept[1]!.peak).toBeGreaterThan(bound);
    // Each size within one batch beside the matcher's names, and ten times the paths no more
    // than those names more.
    expect(few.peak).toBeLessThanOrEqual(bound);
    expect(many.peak).toBeLessThanOrEqual(bound);
    expect(many.peak - few.peak).toBeLessThanOrEqual(REMEMBERED_NAME_BYTES + QUARTER);
  });
});

describe("kept files and same-size edits at sync-out", () => {
  it("says a kept file whose changes a run's own line holds back", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, "src"), { recursive: true });
    writeFileSync(join(local, "src", "app.ts"), "v1");
    const mirror = mirrorOf();
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(mirror.get("/workspace/src/app.ts")).toBeDefined();
    // A run adds a line of its own, then changes the kept file and leaves another as it was.
    writeFileSync(join(local, ".ta", "sync-ignore"), "src\n");
    writeFileSync(join(local, "src", "app.ts"), "v2, the run's work");
    const sent: string[] = [];
    const report = await syncOut(await client((door, body) => door === "commit"
      ? commitAll(body, sent) : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(sent).toEqual(["/workspace/.ta/sync-ignore"]);
    expect(report.skipped).toEqual([{ path: "/workspace/src/app.ts", code: "held_back" }]);
    // Never removed, and the owner's copy stands.
    expect(mirror.get("/workspace/src/app.ts")).toBeDefined();
  });

  it("sends a same-size edit that kept its change time, by the next sync", async () => {
    const { place: p, local } = place();
    const file = join(local, "state.json");
    writeFileSync(file, "{\"n\":1}");
    const mtime = Math.floor(Date.now() / 1000);  // whole seconds: restored exactly
    utimesSync(file, mtime, mtime);
    let changed = false;
    const mirror = mirrorOf();
    await syncOut(await client((door, body) => {
      if (door === "commit" && !changed) {
        changed = true;
        writeFileSync(file, "{\"n\":2}");
        utimesSync(file, mtime, mtime);
      }
      return door === "commit" ? commitAll(body) : { status: 404, body: {} };
    }), p, mirror, LEASE, []);
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(sent).toContain("/workspace/state.json");
    // Once its change time is settled, an unchanged file is never read again.
    const settled = Math.floor(Date.now() / 1000) - 60;
    utimesSync(file, settled, settled);
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body) : { status: 404,
      body: {} }), p, mirror, LEASE, []);
    expect(mirror.get("/workspace/state.json")!.mtime_ms).toBe(settled * 1000);
    const again: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, again)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    expect(again).toEqual([]);
  });
});


describe("the list's own write carries what it holds back", () => {
  it("offers the sync-ignore last, with the kept files its lines hold back counted", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, "src"), { recursive: true });
    writeFileSync(join(local, "src", "a.ts"), "a");
    writeFileSync(join(local, "src", "b.ts"), "b");
    const mirror = mirrorOf();
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body)
      : { status: 404, body: {} }), p, mirror, LEASE, []);
    writeFileSync(join(local, ".ta", "sync-ignore"), "src\n");
    writeFileSync(join(local, "src", "a.ts"), "a, changed");
    const ops: Record<string, unknown>[] = [];
    await syncOut(await client((door, body) => {
      if (door === "commit") {
        ops.push(...(body["ops"] as Record<string, unknown>[]));
        return commitAll(body);
      }
      return { status: 404, body: {} };
    }), p, mirror, LEASE, []);
    expect(ops.map((op) => [op["path"], op["held_back"]]))
      .toEqual([["/workspace/.ta/sync-ignore", { kept: 2, changed: 1 }]]);
  });
});

describe("the sync-ignore's ceilings, at sync-out", () => {
  it("says how long matching took in the sync's report", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "a.txt"), "a");
    const report = await syncOut(await client((door, body) => door === "commit" ? commitAll(body)
      : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(typeof report.match_ms).toBe("number");
  });

  it("keeps syncing the files lines past the automaton's states name, and says which, why",
     async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, ".ta"), { recursive: true });
    // Automaton lines filling its states, then one more naming `run.log`.
    const filler = Array.from({ length: Math.ceil(AUTOMATON_STATES / 10) },
                              (_, i) => `*x${i}?${"y".repeat(14)}`);
    writeFileSync(join(local, ".ta", "sync-ignore"), `${[...filler, "*?log"].join("\n")}\n`);
    writeFileSync(join(local, "run.log"), "kept syncing");
    const sent: string[] = [];
    const report = await syncOut(await client((door, body) => door === "commit"
      ? commitAll(body, sent) : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(sent).toContain("/workspace/run.log");
    // Said in file order, each with its ceiling: the first listed, all counted.
    expect(report.unapplied[0]).toMatchObject({ reason: "states" });
    expect(report.unapplied_count).toBeGreaterThan(report.unapplied.length);
    expect(report.list_bytes_past).toBe(0);
  });

  it("reads the list to `LIST_BYTES` alone, the rest said, and the sync completes", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, ".ta"), { recursive: true });
    const line = "*.ext-0123456789-";
    const count = Math.ceil(LIST_BYTES / (line.length + 6)) + 1_000;
    writeFileSync(join(local, ".ta", "sync-ignore"),
                  `${Array.from({ length: count }, (_, i) => `${line}${i}`).join("\n")}\nlast.txt\n`);
    writeFileSync(join(local, "last.txt"), "named past the cut: kept syncing");
    const sent: string[] = [];
    const report = await syncOut(await client((door, body) => door === "commit"
      ? commitAll(body, sent) : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(sent).toContain("/workspace/last.txt");
    expect(report.list_bytes_past).toBeGreaterThan(0);
  });
});

describe("names that are not UTF-8", () => {
  it("are said, their bytes escaped, never silently missed; the rest syncs", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, "src"), { recursive: true });
    writeFileSync(join(local, "src", "ok.txt"), "ok");
    writeFileSync(Buffer.concat([Buffer.from(`${local}/src/`), Buffer.from([0x66, 0xff, 0x6f])]),
                  "a name a string cannot hold");
    mkdirSync(Buffer.concat([Buffer.from(`${local}/`), Buffer.from([0xc3, 0x28])]));
    const sent: string[] = [];
    const report = await syncOut(await client((door, body) => door === "commit"
      ? commitAll(body, sent) : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(sent).toContain("/workspace/src/ok.txt");
    expect([...report.unnamed].sort()).toEqual(["/workspace/\\xc3(", "/workspace/src/f\\xffo"]);
    expect(report.unnamed_count).toBe(2);
  });
});

describe("a name with a backslash", () => {
  it("is offered as it is, a backslash being a name's own character on Linux", async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, "a"));
    writeFileSync(join(local, "a\\b.txt"), "the backslash's");
    writeFileSync(join(local, "a", "b.txt"), "the directory's");
    mkdirSync(join(local, ".ta"));
    writeFileSync(join(local, ".ta", "sync-ignore"), "a/\n");
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    // The directory's file is kept out by its line; the other is no path under it.
    expect(sent.filter((path) => path !== SYNC_IGNORE))
      .toEqual(["/workspace/a\\b.txt"]);
  });
});

describe("the engines' sessions in the workspace", () => {
  it("are never offered as the owner's files: the sessions tree is the store's to send",
     async () => {
    const { place: p, local } = place();
    mkdirSync(join(local, ".sessions", "owner", "claude-code"), { recursive: true });
    writeFileSync(join(local, ".sessions", "owner", "claude-code", "s.jsonl"), "a session");
    mkdirSync(join(local, "notes", ".sessions"), { recursive: true });
    writeFileSync(join(local, "notes", ".sessions", "kept.md"), "a file of the owner's");
    const sent: string[] = [];
    await syncOut(await client((door, body) => door === "commit" ? commitAll(body, sent)
      : { status: 404, body: {} }), p, mirrorOf(), LEASE, []);
    expect(sent.filter((path) => path !== SYNC_IGNORE))
      .toEqual(["/workspace/notes/.sessions/kept.md"]);
  });
});

describe("the matcher's memory in the sync agent's heap", () => {
  // `gc` for this test alone, so a list's heap is read after the garbage of its making.
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  // Heads the lines share, and heads that diverge (a trie's and Aho–Corasick's worst).
  const head = (i: number) => (Math.imul(i + 1, 2654435761) >>> 0).toString(36);
  const shapes: Record<string, (i: number) => string> = {
    literalName: (i) => `name-${i.toString(36)}-xxxxxxxx`,
    literalPath: (i) => `dir/${i.toString(36)}/name-xxxx`,
    suffix: (i) => `*.ext-${i.toString(36)}-xxxx`,
    prefix: (i) => `pre-${i.toString(36)}-xxxx*`,
    pathPrefix: (i) => `dir/${i.toString(36)}/x*`,
    anywhere: (i) => `**/dir/${i.toString(36)}/x`,
    automaton: (i) => `*${i.toString(36)}?x*y`,
    negated: (i) => `!name-${i.toString(36)}-xxxx`,
    literalNameDiverging: (i) => `${head(i)}${i.toString(36)}`,
    literalPathDiverging: (i) => `${head(i)}/${i.toString(36)}`,
    suffixDiverging: (i) => `*${head(i)}${i.toString(36)}`,
    prefixDiverging: (i) => `${head(i)}${i.toString(36)}*`,
    pathPrefixDiverging: (i) => `${head(i)}/${i.toString(36)}*`,
    anywhereDiverging: (i) => `**/${head(i)}/${i.toString(36)}`,
  };

  const used = () => process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
  // Two full collections settle what a collection leaves for the next (weak maps, the
  // code a first call compiles), so a sample is the matcher's own heap.
  const settled = () => {
    gc();
    gc();
    return used();
  };

  it("holds, at `LIST_BYTES` of any class (each measured at a quarter of it, a list byte's " +
     "heap), what the sandbox's heap leaves beside the agent",
     { tags: ["large"] }, () => {
    expect(LIST_BYTES * HEAP_PER_LIST_BYTE).toBeLessThanOrEqual(SANDBOX_HEAP - AGENT_PEAK);
    for (const [label, shape] of Object.entries(shapes)) {
      // The least of three samples: a sample is the matcher's heap plus whatever else the
      // process held for a moment (its own lazily made structures, measured once in a
      // whole-suite run at 53 against 45 alone); the least is the matcher's own, the bound
      // unchanged.
      let perByte = Number.POSITIVE_INFINITY;
      for (let sample = 0; sample < 3; sample++) {
        const base = settled();
        const lines: string[] = [];
        let bytes = 0;
        for (let i = 0; bytes < LIST_BYTES / 4; i++) {
          lines.push(shape(i));
          bytes += shape(i).length + 1;
        }
        const matcher = ignoredBy(lines);
        matcher("a/b.c");
        perByte = Math.min(perByte, (settled() - base) / bytes);
        expect(lines.length + (typeof matcher === "function" ? 0 : 1)).toBeGreaterThan(0);
      }
      expect(perByte, label).toBeLessThanOrEqual(HEAP_PER_LIST_BYTE);
    }
  });

  it("walks a folder an entry at a time: a deep path's folders hold none of what they list",
     { tags: ["large"] }, () => {
    // What the walk holds at the bottom of 400 folders, each listing `beside` long names more.
    const held = (beside: number) => {
      const root = mkdtempSync(join(tmpdir(), "listed-"));
      const chain = (depth: number) => join(root, ...Array.from({ length: depth }, () => "-"));
      mkdirSync(chain(400), { recursive: true });
      writeFileSync(join(chain(400), "f"), "");
      for (let depth = 0; depth < 400; depth++) {
        for (let i = 0; i < beside; i++) {
          writeFileSync(join(chain(depth), `${i}${"x".repeat(240)}`), "");
        }
      }
      try {
        const base = settled();
        let bottom = 0;
        const skip = (each: string, isDir: boolean) => !isDir && !each.endsWith("/f");
        for (const _ of walkFiles(root, { skip })) {
          bottom = settled() - base;
        }
        return bottom;
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };
    // So the states' test's chain, a name a folder, is the walk's worst at any depth.
    expect((held(31) - held(0)) / 400).toBeLessThan(512);
  });

  it("holds `AUTOMATON_STATES` at the deepest path, the walk's own folders beside it, in the " +
     "room `LIST_BYTES` leaves", { tags: ["large"] }, () => {
    // A chain of folders as deep as a path here reaches (`MAX_PATH_BYTES`, Linux's
    // `PATH_MAX`), against the most a workspace path's folders reach, a byte and a `/` each.
    const root = mkdtempSync(join(tmpdir(), "deep-"));
    const local = join(root, "w");
    const levels = Math.floor((MAX_PATH_BYTES - 1 - `${local}/f`.length) / 2);
    const deepest = Math.floor((MAX_PATH_BYTES - `${WORKSPACE}/`.length + 1) / 2);
    const folders = (depth: number) => join(local, ...Array.from({ length: depth }, () => "-"));
    mkdirSync(folders(levels), { recursive: true });
    writeFileSync(join(folders(levels), "f"), "the deepest file");
    try {
      const base = settled();
      // Path lines of a state a list byte (a head, `/` and `?`, each a state, and the line's
      // own), the automaton's worst: each folder of a path keeps the path automaton's state.
      const line = (i: number) => `${i.toString(36)}/?`;
      const lines: string[] = [];
      let bytes = 0;
      for (let i = 0; bytes + line(i).length + 1 <= AUTOMATON_STATES; i++) {
        lines.push(line(i));
        bytes += line(i).length + 1;
      }
      // They fill the states: all applied, and one line more is past them.
      const matcher = ignoredBy(lines);
      expect(matcher.unapplied).toEqual([]);
      const next = line(lines.length);
      expect(ignoredBy([...lines, next]).unapplied).toEqual([{ line: next, reason: "states" }]);
      let deep = 0;
      let walked = 0;
      const skip = (each: string, isDir: boolean) => matcher(each, isDir) !== null;
      for (const rel of walkFiles(local, { skip })) {
        walked = rel.split("/").length - 1;
        deep = settled() - base;
      }
      expect(walked).toBe(levels);
      // This list at its own heap and the rest of `LIST_BYTES` at the worst class's, beside the
      // agent's own; the folders' share taken to the sandbox's deepest path.
      expect(deep * deepest / levels)
        .toBeLessThanOrEqual(SANDBOX_HEAP - AGENT_PEAK - HEAP_PER_LIST_BYTE * (LIST_BYTES - bytes));
    } finally {
      // From the bottom up: a recursive removal takes a stack frame a folder.
      rmSync(join(folders(levels), "f"));
      for (let depth = levels; depth >= 0; depth--) {
        rmdirSync(folders(depth));
      }
      rmdirSync(root);
    }
  });
});

describe("a list larger than the sandbox's heap would hold whole", () => {
  it("is cut at `LIST_BYTES` in a sync agent given the sandbox's heap, which completes", { tags: ["large"] }, () => {
    // The sync, bundled as the template bundles the runner, run in a Node given the heap a
    // sync agent has in the sandbox (`SANDBOX_HEAP`), over a 20 MiB list of `*.x` lines (the
    // list that crashed the agent before `LIST_BYTES`).
    const { root, local } = place();
    mkdirSync(join(local, ".ta"), { recursive: true });
    const lines: string[] = [];
    for (let i = 0, bytes = 0; bytes < 20 * 1024 * 1024; i++) {
      lines.push(`*.x${i.toString(36)}`);
      bytes += lines.at(-1)!.length + 1;
    }
    writeFileSync(join(local, ".ta", "sync-ignore"), `${lines.join("\n")}\n`);
    lines.length = 0;
    writeFileSync(join(local, "kept.txt"), "kept");
    const entry = join(root, "entry.mjs");
    const require = createRequire(join(HERE, "..", "..", "..", "package.json"));
    (require("esbuild") as { buildSync: (options: unknown) => void }).buildSync({
      stdin: { contents: `
        import { createServer } from "node:http";
        import { openMirror, SyncClient, syncOut } from ${JSON.stringify(join(HERE, "sync.ts"))};
        const server = createServer((request, response) => {
          const parts = [];
          request.on("data", (chunk) => parts.push(chunk));
          request.on("end", () => {
            const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
            // Every door at once: an upload's begin (all its chunks held), and a commit's.
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ intent_id: "0".repeat(32), missing: [],
              outcomes: (body.ops ?? []).map((op) => ({
                path: op.path, outcome: "committed", entry: { version: 1 } })) }));
          });
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        const origin = "http://127.0.0.1:" + server.address().port;
        const report = await syncOut(new SyncClient(origin, (url, init) => fetch(url, init), 1, 2),
          { local: ${JSON.stringify(local)}, sessionsIn: ${JSON.stringify(join(root, "in"))},
            sessionsOut: ${JSON.stringify(join(root, "out"))}, authority: "owner",
            records: new Map() }, openMirror(":memory:"), { lease_id: "l", epoch: 1 }, []);
        server.closeAllConnections();
        server.close();
        process.stdout.write(JSON.stringify({ committed: report.committed,
                                              past: report.list_bytes_past }));
      `, resolveDir: HERE, loader: "ts" },
      outfile: entry, bundle: true, platform: "node", target: "node22", format: "esm",
      banner: { js: "import { createRequire as __r } from 'node:module'; " +
                    "const require = __r(import.meta.url);" },
      logLevel: "error" });
    // `--max-old-space-size` is the old space; the young space adds its own to the limit.
    const run = spawnSync(process.execPath, [
      `--max-old-space-size=${Math.floor(SANDBOX_HEAP / 1024 / 1024) - 48}`, entry],
                          { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    const out = JSON.parse(run.stdout) as { committed: number; past: number };
    expect(out.committed).toBeGreaterThan(0);
    expect(out.past).toBeGreaterThan(10 * 1024 * 1024);
  });
});

describe("a commit's body", () => {
  it("stays within the door's limit whatever its paths' characters", async () => {
    // A path's characters as the body carries them: a non-ASCII one 2 to 4 bytes, a control
    // character escaped to 6. A folder chain near the path's most (4,096 bytes), each name of
    // `é` and U+0001 (3 bytes on disk, 8 in the body), and `MAX_SYNC_OPS` files of
    // `INLINE_BYTES` under it: about 15 MB of ops, past the door's 12 MiB, though their
    // paths count about 8 MB in UTF-16 units.
    const { place: p, local } = place();
    const name = "é\u0001".repeat(84);
    let dir = local;
    for (let level = 0; level < 14; level++) {
      dir = join(dir, name);
    }
    mkdirSync(dir, { recursive: true });
    for (let f = 0; f < MAX_SYNC_OPS; f++) {
      writeFileSync(join(dir, `file-${f}`), "x".repeat(INLINE_BYTES));
    }
    const bodies: number[] = [];
    const sent: string[] = [];
    const answered = await serve((door, raw) => {
      if (door !== "commit") {
        return { status: 404, text: "{}" };
      }
      bodies.push(Buffer.byteLength(raw, "utf8"));
      return { status: 200, text: JSON.stringify(commitAll(JSON.parse(raw) as
        Record<string, unknown>, sent).body) };
    });
    await syncOut(answered, p, mirrorOf(), LEASE, []);
    expect(sent.filter((path) => path.includes("/file-"))).toHaveLength(MAX_SYNC_OPS);
    expect(bodies.reduce((sum, each) => sum + each, 0)).toBeGreaterThan(SYNC_BODY_MAX);
    expect(Math.max(...bodies)).toBeLessThanOrEqual(SYNC_BODY_MAX);
  });

  it("fails loudly on an intent id of another length than it counted", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "big.bin"), Buffer.alloc(10_000, 7));
    for (const id of ["i1", "1".repeat(INTENT_ID_CHARS + 1), 7]) {
      await expect(syncOut(await client((door, body) => door === "upload_begin"
        ? { status: 200, body: { intent_id: id, missing: body["chunks"] } }
        : door === "commit" ? commitAll(body) : { status: 200, body: {} }),
                           p, mirrorOf(), LEASE, []))
        .rejects.toThrow(`intent id is not ${INTENT_ID_CHARS} characters`);
    }
  });
});


describe("a change the mirror already holds", () => {
  it("is never fetched back: this sandbox's own write stays as it sent it", async () => {
    const { place: p, local } = place();
    writeFileSync(join(local, "a.md"), "mine");
    const mirror = mirrorOf();
    await syncOut(await client(feedOf(new Files(), [])), p, mirror, LEASE, []);
    const files = new Files([["/workspace/a.md", {
      version: mirror.get("/workspace/a.md")!.version!, text: "mine" }]]);
    const reads: string[] = [];
    await syncIn(await client(feedOf(files, reads)), p, mirror);
    expect(reads).toEqual([]);
    // Another writer's version is fetched.
    files.set("/workspace/a.md", { version: files.get("/workspace/a.md")!.version + 1,
                                   text: "theirs" });
    await syncIn(await client(feedOf(files, reads)), p, mirror);
    expect([reads, readFileSync(join(local, "a.md"), "utf8")])
      .toEqual([["/workspace/a.md"], "theirs"]);
  });
});

describe("the engines' sessions from the owner's files", () => {
  const claude = served().get("claude-code")!;
  const at = "/workspace/.sessions/owner/claude-code/.claude/projects/main";
  const records = new Map([["claude-code", claude]]);

  it("are marked changed by the feed, never fetched; a resume fetches its own files alone",
     async () => {
    const { place: made } = place();
    const p = { ...made, records };
    mkdirSync(p.sessionsIn);
    const files = new Files([
      [`${at}/s1.jsonl`, { version: 5, text: "one" }],
      [`${at}/s1/subagents/a.jsonl`, { version: 6, text: "its subagent" }],
      [`${at}/s2.jsonl`, { version: 7, text: "another conversation" }]]);
    const reads: string[] = [];
    const mirror = mirrorOf();
    const door = await client(feedOf(files, reads));
    await syncIn(door, p, mirror);
    expect(reads).toEqual([]);
    // Marked, with no base nor bytes: this sandbox has read none of it.
    expect(mirror.get(`${at}/s2.jsonl`)).toEqual({ version: null, size: 0, mtime_ms: 0,
                                                   sha256: "", unread: true });
    // A resume's fetch, the store taking all it fetched (`storeResume`, the root's).
    const fetch = async (have: Record<string, string>) => {
      const { fetched, cursor } = await fetchSessions(
        door, p, mirror, "claude-code", resumePaths(claude, "s1"), new Map(Object.entries(have)));
      tookSessions(mirror, fetched, cursor);
      return { fetched: fetched.filter((each) => each.got !== null).map((each) => each.path),
               gone: fetched.filter((each) => each.got === null).map((each) => each.path) };
    };
    expect(await fetch({})).toEqual({ fetched: [`${at}/s1.jsonl`, `${at}/s1/subagents/a.jsonl`],
                                      gone: [] });
    expect(reads).not.toContain(`${at}/s2.jsonl`);
    expect(readFileSync(join(p.sessionsIn, "claude-code", ".claude/projects/main/s1.jsonl"),
                        "utf8")).toBe("one");
    // The store holding both as the owner's files do, none is fetched again.
    reads.length = 0;
    const both = { [`${at}/s1.jsonl`]: sha("one"),
                   [`${at}/s1/subagents/a.jsonl`]: sha("its subagent") };
    expect([await fetch(both), reads]).toEqual([{ fetched: [], gone: [] }, []]);
    // One changed in the owner's files, one gone from them: fetched again, and named.
    files.set(`${at}/s1.jsonl`, { version: 10, text: "one, edited" });
    files.set(`${at}/s1/subagents/a.jsonl`, { version: 11, text: null });
    await syncIn(door, p, mirror);
    expect(await fetch(both)).toEqual({ fetched: [`${at}/s1.jsonl`],
                                        gone: [`${at}/s1/subagents/a.jsonl`] });
    expect(mirror.get(`${at}/s1/subagents/a.jsonl`)).toBeUndefined();
    // A store copy holding a turn of its own is never fetched over, nor named gone: the
    // resume reads it, and the run's staging sends it, a conflict copy at the owner's files.
    files.set(`${at}/s1/subagents/b.jsonl`, { version: 12, text: "another subagent" });
    await syncIn(door, p, mirror);
    await fetch({ [`${at}/s1.jsonl`]: sha("one, edited") });
    files.set(`${at}/s1.jsonl`, { version: 13, text: "one, edited again" });
    files.set(`${at}/s1/subagents/b.jsonl`, { version: 14, text: null });
    await syncIn(door, p, mirror);
    reads.length = 0;
    expect([await fetch({ [`${at}/s1.jsonl`]: sha("one, edited, and a turn"),
                          [`${at}/s1/subagents/b.jsonl`]: sha("its own turn") }), reads])
      .toEqual([{ fetched: [], gone: [] }, []]);
    expect(mirror.get(`${at}/s1/subagents/b.jsonl`)).toMatchObject({ unread: true });
  });

  it("staged before a sync-in marks it changed, lands beside the owner's edit, never over it",
     async () => {
    const { place: made } = place();
    const p = { ...made, records };
    const files = new Files();
    const mirror = mirrorOf();
    const door = await client(feedOf(files, []));
    const path = `${at}/s1.jsonl`;
    const staged = join(p.sessionsOut, "claude-code", ".claude/projects/main/s1.jsonl");
    mkdirSync(dirname(staged), { recursive: true });
    writeFileSync(staged, "one");
    await syncOut(door, p, mirror, LEASE, []);
    // The owner edits it; this sandbox's next run stages its own turn; another run's sync-in
    // marks it changed before this run's sync-out.
    files.set(path, { version: nextVersion(), text: "one, the owner's edit" });
    writeFileSync(staged, "one, and this run's turn");
    await syncIn(door, p, mirror);
    const report = await syncOut(door, p, mirror, LEASE, []);
    // Still marked, its hash the copy's sent, so the next staging drops the store's copy
    // while it is that one and a resume fetches the owner's: one conflict copy, never one a
    // sync.
    expect([report.conflicts, files.get(path)!.text,
            files.get(`${path}.ta-conflict-${LEASE.epoch}`)?.text, mirror.get(path)])
      .toEqual([[path], "one, the owner's edit", "one, and this run's turn",
                expect.objectContaining({ sha256: sha("one, and this run's turn"),
                                          unread: true })]);
  });
});

describe("a workspace file holding changes not sent, when the owner's files change it", () => {
  const at = "/workspace/notes.md";
  const copy = `${at}.ta-conflict-${LEASE.epoch}`;

  /** A sandbox whose `notes.md` the owner's files hold as it sent it; its door, and theirs. */
  async function synced(text = "v1") {
    const { place: p, local } = place();
    const files = new Files();
    const reads: string[] = [];
    const refuse = new Set<string>();
    const mirror = mirrorOf();
    const door = await client(feedOf(files, reads, refuse));
    writeFileSync(join(local, "notes.md"), text);
    await syncOut(door, p, mirror, LEASE, []);
    return { p, local, files, reads, refuse, mirror, door,
             file: () => readFileSync(join(local, "notes.md"), "utf8") };
  }

  it("refused at a full storage, ends in one conflict copy: never replaced, never a loop",
     async () => {
    const s = await synced();
    writeFileSync(join(s.local, "notes.md"), "the run's edit");
    s.refuse.add(at);
    const refused = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect(refused.refused.map((each) => each.code)).toEqual(["storage_full"]);
    s.refuse.clear();
    // The owner edits it meanwhile; the next run's sync-in leaves the sandbox's edit.
    s.files.set(at, { version: nextVersion(), text: "the owner's edit" });
    await syncIn(s.door, s.p, s.mirror);
    expect([s.reads, s.file()]).toEqual([[], "the run's edit"]);
    // Its sync-out: the owner's edit stays, the run's beside it, said, and the sandbox takes
    // the owner's.
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(at)!.text, s.files.get(copy)?.text, s.file()])
      .toEqual([[at], "the owner's edit", "the run's edit", "the owner's edit"]);
    // No loop: the next sync-out sends nothing, and sync-in brings the copy.
    const sent = s.files.size;
    const again = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    await syncIn(s.door, s.p, s.mirror);
    expect([again.conflicts, s.files.size,
            readFileSync(join(s.local, "notes.md.ta-conflict-1"), "utf8")])
      .toEqual([[], sent, "the run's edit"]);
    expect((await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed).toBe(0);
  });

  it("written by a run while sync-in fetches the owner's, is kept, and sent as a copy",
     async () => {
    const s = await synced();
    s.files.set(at, { version: nextVersion(), text: "the owner's edit" });
    const racing = await client((door, body) => {
      if (door === "read") {
        writeFileSync(join(s.local, "notes.md"), "a second run's edit, mid-fetch");
      }
      return feedOf(s.files, s.reads)(door, body);
    });
    await syncIn(racing, s.p, s.mirror);
    expect(s.file()).toBe("a second run's edit, mid-fetch");
    await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([s.files.get(at)!.text, s.files.get(copy)?.text, s.file()])
      .toEqual(["the owner's edit", "a second run's edit, mid-fetch", "the owner's edit"]);
  });

  it("written again while its conflict commits, is kept: a change of its own, sent again",
     async () => {
    const s = await synced();
    writeFileSync(join(s.local, "notes.md"), "the first edit");
    s.files.set(at, { version: nextVersion(), text: "the owner's edit" });
    const racing = await client((door, body) => {
      if (door === "commit") {
        writeFileSync(join(s.local, "notes.md"), "the second edit, mid-commit");
      }
      return feedOf(s.files, s.reads)(door, body);
    });
    await syncOut(racing, s.p, s.mirror, LEASE, []);
    expect([s.files.get(copy)?.text, s.file()])
      .toEqual(["the first edit", "the second edit, mid-commit"]);
    await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([s.files.get(`${copy}-2`)?.text, s.file()])
      .toEqual(["the second edit, mid-commit", "the owner's edit"]);
  });

  it("made new where the owner's files make the same path, is sent beside theirs",
     async () => {
    const s = await synced();
    writeFileSync(join(s.local, "draft.md"), "the run's draft");
    s.files.set("/workspace/draft.md", { version: nextVersion(), text: "the owner's draft" });
    await syncIn(s.door, s.p, s.mirror);
    expect(readFileSync(join(s.local, "draft.md"), "utf8")).toBe("the run's draft");
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(`/workspace/draft.md.ta-conflict-${LEASE.epoch}`)
      ?.text, readFileSync(join(s.local, "draft.md"), "utf8")])
      .toEqual([["/workspace/draft.md"], "the run's draft", "the owner's draft"]);
  });

  it("removed from the owner's files, alone or with its folder, is sent beside, then goes",
     async () => {
    const s = await synced();
    mkdirSync(join(s.local, "docs"));
    writeFileSync(join(s.local, "docs", "kept.md"), "kept");
    writeFileSync(join(s.local, "docs", "plain.md"), "plain");
    await syncOut(s.door, s.p, s.mirror, LEASE, []);
    writeFileSync(join(s.local, "notes.md"), "the run's edit");
    writeFileSync(join(s.local, "docs", "kept.md"), "the run's edit of it");
    for (const path of [at, "/workspace/docs/kept.md", "/workspace/docs/plain.md",
                        "/workspace/docs"]) {
      s.files.set(path, { version: nextVersion(), text: null });
    }
    await syncIn(s.door, s.p, s.mirror);
    expect([s.file(), readFileSync(join(s.local, "docs", "kept.md"), "utf8"),
            existsSync(join(s.local, "docs", "plain.md"))])
      .toEqual(["the run's edit", "the run's edit of it", false]);
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([[...report.conflicts].sort(), s.files.get(copy)?.text,
            existsSync(join(s.local, "notes.md")), existsSync(join(s.local, "docs", "kept.md"))])
      .toEqual([["/workspace/docs/kept.md", at], "the run's edit", false, false]);
  });

  it("is the owner's to replace where sync-out never sends it (a default line's)",
     async () => {
    const s = await synced();
    mkdirSync(join(s.local, "build"));
    writeFileSync(join(s.local, "build", "out.js"), "rebuilt here");
    s.files.set("/workspace/build/out.js", { version: nextVersion(), text: "the owner's" });
    await syncIn(s.door, s.p, s.mirror);
    expect(readFileSync(join(s.local, "build", "out.js"), "utf8")).toBe("the owner's");
  });
});

describe("what a resume reads of an engine's store", () => {
  const rec = (id: string) => served().get(id)!;
  it("is the resumed session's own files, by each record's names, the id matched as it is",
     () => {
    const reads = (id: string, sid: string, rel: string) => isKept(resumePaths(rec(id), sid), rel);
    const rollout = ".codex/sessions/2026/11/22/rollout-2026-11-22T10-00-00-";
    const pi = ".pi/agent/sessions/--workspace--/2026-11-22_";
    expect([reads("codex", "t-1", `${rollout}t-1.jsonl`),
            reads("codex", "t-1", `${rollout}t-1.jsonl.zst`),
            reads("codex", "t-1", `${rollout}t-2.jsonl`),
            reads("pi", "p-1", `${pi}p-1.jsonl`), reads("pi", "p-1", `${pi}p-10.jsonl`),
            reads("codex", "t.1", `${rollout}tx1.jsonl`)])
      .toEqual([true, true, false, true, false, false]);
    expect(resumePaths(rec("pi"), null)).toEqual([]);
    for (const sid of ["a/b", "*", ""]) {
      expect(() => resumePaths(rec("pi"), sid)).toThrow("is not one name");
    }
  });
});

describe("what a resume reads of Gemini's chats", () => {
  // Gemini names a chat `session-<time>-<the id's first 8>.jsonl` (`-<n>-` before them on a
  // name's collision), its subagents' under `<the whole id>/` (`chatRecordingService.ts`).
  const sid = "0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d";
  const chats = ".gemini/tmp/main/chats";
  const own = [`${chats}/${sid}/sub-1.jsonl`, `${chats}/session-2026-11-22T10-00-0a1b2c3d.jsonl`,
               `${chats}/session-2026-11-22T10-00-2-0a1b2c3d.jsonl`];
  const others = [`${chats}/session-2026-11-22T10-00-ffffffff.jsonl`,
                  `${chats}/0a1b2c3d/sub-1.jsonl`,
                  `${chats}/session-2026-11-22T10-00-0a1b2c3d.json`,
                  `${chats}/ffffffff-4e5f-4a6b-8c9d-0e1f2a3b4c5d/sub-1.jsonl`,
                  ".gemini/tmp/main/logs.json"];

  it("is the conversation's own chats and its subagents' folder, never another's", () => {
    const gemini = served().get("gemini")!;
    const reads = (rel: string) => isKept(resumePaths(gemini, sid), rel);
    expect(own.map(reads)).toEqual([true, true, true]);
    expect(others.map(reads)).toEqual([false, false, false, false, false]);
  });

  it("is found in a home by those files alone", () => {
    const home = mkdtempSync(join(tmpdir(), "gemini-home-"));
    try {
      for (const rel of [...own, ...others]) {
        mkdirSync(join(home, dirname(rel)), { recursive: true });
        writeFileSync(join(home, rel), "{}");
      }
      expect([...keptFiles(home, resumePaths(served().get("gemini")!, sid))]).toEqual(own);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe("the id a home gives Gemini's working folder (its record's session_folder)", () => {
  const gemini = served().get("gemini")!;
  const chat = (id: string) => `.gemini/tmp/${id}/chats/session-1-0a1b2c3d.jsonl`;
  const homes: string[] = [];
  afterEach(() => {
    for (const home of homes.splice(0)) {
      rmSync(home, { recursive: true, force: true });
    }
  });
  /** A home whose registry is `projects` and whose `tmp/<id>/.project_root` each names one. */
  const homeWith = (projects: unknown, marked: Record<string, string> = {}) => {
    const home = mkdtempSync(join(tmpdir(), "gemini-home-"));
    homes.push(home);
    mkdirSync(join(home, ".gemini/tmp"), { recursive: true });
    writeFileSync(join(home, ".gemini/projects.json"), JSON.stringify({ projects }));
    for (const [id, folder] of Object.entries(marked)) {
      mkdirSync(join(home, ".gemini/tmp", id), { recursive: true });
      writeFileSync(join(home, ".gemini/tmp", id, ".project_root"), folder);
    }
    return home;
  };

  it("is the folder's name as a slug in a fresh home, the one the owner's files hold", () => {
    const home = homeWith({});
    expect(folderId(gemini, home, "/w/agents/My Agent!")).toBe("my-agent");
    expect(folderId(gemini, home, "/w/agents/...")).toBe("project");
    expect(homeRel(gemini, home, "/w/agents/main", chat("elsewhere"))).toBe(chat("main"));
    expect(ownerRel(gemini, home, chat("main"))).toBe(chat("main"));
  });

  it("is the registry's own, or the first after its name no other folder holds", () => {
    expect(folderId(gemini, homeWith({ "/w/agents/main": "kept" }), "/w/agents/main"))
      .toBe("kept");
    // Its name held by another folder in the registry, and the next by another's marker.
    const taken = homeWith({ "/home/u/main": "main" }, { "main-1": "/home/u/other" });
    expect(folderId(gemini, taken, "/w/agents/main")).toBe("main-2");
    // A registry entry another folder's marker contradicts is the CLI's to drop.
    expect(folderId(gemini, homeWith({ "/w/agents/main": "x" }, { x: "/else" }),
                    "/w/agents/main")).toBe("main");
    // A registry the CLI would reset (an id outside its characters) reads as empty.
    expect(folderId(gemini, homeWith({ "/home/u/main": "Main!" }), "/w/agents/main"))
      .toBe("main");
  });

  it("is the one a marker names the folder for, where the registry has none", () => {
    expect(folderId(gemini, homeWith({}, { zz: "/w/agents/main" }), "/w/agents/main"))
      .toBe("zz");
  });

  it("maps a home's copy to the owner's path by the folder its id is for, and back", () => {
    const home = homeWith({ "/home/u/main": "main", "/w/agents/main": "main-1" });
    expect(ownerRel(gemini, home, chat("main-1"))).toBe(chat("main"));
    expect(homeRel(gemini, home, "/w/agents/main", chat("main"))).toBe(chat("main-1"));
    // A path outside the session folders, and an engine with none, as they are.
    expect(ownerRel(gemini, home, ".gemini/settings.json")).toBe(".gemini/settings.json");
    expect(ownerRel(served().get("claude-code")!, home, chat("main-1"))).toBe(chat("main-1"));
  });
});

describe("a resume's session, when a run keeps a newer copy in the store during its fetch", () => {
  const claude = served().get("claude-code")!;
  const path = "/workspace/.sessions/owner/claude-code/.claude/projects/main/s1.jsonl";
  const copy = `${path}.ta-conflict-${LEASE.epoch}`;

  /**
   * A sandbox whose `s1` the owner's files hold as it sent it, then edited by the owner and
   * marked by a sync-in; `stage` puts a store copy in the sync agent's `out` (the staging).
   */
  async function edited() {
    const { place: made } = place();
    const p = { ...made, records: new Map([["claude-code", claude]]) };
    mkdirSync(p.sessionsIn);
    const files = new Files();
    const mirror = mirrorOf();
    const door = await client(feedOf(files, []));
    const staged = join(p.sessionsOut, "claude-code", ".claude/projects/main/s1.jsonl");
    const stage = (text: string | null) => {
      rmSync(p.sessionsOut, { recursive: true, force: true });
      if (text !== null) {
        mkdirSync(dirname(staged), { recursive: true });
        writeFileSync(staged, text);
      }
    };
    stage("one");
    await syncOut(door, p, mirror, LEASE, []);
    stage(null);
    files.set(path, { version: nextVersion(), text: "the owner's edit" });
    await syncIn(door, p, mirror);
    const fetch = () => fetchSessions(door, p, mirror, "claude-code", resumePaths(claude, "s1"),
                                      new Map([[path, sha("one")]]));
    return { p, files, mirror, door, stage, fetch };
  }

  it("not taken, is sent against the base that copy was made on: a conflict copy, never " +
     "over the owner's", async () => {
    const s = await edited();
    const { fetched } = await s.fetch();
    expect(fetched.map((each) => each.got?.sha256)).toEqual([sha("the owner's edit")]);
    // Another run kept its turn in the store meanwhile, so the root takes nothing; its
    // staging sends that copy.
    s.stage("one, and a turn kept meanwhile");
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(path)!.text, s.files.get(copy)?.text])
      .toEqual([[path], "the owner's edit", "one, and a turn kept meanwhile"]);
  });

  it("taken, moves its row to the owner's version, only while the row is the one fetched " +
     "against, and marked where a sync-in since may have named a newer one", async () => {
    const s = await edited();
    const first = await s.fetch();
    tookSessions(s.mirror, first.fetched, first.cursor);
    // Taken: the store's copy, the owner's, is in sync, never sent and never fetched again.
    s.stage("the owner's edit");
    expect((await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed).toBe(0);
    s.stage(null);
    expect((await fetchSessions(s.door, s.p, s.mirror, "claude-code", resumePaths(claude, "s1"),
                                new Map([[path, sha("the owner's edit")]]))).fetched).toEqual([]);
    // A fetch whose row a sync-out moved meanwhile (another run's turn landed) leaves it.
    s.files.set(path, { version: nextVersion(), text: "the owner's second edit" });
    await syncIn(s.door, s.p, s.mirror);
    const stale = await fetchSessions(s.door, s.p, s.mirror, "claude-code",
                                      resumePaths(claude, "s1"),
                                      new Map([[path, sha("the owner's edit")]]));
    expect(stale.fetched).toHaveLength(1);
    s.stage("a turn landed meanwhile");
    await syncOut(s.door, s.p, s.mirror, LEASE, []);
    const landed = s.mirror.get(path);
    tookSessions(s.mirror, stale.fetched, stale.cursor);
    expect(s.mirror.get(path)).toEqual(landed);
    // A fetch the owner's files moved on from before its take stays marked: fetched again.
    s.stage(null);
    s.files.set(path, { version: nextVersion(), text: "the owner's third edit" });
    await syncIn(s.door, s.p, s.mirror);
    const third = await fetchSessions(s.door, s.p, s.mirror, "claude-code",
                                      resumePaths(claude, "s1"),
                                      new Map([[path, sha("a turn landed meanwhile")]]));
    s.files.set(path, { version: nextVersion(), text: "the owner's fourth edit" });
    await syncIn(s.door, s.p, s.mirror);
    tookSessions(s.mirror, third.fetched, third.cursor);
    const fourth = await fetchSessions(s.door, s.p, s.mirror, "claude-code",
                                       resumePaths(claude, "s1"),
                                       new Map([[path, sha("the owner's third edit")]]));
    expect(fourth.fetched.map((each) => each.got?.sha256))
      .toEqual([sha("the owner's fourth edit")]);
  });

  it("gone from the owner's files, keeps its row while the store keeps a copy made since",
     async () => {
    const s = await edited();
    s.files.set(path, { version: nextVersion(), text: null });
    await syncIn(s.door, s.p, s.mirror);
    const gone = await s.fetch();
    expect(gone.fetched.map((each) => each.got)).toEqual([null]);
    // Not taken (a run kept a newer copy): sent against its base, beside the owner's removal.
    s.stage("one, and a turn kept meanwhile");
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(path)!.text, s.files.get(copy)?.text])
      .toEqual([[path], null, "one, and a turn kept meanwhile"]);
  });
});

/** A sandbox holding the owner's files as it sent them: its door, its fetches, and theirs. */
async function sent(write: Record<string, string>) {
  const { place: p, local } = place();
  const files = new Files();
  const reads: string[] = [];
  const mirror = mirrorOf();
  const door = await client(feedOf(files, reads));
  for (const [rel, text] of Object.entries(write)) {
    mkdirSync(dirname(join(local, rel)), { recursive: true });
    writeFileSync(join(local, rel), text);
  }
  await syncOut(door, p, mirror, LEASE, []);
  const read = (rel: string) => existsSync(join(local, rel))
    ? statSync(join(local, rel)).isDirectory() ? "a folder" : readFileSync(join(local, rel), "utf8")
    : null;
  return { p, local, files, reads, mirror, door, read };
}

describe("a path that changes kind in the owner's files", () => {
  it("a file where the sandbox holds a folder: its unsent files sent beside, then the owner's " +
     "file", async () => {
    const s = await sent({ "docs/kept.md": "kept", "docs/plain.md": "plain" });
    writeFileSync(join(s.local, "docs", "kept.md"), "the run's edit");
    writeFileSync(join(s.local, "docs", "new.md"), "the run's new file");
    // The owner removes the folder, as the files door does (its entries first), and makes a file.
    for (const rel of ["docs/kept.md", "docs/plain.md"]) {
      s.files.set(`/workspace/${rel}`, { version: nextVersion(), text: null });
    }
    s.files.set("/workspace/docs", { version: nextVersion(), text: "the owner's docs" });
    await syncIn(s.door, s.p, s.mirror);
    expect([s.read("docs/kept.md"), s.read("docs/new.md"), s.read("docs/plain.md")])
      .toEqual(["the run's edit", "the run's new file", null]);
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    const beside = `/workspace/docs.ta-conflict-${LEASE.epoch}`;
    expect([[...report.conflicts].sort(), s.files.get(`${beside}/kept.md`)?.text,
            s.files.get(`${beside}/new.md`)?.text, s.files.get("/workspace/docs")!.text,
            s.read("docs")])
      .toEqual([["/workspace/docs/kept.md", "/workspace/docs/new.md"], "the run's edit",
                "the run's new file", "the owner's docs", "the owner's docs"]);
    // No loop: sync-in brings the copies, and nothing is sent again.
    await syncIn(s.door, s.p, s.mirror);
    expect([s.read("docs.ta-conflict-1/new.md"),
            (await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed])
      .toEqual(["the run's new file", 0]);
  });

  it("a folder where the sandbox holds a file: its unsent edit sent beside, then the owner's " +
     "folder and what it holds", async () => {
    const s = await sent({ "notes.md": "v1" });
    writeFileSync(join(s.local, "notes.md"), "the run's edit");
    s.files.set("/workspace/notes.md", { version: nextVersion(), text: null, kind: "dir" });
    s.files.set("/workspace/notes.md/a.md", { version: nextVersion(), text: "theirs" });
    s.files.set("/workspace/notes.md/sub/c.md", { version: nextVersion(), text: "deeper" });
    s.files.set("/workspace/notes.md/b.md", { version: nextVersion(), text: "gone again" });
    s.files.set("/workspace/notes.md/b.md", { version: nextVersion(), text: null });
    await syncIn(s.door, s.p, s.mirror);
    expect(s.read("notes.md")).toBe("the run's edit");
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(`/workspace/notes.md.ta-conflict-${LEASE.epoch}`)?.text,
            s.read("notes.md/a.md"), s.read("notes.md/sub/c.md"), s.read("notes.md/b.md")])
      .toEqual([["/workspace/notes.md"], "the run's edit", "theirs", "deeper", null]);
    expect((await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed).toBe(0);
  });

  it("either way with nothing unsent: the owner's kind, at the sync-in", async () => {
    const s = await sent({ "docs/plain.md": "plain", "notes.md": "v1" });
    s.files.set("/workspace/docs/plain.md", { version: nextVersion(), text: null });
    s.files.set("/workspace/docs", { version: nextVersion(), text: "the owner's docs" });
    s.files.set("/workspace/notes.md", { version: nextVersion(), text: null, kind: "dir" });
    s.files.set("/workspace/notes.md/a.md", { version: nextVersion(), text: "theirs" });
    await syncIn(s.door, s.p, s.mirror);
    expect([s.read("docs"), s.read("notes.md/a.md")]).toEqual(["the owner's docs", "theirs"]);
    expect((await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed).toBe(0);
  });
});

describe("a folder gone from the owner's files", () => {
  const LATE = "a run's file, made once the walk read its folder";

  /**
   * The owner's files removing `docs`, as the files door does (`#remove`: the folder's own
   * entries, then those deeper, then the folder), and holding `docs` as `owner` (null: gone).
   */
  function removeDocs(files: Files, below: readonly string[], owner: string | null = null) {
    for (const rel of below) {
      files.set(`/workspace/docs/${rel}`, { version: nextVersion(), text: null });
    }
    files.set("/workspace/docs", { version: nextVersion(), text: owner });
  }

  /**
   * A sandbox holding a `plain.md` in `docs`, `docs/sub` and `docs/sub/deep` as it sent them,
   * the owner's files removing `docs` (or making a file of it, `owner`); a run writes
   * `late.md` in `at` as sync-in's walk closes that folder's listing.
   */
  async function lateIn(at: string, owner: string | null) {
    const s = await sent({ "docs/plain.md": "plain", "docs/sub/plain.md": "plain",
                           "docs/sub/deep/plain.md": "plain" });
    removeDocs(s.files, ["plain.md", "sub", "sub/deep", "sub/plain.md", "sub/deep/plain.md"],
               owner);
    listed.closed = (dir) => {
      if (dir === join(s.local, at)) {
        listed.closed = () => {};
        writeFileSync(join(s.local, at, "late.md"), LATE);
      }
    };
    await syncIn(s.door, s.p, s.mirror);
    return s;
  }

  it("keeps a file a run makes in it once the walk read past it, and sends it as any new file: " +
     "the owner's folder made again", async () => {
    // In `docs/sub/deep` the walk is `docs/sub`'s, which the owner's removal names first.
    for (const at of ["docs", "docs/sub", "docs/sub/deep"]) {
      const s = await lateIn(at, null);
      const folders = ["docs/sub", "docs/sub/deep"];
      expect([s.read(`${at}/late.md`),
              ...["docs", ...folders].map((rel) => s.read(`${rel}/plain.md`)),
              folders.filter((rel) => s.read(rel) !== null)])
        .toEqual([LATE, null, null, null,
                  folders.filter((rel) => `${at}/`.startsWith(`${rel}/`))]);
      const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
      expect([report.conflicts, report.committed, s.files.get(`/workspace/${at}/late.md`)?.text,
              s.files.get("/workspace/docs")?.kind])
        .toEqual([[], 1, LATE, "dir"]);
      // No loop: sync-in fetches nothing, and nothing is sent again.
      await syncIn(s.door, s.p, s.mirror);
      expect([s.reads, (await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed])
        .toEqual([[], 0]);
    }
  });

  it("where the owner's files make a file of it, keeps such a file, sent beside theirs, then " +
     "takes their file", async () => {
    const s = await lateIn("docs", "the owner's docs");
    expect([s.read("docs/late.md"), s.read("docs/sub")]).toEqual([LATE, null]);
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts, s.files.get(`/workspace/docs.ta-conflict-${LEASE.epoch}/late.md`)
      ?.text, s.read("docs")])
      .toEqual([["/workspace/docs/late.md"], LATE, "the owner's docs"]);
    await syncIn(s.door, s.p, s.mirror);
    expect([s.read(`docs.ta-conflict-${LEASE.epoch}/late.md`),
            (await syncOut(s.door, s.p, s.mirror, LEASE, [])).committed])
      .toEqual([LATE, 0]);
  });

  it("goes an entry at a time: what sync-out never sends, and each folder emptied, but one " +
     "holding an unsent file", async () => {
    const s = await sent({ "docs/sub/kept.md": "kept", "docs/other/deep/plain.md": "plain" });
    writeFileSync(join(s.local, "docs", "sub", "kept.md"), "the run's edit");
    mkdirSync(join(s.local, "docs", "other", "node_modules"));
    writeFileSync(join(s.local, "docs", "other", "node_modules", "x.js"), "rebuilt");
    symlinkSync("../elsewhere", join(s.local, "docs", "link"));
    writeFileSync(Buffer.concat([Buffer.from(join(s.local, "docs", "/")), Buffer.from([0xff])]),
                  "a name not UTF-8");
    removeDocs(s.files, ["sub", "other", "sub/kept.md", "other/deep", "other/deep/plain.md"]);
    await syncIn(s.door, s.p, s.mirror);
    expect([readdirSync(join(s.local, "docs")), readdirSync(join(s.local, "docs", "sub")),
            s.read("docs/sub/kept.md")])
      .toEqual([["sub"], ["kept.md"], "the run's edit"]);
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.conflicts,
            s.files.get(`/workspace/docs/sub/kept.md.ta-conflict-${LEASE.epoch}`)?.text,
            s.read("docs/sub/kept.md")])
      .toEqual([["/workspace/docs/sub/kept.md"], "the run's edit", null]);
  });
});

describe("a gone folder of many names", () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;

  it("is walked an entry at a time: what sync-in holds does not grow with its listing",
     { tags: ["large"] }, async () => {
    // The most sync-in holds while it takes a gone folder of `names` long names, each kept
    // (none ever sent), sampled at its look at each one's row.
    const held = async (names: number) => {
      const { place: p, local } = place();
      mkdirSync(join(local, "big"));
      for (let i = 0; i < names; i++) {
        writeFileSync(join(local, "big", `${i}${"x".repeat(240)}`), "");
      }
      const files = new Files([["/workspace/big", { version: nextVersion(), text: null }]]);
      const mirror = mirrorOf();
      let looks = 0;
      let most = 0;
      gc();
      gc();
      const base = process.memoryUsage().heapUsed;
      const sampled = { ...mirror, get: (at: string) => {
        if ((looks += 1) % 500 === 0) {
          gc();
          most = Math.max(most, process.memoryUsage().heapUsed - base);
        }
        return mirror.get(at);
      } };
      await syncIn(await client(feedOf(files, [])), p, sampled);
      expect(looks).toBeGreaterThanOrEqual(names);
      rmSync(join(local, "big"), { recursive: true, force: true });
      return most;
    };
    // A listing held whole would be about 300 bytes a name: 6 MB more over 20,000 names.
    expect(await held(22_000) - await held(2_000)).toBeLessThan(1_000_000);
  });
});

describe("a folder the sandbox replaced by a link", () => {
  it("L1: is a link's, whatever its folder holds: its rows neither removed nor held",
     async () => {
    const s = await sent({ "docs/a.md": "a" });
    // The link's folder holds the same names, where the walk never goes (a default line's).
    mkdirSync(join(s.local, "build", "docs"), { recursive: true });
    writeFileSync(join(s.local, "build", "docs", "a.md"), "a");
    rmSync(join(s.local, "docs"), { recursive: true });
    symlinkSync(join("build", "docs"), join(s.local, "docs"));
    const report = await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([report.committed, report.collided, s.files.get("/workspace/docs/a.md")?.text])
      .toEqual([0, [], "a"]);
  });
});

describe("the names a disk holds as one, in a sync's events", () => {
  const reported = (collided: { path: string; kept: string }[], count: number) => {
    const outbox = new Outbox();
    reportSync(outbox, { committed: 0, conflicts: [], refused: [], skipped: [],
                         skipped_unlisted: 0, match_ms: 0, unapplied: [], unapplied_count: 0,
                         list_bytes_past: 0, unnamed: [], unnamed_count: 0, collided,
                         collided_count: count, unremoved: [], unremoved_count: 0,
                         ...NONE_UNWRITTEN }, 0);
    return outbox.peek().map((frame) => frame.event as { type: string })
      .filter((event) => event.type === "ta.sync_collided");
  };

  it("L2: are said at every sync-out while any is held, and never at none", () => {
    const collided = [{ path: "/workspace/notes.md", kept: "/workspace/Notes.md" }];
    expect(reported(collided, 250))
      .toEqual([{ type: "ta.sync_collided", count: 250, collided }]);
    expect(reported([], 0)).toEqual([]);
  });
});

describe("the removal scan, of the rows the walk did not meet", () => {
  it("L3: a file the walk offered and a run removed meanwhile goes by the next sync",
     async () => {
    const s = await sent({ "keep.md": "kept" });
    writeFileSync(join(s.local, "gone.md"), "gone soon");
    const racing = await client((door, body) => {
      if (door === "commit") {
        rmSync(join(s.local, "gone.md"), { force: true });
      }
      return feedOf(s.files, s.reads)(door, body);
    });
    await syncOut(racing, s.p, s.mirror, LEASE, []);
    await syncOut(s.door, s.p, s.mirror, LEASE, []);
    expect([s.files.get("/workspace/gone.md")?.text, s.mirror.get("/workspace/gone.md"),
            s.files.get("/workspace/keep.md")?.text]).toEqual([null, undefined, "kept"]);
  });
});

describe("a folder gone from the owner's files that its user may not empty", () => {
  /**
   * `run`, the body of a module run as the user (`asUser`), `root` its argument: `door(after)`
   * its feed's answer to a read from `after` (a listing, a reset's, lists nothing), each path a
   * commit sent in `sent` (each committed), and what it put in `out`, returned.
   */
  const asTheUser = (root: string, run: string) => JSON.parse(asUser(HERE, `import {
  openMirror, reportSync, reportUnmade, SyncClient, syncIn as syncInto, syncOut }
  from "./sync.ts";
const syncIn = async (...args) => (await syncInto(...args)).report();
import { Outbox } from "./frames.ts";
const [root] = process.argv.slice(2);
const sent = [];
let door = () => ({ changes: [], reset: false, cursor: 0 });
let version = 100;
const send = async (url, init) => {
  const name = new URL(url).pathname.split("/").at(-1);
  const asked = JSON.parse(init.body);
  sent.push(...(asked.ops ?? []).map((op) => op.path));
  const body = name === "changes" ? door(asked.after)
    : name === "list" ? { entries: [], next: null }
    : name === "commit" ? { outcomes: asked.ops.map((op) => ({ path: op.path,
        outcome: "committed", entry: { version: version += 1 } })) } : null;
  return body === null ? new Response("{}", { status: 404 })
    : new Response(JSON.stringify(body), { status: 200 });
};
const client = new SyncClient("http://door", send, 1, 2);
const place = { local: root + "/ws", sessionsIn: root + "/in", sessionsOut: root + "/out",
                authority: "owner", records: new Map() };
const mirror = openMirror(":memory:");
const told = (report, by) => {
  const events = new Outbox();
  by(events, report);
  return events.peek().map((frame) => frame.event)
    .filter((event) => event.type === "ta.sync_unremoved");
};
const out = [];
${run}
console.log(JSON.stringify(out));`, [root]).out) as unknown[];

  // Sync-in runs as the device's user, not root, in the workspace every run writes; a run's
  // process (the same user) swaps a folder of the tree for a link to the user's own folders
  // the moment a mode in the tree changes, where it was or wherever in the workspace it went.
  it("is told and left, every mode as it was, a run swapping a folder of it for a link; the " +
     "sync goes on, and the next tells nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const local = join(root, "ws");
      mkdirSync(join(local, ".ta"), { recursive: true });
      writeFileSync(join(local, ".ta", "sync-ignore"), "x/\n");  // a folder not synced
      const a = join(local, "x", "a");
      const outside = join(root, "documents");
      const names = Array.from({ length: 4000 }, (_, i) => `d${i}`);
      for (const name of names) {
        mkdirSync(join(a, name), { recursive: true });
        mkdirSync(join(outside, name), { recursive: true });
      }
      giveUser(root);
      for (const name of names) {
        chmodSync(join(outside, name), 0o555);  // the user's, read-only by their choice
      }
      chmodSync(a, 0o555);
      const swapper = await racing(`const fs = require("node:fs");
const [local, a, outside] = process.argv.slice(1);
const swap = (at) => {
  try { fs.renameSync(at, at + "-was"); fs.symlinkSync(outside, at); } catch {}
};
const watcher = fs.watch(a, () => {
  watcher.close();
  swap(a);
  for (const name of fs.readdirSync(local).filter((each) => each.startsWith(".going-"))) {
    swap(local + "/" + name + "/tree/a");
  }
});
console.log("watching");`, [local, a, outside]);
      try {
        const ran = asTheUser(root, `door = (after) => ({ cursor: 2, reset: false,
  changes: after < 2 ? [{ path: "/workspace/x", kind: null, version: 2 }] : [] });
const first = await syncIn(client, place, mirror);
out.push(first, told(first, reportUnmade), await syncIn(client, place, mirror));`);
        const changed = names.filter((name) =>
          (statSync(join(outside, name)).mode & 0o777) !== 0o555);
        expect(changed).toEqual([]);
        expect([ran, statSync(a).mode & 0o777, readdirSync(local).sort()])
          .toEqual([[{ unremoved: ["/workspace/x"], unremoved_count: 1, ...NONE_UNWRITTEN },
                     [{ type: "ta.sync_unremoved", count: 1, paths: ["/workspace/x"] }],
                     { unremoved: [], unremoved_count: 0, ...NONE_UNWRITTEN }],
                    0o555, [".ta", "x"]]);
      } finally {
        swapper.kill("SIGKILL");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("synced, keeps the rows of what is left, so nothing is sent back; is told again at a " +
     "reset; and the owner's file at its path is told at each sync until it can go there",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const a = join(root, "ws", "docs", "a");
      mkdirSync(join(a, "node_modules", "x"), { recursive: true });  // never sent (`passed`)
      writeFileSync(join(a, "f.md"), "synced");
      writeFileSync(Buffer.concat([Buffer.from(join(a, "/")), Buffer.from([0xff])]),
                    "a name not UTF-8");
      giveUser(root);
      chmodSync(a, 0o555);
      const f = "/workspace/docs/a/f.md";
      const ran = asTheUser(root, `const { statSync } = await import("node:fs");
const stat = statSync(root + "/ws/docs/a/f.md");
mirror.put("${f}", { version: 1, size: stat.size, mtime_ms: stat.mtimeMs,
                     sha256: "${sha("synced")}", unread: false });
const rows = () => [mirror.get("${f}") !== undefined, mirror.get("/workspace/docs")?.unread];
door = () => ({ cursor: 2, reset: false,
                changes: [{ path: "/workspace/docs", kind: null, version: 2 }] });
out.push(await syncIn(client, place, mirror), rows());
door = (after) => ({ cursor: 3, reset: after < 3, changes: [] });
out.push(await syncIn(client, place, mirror), rows());
door = (after) => ({ cursor: 4, reset: false,
  changes: after < 4 ? [{ path: "/workspace/docs", kind: "file", version: 4 }] : [] });
out.push(await syncIn(client, place, mirror), rows());
sent.length = 0;
const report = await syncOut(client, place, mirror, { lease_id: "l", epoch: 1 }, []);
out.push([report.committed, report.unremoved, report.unremoved_count], sent,
         told(report, (events, each) => reportSync(events, each, 0)), rows());`);
      expect([ran, statSync(a).mode & 0o777, readdirSync(a).length,
              readFileSync(join(a, "f.md"), "utf8")]).toEqual([[
        { unremoved: ["/workspace/docs"], unremoved_count: 1, ...NONE_UNWRITTEN }, [true, null],
        { unremoved: [f], unremoved_count: 1, ...NONE_UNWRITTEN }, [true, null],
        { unremoved: ["/workspace/docs"], unremoved_count: 1, ...NONE_UNWRITTEN }, [true, true],
        // Sync-out sends the default sync-ignore alone: nothing of what is left.
        [1, ["/workspace/docs"], 1], ["/workspace/.ta/sync-ignore"],
        [{ type: "ta.sync_unremoved", count: 1, paths: ["/workspace/docs"] }], [true, true],
      ], 0o555, 3, "synced"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("where the owner's files make a folder of its file, is told and left, the file's row kept",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const a = join(root, "ws", "docs", "a");
      mkdirSync(a, { recursive: true });
      writeFileSync(join(a, "f.md"), "synced");
      giveUser(root);
      chmodSync(a, 0o555);
      const f = "/workspace/docs/a/f.md";
      const ran = asTheUser(root, `const { statSync } = await import("node:fs");
const stat = statSync(root + "/ws/docs/a/f.md");
mirror.put("${f}", { version: 1, size: stat.size, mtime_ms: stat.mtimeMs,
                     sha256: "${sha("synced")}", unread: false });
door = (after) => ({ cursor: 2, reset: false,
                     changes: after < 2 ? [{ path: "${f}", kind: "dir", version: 2 }] : [] });
out.push(await syncIn(client, place, mirror), mirror.get("${f}")?.version);`);
      expect([ran, statSync(a).mode & 0o777, readFileSync(join(a, "f.md"), "utf8")])
        .toEqual([[{ unremoved: [f], unremoved_count: 1, ...NONE_UNWRITTEN }, 1], 0o555, "synced"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // A sticky folder (1777, as /tmp is) holding another user's entry: its removal is refused
  // with EPERM, not EACCES, the folder being writable (Node 22 names a file's ENOTDIR).
  it("holding another user's file or folder in a sticky folder, is told and left, the sync " +
     "going on", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const local = join(root, "ws");
      const t = join(local, "x", "t");
      const u = join(local, "y", "u");
      mkdirSync(join(local, ".ta"), { recursive: true });
      writeFileSync(join(local, ".ta", "sync-ignore"), "x/\ny/\n");  // folders not synced
      mkdirSync(t, { recursive: true });
      mkdirSync(join(u, "d"), { recursive: true });
      writeFileSync(join(t, "f"), "root's");
      giveUser(root);
      for (const each of [t, join(t, "f"), u, join(u, "d")]) {
        chownSync(each, 0, 0);
      }
      chmodSync(t, 0o1777);
      chmodSync(u, 0o1777);
      const ran = asTheUser(root, `door = (after) => ({ cursor: 2, reset: false,
  changes: after < 2 ? [{ path: "/workspace/x", kind: null, version: 2 },
                        { path: "/workspace/y", kind: null, version: 2 }] : [] });
const left = await syncIn(client, place, mirror);
out.push(left, told(left, reportUnmade), await syncIn(client, place, mirror));`);
      expect([ran, statSync(t).mode & 0o7777, readFileSync(join(t, "f"), "utf8"),
              statSync(u).mode & 0o7777, readdirSync(u)]).toEqual([[
        { unremoved: ["/workspace/x", "/workspace/y"], unremoved_count: 2, ...NONE_UNWRITTEN },
        [{ type: "ta.sync_unremoved", count: 2, paths: ["/workspace/x", "/workspace/y"] }],
        { unremoved: [], unremoved_count: 0, ...NONE_UNWRITTEN },
      ], 0o1777, "root's", 0o1777, ["d"]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the owner's change into a folder its user may not write", () => {
  /**
   * `run`, the body of a module run as the user (`asUser`), `root` its argument: `door(after)`
   * its feed's answer, `owners` the owner's files a read answers (`{ version, text }` by
   * path), `refusing` the doors refused with a code of their own, each commit's paths in
   * `sent`, a write to a path of `stale` a conflict (the owner's file newer), the rest
   * committed, `sync()` a sync-out's unwritten paths, what it sent and `texts()`, and what it
   * put in `out`, returned.
   */
  const asTheUser = (root: string, run: string) => JSON.parse(asUser(HERE, `import {
  openMirror, reportUnmade, SyncClient, syncIn, syncOut } from "./sync.ts";
import { Outbox } from "./frames.ts";
const [root] = process.argv.slice(2);
const sent = [];
const owners = new Map();
const refusing = new Map();
let stale = new Set();
let texts = () => [];
let door = () => ({ changes: [], reset: false, cursor: 0 });
let version = 100;
const send = async (url, init) => {
  const name = new URL(url).pathname.split("/").at(-1);
  const asked = JSON.parse(init.body);
  if (refusing.has(name)) {
    return new Response(JSON.stringify({ error: { code: refusing.get(name), message: "no" } }),
                        { status: 403 });
  }
  sent.push(...(asked.ops ?? []).map((op) => op.path));
  const own = owners.get(asked.path);
  const body = name === "changes" ? door(asked.after)
    : name === "list" ? { entries: [], next: null }
    : name === "read" && own !== undefined
      ? { entry: { version: own.version, mode: 0, kind: "file" },
          inline: Buffer.from(own.text).toString("base64") }
    : name === "commit" ? { outcomes: asked.ops.map((op) => stale.has(op.path)
        ? { path: op.path, outcome: "conflict", current: { kind: "file" } }
        : { path: op.path, outcome: "committed", entry: { version: version += 1 } }) }
    : null;
  return body === null ? new Response("{}", { status: 404 })
    : new Response(JSON.stringify(body), { status: 200 });
};
const client = new SyncClient("http://door", send, 1, 2);
const place = { local: root + "/ws", sessionsIn: root + "/in", sessionsOut: root + "/out",
                authority: "owner", records: new Map() };
const mirror = openMirror(":memory:");
const told = (report) => {
  const events = new Outbox();
  reportUnmade(events, report);
  return events.peek().map((frame) => frame.event);
};
const sync = async () => {
  sent.length = 0;
  const report = await syncOut(client, place, mirror, { lease_id: "l", epoch: 1 }, []);
  return [[...report.unwritten].sort(), [...sent], texts()];
};
const out = [];
${run}
console.log(JSON.stringify(out));`, [root]).out) as unknown[];

  // A run's folder made read-only (as Go's module cache makes its own), holding a synced file
  // the owner's files then change, a new file of theirs, one a custom line keeps out, and a
  // new folder of theirs.
  it("is told and left, each file marked at its base: never sent as it is, a run's change " +
     "to it sent once against that base, and each taken by a sync-out once it can be",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const a = join(root, "ws", "docs", "a");
      mkdirSync(a, { recursive: true });
      mkdirSync(join(root, "ws", ".ta"));
      writeFileSync(join(root, "ws", ".ta", "sync-ignore"), "docs/a/k.md\n");
      writeFileSync(join(a, "f.md"), "synced");
      writeFileSync(join(a, "k.md"), "kept here");
      giveUser(root);
      chmodSync(a, 0o555);
      const ran = asTheUser(root, `const fs = await import("node:fs");
const a = root + "/ws/docs/a";
const at = (name) => "/workspace/docs/a/" + name;
for (const [name, digest] of [["f.md", "${sha("synced")}"], ["k.md", "${sha("kept here")}"]]) {
  const stat = fs.statSync(a + "/" + name);
  mirror.put(at(name), { version: 1, size: stat.size, mtime_ms: stat.mtimeMs, sha256: digest,
                         unread: false });
}
for (const name of ["f.md", "g.md", "k.md"]) {
  owners.set(at(name), { version: 2, text: "theirs " + name });
}
door = (after) => ({ cursor: 2, reset: false, changes: after < 2
  ? [...["f.md", "g.md", "k.md"].map((name) => ({ path: at(name), kind: "file", version: 2 })),
     { path: at("n"), kind: "dir", version: 2 }] : [] });
const rows = () => ["f.md", "g.md", "k.md"].map((name) => {
  const row = mirror.get(at(name));
  return [row.version, row.sha256, row.unread];
});
texts = () => ["f.md", "k.md"].map((name) => fs.readFileSync(a + "/" + name, "utf8"));
const first = (await syncIn(client, place, mirror)).report();
out.push(first, told(first), rows(), (await syncIn(client, place, mirror)).report().unwritten);
out.push(await sync(), rows());
fs.writeFileSync(a + "/f.md", "the run's");
stale = new Set([at("f.md")]);
out.push(await sync(), rows()[0], await sync());
fs.writeFileSync(root + "/ws/.ta/sync-ignore", "");
out.push(await sync(), rows()[2]);
fs.chmodSync(a, 0o755);
out.push(await sync(), rows(), texts(), fs.readFileSync(a + "/g.md", "utf8"));`);
      const [f, g, k] = ["f.md", "g.md", "k.md"].map((name) => `/workspace/docs/a/${name}`);
      expect(ran).toEqual([
        { unremoved: [], unremoved_count: 0, unwritten: [f!, g!, k!, "/workspace/docs/a/n"],
          unwritten_count: 4 },
        [{ type: "ta.sync_unwritten", count: 4,
           paths: [f!, g!, k!, "/workspace/docs/a/n"] }],
        [[1, sha("synced"), true], [null, "", true], [1, sha("kept here"), true]],
        [],
        // Sync-out sends the sync-ignore alone, and tells each file again, each row as it was.
        [[f!, g!, k!], ["/workspace/.ta/sync-ignore"], ["synced", "kept here"]],
        [[1, sha("synced"), true], [null, "", true], [1, sha("kept here"), true]],
        // A run's change is sent against its base (a conflict), once.
        [[f!, g!, k!], [f!], ["the run's", "kept here"]], [1, sha("the run's"), true],
        [[f!, g!, k!], [], ["the run's", "kept here"]],
        // The custom line gone, the kept file is never sent as it is: its row is its own.
        [[f!, g!, k!], ["/workspace/.ta/sync-ignore"], ["the run's", "kept here"]],
        [1, sha("kept here"), true],
        // Writable, each is taken.
        [[], [], ["theirs f.md", "theirs k.md"]],
        [[2, sha("theirs f.md"), false], [2, sha("theirs g.md"), false],
         [2, sha("theirs k.md"), false]],
        ["theirs f.md", "theirs k.md"], "theirs g.md",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // A sticky folder (1777, as /tmp is) holding another user's file: the temporary file beside
  // it is the user's to make, and its rename over that file is refused EPERM.
  it("over another user's file in a sticky folder, is told and left, no temporary file kept",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const t = join(root, "ws", "t");
      mkdirSync(t, { recursive: true });
      writeFileSync(join(t, "f.md"), "root's");
      giveUser(root);
      chownSync(t, 0, 0);
      chownSync(join(t, "f.md"), 0, 0);
      chmodSync(t, 0o1777);
      const f = "/workspace/t/f.md";
      const ran = asTheUser(root, `const fs = await import("node:fs");
const stat = fs.statSync(root + "/ws/t/f.md");
mirror.put("${f}", { version: 1, size: stat.size, mtime_ms: stat.mtimeMs,
                     sha256: "${sha("root's")}", unread: false });
owners.set("${f}", { version: 2, text: "theirs" });
door = (after) => ({ cursor: 2, reset: false,
                     changes: after < 2 ? [{ path: "${f}", kind: "file", version: 2 }] : [] });
out.push((await syncIn(client, place, mirror)).report().unwritten, mirror.get("${f}").unread);`);
      expect([ran, readdirSync(t), readFileSync(join(t, "f.md"), "utf8")])
        .toEqual([[[f], true], ["f.md"], "root's"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("of the sync-ignore's defaults, is told and left at each sync-out, the rest sent",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      mkdirSync(join(root, "ws", ".ta"), { recursive: true });
      writeFileSync(join(root, "ws", "x.md"), "the run's");
      giveUser(root);
      chmodSync(join(root, "ws", ".ta"), 0o555);
      const ran = asTheUser(root, "out.push(await sync(), await sync());");
      expect([ran, readdirSync(join(root, "ws", ".ta"))]).toEqual([[
        [["/workspace/.ta/sync-ignore"], ["/workspace/x.md"], []],
        [["/workspace/.ta/sync-ignore"], [], []],
      ], []]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // The rule is a system call's refusal of its user: a door's code of the same letters is the
  // door's refusal, thrown.
  it("is never a door's refusal, whatever its code: that throws", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      mkdirSync(join(root, "ws"), { recursive: true });
      giveUser(root);
      const ran = asTheUser(root, `refusing.set("read", "EACCES");
door = (after) => ({ cursor: 2, reset: false,
  changes: after < 2 ? [{ path: "/workspace/x.md", kind: "file", version: 2 }] : [] });
out.push(await syncIn(client, place, mirror).then(() => "synced", (error) => error.name));`);
      expect(ran).toEqual(["SyncRefused"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("a session's copy in a home that its user may not remove", () => {
  const path = "/workspace/.sessions/owner/claude-code/.claude/projects/main/c-1.jsonl";
  const folder = ".claude/projects/main";

  /**
   * `run`, the body of a module run as the user (`asUser`), `root` its argument: `home(name)`
   * the session home `root/name`, `layout` the sync's own folders, `told(report)` the events
   * `reportUnmade` pushes of it, and what it put in `out`, returned. Each home of `homes`
   * holds the session's file in a folder made read-only, as a run's engine can make it.
   */
  const asTheUser = (root: string, homes: readonly string[], run: string) => {
    for (const name of [...homes, "home", "sync", "state", "ws"]) {
      mkdirSync(join(root, name, folder), { recursive: true });
    }
    for (const name of homes) {
      writeFileSync(join(root, name, folder, "c-1.jsonl"), "synced");
    }
    giveUser(root);
    for (const name of homes) {
      chmodSync(join(root, name, folder), 0o555);
    }
    return JSON.parse(asUser(HERE, `import {
  reportUnmade, stageSessions, storeResume } from "./sync.ts";
import { keptPaths } from "./engine.ts";
import { Outbox } from "./frames.ts";
import { served } from "../../../sources/src/served.ts";
const [root] = process.argv.slice(2);
const rec = served().get("claude-code");
const layout = { sync: root + "/sync", state: root + "/state" };
const home = (name) => ({ dir: root + "/" + name, hold: (act) => Promise.resolve(act()) });
const told = (report) => {
  const events = new Outbox();
  reportUnmade(events, report);
  return events.peek().map((frame) => frame.event);
};
const out = [];
${run}
console.log(JSON.stringify(out));`, [root]).out) as unknown[];
  };
  const kept = (root: string, name: string) =>
    [statSync(join(root, name, folder)).mode & 0o777,
     readFileSync(join(root, name, folder, "c-1.jsonl"), "utf8")];

  // A stale copy (the owner's files changed it since it synced) leaves its home at sync-out.
  it("stale at a sync-out, is told and left, mode and all, and the next sync-out tells it " +
     "again; made writable, the next lets it go and keeps nothing of it", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const ran = asTheUser(root, ["home"], `const fs = await import("node:fs");
const known = async (paths) => Object.fromEntries(
  paths.map((each) => [each, { sha256: "${sha("synced")}", unread: true }]));
const sources = [{ rec, home: home("home"), kept: keptPaths(rec).sessions }];
const folder = root + "/home/${folder}";
const staged = await stageSessions(layout, "owner", "r1", [], known, sources);
out.push(staged, told(staged),
         (await stageSessions(layout, "owner", "r2", [], known, sources)).unremoved,
         fs.statSync(folder).mode & 0o777, fs.readFileSync(folder + "/c-1.jsonl", "utf8"));
fs.chmodSync(folder, 0o755);
out.push((await stageSessions(layout, "owner", "r3", [], known, sources)).unremoved,
         fs.existsSync(folder + "/c-1.jsonl"), fs.readdirSync(root + "/state/sessions-let-go"));`);
      expect(ran).toEqual([
        { refused: [], unsent: [], unremoved: [path], unremoved_count: 1, ...NONE_UNWRITTEN },
        [{ type: "ta.sync_unremoved", count: 1, paths: [path] }], [path], 0o555, "synced",
        [], false, [],
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // A copy the owner's files no longer hold leaves the run's home at a resume.
  it("gone from the owner's files at a resume, is told and left, its row unmoved", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const ran = asTheUser(root, ["home"], `const took = [];
const door = {
  fetch: async () => ({ cursor: 2, fetched: [{ path: "${path}", got: null,
                                               against: { version: 1, sha256: "s" } }] }),
  took: async (each) => { took.push(...each); },
  known: async () => ({}),
};
const left = await storeResume(layout, "r1", rec, "owner", "c-1", root + "/ws", home("home"),
                               null, door);
out.push(left, told(left), took);`);
      expect([ran, kept(root, "home")]).toEqual([[
        { unremoved: [path], unremoved_count: 1, ...NONE_UNWRITTEN },
        [{ type: "ta.sync_unremoved", count: 1, paths: [path] }], [],
      ], [0o555, "synced"]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // At a device, a resume gathers the session from the other home (its vendor home or its
  // store): a copy there the owner's files hold as it is is let go.
  it("held as it is in the other home at a resume, is told and left there", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      const ran = asTheUser(root, ["other"], `const door = {
  fetch: async () => ({ cursor: 2, fetched: [] }),
  took: async () => {},
  known: async (paths) => Object.fromEntries(
    paths.map((each) => [each, { sha256: "${sha("synced")}", unread: false }])),
};
const left = await storeResume(layout, "r1", rec, "owner", "c-1", root + "/ws", home("home"),
                               home("other"), door);
out.push(left, told(left));`);
      expect([ran, kept(root, "other")]).toEqual([[
        { unremoved: [path], unremoved_count: 1, ...NONE_UNWRITTEN },
        [{ type: "ta.sync_unremoved", count: 1, paths: [path] }],
      ], [0o555, "synced"]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // `device-sync.md`'s trace 1, with a copy the gather could not let go: once the run's newer
  // copy is sent (the row moves on), the left one must never go over it, nor be sent.
  it("left in the other home, its row moved on since: the next resume and staging keep the " +
     "newer copy; a resume in its own home fails, named, till its folder is writable, then " +
     "fetches the owner's over it", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    const sub = path.replace(".jsonl", "/x.jsonl");
    try {
      mkdirSync(join(root, "other", folder, "c-1"), { recursive: true });
      const ran = asTheUser(root, ["other"], `const fs = await import("node:fs");
let row = "${sha("synced")}";
const known = async (paths) => Object.fromEntries(
  paths.map((each) => [each, { sha256: row, unread: false }]));
const door = (fetched) => ({ fetch: async (have) => ({ cursor: 2, fetched: fetched(have) }),
                             took: async () => {}, known });
const none = door(() => []);
const file = (name) => root + "/" + name + "/${folder}/c-1.jsonl";
const resume = (run, at, from, by) => storeResume(layout, run, rec, "owner", "c-1",
                                                  root + "/ws", home(at), home(from), by);
out.push((await resume("r1", "home", "other", none)).unremoved);
fs.writeFileSync(file("home"), "newer");  // the run's turn, sent: the row is its hash
row = "${sha("newer")}";
out.push((await resume("r2", "home", "other", none)).unremoved,
         fs.readFileSync(file("home"), "utf8"));
const sources = ["home", "other"].map((name) =>
  ({ rec, home: home(name), kept: keptPaths(rec).sessions }));
const staged = await stageSessions(layout, "owner", "r3", [], known, sources);
const out3 = root + "/sync/out/r3";
out.push(staged.unsent.length, staged.unremoved,
         fs.existsSync(out3) ? fs.readdirSync(out3, { recursive: true }) : []);
// A run whose home holds the left copy: the owner's is fetched, and may not be put there
// while its folder is read-only, so the resume fails, naming it; once writable, it goes in.
// Its own folder is writable: what the home took before the failure has its row moved.
const took = [];
const fetching = (run) => ({ ...door((have) => {
  if (have["${path}"] !== undefined) {
    return [];
  }
  const at = root + "/sync/in/" + run + "/claude-code/${folder}";
  fs.mkdirSync(at + "/c-1", { recursive: true });
  fs.writeFileSync(at + "/c-1/x.jsonl", "sub");
  fs.writeFileSync(at + "/c-1.jsonl", "newer");
  return [{ path: "${sub}", got: { version: 1, size: 3, sha256: "${sha("sub")}" },
            against: { version: 0, sha256: "" } },
          { path: "${path}", got: { version: 3, size: 5, sha256: row },
            against: { version: 2, sha256: row } }];
}), took: async (each) => { took.push(each.map((one) => one.path)); } });
const failed = await resume("r4", "other", "home", fetching("r4"))
  .then(() => "resumed", (error) => error.message);
out.push(failed.startsWith("session c-1 is not resumed: ") && failed.includes(file("other")),
         fs.readFileSync(file("other"), "utf8"), fs.existsSync(root + "/sync/in/r4"), [...took]);
fs.chmodSync(root + "/other/${folder}", 0o755);
await resume("r5", "other", "home", fetching("r5"));
out.push(fs.readFileSync(file("other"), "utf8"));`);
      expect(ran).toEqual([[path], [path], "newer", 0, [path], [], true, "synced", false,
                           [[sub]], "newer"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Gemini's folder markers sit outside its copy's folder (`session_folder.markers`): one its
  // user may not write leaves no copy placed, so its row stays as the copy does. The home's
  // registry gives the working folder its own id, so the markers claim it (`folderMarks`).
  it("of Gemini, its row marked unread and its marker's folder read-only: a resume fails, " +
     "naming the marker, with nothing placed; once writable, the copy and markers go in",
     async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    const sid = "0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d";
    const chats = ".gemini/tmp/other-proj/chats";
    const rel = `${chats}/session-2026-11-22T10-00-0a1b2c3d.jsonl`;
    const owned = `.gemini/tmp/ws/chats/${rel.split("/").at(-1)!}`;
    const owner = `/workspace/.sessions/owner/gemini/${owned}`;
    const marker = ".gemini/history/other-proj";
    try {
      mkdirSync(join(root, "home", chats), { recursive: true });
      mkdirSync(join(root, "home", marker), { recursive: true });
      writeFileSync(join(root, "home", rel), "old");
      writeFileSync(join(root, "home", ".gemini/projects.json"),
                    JSON.stringify({ projects: { [join(root, "ws")]: "other-proj" } }));
      const ran = asTheUser(root, [], `const fs = await import("node:fs");
const gemini = served().get("gemini");
fs.chmodSync(root + "/home/${marker}", 0o555);
const took = [];
const door = (run) => ({
  fetch: async (have) => {
    const at = root + "/sync/in/" + run + "/gemini/${owned}";
    fs.mkdirSync(at.slice(0, at.lastIndexOf("/")), { recursive: true });
    fs.writeFileSync(at, "newer");
    return { cursor: 2,
             fetched: [{ path: "${owner}", against: { version: 2, sha256: have["${owner}"] },
                         got: { version: 3, size: 5, sha256: "${sha("newer")}" } }] };
  },
  took: async (each) => { took.push(each.map((one) => one.path)); },
  known: async (paths) => Object.fromEntries(
    paths.map((each) => [each, { sha256: "${sha("old")}", unread: true }])),
});
const resume = (run) => storeResume(layout, run, gemini, "owner", "${sid}", root + "/ws",
                                    home("home"), null, door(run));
const copy = () => fs.readFileSync(root + "/home/${rel}", "utf8");
const marks = () => [".gemini/tmp", ".gemini/history"].map((dir) =>
  fs.readFileSync(root + "/home/" + dir + "/other-proj/.project_root", "utf8"));
const leftAlone = () => fs.existsSync(root + "/home/.gemini/tmp/other-proj/.project_root");
const failed = await resume("r1").then(() => "resumed", (error) => error.message);
out.push(failed.startsWith("session ${sid} is not resumed: ")
         && failed.includes(root + "/home/${marker}/.project_root"), copy(), [...took],
         leftAlone());
fs.chmodSync(root + "/home/${marker}", 0o755);
await resume("r2");
out.push(copy(), [...took], marks());`);
      expect(ran).toEqual([true, "old", [], true, "newer", [[owner]],
                           [join(root, "ws"), join(root, "ws")]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // Its folder sticky (1777, as /tmp is) and the copy another user's: the temporary file beside
  // it is the user's to make, and its rename over the copy is refused EPERM.
  it("its row marked unread and its copy another user's in a sticky folder: a resume fails, " +
     "named, the copy as it was and no temporary file kept", async () => {
    const root = mkdtempSync(join(tmpdir(), "ta-sync-user-"));
    try {
      for (const name of ["home", "sync", "state", "ws"]) {
        mkdirSync(join(root, name, folder), { recursive: true });
      }
      writeFileSync(join(root, "home", folder, "c-1.jsonl"), "synced");
      giveUser(root);
      chownSync(join(root, "home", folder), 0, 0);
      chownSync(join(root, "home", folder, "c-1.jsonl"), 0, 0);
      chmodSync(join(root, "home", folder), 0o1777);
      const ran = JSON.parse(asUser(HERE, `import { storeResume } from "./sync.ts";
import { served } from "../../../sources/src/served.ts";
const fs = await import("node:fs");
const [root] = process.argv.slice(2);
const rec = served().get("claude-code");
const layout = { sync: root + "/sync", state: root + "/state" };
const home = { dir: root + "/home", hold: (act) => Promise.resolve(act()) };
const door = {
  fetch: async () => {
    const at = root + "/sync/in/r1/claude-code/${folder}";
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(at + "/c-1.jsonl", "newer");
    return { cursor: 2, fetched: [{ path: "${path}", against: { version: 1, sha256: "" },
                                    got: { version: 2, size: 5, sha256: "" } }] };
  },
  took: async () => {},
  known: async () => ({}),
};
const failed = await storeResume(layout, "r1", rec, "owner", "c-1", root + "/ws", home, null,
                                 door).then(() => "resumed", (error) => error.message);
console.log(JSON.stringify(failed.startsWith("session c-1 is not resumed: ")
                           && failed.includes("(EPERM)")
                           && failed.includes("it there: EPERM: operation not permitted, " +
                                              "rename ")));`, [root]).out) as unknown;
      expect([ran, readdirSync(join(root, "home", folder)),
              readFileSync(join(root, "home", folder, "c-1.jsonl"), "utf8")])
        .toEqual([true, ["c-1.jsonl"], "synced"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
