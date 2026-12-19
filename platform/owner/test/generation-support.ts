/**
 * Generations under test (`backup.ts`, `changelog.ts`): an owner with a session,
 * the stream replayed last line per key, the owner's rows as they stand, a digest of either
 * to compare, and a harness that runs a generation in the owner's own storage with a writer
 * at every outside call (and, if asked, after every unit), failing one outside call if asked,
 * each pass a fresh lane as a restarted object makes it: the object's own (`ownerStores`), at
 * production's sizes and on the isolate's pool.
 */
import { createHash } from "node:crypto";

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";

import { MADE_TABLES, sqlIn } from "../../ci/workerd";
import { GENERATION_SIZES } from "../src/backup";
import { ChangeLog } from "../src/changelog";
import { chunkLine, type Cursor, decodeCursor, exported, readPage } from "../src/export";
import type { Files } from "../src/files";
import type { WriteGate } from "../src/gate";
import { type OwnerDO, ownerStores, type Stores } from "../src/owner-do";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { objectPrefix } from "../../contract/src/files";
import { randomHex } from "../../contract/src/ids";
import { MCP, MUSE, signedIn } from "./ledger-support";
import { admittedOwner, drainDue, olderObject, OPEN_RECORD, storesOn, through } from "./support";

export type Line = Record<string, unknown> & { t: string };

/**
 * What R2 holds of generation `gen` in namespace `ns`, each by its place in the generation:
 * `root`, or the rest of its key after the generation's id (a part's `0`, a segment's
 * `l/0-3`). Read from the namespace's keys (`objectPrefix`), not the files Worker's layout.
 */
