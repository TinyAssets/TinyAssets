/**
 * The owner export and the nightly manifest, one artifact (`export.ts`, `backup.ts`,
 * `changelog.ts`): a generation, a fuzzy base copy and the change log captured while it was
 * read, consistent at its end E however the owner writes meanwhile; resumable from any
 * cursor, the owner's alone; written each night by the owner's own schedule, and gone with
 * the owner's key at erasure.
 */
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OPEN } from "../../ci/fixtures";
import { MADE_TABLES, sqlIn } from "../../ci/workerd";
import {
  CHUNK_BYTES, GC_GRACE_S, GET_READS, INLINE_BYTES, LOG_BYTES, MANIFEST_PARTS, PART_ENTRY,
  SEGMENT_ENTRY,
} from "../../contract/src/limits";
import { PLATFORM_ONLY } from "../src/admission";
import { Refusal } from "../../contract/src/refusal";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import {
  GENERATION_SIZES, MANIFEST_BUSY_RETRY_S, MANIFEST_CEILING, MANIFEST_CONTINUE_S,
  RESTORABLE_LIFE_S, spread,
} from "../src/backup";
import {
  BURST_UNITS, OWNER_POOL_UNITS, OWNER_RESERVE_UNITS, ownerSlots, SHIP_UNITS,
} from "../src/holds";
import {
  decodeCursor, encodeLines, EXPORT_LIFE_S, EXPORT_PAGE_BYTES, exported, NOT_EXPORTED,
  readPage,
} from "../src/export";
import { type ChunkStore } from "../../contract/src/files";
import { CHUNK_GONE, type Files } from "../src/files";
import type { WriteGate } from "../src/gate";
import { type OwnerDO, ownerStores, type Stores } from "../src/owner-do";
import { FORWARD, MIGRATIONS, unforwardable } from "../src/schema";
import {
  type At, BURST, digest, exportFrom, generate, type Line, objectsOf, type Owner, owner, PAGE,
  replay, standing,
} from "./generation-support";
import { MUSE } from "./ledger-support";
import { eraseBegun, erasedWhole } from "./erasure-support";
import { clock, Deadline } from "../src/clock";
import { markErasing } from "../src/erasure";
import {
  drainDue, failure, gateFor, laneAt, olderObject, starterSeed, storesOn, through,
} from "./support";
import { carried } from "../src/starter-package";

afterEach(() => {
  vi.useRealTimers();
});

/** Tables the schema does not make: Lifecycle's, the runtime's and SQLite's own. */
const runtimeTable = (name: string) => name === "schema_version" || name.startsWith("sqlite_")
  || name.startsWith("_cf_") || name.startsWith("cf_agents_");

const W = "/workspace";
/** What every owner's seed holds before a test writes (`starterSeed`). */
const SEED = starterSeed();
const filled = (size: number, seed: number) =>
  Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) % 251);

async function write(o: Owner, path: string, content: Uint8Array): Promise<void> {
  await o.stub.fileWrite(o.bind(), { path, expected_etag: null, content });
}

/** `count` notices of a thousand characters each: a base of about `count` KB. */
const notices = (o: Owner, count: number) => sqlIn(o.stub,
  "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO " +
  "owner_notices (at, type, detail) SELECT 0, 'x', printf('%.1000c', 'a') FROM n", count);

/** A distinct small source file, as a repository holds. */
const source = (i: number) =>
  new TextEncoder().encode(`export const v${i} = "${"y".repeat(900)}";`);

/** The owner's rows' digest as they stand now. */
const now = (o: Owner) => runInDurableObject(o.stub, (_instance: OwnerDO, state) =>
  digest(standing(state.storage.sql)));

/** Each chunk line's bytes, fetched by hash from the open export, one call a chunk. */
async function fetched(o: Owner, lines: Line[], exportId: string): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  for (const line of lines.filter((each) => each.t === "chunk")) {
    const { chunks } = await o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: [line["sha256"] as string] });
    out.set(chunks[0]!.sha256, Buffer.from(chunks[0]!.data, "base64"));
  }
  return out;
}

/** A file's bytes as the export holds them, read last line per key. */
function bytesOf(lines: Line[], path: string, chunkBytes: Map<string, Buffer>): Uint8Array {
  const rows = (table: string) => Object.values(replay(lines)[table]!)
    .map((row) => JSON.parse(row) as Record<string, unknown>);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const entry = rows("file_entries").find((row) => row["name"] === name)!;
  const content = rows("file_contents").find((row) => row["content_id"] === entry["content_id"])!;
  if (content["inline"] !== null) {
    return Buffer.from((content["inline"] as { $base64: string }).$base64, "base64");
  }
  const chunks = rows("file_content_chunks")
    .filter((row) => row["content_id"] === entry["content_id"])
    .sort((a, b) => (a["idx"] as number) - (b["idx"] as number));
  return Buffer.concat(chunks.map((chunk) => chunkBytes.get(chunk["sha256"] as string)!));
}

/** The owner changes its policy in its session: a receipt naming that session is kept. */
async function policyInSession(o: Owner): Promise<void> {
  const { generation, policy } = await o.stub.policyRead(o.bind());
  const { tools: _tools, ...rest } = policy as typeof policy & { tools?: unknown };
  await o.stub.policyWrite(o.session(), { expected_generation: generation,
                                          policy: { ...rest, codemode: { on: false } } });
}

/** A writer at every outside call: `count` small files, a notice changed, one gone, one new. */
const busy = (count: number) => async ({ files, gate, n }: { files: Files; gate: WriteGate;
                                                             n: number }) => {
  for (let i = 0; i < count; i++) {
    await files.write(`${W}/repo/src/file-${n}-${i}.ts`, source(n * 1000 + i),
                      { expected: null, writer: "owner" });
  }
  await gate.write(() => {
    gate.storage.sql.exec("UPDATE owner_notices SET detail = 'changed ' || ? WHERE seq = ?", n, n);
    gate.storage.sql.exec("DELETE FROM owner_notices WHERE seq = ?", 1000 + n);
    gate.storage.sql.exec("INSERT INTO owner_notices (at, type, detail) VALUES (?, 'agent', " +
                          "'new')", n);
  });
};

describe("the owner export", () => {
  it("lists every exported table's rows and every chunk, whose bytes round-trip", async () => {
    const o = await owner();
    // A policy written in the owner's session first: its receipt names that session.
    await policyInSession(o);
    expect(await sqlIn(o.stub, "SELECT COUNT(*) AS n FROM policy_receipts WHERE session_id " +
                               "IS NOT NULL")).toEqual([{ n: 1 }]);
    const small = filled(100, 1);
    const big = filled(INLINE_BYTES + 5000, 2);
    await write(o, `${W}/small.txt`, small);
    await write(o, `${W}/big.bin`, big);
    await o.stub.collectionWrite(o.bind(), { collection: "board", row_id: "t1", body: "hello",
                                             expected_etag: "", private: false });
    const { lines, exportId } = await exportFrom(o, null);
    expect(lines[0]).toMatchObject({ t: "header", format: "tinyassets-export", version: 3,
                                     schema: MIGRATIONS.length, owner: o.name });
    expect(lines[0]!["gen"]).toMatch(/^[0-9a-f]{16}$/);
    expect(lines.at(-1)).toMatchObject({ t: "end" });
    expect(lines.at(-1)!["at"]).toBeGreaterThan(0);
    expect(lines.filter((line) => line.t === "header" || line.t === "end")).toHaveLength(2);
    // Read last line per key, it is exactly the owner's rows, columns as listed.
    expect(digest(replay(lines))).toBe(await now(o));
    const chunkBytes = await fetched(o, lines, exportId);
    expect(bytesOf(lines, `${W}/small.txt`, chunkBytes)).toEqual(Buffer.from(small));
    expect(bytesOf(lines, `${W}/big.bin`, chunkBytes)).toEqual(Buffer.from(big));
    // Nothing kept out appears: no table, no namespace, no data key, no session hash (the
    // policy receipt's own included).
    const [space] = await sqlIn(o.stub, "SELECT ns, data_key FROM file_space");
    const text = JSON.stringify(lines);
    for (const secret of [space!["ns"], space!["data_key"]] as string[]) {
      expect(text).not.toContain(secret);
    }
    const [session] = await sqlIn(o.stub, "SELECT session_hash FROM owner_sessions");
    expect(text).not.toContain(session!["session_hash"] as string);
    expect(lines.some((line) => line["table"] === "policy_receipts")).toBe(true);
    expect(lines.filter((line) => line["table"] === "policy_receipts")
      .every((line) => !("session_id" in (line["row"] as object)))).toBe(true);
    expect(lines.filter((line) => line.t === "row" && Object.hasOwn(NOT_EXPORTED,
                                                                    line["table"] as string)))
      .toEqual([]);
  });

  it("resumes from every cursor it ever handed out, to the same owner at E",
     async () => {
    const o = await owner();
    await notices(o, BURST + 3 * PAGE);  // past one burst, so writes land between its pages
    // A generation with a writer at every outside call: base parts and log segments.
    const made = await generate(o.stub, { duringCall: busy(2) });
    expect(made.lines.some((line) => line["seq"] !== undefined)).toBe(true);
    // An export now reads it (nothing changed since it began, by the owner's doors).
    const whole = await exportFrom(o, null);
    expect(whole.lines[0]!["gen"]).toBe(made.gen);
    expect(whole.cursors.length).toBeGreaterThan(2);
    expect(digest(replay(whole.lines))).toBe(made.atE);
    // From each cursor, the rest of the stream, exactly, however many times it is asked.
    const objects: Line[][] = [];
    for (let next: string | null = null; ;) {
      const page = await o.stub.ownerExport(o.session(), next === null ? { cursor: null }
        : { cursor: next, export_id: whole.exportId });
      objects.push(page.lines.map((line) => JSON.parse(line) as Line));
      if (page.next === null) {
        break;
      }
      next = page.next;
    }
    for (const [at, cursor] of whole.cursors.entries()) {
      const rest = await exportFrom(o, cursor, whole.exportId);
      expect(rest.lines).toEqual(objects.slice(at + 1).flat());
    }
    // A cursor is checked whole, not by its width: one spelled out at length is the same place.
    const spelled = Buffer.from(Buffer.from(whole.cursors[0]!, "base64url").toString("utf8")
      .replaceAll(",", ",".padEnd(100))).toString("base64url");
    expect(spelled.length).toBeGreaterThan(128);
    expect((await exportFrom(o, spelled, whole.exportId)).lines)
      .toEqual(objects.slice(1).flat());
    // A cursor names its export's generation; an unknown export, or a bad cursor, is refused.
    expect((await failure(() => o.stub.ownerExport(o.session(), {
      cursor: whole.cursors[0]!, export_id: "0".repeat(32) }))).message)
      .toBe("this export is not open: begin it again");
    for (const bad of ["x", "Zm9v", Buffer.from("[2,\"zz\",0]").toString("base64url"),
                       Buffer.from(`[1,"${made.gen}",0]`).toString("base64url"),
                       Buffer.from(`[2,"${"0".repeat(16)}",0]`).toString("base64url")]) {
      expect((await failure(() => o.stub.ownerExport(o.session(), {
        cursor: bad, export_id: whole.exportId }))).message)
        .toBe("an export cursor is one a page handed out");
    }
  });

  it("is the owner's alone, in its session: no outside client, no call without the session",
     async () => {
    const o = await owner();
    await o.stub.outsideAgents(o.bind(MUSE));
    expect((await failure(() => o.stub.ownerExport(o.bind(MUSE), {}))).message)
      .toBe("only the owner may export everything it holds");
    expect((await failure(() => o.stub.ownerExport(o.bind(), {}))).code).toBe("refused");
    expect((await failure(() => o.stub.ownerExport(o.session(), { cursor: null, x: 1 } as never)))
      .message).toBe("an export request is at most its cursor and its export_id: x is not one " +
                     "of its fields; its fields are cursor, export_id");
  });

  it("holds every table of the schema to exported or kept out, and every column decided",
     async () => {
    const o = await owner();
    const tables = (await sqlIn(o.stub, "SELECT name FROM sqlite_master WHERE type = 'table'"))
      .map((row) => row["name"] as string).filter((name) => !runtimeTable(name)).sort();
    const listed = [...Object.keys(exported()), ...Object.keys(NOT_EXPORTED)].sort();
    expect(tables).toEqual(listed);
    for (const [table, { columns, omitted }] of Object.entries(exported())) {
      const held = (await sqlIn(o.stub, `PRAGMA table_info(${table})`))
        .map((row) => row["name"] as string).sort();
      expect([...columns, ...Object.keys(omitted ?? {})].sort()).toEqual(held);
    }
  });

  it("reads one generation from two exports at once, one joining it while it runs",
     async () => {
    const o = await owner();
    await notices(o, 2000);
    // A generation begun and not yet carried on (its first pass had no time), due now.
    await generate(o.stub, { onePass: true });
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL");
    const [a, b] = await Promise.all([exportFrom(o, null), exportFrom(o, null)]);
    expect(a.exportId).not.toBe(b.exportId);
    expect(a.lines[0]!["gen"]).toBe(b.lines[0]!["gen"]);
    expect(a.lines).toEqual(b.lines);
    expect(await sqlIn(o.stub, "SELECT COUNT(DISTINCT gen) AS n FROM owner_exports"))
      .toEqual([{ n: 1 }]);
  });

  it("is a new reader's afresh once a changed control record its binding brings rings a run " +
     "held for a place, though its unit is quiet; a reader already open keeps its own",
     async () => {
    const o = await owner();
    const run = `run_${"4".repeat(32)}`;
    await sqlIn(o.stub, "INSERT INTO runs (id, agent, conversation, source, credential, place, " +
                "state, initiator, unattended, created_at, held) VALUES (?, 'main', ?, 'pi', " +
                "'vendor_login', 'sandbox', 'waiting', 'owner', 0, 1, 'place')",
                run, `cv_${"4".repeat(32)}`);
    const made = await generate(o.stub);
    const heldIn = (lines: Line[]) => Object.values(replay(lines)["runs"]!)
      .map((row) => JSON.parse(row) as Record<string, unknown>).find(({ id }) => id === run)!
      ["held"];
    const first = await o.stub.ownerExport(o.session(), { cursor: null });
    const page = first.lines.map((line) => JSON.parse(line) as Line);
    expect(page[0]!["gen"]).toBe(made.gen);
    // The same record, its text changed: the binding keeps it, whose trigger rings the run.
    const changed = { ...o, session: () => ({ ...o.session(),
                                              control: JSON.stringify(OPEN, null, 1) }) };
    const fresh = await exportFrom(changed, null);
    expect(await sqlIn(o.stub, "SELECT held FROM runs WHERE id = ?", run))
      .toEqual([{ held: null }]);
    expect(fresh.lines[0]!["gen"]).not.toBe(made.gen);
    expect(heldIn(fresh.lines)).toBe(null);
    // The reader opened before it reads its own generation to the end, the run held in it.
    const rest = first.next === null ? []
      : (await exportFrom(o, first.next, first.export_id)).lines;
    expect(digest(replay([...page, ...rest]))).toBe(made.atE);
    expect(heldIn([...page, ...rest])).toBe("place");
  });
});

