/**
 * The owner export (ADR-039 decision 2.12): everything the owner holds, as one generation
 * (`backup.ts`, `changelog.ts`), the same artifact the nightly manifest's root names: a fuzzy
 * base copy of every row and every chunk's hash, then the change log captured while the base
 * was read, consistent at its end E; and the chunks' bytes fetched by hash (`exportChunks`).
 * Every object of a generation is immutable once R2 holds it, so an export resumes from any
 * cursor it ever handed out, any number of exports read at once, and a crash anywhere
 * repeats only what was not yet acknowledged.
 *
 * **Format `tinyassets-export`, version 3.** Newline-delimited JSON (one object a line,
 * UTF-8), in this order:
 * 1. `{"t":"header","format":"tinyassets-export","version":3,"schema":<n>,"owner":"<id>",
 *    "at":<ms>,"gen":"<id>","s":<seq>}`: once, first; `schema` is the owner schema's
 *    migration count, which says what each table's columns are (`schema.ts`); `gen` the
 *    generation and `s` its log's first seq.
 * 2. `{"t":"row","table":"<name>","row":{<column>:<value>,...}}`: every row of every table
 *    in {@link exported}, a table at a time in that order, each in its key's order. A value
 *    is JSON's number, string or null; bytes (a small file's inline content) are
 *    `{"$base64":"<standard base64>"}`. Each table's columns are those `exported` lists.
 * 3. `{"t":"chunk","sha256":"<hex>","size":<n>}`: every chunk some content names as the base
 *    read it, once each, by hash. Its bytes are fetched by that hash (`exportChunks`, the
 *    owner surface's `export/chunks`), checked against it; a chunk the log adds is named by
 *    its `file_chunks` row.
 * 4. The log: `{"t":"row",...,"seq":<n>}` for a row as a change left it, and
 *    `{"t":"gone","table":"<name>","key":[<key's values>],"seq":<n>}` once it went, in seq
 *    order, through E.
 * 5. `{"t":"end","at":<ms>,"seq":<E>}`: once, last. A stream without it is incomplete.
 *
 * **Read last line per key wins.** A row's key is its table and its key's values (`key`);
 * a later `row` or `gone` line for the same key replaces an earlier one. So read, the stream
 * is exactly the owner at E: a key the log names has its value at E in its last line; a key
 * it does not name did not change from S to E, so its base line is its value at E (Postgres's
 * base backup and WAL replay, at row level).
 *
 * **Archive segments (version 3, `segments.ts`).** An `archive_segments`
 * row names a content whose bytes are export lines of this same grammar: each archived record's
 * `row` lines (a message, its body's row, its recipients), then one `{"t":"segment",...}`
 * trailer line, then 16 ASCII digits (the trailer's offset). A body is raw, never escaped: its
 * row holds `"body":null` and its line adds `"raw":"body","raw_bytes":<n>`, and the line's
 * newline is followed by the body's `n` bytes (its UTF-8) and a newline; a reader puts them,
 * decoded, back in the row's `body` (`recordRows`). A reader, having read the base and the
 * log to E, fetches the chunks of each `archive_segments` row standing at E as any content's
 * and applies its `row` lines **after the log**, over it: a
 * move deletes its rows from their tables (the log names them `gone`) in the same unit that
 * names the segment, and a moved row never returns to its table (its key, a message's seq and
 * id, is never given again), so a key a segment at E holds is the owner's at E as the segment
 * holds it. A segment that a rewrite replaced before E has no row at E and is not read. The
 * reader drops the lines of a room in `archive_purges` at E (a deleted agent's room, its
 * segments not yet rewritten). Segments ship as they are, so a generation never reads the
 * archive back. The id key (`ledger_ids`) rides along, so whoever holds an export can read
 * the seq (and so the volume) a message id carries, and the place a collection cursor does;
 * it gates no access.
 *
 * A file's bytes are its content's: `file_entries` and `file_history` name a `content_id`;
 * `file_contents` holds a small one `inline`, else `file_content_chunks` lists its chunks
 * (`idx` order) and their `file_chunks` rows their hashes. A row's or a message's placed body
 * is a content the same way.
 *
 * **Its chunks.** An export lives `EXPORT_LIFE_S` from its first page and pins its
 * generation from deletion that long (`owner_exports`), under `GC_GRACE_S` (30 days, the
 * object's point-in-time recovery): every chunk its generation names was live during it, and
 * a chunk no content holds stays in the bucket for that grace. The one exception is the
 * owner's own churn: garbage past the owner's storage figure is collected early, oldest
 * first (`files.ts` `run`), and a chunk gone that way is refused by name (`CHUNK_GONE`).
 *
 * **What it never holds** (ADR-039 decision 2.12: credentials are never exported), each
 * table kept out with its reason in {@link NOT_EXPORTED}: sealed credentials and connect flows, session
 * and ticket hashes, run and lease secrets, the bucket namespace and the wrapped data key,
 * and counters the schema's own triggers derive. A test holds every table of the schema to
 * exactly one of the two lists and every column of an exported table to its columns or its
 * omissions, so a table or column a later change adds is decided, never exported by default.
 */
