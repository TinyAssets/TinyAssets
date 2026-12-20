/**
 * The cutover's import doors (`import_research.md` §3, slice 3): every existing owner's
 * data, carried from the old stack's backup into the owner's own object while it is still
 * `pending`, by the doors' import consumer (`doors/src/import/`) from the bundle the
 * importer's job built (`platform/import/bundle.ts`). Deleted at the cutover with the job,
 * the consumer and their bindings (tasks.md §9).
 *
 * The doors are the `import` class's (`contract/doors.json`): the object takes them only
 * from the platform's reserved caller with an import binding, and only while the owner is
 * `pending`; every other caller and state is refused (`refused`, terminal), and the import
 * binding reaches no other door (`owner-do.ts`, `#bind`). They write only the imported tree
 * (`IMPORTED`), the owner's policy, its collections and one notice, each through the
 * object's own write path, so the schema's triggers, the charges, the counters, the quotas
 * (the tier's numbers as the binding carries them, and the owner's own settings, which the
 * import never raises: Fact 15) and a body's placement are the platform's own:
 *
 * - `importRows`: the policy (`Policy.imported`), then collection rows (`Collections.write`
 *   through the object's placing unit, a body past `PLACE_BYTES` placed in R2), at most
 *   `IMPORT_ROWS` rows and `IMPORT_BATCH_BYTES` encoded a call (the contract's bounds,
 *   `contract/src/import-message.ts`, which the consumer batches by);
 * - `importFiles`: folders and inline files (at most `INLINE_BYTES`), at most
 *   `IMPORT_FILES` and `IMPORT_BATCH_BYTES` of bytes a call, each held to its content id;
 * - `importFileBegin`, `importFileStored`, `importFileCommit`: a chunked file, by the upload
 *   door's own steps (`Files.begin`, its plan, the namespace and wrapped key, `stored`,
 *   `commit`): its bytes go from the staging bucket through the doors to `FILES`
 *   (`doors/src/file-bytes.ts`), never through this object; at most `IMPORT_INTENTS` uploads
 *   open at once, under `MAX_OPEN_INTENTS`;
 * - `importNotice`: one notice, that the old files are in `/workspace/imported`;
 * - `importCheck` (slice 5): the owner read back through the object's own read paths, a page
 *   at a time, for the job to hold to the bundle (`import/window.ts`, `verify`): every entry
 *   as the files plane lists it (its path, kind, size, mode, content id and mtime); every
 *   chunk its contents name read back through `FILES` under the owner's data key (all of
 *   them: the old stack's owners are small, `import_research.md` §1, so none is sampled), the
 *   files Worker opening each and rechecking it against its hash, this object holding none of
 *   its bytes; the rows' count and order-free digest (`rowLeaf`); and the policy's digest,
 *   the tier, the admission and the storage used. It is the record of what failed: a step
 *   the consumer dropped (acknowledged, so no dead-letter queue holds it) shows as a
 *   difference;
 * - `importDiscard` (slice 5): the erasure's own deletion of every R2 object by the
 *   namespace's prefix and its `deleteAll()`, with no tombstone, no erased record and no
 *   issuer's deletion (those are the erasure's alone, `erase.ts`): taken while the owner is
 *   `pending`, or for a rehearsal's name (`rehearsalRun`) in any state (the `discard`
 *   caller, `owner-do.ts`).
 *
 * The import keeps no state of its own (no table, no migration). Each step is idempotent
 * from the owner's state: a file already at its path with the same content id, size and
 * mode is skipped and any other there refused loudly (`conflict`); a row equal by key
 * and body is skipped, any other refused; the policy is set only while it is the default,
 * and skipped once it is the imported one; the notice is added once; an upload of the same
 * file still open is resumed, never begun again. So a delivery killed at any step converges
 * when it runs again. Everything it writes is the owner's own (`OWNER`), and each
 * file keeps its mtime from the old stack (`mtime_ms`, the files plane's own column).
 */
