/**
 * The owner's own database stays well inside its 10 GB (ADR-032 §5).
 *
 * Past 10 GB every write fails `SQLITE_FULL`, grants, revokes and policy writes with the
 * rest, and the owner's object stops; so no owner table may grow but by a bound the code
 * enforces. This guard computes the worst case of every table the owner's schema makes,
 * from those bounds as their sources spell them, at the policy's *high* settings where the
 * owner may raise one, each row at its widest, and holds the sum under half the platform's
 * limit. A table no bound covers fails it: there are no exceptions.
 *
 * The file manifest is bounded in bytes, not rows: every row of its tables is charged what
 * SQLite lays it out in, path bytes and overflow pages included (`manifest.ts`), by triggers
 * this guard finds in the schema, against the index's ceiling (`manifest.ts` `INDEX_BYTES`),
 * every index on them charged too (`MANIFEST_INDEXES`). The charge counts a page at three
 * quarters full; a thinned page may stay a third full, so the guard counts the manifest at
 * its ceiling times `WORST_FILL`, and a workerd test fills, thins and refills a database
 * against it (`files-share.test.ts`). The collection history is bounded the same way, in the bytes
 * its entries take (their triggers' charge, `maxHistoryCharge`). Every other table's rows are
 * laid out as SQLite lays them, their share of a b-tree page at that worst fill too (at most
 * the whole page: a record is on its page however thinned), their overflow pages whole
 * (`termBytes`). A body past `PLACE_BYTES` is never in a row (ADR-035): it is in R2, and
 * its row keeps a content id, so a body's own size moves no term. No agent's records live
 * in the owner's database: agents run on unmodified engines, their sessions in the owner's
 * files (ADR-034), so what the owner's object holds is its own bounded rows only.
 *
 * The worst case, with the limits that ship (`limits-audit.md`, `limits-audit.test.ts`), is what
 * this guard prints, under half the limit; the starter's receipts (`STARTER_FILES_MAX` paths) and
 * its one state row take 361,189 of it. A new table, or a raised bound, must stay under half the
 * limit, or the guard fails.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { LIMITS as COLLECTIONS } from "../src/collections";
import { exported } from "../src/export";
import { LEDGER_LIMITS } from "../src/ledger";
import { served, signsIn } from "../../sources/src/served";
import { REFUSALS } from "../../contract/src/refusal";
import * as FROZEN from "../../contract/src/limits";
import { ARCHIVE_SEGMENTS_MAX, BLOOM_BYTES, SEGMENT_LEAST_BYTES } from "../src/segments";
import {
  INDEX_BYTES, INDEX_KEPT, MANIFEST_INDEXES, MANIFEST_TABLES, PAGE_BYTES, RECORD_FIXED,
  recordLayout, TABLE_KEPT, WORST_FILL,
} from "../src/manifest";
import { FILTER_BYTES } from "../src/names-filter";
import { AUTOINDEXES } from "./autoindexes";
import { SPELLED } from "./frozen-bounds.test";
import { NOTICES_KEPT } from "../src/notices";
import { MIGRATIONS } from "../src/schema";
import { SESSION_LIMITS } from "../src/sessions";
import { PLATFORM } from "../../ci/paths";
import { CONTROL_TEXT_MAX, RUNS_CEILING } from "../../contract/src/control";

/**
 * The engines whose records sign in: the only ones a sign-in report names
 * (`reports.ts` `signinRequest`), so the rows each client's sandbox keeps.
 */
const SIGNING_ENGINES = [...served().values()].filter((record) => signsIn(record)).length;

const SRC = join(PLATFORM, "owner", "src");

function source(module: string): string {
  return readFileSync(join(SRC, `${module}.ts`), "utf8");
}

/** The migration mechanism's source, whose own two tables every object keeps. */
const MIGRATE = readFileSync(join(PLATFORM, "contract", "src", "migrate.ts"), "utf8");

/** The owner's schema: its migrations' SQL, every statement in order, as the object runs it. */
const SCHEMA = MIGRATIONS.flat().join("\n");

/** A numeric constant's expression: `const NAME = <expr>;`, exported or the module's own. */
const NUMERIC = (name: string) =>
  new RegExp(`(?:^|\\n)(?:export )?const ${name}(?:: number)? = ([0-9A-Z_ *+()-]+);`);

/** Where the bounds the guard reads are spelled: the owner's sources and the contract's. */
const BOUND_SOURCES: readonly string[] = Object.freeze([SRC, join(PLATFORM, "contract", "src")]);
/** The policy document's definition, its bounds with it: the contract's (`policy-document.ts`). */
const POLICY_DOCUMENT = "../../contract/src/policy-document";

/**
 * A name a bound is spelled with, read from its source: the module's own constant, else
 * the one constant of that name another owner or contract module exports.
 */
function named(word: string, module: string, from: string = SRC): number {
  const dir = existsSync(join(from, `${module}.ts`)) ? from
    : BOUND_SOURCES.find((at) => existsSync(join(at, `${module}.ts`))) ?? from;
  const own = NUMERIC(word).exec(readFileSync(join(dir, `${module}.ts`), "utf8"));
  if (own !== null) {
    return evaluate(own[1]!, word, module, dir);
  }
  const found = BOUND_SOURCES.flatMap((at) => readdirSync(at)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => [at, file.slice(0, -3), new RegExp(`(?:^|\\n)export const ${word}(?:: number)? = ` +
      "([0-9A-Z_ *+()-]+);").exec(readFileSync(join(at, file), "utf8"))] as const))
    .filter(([, , match]) => match !== null);
  if (found.length !== 1) {
    throw new Error(`${word} is no one numeric constant of the owner's or the contract's sources`);
  }
  return evaluate(found[0]![2]![1]!, word, found[0]![1], found[0]![0]);
}

/** A numeric expression of constants, as `module` spells it. */
function evaluate(expression: string, what: string, module: string, dir: string = SRC): number {
  const value = expression.replace(/(?<=[0-9])_(?=[0-9])/g, "")
    .replace(/[A-Z][A-Z0-9_]*/g, (word) => String(named(word, module, dir)));
  if (!/^[0-9 *+()-]+$/.test(value)) {
    throw new Error(`${what} is no numeric expression`);
  }
  return Function(`"use strict"; return (${value});`)() as number;
}

/**
 * A frozen object of numbers, as its module declares it (`export const name = ...({ ... })`),
 * read from the source, since the module loads the Agents SDK's runtime with it: each
 * field's value, a numeric expression of constants, or a `[low, high]` range's high.
 */