import { EXPORT_VERSION, type ExportHeader, headerLine } from "../../contract/src/export-header";
import { HEX16 } from "../../contract/src/ids";
import { Refusal } from "../../contract/src/refusal";
import { CURSOR_CHARS, GET_READS } from "../../contract/src/limits";
import type { Backups } from "./backup";
import type { Call, Door, DoorUnits } from "./door";
import type { OwnerEnv } from "./env";
import type { Files } from "./files";
import type { OpenExports } from "./open-exports";
import { clock } from "./clock";

/**
 * The rows' bytes one page gathers before it ends, counted as a generation's part holds them
 * (each line's UTF-8 and its newline): well inside one RPC's 32 MiB. `export.test.ts` ("a
 * generation at production sizes") holds a page of three-byte characters to it.
 */
export const EXPORT_PAGE_BYTES = 1024 * 1024;
/** Rows read at a time while a page fills (and a page's chunk lines at most). */
export const EXPORT_READ_BATCH = 256;
const READ_BATCH = EXPORT_READ_BATCH;
/**
 * A chunk's line at its widest, its newline included (`chunkLine`): `{"t":"chunk","sha256":"`,
 * its hash, `","size":`, at most seven digits (a chunk is at most `CHUNK_BYTES`), `}`.
 */
export const CHUNK_LINE_BYTES = 23 + 64 + 9 + 7 + 1 + 1;

/** One exported table: its columns, and the key it is read in order of. */
interface ExportTable {
  readonly columns: readonly string[];
  /** Its primary key's columns, or `rowid`. */
  readonly key: readonly string[];
  /** Columns kept out, each with why. */
  readonly omitted?: Readonly<Record<string, string>>;
}

function t(columns: string, key: string, omitted?: Record<string, string>): ExportTable {
  return Object.freeze({ columns: Object.freeze(columns.split(" ")),
                         key: Object.freeze(key.split(" ")),
                         ...(omitted === undefined ? {} : { omitted: Object.freeze(omitted) }) });
}

/**
 * The exported tables, in the stream's order: settings, files, collections, ledger, spend,
 * runs. A function, so no module holds the table: each call makes it afresh.
 */