import { chunkedId, chunkPlan, cut, inlineId } from "../../contract/src/content";
import { keyed, object } from "../../contract/src/checks";
import { HEX32, HEX64 } from "../../contract/src/ids";
import {
  bodyId, CHECK_CHUNKS, CHECK_FILES, CHECK_PARTS, CHECK_ROWS, type CheckChunk, type CheckEntry,
  type CheckPart, type CheckState, IMPORT_BATCH_BYTES, IMPORT_FILES, IMPORT_HISTORY_OP,
  IMPORT_INTENTS, IMPORT_ROWS, NO_ROWS, rowLeaf, rowsSum,
} from "../../contract/src/import-message";
import {
  CHUNK_BYTES, INLINE_BYTES, MAX_INTENT_CHUNKS, NOTICE_DETAIL,
} from "../../contract/src/limits";
import { IMPORTED, storedPath, within } from "../../contract/src/paths";
import { Refusal } from "../../contract/src/refusal";
import { utf8Bytes } from "../../contract/src/text";

import { clock } from "./clock";
import { checkBody } from "./collections";
import { OWNER } from "./authority";
import type { Bodies } from "./bodies";
import type { Collections } from "./collections";
import type { Call, Door, DoorUnits, ImportLine, ObjectReads } from "./door";
import type { Files } from "./files";
import type { Notices } from "./notices";

/** The notice's type. */
export const IMPORT_NOTICE = "imported";

const NOT_IMPORTED = "the import writes the imported tree alone";
const TOO_MANY_UPLOADS = `at most ${IMPORT_INTENTS} import uploads are open`;

/** A row the import carries (`import/build.ts`'s `Row`). */
type ImportRow =
  | { readonly kind: "policy"; readonly document: unknown }
  | { readonly kind: "collection"; readonly collection: string; readonly row_id: string;
      readonly private: 0 | 1; readonly body: string };

/** A folder, or an inline file and its bytes. */
type ImportEntry =
  | { readonly kind: "dir"; readonly path: string }
  | { readonly kind: "file"; readonly path: string; readonly size: number; readonly mode: 0 | 1;
      readonly content_id: string; readonly mtime_ms: number; readonly bytes: Uint8Array };

export interface ImportRowsRequest {
  readonly rows: readonly ImportRow[];
}

export interface ImportFilesRequest {
  readonly entries: readonly ImportEntry[];
}

/** A chunked file: its path, size, mode, content id and chunks, cut at 4 MiB. */
export interface ImportFileBeginRequest {
  readonly path: string;
  readonly size: number;
  readonly mode: 0 | 1;
  readonly content_id: string;
  readonly chunks: readonly string[];
}

export interface ImportFileStoredRequest {
  readonly intent_id: string;
  readonly chunks: readonly string[];
}

export interface ImportFileCommitRequest {
  readonly intent_id: string;
  readonly path: string;
  readonly mode: 0 | 1;
  readonly content_id: string;
  readonly mtime_ms: number;
}

/** A page of the check: its part (`CHECK_PARTS`) and its number, from 0. */
export interface ImportCheckRequest {
  readonly part: CheckPart;
  readonly page: number;
}

/** A check's page: what the part read, and whether a page follows. */
export type ImportCheckAnswer =
  | { readonly part: "files"; readonly entries: CheckEntry[]; readonly more: boolean }
  | { readonly part: "chunks"; readonly chunks: CheckChunk[]; readonly more: boolean }
  | { readonly part: "rows"; readonly count: number; readonly sum: string;
      readonly more: boolean }
  | ({ readonly part: "state"; readonly more: false } & CheckState);

export interface ImportNoticeRequest {
  readonly detail: string;
}

/** What a step did: how many it wrote, and how many were there already. */
export interface Imported {
  readonly written: number;
  readonly skipped: number;
}

/** A chunked file's upload, or `skipped` when the file is at its path already. */
export type ImportUpload =
  | { readonly skipped: true }
  | { readonly skipped: false; readonly intent_id: string; readonly namespace: string;
      readonly key: string; readonly chunks: { sha256: string; size: number }[];
      readonly pending: string[] };

function invalid(what: string): Refusal {
  return new Refusal("invalid", `invalid import request: ${what}`);
}

function conflict(what: string): Refusal {
  return new Refusal("conflict", `conflict: ${what}`);
}


