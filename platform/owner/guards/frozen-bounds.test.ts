/**
 * The owner's frozen bounds held to the frozen SQL that spells them (decisions A7).
 *
 * The owner's migrations are literal SQL text, frozen from the first deploy and pinned by
 * digest (`schema.ts`, `migrations.json`). The bounds that text enforces are the code's
 * bounds too, read by their TypeScript owners from the contract's frozen bounds
 * (`contract/src/limits.ts`; `ELSEWHERE` names the three kept in their own modules), and the
 * names and charges it spells are the owner modules' own (`manifest.ts`, `changelog.ts`).
 * Nothing ties the two by construction, so this guard does, three ways:
 * - each place the SQL spells a bound is listed (`SPELLED`): its statements, its text at the
 *   bound's value, and how many times the SQL spells it there; every statement named must
 *   hold it, and the count must be exact, so a place changed alone fails;
 * - every number those places spell is accounted for (`unaccounted`): once each listed
 *   place's numbers are set aside, none is left anywhere in the SQL, but for the numbers
 *   the SQL also spells for reasons of its own (`SHARED`, each with its count);
 * - changing any one bound, with every place it is spelled at changed with it but one, fails
 *   (the coverage test below, run over every place).
 * A constant changed without the SQL (which takes a new migration) fails here; SQL changed
 * without the constant fails the digest lock (`migrations.test.ts`) first.
 *
 * A list is held the same way: the delivery methods the registry's CHECK spells
 * (`outside_agents.delivery_method`, its live make) are the wake records' one list
 * (`contract/src/wake-records.ts` `admittedMethods`), so a record that pushes, added or
 * dropped, fails here until a migration spells it (`untangle-2026-11/ledger-shape.md`).
 *
 * The seed rows the code's defaults fill (the default policy, the file settings) are held by
 * the workerd tests that read a fresh object's (`policy.test.ts`, `files-quota.test.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import * as CONTRACT from "../../contract/src/limits";
import { PLATFORM } from "../../ci/paths";
import {
  CHUNK_ROW_BYTES, CLIENT_WRITER, CLIENTS, CONTENT_BYTES, ENTRY_BYTES, HISTORY_BYTES,
  SCOPE_REF_BYTES, SHARE_BYTES, STAGED_BYTES,
} from "../src/manifest";
import { OWNER } from "../src/authority";
import { MAIN_AGENT } from "../../contract/src/text";
import type { Migration } from "../../contract/src/migrate";
import { MIGRATIONS } from "../src/schema";
import { SEGMENT_LEAST_BYTES } from "../src/segments";
import { RUNS_CEILING } from "../../contract/src/control";
import { admittedMethods } from "../../contract/src/wake-records";

/** The bounds by name, each its value. */
type Values = Readonly<Record<string, number>>;
/**
 * The frozen bounds the SQL spells, by name: the contract's, and the ones kept in their own
 * modules (`ELSEWHERE`).
 */
const LIMITS: Values = Object.freeze({ ...CONTRACT, RUNS_CEILING, SEGMENT_LEAST_BYTES,
                                       SHARE_BYTES });
/**
 * The bounds kept outside the contract's frozen section: `RUNS_CEILING`, the control
 * record's own bound on a tier (`contract/src/control.ts`); `SEGMENT_LEAST_BYTES`, which the
 * segments' seal
 * derives; `SHARE_BYTES`, a share row's own charge in the manifest's layout.
 */
const ELSEWHERE: readonly string[] = Object.freeze(["RUNS_CEILING", "SEGMENT_LEAST_BYTES",
                                                    "SHARE_BYTES"]);

/**
 * A trigger as the schema stands: its statement no later one drops. A migration that changes a
 * trigger's bound drops the trigger and makes it again, and the dropped text, frozen at the
 * old bound, enforces nothing.
 */
class Live {
  constructor(readonly name: string) {}

  toString(): string {
    return `CREATE TRIGGER ${this.name}`;
  }
}
/**
 * Which statements a place is in: those starting with the head and a space, or matching it,
 * or a trigger's live one.
 */
type Head = string | RegExp | Live;
/**
 * One place the SQL spells a bound: its statements, how many times they spell its text in
 * all, and its text at the bound's value (and the other bounds', for a product of two).
 */
type Place = readonly [head: Head, count: number, text: (n: number, values: Values) => string];
/** Where a statement is: its migration and its index in it. */
type At = readonly [number, number];

/** Every statement of `migrations` that `head` names, with where it is. */
function statements(head: Head, migrations: readonly Migration[] = MIGRATIONS):
    { sql: string; at: At }[] {
  const all = migrations
    .flatMap((migration, m) => migration.map((sql, s) => ({ sql, at: [m, s] as const })));
  if (head instanceof Live) {
    return all.filter(({ sql }, k) => sql.startsWith(`${head} `)
      && !all.slice(k + 1).some((later) => later.sql === `DROP TRIGGER ${head.name}`));
  }
  return all.filter(({ sql }) => typeof head === "string" ? sql.startsWith(`${head} `)
    : head.test(sql));
}