describe("a generation", () => {
  it("exports the start and end of a delayed capture in whole milliseconds", async () => {
    // Past 2³¹ seconds, converting back from seconds puts the start just below and
    // the end just above the original whole millisecond.
    const started = 2_147_483_648_002;
    const ended = started + 15_002;
    vi.useFakeTimers({ toFake: ["Date"], now: started });
    const o = await owner();
    await drainDue(o.stub);
    const gen = await runInDurableObject(o.stub, (_, state) => {
      const { gate, backups } = storesOn(state);
      return gate.quiet(() => backups.begin(clock()));
    });
    vi.setSystemTime(ended);
    const resumed = await generate(o.stub);
    const { lines } = await exportFrom(o, null);
    expect(lines[0]).toMatchObject({ t: "header", gen, at: started });
    expect(lines.at(-1)).toEqual({ t: "end", at: ended, seq: resumed.e });
  });

  it("ends as the owner at E though the owner writes at every outside call and after " +
     "every unit", async () => {
    const o = await owner();
    await notices(o, BURST + 3 * PAGE);
    let after = 0;
    const made = await generate(o.stub, {
      duringCall: busy(10),
      afterUnit: async ({ gate }) => {
        after++;
        await gate.write(() => gate.storage.sql.exec(
          "UPDATE owner_notices SET detail = 'after ' || ? WHERE seq = ?", after, 100 + after));
      },
    });
    expect(made.notices).toEqual([]);
    expect(made.lines.at(0)).toMatchObject({ t: "header" });
    expect(after).toBeGreaterThan(5);
    expect(made.atE).toBeDefined();
    expect(digest(replay(made.lines))).toBe(made.atE);
  });

  it("carries the starter's receipts as they change while it runs",
     async () => {
    // The seed's own receipts, one a file, and its state at the carried version: a pass of
    // a later version changes them while the generation runs.
    const o = await owner();
    await notices(o, 4 * PAGE);
    const [edited, dropped] = SEED.files.map((file) => file.path);
    const later = carried().version + 1;
    let after = 0;
    const made = await generate(o.stub, {
      afterUnit: async ({ gate }) => {
        after++;
        await gate.write(() => {
          const sql = gate.storage.sql;
          if (after === 1) {
            sql.exec("UPDATE starter_receipts SET state = 'edited', offered = ? WHERE path = ?",
                     "b".repeat(64), edited!);
          } else if (after === 2) {
            sql.exec("DELETE FROM starter_receipts WHERE path = ?", dropped!);
          } else if (after === 3) {
            sql.exec("UPDATE starter_state SET version = ?", later);
          }
        });
      },
    });
    expect(made.notices).toEqual([]);
    expect(after).toBeGreaterThan(3);
    const rows = replay(made.lines);
    expect(digest(rows)).toBe(made.atE);
    expect(Object.keys(rows["starter_receipts"]!)).toHaveLength(SEED.files.length - 1);
    expect(Object.values(rows["starter_state"]!).map((row) => JSON.parse(row)["version"]))
      .toEqual([later]);
  });

  it("settles though a 5,000-file sync runs through its pass", { tags: ["large"] },
     async () => {
    const o = await owner();
    await notices(o, 3 * BURST);  // three bursts: tens of units and calls
    let written = 0;
    // The sync's files land at every outside call and after every unit, as they come.
    const sync = async (at: At) => {
      const count = Math.min(125, 5000 - written);
      written += count;
      await busy(count)(at);
    };
    const made = await generate(o.stub, { duringCall: sync, afterUnit: sync });
    expect({ written, notices: made.notices, calls: made.calls })
      .toMatchObject({ written: 5000, notices: [] });
    expect(made.atE).toBeDefined();
    expect(digest(replay(made.lines))).toBe(made.atE);
  });

  it("repeats only what was not acknowledged, wherever a pass is cut: before or after " +
     "each outside call (crash points)", { tags: ["large"] }, async () => {
    const plain = await owner();
    await notices(plain, BURST + PAGE);  // two bursts: segments before E and after
    const { calls, lines } = await generate(plain.stub, { duringCall: busy(3) });
    expect(calls).toBeGreaterThan(3);
    // Its root names log segments through E: crash points fall between the base's bursts.
    expect(lines.some((line) => line["seq"] !== undefined)).toBe(true);
    for (let call = 1; call <= calls; call++) {
      for (const when of ["before", "after"] as const) {
        const o = await owner();
        await notices(o, BURST + PAGE);
        const made = await generate(o.stub, { duringCall: busy(3), failAt: { call, when } });
        expect([call, when, made.notices]).toEqual([call, when, []]);
        expect([call, when, digest(replay(made.lines))]).toEqual([call, when, made.atE]);
      }
    }
  });

  it("gives up one a migration ran under, loudly, and begins a fresh one under the new " +
     "schema: never two schemas in one", async () => {
    const o = await owner();
    await notices(o, 200);
    const before = await generate(o.stub, { onePass: true });
    const [begun] = await sqlIn(o.stub, "SELECT gen, schema FROM owner_backups");
    expect(begun).toEqual({ gen: before.gen, schema: MIGRATIONS.length });
    // Begun under the code before the last migration, as a deploy that adds one finds it.
    await sqlIn(o.stub, "UPDATE owner_backups SET schema = ? WHERE gen = ?",
                MIGRATIONS.length - 1, before.gen);
    const after = await generate(o.stub);
    expect(after.notices).toEqual(["manifest_schema"]);
    expect(after.gen).not.toBe(before.gen);
    expect(await sqlIn(o.stub, "SELECT state, schema FROM owner_backups"))
      .toEqual([{ state: "done", schema: MIGRATIONS.length }]);
    // Its lines are one schema's, and replayed they are the owner at E.
    expect(after.lines[0]).toMatchObject({ t: "header", schema: MIGRATIONS.length });
    expect(digest(replay(after.lines))).toBe(after.atE);
  });

  it("takes its burst's units of the pool now or yields: with the pool full it reads and " +
     "puts nothing and goes on later; with room, each part's put inside its units, each " +
     "segment's inside its own, never a burst's", async () => {
    const pool = ownerSlots();
    const o = await owner();
    await notices(o, BURST + PAGE);  // two bursts, the first of two parts
    // Another object's holds: past what leaves a burst its units beside the reserve.
    const other = await pool.acquire(OWNER_POOL_UNITS - OWNER_RESERVE_UNITS - BURST_UNITS + 1);
    const held = await generate(o.stub);
    expect({ calls: held.calls, notices: held.notices, lines: held.lines.length })
      .toEqual({ calls: 0, notices: [], lines: 0 });
    const [row] = await sqlIn(o.stub, "SELECT state, cursor, parts, retry_at FROM owner_backups");
    expect(row).toMatchObject({ state: "writing", cursor: null, parts: 0 });
    expect(row!["retry_at"] as number)
      .toBeGreaterThan(Date.now() / 1000 + MANIFEST_BUSY_RETRY_S - 2);
    expect(pool.state().held).toBe(other.units);  // nothing of the burst's left held
    other.release();
    pool.resetPeak();
    // With room, the owner writing at every call: each part's put is made inside the
    // burst's units, each segment's inside its own ship hold (before or after a burst, at
    // the end: never between a burst's parts), the root's in none; all go back.
    const seen: Record<string, number[]> = { part: [], segment: [], root: [] };
    const made = await generate(o.stub, { duringCall: async (at) => {
      seen[at.kind]!.push(pool.state().held);
      await busy(2)(at);
    } });
    expect(made.notices).toEqual([]);
    expect(digest(replay(made.lines))).toBe(made.atE);
    expect(seen["part"]!.length).toBeGreaterThan(2);
    expect(new Set(seen["part"])).toEqual(new Set([BURST_UNITS]));
    expect(new Set(seen["segment"])).toEqual(new Set([SHIP_UNITS]));
    expect(seen["root"]).toEqual([0]);
    expect(pool.state()).toMatchObject({ held: 0, peak: BURST_UNITS });
  });

  it("ships a log segment outside a burst inside its own units, now or not at all: with the " +
     "pool full it puts nothing and goes on later", async () => {
    const pool = ownerSlots();
    const o = await owner();
    await notices(o, 200);
    // Begun, its capture on, and the owner's writes logged before any burst.
    await generate(o.stub, { onePass: true });
    await sqlIn(o.stub, "UPDATE owner_notices SET detail = 'changed' WHERE seq <= 50");
    const [{ logged }] = await sqlIn(o.stub, "SELECT COUNT(*) AS logged FROM change_log") as
      [{ logged: number }];
    expect(logged).toBeGreaterThan(0);
    // Another object's holds: past what leaves the ship its units beside the reserve.
    const other = await pool.acquire(OWNER_POOL_UNITS - OWNER_RESERVE_UNITS - SHIP_UNITS + 1);
    const held = await generate(o.stub);
    expect({ calls: held.calls, notices: held.notices }).toEqual({ calls: 0, notices: [] });
    const [row] = await sqlIn(o.stub, "SELECT state, segments, retry_at FROM owner_backups");
    expect(row).toMatchObject({ state: "writing", segments: 0 });
    expect(row!["retry_at"] as number)
      .toBeGreaterThan(Date.now() / 1000 + MANIFEST_BUSY_RETRY_S - 2);
    expect(await sqlIn(o.stub, "SELECT COUNT(*) AS logged FROM change_log"))
      .toEqual([{ logged }]);
    expect(pool.state().held).toBe(other.units);
    other.release();
    const made = await generate(o.stub);
    expect(made.notices).toEqual([]);
    expect(digest(replay(made.lines))).toBe(made.atE);
    expect(pool.state().held).toBe(0);
  });

  it("begins no burst once the owner's erasure begins while the log ships: no part put, " +
     "the pool never past the ship's units", async () => {
    const pool = ownerSlots();
    const o = await owner();
    await notices(o, 200);
    await generate(o.stub, { onePass: true });
    await sqlIn(o.stub, "UPDATE owner_notices SET detail = 'changed' WHERE seq <= 50");
    pool.resetPeak();
    const kinds: string[] = [];
    await generate(o.stub, { duringCall: async ({ gate, kind }) => {
      kinds.push(kind);
      if (kind === "segment") {
        // The erasure begins during the first ship's put.
        await gate.write(() => markErasing(gate.storage, clock()));
      }
    } });
    expect(kinds).toEqual(["segment"]);
    expect(pool.state()).toMatchObject({ held: 0, peak: SHIP_UNITS });
  });

  it("goes on later, never at once, when a pass ends before it does", async () => {
    const o = await owner();
    await notices(o, 100);
    await generate(o.stub, { onePass: true });
    const [row] = await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups");
    expect(row!["state"]).toBe("writing");
    expect(row!["retry_at"] as number)
      .toBeGreaterThan(Date.now() / 1000 + MANIFEST_CONTINUE_S - 2);
  });
});