/** A path the import may write: stored, and in the imported tree. */
function importPath(value: unknown): string {
  const path = storedPath(value);
  if (!within(path, IMPORTED)) {
    throw new Refusal("refused", NOT_IMPORTED);
  }
  return path;
}

function modeOf(value: unknown): 0 | 1 {
  if (value !== 0 && value !== 1) {
    throw invalid("a mode is 0 or 1");
  }
  return value;
}

/** A file's mtime from the old stack: a whole number of milliseconds. */
function mtimeOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw invalid("an mtime is a whole number of milliseconds");
  }
  return value;
}

/** A check's page as asked: one of its parts, and a whole page number. */
function checkOf(r: Record<string, unknown>): ImportCheckRequest {
  const { part, page } = r;
  if (!CHECK_PARTS.includes(part as CheckPart) || typeof page !== "number"
      || !Number.isSafeInteger(page) || page < 0 || (part === "state" && page !== 0)) {
    throw invalid(`a check asks a page of ${CHECK_PARTS.join(", ")}`);
  }
  return { part: part as CheckPart, page };
}

/** A batch: a list of 1 to `most` items, held to `IMPORT_BATCH_BYTES` by `bytes`. */
function batch(value: unknown, most: number, bytes: (items: unknown[]) => number): unknown[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > most) {
    throw invalid(`a call takes 1 to ${most}`);
  }
  if (bytes(value) > IMPORT_BATCH_BYTES) {
    throw invalid(`a call takes at most ${IMPORT_BATCH_BYTES} bytes`);
  }
  return value;
}

function rowsOf(value: unknown): ImportRow[] {
  return batch(value, IMPORT_ROWS, (rows) => utf8Bytes(JSON.stringify(rows))).map((row) => {
    if (!object(row)) {
      throw invalid("a row is an object");
    }
    if (keyed(row, ["document", "kind"]) && row["kind"] === "policy") {
      return { kind: "policy", document: row["document"] };
    }
    if (!keyed(row, ["body", "collection", "kind", "private", "row_id"])
        || row["kind"] !== "collection"
        || typeof row["collection"] !== "string" || typeof row["row_id"] !== "string"
        || (row["private"] !== 0 && row["private"] !== 1)) {
      throw invalid("a row is the policy or a collection's row");
    }
    return { kind: "collection", collection: row["collection"], row_id: row["row_id"],
             private: row["private"], body: checkBody(row["body"]) };
  });
}

function entriesOf(value: unknown): ImportEntry[] {
  const size = (entries: unknown[]) => entries.reduce((sum: number, entry) => sum
    + (object(entry) && entry["bytes"] instanceof Uint8Array ? entry["bytes"].byteLength : 0)
    + (object(entry) && typeof entry["path"] === "string" ? utf8Bytes(entry["path"]) : 0), 0);
  return batch(value, IMPORT_FILES, size).map((entry): ImportEntry => {
    if (keyed(entry, ["kind", "path"]) && entry["kind"] === "dir") {
      return { kind: "dir", path: importPath(entry["path"]) };
    }
    if (!keyed(entry, ["bytes", "content_id", "kind", "mode", "mtime_ms", "path", "size"])
        || entry["kind"] !== "file" || !(entry["bytes"] instanceof Uint8Array)) {
      throw invalid("an entry is a folder, or an inline file and its bytes");
    }
    const bytes = entry["bytes"];
    if (entry["size"] !== bytes.byteLength || bytes.byteLength > INLINE_BYTES) {
      throw invalid(`an inline file is its size, at most ${INLINE_BYTES} bytes`);
    }
    if (entry["content_id"] !== inlineId(bytes)) {
      throw invalid("an inline file's bytes are not its content id");
    }
    return { kind: "file", path: importPath(entry["path"]), size: bytes.byteLength,
             mode: modeOf(entry["mode"]), content_id: entry["content_id"],
             mtime_ms: mtimeOf(entry["mtime_ms"]), bytes };
  });
}