/** How many times `text` is in `sql`, none overlapping. */
const times = (sql: string, text: string) => sql.split(text).length - 1;

const TABLE = (name: string, ...texts: ((n: number) => string)[]): Place[] =>
  texts.map((text) => [`CREATE TABLE ${name}`, 1, text] as const);
/** A table made `times` times (a rebuild makes it again), each spelling the texts once. */
const MADE = (name: string, times: number, ...texts: ((n: number) => string)[]): Place[] =>
  texts.map((text) => [`CREATE TABLE ${name}`, times, text] as const);
const TRIGGER = (name: string, ...texts: ((n: number) => string)[]): Place[] =>
  texts.map((text) => [new Live(name), 1, text] as const);
/** A body's placement (ADR-035): inline within the bound, or placed past it. */
const PLACED = (table: string, body: string, times = 1) => MADE(table, times,
  (n) => `length(CAST(${body} AS BLOB)) <= ${n}`,
  (n) => `${body} = '' AND body_bytes > ${n} AND length(content_id) = 64`);
/** An id's fixed length. */
const ID = (column: string) => (n: number) => `length(${column}) = ${n}`;
/** A column's width, a value of 1 to its bound. */
const WIDE = (column: string) => (n: number) => `length(${column}) BETWEEN 1 AND ${n}`;
/** Every capture trigger (`<table>_logged_<event>`, slice P's change log), and the updates'. */
const CAPTURE = /^CREATE TRIGGER \w+_logged_(?:insert|update|delete) /;
const CAPTURE_UPDATE = /^CREATE TRIGGER \w+_logged_update /;
/** The capture triggers the migrations make, and the updates among them. */
const CAPTURES = 205;
const UPDATES = 73;
/** The triggers that count a content's chunk list's rows from its size. */
const CHUNK_LIST = new RegExp("^CREATE TRIGGER (?:file_contents_(?:added|removed)|" +
  "file_scope_contents_(?:added|removed)|file_content_chunks_planned) ");