describe("a generation at production sizes (rs_cap §2.1)", () => {
  /** A row's most bytes (Durable Objects' SQLite limits), as `owner-bound.test.ts` costs it. */
  const ROW_MAX = 2_000_000;
  /** Notices of 1,000 characters, every other one of three-byte characters (`€`). */
  const notices3 = (o: Owner, count: number) => sqlIn(o.stub,
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
    "INSERT INTO owner_notices (at, type, detail) SELECT i, 'x', CASE WHEN i % 2 = 0 THEN " +
    "printf('%.1000c', 'a') ELSE replace(printf('%.1000c', 'a'), 'a', '€') END FROM n", count);

  it("reads each page of three-byte characters within its bytes, its lines whole",
     { tags: ["large"] }, async () => {
    const o = await owner();
    await notices3(o, 2_000);
    const pages = await runInDurableObject(o.stub, (_instance: OwnerDO, state) => {
      const seen: { bytes: number; before: number; rows: number }[] = [];
      for (let cursor = decodeCursor(null); ;) {
        const page = readPage(state.storage.sql, cursor, { schema: MIGRATIONS.length,
                                                           owner: "owner", at: 0, gen: "g", s: 1 },
                              Number.MAX_SAFE_INTEGER, EXPORT_PAGE_BYTES);
        // Encoded as the burst encodes it: one buffer, each line whole at its end.
        const { bytes, ends } = encodeLines(page.lines);
        const text = Array.from(ends, (end, n) => new TextDecoder().decode(
          bytes.subarray(n === 0 ? 0 : ends[n - 1]!, end)));
        expect(ends.at(-1)).toBe(bytes.byteLength);
        expect(text.every((line) => line.endsWith("\n") && JSON.parse(line) !== null)).toBe(true);
        // The rows' bytes before the line that reached the page's bytes, the header not counted.
        const start = text[0]!.startsWith('{"t":"header"') ? ends[0]! : 0;
        seen.push({ bytes: bytes.byteLength, before: (ends.at(-2) ?? start) - start,
                    rows: text.filter((line) => line.includes('"table":"owner_notices"')).length });
        if (page.next === null) {
          return seen;
        }
        cursor = page.next;
      }
    });
    console.log(`pages of ${pages.map((page) => page.bytes).join(", ")} bytes`);
    // A page ends at the line that reaches its bytes, however wide (a seeded file's inline text
    // is wider than any notice). Counted in UTF-16, each page of these would hold about twice
    // its bytes before that line.
    for (const page of pages) {
      expect(page.before).toBeLessThan(EXPORT_PAGE_BYTES);
    }
    expect(pages.length).toBeGreaterThan(3);
    expect(pages.reduce((sum, page) => sum + page.rows, 0)).toBe(2_000);
  });

  it("finishes an owner of several bursts, read back exactly, each burst bounded by its " +
     "bytes and its row under a row's 2 MB", { tags: ["large"] }, async () => {
    const o = await owner();
    // 14,000 notices of 1,000 characters, every other one of three-byte characters: about
    // 29 MB of base, so that each burst counts its UTF-8, not its UTF-16 (a third of it).
    await notices3(o, 14_000);
    const bursts: number[] = [];
    let entries = 0;
    const widest = { part: 0, segment: 0 };
    let rowMost = 0;
    const made = await generate(o.stub, {
      // After every unit: a burst is recorded in one, its parts' entries appended at once.
      afterUnit: async ({ gate }) => {
        const row = gate.storage.sql.exec<{ part_list: string; segment_list: string;
                                            bytes: number }>(
          "SELECT part_list, segment_list, length(gen) + length(day) + length(state) + " +
            "coalesce(length(cursor), 0) + length(part_list) + length(segment_list) + 10 * 8 " +
            "AS bytes FROM owner_backups WHERE state = 'writing'").toArray()[0];
        if (row === undefined) {
          return;
        }
        rowMost = Math.max(rowMost, row.bytes);
        for (const entry of row.part_list.split(",")) {
          widest.part = Math.max(widest.part, entry.length + 1);
        }
        for (const entry of row.segment_list.split(",")) {
          widest.segment = Math.max(widest.segment, entry.length + 1);
        }
        const listed = row.part_list === "" ? [] : row.part_list.split(",");
        if (listed.length > entries) {
          const sizes = listed.slice(entries).map((entry) => Number(entry.split(":")[1]));
          expect(sizes.every((size) => size <= CHUNK_BYTES)).toBe(true);
          bursts.push(sizes.reduce((sum, size) => sum + size, 0));
          entries = listed.length;
        }
      },
    });
    expect(made.notices).toEqual([]);
    expect(made.atE).toBeDefined();
    // Every part split into lines that each parse (the harness parses them): whole lines.
    expect(made.lines.filter((line) => line.t === "row" && line["table"] === "owner_notices"))
      .toHaveLength(14_000);
    expect(digest(replay(made.lines))).toBe(made.atE);
    // Several bursts, each under the gather and its last page, every one counted in bytes
    // (a page at most its bytes and the line that reached them). Counted in UTF-16, a burst
    // of these would be over half again as large.
    console.log(`bursts of ${bursts.map((bytes) => (bytes / 2 ** 20).toFixed(1)).join(", ")} ` +
                `MiB; the row at most ${rowMost} bytes, its widest entries ` +
                `${JSON.stringify(widest)}`);
    expect(bursts.length).toBeGreaterThanOrEqual(3);
    const encoder = new TextEncoder();
    const widestLine = made.lines.reduce((most, line) =>
      Math.max(most, encoder.encode(JSON.stringify(line)).byteLength + 1), 0);
    for (const bytes of bursts) {
      expect(bytes).toBeLessThan(GENERATION_SIZES.gather + GENERATION_SIZES.page + widestLine);
    }
    // The row: under a row's 2 MB as it ran, and its lists' entries, at production's sizes
    // (a part's seven digits), within what the schema and the guard cost them at.
    expect(rowMost).toBeLessThan(ROW_MAX);
    expect(widest.part).toBeLessThanOrEqual(PART_ENTRY);
    expect(widest.segment).toBeLessThanOrEqual(SEGMENT_ENTRY);
    expect(MANIFEST_PARTS * Math.max(widest.part, widest.segment)).toBeLessThan(ROW_MAX);
  });
});

/** A generation finished long ago, so tonight's is due now. */
const LAST_YEARS = "INSERT INTO owner_backups (gen, day, state, cursor, parts, part_list, " +
  "bytes, s, schema, started_at, finished_at) VALUES ('ffffffffffffffff', '20200101', 'done', " +
  "NULL, 0, '', 0, 1, 1, 1, 1)";