export function exported(): Readonly<Record<string, ExportTable>> {
  return Object.freeze({
    // The owner, its tier and its settings.
    object_owner: t("only owner", "only"),
    owner_admission: t("only state reasons tier", "only"),
    owner_policy: t("only generation digest document egress_generation", "only"),
    policy_proposals: t("request_id digest document at applied_at proposer", "request_id"),
    policy_receipts: t("seq bucket kind at old_digest new_digest request_digest " +
                       "generation rule decision outcome", "seq",
                       { session_id: "the owner's session hash the change was made in, as " +
                         "owner_sessions keeps it: a credential's hash, never exported" }),
    outside_clients: t("client source mode scopes generation revoked_at name first_seen " +
                       "last_seen owner_set agents held profile revision vendor " +
                       "vendor_verified agent", "client"),
    agent_cards: t("card_id client family source_ref generation authenticated_at request " +
                   "digest filed_at", "card_id"),
    connections: t("id source kind display_name provider models status version expires_at " +
                   "created_at pending_until revoked_at revoke_due revoke_tries revocable egress",
                   "id", { lease_id: "a refresh's claim token", lease_until: "its claim's end" }),
    engine_signins: t("engine place signed_in checked_at changed_at", "engine place"),
    owner_notices: t("seq at type detail said", "seq"),
    // Files: the tree, its kept versions, the contents and their chunks.
    file_entries: t("parent name kind version content_id size mode mtime_ms writer",
                    "parent name"),
    file_history: t("version path op kind content_id size mode writer at prune_after released",
                    "version"),
    file_contents: t("content_id size inline refs", "content_id"),
    file_content_chunks: t("content_id idx sha256", "content_id idx"),
    file_chunks: t("sha256 size state stored refs holds gc_after holder", "sha256"),
    // The starter package's receipts and the version reconciled (`starter.ts`).
    starter_receipts: t("path version class state installed offered", "path"),
    starter_state: t("only version retry_at noticed", "only"),
    // Collections.
    collection_rows: t("collection space row_id revision seq etag writer body updated_at " +
                       "creator change body_bytes content_id filer", "collection space row_id"),
    collection_history: t("change collection space key revision op body_json at writer prev " +
                          "body_bytes content_id filer", "change"),
    collection_erasures: t("change collection key revision op at writer private_writer prev",
                           "change"),
    collection_seqs: t("collection seq", "collection"),
    collection_clock: t("only change", "only"),
    // The ledger: agents, messages, their bodies, recipients and readers. A recipient's row
    // holds when it read its message and why it failed; a reply's row, its time to reply
    // (`reply_s`); an ack is its reader's row.
    outside_agents: t("agent_id outside_client outside_family source source_ref " +
                      "display_name delivery_method revision disabled_reason created_at " +
                      "max_wakes_per_hour batch_window_s unacked_to_owner", "agent_id",
                      { wake_tat: "the doorbell's rate pacing, an internal mark" }),
    native_agents: t("agent_id agent created_at retired_at unacked_to_owner", "agent_id"),
    // A room and its members (a pair's two), by its opaque id.
    rooms: t("room_id kind members_key created_at", "room_id"),
    room_members: t("room_id member_id", "room_id member_id"),
    ledger_messages: t("seq message_id room_id sender_kind sender_id client_message_id " +
                       "body_sha256 parent_id chain_root chain_depth created_at body_bytes " +
                       "unacked authority attended line_bytes reply_s", "seq"),
    message_bodies: t("message_id room_id body created_at body_bytes content_id filer " +
                      "meta_bytes", "message_id"),
    ledger_recipients: t("message_id agent_id seq state changed_at unacked read_at " +
                         "failed_reason", "message_id agent_id"),
    ledger_readers: t("reader through_seq acked_at unacked", "reader"),
    // The archive: each segment's fence (its content holds the archived rows), the rooms of
    // deleted agents while segments may hold their mail, and the key a message id carries its
    // seq under.
    archive_segments: t("segment stream first_key last_key first_at last_at records bytes " +
                        "content_id filer trailer_offset trailer_bytes rooms made_at",
                        "segment"),
    archive_purges: t("room_id at next_segment", "room_id"),
    ledger_ids: t("only id_key", "only"),
    // Spend.
    model_spend: t("period source cost", "period source"),
    egress_reservations: t("id lease_id epoch run source charge rule max_output_tokens " +
                           "est_tokens est_cost tokens cost day month served connection_id " +
                           "version method path generation bytes_hint opened_at beat_at state " +
                           "code ended outcome status bytes settled_at limit_class", "id",
                           { token: "the sandbox's egress token" }),
    // Runs, their inputs, schedules and conversations, and the sandbox time they took.
    runs: t("seq id agent conversation source credential place model state initiator client " +
            "stamp request unattended mail cancel_requested requests tokens cost last_seq result " +
            "result_cut error code exit_code created_at started_at settled_at epoch beat_at " +
            "sandbox_ms held vendor_reset moved vendor_limit quit deferred limited unfinished",
            "seq", { lease_id: "the sandbox lease's claim token" }),
    // The vendors' limits standing on the agents' sources, at most `VENDOR_LIMITS_KEPT`, so a
    // restored owner's fires stay held until the resets the vendors stated; the fence ends an
    // outside client's and a computer's (`Runs.fenced`).
    vendor_limits: t("agent client source credential place kind reset at",
                     "agent client source credential place"),
    run_inputs: t("run prompt bytes origin", "run"),
    run_schedules: t("id agent input trigger cron next_at client stamp origin last_run " +
                     "last_error created_at due_s", "id"),
    conversations: t("id agent source client session_id last_run created_at last_at " +
                     "session_place", "id"),
    // The doors' records: the owner's API keys (never a secret: the directory holds its
    // hash) and its inbound bindings.
    owner_keys: t("key_id client name created_at last_used_at revoked_at", "key_id"),
    // The owner's paired devices: each its key's id (never its secret: the directory holds its
    // hash), the name and system it paired as, when it was paired and last seen, and when a
    // restore's fence revoked it.
    devices: t("key_id name os paired_at seen_at revoked_at", "key_id"),
    inbound_bindings: t("binding_id kind agent enabled revision profile failures tripped created_at changed_at", "binding_id",
                        { route: "the directory's route: a capability URL's token hash, a " +
                                 "credential's hash, never exported",
                          secret: "an owner-held inbound proof's secret, a credential" }),
  });
}