export async function objectsOf(ns: string, gen: string): Promise<string[]> {
  const held: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.BLOBS.list({ prefix: objectPrefix(ns),
                                        ...(cursor === undefined ? {} : { cursor }) });
    for (const { key } of page.objects) {
      const steps = key.split("/");
      const at = steps.indexOf(gen);
      if (at >= 0) {
        held.push(steps.slice(at + 1).join("/") || "root");
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return held;
}

/**
 * Notices of a thousand characters enough for a generation's page, and for its burst, at the
 * sizes every lane cuts at (`GENERATION_SIZES`): each one's line is a little longer, so this
 * many fill a page or a burst and spill into the next.
 */
export const PAGE = Math.ceil(GENERATION_SIZES.page / 1_000);
export const BURST = Math.ceil(GENERATION_SIZES.gather / 1_000);
/** Rows as a reader keeps them: each table's rows by key, the last line for a key winning. */
export type Rows = Record<string, Record<string, string>>;

/** An owner of its own, admitted and signed in, with a session. */
export async function owner() {
  const name = `owner-${crypto.randomUUID()}`;
  const stub: DurableObjectStub<OwnerDO> = await admittedOwner(name);
  const at = signedIn();
  const bind = (origin: typeof MUSE | null = null, extra: Partial<Binding> = {}): Binding =>
    ({ owner: name, caller: name, origin, control: OPEN_RECORD,
       ...(origin === null ? {} : { source: MCP, authenticated_at: at }), ...extra });
  const { session } = await stub.sessionOpen(bind(null, { authenticated_at: at }));
  return { name, stub, bind, session: () => bind(null, { session }) };
}
export type Owner = Awaited<ReturnType<typeof owner>>;

/** A stream's lines replayed, last line per (table, key) winning, `gone` taking one away. */
export function replay(lines: Line[]): Rows {
  const tables = exported();
  const out: Rows = Object.fromEntries(Object.keys(tables).map((table) => [table, {}]));
  for (const line of lines) {
    const table = line["table"] as string;
    if (line.t === "row") {
      const row = line["row"] as Record<string, unknown>;
      out[table]![JSON.stringify(tables[table]!.key.map((column) => row[column]))] =
        JSON.stringify(row);
    } else if (line.t === "gone") {
      delete out[table]![JSON.stringify(line["key"])];
    }
  }
  return out;
}

/** The owner's exported rows as they stand, keyed as `replay` keys them. */
export function standing(sql: Pick<SqlStorage, "exec">): Rows {
  const tables = exported();
  return Object.fromEntries(Object.entries(tables).map(([table, { columns, key }]) => [
    table, Object.fromEntries(sql.exec<Record<string, SqlStorageValue>>(
      `SELECT ${[...new Set([...columns, ...key])].join(", ")} FROM ${table}`).toArray()
      .map((row) => [JSON.stringify(key.map((column) => row[column])), JSON.stringify(
        Object.fromEntries(columns.map((column) => {
          const value = row[column];
          return [column, value instanceof ArrayBuffer
            ? { $base64: Buffer.from(value).toString("base64") } : value];
        })))]))]));
}

/** A digest of rows, whatever order they were gathered in. */
export function digest(rows: Rows): string {
  const hash = createHash("sha256");
  for (const table of Object.keys(rows).sort()) {
    for (const key of Object.keys(rows[table]!).sort()) {
      // Each row as JSON reads it back, so a number's spelling does not matter.
      hash.update(`${table}\0${key}\0${JSON.stringify(JSON.parse(rows[table]![key]!))}\n`);
    }
  }
  return hash.digest("hex");
}

/** What a generation's run gave: its id, its lines, E, and the owner's digest at E. */
export interface Generated {
  readonly gen: string;
  readonly lines: Line[];
  readonly e: number;
  /** The owner's rows' digest at E, as the harness saw them when the log was at E. */
  readonly atE: string | undefined;
  readonly notices: string[];
  readonly calls: number;
}

/**
 * Where a harness's hook acts: the owner's files for a writer of the test's own, wired as the
 * object wires them (`storesOn`), the gate it writes through, and the pass's stores, the
 * lane's own.
 */
export interface At {
  readonly files: Files;
  readonly gate: WriteGate;
  readonly stores: Stores;
  readonly n: number;
}

export interface Harness {
  /** At the start of every outside call of the generation, before it is made. */
  readonly duringCall?: (at: At & { kind: "part" | "segment" | "root" }) => Promise<void>;
  /** After every unit of the generation (`n` counts units, from 100,000). */
  readonly afterUnit?: (at: At) => Promise<void>;
  /** The outside call to fail, by its number, before it is made or after it landed. */
  readonly failAt?: { readonly call: number; readonly when: "before" | "after" };
  /** Begin it and stop, a pass with no time to carry it on, for an export to join. */
  readonly onePass?: boolean;
}

/** The notices a generation gives the owner (`backup.ts`, `changelog.ts`): its own kinds. */
const MANIFEST_NOTICES = "type LIKE 'manifest%'";

/**
 * Run a generation of `stub`'s owner (begun, or the one under way), pass after pass, each a
 * fresh lane over the owner's own storage, until it finishes.
 */
export function generate(stub: DurableObjectStub<OwnerDO>, harness: Harness = {}):
    Promise<Generated> {
  return runInDurableObject(stub, async (_instance: OwnerDO, state) => {
    const { gate, files } = storesOn(state);
    const told = () => state.storage.sql.exec<{ seq: number }>(
      `SELECT coalesce(max(seq), 0) AS seq FROM owner_notices WHERE ${MANIFEST_NOTICES}`)
      .one().seq;
    const before = told();
    // The owner's digest at each E a pass fixes: right after the unit that read the base's
    // last page (its answer names `last`, E), before anything else writes. Only there, so
    // the harness costs one digest a pass, never one a unit.
    const digests = new Map<number, string>();
    const note = (value: unknown) => {
      const last = (value as { last?: unknown } | null)?.last;
      if (typeof last === "number" && !digests.has(last)) {
        digests.set(last, digest(standing(state.storage.sql)));
      }
    };
    let calls = 0;
    let stores: Stores;
    const call = <A extends unknown[], R>(kind: "part" | "segment" | "root",
                                          made: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        const n = ++calls;
        await harness.duringCall?.({ files, gate, stores, n, kind });
        if (harness.failAt?.call === n && harness.failAt.when === "before") {
          throw new Error("an outside call failed before it was made");
        }
        const done = await made(...args);
        if (harness.failAt?.call === n && harness.failAt.when === "after") {
          throw new Error("an outside call's answer was lost after it landed");
        }
        return done;
      };
    const real = env.FILES;
    const store = through({
      putManifestPart: call("part", (ns, key, gen, part, bytes) =>
        real.putManifestPart(ns, key, gen, part, bytes)),
      putManifestSegment: call("segment", (ns, key, gen, a, b, bytes) => {
        // A segment's own bytes, never a view of a larger buffer: RPC would carry all of it.
        if (bytes.buffer.byteLength !== bytes.byteLength) {
          throw new Error(`a segment of ${bytes.byteLength} bytes sent as a view of a ` +
                          `${bytes.buffer.byteLength}-byte buffer`);
        }
        return real.putManifestSegment(ns, key, gen, a, b, bytes);
      }),
      putManifestRoot: call("root", (ns, key, gen, parts, segments, span) =>
        real.putManifestRoot(ns, key, gen, parts, segments, span)),
    });
    let units = 100_000;
    const quiet = async <T>(unit: () => T): Promise<T> => {
      const value = await gate.quiet(unit);
      note(value);
      await harness.afterUnit?.({ files, gate, stores, n: ++units });
      return value;
    };
    // The object's own lane, over the gate's units (each noted, then the hook), its outside
    // calls through `store`, as a restarted object builds it.
    const lane = () => {
      stores = ownerStores({ storage: gate.storage, write: gate.write, quiet },
                           { ...env, FILES: store }, state.id);
      return stores.backups;
    };
    // The one under way, or a new one, begun now (its owner changed since the last).
    if (state.storage.sql.exec("SELECT 1 FROM owner_backups WHERE state = 'writing'")
          .toArray().length === 0) {
      await gate.write(() => gate.storage.sql.exec(
        "UPDATE owner_backups SET changed_at = ? WHERE changed_at IS NULL", Date.now() / 1000));
    }
    const opening = lane();
    const existing = new Set(opening.manifests().map(({ gen }) => gen));
    let gen = await gate.quiet(() => opening.forExport(Date.now() / 1000));
    for (let pass = 0; pass < 40; pass++) {
      const backups = lane();
      const now = Date.now() / 1000;
      await backups.run(now, now + (harness.onePass === true ? 0 : 60));
      // A migration can replace the writer and finish its replacement in one pass.
      // An overflow leaves older backups in place. None is the result of this run.
      if (!backups.kept(gen)) {
        gen = backups.writing() ??
          backups.manifests().find((row) => !existing.has(row.gen))?.gen ?? gen;
      }
      // After a give-up, carry out the sweep while it is due.
      const at = Date.now() / 1000;
      if (harness.onePass === true || backups.finished(gen) ||
          (!backups.kept(gen) && backups.next(at) !== at)) {
        break;
      }
    }
    const { ns } = await files.space();
    const root = await real.getManifestRoot(ns, gen);
    const lines: Line[] = [];
    if (root !== null) {
      for (const [at, part] of root.parts.entries()) {
        lines.push(...new TextDecoder().decode(await real.getManifestPart(
          ns, root.key, gen, at, part.sha256)).trimEnd().split("\n")
          .map((line) => JSON.parse(line) as Line));
      }
      for (const segment of root.segments) {
        lines.push(...new TextDecoder().decode(await real.getManifestSegment(
          ns, root.key, gen, segment.a, segment.b, segment.sha256)).trimEnd().split("\n")
          .map((line) => JSON.parse(line) as Line));
      }
    }
    const notices = state.storage.sql.exec<{ type: string }>(
      `SELECT type FROM owner_notices WHERE ${MANIFEST_NOTICES} AND seq > ? ORDER BY seq`,
      before).toArray().map((row) => row.type);
    return { gen, lines, e: root?.e ?? -1,
             atE: root === null ? undefined : digests.get(root.e), notices, calls };
  });
}

/**
 * `stub`'s owner (`name`) as a restore brings it back: a generation run, the object lost (its
 * storage gone, its instance reset as a crash resets it), then restored from that generation
 * as the platform drives it, step after step until done. The restored object's stub.
 */
export async function restored(stub: DurableObjectStub<OwnerDO>, name: string):
    Promise<DurableObjectStub<OwnerDO>> {
  const { gen } = await generate(stub);
  const [space] = await sqlIn(stub, "SELECT ns FROM file_space");
  await runInDurableObject(stub, async (_instance: OwnerDO, state) => {
    await state.storage.deleteAlarm();
    await state.storage.deleteAll();
  });
  try {
    await runInDurableObject(stub, (_instance: OwnerDO, state) => state.abort("reset"));
  } catch {
    // the reset's own error, as a crash's
  }
  const fresh = env.OWNER.getByName(name);
  const platform: Binding = { owner: name, caller: PLATFORM_CALLER, origin: null };
  await fresh.restoreBegin(platform, { namespace: space!["ns"] as string, gen });
  for (let n = 0; n < 50; n++) {
    const step = await fresh.restoreStep(platform);
    if (step.step === "done") {
      return fresh;
    }
    if (step.step === "failed") {
      throw new Error(`the restore failed: ${JSON.stringify(step)}`);
    }
  }
  throw new Error("the restore did not end");
}

/**
 * A generation of `stub`'s owner (`name`) as an object at schema `schema` writes it, sealed in
 * the owner's namespace under its key: the object made again at that schema (every table
 * dropped and that schema's migrations applied), its exported rows put back as they stood,
 * column for column, so a column that schema lacks fails it; its base read by the export
 * (`readPage`) under a header of that schema; and a log that schema's own triggers capture (a
 * notice changed, two written and one of them gone), shipped as one segment
 * (`ChangeLog.segment`). Its id, the namespace, and the owner's rows at its E but `except`'s.
 * An exported table a later migration first made is there empty, its rows not put back, as
 * the export reads every table this code exports: a generation of that schema holds no line
 * of it, as this one holds none. The object is left at that schema, its alarm gone: a test loses it next.
 */
export function writtenAt(stub: DurableObjectStub<OwnerDO>, name: string, schema: number,
                          except: readonly string[] = []):
    Promise<{ gen: string; ns: string; atE: string }> {
  return runInDurableObject(stub, async (_instance: OwnerDO, state) => {
    const sql = state.storage.sql;
    await state.storage.deleteAlarm();
    const { ns, data_key: key } = sql.exec<{ ns: string; data_key: string }>(
      "SELECT ns, data_key FROM file_space").one();
    const tables = Object.keys(exported());
    const rows = Object.fromEntries(tables.map((table) => [table, sql.exec<Record<string,
      SqlStorageValue>>(`SELECT * FROM ${table}`).toArray()]));
    const made = new Map(sql.exec<{ name: string; sql: string }>(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table'").toArray()
      .map((table) => [table.name, table.sql]));
    olderObject(state, schema);
    const there = new Set(sql.exec<{ name: string }>(MADE_TABLES).toArray()
      .map((table) => table.name));
    for (const table of tables.filter((each) => !there.has(each))) {
      sql.exec(made.get(table)!);
    }
    // Put back with that schema's triggers off, so nothing they keep counts a row twice.
    const triggers = sql.exec<{ name: string; sql: string }>(
      "SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").toArray();
    for (const trigger of triggers) {
      sql.exec(`DROP TRIGGER ${trigger.name}`);
    }
    for (const table of tables.filter((each) => there.has(each))) {
      sql.exec(`DELETE FROM ${table}`);
      for (const row of rows[table]!) {
        const columns = Object.keys(row);
        sql.exec(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${
          columns.map(() => "?").join(", ")})`, ...columns.map((column) => row[column]!));
      }
    }
    for (const trigger of triggers) {
      sql.exec(trigger.sql);
    }
    const gen = randomHex(8);
    sql.exec("UPDATE log_capture SET gen = ?, s = 1, capturing = 1", gen);
    const lines: string[] = [];
    for (let cursor: Cursor | null = decodeCursor(null); cursor !== null;) {
      const page = readPage(sql, cursor, { schema, owner: name, at: Date.now(), gen, s: 1 },
                            Number.MAX_SAFE_INTEGER, GENERATION_SIZES.page);
      lines.push(...page.lines, ...page.chunks.map(chunkLine));
      cursor = page.next;
    }
    sql.exec("INSERT INTO owner_notices (at, type, detail) VALUES (1, 'y', ?), (2, 'y', 'gone')",
             `written at schema ${schema}`);
    sql.exec("UPDATE owner_notices SET detail = 'changed' WHERE seq = (SELECT min(seq) FROM " +
               "owner_notices)");
    sql.exec("DELETE FROM owner_notices WHERE seq = (SELECT max(seq) FROM owner_notices)");
    const e = sql.exec<{ e: number }>("SELECT max(seq) AS e FROM change_log").one().e;
    sql.exec("UPDATE log_capture SET e = ?, capturing = 0", e);
    const segment = await new ChangeLog(state.storage).segment(0, e);
    const rowsAtE = standing(sql);
    for (const table of except) {
      delete rowsAtE[table];
    }
    // Cut into parts as a burst cuts them: whole lines, each part within one.
    const parts: string[][] = [[]];
    let size = 0;
    for (const line of lines) {
      const n = Buffer.byteLength(line, "utf8") + 1;
      if (size + n > GENERATION_SIZES.part) {
        parts.push([]);
        size = 0;
      }
      parts.at(-1)!.push(line);
      size += n;
    }
    const encoder = new TextEncoder();
    const put = [];
    for (const [at, part] of parts.entries()) {
      put.push(await env.FILES.putManifestPart(ns, key, gen, at,
                                               encoder.encode(`${part.join("\n")}\n`)));
    }
    const shipped = await env.FILES.putManifestSegment(ns, key, gen, 0, e, segment);
    await env.FILES.putManifestRoot(ns, key, gen, put, [{ a: 0, b: e, ...shipped }],
                                    { s: 1, e });
    return { gen, ns, atE: digest(rowsAtE) };
  });
}

/** Every page of an export from `cursor`, the lane driven while one is not yet written. */
export async function exportFrom(o: Owner, cursor: string | null, exportId?: string):
    Promise<{ lines: Line[]; cursors: string[]; exportId: string }> {
  const lines: Line[] = [];
  const cursors: string[] = [];
  let id = exportId;
  for (let next: string | null = cursor, waits = 0; ;) {
    const page = await o.stub.ownerExport(o.session(), next === null ? { cursor: null }
      : { cursor: next, export_id: id! });
    id = page.export_id;
    if (page.pending) {
      if (++waits > 400) {
        throw new Error("the export's generation did not go on");
      }
      await drainDue(o.stub);
      await new Promise((resolve) => setTimeout(resolve, 25));
      next = page.next;
      continue;
    }
    lines.push(...page.lines.map((line) => JSON.parse(line) as Line));
    if (page.next === null) {
      return { lines, cursors, exportId: id };
    }
    cursors.push(page.next);
    next = page.next;
  }
}