/** Each frozen bound, at every place the SQL spells it, with how many times. */
export const SPELLED: Readonly<Record<string, readonly Place[]>> = Object.freeze({
  PLACE_BYTES: [...PLACED("collection_rows", "body", 2),
                ...PLACED("collection_history", "body_json", 3),
                ...PLACED("message_bodies", "body")],
  GC_GRACE_S: TRIGGER("file_chunks_released",
                      (n) => `gc_after = unixepoch('subsec') + ${n} WHERE sha256 = NEW.sha256`),
  CHUNK_BYTES: [[CHUNK_LIST, 5, (n) => `.size + ${n - 1}) / ${n} ELSE 0 END`],
                ...TABLE("file_chunks", (n) => `size BETWEEN 1 AND ${n})`)],
  MANIFEST_PARTS: TABLE("owner_backups", (n) => `parts BETWEEN 0 AND ${n})`,
                        (n) => `CHECK (parts + segments <= ${n})`),
  PART_ENTRY: [["CREATE TABLE owner_backups", 1,
                (n, v) => `length(part_list) <= ${v["MANIFEST_PARTS"]! * n})`]],
  SEGMENT_ENTRY: [["CREATE TABLE owner_backups", 1,
                   (n, v) => `length(segment_list) <= ${v["MANIFEST_PARTS"]! * n})`]],
  CURSOR_CHARS: TABLE("owner_backups", (n) => `cursor IS NULL OR length(cursor) <= ${n})`),
  LOG_BYTES: [[CAPTURE, CAPTURES, (n) => `(SELECT bytes FROM log_capture) < ${n};`],
              [CAPTURE_UPDATE, UPDATES, (n) => `(SELECT bytes FROM log_capture) < ${n} AND NOT (`],
              [CAPTURE, CAPTURES, (n) => `WHERE capturing = 1 AND (bytes >= ${n} OR `]],
  LOG_ROW_BYTES: [
    ...TRIGGER("change_log_added", (n) => `length(CAST(NEW.line AS BLOB)) + ${n}, last = NEW.seq`),
    ...TRIGGER("change_log_removed", (n) => `length(CAST(OLD.line AS BLOB)) - ${n}; END`),
  ],
  IMAGE_MAX: [[CAPTURE, CAPTURES + UPDATES,
               (n) => `length(CAST(image AS BLOB)) <= ${n} THEN image ELSE `]],
  CRON_MAX_CHARS: TABLE("run_schedules", (n) => `length(cron) BETWEEN 1 AND ${n})`),
  SCHEDULE_ERROR_CHARS: TABLE("run_schedules", (n) => `${WIDE("last_error")(n)})`),
  ARCHIVE_ERROR_CHARS: TABLE("ledger_usage", (n) => `length(archive_error) <= ${n})`),
  RUNS_CEILING: [
    ...TRIGGER("runs_live_full", (n) => `>= ${n} BEGIN`, (n) => `'runs_full: ${n} runs are live'`),
    ...TRIGGER("sandbox_leases_full", (n) => `>= ${n} BEGIN`,
               (n) => `'sandbox_leases_full: ${n} sandboxes are leased'`),
    ...TRIGGER("sandbox_signins_full", (n) => `>= ${n} BEGIN`,
               (n) => `'sandbox_signins_full: ${n} sign-ins are live'`),
  ],
  SPEND_KEPT: TRIGGER("model_spend_kept", (n) => `FROM model_spend) > ${n} BEGIN`,
                      (n) => `'model_spend_full: ${n} spend counters are kept'`),
  SOCKET_TICKETS: TRIGGER("socket_tickets_full", (n) => `FROM socket_tickets) >= ${n} `),
  ARGUMENTS_CHARS: TABLE("wake_callbacks", (n) => `length(rooms) <= ${n})`),
  SUBSCRIPTIONS_PER_AGENT: TRIGGER("wake_callbacks_full",
                                   (n) => `agent_id = NEW.agent_id) >= ${n} `,
                                   (n) => `'subscription_limit: ${n} doorbell `),
  DOORBELL_BLOB_CHARS: TABLE("wake_callbacks", (n) => `length(blob) BETWEEN 1 AND ${n} `,
                             (n) => `length(previous_blob) <= ${n} `),
  RUN_ID_CHARS: [
    ...TABLE("egress_reservations", ID("run")), ...MADE("runs", 4, ID("id")),
    ...TABLE("run_inputs", ID("run")), ...TABLE("run_grants", ID("run")),
    ...TABLE("run_offers", ID("run")), ...TABLE("conversations", ID("last_run")), ...TABLE("run_schedules", ID("last_run")),
    ["ALTER TABLE action_requests ADD COLUMN run", 1, ID("run")],
  ],
  CONVERSATION_ID_CHARS: [...MADE("runs", 4, ID("conversation")), ...TABLE("conversations", ID("id")),
                          ...TABLE("socket_tickets", ID("conversation"))],
  SCHEDULE_ID_CHARS: TABLE("run_schedules", ID("id")),
  MESSAGE_ID_CHARS: [...MADE("runs", 4, ID("mail")), ...TABLE("run_offers", ID("handed"))],
  // Migrations 36, 38 and 40's tables hold a place (a rebuild names the table twice), and
  // migration 49's column a session's.
  PLACE_CHARS: [[/^CREATE TABLE runs \(.* place TEXT /, 3, (n) => `length(place) <= ${n} `],
                [/^CREATE TABLE engine_signins \(.* place TEXT /, 1,
                 (n) => `length(place) <= ${n} `],
                [/^ALTER TABLE conversations ADD COLUMN session_place /, 1,
                 (n) => `length(session_place) <= ${n} `],
                ...TABLE("vendor_limits", (n) => `length(place) <= ${n} `)],
  NATIVE_ID_CHARS: TABLE("native_agents", ID("agent_id")),
  // Each table that keeps an agent: a run's (made four times), a conversation's, a schedule's,
  // a native agent's, a receipt's (or none), an outside client's (migration 22's column) and a
  // vendor's limit's.
  AGENT_ID_CHARS: [...MADE("runs", 4, (n) => `${WIDE("agent")(n)})`),
                   ...TABLE("conversations", (n) => `${WIDE("agent")(n)})`),
                   ...TABLE("run_schedules", (n) => `${WIDE("agent")(n)})`),
                   ...TABLE("native_agents", (n) => `${WIDE("agent")(n)} AND agent NOT GLOB`),
                   ...TABLE("action_receipts", (n) => `agent IS NULL OR length(agent) <= ${n})`),
                   ["ALTER TABLE outside_clients ADD COLUMN agent", 1,
                    (n) => `${WIDE("agent")(n)} AND agent NOT GLOB`],
                   ...TABLE("vendor_limits", (n) => `${WIDE("agent")(n)})`)],
  SESSION_ID_CHARS: TABLE("conversations", (n) => `${WIDE("session_id")(n)} AND session_id NOT`),
  GRANT_ID_CHARS: TABLE("socket_tickets", (n) => `${WIDE("grant_id")(n)})`),
  PRINCIPAL_CHARS: TABLE("outbox", (n) => `${WIDE("recipient")(n)}),`),
  POST_REQUEST_BYTES: [["ALTER TABLE outbox ADD COLUMN request", 1,
                        (n) => `length(CAST(request AS BLOB)) <= ${n})`]],
  AUTHORITY_CHARS: TABLE("ledger_messages", (n) => `length(authority) <= ${n} `),
  // A run's model (its table made four times), an open model call's (migration 1's, which
  // migration 26 drops: frozen text), the model that served a call, and a kept model record's.
  MODEL_NAME_CHARS: [
    ...MADE("runs", 4, (n) => `length(model) BETWEEN 1 AND ${n} AND model NOT GLOB`),
    ...TABLE("model_reservations", (n) => `CHECK (length(model) <= ${n})`),
    ...TABLE("egress_reservations",
             (n) => `length(served) BETWEEN 1 AND ${n} AND served NOT GLOB`),
    ...TABLE("connection_records", (n) => `CHECK (length(model) BETWEEN 1 AND ${n}),`),
  ],
  RESULT_BYTES: MADE("runs", 4, (n) => `length(CAST(result AS BLOB)) <= ${n})`),
  ERROR_BYTES: MADE("runs", 4, (n) => `length(CAST(error AS BLOB)) <= ${n})`),
  CONVERSATIONS_KEPT: TRIGGER("conversations_full", (n) => `FROM conversations) >= ${n} BEGIN`,
                              (n) => `'conversations_full: ${n} conversations are kept'`),
  SCHEDULES_KEPT: TRIGGER("run_schedules_full", (n) => `FROM run_schedules) >= ${n} BEGIN`,
                          (n) => `'run_schedules_full: ${n} schedules are kept`),
  INPUT_BYTES: TABLE("run_schedules", (n) => `length(CAST(input AS BLOB)) BETWEEN 1 AND ${n})`),
  QUEUE_ROWS: TRIGGER("run_inputs_full", (n) => `FROM run_inputs) >= ${n} OR`,
                      (n) => `'run_inputs_full: ${n} inputs or `),
  QUEUE_BYTES: TRIGGER("run_inputs_full", (n) => `+ NEW.bytes > ${n} BEGIN`,
                       (n) => ` inputs or ${n} bytes wait already`),
  SIGNIN_LIST_CHARS: [...TABLE("sandbox_leases", (n) => `length(signins) <= ${n} `),
                      ...TABLE("platform_signins", (n) => `length(engines) <= ${n} `)],
  SIGNIN_URL_MAX: TABLE("sandbox_signins", (n) => `url IS NULL OR length(url) <= ${n})`),
  SIGNIN_CODE_MAX: TABLE("sandbox_signins", (n) => `code IS NULL OR length(code) <= ${n})`),
  RUN_CONNECTORS_CHARS: [["ALTER TABLE run_grants ADD COLUMN connectors", 1,
                          (n) => `CHECK (length(connectors) <= ${n})`]],
  // The bounds the old builder never interpolated: the SQL spelled each as a plain number,
  // its twin in code a constant of its own, now one bound.
  INLINE_BYTES: [...TABLE("file_contents", (n) => `CHECK (inline IS NULL OR size <= ${n})`),
                 ...TABLE("file_staged", (n) => `inline IS NULL OR (size <= ${n} AND`)],
  CONNECTION_BLOB_MAX: TABLE("connection_secrets", (n) => `CHECK (length(blob) <= ${n})`),
  MODELS_JSON_MAX: [...TABLE("connections", (n) => `length(CAST(models AS BLOB)) <= ${n})`),
                    ...TABLE("connection_strength",
                             (n) => `length(CAST(scores AS BLOB)) <= ${n})),`),
                    ...TABLE("connection_listing",
                             (n) => `length(CAST(models AS BLOB)) <= ${n})),`),
                    ...TABLE("connection_models",
                             (n) => `length(CAST(models AS BLOB)) <= ${n})),`)],
  MODEL_RECORD_MAX: TABLE("connection_records",
                          (n) => `length(CAST(record AS BLOB)) <= ${n}),`),
  EGRESS_JSON_MAX: TABLE("connections", (n) => `length(CAST(egress AS BLOB)) <= ${n})`),
  REDIRECT_URI_MAX: TABLE("connection_flows", (n) => `length(redirect_uri) <= ${n})`),
  CONNECTION_NAME_CHARS: TABLE("connections", (n) => `${WIDE("display_name")(n)})`),
  PROVIDER_CHARS: TABLE("connections", (n) => `${WIDE("provider")(n)})`),
  EGRESS_PATH_MAX: TABLE("egress_reservations", (n) => `length(path) BETWEEN 1 AND ${n} AND`),
  KEY_NAME_MAX: [...TABLE("owner_keys", (n) => `length(name) BETWEEN 1 AND ${n})`),
                 ...TABLE("devices", (n) => `length(name) BETWEEN 1 AND ${n})`),
                 ...MADE("device_pairings", 3, (n) => `length(name) BETWEEN 1 AND ${n})`)],
  INBOUND_SECRET_MAX: MADE("inbound_bindings", 2, (n) => `length(secret) <= ${n})`),
  INBOUND_ROUTE_MAX: MADE("inbound_bindings", 2, (n) => `length(route) <= ${n})`),
  NOTICE_DETAIL: [...TABLE("owner_notices", (n) => `length(detail) <= ${n})`),
                  ["ALTER TABLE owner_notices ADD COLUMN said", 1,
                   (n) => `length(said) <= ${n})`]],
  MAX_PATH_BYTES: TABLE("starter_receipts", (n) => `length(CAST(path AS BLOB)) <= ${n})`),
  SCOPES_JSON_MAX: TABLE("outside_clients", (n) => `length(CAST(scopes AS BLOB)) <= ${n})`),
  CARD_REQUEST_MAX: TABLE("agent_cards", (n) => `length(request) <= ${n})`),
  ACTION_CARD_BYTES: TABLE("action_requests", (n) => `length(CAST(card AS BLOB)) <= ${n})`),
  SEGMENT_LEAST_BYTES: [["CREATE INDEX archive_segments_small", 1, (n) => `WHERE bytes < ${n}`]],
  SHARE_BYTES: [
    ["INSERT INTO file_shares", 2, (n) => `0, 0, 0, 0, ${n}, 0)`],
    ["INSERT INTO file_space", 1, (n) => `NULL, ${2 * n}, 0, 0)`],
    ["CREATE TRIGGER file_shares_charged", 2, (n) => `manifest_bytes + ${n}`],
    ["CREATE TRIGGER file_shares_credited", 2, (n) => `manifest_bytes - ${n}`],
    ["CREATE TRIGGER file_shares_emptied", 1, (n) => `NEW.manifest_bytes = ${n} BEGIN`],
  ],
});

/**
 * The numbers the SQL spells for reasons of its own as well as at a bound's places, each with
 * how many times it is left once every place is set aside. A new one, or one more, fails:
 * - 4096 the manifest's page and 64 a hash's or a content id's length, in every charge; an
 *   outside client's id, a family's, and a client's authority (a lease's, a sign-in's, a
 *   span's) are hashes too, `contract/src/ids.ts` `SHA256_HEX`, which the hash fixes;
 * - 256 the checks on an origin's (three tables);
 * - 128 a lease's holder, the object's own name (`sandbox`), which no code bounds but its
 *   column; an E2B sandbox's id (`sandbox_live`), owed a frozen bound
 *   (`untangle-2026-11/limits-literals.md`, `untangle/limits-literals-doors`, #6166);
 *   and a segment's members, 128 hex exactly: a shape;
 * - 1024 a stamp's (three tables), an inbound binding's profile (its table made twice, by
 *   migrations 1 and 53) and the tier record, the same;
 * A number inside a name (`sha256`) is no number: only one standing alone is counted.
 * - 16 a generation's id (a generation's row, and a restore's twice over: its own and the
 *   one its pin wrote, in migrations 10, 11 and 14), a key id and a readable id (a device's
 *   key id twice more in migration 42: its helper's row, and the device a pairing replaces,
 *   once more in migration 49's `device_syncs`, and twice in migration 56's pairings: the
 *   device a pairing replaces, and the device its claim made),
 *   35 a sign-in's id (`si_` and 32 hex)
 *   and 36 a subscription's (`sub_` and 32 hex): ids' lengths, which their grammars hold;
 *   36 also a collection deletion's four numbers in its charge (`collection_erasures`);
 * - 1000 the open model calls' bound, twice in migration 1's `model_reservations_open`, whose
 *   table migration 26 drops: frozen text, as a dropped table's other statements are; and
 *   twice in each make of `runs_live_full` since migration 38 (`RUNS_CEILING`, held by its
 *   own guard);
 * - 64 also the cap of `engine_signins_full`, dropped by migration 40 (its rows bounded by
 *   structure since): frozen text in migrations 12 and 36; an inbound binding's breaker
 *   list, in both makes of its table (migrations 1 and 53); the width migration 1's make
 *   gave its agent, which migration 53's drops (an agent id's is `AGENT_ID_CHARS`): frozen
 *   text; and a notice's type, the platform's own names, which no code cuts: one wider fails
 *   loudly at its column (`notices.ts`); and an outbox message's door (migration 59), the
 *   door the object's own act names (`packages.ts`' `publishedPackages`), which no caller
 *   gives: one wider fails loudly at its column (`outbox.ts`);
 * - 200 also an HTTP status's 2xx, twice in the backfill of a run's vendor limit from its
 *   model calls (`status < 200`): a protocol's figure;
 * - 512 a run grant's scopes (`run_grants`), the JSON of the run capabilities the object's
 *   own launch writes (`runs.ts`), which no caller gives.
 */
const SHARED: Values = Object.freeze({ 16: 16, 35: 1, 36: 13, 64: 314, 128: 3, 200: 2, 256: 3,
                                       512: 1, 1000: 8, 1024: 9, 2048: 1, 4096: 364 });

/**
 * The owner modules' names and charges the SQL spells: each place's statements, how many
 * times, and the text, as the module builds it now. The manifest's charges are the files
 * plane's own: `files.ts` reads a history row's bytes with `HISTORY_BYTES`, as its triggers
 * charge.
 */
export const NAMED: readonly (readonly [Head, number, string])[] = Object.freeze([
  ["CREATE TABLE collection_rows", 2, `filer = '${OWNER}' OR (length(filer) = 71 AND ` +
    `filer GLOB '${CLIENT_WRITER}')`],
  ["CREATE TABLE collection_usage", 1, `who = '${CLIENTS}' OR (length(who) = 71 AND who GLOB ` +
    `'${CLIENT_WRITER}')`],
  ["CREATE TABLE file_chunks", 1, `holder TEXT NOT NULL DEFAULT '${OWNER}'`],
  ["CREATE TABLE file_shares", 1, `who IN ('${CLIENTS}', '${OWNER}') OR (length(who) = ` +
    `71 AND who GLOB '${CLIENT_WRITER}')`],
  ["INSERT INTO file_shares", 1, `VALUES ('${CLIENTS}', 0, 0, 0, 0, ${SHARE_BYTES}, 0), ` +
    `('${OWNER}', 0, 0, 0, 0, ${SHARE_BYTES}, 0)`],
  ["CREATE TABLE archive_segments", 1, `filer = '${OWNER}'`],
  ["ALTER TABLE outside_clients ADD COLUMN agent", 1, `DEFAULT '${MAIN_AGENT}'`],
  ["CREATE TRIGGER file_entries_added", 2, ENTRY_BYTES("NEW")],
  ["CREATE TRIGGER file_entries_removed", 2, ENTRY_BYTES("OLD")],
  ["CREATE TRIGGER file_staged_added", 2, STAGED_BYTES("NEW")],
  ["CREATE TRIGGER file_staged_removed", 2, STAGED_BYTES("OLD")],
  ["CREATE TRIGGER file_history_added", 2, HISTORY_BYTES("NEW")],
  ["CREATE TRIGGER file_history_removed", 2, HISTORY_BYTES("OLD")],
  ["CREATE TRIGGER file_contents_added", 1, CONTENT_BYTES("NEW")],
  ["CREATE TRIGGER file_contents_removed", 1, CONTENT_BYTES("OLD")],
  ["CREATE TRIGGER file_chunks_added", 1, CHUNK_ROW_BYTES()],
  ["CREATE TRIGGER file_chunks_removed", 2, CHUNK_ROW_BYTES()],
  ["CREATE TRIGGER file_scope_contents_added", 2, SCOPE_REF_BYTES("NEW")],
  ["CREATE TRIGGER file_scope_chunks_removed", 2, SCOPE_REF_BYTES("OLD")],
  // The wide mark, in place of an image past `IMAGE_MAX`: the change log reads any line
  // that is no row and no gone as one (`changelog.ts` `segment`).
  [CAPTURE, CAPTURES + UPDATES, `THEN image ELSE '{"t":"wide"}' END`],
  [CAPTURE, CAPTURES, `(SELECT line FROM change_log WHERE seq = log_capture.last) = ` +
    `'{"t":"wide"}')`],
]);

/** How `head`'s statements fail to spell `text` `count` times, each at least once; or null. */
function miss(head: Head, count: number, text: string, migrations: readonly Migration[]):
    string | null {
  const found = statements(head, migrations);
  if (found.length === 0) {
    return `no statement is ${String(head)}`;
  }
  const spelled = found.reduce((sum, { sql }) => sum + times(sql, text), 0);
  if (!found.every(({ sql }) => sql.includes(text)) || spelled !== count) {
    return `${String(head)} spells ${text} ${spelled} times, not ${count}`;
  }
  return null;
}

/** Each place of `spelled` its statements do not hold at `values`, by bound. */
export function unheld(values: Values,
                       spelled: Readonly<Record<string, readonly Place[]>> = SPELLED,
                       migrations: readonly Migration[] = MIGRATIONS): string[] {
  const problems: string[] = [];
  for (const [bound, places] of Object.entries(spelled)) {
    const value = values[bound];
    if (typeof value !== "number") {
      problems.push(`${bound} is no frozen bound`);
      continue;
    }
    for (const [head, count, text] of places) {
      const missed = miss(head, count, text(value, values), migrations);
      if (missed !== null) {
        problems.push(`${bound} (${value}): ${missed}`);
      }
    }
  }
  return problems;
}

/** Each of `named`'s places its statements do not hold. */
export function unnamed(named: readonly (readonly [Head, number, string])[] = NAMED,
                        migrations: readonly Migration[] = MIGRATIONS): string[] {
  return named.flatMap(([head, count, text]) => miss(head, count, text, migrations) ?? []);
}

/** Where in a place's text its bound is spelled: each number a step of the bound moves. */
function spelledAt(bound: string, text: Place[2], values: Values): number[] {
  const numbers = (spelled: string) => [...spelled.matchAll(/[0-9]+/g)];
  const now = numbers(text(values[bound]!, values));
  const moved = numbers(text(values[bound]! + 1, { ...values, [bound]: values[bound]! + 1 }));
  return now.filter((match, k) => moved[k]?.[0] !== match[0]).map((match) => match.index);
}

/**
 * The numbers the places spell that the SQL spells anywhere else too, each with how many times
 * it is left once every listed place's numbers are set aside.
 */
export function unaccounted(values: Values = LIMITS,
                            spelled: Readonly<Record<string, readonly Place[]>> = SPELLED,
                            migrations: readonly Migration[] = MIGRATIONS):
    Record<string, number> {
  const taken = new Map<string, Set<number>>();
  const numbers = new Set<string>();
  for (const [bound, places] of Object.entries(spelled)) {
    for (const [head, , text] of places) {
      const spelledText = text(values[bound]!, values);
      const within = spelledAt(bound, text, values);
      for (const offset of within) {
        numbers.add(/[0-9]+/.exec(spelledText.slice(offset))![0]);
      }
      for (const { sql, at } of statements(head, migrations)) {
        const marks = taken.get(at.join(".")) ?? new Set<number>();
        for (let from = sql.indexOf(spelledText); from >= 0;
             from = sql.indexOf(spelledText, from + spelledText.length)) {
          for (const offset of within) {
            marks.add(from + offset);
          }
        }
        taken.set(at.join("."), marks);
      }
    }
  }
  const left: Record<string, number> = {};
  migrations.forEach((migration, m) => migration.forEach((sql, s) => {
    const marks = taken.get(`${m}.${s}`) ?? new Set<number>();
    for (const match of sql.matchAll(/(?<![0-9A-Za-z_.])[0-9]+(?![0-9A-Za-z_.])/g)) {
      if (numbers.has(match[0]) && !marks.has(match.index)) {
        left[match[0]] = (left[match[0]] ?? 0) + 1;
      }
    }
  }));
  return left;
}

/**
 * The frozen bounds, as the contract's source marks them: each one after its frozen
 * section's opening, and each one before it whose comment says it is frozen; and the ones
 * kept elsewhere.
 */
function frozen(): string[] {
  const text = readFileSync(join(PLATFORM, "contract", "src", "limits.ts"), "utf8");
  const at = text.indexOf("// The owner's frozen bounds.");
  if (at < 0) {
    throw new Error("contract/src/limits.ts has no frozen section");
  }
  const after = [...text.slice(at).matchAll(/^export const ([A-Z_]+) =/gm)];
  const marked = [...text.slice(0, at).matchAll(
    /Frozen: the owner's schema spells it\.\n \*\/\nexport const ([A-Z_]+) =/g)];
  return [...[...marked, ...after].map((match) => match[1]!), ...ELSEWHERE].sort();
}

/** One changed text in a stepped schema: its statement, where it starts, and what it was. */
interface Changed {
  readonly at: At;
  readonly from: number;
  readonly old: string;
  readonly text: string;
}

/**
 * The schema as a new migration would spell it with `bound` one more: every place the step
 * moves, of `bound` or of a bound spelled with it, changed; and each changed text.
 */
function stepped(bound: string, values: Values = LIMITS):
    { values: Values; migrations: Migration[]; changed: Changed[]; bounds: string[];
      moved: number } {
  const next: Values = { ...values, [bound]: values[bound]! + 1 };
  const migrations = MIGRATIONS.map((migration) => [...migration]);
  const changed: Changed[] = [];
  const bounds = new Set<string>();
  let moved = 0;
  for (const [other, places] of Object.entries(SPELLED)) {
    for (const [head, count, text] of places) {
      const old = text(values[other]!, values);
      const now = text(next[other]!, next);
      if (old === now) {
        continue;
      }
      bounds.add(other);
      moved += count;
      for (const { at } of statements(head)) {
        migrations[at[0]]![at[1]] = migrations[at[0]]![at[1]]!.split(old).join(now);
      }
      for (const { sql, at } of statements(head, migrations)) {
        for (let from = sql.indexOf(now); from >= 0; from = sql.indexOf(now, from + now.length)) {
          changed.push({ at, from, old, text: now });
        }
      }
    }
  }
  return { values: next, migrations, changed, bounds: [...bounds], moved };
}

describe("the owner's frozen bounds", () => {
  it("are each what every place the frozen SQL spells it says, as many times", () => {
    expect(unheld(LIMITS)).toEqual([]);
  });

  it("list every frozen bound, and only those", () => {
    expect(frozen()).toContain("CHUNK_BYTES");
    expect(frozen()).toContain("INLINE_BYTES");
    expect(Object.keys(SPELLED).sort()).toEqual(frozen());
  });

  it("leave none of their numbers in the SQL past their places, but the shared ones", () => {
    expect(statements(CAPTURE)).toHaveLength(CAPTURES);
    expect(statements(CAPTURE_UPDATE)).toHaveLength(UPDATES);
    expect(unaccounted()).toEqual(SHARED);
  });

  it("hold the owner modules' names and charges where the SQL spells them", () => {
    expect(unnamed()).toEqual([]);
  });

  it("hold the registry's delivery methods to the wake records' one list", () => {
    const made = statements("CREATE TABLE outside_agents").at(-1)!.sql;
    const spelled = /CHECK \(delivery_method IN \(([^)]*)\)\)/.exec(made)?.[1] ?? "";
    expect(spelled.split(", ").map((each) => each.replace(/^'(.*)'$/, "$1")).sort())
      .toEqual([...admittedMethods()].sort());
  });

  it("fail when a bound changes with every place it is spelled at but one, for every place",
     () => {
    let places = 0;
    for (const bound of Object.keys(SPELLED)) {
      const step = stepped(bound);
      const only = Object.fromEntries(step.bounds.map((each) => [each, SPELLED[each]!]));
      // Changed everywhere, as a new migration would: it holds.
      expect(unheld(step.values, SPELLED, step.migrations), bound).toEqual([]);
      // Each place it moved, every time the SQL spells it there.
      expect(step.changed.length, bound).toBe(step.moved);
      for (const { at, from, old, text } of step.changed) {
        const hybrid = step.migrations.map((migration) => [...migration]);
        const sql = hybrid[at[0]]![at[1]]!;
        hybrid[at[0]]![at[1]] = sql.slice(0, from) + old + sql.slice(from + text.length);
        expect(unheld(step.values, only, hybrid), `${bound} at ${at.join(".")}:${from}`)
          .not.toEqual([]);
        places++;
      }
    }
    // Every place of every bound, the products of two counted with each.
    expect(places).toBe(917);
  });

  it("see a bound changed without its SQL, a place more or less, or a number left over", () => {
    expect(unheld({ ...LIMITS, CRON_MAX_CHARS: 257 })).toEqual([
      "CRON_MAX_CHARS (257): CREATE TABLE run_schedules spells length(cron) BETWEEN 1 AND 257) " +
      "0 times, not 1"]);
    expect(unheld({ ...LIMITS, RUNS_CEILING: 999 })).toHaveLength(6);
    // One more place than listed: a new capture trigger, spelling the log's bounds.
    const capture = MIGRATIONS[0]!.find((sql) => CAPTURE.test(sql))!;
    const more = [...MIGRATIONS, [capture.replace(/^CREATE TRIGGER \w+?_logged/,
                                                  "CREATE TRIGGER stray_logged")]];
    expect(unheld(LIMITS, SPELLED, more).length).toBeGreaterThan(0);
    // A bound's number spelled where no place is: left over.
    const stray = [...MIGRATIONS, ["CREATE TABLE stray (x TEXT CHECK (length(x) <= 71303168))"]];
    expect(unaccounted(LIMITS, SPELLED, stray)).toEqual({ ...SHARED, 71303168: 1 });
    // A number inside a name is none: a new `sha256` column leaves nothing over; a bare 256
    // is one more.
    const hashed = [...MIGRATIONS, ["CREATE TABLE stray (sha256 TEXT, body_sha256 TEXT)"]];
    expect(unaccounted(LIMITS, SPELLED, hashed)).toEqual(SHARED);
    const bare = [...MIGRATIONS, ["CREATE TABLE stray (x TEXT CHECK (length(x) <= 256))"]];
    expect(unaccounted(LIMITS, SPELLED, bare)).toEqual({ ...SHARED, 256: SHARED[256]! + 1 });
    expect(unheld(LIMITS, { CRON_MAX_CHARS: TABLE("no_such_table", ID("x")) })).toHaveLength(1);
    expect(unheld(LIMITS, { NOT_A_BOUND: [] })).toEqual(["NOT_A_BOUND is no frozen bound"]);
    expect(unnamed([["CREATE TABLE file_chunks", 1, "holder TEXT NOT NULL DEFAULT 'own'"]]))
      .toEqual(["CREATE TABLE file_chunks spells holder TEXT NOT NULL DEFAULT 'own' 0 times, " +
                "not 1"]);
  });
});