/** The tables kept out, each with why. */
export const NOT_EXPORTED: Readonly<Record<string, string>> = Object.freeze({
  connection_secrets: "sealed credentials (ADR-039 decision 2.12: credentials are never exported)",
  connection_credit: "what each connection's key can pay for: the provider's, read again for " +
    "each active connection, and a restored connection is connected again",
  connection_records: "each connection's models by the gateway's catalog, as its vendor serves " +
    "them, and their scores: the gateway's and the vendor's, read again for each active " +
    "connection, and a restored connection is connected again",
  connection_model_reads: "when each connection's models are read next, and since when its " +
    "reads have failed: the lane's, and a restored connection is connected again",
  connection_flows: "an OAuth connect in flight: its PKCE verifier and state",
  outbox: "a message in flight to another owner, which lives while its act waits on its " +
    "answer (`outbox.ts`)",
  device_pairings: "a device's pairing in flight: its device code's hash, gone at its " +
    "device's first attach or its end, and a restored owner pairs its devices again",
  device_helpers: "a device's helper's public key, which a restore's fence makes moot: every " +
    "device is revoked and pairs again, its helper claiming afresh",
  device_syncs: "each device's newest applied sync report, a mark its next report sets again, " +
    "which a restore's fence makes moot: every device is revoked and pairs again",
  owner_sessions: "the owner's session hashes",
  socket_tickets: "single-use socket ticket hashes",
  run_grants: "a live run's grant and its secret's hash",
  run_offers: "a run's due and the mail its input was handed in, which live only while the " +
    "run does: a restored run is placed again with no due",
  sandbox_leases: "the sandbox leases' token hashes",
  client_signins: "an outside client's sandbox's sign-ins, presence only, which its runner " +
    "reports again at its next run there",
  file_space: "the bucket namespace, the wrapped data key, and counters the triggers keep",
  file_intents: "uploads in flight, not yet a file",
  file_staged: "a copy in flight, not yet files: its install lands it or lets it go, and the " +
    "object's start lets go any an earlier instance left (`Files.stage`)",
  file_shares: "counters the schema's triggers derive",
  file_scope_contents: "counters the schema's triggers derive",
  file_scope_chunks: "counters the schema's triggers derive",
  collection_usage: "counters the schema's triggers derive",
  collection_space: "counters the schema's triggers derive, and the change feed's floors",
  ledger_usage: "counters the schema's triggers derive",
  archive_moves: "an archive move in flight, between its two units",
  policy_usage: "counters the schema's triggers derive",
  proposal_shares: "counters the schema's triggers derive",
  ledger_wakes: "doorbell deliveries, in flight and the newest settled ones: delivery " +
    "telemetry, not the owner's data",
  wake_callbacks: "sealed doorbell tokens (ADR-039 decision 2.12: credentials are never exported)",
  grant_fences: "the grants' revoke fence, an internal mark",
  control_kept: "the platform's control record as last read, not the owner's",
  owner_erasure: "an erasure in progress",
  schema_digests: "the applied migrations' digests, the start's own check",
  owner_backups: "the generations: the nightly manifest's and the exports' own bookkeeping",
  owner_exports: "the exports open: each its id, its end and the generation it pins",
  owner_backup_state: "the nightly manifest's own bookkeeping",
  sandbox_meter: "the sandbox meter's cursor in the sandbox Worker's log",
  sandbox_spans: "the sandbox meter's open and recent spans",
  sandbox_days: "the platform's cost meter: sandbox seconds a day",
  sandbox_billed: "the E2B executions already counted, by a digest of their id",
  sandbox_live: "each live sandbox's last E2B execution counted, until its kill",
  log_capture: "the change log's capture: its generation, span and shipping",
  change_log: "row images not yet shipped to R2, which a generation carries",
  log_staged: "the keys a generation's log stages and their lines' bytes, a count of it",
  sandbox_signins: "a vendor sign-in in progress: its lease and the vendor's one-time prompt",
  owner_restore: "a restore under way, or the record of the one that made this object",
  restore_rows: "a restore's staged rows, the generation's own, deleted once loaded",
  restore_filter: "a restore's filter of its chunk rows' names, deleted once swept",
  action_requests: "an agent's call held for the owner's answer: in flight, as an upload " +
    "is; a restored owner's agents ask again",
  action_receipts: "the action rules' decisions on agents' calls: kept apart until a " +
    "migration may change an exported table (`schema.ts` `FORWARD`)",
});