/** A chunked file as `importFileBegin` takes it, its chunks held to its content id. */
function chunkedOf(r: Record<string, unknown>): ImportFileBeginRequest {
  const { size, chunks, content_id: contentId } = r;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= INLINE_BYTES) {
    throw invalid(`a chunked file is larger than ${INLINE_BYTES} bytes`);
  }
  const plan = chunkPlan(size);
  if (plan.length > MAX_INTENT_CHUNKS || !Array.isArray(chunks) || chunks.length !== plan.length
      || chunks.some((sha) => typeof sha !== "string" || !HEX64.test(sha))) {
    throw invalid(`a chunked file names a 64-hex hash for each ${CHUNK_BYTES / 2 ** 20} MiB ` +
                  "of it");
  }
  if (contentId !== chunkedId(size, chunks as string[])) {
    throw invalid("a chunked file's chunks are not its content id");
  }
  return { path: importPath(r["path"]), size, mode: modeOf(r["mode"]),
           content_id: contentId as string, chunks: chunks as string[] };
}

/**
 * What the `import` doors reach: the files, collections and bodies they write and check, the
 * notices they carry over, the policy they import (with the import line) and read, the
 * admission and tier the check answers, and the discard.
 */
export interface ImportDoorNeeds extends Pick<DoorUnits, "door" | "synced" | "filing" | "sync">,
                                         Pick<ObjectReads, "discard"> {
  readonly files: Pick<Files, "abort" | "begin" | "check" | "chunksPage" | "commit"
    | "entriesPage" | "mkdir" | "open" | "openUploads" | "space" | "stat" | "stored"
    | "uploadPlan" | "usage" | "writeSmall">;
  readonly collections: Pick<Collections, "get" | "rowsPage" | "write">;
  readonly bodies: Pick<Bodies, "placing">;
  readonly notices: Pick<Notices, "add" | "list">;
  readonly policy: {
    read(): { readonly digest: string };
    imported(importing: ImportLine, document: unknown, now: number): boolean;
  };
  readonly admission: {
    row(): { readonly state: string; readonly reasons: readonly string[] };
    tier(): string;
  };
}

/**
 * In a unit: whether `want` is at `path` already (true), or nothing is (false); anything
 * else there is refused loudly, since on a pending owner only an earlier import of other
 * bytes can have put it there (`conflict`; the fix is a discard and a run again).
 */
function there(o: ImportDoorNeeds, path: string,
               want: "dir" | { content_id: string; size: number; mode: number }): boolean {
  const entry = o.files.stat(path);
  if (entry === null) {
    return false;
  }
  if (want === "dir" || entry.kind === "dir") {
    if (want === "dir" && entry.kind === "dir") {
      return true;
    }
    throw conflict(`${path} holds a ${entry.kind} where the import has a ${
      want === "dir" ? "dir" : "file"}`);
  }
  const held = o.files.open(path);
  if (held.content_id !== want.content_id || entry.size !== want.size
      || entry.mode !== want.mode) {
    throw conflict(`${path} holds another file than the import's`);
  }
  return true;
}

/**
 * In a unit: whether the collection row is there already, equal by key and body (true), or
 * absent (false); any other row at its key is refused loudly. A placed body is compared by
 * its content's id, which names its bytes (`bodies.ts`).
 */
function rowThere(o: ImportDoorNeeds, owner: string,
                  row: Extract<ImportRow, { kind: "collection" }>): boolean {
  const held = o.collections.get(owner, row.collection, row.row_id, row.private === 1).row;
  if (held === null) {
    return false;
  }
  const bytes = new TextEncoder().encode(row.body);
  const same = held.content_id === undefined
    ? held.body === row.body
    : held.content_id === chunkedId(bytes.byteLength, cut(bytes).map((chunk) => chunk.sha256));
  if (!same) {
    throw conflict(`the row ${row.row_id} of ${row.collection} holds another body`);
  }
  return true;
}

// -- THE DOORS: the `import` rows' handlers (`owner/doors.json`) -----------------------------
//
// Each door's body, which the object's runner (`owner-do.ts`, `#call`) hands what its
// doors reach (`ImportDoorNeeds`) once the row's steps held: the bind (the platform's
// import binding, the owner pending), and the fields.