function declared<K extends string>(module: string, name: string, ...keys: K[]):
    Readonly<Record<K, number>> {
  const text = source(module);
  const start = text.indexOf(`export const ${name}`);
  if (start < 0) {
    throw new Error(`${module}.ts declares no ${name}`);
  }
  const body = text.slice(start, text.indexOf("});", start));
  const fields: Record<string, number> = {};
  const field = /([a-z_A-Z]+): (Object\.freeze\(\[[^\]]*\] as const\)|[^,\n]+)/g;
  for (const [, key, raw] of body.slice(body.indexOf("{")).matchAll(field)) {
    const range = /\[\s*[^,]+,\s*(.+?)\]\s*as const/.exec(raw!);
    const expression = (range?.[1] ?? raw!).replace(/(?<=[0-9])_(?=[0-9])/g, "");
    if (!/^[0-9A-Z_ *+()-]+$/.test(expression)) {
      continue;  // not a number of constants: no bound this guard reads
    }
    fields[key!] = evaluate(expression, `${name}.${key}`, module);
  }
  for (const key of keys) {
    const value = fields[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${name}.${key} is no number the guard read`);
    }
  }
  return fields as Readonly<Record<K, number>>;
}

/** A module's `export const NAME = <number>;`, read from its source. */
function constant(module: string, name: string): number {
  return named(name, module);
}

/**
 * A bound a source spells inline (the schema's SQL for `schema`), by the pattern that finds
 * its number.
 */
function inline(module: string, pattern: RegExp): number {
  const found = pattern.exec(module === "schema" ? SCHEMA : source(module));
  if (found === null) {
    throw new Error(`${module}.ts holds no ${pattern}`);
  }
  return Number(found[1]);
}

const CONNECTION_LIMITS = declared("connections", "CONNECTION_LIMITS", "maxConnections",
                                   "maxRevokedKept", "maxModels", "maxModelsKept",
                                   "maxFlowRows");
const EGRESS_LIMITS = declared("egress", "EGRESS_LIMITS", "open", "receiptsKept",
                               "refusalsKept");
const GRANT_LIMITS = declared("grants", "GRANT_LIMITS", "maxFreeClients", "maxOwnerClients");
const POLICY_LIMITS = declared(POLICY_DOCUMENT, "POLICY_LIMITS", "maxDocument", "maxChange",
                               "pendingProposals", "appliedProposals", "receiptsPerBucket");
const CARD_LIMITS = declared("registrations", "CARD_LIMITS", "maxPending");
/** The calls the action rules hold. */
const ACTION_LIMITS = declared("actions", "ACTION_LIMITS", "held");
const MAX_OPEN_INTENTS = constant("files", "MAX_OPEN_INTENTS");
/** The runs' bounds: live runs, settled receipts kept, and their rows' widths. */
const RUNS_KEPT = constant("runs", "RUNS_KEPT");
/** The vendor limits that stand at once (`runs.ts` `#keep`). */
const VENDOR_LIMITS_KEPT = constant("runs", "VENDOR_LIMITS_KEPT");
const EXPORTS_OPEN = constant("export", "EXPORTS_OPEN");
const SPANS_KEPT = constant("sandbox-time", "SPANS_KEPT");
const DAYS_KEPT = constant("sandbox-time", "DAYS_KEPT");
const BILLED_KEPT = constant("sandbox-time", "BILLED_KEPT");
const LIVE_KEPT = constant("sandbox-time", "LIVE_KEPT");
/** The doors' inbound bindings in the object. */
const MAX_BINDINGS = constant("inbound", "MAX_BINDINGS");
/** A stamp's JSON, as the schema's check holds it, in characters (each up to 4 bytes). */
const STAMP_CHARS = inline("schema", /stamp TEXT CHECK \(stamp IS NULL OR length\(stamp\) <= ([0-9]+)\)/);
/** An origin's JSON is visible ASCII (the schema's check), so a character is a byte. */
const ORIGIN_CHARS = inline("schema", /origin TEXT CHECK \(origin IS NULL OR \(length\(origin\) <= ([0-9]+) /);
/**
 * A model's name, at its columns' check (`runs.model`, `egress_reservations.served`,
 * `connection_records.model`; each byte visible ASCII, `gateway.ts` `MODEL_NAME`): owed a
 * frozen bound (`untangle-2026-11/limits-literals-frozen.md`).
 */
const MODEL_NAME_BYTES = 256;
/** A scope's every field, and an owner-set client's name, in code points (`grants.ts`). */
const SCOPE_FIELD = inline("grants", /codePoints\(v\) > ([0-9]+)/);
/** A room id, in code points (`ledger.ts`), each up to four bytes. */
const ROOM_CHARS = inline("ledger", /printable\(roomId, ([0-9]+), "room_id"\)/);
/** A client message id and a parent id, in code points (`ledger.ts`). */
const CMID_CHARS = inline("ledger", /printable\(clientMessageId, ([0-9]+), "client_message_id"\)/);
const PARENT_CHARS = inline("ledger", /printable\(parentId, ([0-9]+), "parent_id"\)/);
/** An agent's display name, in code points (`ledger.ts`'s `displayName`). */
const AGENT_NAME_CHARS = inline("ledger", /codePoints\(value\) > ([0-9]+) \|\| SECRETISH/);
/**
 * An agent's source reference, in code points (`ledger.ts`'s `source`; no column checks it): owed
 * a frozen bound, `CLIENT_REF_CHARS` (#6171), which the terms then read.
 */
const SOURCE_REF_CHARS = inline("ledger", /printable\(ref, ([0-9]+), "source_ref"\)/);
/** Why the owner turned an agent off, in code points (`ledger.ts`'s `disable`; unchecked). */
const REASON_CHARS = inline("ledger", /printable\(reason, ([0-9]+), "reason"\)/);
/**
 * A ledger agent's id, which the object mints: an outside agent's (`agent_` and 16 hex), wider
 * than an own agent's (`NATIVE_ID_CHARS`). Not an agent's name (`AGENT_ID_CHARS`).
 */
const LEDGER_AGENT_ID = 22;
/** A room's id and a pair's members' key (ASCII), at the schema's widest (migration 19). */
const ROOM_ID = Number(/length\(room_id\) BETWEEN 1 AND ([0-9]+) /.exec(SCHEMA)![1]);
/** A proposal's or card's id, in code points (`policy.ts`). */
const PROPOSAL_ID_CHARS = inline("policy", /codePoints\(value\) <= ([0-9]+)/);
/** An integer's or a real's most bytes in a record. */
const NUMBER = 9;
/**
 * Why a mail failed, on its recipient row: a refusal's code, or `sender_gone`, which is
 * shorter than the longest code.
 */
const FAILED_REASON = Math.max(...Object.keys(REFUSALS).map((code) => code.length));
/** A content id: 64 hex (ADR-035's placed body, the files plane's content). */
const CONTENT_ID = 64;
/** A row's files scope: `owner`, or `client:` and 64 hex. */
const FILER = 71;
const CLIENT_NAME = inline("grants", /codePoints\(name\) > ([0-9]+)/);

/** The platform's limit on one object's database. */
export const DATABASE_BYTES = 10_000_000_000;
/** The share of it the owner's worst case may reach. */
export const SHARE = 0.5;
/** A row's fixed overhead past its payload: keys, indexes and SQLite's own record. */
const ROW = 256;
/** A grant row's vendor: an `apps.json` id, at most this many ASCII bytes (migration 4). */
const VENDOR = inline("schema", /length\(vendor\) BETWEEN 1 AND ([0-9]+)/);
const KIB = 1024;
/** A JSON string's most bytes for each code point: a control character's `\u00XX`. */
const JSON_POINT = 6;

/**
 * One table's worst case: its most rows, and the widest each may be, in bytes of payload;
 * or, for the manifest, the bytes its triggers charge (`charged`), laid out already.
 */
export interface Term {
  readonly rows: number;
  readonly bytes: number;
  readonly charged?: true;
  /** What bounds it. */
  readonly by: string;
  /**
   * Each index entry a row makes, by the index's name in `sqlite_master` (an explicit one, or
   * SQLite's `sqlite_autoindex_<table>_<n>` for a key or a `UNIQUE`), and its key's widest
   * bytes, the rowid (or a `WITHOUT ROWID` table's key) among them: each laid out as an
   * index's record. A charged term names the indexes its charge already lays out, at 0.
   */
  readonly indexes?: Readonly<Record<string, number>>;
  /** The tables a charged term covers, when not its own name alone. */
  readonly tables?: readonly string[];
  /**
   * Each column of its table as the migrations leave it, by its name, at its widest bytes: its
   * row's bytes are `ROW` and their sum (`record`). A term that names columns names every one
   * its table has and no other (`unnamed`).
   */
  readonly columns?: Readonly<Record<string, number>>;
}

/**
 * The tables the schema makes `WITHOUT ROWID`, by their final names: their records are
 * kept as an index's are.
 */
export function withoutRowid(schema: string = SCHEMA): Set<string> {
  const tables = new Set<string>();
  const statements = /CREATE TABLE ([a-zA-Z_0-9]+) |ALTER TABLE ([a-zA-Z_0-9]+) RENAME TO ([a-zA-Z_0-9]+)|DROP TABLE ([a-zA-Z_0-9]+)/g;
  for (const match of schema.matchAll(statements)) {
    const [, made, from, to, dropped] = match;
    if (made !== undefined) {
      const rest = schema.slice(match.index + match[0].length);
      const next = rest.search(/CREATE |ALTER |DROP |INSERT /);
      if (rest.slice(0, next < 0 ? rest.length : next).includes("WITHOUT ROWID")) {
        tables.add(made);
      } else {
        tables.delete(made);
      }
    } else if (from !== undefined) {
      if (tables.delete(from)) {
        tables.add(to!);
      }
    } else {
      tables.delete(dropped!);
    }
  }
  return tables;
}
const KEPT_AS_INDEX = withoutRowid();

/**
 * The most a term's table may take of the database: each row laid out as SQLite lays it
 * (`recordLayout`), its share of its b-tree page at worst fill (`WORST_FILL`: a page
 * thinned by deletes may stay a third full), its overflow pages whole; the manifest's
 * charge, laid out by its triggers, at worst fill too.
 */
export function termBytes(name: string, term: Term): number {
  if (term.charged === true) {
    return term.rows * term.bytes * WORST_FILL;
  }
  // A record is on its page however thinned the page: it takes at most the whole page.
  const laid = (payload: number, kept: number) => {
    const { inPlace, overflow } = recordLayout(payload, kept);
    return Math.min(inPlace * WORST_FILL, PAGE_BYTES) + overflow;
  };
  const entries = Object.values(term.indexes ?? {})
    .reduce((sum, key) => sum + laid(key + RECORD_FIXED, INDEX_KEPT), 0);
  return term.rows * (laid(term.bytes, KEPT_AS_INDEX.has(name) ? INDEX_KEPT : TABLE_KEPT)
                      + entries);
}

/**
 * The bounds a term is made from, each module's own, and the contract's frozen bounds: what a
 * proposed raise overrides. A migration that widens a column raises its frozen bound, so every
 * term reads a frozen bound from `frozen`, never a copy.
 */
export interface Bounds {
  readonly frozen?: Partial<{ readonly [name in keyof typeof FROZEN]: number }>;
  readonly collections?: Partial<typeof COLLECTIONS>;
  readonly ledger?: Partial<typeof LEDGER_LIMITS>;
  readonly grants?: Partial<typeof GRANT_LIMITS>;
  readonly sessions?: Partial<typeof SESSION_LIMITS>;
  readonly notices?: Partial<{ kept: number }>;
  readonly egress?: Partial<typeof EGRESS_LIMITS>;
  readonly policy?: Partial<typeof POLICY_LIMITS>;
  readonly cards?: Partial<typeof CARD_LIMITS>;
  readonly actions?: Partial<typeof ACTION_LIMITS>;
  readonly connections?: Partial<typeof CONNECTION_LIMITS>;
}

/**
 * Every owner table's worst case at `bounds` (the sources' own unless overridden); the
 * manifest's tables share one term.
 */
export function termsFor(bounds: Bounds = {}): Readonly<Record<string, Term>> {
  const F = { ...FROZEN, ...bounds.frozen };
  const C = { ...COLLECTIONS, ...bounds.collections };
  const L = { ...LEDGER_LIMITS, ...bounds.ledger };
  const G = { ...GRANT_LIMITS, ...bounds.grants };
  const S = { ...SESSION_LIMITS, ...bounds.sessions };
  const N = { kept: NOTICES_KEPT, ...bounds.notices };
  const E = { ...EGRESS_LIMITS, ...bounds.egress };
  const P = { ...POLICY_LIMITS, ...bounds.policy };
  const K = { ...CARD_LIMITS, ...bounds.cards };
  const A = { ...ACTION_LIMITS, ...bounds.actions };
  const CN = { ...CONNECTION_LIMITS, ...bounds.connections };
  /** The file manifest's tables, together: the index's ceiling, at worst fill. */
  const MANIFEST: Term = Object.freeze({
    rows: 1, bytes: INDEX_BYTES, charged: true,
    by: "INDEX_BYTES at WORST_FILL, charged by triggers to " +
      Object.keys(MANIFEST_TABLES).join(", "),
  });
  /** An index of a rowid table: its key's bytes and the rowid. */
  const key = (...bytes: number[]) => bytes.reduce((a, b) => a + b, NUMBER);
  /** A row of its table's every column, each at its widest bytes by its name. */
  const record = (columns: Readonly<Record<string, number>>) => ({
    columns, bytes: ROW + Object.values(columns).reduce((sum, width) => sum + width, 0),
  });
  /** The grant rows: free clients, and live owner-set ones and as many revoked. */
  const CLIENTS = G.maxFreeClients + 2 * G.maxOwnerClients;

  return Object.freeze<Record<string, Term>>({
    object_owner: { rows: 1, bytes: ROW + 4 * KIB, by: "one row" },
    file_manifest: MANIFEST,
    file_space: { rows: 1, bytes: ROW + F.MAX_PATH_BYTES + 4 * KIB,
                  by: "one row; its retention cursor a path" },
    file_intents: { rows: MAX_OPEN_INTENTS,
                    bytes: ROW + 64 + 2 * F.MAX_INTENT_CHUNKS * 64,
                    by: "MAX_OPEN_INTENTS open uploads, each at most MAX_INTENT_CHUNKS chunk " +
                      "ids, and as many still to send, and a sync's lease (32 hex " +
                      "characters, a column's 64 at most)",
                    indexes: { file_intents_due: key(NUMBER, 32) } },
    owner_policy: { rows: 1, bytes: ROW + P.maxDocument * 4,
                    by: "one document of maxDocument code points" },
    policy_receipts: { rows: 3 * P.receiptsPerBucket, bytes: ROW + 1 * KIB,
                       by: "receiptsPerBucket in each of three buckets",
                       indexes: { policy_receipts_by_bucket: key(7, NUMBER) } },
    policy_proposals: { rows: P.pendingProposals + P.appliedProposals,
                        bytes: ROW + 4 * PROPOSAL_ID_CHARS + 64 + P.maxChange * 4,
                        by: "pending and applied proposals of maxChange code points",
                        indexes: { sqlite_autoindex_policy_proposals_1: key(4 * PROPOSAL_ID_CHARS),
                                   proposals_by_age: key(NUMBER),
                                   proposals_applied: key(NUMBER) } },
    proposal_shares: { rows: G.maxFreeClients + G.maxOwnerClients,
                       bytes: ROW + 64, by: "one per client",
                       indexes: { sqlite_autoindex_proposal_shares_1: key(64) } },
    policy_usage: { rows: 1, bytes: ROW, by: "one row" },
    // Free clients have no scopes and no name, live owner-set ones their scopes' JSON (the
    // schema's byte ceiling) and a name, revoked ones a name: the scopes and the names counted at
    // their share of the rows. A name has no CHECK: `grants.ts` refuses one past CLIENT_NAME code
    // points.
    outside_clients: { rows: CLIENTS,
                       ...record({
                         client: 64, source: 7, mode: 7,
                         scopes: F.SCOPES_JSON_MAX * G.maxOwnerClients / CLIENTS,
                         generation: NUMBER, revoked_at: NUMBER,
                         name: 4 * CLIENT_NAME * 2 * G.maxOwnerClients / CLIENTS,
                         first_seen: NUMBER, last_seen: NUMBER, owner_set: NUMBER,
                         agents: NUMBER, held: NUMBER, profile: 9, revision: NUMBER,
                         vendor: VENDOR, vendor_verified: NUMBER, agent: F.AGENT_ID_CHARS }),
                       by: "free clients (no scopes, no name), live owner-set ones (scopes and " +
                         "a name) and as many revoked ones (a name), each its every column at " +
                         "its check's widest",
                       indexes: { sqlite_autoindex_outside_clients_1: key(64),
                                  outside_clients_listed: key(NUMBER, 64),
                                  outside_clients_free: key(NUMBER) } },
    grant_fences: { rows: 1, bytes: ROW, by: "one row" },
    owner_sessions: { rows: S.maxSessions, bytes: ROW + 64, by: "maxSessions",
                      indexes: { sqlite_autoindex_owner_sessions_1: key(64),
                                 sessions_by_expiry: key(NUMBER) } },
    // Its ids, source reference, name and reason have no CHECK: `ledger.ts` validates each.
    outside_agents: { rows: L.maxAgentRows,
                      ...record({
                        agent_id: LEDGER_AGENT_ID, outside_client: 64, outside_family: 64,
                        source: 7, source_ref: 4 * SOURCE_REF_CHARS,
                        display_name: 4 * AGENT_NAME_CHARS, delivery_method: 12,
                        revision: NUMBER, disabled_reason: 4 * REASON_CHARS, created_at: NUMBER,
                        max_wakes_per_hour: NUMBER, batch_window_s: NUMBER, wake_tat: NUMBER,
                        unacked_to_owner: NUMBER }),
                      by: "maxAgentRows, every row: a disabled agent's too; each its every " +
                        "column at the validators' widest",
                      indexes: { sqlite_autoindex_outside_agents_1: key(LEDGER_AGENT_ID),
                                 sqlite_autoindex_outside_agents_2: key(64, 64),
                                 // The enabled agents by delivery method.
                                 outside_ringing: key(12) } },
    // The owner's own agents: counted with the outside agents in the registry's
    // rows, so the two terms together count it twice over. `WITHOUT ROWID`, keyed by its id.
    native_agents: { rows: L.maxAgentRows,
                     ...record({ agent_id: F.NATIVE_ID_CHARS, agent: F.AGENT_ID_CHARS,
                                 created_at: NUMBER, retired_at: NUMBER,
                                 unacked_to_owner: NUMBER }),
                     by: "maxAgentRows, live or retired, each its name (ASCII), id and " +
                       "counters" },
    // Rooms (`WITHOUT ROWID`, keyed by their id), each a pair's two member rows, made by a
    // pair's first post and refused past maxRooms, a deleted agent's purged rooms counted too.
    rooms: { rows: L.maxRooms, bytes: ROW + 2 * ROOM_ID + 8 + NUMBER,
             by: "maxRooms, each its id and members' key at the schema's widest, its kind " +
               "and time",
             indexes: { sqlite_autoindex_rooms_2: key(ROOM_ID) } },
    room_members: { rows: 2 * L.maxRooms, bytes: ROW + ROOM_ID + LEDGER_AGENT_ID,
                    by: "a pair's two members a room",
                    indexes: { room_members_by_member: key(LEDGER_AGENT_ID, ROOM_ID) } },
    // Its ids, room, client message id, parent and body's hash have no CHECK: `ledger.ts` mints
    // or validates each (ROOM_CHARS, CMID_CHARS, PARENT_CHARS code points; a sender an agent's
    // id, a chain's root a message's, the hash a SHA-256's hex).
    ledger_messages: { rows: L.maxMessages,
                       ...record({
                         seq: NUMBER, message_id: F.MESSAGE_ID_CHARS, room_id: 4 * ROOM_CHARS,
                         sender_kind: 7, sender_id: LEDGER_AGENT_ID,
                         client_message_id: 4 * CMID_CHARS, body_sha256: 64,
                         parent_id: 4 * PARENT_CHARS, chain_root: F.MESSAGE_ID_CHARS,
                         chain_depth: NUMBER, created_at: NUMBER, body_bytes: NUMBER,
                         unacked: NUMBER, authority: F.AUTHORITY_CHARS, attended: NUMBER,
                         line_bytes: NUMBER, reply_s: NUMBER }),
                       by: "maxMessages (the hot ceiling: acked mail moves to archive " +
                         "segments), each its every column at the validators' widest",
                       indexes: { sqlite_autoindex_ledger_messages_1: key(F.MESSAGE_ID_CHARS),
                                  sqlite_autoindex_ledger_messages_2: key(LEDGER_AGENT_ID,
                                                                          4 * CMID_CHARS),
                                  messages_done: key(NUMBER) } },
    // A body past PLACE_BYTES is placed in R2 (ADR-035): the row keeps at most that much. Its
    // id and room have no CHECK (the ledger mints the id; `ledger.ts` validates the room), nor
    // its content id but the table's (64 hex).
    message_bodies: { rows: L.maxMessages,
                      ...record({ message_id: F.MESSAGE_ID_CHARS, room_id: 4 * ROOM_CHARS,
                                  body: F.PLACE_BYTES, created_at: NUMBER, body_bytes: NUMBER,
                                  content_id: CONTENT_ID, filer: FILER, meta_bytes: NUMBER }),
                      by: "maxMessages, each its room and its body inline up to PLACE_BYTES " +
                        "(a larger one placed in R2) or its content id, and its files scope",
                      indexes: { sqlite_autoindex_message_bodies_1: key(F.MESSAGE_ID_CHARS) } },
    // Its key holds a message to one recipient, with when it read it or why it failed.
    ledger_recipients: { rows: L.maxMessages,
                         bytes: ROW + F.MESSAGE_ID_CHARS + LEDGER_AGENT_ID + NUMBER + FAILED_REASON,
                         by: "one a message (the key: message_id), its read time or the " +
                           "widest reason it failed",
                         indexes: { sqlite_autoindex_ledger_recipients_1: key(F.MESSAGE_ID_CHARS),
                                    recipients_by_seq: key(LEDGER_AGENT_ID, NUMBER),
                                    recipients_unacked: key(LEDGER_AGENT_ID, NUMBER),
                                    recipients_by_state: key(LEDGER_AGENT_ID, 8) } },
    ledger_readers: { rows: L.maxAgentRows, bytes: ROW + LEDGER_AGENT_ID, by: "one per agent",
                      indexes: { sqlite_autoindex_ledger_readers_1: key(LEDGER_AGENT_ID) } },
    ledger_wakes: { rows: L.maxAgentRows + L.maxSettledWakes,
                    bytes: ROW + 1 * KIB, by: "an open wake per agent, maxSettledWakes settled",
                    indexes: { sqlite_autoindex_ledger_wakes_1: key(40),
                               one_open_wake: key(LEDGER_AGENT_ID),
                               wakes_by_agent: key(LEDGER_AGENT_ID),
                               wakes_open: key(NUMBER), wakes_sending: key(NUMBER),
                               wakes_settled: key(NUMBER) } },
    ledger_usage: { rows: L.maxAgentRows + 1, bytes: ROW, by: "one per agent" },
    // The archive: one fence row a segment, every sealed segment at least `SEGMENT_LEAST_BYTES` of
    // the owner's counted storage, so the rows are at most a tier's storage over it, plus the one
    // small segment a rewrite may leave; the tier record's storage is held to `TIER_STORAGE_MAX` so
    // that this many fit.
    archive_segments: { rows: ARCHIVE_SEGMENTS_MAX,
                        bytes: ROW + 10 * NUMBER + 8 + CONTENT_ID + FILER + 2 * BLOOM_BYTES,
                        by: "ARCHIVE_SEGMENTS_MAX: TIER_STORAGE_MAX over SEGMENT_LEAST_BYTES, " +
                          "plus one; each its keys, times, sizes, content id and bloom",
                        indexes: { archive_segments_by_last: key(8, NUMBER) } },
    // The partial index on the segments under the least: at most one stands at a time (the
    // lone one, or the one a bounded rewrite left for the next pass), so one entry.
    archive_segments_small: { rows: 1, bytes: 0, tables: [],
                              by: "one segment under SEGMENT_LEAST_BYTES at most",
                              indexes: { archive_segments_small: key(NUMBER) } },
    archive_moves: { rows: 2, bytes: ROW + 16 + 32 + 64 + 2 * NUMBER,
                     by: "one move in flight a stream, mail and a rewrite",
                     indexes: { sqlite_autoindex_archive_moves_1: key(16) } },
    archive_purges: { rows: L.maxRooms, bytes: ROW + ROOM_ID + 2 * NUMBER,
                      by: "a deleted agent's room while segments may hold its mail, counted " +
                        "with the rooms under maxRooms (a deletion moves its rooms here)",
                      indexes: { sqlite_autoindex_archive_purges_1: key(ROOM_ID) } },
    ledger_ids: { rows: 1, bytes: ROW + 64,
                  by: "one row: the key ids and cursors carry their place under" },
    // The doorbell subscriptions: `WITHOUT ROWID`, keyed by the server's id, each its
    // fields at the schema's widest (its sealed blobs visible ASCII, a byte a character; its
    // arguments any text, four bytes a character), and its by-agent index entry.
    wake_callbacks: { rows: L.maxAgents * F.SUBSCRIPTIONS_PER_AGENT,
                      ...record({
                        subscription_id: 36, agent_id: LEDGER_AGENT_ID, principal: 64, kind: 64,
                        board: NUMBER, rooms: 4 * F.ARGUMENTS_CHARS,
                        blob: F.DOORBELL_BLOB_CHARS, kid: 32, version: NUMBER,
                        previous_blob: F.DOORBELL_BLOB_CHARS, previous_version: NUMBER,
                        previous_until: NUMBER, rung: 64, status: NUMBER, expires_at: NUMBER,
                        created_at: NUMBER, refreshed_at: NUMBER }),
                      by: "SUBSCRIPTIONS_PER_AGENT doorbell subscriptions an enabled agent " +
                        "(only an enabled agent's, a schema trigger), each its every column " +
                        "(its agent's id unchecked, the ledger's own; its last wake a wake's id)",
                      indexes: { wake_callbacks_by_agent: key(LEDGER_AGENT_ID, 36) } },
    // The rows in bytes, as SQLite lays them out with their five index entries, whatever
    // their names (their triggers' charge), each collection's seq row and each writer's
    // counter with them: refused past `maxRowsCharge`. A body past PLACE_BYTES is in R2 (ADR-035).
    collection_rows: { rows: 1, bytes: C.maxRowsCharge, charged: true,
                       by: "maxRowsCharge at WORST_FILL, charged by their triggers",
                       tables: ["collection_rows", "collection_seqs", "collection_usage"],
                       indexes: { sqlite_autoindex_collection_rows_1: 0,
                                  sqlite_autoindex_collection_rows_2: 0,
                                  collection_writers: 0, collection_creators: 0,
                                  collection_changes: 0,
                                  sqlite_autoindex_collection_seqs_1: 0 } },
    // The history in bytes, as SQLite lays its entries out (its triggers' charge), and the
    // deletions with it, pruned at it.
    collection_history: { rows: 1, bytes: C.maxHistoryCharge, charged: true,
                          by: "maxHistoryCharge at WORST_FILL, charged by its triggers",
                          tables: ["collection_history", "collection_erasures"],
                          indexes: { sqlite_autoindex_collection_history_1: 0 } },
    collection_space: { rows: 1, bytes: ROW, by: "one row" },
    collection_clock: { rows: 1, bytes: ROW, by: "one row" },
    // A card's request is CARD_REQUEST_MAX code points (`registrations.ts`, the schema's check
    // in characters); its source reference and digest have no CHECK: the binder's source's
    // reference, which the ledger takes at SOURCE_REF_CHARS, and a SHA-256's hex.
    agent_cards: { rows: K.maxPending,
                   ...record({ card_id: 37, client: 64, family: 64,
                               source_ref: 4 * SOURCE_REF_CHARS,
                               generation: NUMBER, authenticated_at: NUMBER,
                               request: 4 * F.CARD_REQUEST_MAX, digest: 64, filed_at: NUMBER }),
                   by: "maxPending cards of CARD_REQUEST_MAX code points",
                   indexes: { sqlite_autoindex_agent_cards_1: key(37),
                              sqlite_autoindex_agent_cards_2: key(64, 64),
                              agent_cards_by_age: key(NUMBER) } },
    // The calls held for the owner, pending or approved, and their decisions' receipts, a bucket of
    // the policy's kept apart (`actions.ts`).
    action_requests: { rows: A.held,
                       ...record({ card_id: 36, digest: 71, call_digest: 71,
                                   card: F.ACTION_CARD_BYTES, client: 64, generation: NUMBER,
                                   filed_at: NUMBER, approved_at: NUMBER, run: F.RUN_ID_CHARS,
                                   family: 64 }),
                       by: "held calls, each its card at the schema's byte ceiling, its two " +
                         "digests, its client, its times, and a run's id and its origin's " +
                         "family",
                       indexes: { sqlite_autoindex_action_requests_1: key(36),
                                  sqlite_autoindex_action_requests_2: key(71),
                                  action_requests_by_client: key(64) } },
    action_receipts: { rows: P.receiptsPerBucket,
                       ...record({ seq: NUMBER, at: NUMBER, act: 64, decision: 8, outcome: 8,
                                   call_digest: 71, card_id: 36,
                                   agent: F.AGENT_ID_CHARS, client: 64,
                                   generation: NUMBER }),
                       by: "receiptsPerBucket decisions, each at its checks' widest" },
    owner_notices: { rows: N.kept,
                     ...record({ seq: NUMBER, at: NUMBER, type: 64,
                                 detail: 4 * F.NOTICE_DETAIL, said: 4 * F.NOTICE_DETAIL }),
                     by: "N.kept, each its type, a detail and its said" },
    // A refresh's lease holder has no CHECK: `connections.ts` mints it, `randomHex(12)`.
    connections: { rows: CN.maxConnections + CN.maxRevokedKept,
                   ...record({
                     id: 25, source: 64, kind: 7, display_name: 4 * F.CONNECTION_NAME_CHARS,
                     provider: 64, models: F.MODELS_JSON_MAX, status: 7, version: NUMBER,
                     expires_at: NUMBER, lease_id: 24, lease_until: NUMBER, created_at: NUMBER,
                     pending_until: NUMBER, revoked_at: NUMBER, revoke_due: NUMBER,
                     revoke_tries: NUMBER, revocable: NUMBER, egress: F.EGRESS_JSON_MAX }),
                   by: "connections and revoked kept, each its every column: the owner's name " +
                     "for it (any printable code point), the schema's models and egress scope " +
                     "ceilings",
                   indexes: { connections_pending: key(NUMBER, 25),
                              connections_revokes: key(NUMBER, 25) } },
    connection_secrets: { rows: CN.maxConnections
                                + CN.maxRevokedKept,
                          ...record({ connection_id: 25, version: NUMBER, kid: 32,
                                      blob: 4 * F.CONNECTION_BLOB_MAX }),
                          by: "one sealed blob a connection, at the schema's ceiling, its " +
                            "connection's id unchecked (the connection's own)" },
    connection_credit: { rows: CN.maxConnections, bytes: ROW + 25 + 2 * NUMBER,
                         by: "one row an active connection, its revoke deleting it",
                         indexes: { connection_credit_due: key(NUMBER, 25) } },
    connection_model_reads: { rows: CN.maxConnections, bytes: ROW + 25 + NUMBER,
                              by: "one row an active connection, when its models are read " +
                                "next, its revoke deleting it",
                              indexes: { connection_model_reads_due: key(NUMBER, 25) } },
    connection_records: { rows: CN.maxModelsKept,
                          ...record({ connection: 25, model: MODEL_NAME_BYTES,
                                      record: F.MODEL_RECORD_MAX, score: NUMBER }),
                          by: "maxModelsKept models across the connections, each its id and " +
                            "its record at the schema's ceiling, and its score" },
    // Its connection, session and verifier have no CHECK: `connections.ts` `#beginFlow` writes
    // a connection's id, the owner session's hash and a 43-character base64url verifier.
    connection_flows: { rows: CN.maxFlowRows,
                        ...record({ flow: 64, connection_id: 25, session_id: 64,
                                    verifier: 43, redirect_uri: 4 * F.REDIRECT_URI_MAX,
                                    created_at: NUMBER, expires_at: NUMBER,
                                    status: 9 }),
                        by: "maxFlowRows, each its state's hash, connection, session's hash, " +
                          "PKCE verifier, redirect URI (the caller's text whole, any code " +
                          "point a URL takes), times and status",
                        indexes: { connection_flows_by_expiry: key(NUMBER, 64) } },
    model_spend: { rows: F.SPEND_KEPT, bytes: ROW, by: "SPEND_KEPT day and month counters" },
    // The messages in flight to other owners: `Outbox.post` posts none past MAX_LIST, and
    // each lives only while its act waits on its answer.
    outbox: { rows: F.MAX_LIST,
              ...record({ id: 32, recipient: 4 * F.PRINCIPAL_CHARS, door: 4 * 64,
                          leased_until: NUMBER }),
              by: "MAX_LIST in flight, each its id, recipient and door at the schema's widest, " +
                  "and its mark",
              indexes: { sqlite_autoindex_outbox_1: key(32) } },
    // The sandbox's egress: its lease is `file_space`'s one row; each request a row.
    egress_reservations: { rows: E.receiptsKept + E.refusalsKept + E.open,
                           ...record({
                             id: 32, lease_id: 32, epoch: NUMBER, run: F.RUN_ID_CHARS, token: 64,
                             source: 64, charge: 9, rule: 64, max_output_tokens: NUMBER,
                             est_tokens: NUMBER, est_cost: NUMBER, tokens: NUMBER, cost: NUMBER,
                             day: 10, month: 7, served: MODEL_NAME_BYTES, connection_id: 25,
                             version: NUMBER, method: 7, path: F.EGRESS_PATH_MAX,
                             generation: NUMBER, bytes_hint: NUMBER, opened_at: NUMBER,
                             beat_at: NUMBER, state: 8, code: 64, ended: 10, outcome: 8,
                             status: NUMBER, bytes: NUMBER, settled_at: NUMBER, limit_class: 8 }),
                           by: "receiptsKept admitted, refusalsKept refused and open at once, " +
                             "each its every column: its path visible ASCII, a byte a " +
                             "character; its day and month unchecked, `money.ts` `periods`",
                           indexes: { sqlite_autoindex_egress_reservations_1: key(32),
                                      egress_reservations_by_state: key(8, NUMBER),
                                      egress_reservations_by_time: key(NUMBER) } },
    // Runs: settled receipts kept and the live ones, each its widest; a live run's
    // grant; the conversations; the runs lane's schedules; the tier numbers kept; tickets.
    runs: { rows: RUNS_KEPT + RUNS_CEILING + F.QUEUE_ROWS,
            ...record({
              seq: NUMBER, id: F.RUN_ID_CHARS, agent: F.AGENT_ID_CHARS,
              conversation: F.CONVERSATION_ID_CHARS,
              source: 64, credential: 12, place: F.PLACE_CHARS, model: MODEL_NAME_BYTES,
              state: 9, initiator: 8, client: 64, stamp: 4 * STAMP_CHARS, request: 64,
              mail: F.MESSAGE_ID_CHARS, result: F.RESULT_BYTES, error: F.ERROR_BYTES, code: 64,
              lease_id: 32, held: 5, vendor_limit: 8,
              unattended: NUMBER, cancel_requested: NUMBER, requests: NUMBER, tokens: NUMBER,
              cost: NUMBER, last_seq: NUMBER, result_cut: NUMBER, exit_code: NUMBER,
              created_at: NUMBER, started_at: NUMBER, settled_at: NUMBER, epoch: NUMBER,
              beat_at: NUMBER, sandbox_ms: NUMBER, vendor_reset: NUMBER, moved: NUMBER,
              quit: NUMBER, deferred: NUMBER, limited: NUMBER, unfinished: NUMBER }),
            by: "RUNS_KEPT settled receipts, RUNS_CEILING live and QUEUE_ROWS waiting, each " +
              "its ids, agent, source, place, model, state, stamp, mail, result, error, " +
              "lease, counters and times at their widest",
            indexes: { sqlite_autoindex_runs_1: key(F.RUN_ID_CHARS), runs_by_request: key(64),
                       runs_live: key(9), runs_by_conversation: key(F.CONVERSATION_ID_CHARS,
                                                                   NUMBER),
                       runs_waiting: key(NUMBER), runs_settled: key(NUMBER, NUMBER) } },
    // The vendors' limits that stand: one an agent, authority, source, credential and place,
    // at most VENDOR_LIMITS_KEPT (`runs.ts` `#keep`), the table its own key (`WITHOUT ROWID`).
    vendor_limits: { rows: VENDOR_LIMITS_KEPT,
                     ...record({ agent: 4 * F.AGENT_ID_CHARS, client: 64, source: 64,
                                 credential: 12, place: F.PLACE_CHARS, kind: 8,
                                 reset: NUMBER, at: NUMBER }),
                     by: "VENDOR_LIMITS_KEPT, each its agent, authority, source, credential, " +
                       "place, whose limit, reset and refusal's time" },
    // The sandbox leases: one an authority, opened only for a live run.
    sandbox_leases: { rows: RUNS_CEILING,
                      ...record({
                        authority: 64, lease_id: 32, epoch: NUMBER, holder: 128,
                        lease_expires: NUMBER, egress_token: 64, sync_token: 64, runner_token: 64,
                        network_generation: NUMBER, readable: 16,
                        network_pending: NUMBER, network_tried_at: NUMBER,
                        network_tried_generation: NUMBER, narrowed_generation: NUMBER,
                        narrowed_at: NUMBER, unnamed_at: NUMBER }),
                      by: "RUNS_CEILING, each its authority, lease id, epoch, holder (the " +
                        "object's own name, at its column's 128), expiry, three token hashes, " +
                        "network generation, its readable set's digest, " +
                        "the re-apply out, its retry clock and generation, the narrowing it " +
                        "owes and since when, and when its sandbox went unnamed" },
    // The vendor's own sign-ins in progress: one a sandbox, each holding that sandbox's lease, so
    // at most RUNS_CEILING; each its prompt, a URL and a code (visible ASCII, at most
    // SIGNIN_URL_MAX and SIGNIN_CODE_MAX).
    sandbox_signins: { rows: RUNS_CEILING,
                       ...record({
                         authority: 64, id: 35, engine: 64, mode: 3, region: 64, lease_id: 32,
                         epoch: NUMBER, state: 10, url: F.SIGNIN_URL_MAX,
                         code: F.SIGNIN_CODE_MAX, accepts_code: NUMBER, started_at: NUMBER,
                         beat_at: NUMBER }),
                       by: "RUNS_CEILING, each its every column, the vendor's URL and code at " +
                         "their widest",
                       indexes: { sqlite_autoindex_sandbox_signins_2: key(35) } },
    // The inputs waiting for their conversation (`run_inputs`): QUEUE_ROWS rows holding
    // QUEUE_BYTES of input in all, however it is spread. Each prompt is counted at its even
    // share and two overflow pages more: a row's in-place share is at most a third of a
    // page (a `WITHOUT ROWID` record keeps 1,002 bytes in place), and its overflow at most a
    // page past its bytes', which the two pages cover whatever the spread.
    run_inputs: { rows: F.QUEUE_ROWS,
                  ...record({ run: F.RUN_ID_CHARS, origin: ORIGIN_CHARS,
                              prompt: F.QUEUE_BYTES / F.QUEUE_ROWS + 2 * 4092, bytes: NUMBER }),
                  by: "QUEUE_ROWS, QUEUE_BYTES of input in all, each its run and origin" },
    // Each engine's sign-in as the runner reports it: presence, times and models, no secret.
    // One row an engine whose record signs in (the only ones a report names) at each place:
    // the owner's sandbox and each device, whose rows go with its row.
    engine_signins: { rows: (1 + F.MAX_DEVICES) * SIGNING_ENGINES,
                      ...record({ engine: 64, place: F.PLACE_CHARS, signed_in: NUMBER,
                                  checked_at: NUMBER, changed_at: NUMBER }),
                      by: "1 + MAX_DEVICES places times the engines whose records sign in, " +
                        "each its engine and place (visible ASCII)" },
    // Each outside client's sandbox's sign-in, as its runner reports it: presence and times,
    // one row a client the owner set a grant for (a revoke takes its rows) and an engine
    // whose record signs in (the only ones a report names), so bounded by their product.
    client_signins: { rows: G.maxOwnerClients * SIGNING_ENGINES, bytes: ROW + 64 + 64 + 1 + 16,
                      by: "maxOwnerClients times the engines whose records sign in, each its " +
                        "client and engine (visible ASCII)" },
    // A run's offer (`runs.ts` `#offer`): one a run not settled, live or waiting, gone with
    // its settle; its due and the mail its input was handed in.
    run_offers: { rows: RUNS_CEILING + F.QUEUE_ROWS,
                  ...record({ run: F.RUN_ID_CHARS, due: NUMBER, handed: F.MESSAGE_ID_CHARS }),
                  by: "one a run not settled (RUNS_CEILING live, QUEUE_ROWS waiting), each its " +
                    "run, due and hand-off's mail",
                  indexes: { run_offers_by_mail: key(F.MESSAGE_ID_CHARS, F.RUN_ID_CHARS) } },
    run_grants: { rows: RUNS_CEILING,
                  ...record({ run: F.RUN_ID_CHARS, secret: 64,
                              stamp: 4 * STAMP_CHARS, origin: ORIGIN_CHARS,
                              scopes: 512, connection: 25, created_at: NUMBER,
                              connectors: F.RUN_CONNECTORS_CHARS }),
                  by: "one a live run, its secret's hash, stamp, origin, scopes, connection, " +
                    "time and connectors" },
    // A mail thread's conversation is found by its key, the thread's digest: no index.
    conversations: { rows: F.CONVERSATIONS_KEPT,
                     ...record({ id: F.CONVERSATION_ID_CHARS, agent: F.AGENT_ID_CHARS,
                                 source: 64, client: 64,
                                 session_id: F.SESSION_ID_CHARS,
                                 last_run: F.RUN_ID_CHARS, created_at: NUMBER,
                                 last_at: NUMBER, session_place: F.PLACE_CHARS }),
                     by: "CONVERSATIONS_KEPT, each its id, agent, source, client, session id " +
                       "(visible ASCII), last run, times and session's place",
                     indexes: { conversations_by_age: key(NUMBER, F.CONVERSATION_ID_CHARS) } },
    run_schedules: { rows: F.SCHEDULES_KEPT,
                     ...record({ id: F.SCHEDULE_ID_CHARS, agent: F.AGENT_ID_CHARS,
                                 input: F.INPUT_BYTES, trigger: 4,
                                 cron: F.CRON_MAX_CHARS, next_at: NUMBER, client: 64,
                                 stamp: 4 * STAMP_CHARS, origin: ORIGIN_CHARS,
                                 last_run: F.RUN_ID_CHARS,
                                 last_error: 4 * F.SCHEDULE_ERROR_CHARS,
                                 created_at: NUMBER, due_s: NUMBER }),
                     by: "SCHEDULES_KEPT, each its id, agent, input, trigger, cron (ASCII, " +
                       "`cron.ts`), times, client, stamp, origin, last run and last error " +
                       "(a refusal's words, any code point)",
                     indexes: { run_schedules_due: key(NUMBER, F.SCHEDULE_ID_CHARS) } },
    control_kept: { rows: 1, bytes: ROW + CONTROL_TEXT_MAX + NUMBER,
                    by: "one row: the record's text, at most CONTROL_TEXT_MAX bytes" },
    socket_tickets: { rows: F.SOCKET_TICKETS,
                      ...record({ hash: 64, conversation: F.CONVERSATION_ID_CHARS,
                                  grant_id: 4 * F.GRANT_ID_CHARS,
                                  expires_at: NUMBER, token_expires_at: NUMBER }),
                      by: "SOCKET_TICKETS, each a hash, a conversation, a grant id (the " +
                        "provider's, any code point) and its two expiries" },
    owner_erasure: { rows: 1, bytes: ROW, by: "one row" },
    // Each applied migration's digest (`migrate`): one row a migration of the code's list.
    schema_digests: { rows: 1024, bytes: ROW + 8 + 64,
                      by: "one a migration; 1,024 past any list the code will hold" },
    // The generations (`backup.ts`): the one being written, its cursor and its lists
    // of at most MANIFEST_PARTS base parts and log segments together (the schema's check on
    // `parts + segments`), counted on its part list at the wider entry and so none on its
    // segment list; and the newest finished and each one an open export pins, their lists
    // cleared (their roots hold them).
    owner_backups: { rows: 1,
                     ...record({
                       gen: 16, day: 8, state: 7, cursor: F.CURSOR_CHARS, parts: NUMBER,
                       part_list: F.MANIFEST_PARTS * Math.max(F.PART_ENTRY, F.SEGMENT_ENTRY),
                       segments: NUMBER, segment_list: 0, bytes: NUMBER, s: NUMBER,
                       schema: NUMBER, e: NUMBER, ended_at: NUMBER, started_at: NUMBER,
                       finished_at: NUMBER, retry_at: NUMBER, staged: NUMBER, seq: NUMBER,
                       changed_at: NUMBER }),
                     by: "the generation being written, its cursor and its lists" },
    owner_backups_kept: { rows: 3 + EXPORTS_OPEN, bytes: ROW + 16 + 8 + 6 + 19 * 8,
                          tables: [],
                          by: "the newest finished generation, the one a restore falls back " +
                            "to while what a restore stages of the newest's log is past " +
                            "LOG_BYTES, the one a " +
                            "restore's pin holds, and EXPORTS_OPEN pinned ones" },
    // Lane R: a restore (`restore.ts`): its record (its generation and its pin's, what it
    // staged and its peak), each base part's span of tables and where it is (a key at its
    // widest), and the log it stages, the last line per key, each line held with its key and
    // its bytes: at most LOG_BYTES of lines at a segment's end (past it the restore fails),
    // and the one segment that passed it.
    owner_restore: { rows: 1, bytes: ROW + 32 + 2 * 16 + 4 * 8 + F.MANIFEST_PARTS * 12
                       + 4 * (F.MAX_PATH_BYTES + KIB), by: "one row" },
    restore_rows: { rows: 1, bytes: 2 * (F.LOG_BYTES + F.CHUNK_BYTES),
                    by: "LOG_BYTES of lines and one segment past it, each with its key" },
    // Its sweep's filter of its chunk rows' names (`names-filter.ts`), one row until `clear`.
    restore_filter: { rows: 1, bytes: ROW + FILTER_BYTES(),
                      by: "one row: FILTER_BYTES, the filter sized for CHUNK_ROWS_MAX" },
    // The sandbox meter (`sandbox-time.ts`).
    sandbox_meter: { rows: 1, bytes: ROW + 3 * 8, by: "one row: the log's cursor" },
    owner_backup_state: { rows: 1, bytes: ROW + 3 * 8,
                          by: "one row: when the last generation began, told, and lost" },
    owner_exports: { rows: EXPORTS_OPEN, bytes: ROW + 32 + 16 + 2 * 8,
                     by: "EXPORTS_OPEN, each its id, opening, end and generation" },
    // The change log (`changelog.ts`): its capture's one row, and its unshipped
    // images, charged as its trigger counts them (each its text and LOG_ROW_BYTES), held under
    // LOG_BYTES, and one image past it at its widest.
    log_capture: { rows: 1, bytes: ROW + 16 + 11 * 8, by: "one row" },
    // What a restore stages of the generation's log, as the capture counts it: each key's
    // record (its table, key and last line's bytes) no wider than its line as written, at
    // most LOG_BYTES of lines at a segment's end (past it the count stops and they go), and
    // the one segment that passed it.
    log_staged: { rows: 1, bytes: F.LOG_BYTES + F.CHUNK_BYTES,
                  by: "LOG_BYTES of lines and one segment past it, a record a key" },
    change_log: { rows: 1, bytes: F.LOG_BYTES + F.IMAGE_MAX + F.LOG_ROW_BYTES, charged: true,
                  by: "LOG_BYTES of unshipped images and one past it, at WORST_FILL" },
    sandbox_spans: { rows: SPANS_KEPT + 1 + G.maxFreeClients + G.maxOwnerClients,
                     bytes: ROW + 64 + 2 * 8,
                     by: "SPANS_KEPT closed spans, and one open an authority (the owner's " +
                       "and each client's)" },
    // Keyed by an 8-byte digest: a record of its key, its time and their header.
    sandbox_billed: { rows: BILLED_KEPT, bytes: 8 + NUMBER + 8,
                      by: "BILLED_KEPT E2B executions inside the window, each 8 bytes of " +
                        "its id's digest and the event's time",
                      indexes: { sandbox_billed_by_age: key(8) } },
    sandbox_live: { rows: LIVE_KEPT, ...record({ sandbox_id: 128, digest: 8, at: NUMBER }),
                    by: "LIVE_KEPT live sandboxes, each its id and its last execution's digest",
                    indexes: { sandbox_live_by_age: key(128) } },
    sandbox_days: { rows: DAYS_KEPT, bytes: ROW + 8 + 5 * 8,
                    by: "DAYS_KEPT days of sandbox seconds" },
    // The owner's admission: one row, its reasons a short fixed list; after the erasure, the
    // erased tombstone, alone in the database.
    owner_admission: { rows: 1, bytes: ROW + 64, by: "one row (the schema's CHECK)" },
    // The key store: a row only while its key's owner-set grant row stands.
    owner_keys: { rows: Math.max(F.MAX_KEYS, G.maxOwnerClients),
                ...record({ key_id: 16, client: 64, name: 4 * F.KEY_NAME_MAX,
                            created_at: NUMBER, last_used_at: NUMBER, revoked_at: NUMBER }),
                by: "maxOwnerClients (a key's grant is an owner-set client), each its id, " +
                  "client, name and times",
                indexes: { sqlite_autoindex_owner_keys_1: key(16),
                           sqlite_autoindex_owner_keys_2: key(64) } },
    // The paired devices: each its key's id, name, system and times.
    devices: { rows: F.MAX_DEVICES,
               ...record({ key_id: 16, name: 4 * F.KEY_NAME_MAX, os: 7, paired_at: NUMBER,
                           seen_at: NUMBER, revoked_at: NUMBER }),
               by: "MAX_DEVICES, each its key's id, name, system and three times" },
    // The devices' helpers: one a device at most, its key id and the helper's public key.
    device_helpers: { rows: F.MAX_DEVICES, bytes: ROW + 16 + 43,
                      by: "MAX_DEVICES, each its key id and its helper's public key" },
    // The devices' newest applied sync reports (`WITHOUT ROWID`, keyed by the key id): a row
    // only while its device's stands (`Devices.syncReported`, `remove`).
    device_syncs: { rows: F.MAX_DEVICES, bytes: ROW + 16 + NUMBER,
                    by: "MAX_DEVICES, each its key id and its sync's start" },
    // The pairings (a rowid table, keyed by its code's hash too): those not claimed, and
    // those claimed, each naming a device row, one a device row at most (`#count` counts a
    // fenced device's revoked row toward MAX_DEVICES, and a fence leaves its claimed row);
    // each its code's hash, user code, name, system, answer, two times, interval and whether
    // a helper asked, the key its device holds, the device it replaces and the device it made.
    device_pairings: { rows: F.MAX_PAIRINGS + F.MAX_DEVICES,
                       ...record({ code: 64, user_code: 8, name: 4 * F.KEY_NAME_MAX, os: 7,
                                   state: 8, created_at: NUMBER, polled_at: NUMBER,
                                   interval: NUMBER, key: 43, helper: NUMBER, replaces: 16,
                                   device: 16 }),
                       by: "MAX_PAIRINGS not claimed and MAX_DEVICES claimed, each its code's " +
                         "hash, user code, name, system, answer, times, interval and helper, " +
                         "its device's key, the device it replaces and the device it made",
                       indexes: { sqlite_autoindex_device_pairings_1: key(64),
                                  sqlite_autoindex_device_pairings_2: key(8) } },
    // The inbound bindings: each its route, agent (an agent id at its widest,
    // `AGENT_ID_CHARS`, which its column no longer checks since migration 53), owner-held
    // proof and secret.
    inbound_bindings: { rows: MAX_BINDINGS,
                        ...record({
                          binding_id: 32, kind: 10, agent: F.AGENT_ID_CHARS, enabled: NUMBER,
                          revision: NUMBER, route: F.INBOUND_ROUTE_MAX, profile: 1024,
                          secret: 4 * F.INBOUND_SECRET_MAX, failures: 64, tripped: NUMBER,
                          created_at: NUMBER, changed_at: NUMBER }),
                        by: "MAX_BINDINGS, each its id, kind, agent, revision, route, proof " +
                          "(ASCII), secret, breaker and times",
                        indexes: { sqlite_autoindex_inbound_bindings_1: key(32),
                                   sqlite_autoindex_inbound_bindings_2:
                                     key(F.INBOUND_ROUTE_MAX) } },
    // The starter package's receipts: one a path of the carried package, its path at its
    // widest and two content ids; and the one row of the version reconciled.
    starter_receipts: { rows: named("STARTER_FILES_MAX", "starter-package"),
                        ...record({ path: F.MAX_PATH_BYTES, version: NUMBER,
                                    class: 8, state: 9, installed: 64,
                                    offered: 64 }),
                        by: "STARTER_FILES_MAX paths, each its path and two content ids" },
    starter_state: { rows: 1, bytes: ROW, by: "one row" },
  });
}

/** Every owner table's worst case at the sources' own bounds. */
export const TERMS: Readonly<Record<string, Term>> = termsFor();
/** The file manifest's term at the sources' own bounds. */
const MANIFEST: Term = TERMS["file_manifest"]!;

/**
 * What the runtime and Lifecycle keep in the owner's database beside its own tables, which
 * the schema does not make: Lifecycle's job table, the lanes' jobs and the erasure's; and
 * the key-value store, Lifecycle's own few keys.
 */
export const RUNTIME: Readonly<Record<string, Term>> = Object.freeze<Record<string, Term>>({
  cf_agents_jobs: { rows: 16, bytes: ROW + 256, by: "a job per lane, the erasure's" },
  _cf_KV: { rows: 16, bytes: ROW + 128, by: "Lifecycle's own keys" },
});

/**
 * Every table the owner's schema makes, by its final name: its statements in order, a
 * rename moving a table and a drop taking one away. The migration mechanism's own two
 * (`contract/src/migrate.ts`) are the owner's too.
 */
export function ownerTables(schema = `${MIGRATE}\n${SCHEMA}`): string[] {
  const tables = new Set<string>();
  const statements = /CREATE (?:VIRTUAL )?TABLE (?:IF NOT EXISTS )?([a-zA-Z_0-9]+)|ALTER TABLE ([a-zA-Z_0-9]+) RENAME TO ([a-zA-Z_0-9]+)|DROP TABLE (?:IF EXISTS )?([a-zA-Z_0-9]+)/g;
  for (const [, made, from, to, dropped] of schema.matchAll(statements)) {
    if (made !== undefined) {
      tables.add(made);
    } else if (from !== undefined) {
      tables.delete(from);
      tables.add(to!);
    } else {
      tables.delete(dropped!);
    }
  }
  tables.delete("schema_version");
  return [...tables].sort();
}

/**
 * The indexes the schema makes and keeps, each with its table: a dropped one is not, nor one
 * on a dropped table, which SQLite drops with it.
 */
function madeIndexes(schema: string = SCHEMA): Map<string, string> {
  const made = new Map<string, string>();
  for (const [, name, table, dropped, gone] of schema.matchAll(
    /CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?([a-zA-Z_0-9]+) ON ([a-zA-Z_0-9]+)|DROP INDEX (?:IF EXISTS )?([a-zA-Z_0-9]+)|DROP TABLE (?:IF EXISTS )?([a-zA-Z_0-9]+)/g)) {
    if (name !== undefined) {
      made.set(name, table!);
    } else if (dropped !== undefined) {
      made.delete(dropped);
    } else {
      for (const [index, on] of made) {
        if (on === gone) {
          made.delete(index);
        }
      }
    }
  }
  return made;
}

/** The indexes the schema makes on `table`, by name. */
function indexesOn(table: string): string[] {
  return [...madeIndexes()].filter(([, on]) => on === table).map(([name]) => name).sort();
}

/** The indexes the schema makes on the manifest's tables. */
export function manifestIndexes(schema: string = SCHEMA): string[] {
  return [...madeIndexes(schema)].filter(([, on]) => Object.hasOwn(MANIFEST_TABLES, on))
    .map(([name]) => name).sort();
}

/** The tables the terms cover: each term's own, and the manifest's. */
export function covered(terms: Readonly<Record<string, Term>> = TERMS): string[] {
  return [...Object.entries(terms).filter(([name]) => name !== "file_manifest")
            .flatMap(([name, term]) => term.tables ?? [name]),
          ...(terms["file_manifest"] === undefined ? [] : Object.keys(MANIFEST_TABLES))];
}

/**
 * Every index the owner's schema makes outside the manifest's (which its charge covers):
 * each `CREATE INDEX` it spells, and each SQLite makes on its own (`AUTOINDEXES`).
 */
export function ownerIndexes(schema: string = SCHEMA): string[] {
  const spelled = [...madeIndexes(schema)].filter(([, on]) => !Object.hasOwn(MANIFEST_TABLES, on))
    .map(([name]) => name);
  return [...new Set([...spelled, ...AUTOINDEXES])].sort();
}

/** The indexes the terms charge, each term's own. */
export function chargedIndexes(terms: Readonly<Record<string, Term>> = TERMS): string[] {
  return Object.values(terms).flatMap((term) => Object.keys(term.indexes ?? {})).sort();
}

/**
 * The manifest tables the schema does not charge: each needs a trigger by its name after
 * an insert into (and a delete from) the table it is charged through, moving
 * `manifest_bytes`. A content's chunk list is charged through its content.
 */
export function uncharged(schema: string = SCHEMA): string[] {
  const missing: string[] = [];
  for (const [table, [added, removed]] of Object.entries(MANIFEST_TABLES)) {
    const on = table === "file_content_chunks" ? "file_contents" : table;
    for (const [trigger, event] of [[added, "INSERT"], [removed, "DELETE"]] as const) {
      const at = schema.lastIndexOf(`CREATE TRIGGER ${trigger} AFTER ${event} ON ${on} `);
      // The trigger's whole statement: the schema holds one a line.
      const end = schema.indexOf("\n", at);
      const body = at < 0 ? "" : schema.slice(at, end < 0 ? schema.length : end);
      if (!body.includes("manifest_bytes")) {
        missing.push(`${table}: ${trigger}`);
      }
    }
  }
  return missing;
}

/** The worst case of the bounded tables and the runtime's rows, in bytes. */
export function worstCase(terms: Readonly<Record<string, Term>> = { ...TERMS, ...RUNTIME }):
    number {
  return Object.entries(terms).reduce((sum, [name, term]) => sum + termBytes(name, term), 0);
}

/**
 * The table a place of the frozen SQL is in (`frozen-bounds.test.ts` `SPELLED`): a table's
 * make, a column's, or a pattern over a table's makes; none for a trigger, an index or a row.
 */
export function tableOf(head: unknown): string | null {
  const text = head instanceof RegExp ? head.source : String(head);
  return /^\^?(?:CREATE|ALTER) TABLE ([a-z_0-9]+)\b/.exec(text)?.[1] ?? null;
}

/** The columns the schema drops from `table` (`ALTER TABLE ... DROP COLUMN`). */
function dropped(table: string): string[] {
  return [...SCHEMA.matchAll(/ALTER TABLE ([a-z_0-9]+) DROP COLUMN ([a-z_0-9]+)/g)]
    .filter(([, on]) => on === table).map(([, , column]) => column!);
}

/** The term that covers `table`: its own, the manifest's, or one whose `tables` name it. */
function coverOf(terms: Readonly<Record<string, Term>>, table: string):
    readonly [string, Term] | undefined {
  return Object.entries(terms).find(([name, term]) => (name === "file_manifest"
    ? Object.keys(MANIFEST_TABLES) : term.tables ?? [name]).includes(table));
}

/** The contract's frozen bounds, by name, as the terms read them. */
const FROZEN_VALUES = FROZEN as Readonly<Record<string, number>>;

/**
 * Each bound `SPELLED` lists, and the live tables its places are in: a place whose column a
 * later migration drops spells no width the table keeps. A bound spelled in a table must be one
 * of the contract's frozen bounds, the ones a term reads, or it throws, naming it.
 */
export function spelledTables(spelled: typeof SPELLED = SPELLED):
    ReadonlyMap<string, ReadonlySet<string>> {
  const live = ownerTables();
  return new Map(Object.entries(spelled).map(([bound, places]) => [bound, new Set(
    places.flatMap(([head, , text]) => {
      const table = tableOf(head);
      if (table === null || !live.includes(table)) {
        return [];
      }
      const value = FROZEN_VALUES[bound];
      if (value === undefined) {
        throw new Error(`${bound} is spelled in ${table}, but is no frozen bound a term reads`);
      }
      return dropped(table).some((column) =>
        new RegExp(`\\b${column}\\b`).test(text(value, FROZEN_VALUES))) ? [] : [table];
    }))]));
}

/**
 * Each frozen bound, and each live table its places name, whose term's row does not widen when
 * the bound is doubled: a width the term spells as a figure, or does not count (a row holds
 * every column; an index's key only some, so a key alone is not the column). A term charged in
 * bytes counts its rows' charge, not their widths. Doubled, so a term that counts the wider of
 * two bounds moves too.
 */
export function unmoved(terms: (bounds: Bounds) => Readonly<Record<string, Term>> = termsFor):
    string[] {
  const now = terms({});
  const found: string[] = [];
  for (const [bound, tables] of spelledTables()) {
    if (tables.size === 0) {
      continue;
    }
    const wider = terms({ frozen: { [bound]: 2 * FROZEN_VALUES[bound]! } as
                                    NonNullable<Bounds["frozen"]> });
    for (const table of tables) {
      const [name, term] = coverOf(now, table)!;
      if (term.charged !== true && !(wider[name]!.bytes > term.bytes)) {
        found.push(`${bound}: ${table}`);
      }
    }
  }
  return found;
}

/**
 * Each owner table's columns as the migrations leave them: the schema run in SQLite (Node's,
 * as `ci/kit/locks.ts` runs one), each table's `table_xinfo`. Run once: it takes a second.
 */
function liveColumns(): Readonly<Record<string, readonly string[]>> {
  const db = new DatabaseSync(":memory:");
  try {
    for (const statement of MIGRATIONS.flat()) {
      db.exec(statement);
    }
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    return Object.fromEntries(tables.map(({ name }) => [name as string,
      db.prepare("SELECT name FROM pragma_table_xinfo(?)").all(name as string)
        .map((column) => column["name"] as string)]));
  } finally {
    db.close();
  }
}
export const LIVE_COLUMNS = liveColumns();

/**
 * Each column a term names that its table lacks, each its table has that the term does not
 * name, and each table a frozen bound is spelled in whose term names none: so a migration that
 * adds, drops or renames a column moves the term that counts it.
 */
export function unnamed(terms: Readonly<Record<string, Term>> = TERMS): string[] {
  const live = LIVE_COLUMNS;
  const found: string[] = [];
  for (const [name, term] of Object.entries(terms)) {
    const named = Object.keys(term.columns ?? {});
    const columns = term.columns === undefined ? [] : live[name] ?? [];
    found.push(...columns.filter((column) => !named.includes(column))
                 .map((column) => `${name}: ${column} is not named`),
               ...named.filter((column) => !columns.includes(column))
                 .map((column) => `${name}: ${column} is no column`));
  }
  for (const table of new Set([...spelledTables().values()].flatMap((tables) => [...tables]))) {
    const [name, term] = coverOf(terms, table) ?? [table, undefined];
    if (term === undefined) {
      found.push(`${table}: no term covers it`);
    } else if (term.charged !== true && term.columns === undefined) {
      found.push(`${table}: ${name} names no columns`);
    }
  }
  return found;
}

/**
 * A row line's most text past its values' own (`export.ts`): its frame, each column's name
 * and punctuation, and `JSON_VALUE` a value (a number's longest text, `null`, a string's
 * quotes or the `$base64` wrapper), each value's bytes counted apart at `JSON_POINT`.
 */
const JSON_VALUE = 24;
/** A chunk's line in the stream (`{"t":"chunk","sha256":...,"size":...}`), at its widest. */
const CHUNK_LINE = 128;

/**
 * The nightly manifest's stream at its worst (`backup.ts`): every exported table's rows at their
 * bound, each line its frame (`frameBytes`) plus its values' bytes escaped at JSON's worst
 * (`JSON_POINT`, a control character's `\u00XX`; base64's 4/3 is less); a term charged in bytes
 * (the file manifest, the collections) as its charge in rows of `RECORD_FIXED` each, the least any
 * charged row costs, each at its tables' widest frame, and a chunk's line for each of the file
 * manifest's.
 */
export function worstStream(terms: Readonly<Record<string, Term>> = TERMS): number {
  const tables = exported();
  const frameBytes = (table: string) => `{"t":"row","table":"${table}","row":{}}\n`.length
    + tables[table]!.columns.reduce((sum, column) => sum + column.length + 4 + JSON_VALUE, 0);
  let total = 0;
  for (const [name, term] of Object.entries(terms)) {
    const covers = name === "file_manifest" ? Object.keys(MANIFEST_TABLES)
      : [name, ...(term.tables ?? [])];
    const streamed = [...new Set(covers)].filter((table) => table in tables);
    if (streamed.length === 0) {
      continue;
    }
    if (term.charged === true) {
      const rows = term.rows * term.bytes / RECORD_FIXED;
      const widest = Math.max(...streamed.map(frameBytes))
        + (name === "file_manifest" ? CHUNK_LINE : 0);
      total += rows * widest + JSON_POINT * term.rows * term.bytes;
    } else {
      total += term.rows * (frameBytes(name) + JSON_POINT * term.bytes);
    }
  }
  return total;
}

/** The exported tables no term covers: none, or the stream's worst case misses them. */
function unstreamed(terms: Readonly<Record<string, Term>> = TERMS): string[] {
  const covered = new Set(Object.entries(terms).flatMap(([name, term]) =>
    name === "file_manifest" ? Object.keys(MANIFEST_TABLES) : [name, ...(term.tables ?? [])]));
  return Object.keys(exported()).filter((table) => !covered.has(table));
}

describe("the nightly manifest's stream", () => {
  it("fits MANIFEST_PARTS at its worst, JSON's escaping included", () => {
    expect(unstreamed()).toEqual([]);
    const worst = worstStream();
    expect(worst).toBeGreaterThan(DATABASE_BYTES * SHARE);  // escaping is counted
    expect(worst).toBeLessThan(FROZEN.MANIFEST_PARTS * FROZEN.CHUNK_BYTES);
    // Its lists fit one SQLite row (2 MB, Durable Objects' limits), its parts and segments
    // together, each at the wider entry, with its cursor: the generation's row, as its term
    // counts it.
    expect(TERMS["owner_backups"]!.bytes).toBeLessThan(2_000_000);
  });
});

/**
 * Tables whose wide columns are JSON text the object writes itself (`JSON.stringify`: no raw
 * control character), so escaping one at most doubles an ASCII byte (a quote or a
 * backslash) and leaves any other as it is: at most twice its bytes as the term counts them.
 */
const JSON_TEXT: ReadonlySet<string> = new Set(["connections", "owner_policy"]);
/** The step `IMAGE_MAX` is derived in: the widest image, rounded up to a quarter MiB. */
const IMAGE_STEP = 256 * 1024;
/** A Durable Object's SQLite row, at most: one change log row holds one image. */
const ROW_MAX = 2_000_000;

/** The widest row image one change writes (the capture triggers), every exported table's. */
export function widestImage(terms: Readonly<Record<string, Term>> = TERMS): number {
  const tables = exported();
  const frame = (table: string) => `{"t":"row","table":"${table}","row":{}}`.length
    + tables[table]!.columns.reduce((sum, column) => sum + column.length + 4 + JSON_VALUE, 0);
  // A table charged in bytes has rows of its own widths: a path, a small file's bytes as
  // hex, a placed body's inline part, and their ids, each escaped at JSON's worst.
  const charged = JSON_POINT * (FROZEN.MAX_PATH_BYTES + 255 * 4 + FROZEN.PLACE_BYTES + 4 * KIB)
    + 2 * FROZEN.INLINE_BYTES;
  return Math.max(...Object.keys(tables).map((table) => {
    const term = terms[table];
    return frame(table) + (term === undefined || term.charged === true ? charged
      : (JSON_TEXT.has(table) ? 2 : JSON_POINT) * term.bytes);
  }));
}

describe("the change log's images", () => {
  it("are each at most IMAGE_MAX, derived from the widest real row, under a row's 2 MB",
     () => {
    const widest = widestImage();
    expect(widest).toBeGreaterThan(100_000);
    // Every exported table's widest row, a connection's models at their ceiling among them:
    // no change, a token refresh's included, writes the wide mark.
    expect(FROZEN.IMAGE_MAX).toBe(Math.ceil(widest / IMAGE_STEP) * IMAGE_STEP);
    expect(FROZEN.IMAGE_MAX + FROZEN.LOG_ROW_BYTES).toBeLessThan(ROW_MAX);
    expect(widest).toBeGreaterThan(TERMS["connections"]!.bytes);
  });
});

describe("the owner's database bound", () => {
  it("covers every table the owner's schema makes, with no exceptions", () => {
    const tables = ownerTables();
    expect(tables.length).toBeGreaterThan(30);
    const named = covered();
    expect(tables.filter((table) => !named.includes(table))).toEqual([]);
    expect(named.filter((table) => !tables.includes(table))).toEqual([]);
    expect(new Set(named).size).toBe(named.length);
    expect(tables.filter((table) => table.startsWith("pi_") || table.startsWith("model_turn")
                         || (table.startsWith("agent_") && table !== "agent_cards")))
      .toEqual([]);
    // A virtual table, or a name with a digit, is a table too; a dropped one is not.
    expect(ownerTables('"CREATE VIRTUAL TABLE fts5_index USING fts5(x)", ' +
                       '"CREATE TABLE IF NOT EXISTS t2 (a)"')).toEqual(["fts5_index", "t2"]);
    expect(ownerTables('"CREATE TABLE a (x)", "CREATE TABLE b (x)", "DROP TABLE a"'))
      .toEqual(["b"]);
    expect(tables).not.toContain("scheduled_work");
    expect(tables).not.toContain("run_receipts");
    expect(tables).toContain("owner_admission");
  });

  it("charges every other index the schema makes, each once, at its key's widest", () => {
    const indexes = ownerIndexes();
    expect(indexes.length).toBeGreaterThan(50);
    expect(chargedIndexes()).toEqual(indexes);
    // An index added without a term's entry, or a term's entry for none, is seen.
    expect(ownerIndexes(`${SCHEMA}\nCREATE INDEX runs_by_agent ON runs (agent)`))
      .toContain("runs_by_agent");
    const { runs: _runs, ...fewer } = TERMS;
    expect(indexes.filter((index) => !chargedIndexes(fewer).includes(index)))
      .toContain("runs_by_request");
  });

  it("keeps the partial index on the segments under the least at SEGMENT_LEAST_BYTES", () => {
    // Its one entry (`archive_segments_small`) holds while its bound is the least's.
    expect(SCHEMA).toContain(`ON archive_segments (bytes) WHERE bytes < ${SEGMENT_LEAST_BYTES}`);
  });

  it("finds every manifest table charged by the schema's triggers, and every index charged",
     () => {
    expect(uncharged()).toEqual([]);
    // A trigger that charges nothing, or none, is seen.
    expect(uncharged(SCHEMA.replaceAll("CREATE TRIGGER file_history_added", "CREATE TRIGGER x")))
      .toEqual(["file_history: file_history_added"]);
    const charge =
      /(CREATE TRIGGER file_history_removed AFTER DELETE ON file_history BEGIN ).*? END$/m;
    expect(uncharged(SCHEMA.replace(charge, "$1 END")))
      .toEqual(["file_history: file_history_removed"]);
    expect(manifestIndexes()).toEqual([...MANIFEST_INDEXES].sort());
    expect(manifestIndexes(`${SCHEMA}\nCREATE INDEX file_entries_by_writer ON file_entries ` +
                           "(writer)")).toContain("file_entries_by_writer");
  });

  it("keeps its worst case, at the policy's high bounds, under half the 10 GB", () => {
    const bytes = worstCase();
    expect(bytes).toBeLessThan(SHARE * DATABASE_BYTES);
    // The manifest at its high bound and its worst fill, the largest term, is counted whole.
    expect(termBytes("file_manifest", MANIFEST))
      .toBe(INDEX_BYTES * WORST_FILL);
    expect(Object.entries(TERMS).every(([name, term]) => termBytes(name, term)
                                         <= termBytes("file_manifest", MANIFEST))).toBe(true);
    console.log(`the owner's worst case: ${bytes} bytes (${(bytes / DATABASE_BYTES * 100)
      .toFixed(1)}% of ${DATABASE_BYTES})`);
  });

  it("is the worst case limits-audit.md states, so the doc's copy of it cannot go stale", () => {
    const bytes = worstCase();
    const audit = readFileSync(join(PLATFORM, "..", "openspec", "changes", "clean-sheet-platform",
                                    "limits-audit.md"), "utf8");
    const stated = /The worst case that ships is ([\d,.]+) bytes, ([\d.]+)% of the 10 GB: ([\d.]+) MB under\s+half/
      .exec(audit);
    expect(stated, "limits-audit.md states the worst case that ships").not.toBeNull();
    expect([Number(stated![1]!.replaceAll(",", "")), stated![2], stated![3]]).toEqual([
      bytes, (bytes / DATABASE_BYTES * 100).toFixed(2),
      ((SHARE * DATABASE_BYTES - bytes) / 1e6).toFixed(1)]);
  });

  it("counts every row as SQLite lays it out, at worst fill, its overflow in whole pages",
     () => {
    // A small row's share of its page, at a third full; a spilled one's overflow whole.
    expect(termBytes("x", { rows: 3, bytes: 256, by: "" }))
      .toBe(3 * Math.floor(4096 / Math.floor(3066 / 260)) * WORST_FILL);
    expect(termBytes("x", { rows: 1, bytes: 4061 + 1, by: "" }))
      .toBe(Math.floor(4096 / Math.floor(3066 / 493)) * WORST_FILL + 4096);
    // A `WITHOUT ROWID` table's records are kept as an index's: they spill past 1,002.
    expect(termBytes("model_spend", { rows: 1, bytes: 1003, by: "" }))
      .toBe(Math.floor(4096 / Math.floor(3066 / 493)) * WORST_FILL + 4096);
    // A record over a third of a page is on its page however thinned: a page at most.
    expect(termBytes("x", { rows: 1, bytes: 2000, by: "" })).toBe(4096);
    expect(termBytes("x", { rows: 1, bytes: 1200, by: "" })).toBe(4096);
    expect(["model_spend", "run_grants", "connections"]
      .filter((table) => !withoutRowid().has(table))).toEqual([]);
    expect(withoutRowid().has("egress_reservations")).toBe(false);
    expect(withoutRowid('"CREATE TABLE a (x) WITHOUT ROWID", "CREATE TABLE b (x)", ' +
                        '"ALTER TABLE a RENAME TO c"')).toEqual(new Set(["c"]));
  });

  it("holds a grant's connectors to every live connection's id", () => {
    // Distinct connection ids of the owner's, so at most its live connections, as JSON.
    const every = Array.from({ length: CONNECTION_LIMITS.maxConnections },
                             (_, at) => `c${at.toString(16).padStart(24, "0")}`);
    expect(JSON.stringify(every).length).toBeLessThanOrEqual(FROZEN.RUN_CONNECTORS_CHARS);
  });

  it("counts the bounds the sources hold", () => {
    expect([FROZEN.MAX_INTENT_CHUNKS, FROZEN.CHUNK_BYTES, constant("files", "KEEP_CEILING")])
      .toEqual([10_000, 4 * 1024 ** 2, 1000]);
    expect([FROZEN.SPEND_KEPT, FROZEN.MODELS_JSON_MAX, FROZEN.CONNECTION_BLOB_MAX])
      .toEqual([500, 655_360, 65_536]);
    expect([SCOPE_FIELD, CLIENT_NAME, SOURCE_REF_CHARS, REASON_CHARS, AGENT_NAME_CHARS])
      .toEqual([512, 80, 512, 200, 80]);
    expect([FROZEN.PLACE_BYTES, ROOM_CHARS, CMID_CHARS, PROPOSAL_ID_CHARS])
      .toEqual([2048, 128, 128, 128]);
    expect(TERMS["file_intents"]).toMatchObject({
      rows: MAX_OPEN_INTENTS, bytes: 256 + 64 + 2 * 640_000 });
    expect(TERMS["model_spend"]!.rows).toBe(500);
    expect(TERMS["wake_callbacks"]!.rows).toBe(LEDGER_LIMITS.maxAgents * 16);
    // Its connection's id, version and kid, and its blob, four bytes a character.
    expect(TERMS["connection_secrets"]!.bytes).toBe(256 + 25 + 9 + 32 + 4 * 65_536);
    // In bytes: its name, four a character, its models, its egress scope and its fifteen
    // other columns at their checks' widest (nine numbers, its id, source, provider, kind,
    // status and a refresh's lease).
    expect(TERMS["connections"]!.bytes).toBe(256 + 4 * 128 + 655_360 + 16_384 + 272);
    expect(TERMS["egress_reservations"]!.rows).toBe(2_000 + 500 + 16 * 1_000);
    // The path is visible ASCII, so a character is a byte (the schema's CHECK).
    expect(SCHEMA).toContain("path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND " +
                             `${FROZEN.EGRESS_PATH_MAX} AND path NOT GLOB '*[^ -~]*'), `);
    expect(TERMS["outside_clients"]!.rows * TERMS["outside_clients"]!.bytes)
      .toBe(3000 * (256 + 64 + 7 + 7 + 9 * NUMBER + 9 + 32 + 128) + 1000 * (65_536 + 80 * 4)
            + 1000 * 80 * 4);
    // The structural bounds (ADR-035): one recipient a message; history in bytes.
    expect(TERMS["ledger_recipients"]!.rows).toBe(LEDGER_LIMITS.maxMessages);
    expect(TERMS["collection_history"]).toMatchObject({ rows: 1, charged: true,
                                                         bytes: COLLECTIONS.maxHistoryCharge });
    expect(SCHEMA).toContain("message_id TEXT NOT NULL PRIMARY KEY, agent_id TEXT NOT NULL, " +
                             "seq INTEGER NOT NULL, ");
  });

  it("charges every index of the own agents' tables: the identities and the mail threads " +
     "add none", () => {
    // An identity is found by its key (its name's digest), a mail thread's conversation by
    // its key (the thread's digest), and an agent's due mail by `recipients_by_state`: no
    // index past the row's own `ROW` is made for them, so none goes uncharged.
    expect(indexesOn("native_agents")).toEqual([]);
    expect(indexesOn("conversations")).toEqual(["conversations_by_age"]);
    expect(indexesOn("ledger_recipients"))
      .toEqual(["recipients_by_seq", "recipients_by_state", "recipients_unacked"]);
    expect(indexesOn("ledger_messages")).toEqual(["messages_done"]);
    expect(SCHEMA).not.toMatch(/native_agents \([^)]*UNIQUE|agent_id TEXT NOT NULL UNIQUE/);
  });

  it("charges the change orders: the rows' index, and the history's and deletions' keys",
     () => {
    // `collection_changes` is charged by the rows' triggers; the history and the deletions are
    // keyed by their change, so neither has a change index, and a dropped index is no longer
    // counted.
    expect(indexesOn("collection_rows"))
      .toEqual(["collection_changes", "collection_creators", "collection_writers"]);
    expect([indexesOn("collection_history"), indexesOn("collection_erasures")]).toEqual([[], []]);
    expect(ownerIndexes()).not.toContain("collection_history_by_age");
    expect(ownerIndexes(`${SCHEMA}\nCREATE INDEX x ON runs (agent)\nDROP INDEX x`))
      .toEqual(ownerIndexes());
    expect(TERMS["collection_rows"]!.indexes).toHaveProperty("collection_changes", 0);
    expect(TERMS["collection_history"]!.tables)
      .toEqual(["collection_history", "collection_erasures"]);
  });

  it("reads each width a frozen bound names from that bound, so a migration that widens one " +
     "moves its cost", () => {
    expect(unmoved()).toEqual([]);
    const agents = termsFor({ frozen: { AGENT_ID_CHARS: 2 * FROZEN.AGENT_ID_CHARS } });
    expect(worstCase({ ...agents, ...RUNTIME })).toBeGreaterThan(worstCase());
    // A term that spells a frozen width as a figure is seen; a place is in its table.
    expect(unmoved((bounds) => ({ ...termsFor(bounds), conversations: TERMS["conversations"]! })))
      .toEqual(expect.arrayContaining(["AGENT_ID_CHARS: conversations",
                                       "SESSION_ID_CHARS: conversations"]));
    expect([tableOf(/^CREATE TABLE runs \(.* place TEXT /), tableOf("CREATE TRIGGER x"),
            tableOf("ALTER TABLE outside_clients ADD COLUMN agent"),
            tableOf("CREATE TABLE socket_tickets")])
      .toEqual(["runs", null, "outside_clients", "socket_tickets"]);
    // A lease's sign-ins list, frozen at `SIGNIN_LIST_CHARS`, went with migration 38: no width.
    expect(dropped("sandbox_leases")).toEqual(["signins"]);
    // A bound spelled in a table that no term can read is named, not read as nothing.
    expect(() => spelledTables({ RUNS_CEILING: [["CREATE TABLE runs", 1, (n) => `${n}`]] }))
      .toThrow("RUNS_CEILING is spelled in runs, but is no frozen bound a term reads");
  });

  it("names every column of a table a frozen bound is spelled in, at its widest", () => {
    expect(unnamed()).toEqual([]);
    // A column the term leaves out, one its table lacks, and a term that names none, each seen.
    const { seq: _, ...unseq } = TERMS["runs"]!.columns!;
    expect(unnamed({ ...TERMS, runs: { ...TERMS["runs"]!, columns: unseq },
                     devices: { ...TERMS["devices"]!, columns: { ...TERMS["devices"]!.columns,
                                                                 gone: 1 } },
                     outbox: { rows: 1, bytes: ROW, by: "figures" } }))
      .toEqual(["runs: seq is not named", "devices: gone is no column",
                "outbox: outbox names no columns"]);
    // A table covered through another term's `tables` is held to that term; one no term covers
    // is named.
    const { outbox: __, owner_keys: ___, ...others } = TERMS;
    expect(unnamed({ ...others, mail: { rows: 1, bytes: ROW, by: "figures",
                                        tables: ["outbox"] } }))
      .toEqual(["outbox: mail names no columns", "owner_keys: no term covers it"]);
    expect(LIVE_COLUMNS["sandbox_leases"]).not.toContain("signins");
  });

  it("counts Lifecycle's own rows, apart from the tables", () => {
    expect(worstCase()).toBe(worstCase(TERMS) + worstCase(RUNTIME));
  });

  it("counts every registration row, a disabled agent's among them, which the " +
     "registry refuses past", () => {
    // Every row is counted as it is made and refused past maxAgentRows; a disabled one too.
    expect(SCHEMA).toContain("CREATE TRIGGER outside_agents_added AFTER INSERT ON " +
                             "outside_agents BEGIN UPDATE ledger_usage SET agents = agents + 1, ");
    expect(source("ledger")).toContain("if (usage.agents >= LEDGER_LIMITS.maxAgentRows) {");
  });

  it("sees a bound that would pass half the limit, or a table it no longer covers", () => {
    expect(worstCase({ ...TERMS, file_manifest: { rows: 1, bytes: 5e9, by: "too much" } }))
      .toBeGreaterThan(SHARE * DATABASE_BYTES);
    expect(worstCase({ ...TERMS, model_spend: { rows: 1e7, bytes: 896, by: "too many" } }))
      .toBeGreaterThan(SHARE * DATABASE_BYTES);
    const { model_spend: _spend, ...fewer } = TERMS;
    expect(ownerTables().filter((table) => !covered(fewer).includes(table)))
      .toEqual(["model_spend"]);
    const { file_manifest: _manifest, ...unbounded } = TERMS;
    expect(ownerTables().filter((table) => !covered(unbounded).includes(table)))
      .toEqual(Object.keys(MANIFEST_TABLES).sort());
  });
});