/** The exported tables' names, in order. */
function tables(): string[] {
  return Object.keys(exported());
}

/** Where a page starts: a section and the last key read in it (null: its start). */
export interface Cursor {
  readonly section: number;
  readonly after: readonly (string | number)[] | null;
}

export const START: Cursor = Object.freeze({ section: -1, after: null });

/** A generation's id: 16 lowercase hex characters. */
const GEN = HEX16;

/** An export's cursor: its generation and the index of the object to read next. */
function encodeExportCursor(gen: string, index: number): string {
  return Buffer.from(JSON.stringify([EXPORT_VERSION, gen, index])).toString("base64url");
}

/** An export's cursor handed back, checked whole: anything else is refused. */
function decodeExportCursor(text: unknown): { gen: string; index: number } {
  let parsed: unknown;
  try {
    parsed = typeof text === "string" && /^[A-Za-z0-9_-]+$/.test(text)
      ? JSON.parse(Buffer.from(text, "base64url").toString("utf8")) : null;
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 3 || parsed[0] !== EXPORT_VERSION
      || typeof parsed[1] !== "string" || !GEN.test(parsed[1])
      || !Number.isSafeInteger(parsed[2]) || (parsed[2] as number) < 0) {
    throw new Refusal("invalid", "an export cursor is one a page handed out");
  }
  return { gen: parsed[1], index: parsed[2] as number };
}

/** A cursor as a page hands it out: opaque base64url JSON. */
export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify([EXPORT_VERSION, cursor.section, cursor.after]))
    .toString("base64url");
}