/** The `import` doors' handlers, by door. */
export const importDoors = Object.freeze({
  /** The policy, then collection rows, each in its own unit, a body placed past its size. */
  async importRows(o: ImportDoorNeeds, door: Door<ImportRowsRequest, "import">): Promise<Imported> {
    const rows = await o.door(() => rowsOf(door.check().r["rows"]));
    let written = 0;
    for (const row of rows) {
      if (row.kind === "policy") {
        const set = await o.synced(() => {
          return o.policy.imported(door.check().importing, row.document, clock());
        });
        written += set ? 1 : 0;
        continue;
      }
      try {
        const wrote = await o.bodies.placing(
          (): { body: unknown; writer: string } | { done: boolean } => {
            const { account } = door.check();
            return rowThere(o, account.owner, row) ? { done: false }
              : { body: row.body, writer: OWNER };
          }, (placed) => {
            const { account } = door.check();
            o.collections.write(account.owner, account.owner, row.collection, row.row_id,
                                row.body, "", row.private === 1, IMPORT_HISTORY_OP, placed, OWNER);
            return true;
          });
        written += wrote ? 1 : 0;
      } finally {
        await o.sync();
      }
    }
    return { written, skipped: rows.length - written };
  },
  /** Folders and inline files, in the caller's one unit, each created only where none is. */
  importFiles(o: ImportDoorNeeds, { r }: Call<ImportFilesRequest>): Imported {
    const entries = entriesOf(r["entries"]);
    let written = 0;
    for (const entry of entries) {
      if (entry.kind === "dir") {
        if (!there(o, entry.path, "dir")) {
          o.files.mkdir(entry.path, { expected: "", parents: true, writer: OWNER });
          written += 1;
        }
        continue;
      }
      if (!there(o, entry.path, entry)) {
        o.files.writeSmall(entry.path, entry.bytes, { expected: "", mode: entry.mode,
                                                      writer: OWNER,
                                                      mtime_ms: entry.mtime_ms });
        written += 1;
      }
    }
    return { written, skipped: entries.length - written };
  },
  /**
   * A chunked file's upload: skipped when the file is there; else its open upload resumed, or
   * one begun; then its plan, the chunks it still needs, and the owner's namespace and wrapped
   * data key, which only `FILES` opens, for the doors to put its bytes with.
   */
  async importFileBegin(o: ImportDoorNeeds, door: Door<ImportFileBeginRequest>):
      Promise<ImportUpload> {
    const begun = await o.filing(() => {
      const file = chunkedOf(door.check().r);
      if (there(o, file.path, file)) {
        return null;
      }
      const { open, same } = o.files.openUploads(file.size, file.chunks, OWNER);
      if (same === null && open >= IMPORT_INTENTS) {
        throw new Refusal("refused", TOO_MANY_UPLOADS);
      }
      const intentId = same ?? o.files.begin(file.size, file.chunks, OWNER).intent_id;
      return { intent_id: intentId, ...o.files.uploadPlan(intentId) };
    });
    if (begun === null) {
      return { skipped: true };
    }
    const { ns, key } = await o.files.space();
    return { skipped: false, namespace: ns, key, ...begun };
  },
  /** The doors' word that `FILES` took these chunks of the upload, each put by its hash. */
  importFileStored(o: ImportDoorNeeds, { r }: Call<ImportFileStoredRequest>): { stored: number } {
    if (typeof r["intent_id"] !== "string" || !HEX32.test(r["intent_id"])) {
      throw invalid("an intent id is 32 lowercase hex characters");
    }
    return o.files.stored(r["intent_id"], r["chunks"]);
  },
  /**
   * The upload committed as its path, created there; skipped (its upload let go) when the file
   * is there already, which a delivery killed after its commit leaves.
   */
  importFileCommit(o: ImportDoorNeeds, { r }: Call<ImportFileCommitRequest>): Imported {
    const path = importPath(r["path"]);
    const mode = modeOf(r["mode"]);
    const mtime = mtimeOf(r["mtime_ms"]);
    const intentId = r["intent_id"];
    if (typeof intentId !== "string" || !HEX32.test(intentId)
        || typeof r["content_id"] !== "string" || !HEX64.test(r["content_id"])) {
      throw invalid("a commit names its upload and its content id");
    }
    const entry = o.files.stat(path);
    if (entry !== null && entry.kind === "file"
        && o.files.open(path).content_id === r["content_id"] && entry.mode === mode) {
      o.files.abort(intentId);
      return { written: 0, skipped: 1 };
    }
    const plan = o.files.uploadPlan(intentId);
    const size = plan.chunks.reduce((sum, chunk) => sum + chunk.size, 0);
    if (chunkedId(size, plan.chunks.map((chunk) => chunk.sha256)) !== r["content_id"]) {
      throw invalid("the upload is not the file its content id names");
    }
    if (there(o, path, { content_id: r["content_id"], size, mode })) {
      return { written: 0, skipped: 1 };
    }
    o.files.commit(intentId, path, { expected: "", mode, writer: OWNER, parents: true,
                                     mtime_ms: mtime });
    return { written: 1, skipped: 0 };
  },
  /** The owner's one notice of the import, added once. */
  importNotice(o: ImportDoorNeeds, { r }: Call<ImportNoticeRequest>): { added: boolean } {
    const detail = r["detail"];
    if (typeof detail !== "string" || detail === "" || [...detail].length > NOTICE_DETAIL) {
      throw invalid(`a notice is text of at most ${NOTICE_DETAIL} characters`);
    }
    if (o.notices.list().some((notice) => notice.type === IMPORT_NOTICE)) {
      return { added: false };
    }
    o.notices.add(IMPORT_NOTICE, detail, clock());
    return { added: true };
  },
  /**
   * A page of the check, read through the object's own paths: the files plane's listing; each
   * chunk checked through `FILES` (`Files.check`), so the files Worker opens the whole chunk
   * under the owner's data key and rechecks its hash, and this object holds none of its bytes;
   * the rows' leaves summed; and the rest. A chunk not stored as its hash is the files
   * Worker's answer, recorded as not read; a throw (a refusal or a lost answer) fails the slice
   * to the import queue (`doors/src/import/index.ts`), and verify waits for its page loudly.
   */
  async importCheck(o: ImportDoorNeeds, door: Door<ImportCheckRequest>): Promise<ImportCheckAnswer> {
    const { part, page } = await o.door(() => checkOf(door.check().r));
    if (part === "files") {
      const entries = await o.door(() => o.files.entriesPage(page * CHECK_FILES, CHECK_FILES + 1));
      return { part, entries: entries.slice(0, CHECK_FILES), more: entries.length > CHECK_FILES };
    }
    if (part === "chunks") {
      const listed = await o.door(() => o.files.chunksPage(page * CHECK_CHUNKS, CHECK_CHUNKS + 1));
      const shown = listed.slice(0, CHECK_CHUNKS);
      const found = await o.files.check(shown.map((chunk) => chunk.sha256));
      const chunks = shown.map((chunk, n): CheckChunk => ({
        sha256: chunk.sha256, size: chunk.size,
        read: found[n] === "stored" ? chunk.sha256 : null }));
      return { part, chunks, more: listed.length > CHECK_CHUNKS };
    }
    if (part === "rows") {
      const rows = await o.door(() => o.collections.rowsPage(page * CHECK_ROWS, CHECK_ROWS + 1));
      const sum = rows.slice(0, CHECK_ROWS).reduce((acc, row) => rowsSum(acc, rowLeaf(
        row.collection, row.row_id, row.private,
        row.content_id ?? bodyId(row.body))), NO_ROWS);
      return { part, count: Math.min(rows.length, CHECK_ROWS), sum,
               more: rows.length > CHECK_ROWS };
    }
    return o.door(() => {
      const { state, reasons } = o.admission.row();
      const usage = o.files.usage();
      return { part: "state" as const, more: false as const,
               policy_digest: o.policy.read().digest, tier: o.admission.tier(), state, reasons,
               used_bytes: usage.stored, limit_bytes: usage.limits.max_bytes };
    });
  },
  /**
   * The discard (`owner-do.ts`, `#discard`): the owner's R2 objects and database deleted, no
   * tombstone, no erased record, no issuer's deletion; the namespace it deleted, for the job's
   * proof that the files bucket lists nothing under it.
   */
  async importDiscard(o: ImportDoorNeeds, door: Door<undefined>):
      Promise<{ discarded: true; namespace: string | null }> {
    await o.door(() => door.check());
    return { discarded: true, namespace: await o.discard() };
  },
});