/** A file written, then removed with its history: its chunk is garbage, in its grace. */
async function writeThenDelete(o: Owner, path: string, seed: number): Promise<string> {
  await write(o, path, filled(INLINE_BYTES + 1000, seed));
  const rows = await sqlIn(o.stub, "SELECT c.sha256 FROM file_entries e JOIN " +
    "file_content_chunks c ON c.content_id = e.content_id WHERE e.name = ?",
                           path.slice(path.lastIndexOf("/") + 1));
  await o.stub.fileRemove(o.bind(), { path, expected_etag: null, recursive: false });
  await o.stub.fileHistoryPurge(o.bind(), { path });
  return rows[0]!["sha256"] as string;
}

const stateOf = (o: Owner, sha: string) =>
  sqlIn(o.stub, "SELECT state FROM file_chunks WHERE sha256 = ?", sha);

/** The owner's namespace. */
const nsOf = async (o: Owner) =>
  (await sqlIn(o.stub, "SELECT ns FROM file_space"))[0]!["ns"] as string;

describe("an open export", () => {
  it("holds no chunk: garbage written after it opened goes on its own grace",
     async () => {
    const o = await owner();
    await exportFrom(o, null);
    // A file written and deleted after it opened: garbage, in no owner's storage number.
    const sha = await writeThenDelete(o, `${W}/after.bin`, 3);
    expect(await stateOf(o, sha)).toEqual([{ state: "garbage" }]);
    expect((await o.stub.storageUsage(o.bind())).used_bytes).toBe(SEED.bytes);
    // Its grace passed (30 days): the sweep takes it, the export open or not.
    await sqlIn(o.stub, "UPDATE file_chunks SET gc_after = 1 WHERE sha256 = ?", sha);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/x`, expected_etag: null });
    await drainDue(o.stub);
    expect(await stateOf(o, sha)).toEqual([]);
  });

  it("lives under the garbage grace, so every chunk it names is still there", async () => {
    expect(EXPORT_LIFE_S).toBeLessThan(GC_GRACE_S);
    const o = await owner();
    const big = filled(INLINE_BYTES + 10, 7);
    await write(o, `${W}/named.bin`, big);
    const { lines, exportId } = await exportFrom(o, null);
    // This test's own chunk, the seed's left out: their order in the stream is the hashes'.
    const sha = SEED.mine(lines.filter((line) => line.t === "chunk"),
                          (line) => line["sha256"] as string)[0]!["sha256"] as string;
    const [{ ends_at: endsAt }] = await sqlIn(o.stub, "SELECT ends_at FROM owner_exports") as
      [{ ends_at: number }];
    // The file goes after the export read it: its chunk is garbage, due only past the export.
    await o.stub.fileRemove(o.bind(), { path: `${W}/named.bin`, expected_etag: null,
                                        recursive: false });
    await o.stub.fileHistoryPurge(o.bind(), { path: `${W}/named.bin` });
    const [{ gc_after: due }] = await sqlIn(o.stub, "SELECT gc_after FROM file_chunks WHERE " +
                                                    "sha256 = ?", sha) as [{ gc_after: number }];
    expect(due).toBeGreaterThan(endsAt);
    expect((await fetched(o, lines, exportId)).get(sha)).toEqual(Buffer.from(big));
    // A call's chunks are the files plane's one call's reads, named in either refusal.
    const said = `an export's chunks are its export_id and 1 to ${GET_READS} sha256s`;
    expect((await failure(() => o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: "e".repeat(64) } as never))).message)
      .toBe(`${said}: sha256s is a list`);
    expect((await failure(() => o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: Array.from({ length: GET_READS + 1 }, () => sha) })))
      .message).toBe(said);
    // A hash the owner never stored, or no longer stores, is refused by name.
    expect((await failure(() => o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: ["e".repeat(64)] }))).message)
      .toBe(`not_found: ${CHUNK_GONE}`);
    await sqlIn(o.stub, "UPDATE file_chunks SET gc_after = 1 WHERE sha256 = ?", sha);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/y`, expected_etag: null });
    await drainDue(o.stub);
    expect((await failure(() => o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: [sha] }))).message).toBe(`not_found: ${CHUNK_GONE}`);
    // Ended, its id names nothing.
    expect(await o.stub.exportEnd(o.bind(), { export_id: exportId })).toEqual({ ended: true });
    expect((await failure(() => o.stub.exportChunks(o.session(), {
      export_id: exportId, sha256s: [sha] }))).message)
      .toBe("this export is not open: begin it again");
  });

  it("pins its generation through the nightly replacement until it ends", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportFrom(o, null);
    const gen = old.lines[0]!["gen"] as string;
    // The owner changes; the next generation replaces it, but the export pins it.
    await write(o, `${W}/two.txt`, filled(10, 2));
    const made = await generate(o.stub);
    expect(made.gen).not.toBe(gen);
    const ns = await nsOf(o);
    expect(await env.FILES.getManifestRoot(ns, gen)).not.toBeNull();
    const again = await exportFrom(o, old.cursors[0]!, old.exportId);
    expect(again.lines).toEqual(old.lines.slice(old.lines.length - again.lines.length));
    // Its life over, the old generation goes at the lane's next look.
    await sqlIn(o.stub, "UPDATE owner_exports SET ends_at = 1 WHERE export_id = ?",
                old.exportId);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });
    await drainDue(o.stub);
    expect(await env.FILES.getManifestRoot(ns, gen)).toBeNull();
    expect(await env.FILES.getManifestRoot(ns, made.gen)).not.toBeNull();
  });
});

describe("the nightly manifest", () => {
  it("exports the start of a nightly capture after its sweep", async () => {
    const o = await owner();
    await drainDue(o.stub);
    const passStarted = Date.now();
    const captureStarted = passStarted + 5_000;
    vi.useFakeTimers({ toFake: ["Date"], now: passStarted });
    await sqlIn(o.stub, LAST_YEARS);
    await sqlIn(o.stub, "UPDATE owner_backups SET changed_at = ?", clock());
    await sqlIn(o.stub, "UPDATE owner_backup_state SET sweep = 1");
    const gen = await runInDurableObject(o.stub, async (_, state) => {
      const { backups } = storesOn(state, through({
        sweepManifests: async (...args) => {
          const page = await env.FILES.sweepManifests(...args);
          vi.setSystemTime(captureStarted);
          return page;
        },
      }));
      await backups.run(clock(), Deadline.afterMs(PASS_MS));
      return backups.manifests().at(-1)?.gen;
    });
    expect(gen).toBeDefined();
    expect(gen).not.toBe("ffffffffffffffff");
    const { lines } = await exportFrom(o, null);
    expect(lines[0]).toMatchObject({ t: "header", gen, at: captureStarted });
  });

  it("is written by the owner's own schedule, under its key, and the older one let go",
     async () => {
    const o = await owner();
    await write(o, `${W}/kept.bin`, filled(INLINE_BYTES + 10, 5));
    const at = Date.now() / 1000;
    const tomorrow = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(),
                              new Date().getUTCDate() + 1) / 1000;
    // Due the next night, at the owner's own hour of it: one job, no poll.
    expect(await laneAt(o.stub, "manifest")).toBe(tomorrow + spread(o.name));
    expect(await laneAt(o.stub, "manifest")).toBeGreaterThan(at);
    // Last night's was written long ago: tonight's is due now.
    await sqlIn(o.stub, LAST_YEARS);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });  // re-derives jobs
    await drainDue(o.stub);
    const rows = await sqlIn(o.stub, "SELECT gen, state FROM owner_backups");
    expect(rows).toHaveLength(1);
    expect(rows[0]!["state"]).toBe("done");
    const gen = rows[0]!["gen"] as string;
    // Nothing changed since it began: no job, and the idle owner's object is never woken.
    expect(await laneAt(o.stub, "manifest")).toBeNull();
    // The root names its parts and carries the wrapped key; the parts read under it.
    const [space] = await sqlIn(o.stub, "SELECT ns, data_key FROM file_space");
    const [ns, key] = [space!["ns"] as string, space!["data_key"] as string];
    const root = (await env.FILES.getManifestRoot(ns, gen))!;
    expect(root).toMatchObject({ format: "tinyassets-manifest", gen, key });
    const parts: Uint8Array[] = await Promise.all(root.parts.map((part, index) =>
      env.FILES.getManifestPart(ns, root.key, gen, index, part.sha256)));
    const lines: Line[] = Buffer.concat(parts).toString("utf8").trimEnd().split("\n")
      .map((line: string) => JSON.parse(line) as Line);
    expect(lines[0]).toMatchObject({ t: "header", owner: o.name, gen });
    // The same stream as the export's, the chunks' bytes left in the bucket: the seed's,
    // and this test's one.
    const chunks = SEED.mine(lines.filter((line) => line.t === "chunk"),
                             (line) => line["sha256"] as string);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).not.toHaveProperty("data");
    expect(lines.some((line) => line["table"] === "file_entries"
      && (line["row"] as { name: string }).name === "kept.bin")).toBe(true);
    // A read changes nothing: still no job.
    await o.stub.fileStat(o.bind(), { path: `${W}/kept.bin` });
    expect(await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))
      .toEqual([{ changed_at: null }]);
    expect(await laneAt(o.stub, "manifest")).toBeNull();
    // A change sets it due again, the next night.
    await o.stub.fileMkdir(o.bind(), { path: `${W}/later`, expected_etag: null });
    expect((await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))[0]!["changed_at"])
      .not.toBeNull();
    for (let i = 0; i < 50 && await laneAt(o.stub, "manifest") === null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));  // the mark's own sync
    }
    expect(await laneAt(o.stub, "manifest")).toBe(tomorrow + spread(o.name));
  });

  it("past its ceiling, is given up once and the owner told, never retried in a loop",
     async () => {
    const o = await owner();
    await write(o, `${W}/k.bin`, filled(INLINE_BYTES + 10, 9));
    await sqlIn(o.stub, LAST_YEARS);
    // A generation under way with every part but none used already.
    const gen = "abcdefabcdefabcd";
    await sqlIn(o.stub, "INSERT INTO owner_backups (gen, day, state, cursor, parts, " +
                        "part_list, bytes, s, schema, started_at) VALUES (?, '20261103', " +
                        "'writing', NULL, ?, '', 0, 1, ?, ?)", gen, MANIFEST_PARTS,
                MIGRATIONS.length, Date.now() / 1000);
    await sqlIn(o.stub, "UPDATE log_capture SET gen = ?, capturing = 1", gen);
    await sqlIn(o.stub, "UPDATE owner_backup_state SET began_at = ?", Date.now() / 1000);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });  // its job set
    await drainDue(o.stub);
    expect(await sqlIn(o.stub, "SELECT gen FROM owner_backups WHERE gen = ?", gen)).toEqual([]);
    const told = await o.stub.noticeList(o.bind());
    expect(told.notices.filter((notice) => notice.type === MANIFEST_CEILING)).toHaveLength(1);
    expect(await sqlIn(o.stub, "SELECT told FROM owner_backup_state")).toEqual([{ told: 1 }]);
    expect(await sqlIn(o.stub, "SELECT capturing, gen FROM log_capture"))
      .toEqual([{ capturing: 0, gen: null }]);
    // The newest does not hold the owner's change, so it is tried again: the next night after
    // the one given up began, never every few minutes.
    expect(await laneAt(o.stub, "manifest"))
      .toBeGreaterThanOrEqual((Math.floor(Date.now() / 86_400_000) + 1) * 86_400);
  });

  it("counts a root a pass wrote again during the rewrap left, and none once asked again; " +
     "its kid is the one the object's key is under; a key or a root the ring refuses is left " +
     "and the rest wrapped all the same", async () => {
    const o = await owner();
    await olderKey(o);
    await write(o, `${W}/kept.bin`, filled(INLINE_BYTES + 10, 12));
    await sqlIn(o.stub, LAST_YEARS);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });
    await drainDue(o.stub);
    const [{ gen }] = await sqlIn(o.stub, "SELECT gen FROM owner_backups") as [{ gen: string }];
    const swept = (overrides: Partial<ChunkStore>) => runInDurableObject(o.stub,
      (_instance: OwnerDO, state) => storesOn(state, through(overrides)).files.rewrap([gen]));
    const refused = async (): Promise<never> => { throw new Refusal("data_key_refused"); };
    // The key the ring refuses stays under k1, and the root under k2 is counted against it.
    expect(await swept({ rewrapKey: refused }))
      .toEqual({ rewrapped: false, roots: 1, left: 2, kid: "k1" });
    // The files Worker's answer when a pass wrote the root between its read and its put
    // (`files/test/chunks.test.ts`): the root left as the pass wrote it.
    expect(await swept({ rewrapManifestRoot: async () => ({ key: null }) }))
      .toEqual({ rewrapped: true, roots: 1, left: 1, kid: "k2" });
    expect(await swept({ rewrapManifestRoot: refused }))
      .toEqual({ rewrapped: false, roots: 1, left: 1, kid: "k2" });
    const platform: Binding = { owner: o.name, caller: PLATFORM_CALLER, origin: null };
    expect(await o.stub.dataKeyRewrap(platform))
      .toEqual({ rewrapped: false, roots: 1, left: 0, kid: "k2" });
  });

  it("is wrapped again, with the object's key, by a rotation's sweep, an idle owner's too",
     async () => {
    const o = await owner();
    const ns = await olderKey(o);
    const body = filled(INLINE_BYTES + 10, 11);
    await write(o, `${W}/kept.bin`, body);
    await sqlIn(o.stub, LAST_YEARS);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });
    await drainDue(o.stub);
    const [{ gen }] = await sqlIn(o.stub, "SELECT gen FROM owner_backups") as [{ gen: string }];
    // A pass under the older kid's key writes its root under the active kid all the same.
    expect((await env.FILES.getManifestRoot(ns, gen))!.key.startsWith("v1.k2.")).toBe(true);
    // Idle since: no lane runs for it. The platform's sweep, and only the platform's, wraps
    // the object's own copy again; the root is found and kept under the active kid.
    expect(await laneAt(o.stub, "manifest")).toBeNull();
    expect((await failure(() => o.stub.dataKeyRewrap(o.bind()))).message).toBe(PLATFORM_ONLY);
    const platform: Binding = { owner: o.name, caller: PLATFORM_CALLER, origin: null };
    expect(await o.stub.dataKeyRewrap(platform))
      .toEqual({ rewrapped: true, roots: 1, left: 0, kid: "k2" });
    const [space] = await sqlIn(o.stub, "SELECT data_key FROM file_space");
    expect((space!["data_key"] as string).startsWith("v1.k2.")).toBe(true);
    expect(await o.stub.dataKeyRewrap(platform))
      .toEqual({ rewrapped: false, roots: 1, left: 0, kid: "k2" });
    // The same data key: what was put under the older wrap reads under the new one.
    const { lines, exportId } = await exportFrom(o, null);
    expect(bytesOf(lines, `${W}/kept.bin`, await fetched(o, lines, exportId)))
      .toEqual(Buffer.from(body));
  });

  it("is deleted with every copy of the owner's key when the owner is erased", async () => {
    const o = await owner();
    await write(o, `${W}/gone.bin`, filled(INLINE_BYTES + 10, 6));
    await sqlIn(o.stub, LAST_YEARS);
    await o.stub.fileMkdir(o.bind(), { path: `${W}/d`, expected_etag: null });
    await drainDue(o.stub);
    const [{ gen }] = await sqlIn(o.stub, "SELECT gen FROM owner_backups") as [{ gen: string }];
    const ns = await nsOf(o);
    expect(await env.FILES.getManifestRoot(ns, gen)).not.toBeNull();
    await erasedWhole(o.stub, o.name, o.session());
    // No manifest, and no object row, holds the owner's wrapped key any more: a chunk the
    // bucket still keeps is unreadable (the files Worker's sealed-object tests hold that).
    expect(await env.FILES.getManifestRoot(ns, gen)).toBeNull();
    expect(await sqlIn(o.stub, "SELECT name FROM sqlite_master WHERE name = 'file_space'"))
      .toEqual([]);
  });
});

/** The owner's namespace and wrapped key. */
const spaceOf = async (o: Owner) => {
  const [row] = await sqlIn(o.stub, "SELECT ns, data_key FROM file_space");
  return { ns: row!["ns"] as string, key: row!["data_key"] as string };
};

/**
 * The owner's key, which its seed's files are under, as a wrap before a rotation left it:
 * wrapped again under the older kid `k1` by the files Worker on a ring with `k1` active.
 * Its namespace.
 */
async function olderKey(o: Owner): Promise<string> {
  const { ns, key } = await spaceOf(o);
  await sqlIn(o.stub, "UPDATE file_space SET data_key = ?",
              (await env.FILES_OLDER.rewrapKey(ns, key)).key);
  return ns;
}

/** A generation put as a pass puts one, a part and its root, that no row of the object names. */
async function unnamed(ns: string, key: string, gen: string): Promise<void> {
  const part = await env.FILES.putManifestPart(ns, key, gen, 0, new TextEncoder().encode("left"));
  await env.FILES.putManifestRoot(ns, key, gen, [part], [], { s: 1, e: 0 });
}

const sweepState = (o: Owner) => sqlIn(o.stub,
                                       "SELECT sweep, sweep_retry FROM owner_backup_state");

describe("the sweep of generations no row names", () => {
  it("deletes, in the next pass, what a generation given up left in R2: a part that landed " +
     "with its answer lost", async () => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 21));
    const kept = await generate(o.stub);
    const { ns } = await spaceOf(o);
    await write(o, `${W}/b.bin`, filled(INLINE_BYTES + 10, 22));
    let lost: string | null = null;
    let left: string[] | null = null;
    const given = await generate(o.stub, {
      failAt: { call: 1, when: "after" },
      duringCall: async ({ gate, n }) => {
        if (n === 1) {
          // Its first put lands and its answer is lost, nothing of it recorded; the next pass
          // gives it up, its log having overflowed meanwhile, as in an R2 outage.
          lost = gate.storage.sql.exec<{ gen: string }>(
            "SELECT gen FROM owner_backups WHERE state = 'writing'").one().gen;
          await gate.quiet(() => gate.storage.sql.exec("UPDATE log_capture SET overflow = 1"));
        }
      },
      afterUnit: async ({ gate }) => {
        if (lost !== null && left === null && gate.storage.sql.exec(
              "SELECT 1 FROM owner_backups WHERE gen = ?", lost).toArray().length === 0) {
          left = await objectsOf(ns, lost);  // as the give-up left it
        }
      } });
    expect(given.notices).toEqual(["manifest_log_overflow"]);
    expect(left).toEqual(["0"]);
    expect(await objectsOf(ns, lost!)).toEqual([]);
    expect(await objectsOf(ns, kept.gen)).toContain("root");
    expect(await sweepState(o)).toEqual([{ sweep: 0, sweep_retry: null }]);
  });

  it("keeps every object of a generation the one list names: the one a pass is writing, its " +
     "put landed unrecorded, an open export's, the fallback and the newest", async () => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 31));
    const exported = await generate(o.stub);
    await exportFrom(o, null);  // open: it pins the newest, unchanged since it began
    await write(o, `${W}/b.bin`, filled(INLINE_BYTES + 10, 32));
    const fallback = await generate(o.stub);
    await write(o, `${W}/c.bin`, filled(INLINE_BYTES + 10, 33));
    // The newest's log as a busy pass's would be, recorded as its finish records it, before the
    // same pass prunes: the one before it is then kept, as the fallback.
    const newest = await generate(o.stub, { afterUnit: async ({ gate }) => {
      await gate.write(() => gate.storage.sql.exec(
        "UPDATE owner_backups SET staged = ? WHERE state = 'done' AND gen NOT IN (?, ?)",
        LOG_BYTES + 1, exported.gen, fallback.gen));
    } });
    const { ns, key } = await spaceOf(o);
    const orphan = "0123012301230123";
    await write(o, `${W}/d.bin`, filled(INLINE_BYTES + 10, 34));
    let writing: string | null = null;
    let seen: Map<string, string[]> | null = null;
    await generate(o.stub, {
      // The pass's first put lands with its answer lost: the pass ends, its part unrecorded.
      failAt: { call: 1, when: "after" },
      afterUnit: async ({ gate }) => {
        // Once that pass backed off: a generation no row names in R2, and a sweep owed.
        const row = gate.storage.sql.exec<{ gen: string; retry_at: number | null }>(
          "SELECT gen, retry_at FROM owner_backups WHERE state = 'writing'").toArray()[0];
        if (writing === null && row !== undefined && row.retry_at !== null) {
          writing = row.gen;
          await unnamed(ns, key, orphan);
          await gate.write(() => gate.storage.sql.exec(
            "UPDATE owner_backup_state SET sweep = sweep + 1"));
        }
      },
      // The next pass sweeps before it puts again: what R2 holds then.
      duringCall: async ({ n }) => {
        if (n === 2) {
          seen = new Map(await Promise.all([writing!, exported.gen, fallback.gen, newest.gen,
                                            orphan].map(async (gen) =>
            [gen, await objectsOf(ns, gen)] as const)));
        }
      } });
    expect(seen!.get(orphan)).toEqual([]);
    expect(seen!.get(writing!)).toEqual(["0"]);
    for (const gen of [exported.gen, fallback.gen, newest.gen]) {
      expect([gen, seen!.get(gen)]).toEqual([gen, expect.arrayContaining(["root"])]);
    }
    expect(await sweepState(o)).toEqual([{ sweep: 0, sweep_retry: null }]);
  });

  it("stays owed when its answer is lost after its deletes landed, backing off in its row, " +
     "and is made again from the start when another is owed while it runs", async () => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 41));
    const kept = await generate(o.stub);
    const { ns, key } = await spaceOf(o);
    const [first, second] = ["1".repeat(16), "2".repeat(16)];
    await unnamed(ns, key, first);
    await sqlIn(o.stub, "UPDATE owner_backup_state SET sweep = 1");
    /** One pass of the lane over the object's own storage, its store as `store` makes it. */
    const pass = (store: (state: DurableObjectState) => ChunkStore) =>
      runInDurableObject(o.stub, async (_instance: OwnerDO, state) => {
        const { backups } = storesOn(state, store(state));
        await backups.run(clock(), Deadline.afterMs(60_000));
        return { next: backups.next(clock()), now: clock(), ...state.storage.sql.exec<{
          sweep: number; sweep_retry: number | null }>(
          "SELECT sweep, sweep_retry FROM owner_backup_state").one() };
      });
    const lostAnswer = await pass(() => through({
      sweepManifests: async (...args) => {
        await env.FILES.sweepManifests(...args);
        throw new Error("the answer was lost");
      } }));
    expect(await objectsOf(ns, first)).toEqual([]);
    expect(lostAnswer.sweep).toBe(1);
    expect(lostAnswer.sweep_retry).toBeGreaterThan(lostAnswer.now);
    expect(lostAnswer.next).toBe(lostAnswer.sweep_retry);
    // At its retry, on the fake clock: another owed while it runs (a prune between pages) is
    // not settled by it.
    await unnamed(ns, key, second);
    vi.useFakeTimers({ toFake: ["Date"], now: lostAnswer.sweep_retry! * 1000 });
    const meanwhile = await pass((state) => through({
      sweepManifests: (...args) => {
        state.storage.sql.exec("UPDATE owner_backup_state SET sweep = sweep + 1");
        return env.FILES.sweepManifests(...args);
      } }));
    expect(await objectsOf(ns, second)).toEqual([]);
    expect([meanwhile.sweep, meanwhile.next]).toEqual([2, meanwhile.now]);
    const settled = await pass(() => env.FILES);
    expect([settled.sweep, settled.sweep_retry]).toEqual([0, null]);
    expect(await objectsOf(ns, kept.gen)).toContain("root");
  });

  it("stops, still owed, at a restore's hold begun while it runs: a wipe between its pages " +
     "leaves no row, and neither generation the record names is swept", async () => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 51));
    const pinned = await generate(o.stub);
    const { ns, key } = await spaceOf(o);
    const fresh = "3".repeat(16);
    await unnamed(ns, key, fresh);  // the pin's own, its row gone with the wipe
    await sqlIn(o.stub, "UPDATE owner_backup_state SET sweep = 1");
    let pages = 0;
    await runInDurableObject(o.stub, async (_instance: OwnerDO, state) => {
      const { backups } = storesOn(state, through({
        sweepManifests: async (space, keep) => {
          pages += 1;
          if (pages > 1) {
            return env.FILES.sweepManifests(space, keep, null);
          }
          // The wipe lands while the first page is under way: every row gone, the record wiped.
          state.storage.sql.exec("DELETE FROM owner_backups");
          state.storage.sql.exec("INSERT INTO owner_restore (only, ns, gen, step, at, fresh, " +
                                 "since) VALUES (1, ?, ?, 'wiped', 0, ?, ?)", ns, pinned.gen,
                                 fresh, clock());
          return { deleted: 0, cursor: "the next page" };
        } }));
      await backups.run(clock(), Deadline.afterMs(60_000));
    });
    expect(pages).toBe(1);
    for (const gen of [pinned.gen, fresh]) {
      expect([gen, await objectsOf(ns, gen)]).toEqual([gen, expect.arrayContaining([
        "root"])]);
    }
  });
});

/** The pass a restore's pin and a lane give the generation here: 30 s. */
const PASS_MS = 30_000;

/** The offsets into a pass at which a call lands: inside it, at its end, and past it. */
const LANDS = [[0, true], [29_999, true], [PASS_MS, false], [PASS_MS + 1, false]] as const;

/** One captured row, a notice: the change log ships it in a segment. */
const captured = (sql: SqlStorage, detail: string) =>
  sql.exec("INSERT INTO owner_notices (at, type, detail) VALUES (0, 'x', ?)", detail);

/**
 * One pass of `PASS_MS` on a held clock, over the object's own storage; the generation's
 * outside calls it begun, in order. Once a call of `moves` lands, the clock is moved `afterMs`
 * from the pass's start; `during` runs as each segment's or part's put begins (its kind's
 * count from 1). A
 * sweep's page `lost` lands, then its answer is lost. With `erases`, the owner's erasure is
 * marked, in a unit of the object's gate, as that call lands.
 */
async function heldPass(o: Owner, moves: "segment" | "part" | "sweep" | "delete",
                        afterMs: number,
                        during: (sql: SqlStorage, kind: "segment" | "part",
                                 n: number) => void = () => undefined,
                        lost = false, erases = false): Promise<string[]> {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  const begun: string[] = [];
  let erase = () => undefined as unknown;
  const landed = <R>(kind: typeof moves, put: Promise<R>) => put.then(async (answer) => {
    if (kind === moves) {
      vi.setSystemTime(start + afterMs);
      if (erases) {
        await erase();
      }
    }
    return answer;
  });
  try {
    await runInDurableObject(o.stub, async (_instance: OwnerDO, state) => {
      const { backups, gate } = storesOn(state, through({
        putManifestSegment: (...args) => {
          begun.push("segment");
          during(state.storage.sql, "segment",
                 begun.filter((each) => each === "segment").length);
          return landed("segment", env.FILES.putManifestSegment(...args));
        },
        putManifestPart: (...args) => {
          begun.push("part");
          during(state.storage.sql, "part", begun.filter((each) => each === "part").length);
          return landed("part", env.FILES.putManifestPart(...args));
        },
        putManifestRoot: (...args) => {
          begun.push("root");
          return env.FILES.putManifestRoot(...args);
        },
        deleteSegments: (...args) => {
          begun.push("delete");
          return landed("delete", env.FILES.deleteSegments(...args));
        },
        sweepManifests: (...args) => {
          begun.push("sweep");
          return landed("sweep", env.FILES.sweepManifests(...args)).then((answer) => {
            if (lost) {
              throw new Error("the sweep's answer was lost");
            }
            return answer;
          });
        },
      }));
      erase = () => gate.write(() => markErasing(gate.storage, clock()));
      await backups.run(clock(), Deadline.afterMs(PASS_MS));
    });
  } finally {
    vi.useRealTimers();
  }
  return begun;
}

/**
 * A generation whose base a pass read whole and ended in its burst, its cursor `ended`: a
 * notice written while its first segment was out falls before E and is left unshipped. Its id.
 */
async function endedWithOneLeft(o: Owner): Promise<string> {
  const { gen } = await generate(o.stub, { onePass: true });
  await sqlIn(o.stub, "INSERT INTO owner_notices (at, type, detail) VALUES (0, 'x', 'a')");
  const first = await heldPass(o, "part", PASS_MS, (sql, kind, n) => {
    if (kind === "segment" && n === 1) {
      captured(sql, "b");
    }
  });
  expect(first.filter((each) => each !== "part")).toEqual(["segment"]);
  const [row] = await sqlIn(o.stub, "SELECT cursor FROM owner_backups WHERE gen = ?", gen);
  expect(row!["cursor"]).toBe("ended");
  return gen;
}

describe("a pass's end, where one step hands the pass to the next", () => {
  it.each(LANDS)("begins the burst after a segment lands %i ms into the pass: %s",
                 async (afterMs, begins) => {
    const o = await owner();
    const { gen } = await generate(o.stub, { onePass: true });
    await sqlIn(o.stub, "INSERT INTO owner_notices (at, type, detail) VALUES (0, 'x', 'a')");
    const begun = await heldPass(o, "segment", afterMs);
    expect(begun[0]).toBe("segment");
    expect(begun.includes("part")).toBe(begins);
    // The segment that landed is kept, acknowledged, whether or not the pass went on.
    const [row] = await sqlIn(o.stub, "SELECT segments FROM owner_backups WHERE gen = ?", gen);
    expect(row!["segments"] as number).toBeGreaterThanOrEqual(1);
  });

  it.each(LANDS)("puts the root after the last segment lands %i ms into the pass: %s",
                 async (afterMs, puts) => {
    const o = await owner();
    await endedWithOneLeft(o);
    // The next pass ships that segment, the generation's last, and only then may put its root.
    expect(await heldPass(o, "segment", afterMs))
      .toEqual(puts ? ["segment", "root"] : ["segment"]);
  });

  it.each(LANDS)("puts the root after its tail's delete lands %i ms into the pass: %s",
                 async (afterMs, puts) => {
    const o = await owner();
    const gen = await endedWithOneLeft(o);
    // A tail past E, as a generation whose E was fixed again after a crash lists one.
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL, segment_list = " +
                  "segment_list || ',' || e || '-' || (e + 1) || ':' || ? || ':1' WHERE gen = ?",
                "0".repeat(64), gen);
    expect(await heldPass(o, "delete", afterMs))
      .toEqual(puts ? ["segment", "delete", "root"] : ["segment", "delete"]);
    // Done, or still writing and gone on with shortly (`MANIFEST_CONTINUE_S`).
    const [row] = await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups WHERE gen = ?",
                              gen);
    expect([row!["state"], row!["retry_at"] !== null])
      .toEqual(puts ? ["done", false] : ["writing", true]);
    if (!puts) {
      // Its tail still listed: the next pass deletes it again, harmlessly, and puts the root.
      expect(await heldPass(o, "delete", 0)).toEqual(["delete", "root"]);
    }
  });

  it.each([0, PASS_MS, PASS_MS + 1])("puts no root once the owner's erasure begins as its " +
                                     "tail's delete lands %i ms into the pass, and ends the " +
                                     "lane", async (afterMs) => {
    const o = await owner();
    const gen = await endedWithOneLeft(o);
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL, segment_list = " +
                  "segment_list || ',' || e || '-' || (e + 1) || ':' || ? || ':1' WHERE gen = ?",
                "0".repeat(64), gen);
    expect(await heldPass(o, "delete", afterMs, undefined, false, true))
      .toEqual(["segment", "delete"]);
    // The root carries the key: none once the erasure began, and nothing goes on later.
    expect(await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups WHERE gen = ?", gen))
      .toEqual([{ state: "writing", retry_at: null }]);
  });

  it("puts no root once the owner's erasure begins at its door while the tail's delete is " +
     "out, the object serving its doors meanwhile", async () => {
    const o = await owner();
    const gen = await endedWithOneLeft(o);
    await sqlIn(o.stub, "UPDATE owner_backups SET segment_list = segment_list || ',' || e || " +
                  "'-' || (e + 1) || ':' || ? || ':1' WHERE gen = ?", "0".repeat(64), gen);
    const files = gateFor(env.FILES_GATE, (await spaceOf(o)).ns);
    await files.arm("deleteSegments", { hold: "after" });
    const roots: unknown[] = [];
    const pass = runInDurableObject(o.stub, (_instance: OwnerDO, state) =>
      storesOn(state, through({ putManifestRoot: (...args) => {
        roots.push(args[2]);
        return env.FILES.putManifestRoot(...args);
      } })).backups.run(clock(), Deadline.afterMs(PASS_MS)));
    await files.held("deleteSegments");
    await o.stub.fileMkdir(o.session(), { path: `${W}/meanwhile`, expected_etag: null });
    expect(await eraseBegun(o.stub, o.session())).toEqual({ erasing: true });
    await files.release("deleteSegments");
    await pass;
    expect(roots).toEqual([]);
  });

  it("ships no more once the owner's erasure begins as a segment lands with time left, and " +
     "ends the lane", async () => {
    const o = await owner();
    const { gen } = await generate(o.stub, { onePass: true });
    // A log of two segments: 5,000 rows of about 1 kB, past one part's size.
    await sqlIn(o.stub, "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n " +
                  "WHERE i < 5000) INSERT INTO owner_notices (at, type, detail) SELECT i, " +
                  "'x', printf('%.1000c', 'a') FROM n");
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL WHERE gen = ?", gen);
    expect(await heldPass(o, "segment", 0, undefined, false, true)).toEqual(["segment"]);
    expect(await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups WHERE gen = ?", gen))
      .toEqual([{ state: "writing", retry_at: null }]);
  });

  it("ends the lane, no retry set, once the owner's erasure begins as the log written during " +
     "a burst lands at the pass's end", async () => {
    const o = await owner();
    const { gen } = await generate(o.stub, { onePass: true });
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL WHERE gen = ?", gen);
    // Nothing to ship first; a row written while the burst's first part is out is shipped
    // after it, and its segment lands at the pass's end as the erasure is marked.
    const begun = await heldPass(o, "segment", PASS_MS, (sql, kind, n) => {
      if (kind === "part" && n === 1) {
        captured(sql, "c");
      }
    }, false, true);
    expect([begun[0], begun.filter((each) => each === "segment").length, begun.at(-1)])
      .toEqual(["part", 1, "segment"]);
    expect(await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups WHERE gen = ?", gen))
      .toEqual([{ state: "writing", retry_at: null }]);
  });

  it("puts no root once the owner's erasure begins as the last segment lands with time left, " +
     "and ends the lane", async () => {
    const o = await owner();
    const gen = await endedWithOneLeft(o);
    await sqlIn(o.stub, "UPDATE owner_backups SET retry_at = NULL WHERE gen = ?", gen);
    expect(await heldPass(o, "segment", 0, undefined, false, true)).toEqual(["segment"]);
    expect(await sqlIn(o.stub, "SELECT state, retry_at FROM owner_backups WHERE gen = ?", gen))
      .toEqual([{ state: "writing", retry_at: null }]);
  });

  it.each(LANDS.flatMap(([afterMs, opens]) => [false, true].map((retrying) =>
    [afterMs, opens, retrying] as const)))("opens tonight's generation with no sweep to make, " +
                                           "the pass %i ms in: %s (a failed sweep's retry not " +
                                           "yet due: %s)", async (afterMs, opens, retrying) => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 61));
    await sqlIn(o.stub, LAST_YEARS);
    await sqlIn(o.stub, "UPDATE owner_backups SET changed_at = ?", Date.now() / 1000);
    if (retrying) {
      await sqlIn(o.stub, "UPDATE owner_backup_state SET sweep = 1, sweep_retry = ?",
                  Date.now() / 1000 + 3600);
    }
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    try {
      await runInDurableObject(o.stub, (_instance: OwnerDO, state) => {
        const until = Deadline.afterMs(PASS_MS);
        vi.setSystemTime(start + afterMs);  // as if a unit before tonight's took that long
        return storesOn(state).backups.run(clock(), until);
      });
    } finally {
      vi.useRealTimers();
    }
    const fresh = await sqlIn(o.stub, "SELECT gen FROM owner_backups WHERE gen != ?",
                              "ffffffffffffffff");
    expect(fresh.length).toBe(opens ? 1 : 0);
    // No sweep stood in the way: none owed, or one not yet due, still owed and backed off.
    const [state] = await sweepState(o);
    expect([(state!["sweep"] as number) > 0, state!["sweep_retry"] !== null])
      .toEqual([retrying, retrying]);
  });

  it.each(LANDS.flatMap(([afterMs, opens]) => [false, true].map((lost) =>
    [afterMs, opens, lost] as const)))("opens tonight's generation after the sweep's last page " +
                                       "lands %i ms into the pass: %s (its answer lost: %s)",
                                       async (afterMs, opens, lost) => {
    const o = await owner();
    await write(o, `${W}/a.bin`, filled(INLINE_BYTES + 10, 61));
    // Then tonight's made due and a sweep owed by SQL alone, so no door syncs the schedule
    // and no alarm's pass races the held one.
    const { ns, key } = await spaceOf(o);
    await unnamed(ns, key, "4".repeat(16));
    await sqlIn(o.stub, LAST_YEARS);
    await sqlIn(o.stub, "UPDATE owner_backups SET changed_at = ?", Date.now() / 1000);
    await sqlIn(o.stub, "UPDATE owner_backup_state SET sweep = 1");
    const begun = await heldPass(o, "sweep", afterMs, undefined, lost);
    expect(begun[0]).toBe("sweep");
    const fresh = await sqlIn(o.stub, "SELECT gen FROM owner_backups WHERE gen != ?",
                              "ffffffffffffffff");
    expect(fresh.length).toBe(opens ? 1 : 0);
    // The sweep that landed is settled, or one whose answer was lost backs off, either way.
    const [state] = await sweepState(o);
    expect([(state!["sweep"] as number) > 0, state!["sweep_retry"] !== null])
      .toEqual([lost, lost]);
  });
});

describe("a generation once the object starts again", () => {
  // The lane's night is the generation's recorded day's (`Backups.next`): each case starts on
  // the fake clock at noon of one day, so none crosses a midnight between its generation's day
  // and the night it expects. That day is tomorrow's, as the alarms set on it run on the real
  // one: a day gone would have every job due at once.
  const DAY_MS = 86_400_000;
  const day = Math.floor(Date.now() / DAY_MS) + 1;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: day * DAY_MS + DAY_MS / 2 });
  });

  /** A new export, read whole: its generation, lines, cursors and id. */
  async function exportedWhole(o: Owner) {
    const read = await exportFrom(o, null);
    return { ...read, gen: read.lines[0]!["gen"] as string };
  }

  /** Whether finished generation `gen` can be restored now, as `restore.source` names it. */
  const restorable = (o: Owner, gen: string) => runInDurableObject(o.stub,
    (_instance: OwnerDO, state) => storesOn(state).backups.restorable(gen, clock()));

  /** The night after the cases' day, at the owner's own hour of it: the lane's nightly job. */
  const tonight = (o: Owner) => (day + 1) * DAY_MS / 1000 + spread(o.name);

  /**
   * The owner's object made again at `schema`, as a deploy that adds the migrations since
   * finds it: every row it holds put back, with the columns that schema has, and its
   * generations recorded as written at that schema; then evicted, so its next start migrates
   * it.
   */
  async function startedFrom(o: Owner, schema: number): Promise<void> {
    await runInDurableObject(o.stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      const made = () => sql.exec<{ name: string }>(MADE_TABLES).toArray()
        .map((table) => table.name)
        .filter((name) => name !== "schema_version" && name !== "schema_digests");
      const held = new Map(made().map((table) => [table, sql.exec<Record<string,
        SqlStorageValue>>(`SELECT * FROM "${table}"`).toArray()]));
      olderObject(state, schema);
      // Put back with that schema's triggers off, so nothing they keep counts a row twice.
      const triggers = sql.exec<{ name: string; sql: string }>(
        "SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").toArray();
      for (const trigger of triggers) {
        sql.exec(`DROP TRIGGER "${trigger.name}"`);
      }
      for (const table of made()) {
        const columns = new Set(sql.exec<{ name: string }>(`PRAGMA table_info("${table}")`)
          .toArray().map((column) => column.name));
        sql.exec(`DELETE FROM "${table}"`);
        for (const row of held.get(table) ?? []) {
          const kept = Object.keys(row).filter((column) => columns.has(column));
          sql.exec(`INSERT INTO "${table}" (${kept.map((column) => `"${column}"`).join(", ")}) ` +
                     `VALUES (${kept.map(() => "?").join(", ")})`,
                   ...kept.map((column) => row[column]!));
        }
      }
      for (const trigger of triggers) {
        sql.exec(trigger.sql);
      }
      sql.exec("UPDATE owner_backups SET schema = ?", schema);
    });
    await evictDurableObject(o.stub);
  }

  it("is replaced for a new reader once a restore can no longer bring it forward, and the " +
     "lane is due for it; an open cursor reads its own to its end", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportedWhole(o);
    expect(await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))
      .toEqual([{ changed_at: null }]);
    // Written before the newest migration a restore cannot bring a generation across.
    const refused = FORWARD.findLastIndex((why) => why !== null) + 1;
    await startedFrom(o, refused - 1);
    expect(await sqlIn(o.stub, "SELECT version FROM schema_version"))
      .toEqual([{ version: MIGRATIONS.length }]);
    expect(await restorable(o, old.gen)).toBe(false);
    expect(await laneAt(o.stub, "manifest")).toBe(tonight(o));
    const fresh = await exportedWhole(o);
    expect(fresh.gen).not.toBe(old.gen);
    expect(fresh.lines[0]).toMatchObject({ t: "header", schema: MIGRATIONS.length });
    expect(await restorable(o, fresh.gen)).toBe(true);
    const rest = await exportFrom(o, old.cursors[0]!, old.exportId);
    expect(rest.lines).toEqual(old.lines.slice(old.lines.length - rest.lines.length));
  });

  it("of the schema before, is reused while a restore brings it forward, the start's " +
     "migration changing nothing it holds; across a refusal, that start marks it", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportedWhole(o);
    await startedFrom(o, MIGRATIONS.length - 1);
    expect(await sqlIn(o.stub, "SELECT version FROM schema_version"))
      .toEqual([{ version: MIGRATIONS.length }]);
    // Whether it loads is the newest migration's to say (`FORWARD`): on its own it is reused,
    // unmarked, and no job is set; across a refusal the start marks it and it is replaced, as
    // the case above.
    const loads = unforwardable(MIGRATIONS.length - 1) === null;
    expect(await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))
      .toEqual([{ changed_at: loads ? null : expect.any(Number) }]);
    expect(await restorable(o, old.gen)).toBe(loads);
    expect(await laneAt(o.stub, "manifest")).toBe(loads ? null : tonight(o));
    expect((await exportedWhole(o)).gen === old.gen).toBe(loads);
  });

  it("is replaced once the start changed what it holds: a sign-in let go is the owner's " +
     "change, as any unit's", async () => {
    const o = await owner();
    // An engine this code no longer runs on a sign-in, as pi has none: the start lets it go.
    await sqlIn(o.stub, "INSERT INTO engine_signins (engine, place, signed_in, checked_at, " +
                "changed_at) VALUES ('pi', 'sandbox', 1, 1, 1)");
    const engines = (lines: Line[]) => Object.values(replay(lines)["engine_signins"]!)
      .map((row) => (JSON.parse(row) as { engine: string }).engine);
    const old = await exportedWhole(o);
    expect(engines(old.lines)).toContain("pi");
    await evictDurableObject(o.stub);
    expect(await laneAt(o.stub, "manifest")).toBe(tonight(o));
    const fresh = await exportedWhole(o);
    expect(fresh.gen).not.toBe(old.gen);
    expect(engines(fresh.lines)).not.toContain("pi");
  });

  it("is reused after a start that changed nothing, with no job: an idle wake marks nothing",
     async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportedWhole(o);
    await evictDurableObject(o.stub);
    expect(await laneAt(o.stub, "manifest")).toBeNull();
    expect((await exportedWhole(o)).gen).toBe(old.gen);
  });

  it("is made afresh the night after while it cannot be restored though nothing changed, as " +
     "the owner is told", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportedWhole(o);
    // Written while more of the owner changed than a restore stages.
    await sqlIn(o.stub, "UPDATE owner_backups SET staged = ?", LOG_BYTES + 1);
    await evictDurableObject(o.stub);
    expect(await restorable(o, old.gen)).toBe(false);
    expect(await laneAt(o.stub, "manifest")).toBe(tonight(o));
    // That night come: written and begun long ago, its job is due as the object starts.
    await sqlIn(o.stub, "UPDATE owner_backups SET day = '20200101'");
    await sqlIn(o.stub, "UPDATE owner_backup_state SET began_at = 1");
    await evictDurableObject(o.stub);
    await drainDue(o.stub);
    const newest = (await sqlIn(o.stub, "SELECT gen, state FROM owner_backups ORDER BY seq"))
      .at(-1)!;
    expect(newest).toMatchObject({ state: "done" });
    expect(newest["gen"]).not.toBe(old.gen);
    expect(await restorable(o, newest["gen"] as string)).toBe(true);
  });

  it("is not a new reader's while it cannot be restored, though nothing changed", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const old = await exportedWhole(o);
    await sqlIn(o.stub, "UPDATE owner_backups SET staged = ?", LOG_BYTES + 1);
    await evictDurableObject(o.stub);
    expect(await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))
      .toEqual([{ changed_at: null }]);
    const fresh = await exportedWhole(o);
    expect(fresh.gen).not.toBe(old.gen);
    expect(await restorable(o, fresh.gen)).toBe(true);
  });

  /** One lane pass now whose generation's parts R2 refuses: no replacement finishes. */
  const failingPass = (o: Owner) => runInDurableObject(o.stub, (_instance: OwnerDO, state) =>
    storesOn(state, through({ putManifestPart: () => Promise.reject(new Error("R2 down")) }))
      .backups.run(clock(), Deadline.afterMs(60_000)));

  /**
   * An owner's generation from before the newest migration a restore refuses, read by an
   * export first if `read`, the object then started across that migration: its start marks
   * the generation, which no longer stands as the owner from then on.
   */
  async function acrossRefusal(read: boolean) {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const gen = read ? (await exportedWhole(o)).gen : (await generate(o.stub)).gen;
    await startedFrom(o, FORWARD.findLastIndex((why) => why !== null));
    const [{ changed_at: changed }] = await sqlIn(o.stub,
      "SELECT changed_at FROM owner_backups WHERE gen = ?", gen) as [{ changed_at: number }];
    expect(changed).not.toBeNull();
    return { o, gen, ns: await nsOf(o), ends: changed + RESTORABLE_LIFE_S };
  }

  for (const read of [false, true]) {
    it(`across a migration a restore refuses, goes ${read ? "though an export read it" : "idle"} ` +
       "once that start is RESTORABLE_LIFE_S old, while no replacement can finish",
       async () => {
      const { o, gen, ns, ends } = await acrossRefusal(read);
      vi.useFakeTimers({ toFake: ["Date"], now: (ends - 60) * 1000 });
      await failingPass(o);
      expect(await sqlIn(o.stub, "SELECT gen FROM owner_backups WHERE gen = ?", gen))
        .toEqual([{ gen }]);
      vi.setSystemTime((ends + 1) * 1000);
      await failingPass(o);
      // The one it tried stands unfinished; the old one, its row and every object, is gone.
      expect(await sqlIn(o.stub, "SELECT state FROM owner_backups"))
        .toEqual([{ state: "writing" }]);
      expect(await env.FILES.getManifestRoot(ns, gen)).toBeNull();
      expect(await objectsOf(ns, gen)).toEqual([]);
    });
  }

  it("goes once the owner's first write after a start is RESTORABLE_LIFE_S old, while no " +
     "replacement can finish", async () => {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const { gen } = await generate(o.stub);
    await evictDurableObject(o.stub);
    expect(await sqlIn(o.stub, "SELECT changed_at FROM owner_backups"))
      .toEqual([{ changed_at: null }]);
    await write(o, `${W}/two.txt`, filled(10, 2));
    const [{ changed_at: changed }] = await sqlIn(o.stub,
      "SELECT changed_at FROM owner_backups WHERE gen = ?", gen) as [{ changed_at: number }];
    const ns = await nsOf(o);
    const ends = changed + RESTORABLE_LIFE_S;
    vi.useFakeTimers({ toFake: ["Date"], now: (ends - 60) * 1000 });
    await failingPass(o);
    vi.setSystemTime((ends + 1) * 1000);
    await failingPass(o);
    expect(await sqlIn(o.stub, "SELECT state FROM owner_backups"))
      .toEqual([{ state: "writing" }]);
    expect(await env.FILES.getManifestRoot(ns, gen)).toBeNull();
  });

  /**
   * An owner's generation begun and left under way at the schema before, `parted` with its
   * parts recorded and its root's put failed, a reader bound to it first if `read` (its first
   * page), the object then started at the newest: a generation the writer gives up, as its
   * base and log are the old schema's (`#carry`).
   */
  async function writingFrom(parted: boolean, read = false) {
    const o = await owner();
    await write(o, `${W}/one.txt`, filled(10, 1));
    const { gen } = await generate(o.stub, { onePass: true });
    const bound = read ? await o.stub.ownerExport(o.session(), { cursor: null }) : null;
    if (parted) {
      await runInDurableObject(o.stub, (_instance: OwnerDO, state) =>
        storesOn(state, through({ putManifestRoot: () => Promise.reject(new Error("R2 down")) }))
          .backups.run(clock(), Deadline.afterMs(60_000)));
    }
    const [{ parts }] = await sqlIn(o.stub,
      "SELECT parts FROM owner_backups WHERE gen = ? AND state = 'writing'", gen) as
      [{ parts: number }];
    expect(parts > 0).toBe(parted);
    await startedFrom(o, MIGRATIONS.length - 1);
    // Its pass due again, as the lane set it when the last one stopped.
    const [{ retry }] = await sqlIn(o.stub, "SELECT retry_at AS retry FROM owner_backups " +
                                    "WHERE gen = ?", gen) as [{ retry: number | null }];
    if (retry !== null) {
      vi.setSystemTime(retry * 1000);
    }
    return { o, gen, bound };
  }

  it("being written at the schema before when a reader bound to it, is given up: that reader " +
     "is told to begin again, and a new one reads a fresh one to its end", async () => {
    const { o, gen, bound } = await writingFrom(false, true);
    expect(bound).toMatchObject({ pending: true });
    await expect(exportFrom(o, bound!.next, bound!.export_id))
      .rejects.toThrow("this export is not open: begin it again");
    const fresh = await exportedWhole(o);
    expect(fresh.gen).not.toBe(gen);
    expect(fresh.lines.at(-1)).toMatchObject({ t: "end" });
  });

  it("being written at the schema before, its replacement not finished in the pass, goes on " +
     "MANIFEST_CONTINUE_S later, not at once", async () => {
    const { o, gen } = await writingFrom(false);
    const next = await runInDurableObject(o.stub, async (_instance: OwnerDO, state) => {
      const { backups } = storesOn(state);
      // No time left: the replacement begun, not carried.
      await backups.run(clock(), Deadline.afterMs(0));
      return backups.next(clock());
    });
    expect(await sqlIn(o.stub, "SELECT gen FROM owner_backups WHERE state = 'writing'"))
      .not.toEqual([{ gen }]);
    expect(next).toBe(clock() + MANIFEST_CONTINUE_S);
  });

  for (const parted of [false, true]) {
    it(`being written at the schema before, ${parted ? "its parts recorded" : "no part yet"}, ` +
       "is given up for a new reader, who reads a fresh one to its end", async () => {
      const { o, gen } = await writingFrom(parted);
      // The first page a new reader is handed: pending, or a fresh generation's, never one of
      // the generation the writer gives up (its parts here are this code's, so its header's
      // schema would not tell).
      const first = await o.stub.ownerExport(o.session(), { cursor: null });
      const header = first.lines.length === 0 ? null
        : JSON.parse(first.lines[0]!) as { gen?: string };
      expect(header?.gen).not.toBe(gen);
      const fresh = await exportedWhole(o);
      expect(fresh.gen).not.toBe(gen);
      expect(fresh.lines[0]).toMatchObject({ t: "header", schema: MIGRATIONS.length });
      expect(await sqlIn(o.stub, "SELECT gen, state FROM owner_backups"))
        .toEqual([{ gen: fresh.gen, state: "done" }]);
      expect(await sqlIn(o.stub, "SELECT COUNT(*) AS told FROM owner_notices WHERE type = ?",
                         "manifest_schema")).toEqual([{ told: 1 }]);
    });
  }

  it("being written at the schema before, is replaced by the writer in one unit: a reader " +
     "bound right after it goes gets the replacement, never a second one", async () => {
    const { o, gen } = await writingFrom(false);
    const seen = await runInDurableObject(o.stub, async (_instance: OwnerDO, state) => {
      const { gate } = storesOn(state);
      const sql = state.storage.sql;
      const writing = () => sql.exec("SELECT 1 FROM owner_backups WHERE state = 'writing'")
        .toArray().length;
      let reader: string | null = null;
      let most = 0;
      let stores: Stores | null = null;
      // After each of the lane's units: once the old one is gone, a new reader binds.
      const quiet = async <T>(unit: () => T): Promise<T> => {
        const value = await gate.quiet(unit);
        if (reader === null && sql.exec("SELECT 1 FROM owner_backups WHERE gen = ?", gen)
              .toArray().length === 0) {
          reader = await gate.quiet(() => stores!.backups.forExport(clock()));
        }
        most = Math.max(most, writing());
        return value;
      };
      stores = ownerStores({ storage: gate.storage, write: gate.write, quiet }, env, state.id);
      await stores.backups.run(clock(), Deadline.afterMs(60_000));
      return { reader, most };
    });
    expect(seen.most).toBe(1);
    expect(await sqlIn(o.stub, "SELECT gen, state FROM owner_backups"))
      .toEqual([{ gen: seen.reader, state: "done" }]);
  });
});