/** A cursor a caller handed back, checked whole: anything else is refused. */
export function decodeCursor(text: unknown): Cursor {
  if (text === null || text === undefined) {
    return START;
  }
  if (typeof text !== "string" || text.length > CURSOR_CHARS
      || !/^[A-Za-z0-9_-]+$/.test(text)) {
    throw new Refusal("invalid", "an export cursor is one a page handed out");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    throw new Refusal("invalid", "an export cursor is one a page handed out");
  }
  if (!Array.isArray(parsed) || parsed.length !== 3 || parsed[0] !== EXPORT_VERSION
      || !Number.isSafeInteger(parsed[1]) || parsed[1] < 0 || parsed[1] > tables().length) {
    throw new Refusal("invalid", "an export cursor is one a page handed out");
  }
  const section = parsed[1] as number;
  const after = parsed[2] as unknown;
  const names = tables();
  const width = section === names.length ? 1 : exported()[names[section]!]!.key.length;
  if (after !== null && (!Array.isArray(after) || after.length !== width
                         || after.some((v) => typeof v !== "string" && typeof v !== "number"))) {
    throw new Refusal("invalid", "an export cursor is one a page handed out");
  }
  return { section, after: after as (string | number)[] | null };
}

/** A column's value as the stream carries it. */
function value(cell: unknown): unknown {
  if (cell instanceof ArrayBuffer) {
    return { $base64: Buffer.from(cell).toString("base64") };
  }
  return cell;
}

/**
 * Lines of the stream as a generation's part holds them, encoded once: one buffer of their
 * UTF-8, each line followed by its newline, and where each line ends in it. One buffer a
 * page, never an array a line (an array a line costs about 190 bytes of its own, more than a
 * small line's bytes).
 */
export interface Lines {
  readonly bytes: Uint8Array;
  readonly ends: Uint32Array;
}

/** `lines` as `Lines`: their UTF-8 encoded once, into one buffer. */
export function encodeLines(lines: readonly string[]): Lines {
  const ends = new Uint32Array(lines.length);
  let at = 0;
  for (const [n, line] of lines.entries()) {
    at += Buffer.byteLength(line, "utf8") + 1;
    ends[n] = at;
  }
  // Counted first, then encoded straight into one buffer of exactly those bytes: never the
  // lines joined into one text (and its flattened copy) and encoded again.
  const bytes = new Uint8Array(at);
  const encoder = new TextEncoder();
  let written = 0;
  for (const line of lines) {
    written += encoder.encodeInto(line, bytes.subarray(written)).written;
    bytes[written++] = 0x0a;
  }
  if (written !== at) {
    throw new Error("a page's lines are not the bytes they were counted at");
  }
  return { bytes, ends };
}

/** A page of the stream: its lines, the chunks it names, and where the next one starts. */
export interface Page {
  /**
   * Its lines but the chunks', as text: its reader encodes them once (`encodeLines`),
   * outside the unit that read them.
   */
  readonly lines: string[];
  /** The chunks section 3 names in this page, in order; their bytes are the caller's to add. */
  readonly chunks: { readonly sha256: string; readonly size: number }[];
  readonly next: Cursor | null;
}

/**
 * An export's life from its first page: a week to fetch every chunk, under `GC_GRACE_S`
 * (the export test holds it there), so every chunk its pages name is still in the bucket.
 */
export const EXPORT_LIFE_S = 7 * 86_400;
/** Exports open at once; past them the oldest is ended. */
export const EXPORTS_OPEN = 16;

/**
 * One page of a generation's base pass from `cursor`, read in the caller's unit: at most
 * `pageBytes` (`EXPORT_PAGE_BYTES`) of rows' bytes past the first row, or chunks up to
 * `chunkBytes` in all (at least one), then the next cursor, or null once the base is read.
 */
export function readPage(sql: Pick<SqlStorage, "exec">, cursor: Cursor, header: ExportHeader,
                         chunkBytes: number, pageBytes: number = EXPORT_PAGE_BYTES): Page {
  const lines: string[] = [];
  const all = exported();
  const names = Object.keys(all);
  /** The section after every table: the chunks' bytes. */
  const chunksAt = names.length;
  let section = cursor.section;
  let after = cursor.after;
  let bytes = 0;
  if (section < 0) {
    lines.push(JSON.stringify(headerLine(header)));
    section = 0;
    after = null;
  }
  while (section < chunksAt) {
    const table = names[section]!;
    const { columns, key } = all[table]!;
    const keyed = key.join(", ");
    const where = after === null ? "" : `WHERE (${keyed}) > (${key.map(() => "?").join(", ")}) `;
    // Its rows a row at a time from the cursor, never a batch held whole.
    let read = 0;
    for (const row of sql.exec<Record<string, SqlStorageValue>>(
           `SELECT ${[...new Set([...columns, ...key])].join(", ")} FROM ${table} ${where}` +
             `ORDER BY ${keyed} LIMIT ${READ_BATCH}`, ...(after ?? []))) {
      read++;
      const line = JSON.stringify({ t: "row", table, row: Object.fromEntries(
        columns.map((column) => [column, value(row[column])])) });
      lines.push(line);
      bytes += Buffer.byteLength(line, "utf8") + 1;
      after = key.map((column) => row[column] as string | number);
      if (bytes >= pageBytes) {
        return { lines, chunks: [], next: { section, after } };
      }
    }
    if (read === READ_BATCH) {
      continue;
    }
    section++;
    after = null;
  }
  // The chunks: each one content still names, once, by hash.
  const chunks = sql.exec<{ sha256: string; size: number }>(
    "SELECT sha256, size FROM file_chunks WHERE refs > 0 " +
      `${after === null ? "" : "AND sha256 > ? "}ORDER BY sha256 LIMIT ?`, ...(after ?? []),
    READ_BATCH).toArray();
  const taken: { sha256: string; size: number }[] = [];
  let held = 0;
  for (const chunk of chunks) {
    if (taken.length > 0 && held + chunk.size > chunkBytes) {
      return { lines, chunks: taken,
               next: { section: chunksAt, after: [taken.at(-1)!.sha256] } };
    }
    taken.push(chunk);
    held += chunk.size;
  }
  if (chunks.length === READ_BATCH) {
    return { lines, chunks: taken,
             next: { section: chunksAt, after: [taken.at(-1)!.sha256] } };
  }
  return { lines, chunks: taken, next: null };
}

/** A chunk's line: its hash and size (its bytes are fetched by hash, `exportChunks`). */
export function chunkLine(chunk: { sha256: string; size: number }): string {
  return JSON.stringify({ t: "chunk", sha256: chunk.sha256, size: chunk.size });
}

/** The stream's last line: the moment E (ms, and its seq) it is the owner as it stood. */
export function endLine(at: number, seq: number): string {
  return JSON.stringify({ t: "end", at, seq });
}

// -- THE DOORS: the `export` rows' handlers (`owner/doors.json`) ----------------------------------

/**
 * What the `export` doors reach: the exports open, the generations they read, the files
 * plane's chunks and the bucket's manifests.
 */
export interface ExportDoorNeeds extends Pick<DoorUnits, "door" | "quiet" | "sync"> {
  readonly env: Pick<OwnerEnv, "FILES">;
  readonly openExports: Pick<OpenExports, "open" | "named" | "end">;
  readonly backups: Pick<Backups, "forExport" | "finished" | "object">;
  readonly files: Pick<Files, "space" | "storedChunks" | "fetch">;
}

export const exportDoors = Object.freeze({
  /**
   * One object of the owner's export from `cursor` (null: the start, which opens the export
   * on the generation `Backups.forExport` names): its lines, and the next object's cursor, or
   * null after its end line. Every object is immutable once R2 holds it, so a cursor resumes
   * while its generation is kept: one of a finished generation does; one of a generation
   * under way that is given up (a migration, `Backups.#writing`) is refused, its reader told
   * to begin again. One not yet written answers `pending`, its cursor the same, to ask again.
   * The owner's
   * alone, in its live session: no outside client, no run, and no request without the
   * session cookie reaches it. A `read` door, so a billing suspension still lets the owner
   * take its data; its writes (the export's own rows) are quiet: they mark nothing changed.
   */
  async ownerExport(o: ExportDoorNeeds, door: Door<{ cursor?: string | null; export_id?: string }>):
      Promise<{ export_id: string; lines: string[]; next: string | null; pending: boolean }> {
    const asked = await o.quiet(() => {
      door.check();
      const now = clock();
      const first = door.request.cursor === null || door.request.cursor === undefined;
      const open = first ? o.openExports.open(now, o.backups.forExport(now))
        : o.openExports.named(door.request.export_id, now);
      const at = first ? { gen: open.gen, index: 0 } : decodeExportCursor(door.request.cursor);
      if (at.gen !== open.gen) {
        throw new Refusal("invalid", "an export cursor is one a page handed out");
      }
      return { open, index: at.index, first };
    });
    const { open, index } = asked;
    if (asked.first) {
      await o.sync();  // a generation begun or joined goes on at once
    }
    const { ns, key } = await o.files.space();
    const finished = o.backups.finished(open.gen);
    const root = finished ? await o.env.FILES.getManifestRoot(ns, open.gen) : null;
    if (finished && root === null) {
      throw new Error("a finished export is missing its manifest root");
    }
    const object = o.backups.object(open.gen, index, root);
    const answer = (lines: string[], next: string | null, pending = false) =>
      ({ export_id: open.export_id, lines, next, pending });
    if (object === null) {
      throw new Refusal("invalid", "this export is not open: begin it again");
    }
    if (object.kind === "pending") {
      return answer([], encodeExportCursor(open.gen, index), true);
    }
    if (object.kind === "end") {
      return answer([object.line], null);
    }
    const bytes = object.kind === "part"
      ? await o.env.FILES.getManifestPart(ns, root?.key ?? key, open.gen, object.part,
                                             object.sha256)
      : await o.env.FILES.getManifestSegment(ns, root?.key ?? key, open.gen, object.a,
                                                object.b, object.sha256);
    return answer(new TextDecoder().decode(bytes).trimEnd().split("\n"),
                  encodeExportCursor(open.gen, index + 1));
  },
  /**
   * Chunks an open export's pages named, by hash: their bytes, at most two chunks a call
   * (`BATCH_BYTES`), each checked against its hash by the files Worker. Any chunk the owner
   * still stores is served (live, or garbage in its grace), however the owner changed since;
   * one gone from the bucket is refused (`CHUNK_GONE`). The owner's alone.
   */
  async exportChunks(o: ExportDoorNeeds, door: Door<{ export_id: string; sha256s: string[] }>):
      Promise<{ chunks: { sha256: string; data: string }[] }> {
    const wanted = await o.door(() => {
      door.check();
      if (!Array.isArray(door.request.sha256s) || door.request.sha256s.length < 1
          || door.request.sha256s.length > GET_READS) {
        throw new Refusal("invalid",
                          `an export's chunks are its export_id and 1 to ${GET_READS} sha256s`);
      }
      o.openExports.named(door.request.export_id, clock());
      return o.files.storedChunks(door.request.sha256s);
    });
    const bytes = await o.files.fetch(wanted.map((sha256) => ({ sha256 })));
    return { chunks: wanted.map((sha256, at) => ({
      sha256, data: Buffer.from(bytes[at]!).toString("base64") })) };
  },
  /** An export ended: its id names it no longer. */
  exportEnd(o: ExportDoorNeeds, { request }: Call<{ export_id: string }>): { ended: boolean } {
    return { ended: o.openExports.end(request?.export_id) };
  },
});
