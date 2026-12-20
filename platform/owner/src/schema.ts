/**
 * The owner object's schema, migrated on wake: each migration written out once, as the
 * literal SQL text its first deploy ran (`migrations.json` pins each one's digest).
 *
 * `schema_version` holds one row: how many of `MIGRATIONS` this object has applied. The
 * constructor applies the rest in order inside `blockConcurrencyWhile`, each in its own
 * transaction with its version bump, so a crash mid-way leaves a whole number of migrations
 * applied. A stored version past this code's list stops the object loudly: code older than
 * its data never runs against it. A new object is born at the schema the pinned migrations
 * end at (`migrations.json` `born`, `migrate`), then applies any past them. So a migration's
 * seed is a constant, never a time or a random value: a new object's rows are the ones its
 * lock was pinned with, and time is set by code at start.
 *
 * The text is frozen, so this module imports nothing. The bounds it spells are the bounds
 * their TypeScript owners enforce too, each read from the contract's frozen bounds
 * (`contract/src/limits.ts`; three from their own modules). The frozen-bounds guard holds
 * each place the text spells one, with how many times, and each owner module's name or
 * charge it spells, equal to the constant the code reads (`guards/frozen-bounds.test.ts`),
 * so a constant changed for its own reason fails it instead of silently meaning other SQL.
 * A part the text once took from a helper (a trigger's charge, a capture trigger's image)
 * is one string, split where a trigger's statements end.
 *
 * Where a body lives is the placement rule (ADR-035): a collection row's, a history entry's
 * or a message's body of more than `PLACE_BYTES` UTF-8 bytes is never in its row. It is
 * content of the files plane, in R2, which the row names by its `content_id`; the `CHECK`s
 * hold every inline body within `PLACE_BYTES`, and the triggers of part 14 count each
 * reference on the content, so the files plane's quota, garbage collection and erasure
 * cover the placed bytes.
 */
import type { Migration } from "../../contract/src/migrate";

/**
 * The owner's admission row (`admission.ts`): one row, `admitted`, `suspended` for one or
 * both of its reasons, or `erased`, the tombstone the erasure leaves as its last step. Its
 * reasons are a sorted JSON list, empty unless suspended. The erasure makes the table again
 * in the wiped database, so it is spelled once, here.
 */
export const ADMISSION_TABLE = "CREATE TABLE owner_admission (only INTEGER PRIMARY KEY " +
  "CHECK (only = 1), state TEXT NOT NULL CHECK (state IN ('pending', 'admitted', " +
  "'suspended', 'erased')), reasons TEXT NOT NULL CHECK (reasons IN ('[]', " +
  "'[\"abuse\"]', '[\"billing\"]', '[\"abuse\",\"billing\"]')), " +
  // The owner's tier (ADR-034 decision 8), which only the platform sets (`tierSet`).
  "tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'paid')), " +
  "CHECK ((state = 'suspended') = (reasons != '[]')))";

/**
 * The owner's migrations: one baseline (squashed before the first deploy), every
 * table, index, trigger and seed row the owner's object starts with, its parts in the order
 * they were written, numbered as the sources cite them ("part 12"), then each migration
 * since, in the order it shipped.
 *
 * Append-only: a deployed migration is never edited. A new shape is a new migration at the
 * end, written as its literal SQL text like these (no constant interpolated, no helper
 * called), and pinned by the deploy (`migrations.json`); the migrations guard holds every
 * pinned one to its digest, and the append-only lock guard holds the lock itself to the base
 * branch's (`ci/guards/locks.test.ts`). A new migration that spells a bound adds
 * it to the frozen bounds and its line to the frozen-bounds guard, and every new migration
 * says how a generation from before it is brought forward (`FORWARD`).
 */
export const MIGRATIONS: readonly Migration[] = Object.freeze([
  Object.freeze([
    // Part 1: the owner this object serves, and the one revision primitive (ADR-032).
    "CREATE TABLE object_owner (only INTEGER PRIMARY KEY CHECK (only = 1), owner TEXT NOT NULL)",
    "CREATE TABLE collection_rows (" +
      "collection TEXT NOT NULL, row_id TEXT NOT NULL, revision INTEGER NOT NULL, " +
      "seq INTEGER NOT NULL, etag TEXT NOT NULL, writer TEXT NOT NULL, " +
      "private INTEGER NOT NULL CHECK (private IN (0, 1)), " +
      // The body inline, or '' with its content placed (ADR-035); its UTF-8 bytes either way.
      "body TEXT NOT NULL CHECK (length(CAST(body AS BLOB)) <= 2048), " +
      "updated_at REAL NOT NULL, " +
      // Who created the row; a takeover never changes it (a clear by writer matches it).
      "creator TEXT NOT NULL, " +
      // The owner-wide change of its latest write (`collection_clock`).
      "change INTEGER NOT NULL, " +
      "body_bytes INTEGER NOT NULL, content_id TEXT, filer TEXT NOT NULL CHECK (filer = 'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), CHECK (CASE WHEN content_id IS NULL THEN body_bytes = length(CAST(body AS BLOB)) ELSE body = '' AND body_bytes > 2048 AND length(content_id) = 64 END), " +
      "PRIMARY KEY (collection, row_id), UNIQUE (collection, seq))",
    // A clear by writer matches either.
    "CREATE INDEX collection_writers ON collection_rows (collection, writer)",
    "CREATE INDEX collection_creators ON collection_rows (collection, creator)",
    // The high-water seq survives a clear, so a reader's cursor never goes back; a
    // collection left with no row gives its seq to `seq_floor` and goes, so the table holds
    // a row for each collection with rows, and no more.
    "CREATE TABLE collection_seqs (collection TEXT PRIMARY KEY, seq INTEGER NOT NULL)",
    "CREATE TABLE collection_history (" +
      "collection TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, " +
      "op TEXT NOT NULL, body_json TEXT NOT NULL CHECK (length(CAST(body_json AS BLOB)) <= 2048), at REAL NOT NULL, writer TEXT NOT NULL, " +
      // A delete's or clear's entry: its owner-wide change, and the
      // erased row's writer when the row was private, so only that writer is told.
      "change INTEGER, private_writer TEXT, " +
      "body_bytes INTEGER NOT NULL, content_id TEXT, filer TEXT NOT NULL CHECK (filer = 'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), CHECK (CASE WHEN content_id IS NULL THEN body_bytes = length(CAST(body_json AS BLOB)) ELSE body_json = '' AND body_bytes > 2048 AND length(content_id) = 64 END), " +
      "CHECK ((change IS NULL) = (op NOT IN ('delete', 'clear'))), " +
      "CHECK (private_writer IS NULL OR change IS NOT NULL), " +
      "PRIMARY KEY (collection, key, revision))",
    // The collections are bounded in what they take, laid out as SQLite lays them, whatever
    // their names: `rows_charge` is every row with its five index entries, each collection's
    // seq row and each writer's share counter, held to `maxRowsCharge` (and an outside writer
    // to its share of it); `charge` is the history's entries, pruned oldest first past
    // `maxHistoryCharge`. Each is charged by the triggers below, a record at a time as
    // `manifest.ts`'s `record` lays it out. `revision_floor` is the
    // newest revision a prune let go, so a key whose entries are all gone goes on past it and
    // never repeats a revision; `seq_floor` the newest seq of a collection that was emptied,
    // so a collection made again goes on past it and no reader's cursor goes back.
    "CREATE TABLE collection_space (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "charge INTEGER NOT NULL CHECK (charge >= 0), " +
      "rows_charge INTEGER NOT NULL CHECK (rows_charge >= 0), " +
      "revision_floor INTEGER NOT NULL, seq_floor INTEGER NOT NULL, " +
      // The newest change of a delete's or clear's entry a prune let go: a
      // reader behind it is told to read again (`changed`'s `reset`), never left unaware.
      "erasure_floor INTEGER NOT NULL)",
    "INSERT INTO collection_space VALUES (1, 0, 0, 0, 0, 0)",
    "CREATE INDEX collection_history_by_age ON collection_history (at)",
    "CREATE TRIGGER collection_history_added AFTER INSERT ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 45 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092)) + CASE WHEN NEW.change IS NULL THEN 0 ELSE (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092)) END); END",
    "CREATE TRIGGER collection_history_removed AFTER DELETE ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 45 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092)) + CASE WHEN OLD.change IS NULL THEN 0 ELSE (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092)) END); END",
    "CREATE TRIGGER collection_history_kept BEFORE UPDATE ON collection_history " +
      "BEGIN SELECT RAISE(ABORT, 'a history entry is never changed'); END",
    // Each outside writer's share of the rows' charge, and all outside writers' (`*`); only
    // the triggers write it, in the statement that changes a row, and a row at zero goes.
    "CREATE TABLE collection_usage (who TEXT PRIMARY KEY CHECK (who = '*' OR " +
      "(length(who) = 71 AND who GLOB 'client:*')), " +
      "charge INTEGER NOT NULL CHECK (charge >= 0)) WITHOUT ROWID",
    "CREATE TRIGGER collection_rows_added AFTER INSERT ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "INSERT INTO collection_usage (who, charge) SELECT who, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) FROM (SELECT '*' AS who UNION ALL SELECT NEW.filer) WHERE NEW.filer GLOB 'client:*' ON CONFLICT (who) DO UPDATE SET charge = charge + excluded.charge; END",
    "CREATE TRIGGER collection_rows_changed AFTER UPDATE ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE collection_usage SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) WHERE OLD.filer GLOB 'client:*' AND who IN ('*', OLD.filer); " +
      "UPDATE collection_space SET rows_charge = rows_charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "INSERT INTO collection_usage (who, charge) SELECT who, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) FROM (SELECT '*' AS who UNION ALL SELECT NEW.filer) WHERE NEW.filer GLOB 'client:*' ON CONFLICT (who) DO UPDATE SET charge = charge + excluded.charge; END",
    "CREATE TRIGGER collection_rows_removed AFTER DELETE ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE collection_usage SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 1 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) WHERE OLD.filer GLOB 'client:*' AND who IN ('*', OLD.filer); END",
    "CREATE TRIGGER collection_seqs_added AFTER INSERT ON collection_seqs BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_seqs_removed AFTER DELETE ON collection_seqs BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_usage_added AFTER INSERT ON collection_usage BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.who AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.who AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.who AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.who AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.who AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)); END",
    "CREATE TRIGGER collection_usage_removed AFTER DELETE ON collection_usage BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.who AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.who AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.who AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.who AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.who AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)); END",
    "CREATE TRIGGER collection_usage_emptied AFTER UPDATE OF charge ON collection_usage " +
      "WHEN NEW.charge = 0 BEGIN DELETE FROM collection_usage WHERE who = NEW.who; END",
    // The owner-wide change order: every write, delete and clear takes
    // the clock's next change for its row or its erase entry, so one cursor covers many
    // collections. It only ever rises.
    "CREATE TABLE collection_clock (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "change INTEGER NOT NULL CHECK (change >= 0))",
    "INSERT INTO collection_clock VALUES (1, 0)",
    "CREATE TRIGGER collection_clock_rises BEFORE UPDATE ON collection_clock " +
      "WHEN NEW.change < OLD.change OR NEW.only != OLD.only " +
      "BEGIN SELECT RAISE(ABORT, 'the collection clock only ever rises'); END",
    "CREATE TRIGGER collection_clock_kept BEFORE DELETE ON collection_clock " +
      "BEGIN SELECT RAISE(ABORT, 'the collection clock only ever rises'); END",
    // A digest reads only what changed past its cursor.
    "CREATE INDEX collection_changes ON collection_rows (change)",
    "CREATE INDEX collection_erasures ON collection_history (change) WHERE change IS NOT NULL",
    // Part 2: the message ledger, its bodies, and the wake limits (ledger.ts).
    // The object is its owner, so no row carries an owner column. Every bound the ledger
    // keeps is a counter that only the triggers below write, inside the statement that
    // changes the rows it counts, and every query a door or a lane runs has an index, so
    // nothing scans the whole store.
    "CREATE TABLE outside_agents (" +
      "agent_id TEXT PRIMARY KEY, command_center_id TEXT NOT NULL, " +
      "outside_client TEXT NOT NULL, outside_family TEXT NOT NULL, " +
      "source TEXT NOT NULL CHECK (source IN ('api_key', 'mcp')), source_ref TEXT NOT NULL, " +
      "display_name TEXT NOT NULL, delivery_method TEXT NOT NULL " +
      "CHECK (delivery_method IN ('mcp_event', 'routine_fire', 'webhook', 'a2a', 'pull')), " +
      "recipe_id TEXT, revision INTEGER NOT NULL, disabled_reason TEXT, " +
      "created_at REAL NOT NULL, " +
      // The owner's own settings: set only by the owner's wake-limits setter, never by
      // a registration, and off by default (`WAKE_DEFAULTS`): no hourly cap, no batch window.
      "max_wakes_per_hour INTEGER " +
      "CHECK (max_wakes_per_hour IS NULL OR max_wakes_per_hour >= 1), " +
      "batch_window_s INTEGER NOT NULL DEFAULT 0 CHECK (batch_window_s >= 0), " +
      // The hourly cap's one counter: GCRA's theoretical arrival time,
      // in seconds; null until a capped agent is first woken.
      "wake_tat REAL, " +
      // Messages this agent sent that the owner has not acked yet: its share of the owner's
      // mailbox.
      "unacked_to_owner INTEGER NOT NULL DEFAULT 0 CHECK (unacked_to_owner >= 0), " +
      "UNIQUE (command_center_id, outside_client, outside_family))",
    "CREATE INDEX outside_identities ON outside_agents (outside_client, outside_family)",
    // The enabled agents by delivery method: who a board or room change rings.
    "CREATE INDEX outside_ringing ON outside_agents (delivery_method) " +
      "WHERE disabled_reason IS NULL",
    // A registration's id, universe and client never change: its client's grant row counts
    // it (`outside_clients.agents`, moved only on insert and delete), and its universe is
    // where a scoped stamp acts.
    "CREATE TRIGGER outside_agents_stamped BEFORE UPDATE OF agent_id, command_center_id, " +
      "outside_client ON outside_agents WHEN NEW.agent_id IS NOT OLD.agent_id " +
      "OR NEW.command_center_id IS NOT OLD.command_center_id " +
      "OR NEW.outside_client IS NOT OLD.outside_client BEGIN " +
      "SELECT RAISE(ABORT, 'a registration never changes its id, universe or client'); END",
    // AUTOINCREMENT: a seq is never reused once its message is evicted, so no cursor
    // ever points at a different message.
    "CREATE TABLE ledger_messages (" +
      "seq INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT NOT NULL UNIQUE, " +
      "command_center_id TEXT NOT NULL, room_id TEXT NOT NULL, " +
      "sender_kind TEXT NOT NULL CHECK (sender_kind IN ('owner', 'native', 'outside')), " +
      "sender_id TEXT NOT NULL, client_message_id TEXT NOT NULL, body_sha256 TEXT NOT NULL, " +
      "parent_id TEXT, chain_root TEXT NOT NULL, chain_depth INTEGER NOT NULL, " +
      "created_at REAL NOT NULL, " +
      // The body's size as counted, and how many of its recipient rows still hold it.
      "body_bytes INTEGER NOT NULL, unacked INTEGER NOT NULL DEFAULT 0 CHECK (unacked >= 0), " +
      // The outside client's authority the mail was sent under (its client, family, grant
      // generation and sign-in, as JSON), or none for the owner's own: what bounds the run
      // a mail to one of the owner's own agents starts (`ledger.ts`, migration 13).
      "authority TEXT CHECK (authority IS NULL OR (length(authority) <= 240 " +
      "AND authority NOT GLOB '*[^ -~]*')), " +
      // Whether a person sent it (the owner's own call): a run it starts is attended. A
      // run's mail and a client's are not.
      "attended INTEGER NOT NULL DEFAULT 0 CHECK (attended IN (0, 1)), " +
      // The bytes its rows take as export lines, its body's included:
      // what it takes in an archive segment, and what the one number counts it at.
      "line_bytes INTEGER NOT NULL CHECK (line_bytes >= body_bytes), " +
      "UNIQUE (sender_id, client_message_id))",
    // The messages no recipient holds, oldest first: what eviction takes.
    "CREATE INDEX messages_done ON ledger_messages (seq) WHERE unacked = 0",
    // A recipient row carries its message's seq, so a reader's mail is an index range.
    // `unacked` is 1 until the reader acks past it, or its agent is disabled (released).
    // A message has one recipient (a room is one agent's dm), and the key holds it to
    // one: the recipients are bounded by their own count, the messages'.
    "CREATE TABLE ledger_recipients (" +
      "message_id TEXT NOT NULL PRIMARY KEY, agent_id TEXT NOT NULL, seq INTEGER NOT NULL, " +
      "state TEXT NOT NULL CHECK (state IN ('queued', 'held_cap', 'woken', 'read', " +
      "'replied', 'failed', 'unknown')), changed_at REAL NOT NULL, " +
      "unacked INTEGER NOT NULL DEFAULT 1 CHECK (unacked IN (0, 1)))",
    "CREATE INDEX recipients_by_seq ON ledger_recipients (agent_id, seq)",
    "CREATE INDEX recipients_unacked ON ledger_recipients (agent_id, seq) WHERE unacked = 1",
    "CREATE INDEX recipients_by_state ON ledger_recipients (agent_id, state)",
    "CREATE TABLE ledger_receipts (" +
      "seq INTEGER PRIMARY KEY AUTOINCREMENT, agent_id TEXT NOT NULL, kind TEXT NOT NULL " +
      "CHECK (kind IN ('wake_sent', 'wake_accepted', 'read', 'ack', 'reply', " +
      "'rate_limited', 'failed', 'claim', 'complete')), " +
      "ref TEXT NOT NULL, at REAL NOT NULL, detail_json TEXT NOT NULL DEFAULT '{}')",
    "CREATE INDEX receipts_by_ref ON ledger_receipts (kind, ref, agent_id)",
    "CREATE INDEX receipts_by_agent ON ledger_receipts (agent_id)",
    // Each reader's ack cursor, and the mail it holds unacked: its mailbox's counters.
    "CREATE TABLE ledger_readers (" +
      "reader TEXT PRIMARY KEY, through_seq INTEGER NOT NULL DEFAULT 0, acked_at REAL, " +
      "unacked INTEGER NOT NULL DEFAULT 0 CHECK (unacked >= 0))",
    // The object's one schedule: each outside agent's wake, and each revoke of a
    // suppressed agent's callbacks, which the doorbell consumes on the `wakes` lane.
    "CREATE TABLE ledger_wakes (" +
      "wake_id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, " +
      "state TEXT NOT NULL " +
      "CHECK (state IN ('pending', 'sending', 'sent', 'unknown', 'rate_limited', 'failed', " +
      "'suppressed')), due REAL NOT NULL, claim_id TEXT, " +
      "attempts INTEGER NOT NULL DEFAULT 0, " +
      // The durable may-have-sent mark: set before a byte leaves.
      "marked INTEGER NOT NULL DEFAULT 0 CHECK (marked IN (0, 1)), through_seq INTEGER, " +
      // What a wake says changed (`wake-kinds.ts`): bits for mail 1, rooms 2 and
      // board 4, and the owner-wide change cursor its rooms and board changes are after.
      // `created_at` is the first change's own time, the event's timestamp.
      "changes INTEGER NOT NULL CHECK (changes BETWEEN 1 AND 7), " +
      "after INTEGER NOT NULL CHECK (after >= 0), " +
      // Moves each time a change folds in, so each subscription is owed the wake again.
      "fold INTEGER NOT NULL DEFAULT 0 CHECK (fold >= 0), " +
      "receipt_json TEXT, created_at REAL NOT NULL, settled_at REAL)",
    "CREATE UNIQUE INDEX one_open_wake ON ledger_wakes (agent_id) " +
      "WHERE state IN ('pending', 'rate_limited')",
    "CREATE INDEX wakes_by_agent ON ledger_wakes (agent_id)",
    // The open rows by due time (what the claim pass reads), and the claims being sent by
    // lease (what the recover pass reads): each pass its own index.
    "CREATE INDEX wakes_open ON ledger_wakes (due) WHERE state IN ('pending', 'rate_limited')",
    "CREATE INDEX wakes_sending ON ledger_wakes (due) WHERE state = 'sending'",
    "CREATE INDEX wakes_settled ON ledger_wakes (settled_at) WHERE settled_at IS NOT NULL",
    // The doorbell's subscriptions (MCP Events): each an enabled ringing agent's,
    // stored by its client's verified `events/subscribe` or by the owner's pasted token,
    // keyed by the id the server derives (principal, callback URL, event, arguments). The
    // secret and the URL are only inside `blob`, which the gateway sealed and alone opens;
    // `previous_*` is the secret a refresh replaced, signing beside the new one until
    // `previous_until`. `rung` is the wake (`<wake_id>.<fold>`) it was last sent, marked
    // before the byte and cleared by a 429, and `status` its last answer, both its own, so a
    // retry rings only the subscriptions still owed. Every row goes in the transaction that
    // disables, moves, deletes or revokes its agent, and is only an enabled agent's. At most
    // `SUBSCRIPTIONS_PER_AGENT` an agent (a technical ceiling, each enabled agent's share in
    // the owner-bound guard), the next refused `subscription_limit`.
    "CREATE TABLE wake_callbacks (" +
      "subscription_id TEXT PRIMARY KEY CHECK (length(subscription_id) = 36 " +
      "AND subscription_id GLOB 'sub_*' AND substr(subscription_id, 5) NOT GLOB '*[^0-9a-f]*'), " +
      "agent_id TEXT NOT NULL, " +
      "principal TEXT NOT NULL CHECK (principal = 'owner' OR (length(principal) = 64 " +
      "AND principal NOT GLOB '*[^0-9a-f]*')), " +
      "kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 64 AND kind NOT GLOB '*[^a-z0-9_]*'), " +
      "board INTEGER NOT NULL CHECK (board IN (0, 1)), " +
      "rooms TEXT NOT NULL CHECK (json_valid(rooms) AND length(rooms) <= 1024), " +
      // Sealed and encoded by the gateway (base64url): visible ASCII, a byte a character.
      "blob TEXT NOT NULL CHECK (length(blob) BETWEEN 1 AND 8192 " +
      "AND blob NOT GLOB '*[^!-~]*'), " +
      "kid TEXT NOT NULL CHECK (length(kid) BETWEEN 1 AND 32), " +
      "version INTEGER NOT NULL CHECK (version >= 1), " +
      "previous_blob TEXT CHECK (length(previous_blob) <= 8192 " +
      "AND previous_blob NOT GLOB '*[^!-~]*'), " +
      "previous_version INTEGER, previous_until REAL, " +
      "rung TEXT CHECK (length(rung) BETWEEN 1 AND 64), " +
      "status INTEGER CHECK (status BETWEEN 100 AND 599), " +
      "expires_at REAL, created_at REAL NOT NULL, refreshed_at REAL NOT NULL, " +
      "CHECK ((previous_blob IS NULL) = (previous_version IS NULL) " +
      "AND (previous_blob IS NULL) = (previous_until IS NULL))) WITHOUT ROWID",
    "CREATE INDEX wake_callbacks_by_agent ON wake_callbacks (agent_id)",
    // A refresh (the same id) is an update, never counted again.
    "CREATE TRIGGER wake_callbacks_full BEFORE INSERT ON wake_callbacks " +
      "WHEN NOT EXISTS (SELECT 1 FROM wake_callbacks WHERE subscription_id = " +
      "NEW.subscription_id) AND (SELECT COUNT(*) FROM wake_callbacks INDEXED BY " +
      "wake_callbacks_by_agent WHERE agent_id = NEW.agent_id) >= 16 " +
      "BEGIN SELECT RAISE(ABORT, 'subscription_limit: 16 doorbell " +
      "subscriptions an agent; end one first'); END",
    "CREATE TRIGGER wake_callbacks_enabled BEFORE INSERT ON wake_callbacks " +
      "WHEN NOT EXISTS (SELECT 1 FROM outside_agents WHERE agent_id = NEW.agent_id " +
      "AND disabled_reason IS NULL) BEGIN SELECT RAISE(ABORT, " +
      "'a doorbell subscription is an enabled agent''s'); END",
    // A message's body, inline or placed past `PLACE_BYTES` (ADR-035); its bytes are its
    // message's `body_bytes`.
    "CREATE TABLE message_bodies (" +
      "message_id TEXT PRIMARY KEY, room_id TEXT NOT NULL, " +
      "body TEXT NOT NULL CHECK (length(CAST(body AS BLOB)) <= 2048), " +
      "created_at REAL NOT NULL, body_bytes INTEGER NOT NULL CHECK (body_bytes >= 1), " +
      // Its message's lines' bytes past the body (`line_bytes` less `body_bytes`), counted in
      // the one number with the body, in the writer's files scope.
      "content_id TEXT, filer TEXT NOT NULL CHECK (filer = 'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), meta_bytes INTEGER NOT NULL CHECK (meta_bytes >= 0), " +
      "CHECK (CASE WHEN content_id IS NULL THEN body_bytes = length(CAST(body AS BLOB)) ELSE body = '' AND body_bytes > 2048 AND length(content_id) = 64 END))",
    // The owner-wide counters the ledger's bounds read.
    "CREATE TABLE ledger_usage (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "agents INTEGER NOT NULL, enabled_agents INTEGER NOT NULL, messages INTEGER NOT NULL, " +
      "settled_wakes INTEGER NOT NULL, " +
      // Messages some recipient still holds, the acked ones' lines' bytes (what the archive
      // lane may move), and the last seq given, which a message's id carries.
      "unacked INTEGER NOT NULL DEFAULT 0 CHECK (unacked >= 0), " +
      "acked_bytes INTEGER NOT NULL DEFAULT 0 CHECK (acked_bytes >= 0), " +
      "last_seq INTEGER NOT NULL DEFAULT 0, " +
      // Whether the archive's last move was refused for the storage figure (a post at the
      // hot ceiling is then `storage_full`, never a busy that cannot clear).
      "archive_blocked INTEGER NOT NULL DEFAULT 0 CHECK (archive_blocked IN (0, 1)), " +
      // The archive lane's passes begun and not ended well, and the last one's error (null
      // when it stopped before it could say, as an isolate killed for memory does): counted
      // as a pass begins, so the owner is told after three however they ended.
      "archive_fails INTEGER NOT NULL DEFAULT 0 CHECK (archive_fails >= 0), " +
      "archive_error TEXT CHECK (archive_error IS NULL OR length(archive_error) <= 200))",
    "INSERT INTO ledger_usage (only, agents, enabled_agents, messages, settled_wakes) " +
      "VALUES (1, 0, 0, 0, 0)",
    "CREATE TRIGGER outside_agents_added AFTER INSERT ON outside_agents BEGIN " +
      "UPDATE ledger_usage SET agents = agents + 1, " +
      "enabled_agents = enabled_agents + (NEW.disabled_reason IS NULL); END",
    "CREATE TRIGGER outside_agents_enabled AFTER UPDATE OF disabled_reason ON outside_agents " +
      "WHEN (OLD.disabled_reason IS NULL) != (NEW.disabled_reason IS NULL) BEGIN " +
      "UPDATE ledger_usage SET enabled_agents = enabled_agents + " +
      "CASE WHEN NEW.disabled_reason IS NULL THEN 1 ELSE -1 END; END",
    "CREATE TRIGGER outside_agents_removed AFTER DELETE ON outside_agents BEGIN " +
      "UPDATE ledger_usage SET agents = agents - 1, " +
      "enabled_agents = enabled_agents - (OLD.disabled_reason IS NULL); END",
    "CREATE TRIGGER ledger_messages_added AFTER INSERT ON ledger_messages BEGIN " +
      "UPDATE ledger_usage SET messages = messages + 1, unacked = unacked + (NEW.unacked > 0), " +
      "acked_bytes = acked_bytes + CASE WHEN NEW.unacked = 0 THEN NEW.line_bytes ELSE 0 END; " +
      "END",
    "CREATE TRIGGER ledger_messages_removed AFTER DELETE ON ledger_messages BEGIN " +
      "UPDATE ledger_usage SET messages = messages - 1, unacked = unacked - (OLD.unacked > 0), " +
      "acked_bytes = acked_bytes - CASE WHEN OLD.unacked = 0 THEN OLD.line_bytes ELSE 0 END; " +
      "END",
    "CREATE TRIGGER ledger_messages_held AFTER UPDATE OF unacked ON ledger_messages " +
      "WHEN (OLD.unacked = 0) != (NEW.unacked = 0) BEGIN UPDATE ledger_usage SET " +
      "unacked = unacked + CASE WHEN NEW.unacked = 0 THEN -1 ELSE 1 END, " +
      "acked_bytes = acked_bytes + CASE WHEN NEW.unacked = 0 THEN NEW.line_bytes " +
      "ELSE -NEW.line_bytes END; END",
    // A recipient row holds its message until it is acked or released: the message's
    // `unacked` and the reader's mailbox counters move with it. Its bytes are read from
    // its message, so a recipient row goes before its message (a NULL fails loudly).
    "CREATE TRIGGER ledger_recipient_added AFTER INSERT ON ledger_recipients " +
      "WHEN NEW.unacked = 1 BEGIN " +
      "UPDATE ledger_messages SET unacked = unacked + 1 WHERE message_id = NEW.message_id; " +
      "INSERT INTO ledger_readers (reader, unacked) VALUES (NEW.agent_id, 1) " +
      "ON CONFLICT (reader) DO UPDATE SET unacked = unacked + 1; END",
    "CREATE TRIGGER ledger_recipient_held BEFORE UPDATE OF unacked ON ledger_recipients " +
      "WHEN OLD.unacked = 0 AND NEW.unacked = 1 BEGIN " +
      "SELECT RAISE(ABORT, 'an acked recipient never holds its message again'); END",
    "CREATE TRIGGER ledger_recipient_released AFTER UPDATE OF unacked ON ledger_recipients " +
      "WHEN OLD.unacked = 1 AND NEW.unacked = 0 BEGIN " +
      "UPDATE ledger_messages SET unacked = unacked - 1 WHERE message_id = NEW.message_id; " +
      "UPDATE ledger_readers SET unacked = unacked - 1 WHERE reader = NEW.agent_id; END",
    "CREATE TRIGGER ledger_recipient_removed AFTER DELETE ON ledger_recipients " +
      "WHEN OLD.unacked = 1 BEGIN " +
      "UPDATE ledger_readers SET unacked = unacked - 1 WHERE reader = OLD.agent_id; " +
      "UPDATE ledger_messages SET unacked = unacked - 1 WHERE message_id = OLD.message_id; END",
    // An outside agent's message in its own dm room goes to the owner; while any recipient
    // holds it, it counts against its sender's share of the owner's mailbox. Its mail in a
    // room with one of the owner's own agents goes to that agent, and counts in its mailbox.
    "CREATE TRIGGER ledger_outside_held AFTER UPDATE OF unacked ON ledger_messages " +
      "WHEN NEW.sender_kind = 'outside' AND NEW.room_id = 'dm:' || NEW.sender_id " +
      "AND (OLD.unacked = 0) != (NEW.unacked = 0) BEGIN " +
      "UPDATE outside_agents SET " +
      "unacked_to_owner = unacked_to_owner + CASE WHEN NEW.unacked = 0 THEN -1 ELSE 1 END " +
      "WHERE agent_id = NEW.sender_id; END",
    "CREATE TRIGGER ledger_outside_removed AFTER DELETE ON ledger_messages " +
      "WHEN OLD.sender_kind = 'outside' AND OLD.room_id = 'dm:' || OLD.sender_id " +
      "AND OLD.unacked > 0 BEGIN " +
      "UPDATE outside_agents SET unacked_to_owner = unacked_to_owner - 1 " +
      "WHERE agent_id = OLD.sender_id; END",
    "CREATE TRIGGER ledger_wakes_added AFTER INSERT ON ledger_wakes " +
      "WHEN NEW.settled_at IS NOT NULL BEGIN " +
      "UPDATE ledger_usage SET settled_wakes = settled_wakes + 1; END",
    "CREATE TRIGGER ledger_wakes_settled AFTER UPDATE OF settled_at ON ledger_wakes " +
      "WHEN (OLD.settled_at IS NULL) != (NEW.settled_at IS NULL) BEGIN " +
      "UPDATE ledger_usage SET settled_wakes = settled_wakes + " +
      "CASE WHEN NEW.settled_at IS NULL THEN -1 ELSE 1 END; END",
    "CREATE TRIGGER ledger_wakes_removed AFTER DELETE ON ledger_wakes " +
      "WHEN OLD.settled_at IS NOT NULL BEGIN " +
      "UPDATE ledger_usage SET settled_wakes = settled_wakes - 1; END",
    // Part 3: owner policy, outside-client grants and the owner's protected sessions:
    // policy.ts, grants.ts, sessions.ts. Each bound reads `policy_usage`,
    // which only the triggers below write, and every query has an index.
    // A session row holds the hash of the cookie the object minted, never the cookie.
    "CREATE TABLE owner_sessions (" +
      "session_hash TEXT PRIMARY KEY CHECK (length(session_hash) = 64), " +
      "created_at REAL NOT NULL, expires_at REAL NOT NULL)",
    "CREATE INDEX sessions_by_expiry ON owner_sessions (expires_at)",
    // The owner's one policy document, its digest, and a generation every change bumps.
    "CREATE TABLE owner_policy (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "generation INTEGER NOT NULL CHECK (generation >= 1), digest TEXT NOT NULL, " +
      "document TEXT NOT NULL, " +
      // The egress generation (part 11), moved only by a write that changes the egress table.
      "egress_generation INTEGER NOT NULL DEFAULT 1 CHECK (egress_generation >= 1))",
    "INSERT INTO owner_policy VALUES (1, 1, 'sha256:b8a7d8f3763ebeadaace95e5a634ffa3954f88b9a75061b061e21e65222d151c', '{\"egress\":{\"destinations\":[],\"mode\":\"open\"},\"entries\":[],\"spend\":{\"ask_above\":null,\"daily\":null,\"monthly\":null,\"source_ceilings\":{},\"transaction\":null}}', " +
      "1)",
    // Append-only. Each bucket is kept and listed apart, so neither an agent's proposals
    // nor a stranger's refusals can push the owner's own changes out.
    "CREATE TABLE policy_receipts (seq INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "bucket TEXT NOT NULL CHECK (bucket IN ('owner', 'agent', 'refusal')), " +
      "kind TEXT NOT NULL CHECK (kind IN ('write', 'wake_limits', 'outside_grant', " +
      "'proposal', 'refusal')), at REAL NOT NULL, session_id TEXT, old_digest TEXT, " +
      "new_digest TEXT, request_digest TEXT, generation INTEGER NOT NULL, rule TEXT, " +
      "decision TEXT, outcome TEXT, " +
      "CHECK ((kind = 'proposal') = (bucket = 'agent') " +
      "AND (kind = 'refusal') = (bucket = 'refusal')))",
    "CREATE INDEX policy_receipts_by_bucket ON policy_receipts (bucket, seq)",
    "CREATE TRIGGER policy_receipts_kept BEFORE UPDATE ON policy_receipts " +
      "BEGIN SELECT RAISE(ABORT, 'a policy receipt is never changed'); END",
    // `proposer` is who filed it: `owner`, or the outside client's id, whose pending
    // proposals are held to a share of the set (`proposal_shares`).
    "CREATE TABLE policy_proposals (request_id TEXT PRIMARY KEY, digest TEXT NOT NULL, " +
      "document TEXT NOT NULL, at REAL NOT NULL, applied_at REAL, proposer TEXT NOT NULL)",
    "CREATE INDEX proposals_by_age ON policy_proposals (at)",
    "CREATE INDEX proposals_applied ON policy_proposals (applied_at) " +
      "WHERE applied_at IS NOT NULL",
    "CREATE TABLE proposal_shares (proposer TEXT PRIMARY KEY, " +
      "pending INTEGER NOT NULL CHECK (pending >= 0))",
    // One row per verified outside client. A row an agent holds (`agents`, kept by the
    // triggers on `outside_agents` below) or stamped work holds (`held`: open scheduled
    // work and pending agent registrations, kept by their triggers) is never deleted: it
    // is what that work is rechecked against. A row the owner set (`owner_set`: a grant
    // change or a revoke) is kept while the grant stands; a revoked one may go only by an
    // act the module makes (an API key the directory deleted, or the owner's own forget in
    // its session), and an MCP revoke's time then becomes the owner-wide fence
    // (`grant_fences`), so no credential signed in before it is ever admitted again. Any
    // other row is exactly what the client's next verified call would record again
    // (`full`, generation 1, never revoked), so it is free: the oldest free rows make room
    // for new clients.
    "CREATE TABLE outside_clients (" +
      "client TEXT PRIMARY KEY CHECK (length(client) = 64), " +
      "source TEXT NOT NULL CHECK (source IN ('mcp', 'api_key')), " +
      "mode TEXT NOT NULL CHECK (mode IN ('full', 'scoped', 'revoked')), " +
      // A grant's scopes are counted in bytes (`GRANT_LIMITS.maxScopesBytes`, which the
      // owner-bound guard holds equal), not as so many scopes of so many characters each.
      "scopes TEXT NOT NULL CHECK (length(CAST(scopes AS BLOB)) <= 65536), " +
      "generation INTEGER NOT NULL CHECK (generation >= 1), " +
      "revoked_at REAL, name TEXT NOT NULL, first_seen REAL NOT NULL, " +
      "last_seen REAL NOT NULL, " +
      "owner_set INTEGER NOT NULL DEFAULT 0 CHECK (owner_set IN (0, 1)), " +
      "agents INTEGER NOT NULL DEFAULT 0 CHECK (agents >= 0), " +
      "held INTEGER NOT NULL DEFAULT 0 CHECK (held >= 0), " +
      // The tool profile it is served (`contract/profiles.json`).
      "profile TEXT NOT NULL DEFAULT 'custom' CHECK (profile IN ('directory', 'custom')), " +
      // A grant's revision apart from its authority (part 9): the owner's concurrency token,
      // moved by every set and revoke and named by the owner's set; `generation` moves only
      // when the grant's mode or scopes do, and is what every stamp is checked against, so a
      // rename keeps the client's stamps. A free row is never set, so it stays at 1.
      "revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1), " +
      "CHECK (owner_set = 1 OR (source = 'mcp' AND mode = 'full' AND generation = 1 " +
      "AND revoked_at IS NULL AND scopes = '[]' AND name = '' AND profile = 'custom')))",
    "CREATE INDEX outside_clients_listed ON outside_clients (first_seen, client)",
    "CREATE INDEX outside_clients_free ON outside_clients (last_seen) " +
      "WHERE owner_set = 0 AND agents = 0 AND held = 0",
    "CREATE TRIGGER outside_clients_kept BEFORE DELETE ON outside_clients " +
      "WHEN OLD.agents > 0 OR OLD.held > 0 OR (OLD.owner_set = 1 AND OLD.mode != 'revoked') " +
      "BEGIN SELECT RAISE(ABORT, 'an outside client grant the owner set or an agent holds is " +
      "never deleted while it stands or holds'); END",
    // The latest MCP revoke ever forgotten: an MCP client with no row is admitted only
    // from a sign-in after it. Every path that drops a revoked MCP row moves it, and it
    // only ever rises: lowering it, or dropping its row, is refused.
    "CREATE TABLE grant_fences (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "mcp_through REAL NOT NULL CHECK (mcp_through >= 0))",
    "INSERT INTO grant_fences VALUES (1, 0)",
    "CREATE TRIGGER grant_fences_rise BEFORE UPDATE ON grant_fences " +
      "WHEN NEW.mcp_through < OLD.mcp_through OR NEW.only != OLD.only " +
      "BEGIN SELECT RAISE(ABORT, 'the revoke fence only ever rises'); END",
    "CREATE TRIGGER grant_fences_kept BEFORE DELETE ON grant_fences " +
      "BEGIN SELECT RAISE(ABORT, 'the revoke fence only ever rises'); END",
    "CREATE TRIGGER outside_clients_forgotten AFTER DELETE ON outside_clients " +
      "WHEN OLD.source = 'mcp' AND OLD.revoked_at IS NOT NULL BEGIN " +
      "UPDATE grant_fences SET mcp_through = MAX(mcp_through, OLD.revoked_at); END",
    "CREATE TABLE policy_usage (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "sessions INTEGER NOT NULL, owner_clients INTEGER NOT NULL, " +
      "free_clients INTEGER NOT NULL, " +
      "pending_proposals INTEGER NOT NULL, applied_proposals INTEGER NOT NULL, " +
      "owner_receipts INTEGER NOT NULL, agent_receipts INTEGER NOT NULL, " +
      "refusal_receipts INTEGER NOT NULL, pending_cards INTEGER NOT NULL DEFAULT 0)",
    "INSERT INTO policy_usage (only, sessions, owner_clients, free_clients, " +
      "pending_proposals, applied_proposals, owner_receipts, agent_receipts, " +
      "refusal_receipts) VALUES (1, 0, 0, 0, 0, 0, 0, 0, 0)",
    // An outside client's held registration: filed through the client's
    // own verified call, so the object captured its origin, and applied by the owner in
    // its session by card id. One pending card per outside identity; it holds its client's
    // grant row and carries the authority it was filed under.
    "CREATE TABLE agent_cards (card_id TEXT PRIMARY KEY CHECK (length(card_id) = 37), " +
      "client TEXT NOT NULL CHECK (length(client) = 64), " +
      "family TEXT NOT NULL CHECK (length(family) = 64), source_ref TEXT NOT NULL, " +
      "generation INTEGER NOT NULL, authenticated_at REAL, " +
      "request TEXT NOT NULL CHECK (length(request) <= 4096), digest TEXT NOT NULL, " +
      "filed_at REAL NOT NULL, UNIQUE (client, family))",
    "CREATE INDEX agent_cards_by_age ON agent_cards (filed_at)",
    "CREATE TRIGGER owner_sessions_added AFTER INSERT ON owner_sessions BEGIN " +
      "UPDATE policy_usage SET sessions = sessions + 1; END",
    "CREATE TRIGGER owner_sessions_removed AFTER DELETE ON owner_sessions BEGIN " +
      "UPDATE policy_usage SET sessions = sessions - 1; END",
    "CREATE TRIGGER outside_clients_added AFTER INSERT ON outside_clients BEGIN " +
      "UPDATE policy_usage SET owner_clients = owner_clients + (NEW.owner_set = 1), free_clients = free_clients + (NEW.owner_set = 0 AND NEW.agents = 0 AND NEW.held = 0); END",
    "CREATE TRIGGER outside_clients_changed AFTER UPDATE OF owner_set, agents, held " +
      "ON outside_clients BEGIN " +
      "UPDATE policy_usage SET owner_clients = owner_clients - (OLD.owner_set = 1), free_clients = free_clients - (OLD.owner_set = 0 AND OLD.agents = 0 AND OLD.held = 0); " +
      "UPDATE policy_usage SET owner_clients = owner_clients + (NEW.owner_set = 1), free_clients = free_clients + (NEW.owner_set = 0 AND NEW.agents = 0 AND NEW.held = 0); END",
    "CREATE TRIGGER outside_clients_removed AFTER DELETE ON outside_clients BEGIN " +
      "UPDATE policy_usage SET owner_clients = owner_clients - (OLD.owner_set = 1), free_clients = free_clients - (OLD.owner_set = 0 AND OLD.agents = 0 AND OLD.held = 0); END",
    // A client recorded after its agents or held cards were (as a direct store change
    // could leave it) still counts them.
    "CREATE TRIGGER outside_clients_held AFTER INSERT ON outside_clients BEGIN " +
      "UPDATE outside_clients SET agents = (SELECT COUNT(*) FROM outside_agents " +
      "WHERE outside_client = NEW.client), held = (SELECT COUNT(*) FROM " +
      "agent_cards WHERE client = NEW.client) WHERE client = NEW.client; END",
    "CREATE TRIGGER outside_agents_hold AFTER INSERT ON outside_agents BEGIN " +
      "UPDATE outside_clients SET agents = agents + 1 WHERE client = NEW.outside_client; END",
    "CREATE TRIGGER outside_agents_release AFTER DELETE ON outside_agents BEGIN " +
      "UPDATE outside_clients SET agents = agents - 1 WHERE client = OLD.outside_client; END",
    "CREATE TRIGGER policy_proposals_added AFTER INSERT ON policy_proposals BEGIN " +
      "UPDATE policy_usage SET pending_proposals = pending_proposals + " +
      "(NEW.applied_at IS NULL), applied_proposals = applied_proposals + " +
      "(NEW.applied_at IS NOT NULL); " +
      "INSERT INTO proposal_shares (proposer, pending) SELECT NEW.proposer, 1 WHERE NEW.applied_at IS NULL ON CONFLICT (proposer) DO UPDATE SET pending = pending + 1; END",
    "CREATE TRIGGER policy_proposals_applied AFTER UPDATE OF applied_at ON policy_proposals " +
      "WHEN (OLD.applied_at IS NULL) != (NEW.applied_at IS NULL) BEGIN " +
      "UPDATE policy_usage SET " +
      "pending_proposals = pending_proposals + CASE WHEN NEW.applied_at IS NULL " +
      "THEN 1 ELSE -1 END, applied_proposals = applied_proposals + " +
      "CASE WHEN NEW.applied_at IS NULL THEN -1 ELSE 1 END; " +
      "UPDATE proposal_shares SET pending = pending - 1 WHERE proposer = OLD.proposer AND OLD.applied_at IS NULL; " +
      "INSERT INTO proposal_shares (proposer, pending) SELECT NEW.proposer, 1 WHERE NEW.applied_at IS NULL ON CONFLICT (proposer) DO UPDATE SET pending = pending + 1; END",
    "CREATE TRIGGER policy_proposals_removed AFTER DELETE ON policy_proposals BEGIN " +
      "UPDATE policy_usage SET pending_proposals = pending_proposals - " +
      "(OLD.applied_at IS NULL), applied_proposals = applied_proposals - " +
      "(OLD.applied_at IS NOT NULL); " +
      "UPDATE proposal_shares SET pending = pending - 1 WHERE proposer = OLD.proposer AND OLD.applied_at IS NULL; END",
    "CREATE TRIGGER agent_cards_added AFTER INSERT ON agent_cards BEGIN " +
      "UPDATE policy_usage SET pending_cards = pending_cards + 1; " +
      "UPDATE outside_clients SET held = held + 1 WHERE client = NEW.client; END",
    "CREATE TRIGGER agent_cards_removed AFTER DELETE ON agent_cards BEGIN " +
      "UPDATE policy_usage SET pending_cards = pending_cards - 1; " +
      "UPDATE outside_clients SET held = held - 1 WHERE client = OLD.client; END",
    "CREATE TRIGGER agent_cards_kept BEFORE UPDATE ON agent_cards " +
      "BEGIN SELECT RAISE(ABORT, 'a held registration never changes'); END",
    "CREATE TRIGGER proposal_shares_emptied AFTER UPDATE ON proposal_shares " +
      "WHEN NEW.pending = 0 BEGIN DELETE FROM proposal_shares WHERE proposer = NEW.proposer; END",
    "CREATE TRIGGER policy_receipts_added AFTER INSERT ON policy_receipts BEGIN " +
      "UPDATE policy_usage SET owner_receipts = owner_receipts + (NEW.bucket = 'owner'), " +
      "agent_receipts = agent_receipts + (NEW.bucket = 'agent'), " +
      "refusal_receipts = refusal_receipts + (NEW.bucket = 'refusal'); END",
    "CREATE TRIGGER policy_receipts_removed AFTER DELETE ON policy_receipts BEGIN " +
      "UPDATE policy_usage SET owner_receipts = owner_receipts - (OLD.bucket = 'owner'), " +
      "agent_receipts = agent_receipts - (OLD.bucket = 'agent'), " +
      "refusal_receipts = refusal_receipts - (OLD.bucket = 'refusal'); END",
    // Part 4: owner files (plan §6; files.ts): the manifest of paths, versions and history,
    // which chunks make which content, chunk reference counts, upload intents, quotas, the
    // change feed and the sync lease. The bytes are chunks in the files Worker's bucket.
  //
    // Every index and trigger write is a billed row written, so there are only the ones a
    // query or a bound needs. Tables keyed by text are WITHOUT ROWID (the key is the table,
    // no second index), and an entry is keyed by (parent, name), which serves a lookup, a
    // directory listing and a subtree's range alike. Measured (`rowsWritten`, triggers and
    // indexes included, under the default retention): a new small file writes 10 rows, and
    // its overwrite 10 while the path keeps fewer than `keep_versions`, 12 until it keeps
    // `keep_recent`, then 17 in the steady state (each change also moves a row between the
    // retention bands and drops the oldest); a new one-chunk file 22, its overwrite 22, 24,
    // then 35. A delete also releases the path's kept rows, two or three rows written for
    // each: 13 for a path of one version, 72 for one of 20 (78 chunked); a path made again
    // takes them back, so its first write is 44 rows after a gone path of 20 (62 chunked).
    // An entry's own content reference costs a row or two of each figure: the new content's
    // reference, and on an overwrite the old one's release.
  //
    // Counters only triggers write: `file_space`'s entries, history rows, chunk bytes
    // (chunks uploading or live), inline bytes, open intents and the chunks they hold,
    // which the bounds read; a content's `refs` (every entry and every kept history row
    // that names it, in any root: one model, so no path, history or none, can drop
    // content an entry still names) and a chunk's `refs` (contents made of it). A content
    // nothing refers to goes, with its chunk list; a chunk no content refers to and no
    // upload holds becomes garbage, deleted by housekeeping after `GC_GRACE_S` (30 days, the
    // object's point-in-time recovery; SQLite's clock: the schedule compares it with the
    // object's, and a 30-day grace does not mind which), or sooner, oldest first, once the
    // garbage passes the tier's storage (`garbage_bytes`, files.ts `run`). So content any entry or
    // kept row names is never garbage. A history row never changes but for its prune time, its
    // `released` mark and a redaction of its content.
    "CREATE TABLE file_space (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      // The owner's chunk namespace, made on first use (files.ts `ns`), and its data key,
      // wrapped: only the files Worker's keyring opens it (`files/src/datakey.ts`).
      "ns TEXT CHECK (ns IS NULL OR (length(ns) = 32 AND ns NOT GLOB '*[^0-9a-f]*')), " +
      "data_key TEXT CHECK (data_key IS NULL OR (ns IS NOT NULL AND length(data_key) <= 117 " +
      "AND data_key GLOB 'v1.*')), " +
      "seq INTEGER NOT NULL, feed_floor INTEGER NOT NULL, " +
      "entries INTEGER NOT NULL CHECK (entries >= 0), " +
      "history INTEGER NOT NULL CHECK (history >= 0), " +
      "chunk_bytes INTEGER NOT NULL CHECK (chunk_bytes >= 0), " +
      "inline_bytes INTEGER NOT NULL CHECK (inline_bytes >= 0), " +
      "intents INTEGER NOT NULL CHECK (intents >= 0), " +
      "intent_chunks INTEGER NOT NULL CHECK (intent_chunks >= 0), " +
      // The sandbox leases' fencing epoch, only rising: each lease (`sandbox_leases`,
      // migration 12, one an authority) takes the next.
      "epoch INTEGER NOT NULL CHECK (epoch >= 0), " +
      // The retention every kept row is marked by, and how far housekeeping has re-marked
      // the rows for a newer one.
      "retained_keep INTEGER NOT NULL, retained_recent INTEGER NOT NULL, " +
      "retained_days INTEGER NOT NULL, retain_cursor TEXT, " +
      // Everything the manifest takes in the object as SQLite stores it (part 7), and the
      // inline bodies of collection rows, their history and mail (part 15).
      "manifest_bytes INTEGER NOT NULL DEFAULT 0 CHECK (manifest_bytes >= 0), " +
      "body_bytes INTEGER NOT NULL DEFAULT 0 CHECK (body_bytes >= 0), " +
      // The bytes of garbage chunks in their grace: counted in no owner's storage, and held to
      // the owner's storage figure by early collection (files.ts `run`).
      "garbage_bytes INTEGER NOT NULL DEFAULT 0 CHECK (garbage_bytes >= 0))",
    // The manifest starts charged its two share rows (part 7).
    "INSERT INTO file_space VALUES (1, NULL, NULL, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 20, 30, NULL, 480, 0, 0)",
    "CREATE TRIGGER file_epoch_rises BEFORE UPDATE OF epoch ON file_space " +
      "WHEN NEW.epoch < OLD.epoch BEGIN SELECT RAISE(ABORT, 'the lease epoch only rises'); END",
    "CREATE TRIGGER file_seq_rises BEFORE UPDATE OF seq ON file_space " +
      "WHEN NEW.seq <= OLD.seq BEGIN SELECT RAISE(ABORT, 'a file version never repeats'); END",
    "CREATE TABLE file_entries (parent TEXT NOT NULL, name TEXT NOT NULL, " +
      "kind TEXT NOT NULL CHECK (kind IN ('file', 'dir')), version INTEGER NOT NULL, " +
      "content_id TEXT, size INTEGER NOT NULL CHECK (size >= 0), " +
      "mode INTEGER NOT NULL CHECK (mode IN (0, 1)), mtime_ms INTEGER NOT NULL, " +
      "writer TEXT NOT NULL, CHECK ((kind = 'file') = (content_id IS NOT NULL)), " +
      "PRIMARY KEY (parent, name)) WITHOUT ROWID",
    "CREATE TABLE file_contents (content_id TEXT PRIMARY KEY, size INTEGER NOT NULL, " +
      "inline BLOB, refs INTEGER NOT NULL DEFAULT 0 CHECK (refs >= 0), " +
      // Inline content is 4,096 bytes at most (a file's `INLINE_BYTES`); chunked content
      // is any size (a placed body's past `PLACE_BYTES`, ADR-035).
      "CHECK (inline IS NULL OR size <= 4096), " +
      "CHECK (inline IS NULL OR length(inline) = size)) WITHOUT ROWID",
    "CREATE TABLE file_content_chunks (content_id TEXT NOT NULL, idx INTEGER NOT NULL, " +
      "sha256 TEXT NOT NULL, PRIMARY KEY (content_id, idx)) WITHOUT ROWID",
    // `stored`: the files Worker accepted a put R2 verified, recorded after it resolved,
    // and nothing else; a commit refuses a chunk not stored, and garbage never stored is
    // sent again, never revived.
    "CREATE TABLE file_chunks (sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64), " +
      "size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 4194304), " +
      "state TEXT NOT NULL CHECK (state IN ('uploading', 'live', 'garbage', 'deleting')), " +
      "stored INTEGER NOT NULL CHECK (stored IN (0, 1)), " +
      "refs INTEGER NOT NULL DEFAULT 0 CHECK (refs >= 0), " +
      "holds INTEGER NOT NULL DEFAULT 0 CHECK (holds >= 0), gc_after REAL, " +
      // The scope that let it go last, which holds its garbage (part 7).
      "holder TEXT NOT NULL DEFAULT 'owner', " +
      "CHECK ((gc_after IS NOT NULL) = (state IN ('garbage', 'deleting'))), " +
      "CHECK (state != 'live' OR stored = 1)) WITHOUT ROWID",
    "CREATE INDEX file_chunks_due ON file_chunks (gc_after) WHERE gc_after IS NOT NULL",
    // An upload of one file: its size and its chunks in order (64 hex each, repeats kept).
    "CREATE TABLE file_intents (intent_id TEXT PRIMARY KEY, size INTEGER NOT NULL, " +
      "chunks TEXT NOT NULL CHECK (length(chunks) % 64 = 0), expires_at REAL NOT NULL, " +
      "writer TEXT NOT NULL DEFAULT 'system', " +
      // The chunks the upload's writer has still to send: its proof of holding their bytes.
      "pending TEXT NOT NULL DEFAULT '' CHECK (length(pending) % 64 = 0)) " +
      "WITHOUT ROWID",
    "CREATE INDEX file_intents_due ON file_intents (expires_at)",
    "CREATE TRIGGER file_intents_added AFTER INSERT ON file_intents BEGIN " +
      "UPDATE file_space SET intents = intents + 1, " +
      "intent_chunks = intent_chunks + length(NEW.chunks) / 64; END",
    "CREATE TRIGGER file_intents_removed AFTER DELETE ON file_intents BEGIN " +
      "UPDATE file_space SET intents = intents - 1, " +
      "intent_chunks = intent_chunks - length(OLD.chunks) / 64; END",
    // The version is the rowid: the feed reads a key range.
    "CREATE TABLE file_history (version INTEGER PRIMARY KEY, path TEXT NOT NULL, " +
      "op TEXT NOT NULL CHECK (op IN ('write', 'mkdir', 'delete', 'rename_from', " +
      "'rename_to', 'restore', 'conflict', 'starter')), " +
      "kind TEXT CHECK (kind IS NULL OR kind IN ('file', 'dir')), content_id TEXT, " +
      "size INTEGER NOT NULL, mode INTEGER NOT NULL, writer TEXT NOT NULL, at REAL NOT NULL, " +
      // `released`: the path is gone, so retention has let the row go (it is always due).
      // Nothing marks or reads it (files.ts `#retain`).
      "prune_after REAL, released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1)), " +
      "CHECK (released = 0 OR prune_after IS NOT NULL))",
    "CREATE INDEX file_history_paths ON file_history (path, version)",
    "CREATE INDEX file_history_due ON file_history (prune_after) WHERE prune_after IS NOT NULL",
    "CREATE INDEX file_history_released ON file_history (prune_after) WHERE released = 1",
    "CREATE TABLE file_temps (name TEXT PRIMARY KEY, expires_at REAL NOT NULL, " +
      "writer TEXT NOT NULL DEFAULT 'system') WITHOUT ROWID",
    "CREATE INDEX file_temps_due ON file_temps (expires_at)",
    "CREATE TRIGGER file_history_kept BEFORE UPDATE OF version, path, op, kind, size, mode, " +
      "writer, at ON file_history BEGIN " +
      "SELECT RAISE(ABORT, 'a file history row is never changed'); END",
    "CREATE TRIGGER file_history_redacted BEFORE UPDATE OF content_id ON file_history " +
      "WHEN NEW.content_id IS NOT NULL BEGIN " +
      "SELECT RAISE(ABORT, 'a file history row is never changed'); END",
    "CREATE TRIGGER file_contents_unreferenced AFTER UPDATE OF refs ON file_contents " +
      "WHEN NEW.refs = 0 BEGIN DELETE FROM file_contents WHERE content_id = NEW.content_id; END",
    "CREATE TRIGGER file_content_chunks_added AFTER INSERT ON file_content_chunks BEGIN " +
      "UPDATE file_chunks SET refs = refs + 1 WHERE sha256 = NEW.sha256; END",
    "CREATE TRIGGER file_content_chunks_removed AFTER DELETE ON file_content_chunks BEGIN " +
      "UPDATE file_chunks SET refs = refs - 1 WHERE sha256 = OLD.sha256; END",
    "CREATE TRIGGER file_chunks_moved AFTER UPDATE OF state ON file_chunks " +
      "WHEN (OLD.state IN ('uploading', 'live')) != (NEW.state IN ('uploading', 'live')) BEGIN " +
      "UPDATE file_space SET chunk_bytes = chunk_bytes + NEW.size * (NEW.state IN ('uploading', 'live')); " +
      "UPDATE file_space SET chunk_bytes = chunk_bytes - OLD.size * (OLD.state IN ('uploading', 'live')); END",
    "CREATE TRIGGER file_chunks_released AFTER UPDATE OF refs, holds ON file_chunks " +
      "WHEN NEW.refs = 0 AND NEW.holds = 0 AND NEW.state IN ('uploading', 'live') BEGIN " +
      "UPDATE file_chunks SET state = 'garbage', " +
      "gc_after = unixepoch('subsec') + 2592000 WHERE sha256 = NEW.sha256; END",
    // Part 5: owner notices (notices.ts): what the owner's work reports that no call fails with
    // (a connection's setup check or provider revoke that failed), the newest kept.
    "CREATE TABLE owner_notices (seq INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, " +
      "type TEXT NOT NULL CHECK (length(type) BETWEEN 1 AND 64), " +
      "detail TEXT NOT NULL CHECK (length(detail) <= 1024))",
    // Part 6: model connections and their use (gateway research §4, §7; connections.ts,
    // usage.ts). A connection's credential is a blob sealed by the gateway, which alone
    // holds the key: the object never holds a plaintext secret. Times are the object's
    // clock in seconds, but an OAuth access expiry and the refresh lease, which are epoch
    // ms as the gateway gives them. A reservation's amount is held against the owner's
    // ceilings by a counter only the triggers below write, so no ceiling ever reads a
    // receipt: `model_spend`, each source's day and month. What is reserved or unknown holds
    // its estimate, what settled holds what it used, and what was never sent or was refused
    // holds nothing. Receipts are history only, pruned without touching a counter.
    "CREATE TABLE connections (id TEXT PRIMARY KEY CHECK (length(id) = 25), " +
      "source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 64), " +
      "kind TEXT NOT NULL CHECK (kind IN ('api_key', 'oauth2')), " +
      "display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 128), " +
      "provider TEXT NOT NULL CHECK (length(provider) BETWEEN 1 AND 64), " +
      // In bytes: its ceiling's reason is records of bytes (`connections.ts`
      // `MODELS_JSON_MAX`), and a row image's width is bytes.
      "models TEXT NOT NULL DEFAULT '[]' CHECK (length(CAST(models AS BLOB)) <= 655360), " +
      "status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'revoked', 'error')), " +
      "version INTEGER NOT NULL CHECK (version >= 1), expires_at INTEGER, " +
      "lease_id TEXT, lease_until INTEGER, created_at REAL NOT NULL, pending_until REAL, " +
      "revoked_at REAL, revoke_due REAL, revoke_tries INTEGER NOT NULL DEFAULT 0, " +
      "revocable INTEGER NOT NULL CHECK (revocable IN (0, 1)), " +
      // Where its credential may be forwarded (part 11): its sealed base URL, endpoints and
      // pi-ai's metered call, no secret.
      "egress TEXT CHECK (egress IS NULL OR length(CAST(egress AS BLOB)) <= 16384), " +
      "CHECK ((status = 'pending') = (pending_until IS NOT NULL)), " +
      "CHECK (revoke_due IS NULL OR status IN ('revoked', 'error'))) WITHOUT ROWID",
    "CREATE INDEX connections_pending ON connections (pending_until) " +
      "WHERE pending_until IS NOT NULL",
    "CREATE INDEX connections_revokes ON connections (revoke_due) WHERE revoke_due IS NOT NULL",
    // One sealed blob per connection, at its current version.
    "CREATE TABLE connection_secrets (connection_id TEXT NOT NULL, " +
      "version INTEGER NOT NULL, kid TEXT NOT NULL CHECK (length(kid) BETWEEN 1 AND 32), " +
      "blob TEXT NOT NULL CHECK (length(blob) <= 65536), " +
      "PRIMARY KEY (connection_id, version)) WITHOUT ROWID",
    // A connection OAuth flow, keyed by the SHA-256 of its state; its PKCE verifier is
    // held only while it is open.
    "CREATE TABLE connection_flows (flow TEXT PRIMARY KEY CHECK (length(flow) = 64), " +
      "connection_id TEXT NOT NULL, session_id TEXT NOT NULL, verifier TEXT, " +
      "redirect_uri TEXT NOT NULL CHECK (length(redirect_uri) <= 2048), " +
      "created_at REAL NOT NULL, expires_at REAL NOT NULL, " +
      "status TEXT NOT NULL CHECK (status IN ('open', 'used', 'cancelled')), " +
      "CHECK ((status = 'open') = (verifier IS NOT NULL))) WITHOUT ROWID",
    "CREATE INDEX connection_flows_by_expiry ON connection_flows (expires_at)",
    "CREATE TABLE model_reservations (seq INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "id TEXT NOT NULL UNIQUE, run TEXT NOT NULL CHECK (length(run) <= 320), " +
      "connection_id TEXT NOT NULL, source TEXT NOT NULL CHECK (length(source) <= 64), " +
      "model TEXT NOT NULL CHECK (length(model) <= 256), " +
      "state TEXT NOT NULL CHECK (state IN ('reserved', 'dispatched', 'succeeded', " +
      "'failed', 'unknown', 'not_sent', 'refused')), rule TEXT, " +
      "max_output_tokens INTEGER NOT NULL, est_tokens INTEGER NOT NULL, " +
      "est_cost INTEGER NOT NULL, tokens INTEGER, cost INTEGER, " +
      "policy_generation INTEGER NOT NULL, day TEXT NOT NULL, month TEXT NOT NULL, " +
      "created_at REAL NOT NULL, settled_at REAL)",
    "CREATE INDEX model_reservations_open ON model_reservations (state) " +
      "WHERE state IN ('reserved', 'dispatched')",
    "CREATE TABLE model_spend (period TEXT NOT NULL, source TEXT NOT NULL, " +
      "cost INTEGER NOT NULL, PRIMARY KEY (period, source)) WITHOUT ROWID",
    "CREATE TRIGGER model_reservations_spent AFTER INSERT ON model_reservations " +
      "WHEN (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != 0 BEGIN " +
      "INSERT INTO model_spend (period, source, cost) VALUES ('d:' || NEW.day, NEW.source, (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)), ('m:' || NEW.month, NEW.source, (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) ON CONFLICT (period, source) DO UPDATE SET cost = cost + excluded.cost; END",
    "CREATE TRIGGER model_reservations_respent AFTER UPDATE OF state, cost " +
      "ON model_reservations WHEN (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.state IN ('reserved', 'dispatched', 'unknown') THEN OLD.est_cost WHEN OLD.state IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) BEGIN " +
      "INSERT INTO model_spend (period, source, cost) VALUES ('d:' || NEW.day, NEW.source, (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.state IN ('reserved', 'dispatched', 'unknown') THEN OLD.est_cost WHEN OLD.state IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)), ('m:' || NEW.month, NEW.source, (CASE WHEN NEW.state IN ('reserved', 'dispatched', 'unknown') THEN NEW.est_cost WHEN NEW.state IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.state IN ('reserved', 'dispatched', 'unknown') THEN OLD.est_cost WHEN OLD.state IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) ON CONFLICT (period, source) DO UPDATE SET cost = cost + excluded.cost; END",
    "CREATE TRIGGER model_reservations_kept BEFORE UPDATE OF seq, id, run, connection_id, " +
      "source, " +
      "model, est_tokens, est_cost, policy_generation, day, month, created_at " +
      "ON model_reservations BEGIN SELECT RAISE(ABORT, 'a reservation never changes " +
      "what it reserved'); END",
    // Part 7: the files byte quota and each outside client's share of it (files.ts, manifest.ts),
    // and the bounds on the model reservations (usage.ts). Every manifest row is charged what
    // SQLite stores it in, path bytes and overflow pages included, by triggers only, as the
    // other counters are: once to `file_space`'s `manifest_bytes`, the object's real storage;
    // and to each scope its writer counts in (`file_shares`: an outside client's own,
    // `client:<id>`, all clients' together, `*`, and the owner's own writers', `owner`). A
    // scope is charged its own entries, history rows and temporary directories, and once for
    // each content and chunk its own rows (or its open uploads) reference, counted in
    // `file_scope_contents` and `file_scope_chunks` and charged while the count is above zero,
    // deduplicated within the scope and never across scopes; a chunk no scope references is
    // garbage, charged to its `holder`, the scope that let it go last, until it is deleted or
    // revived. A share row is charged its own bytes, and a client's goes once it holds
    // nothing else; all clients' and the owner's rows are never dropped. Every reference is
    // counted before a content or chunk can go, so a credit reads the row it was charged for.
  //
    // The calls open at once and the spend counters are bounded by count (`CALLS_OPEN`,
    // `SPEND_KEPT`).
    "CREATE TABLE file_shares (who TEXT PRIMARY KEY CHECK (who IN ('*', 'owner') OR (length(who) = 71 AND who GLOB 'client:*')), " +
      "entries INTEGER NOT NULL CHECK (entries >= 0), " +
      "history INTEGER NOT NULL CHECK (history >= 0), " +
      "chunk_bytes INTEGER NOT NULL CHECK (chunk_bytes >= 0), " +
      "inline_bytes INTEGER NOT NULL CHECK (inline_bytes >= 0), " +
      "manifest_bytes INTEGER NOT NULL CHECK (manifest_bytes >= 0), " +
      // The inline bodies (collection rows, their history, mail) its writers keep in the
      // object, under `PLACE_BYTES` each: user content, held to the tier's storage too.
      "body_bytes INTEGER NOT NULL DEFAULT 0 CHECK (body_bytes >= 0)) WITHOUT ROWID",
    "CREATE TABLE file_scope_contents (scope TEXT NOT NULL, content_id TEXT NOT NULL, " +
      "refs INTEGER NOT NULL CHECK (refs >= 0), PRIMARY KEY (scope, content_id)) WITHOUT ROWID",
    "CREATE TABLE file_scope_chunks (scope TEXT NOT NULL, sha256 TEXT NOT NULL, " +
      "refs INTEGER NOT NULL CHECK (refs >= 0), PRIMARY KEY (scope, sha256)) WITHOUT ROWID",
    "INSERT INTO file_shares VALUES ('*', 0, 0, 0, 0, 240, 0), ('owner', 0, 0, 0, 0, 240, 0)",
    "CREATE TRIGGER file_shares_charged AFTER INSERT ON file_shares WHEN NEW.who NOT IN ('*', 'owner') BEGIN " +
      "UPDATE file_shares SET manifest_bytes = " +
      "manifest_bytes + 240 WHERE who IN (NEW.who, '*'); " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes + 240; END",
    "CREATE TRIGGER file_shares_emptied AFTER UPDATE ON file_shares WHEN NEW.who NOT IN ('*', 'owner') AND NEW.entries = 0 AND NEW.history = 0 " +
      "AND NEW.chunk_bytes = 0 " +
      "AND NEW.inline_bytes = 0 AND NEW.body_bytes = 0 AND NEW.manifest_bytes = 240 BEGIN " +
      "DELETE FROM file_shares WHERE who = NEW.who; END",
    "CREATE TRIGGER file_shares_credited AFTER DELETE ON file_shares WHEN OLD.who NOT IN ('*', 'owner') BEGIN " +
      "UPDATE file_shares SET manifest_bytes = " +
      "manifest_bytes - 240 WHERE who = '*'; UPDATE file_space SET " +
      "manifest_bytes = manifest_bytes - 240; END",
    "CREATE TRIGGER file_shares_kept BEFORE DELETE ON file_shares WHEN OLD.who IN ('*', 'owner') BEGIN " +
      "SELECT RAISE(ABORT, 'all clients'' and the " +
      "owner''s share rows are never dropped'); END",
    // A scope's reference: charged its own row, and the content's bytes or the chunk's
    // while it holds any; a content's chunks are its scope's too.
    "CREATE TRIGGER file_scope_contents_added AFTER INSERT ON file_scope_contents BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, (SELECT coalesce(length(c.inline), 0) FROM file_contents c WHERE c.content_id = NEW.content_id), (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (SELECT ((4096 / max(1, 3066 / ((CASE WHEN (64 + coalesce(length(c.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(c.inline), 0) + 48) ELSE 489 END) + 4)) + 4096 * (((64 + coalesce(length(c.inline), 0) + 48) - (CASE WHEN (64 + coalesce(length(c.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(c.inline), 0) + 48) ELSE 489 END) + 4091) / 4092)) + (CASE WHEN c.inline IS NULL THEN (c.size + 4194303) / 4194304 ELSE 0 END) * (4096 / max(1, 3066 / ((CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 64 + 9 + 48) - (CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092))) FROM file_contents c WHERE c.content_id = NEW.content_id), 0 FROM (SELECT NEW.scope AS who) WHERE 1 ON CONFLICT (who) DO UPDATE SET inline_bytes = inline_bytes + excluded.inline_bytes, manifest_bytes = manifest_bytes + excluded.manifest_bytes; " +
      "INSERT INTO file_scope_chunks (scope, sha256, refs) SELECT NEW.scope, x.sha256, " +
      "COUNT(*) FROM file_content_chunks x WHERE x.content_id = NEW.content_id " +
      "GROUP BY x.sha256 ON CONFLICT (scope, sha256) DO UPDATE SET refs = refs + excluded.refs; " +
      "END",
    "CREATE TRIGGER file_scope_contents_emptied AFTER UPDATE OF refs ON file_scope_contents " +
      "WHEN NEW.refs = 0 BEGIN DELETE FROM file_scope_contents WHERE scope = NEW.scope " +
      "AND content_id = NEW.content_id; END",
    "CREATE TRIGGER file_scope_contents_removed AFTER DELETE ON file_scope_contents BEGIN " +
      "UPDATE file_scope_chunks SET refs = refs - (SELECT COUNT(*) FROM file_content_chunks x " +
      "WHERE x.content_id = OLD.content_id AND x.sha256 = file_scope_chunks.sha256) " +
      "WHERE scope = OLD.scope AND sha256 IN (SELECT sha256 FROM file_content_chunks " +
      "WHERE content_id = OLD.content_id); " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "UPDATE file_shares SET inline_bytes = inline_bytes - ((SELECT coalesce(length(c.inline), 0) FROM file_contents c WHERE c.content_id = OLD.content_id)), manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (SELECT ((4096 / max(1, 3066 / ((CASE WHEN (64 + coalesce(length(c.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(c.inline), 0) + 48) ELSE 489 END) + 4)) + 4096 * (((64 + coalesce(length(c.inline), 0) + 48) - (CASE WHEN (64 + coalesce(length(c.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(c.inline), 0) + 48) ELSE 489 END) + 4091) / 4092)) + (CASE WHEN c.inline IS NULL THEN (c.size + 4194303) / 4194304 ELSE 0 END) * (4096 / max(1, 3066 / ((CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 64 + 9 + 48) - (CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092))) FROM file_contents c WHERE c.content_id = OLD.content_id)) WHERE who IN (OLD.scope); END",
    "CREATE TRIGGER file_scope_chunks_added AFTER INSERT ON file_scope_chunks BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, (SELECT k.size FROM file_chunks k WHERE k.sha256 = NEW.sha256), 0, (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(NEW.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)) + ((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092))), 0 FROM (SELECT NEW.scope AS who) WHERE 1 ON CONFLICT (who) DO UPDATE SET chunk_bytes = chunk_bytes + excluded.chunk_bytes, manifest_bytes = manifest_bytes + excluded.manifest_bytes; END",
    "CREATE TRIGGER file_scope_chunks_emptied AFTER UPDATE OF refs ON file_scope_chunks " +
      "WHEN NEW.refs = 0 BEGIN DELETE FROM file_scope_chunks WHERE scope = NEW.scope " +
      "AND sha256 = NEW.sha256; END",
    // The scope that lets a chunk go last holds its garbage.
    "CREATE TRIGGER file_scope_chunks_removed AFTER DELETE ON file_scope_chunks BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "UPDATE file_shares SET chunk_bytes = chunk_bytes - ((SELECT k.size FROM file_chunks k WHERE k.sha256 = OLD.sha256)), manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) - (CASE WHEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) <= 1002 THEN (length(CAST(OLD.scope AS BLOB)) + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092)) + ((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092)))) WHERE who IN (OLD.scope); " +
      "UPDATE file_chunks SET holder = OLD.scope WHERE sha256 = OLD.sha256 AND OLD.scope != '*'; END",
    // Each scope's references are counted before the content's own, and taken out first.
    "CREATE TRIGGER file_entries_added AFTER INSERT ON file_entries BEGIN " +
      "UPDATE file_space SET entries = entries + 1, manifest_bytes = manifest_bytes + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 1, 0, 0, 0, (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)), 0 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET entries = entries + excluded.entries, manifest_bytes = manifest_bytes + excluded.manifest_bytes; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER file_entries_removed AFTER DELETE ON file_entries BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_space SET entries = entries - 1, manifest_bytes = manifest_bytes - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "UPDATE file_shares SET entries = entries - (1), manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092))) WHERE who IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    // An overwrite moves the entry's reference to its new content and writer.
    "CREATE TRIGGER file_entries_changed AFTER UPDATE OF content_id, writer ON file_entries " +
      "WHEN NEW.content_id IS NOT OLD.content_id OR NEW.writer IS NOT OLD.writer BEGIN " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    // An overwrite by another writer moves the entry to it.
    "CREATE TRIGGER file_entries_recharged AFTER UPDATE OF parent, name, kind, writer " +
      "ON file_entries WHEN NEW.writer IS NOT OLD.writer OR NEW.parent IS NOT OLD.parent " +
      "OR NEW.name IS NOT OLD.name OR NEW.kind IS NOT OLD.kind BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)) - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)); " +
      "UPDATE file_shares SET entries = entries - (1), manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(OLD.parent AS BLOB)) + length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092))) WHERE who IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 1, 0, 0, 0, (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) - (CASE WHEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) <= 1002 THEN (length(CAST(NEW.parent AS BLOB)) + length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + 64 + 48) ELSE 489 END) + 4091) / 4092)), 0 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET entries = entries + excluded.entries, manifest_bytes = manifest_bytes + excluded.manifest_bytes; END",
    "CREATE TRIGGER file_history_added AFTER INSERT ON file_history BEGIN " +
      "UPDATE file_space SET history = history + 1, manifest_bytes = manifest_bytes + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) - (CASE WHEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.path AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + 2 * (4096 / max(1, 3066 / ((CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4)) + 4096 * (((17 + 48) - (CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 1, 0, 0, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) - (CASE WHEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(NEW.path AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.path AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + 2 * (4096 / max(1, 3066 / ((CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4)) + 4096 * (((17 + 48) - (CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4091) / 4092))), 0 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET history = history + excluded.history, manifest_bytes = manifest_bytes + excluded.manifest_bytes; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER file_history_removed AFTER DELETE ON file_history BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_space SET history = history - 1, manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) - (CASE WHEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.path AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + 2 * (4096 / max(1, 3066 / ((CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4)) + 4096 * (((17 + 48) - (CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE file_shares SET history = history - (1), manifest_bytes = manifest_bytes - (((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) - (CASE WHEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) <= 4061 THEN (length(CAST(OLD.path AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 64 + 11 + 4 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.path AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.path AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + 2 * (4096 / max(1, 3066 / ((CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4)) + 4096 * (((17 + 48) - (CASE WHEN (17 + 48) <= 1002 THEN (17 + 48) ELSE 489 END) + 4091) / 4092)))) WHERE who IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    // A redaction lets the version's content go, in its writer's scopes first.
    "CREATE TRIGGER file_history_released AFTER UPDATE OF content_id ON file_history BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER file_contents_added AFTER INSERT ON file_contents BEGIN " +
      "UPDATE file_space SET inline_bytes = inline_bytes + coalesce(length(NEW.inline), 0), " +
      "manifest_bytes = manifest_bytes + ((4096 / max(1, 3066 / ((CASE WHEN (64 + coalesce(length(NEW.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(NEW.inline), 0) + 48) ELSE 489 END) + 4)) + 4096 * (((64 + coalesce(length(NEW.inline), 0) + 48) - (CASE WHEN (64 + coalesce(length(NEW.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(NEW.inline), 0) + 48) ELSE 489 END) + 4091) / 4092)) + (CASE WHEN NEW.inline IS NULL THEN (NEW.size + 4194303) / 4194304 ELSE 0 END) * (4096 / max(1, 3066 / ((CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 64 + 9 + 48) - (CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER file_contents_removed AFTER DELETE ON file_contents BEGIN " +
      "UPDATE file_space SET inline_bytes = inline_bytes - coalesce(length(OLD.inline), 0), " +
      "manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (64 + coalesce(length(OLD.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(OLD.inline), 0) + 48) ELSE 489 END) + 4)) + 4096 * (((64 + coalesce(length(OLD.inline), 0) + 48) - (CASE WHEN (64 + coalesce(length(OLD.inline), 0) + 48) <= 1002 THEN (64 + coalesce(length(OLD.inline), 0) + 48) ELSE 489 END) + 4091) / 4092)) + (CASE WHEN OLD.inline IS NULL THEN (OLD.size + 4194303) / 4194304 ELSE 0 END) * (4096 / max(1, 3066 / ((CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 64 + 9 + 48) - (CASE WHEN (64 + 64 + 9 + 48) <= 1002 THEN (64 + 64 + 9 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "DELETE FROM file_content_chunks WHERE content_id = OLD.content_id; END",
    // A chunk list is exactly the chunks its content's size is cut into, as it is charged.
    "CREATE TRIGGER file_content_chunks_planned BEFORE INSERT ON file_content_chunks " +
      "WHEN NEW.idx < 0 OR NOT (NEW.idx < coalesce((SELECT CASE WHEN c.inline IS NULL THEN (c.size + 4194303) / 4194304 ELSE 0 END FROM file_contents c WHERE c.content_id = NEW.content_id), 0)) BEGIN " +
      "SELECT RAISE(ABORT, 'a chunk list holds the chunks its " +
      "content''s size is cut into'); END",
    "CREATE TRIGGER file_chunks_added AFTER INSERT ON file_chunks BEGIN " +
      "UPDATE file_space SET chunk_bytes = chunk_bytes + NEW.size * (NEW.state IN ('uploading', 'live')); " +
      "UPDATE file_space SET garbage_bytes = garbage_bytes + NEW.size * (NEW.state = 'garbage'); " +
      "UPDATE file_space SET manifest_bytes = " +
      "manifest_bytes + ((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER file_chunks_removed AFTER DELETE ON file_chunks BEGIN " +
      "UPDATE file_space SET chunk_bytes = chunk_bytes - OLD.size * (OLD.state IN ('uploading', 'live')); " +
      "UPDATE file_space SET garbage_bytes = garbage_bytes - OLD.size * (OLD.state = 'garbage'); " +
      "UPDATE file_space SET manifest_bytes = " +
      "manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE file_shares SET manifest_bytes = manifest_bytes - (((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092))) * (OLD.state IN ('garbage', 'deleting'))) WHERE who IN (CASE WHEN OLD.holder GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.holder); END",
    // Garbage is its holder's, from the moment no scope holds it until it is deleted or an
    // upload revives it.
    "CREATE TRIGGER file_chunks_discarded AFTER UPDATE OF state ON file_chunks " +
      "WHEN OLD.state IN ('uploading', 'live') AND NEW.state = 'garbage' BEGIN " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, ((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092))), 0 FROM (SELECT '*' AS who WHERE NEW.holder GLOB 'client:*' UNION ALL SELECT NEW.holder WHERE NEW.holder GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.holder NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET manifest_bytes = manifest_bytes + excluded.manifest_bytes; END",
    "CREATE TRIGGER file_chunks_revived AFTER UPDATE OF state ON file_chunks " +
      "WHEN OLD.state = 'garbage' AND NEW.state IN ('uploading', 'live') BEGIN " +
      "UPDATE file_shares SET manifest_bytes = manifest_bytes - (((4096 / max(1, 3066 / ((CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 9 + 71 + 48) - (CASE WHEN (64 + 9 + 71 + 48) <= 1002 THEN (64 + 9 + 71 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((64 + 8 + 48) - (CASE WHEN (64 + 8 + 48) <= 1002 THEN (64 + 8 + 48) ELSE 489 END) + 4091) / 4092)))) WHERE who IN (CASE WHEN OLD.holder GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.holder); END",
    "CREATE TRIGGER file_chunks_garbage AFTER UPDATE OF state ON file_chunks " +
      "WHEN (OLD.state = 'garbage') != (NEW.state = 'garbage') BEGIN " +
      "UPDATE file_space SET garbage_bytes = garbage_bytes + NEW.size * (NEW.state = 'garbage'); " +
      "UPDATE file_space SET garbage_bytes = garbage_bytes - OLD.size * (OLD.state = 'garbage'); END",
    "CREATE TRIGGER file_chunks_held BEFORE UPDATE OF holder ON file_chunks " +
      "WHEN NEW.holder IS NOT OLD.holder AND OLD.state IN ('garbage', 'deleting') BEGIN " +
      "SELECT RAISE(ABORT, 'a garbage chunk''s holder never changes'); END",
    "CREATE TRIGGER file_temps_added AFTER INSERT ON file_temps BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) - (CASE WHEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.name AS BLOB)) + 8 + 48) - (CASE WHEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) - (CASE WHEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.name AS BLOB)) + 8 + 48) - (CASE WHEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(NEW.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4091) / 4092))), 0 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.writer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET manifest_bytes = manifest_bytes + excluded.manifest_bytes; END",
    "CREATE TRIGGER file_temps_removed AFTER DELETE ON file_temps BEGIN " +
      "UPDATE file_space SET manifest_bytes = manifest_bytes - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) - (CASE WHEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.name AS BLOB)) + 8 + 48) - (CASE WHEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE file_shares SET manifest_bytes = manifest_bytes - (((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) - (CASE WHEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.name AS BLOB)) + 8 + 48) - (CASE WHEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) <= 1002 THEN (length(CAST(OLD.name AS BLOB)) + 8 + 48) ELSE 489 END) + 4091) / 4092)))) WHERE who IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.writer); END",
    // The writer each is charged to never changes.
    "CREATE TRIGGER file_temps_writer_kept BEFORE UPDATE OF writer ON file_temps BEGIN " +
      "SELECT RAISE(ABORT, 'a file row''s writer never changes'); END",
    "CREATE TRIGGER file_intents_writer_kept BEFORE UPDATE OF writer ON file_intents BEGIN " +
      "SELECT RAISE(ABORT, 'a file row''s writer never changes'); END",
    // The calls open at once and the spend counters, each bounded by count; an open call is
    // read by its partial index.
    "CREATE TRIGGER model_reservations_open BEFORE INSERT ON model_reservations " +
      "WHEN NEW.state IN ('reserved', 'dispatched') AND (SELECT COUNT(*) FROM " +
      "model_reservations WHERE state IN ('reserved', 'dispatched')) >= 1000 BEGIN " +
      "SELECT RAISE(ABORT, 'model_calls_full: 1000 model calls are open'); END",
    "CREATE TRIGGER model_spend_kept AFTER INSERT ON model_spend " +
      "WHEN (SELECT COUNT(*) FROM model_spend) > 4300 BEGIN " +
      "SELECT RAISE(ABORT, 'model_spend_full: 4300 spend counters are kept'); END",
    // Part 8: the owner's erasure (erasure.ts): the owner being erased is one row
    // (`owner_erasure`, with the step it reached), the mark every door and lane refuses on.
    "CREATE TABLE owner_erasure (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "started_at REAL NOT NULL, step INTEGER NOT NULL DEFAULT 1 CHECK (step IN (1, 2)), " +
      // The erasure's outside record, confirmed by the doors (`erasure.ts` step 2).
      "outside INTEGER NOT NULL DEFAULT 0 CHECK (outside IN (0, 1)))",
    // Part 10: the owner's admission: `owner_admission` is the owner's one
    // admission row (`admission.ts`): pending when the object is first made, admitted only by
    // the platform's explicit admit at sign-up, suspended for billing or abuse by
    // the platform, or, as the last step of the owner's erasure, the erased tombstone, alone
    // in the wiped database.
    ADMISSION_TABLE,
    "INSERT INTO owner_admission (only, state, reasons) VALUES (1, 'pending', '[]')",
    // Part 11: the egress door (egress.ts). The owner's policy row keeps the egress
    // generation, moved only by a write that changes the egress table (each sandbox lease,
    // migration 12, keeps the one its network was last applied under).
    // A connection keeps where its credential may be forwarded (`egress`: its sealed base
    // URL, endpoints and pi-ai's metered call, no secret), from its setup check. Each sandbox
    // call the object admits is an open row until the egress door settles it; a refused one
    // is kept as its receipt. A model call's row is opened uncharged and carries its own
    // charge once the gateway's parse reserved it (`charge`, null to held once, on an open row,
    // then held to settled once, as a model reservation's states), which the triggers alone
    // count: into
    // `model_spend`, its source's day and month, the counters the model reservations move
    // too, and (migration 12) into its run's own requests, tokens and cost on its `runs` row.
    // Each row names the run its path named. The newest `EGRESS_LIMITS.receiptsKept`
    // admitted and `refusalsKept` refused rows are kept, and at most `EGRESS_LIMITS.open` are
    // open at once; a path is visible ASCII, as the door sends it.
    "CREATE TABLE egress_reservations (id TEXT PRIMARY KEY CHECK (length(id) = 32), " +
      "lease_id TEXT CHECK (lease_id IS NULL OR length(lease_id) = 32), epoch INTEGER, " +
      // The run the call came from, as its path named it (`/r/<run>/c/...`).
      "run TEXT NOT NULL CHECK (length(run) = 36), " +
      "token TEXT NOT NULL CHECK (length(token) = 64), " +
      "source TEXT CHECK (source IS NULL OR length(source) BETWEEN 1 AND 64), " +
      "charge TEXT CHECK (charge IS NULL OR charge IN ('held', 'succeeded', 'failed', " +
      "'unknown')), rule TEXT CHECK (rule IS NULL OR length(rule) <= 64), " +
      "max_output_tokens INTEGER, est_tokens INTEGER CHECK (est_tokens IS NULL OR " +
      "est_tokens >= 0), est_cost INTEGER CHECK (est_cost IS NULL OR est_cost >= 0), " +
      "tokens INTEGER CHECK (tokens IS NULL OR tokens >= 0), " +
      "cost INTEGER CHECK (cost IS NULL OR cost >= 0), day TEXT, month TEXT, " +
      "served TEXT CHECK (served IS NULL OR (length(served) BETWEEN 1 AND 256 " +
      "AND served NOT GLOB '*[^!-~]*')), " +
      "connection_id TEXT NOT NULL CHECK (length(connection_id) = 25), version INTEGER, " +
      "method TEXT NOT NULL CHECK (length(method) BETWEEN 1 AND 7), " +
      "path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 2048 AND " +
      "path NOT GLOB '*[^ -~]*'), " +
      "generation INTEGER NOT NULL, bytes_hint INTEGER CHECK (bytes_hint IS NULL OR " +
      "bytes_hint >= 0), opened_at REAL NOT NULL, " +
      // Its door's last beat while it streams (`EGRESS_BEAT_S`): past three missed, lost.
      "beat_at REAL, " +
      "state TEXT NOT NULL CHECK (state IN ('open', 'settled', 'refused')), " +
      "code TEXT CHECK (code IS NULL OR length(code) <= 64), " +
      "ended TEXT CHECK (ended IS NULL OR ended IN ('policy', 'lease', 'connection', " +
      "'admission', 'erasure', 'run')), " +
      "outcome TEXT CHECK (outcome IS NULL OR outcome IN ('complete', 'aborted', 'failed', " +
      "'deadline', 'ended', 'lost')), " +
      "status INTEGER CHECK (status IS NULL OR status BETWEEN 100 AND 599), " +
      "bytes INTEGER CHECK (bytes IS NULL OR bytes >= 0), settled_at REAL, " +
      "CHECK ((state = 'refused') = (code IS NOT NULL)), " +
      "CHECK ((state = 'settled') = (outcome IS NOT NULL)), " +
      "CHECK ((state = 'open') = (settled_at IS NULL)), " +
      "CHECK ((charge IS NULL) = (est_cost IS NULL) AND (charge IS NULL) = (est_tokens IS NULL) " +
      "AND (charge IS NULL) = (source IS NULL) AND (charge IS NULL) = (day IS NULL) " +
      "AND (charge IS NULL) = (month IS NULL) " +
      "AND (charge IS NULL) = (max_output_tokens IS NULL)), " +
      "CHECK (charge IS NULL OR (state != 'refused' AND lease_id IS NOT NULL " +
      "AND epoch IS NOT NULL)), " +
      "CHECK ((charge IN ('succeeded', 'failed')) = (cost IS NOT NULL)), " +
      "CHECK ((charge IN ('succeeded', 'failed')) = (tokens IS NOT NULL)))",
    "CREATE INDEX egress_reservations_by_state ON egress_reservations (state, opened_at)",
    "CREATE INDEX egress_reservations_by_time ON egress_reservations (opened_at)",
    "CREATE TRIGGER egress_reservations_charged AFTER UPDATE OF charge ON egress_reservations " +
      "WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL BEGIN " +
      "INSERT INTO model_spend (period, source, cost) VALUES ('d:' || NEW.day, NEW.source, (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)), ('m:' || NEW.month, NEW.source, (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) ON CONFLICT (period, source) DO UPDATE SET cost = cost + excluded.cost; END",
    "CREATE TRIGGER egress_reservations_recharged AFTER UPDATE OF charge, tokens, cost " +
      "ON egress_reservations WHEN NEW.charge IS NOT NULL AND OLD.charge IS NOT NULL " +
      "AND (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) BEGIN " +
      "INSERT INTO model_spend (period, source, cost) VALUES ('d:' || NEW.day, NEW.source, (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)), ('m:' || NEW.month, NEW.source, (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) ON CONFLICT (period, source) DO UPDATE SET cost = cost + excluded.cost; END",
    "CREATE TRIGGER egress_reservations_kept BEFORE UPDATE OF id, lease_id, epoch, run, token, " +
      "connection_id ON egress_reservations BEGIN SELECT RAISE(ABORT, 'a reservation never " +
      "changes what it reserved'); END",
    "CREATE TRIGGER egress_reservations_charge_kept BEFORE UPDATE OF source, max_output_tokens, " +
      "est_tokens, est_cost, day, month ON egress_reservations WHEN OLD.charge IS NOT NULL " +
      "BEGIN SELECT RAISE(ABORT, 'a reservation never changes what it reserved'); END",
    "CREATE TRIGGER egress_reservations_reserved_once BEFORE UPDATE OF charge " +
      "ON egress_reservations WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL " +
      "AND (NEW.charge != 'held' OR OLD.state != 'open') " +
      "BEGIN SELECT RAISE(ABORT, 'a call is reserved once, held, while it is open'); END",
    "CREATE TRIGGER egress_reservations_settled_once BEFORE UPDATE OF charge " +
      "ON egress_reservations WHEN OLD.charge IS NOT NULL AND OLD.charge != 'held' " +
      "BEGIN SELECT RAISE(ABORT, 'a charge is settled once'); END",
    // Part 12: runs (ADR-034 decision 4; `runs.ts`). A run is one engine invocation: its row
    // (`runs`) is its receipt, kept past its settle, the newest `RUNS_KEPT` settled ones, with
    // its usage counters, which only the egress triggers below move (a call's charge, held to
    // settled, counts to its run as it counts to its source's day and month). At most
    // `RUNS_CEILING` are live (`queued` or `running`) at once, the most any tier record may
    // set; the tier's own number is admission's (`admission.ts`). A live run names the sandbox
    // lease it runs under and its own last heartbeat (`beat_at`), and holds one run grant
    // (`run_grants`): its initiator's stamp and origin, its scopes, its own connection (none
    // on the vendor's own sign-in) and the SHA-256 of its own secret, deleted at its settle or
    // cancel (its authority ends at once; the runner's end still settles it). The sandbox
    // leases (`sandbox_leases`): one sandbox an authority, the owner's own work's or one
    // outside client's, so runs of different authority never share a VM; each lease its
    // fencing epoch, its expiry (its tokens' too), the SHA-256 of its egress, sync and
    // runner tokens, and the egress generation its network was last applied under; at most
    // `RUNS_CEILING`, since a lease is opened only for a live run and a lapsed one goes. A
    // conversation (`conversations`) keeps its engine and that engine's session id, at most
    // `CONVERSATIONS_KEPT` (the least recently run one with no live run goes first). The
    // `runs` lane's rows (`run_schedules`, at most `SCHEDULES_KEPT`): a launch at a time or a
    // cron recurrence, each with its input. The platform's tier
    // numbers as the binder last handed them (`platform_tiers`, one row), and the owner app's
    // socket tickets (`socket_tickets`, at most `SOCKET_TICKETS`, single-use, each kept as
    // its SHA-256 only). A run that waits for its conversation's live run to settle is a
    // `waiting` row (not live: it holds no slot, grant or lease), its input kept beside it
    // (`run_inputs`) until it starts, at most `QUEUE_ROWS` and `QUEUE_BYTES` of input in all.
    // Each engine's sign-in, as the runner last reported it (`engine_signins`, one row an
    // engine, at most `ENGINE_SIGNINS`): signed in or not, and when; never a credential.
    // Its `models` was read by nothing (a plan's model is its record's): migration 36 drops
    // it, and keys each sign-in by its place.
    "CREATE TABLE runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "id TEXT NOT NULL UNIQUE CHECK (length(id) = 36), " +
      "agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "conversation TEXT NOT NULL CHECK (length(conversation) = 35), " +
      "source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 64), " +
      "credential TEXT NOT NULL CHECK (credential IN ('vendor_login_in_sandbox', 'api_key')), " +
      "model TEXT CHECK (model IS NULL OR (length(model) BETWEEN 1 AND 256 " +
      "AND model NOT GLOB '*[^!-~]*')), " +
      "state TEXT NOT NULL CHECK (state IN ('waiting', 'queued', 'running', 'succeeded', " +
      "'failed', 'unknown')), " +
      "initiator TEXT NOT NULL CHECK (initiator IN ('owner', 'client', 'schedule', 'mail')), " +
      "client TEXT CHECK (client IS NULL OR length(client) = 64), " +
      "stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= 1024), " +
      "request TEXT CHECK (request IS NULL OR length(request) = 64), " +
      "unattended INTEGER NOT NULL CHECK (unattended IN (0, 1)), " +
      // The mail it answers, when mail to one of the owner's agents started it:
      // the mail is held in the ledger until the run settles.
      "mail TEXT CHECK (mail IS NULL OR length(mail) = 36), " +
      "cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)), " +
      "requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0), " +
      "tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0), " +
      "cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0), " +
      "last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0), " +
      "result TEXT CHECK (result IS NULL OR length(CAST(result AS BLOB)) <= 16384), " +
      "result_cut INTEGER NOT NULL DEFAULT 0 CHECK (result_cut IN (0, 1)), " +
      "error TEXT CHECK (error IS NULL OR length(CAST(error AS BLOB)) <= 1024), " +
      "code TEXT CHECK (code IS NULL OR length(code) BETWEEN 1 AND 64), " +
      "exit_code INTEGER, created_at REAL NOT NULL, started_at REAL, settled_at REAL, " +
      // The sandbox lease a live run runs under, and its last heartbeat.
      "lease_id TEXT CHECK (lease_id IS NULL OR length(lease_id) = 32), epoch INTEGER, " +
      "beat_at REAL, " +
      // The time its sandbox ran between its start and its settle (part 15, `sandbox-time.ts`).
      "sandbox_ms INTEGER CHECK (sandbox_ms IS NULL OR sandbox_ms >= 0), " +
      // A run waiting for a sandbox (E2B ran as many as its plan allows, or another
      // owner waits ahead): not started again until the platform's line rings the owner.
      "sandbox_wait INTEGER NOT NULL DEFAULT 0 CHECK (sandbox_wait IN (0, 1) AND " +
      "(sandbox_wait = 0 OR state = 'waiting')), " +
      "CHECK ((state IN ('waiting', 'queued', 'running')) = (settled_at IS NULL)), " +
      "CHECK (state NOT IN ('queued', 'running') OR (lease_id IS NOT NULL " +
      "AND epoch IS NOT NULL AND beat_at IS NOT NULL)), " +
      // A client's own run names its client; the owner's names none; a schedule's or the
      // mail's names the client that set it, if one did.
      "CHECK (initiator != 'client' OR client IS NOT NULL), " +
      "CHECK (initiator != 'owner' OR client IS NULL))",
    "CREATE UNIQUE INDEX runs_by_request ON runs (request) WHERE request IS NOT NULL",
    "CREATE INDEX runs_live ON runs (state) WHERE state IN ('queued', 'running')",
    "CREATE INDEX runs_by_conversation ON runs (conversation, seq)",
    "CREATE INDEX runs_waiting ON runs (seq) WHERE state = 'waiting'",
    "CREATE INDEX runs_settled ON runs (settled_at, seq) WHERE settled_at IS NOT NULL",
    "CREATE TRIGGER runs_live_full BEFORE INSERT ON runs WHEN (SELECT COUNT(*) FROM runs " +
      "WHERE state IN ('queued', 'running')) >= 1000 BEGIN SELECT RAISE(ABORT, " +
      "'runs_full: 1000 runs are live'); END",
    "CREATE TRIGGER runs_settled_once BEFORE UPDATE OF state ON runs " +
      "WHEN OLD.state NOT IN ('waiting', 'queued', 'running') BEGIN SELECT RAISE(ABORT, " +
      "'a run is settled once'); END",
    "CREATE TRIGGER runs_kept BEFORE UPDATE OF seq, id, agent, conversation, initiator, " +
      "client, stamp, request, unattended, mail, created_at ON runs BEGIN " +
      "SELECT RAISE(ABORT, 'a run never changes what it was admitted as'); END",
    // A waiting run's source is chosen again as it starts; a started one's never moves.
    "CREATE TRIGGER runs_source_kept BEFORE UPDATE OF source, credential ON runs " +
      "WHEN OLD.state != 'waiting' BEGIN SELECT RAISE(ABORT, 'a run never changes what " +
      "it was admitted as'); END",
    "CREATE TABLE run_inputs (" +
      "run TEXT PRIMARY KEY CHECK (length(run) = 36), " +
      // The input, or '' for a mail's run, whose `mail` is its input's reference (ADR-035).
      "prompt TEXT NOT NULL, bytes INTEGER NOT NULL CHECK (bytes >= 0), " +
      // The client's origin, as its run grant will carry it once the run starts.
      "origin TEXT CHECK (origin IS NULL OR (length(origin) <= 256 " +
      "AND origin NOT GLOB '*[^ -~]*')), " +
      "CHECK (bytes = length(CAST(prompt AS BLOB)))) WITHOUT ROWID",
    "CREATE TRIGGER run_inputs_full BEFORE INSERT ON run_inputs WHEN (SELECT COUNT(*) " +
      "FROM run_inputs) >= 256 OR (SELECT coalesce(SUM(bytes), 0) FROM run_inputs) " +
      "+ NEW.bytes > 6291456 BEGIN SELECT RAISE(ABORT, 'run_inputs_full: " +
      "256 inputs or 6291456 bytes wait already; let a run settle first'); END",
    "CREATE TABLE engine_signins (engine TEXT PRIMARY KEY CHECK (length(engine) BETWEEN 1 " +
      "AND 64), signed_in INTEGER NOT NULL CHECK (signed_in IN (0, 1)), " +
      "models TEXT NOT NULL CHECK (length(models) <= 2048 " +
      "AND models NOT GLOB '*[^ -~]*'), checked_at REAL NOT NULL, changed_at REAL NOT NULL) " +
      "WITHOUT ROWID",
    "CREATE TRIGGER engine_signins_full BEFORE INSERT ON engine_signins WHEN (SELECT " +
      "COUNT(*) FROM engine_signins) >= 64 BEGIN SELECT RAISE(ABORT, " +
      "'engine_signins_full: 64 engines are known'); END",
    "CREATE TABLE sandbox_leases (authority TEXT PRIMARY KEY CHECK (authority = 'owner' " +
      "OR length(authority) = 64), " +
      "lease_id TEXT NOT NULL CHECK (length(lease_id) = 32 AND lease_id NOT GLOB " +
      "'*[^0-9a-f]*'), epoch INTEGER NOT NULL CHECK (epoch >= 1), " +
      "holder TEXT NOT NULL CHECK (length(holder) BETWEEN 1 AND 128), " +
      "lease_expires REAL NOT NULL, " +
      "egress_token TEXT NOT NULL CHECK (length(egress_token) = 64 AND egress_token " +
      "NOT GLOB '*[^0-9a-f]*'), " +
      "sync_token TEXT NOT NULL CHECK (length(sync_token) = 64 AND sync_token " +
      "NOT GLOB '*[^0-9a-f]*'), " +
      "runner_token TEXT NOT NULL CHECK (length(runner_token) = 64 AND runner_token " +
      "NOT GLOB '*[^0-9a-f]*'), " +
      "network_generation INTEGER CHECK (network_generation IS NULL OR " +
      "network_generation >= 1), " +
      // The engines signed in inside this sandbox, as its own runner last reported them
      // (a client's sandbox's: a login is never copied between sandboxes; the owner's own
      // sandbox's are `engine_signins`'), comma-joined, presence only.
      "signins TEXT NOT NULL DEFAULT '' CHECK (length(signins) <= 256 " +
      "AND signins NOT GLOB '*[^!-~]*'), " +
      // A client's sandbox's readable set at its sync agent's last read, as a digest: a
      // change sends the reader back to the feed's start.
      "readable TEXT CHECK (readable IS NULL OR (length(readable) = 16 AND readable NOT GLOB " +
      "'*[^0-9a-f]*')), " +
      "CHECK (egress_token != sync_token AND egress_token != " +
      "runner_token AND sync_token != runner_token)) WITHOUT ROWID",
    "CREATE TRIGGER sandbox_leases_full BEFORE INSERT ON sandbox_leases WHEN (SELECT " +
      "COUNT(*) FROM sandbox_leases) >= 1000 BEGIN SELECT RAISE(ABORT, " +
      "'sandbox_leases_full: 1000 sandboxes are leased'); END",
    "CREATE TRIGGER sandbox_leases_fenced BEFORE UPDATE OF authority, lease_id, epoch, " +
      "egress_token, sync_token, runner_token ON sandbox_leases BEGIN " +
      "SELECT RAISE(ABORT, 'a lease never changes what it was taken as'); END",
    "CREATE TABLE run_grants (" +
      "run TEXT PRIMARY KEY CHECK (length(run) = 36), " +
      // The SHA-256 of the run's own secret, which only its CLI's environment holds.
      "secret TEXT NOT NULL CHECK (length(secret) = 64 AND secret NOT GLOB '*[^0-9a-f]*'), " +
      "stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= 1024), " +
      "origin TEXT CHECK (origin IS NULL OR (length(origin) <= 256 " +
      "AND origin NOT GLOB '*[^ -~]*')), " +
      "scopes TEXT NOT NULL CHECK (length(scopes) <= 512), " +
      "connection TEXT CHECK (connection IS NULL OR length(connection) = 25), " +
      "created_at REAL NOT NULL, CHECK ((stamp IS NULL) = (origin IS NULL))) WITHOUT ROWID",
    "CREATE TABLE conversations (" +
      "id TEXT PRIMARY KEY CHECK (length(id) = 35), " +
      "agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 64), " +
      "client TEXT CHECK (client IS NULL OR length(client) = 64), " +
      "session_id TEXT CHECK (session_id IS NULL OR (length(session_id) BETWEEN 1 AND 256 " +
      "AND session_id NOT GLOB '*[^!-~]*')), " +
      "last_run TEXT CHECK (last_run IS NULL OR length(last_run) = 36), " +
      "created_at REAL NOT NULL, last_at REAL NOT NULL) WITHOUT ROWID",
    "CREATE INDEX conversations_by_age ON conversations (last_at)",
    "CREATE TRIGGER conversations_full BEFORE INSERT ON conversations WHEN (SELECT COUNT(*) " +
      "FROM conversations) >= 10000 BEGIN SELECT RAISE(ABORT, " +
      "'conversations_full: 10000 conversations are kept'); END",
    "CREATE TABLE run_schedules (" +
      "id TEXT PRIMARY KEY CHECK (length(id) = 36), " +
      "agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "input TEXT NOT NULL CHECK (length(CAST(input AS BLOB)) BETWEEN 1 AND 16384), " +
      "trigger TEXT NOT NULL CHECK (trigger IN ('at', 'cron')), " +
      "cron TEXT CHECK (cron IS NULL OR length(cron) BETWEEN 1 AND 256), " +
      "next_at REAL, " +
      "client TEXT CHECK (client IS NULL OR length(client) = 64), " +
      "stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= 1024), " +
      "origin TEXT CHECK (origin IS NULL OR (length(origin) <= 256 " +
      "AND origin NOT GLOB '*[^ -~]*')), " +
      "last_run TEXT CHECK (last_run IS NULL OR length(last_run) = 36), " +
      "last_error TEXT CHECK (last_error IS NULL OR length(last_error) BETWEEN 1 AND 256), " +
      "created_at REAL NOT NULL, CHECK ((trigger = 'cron') = (cron IS NOT NULL)), " +
      "CHECK ((client IS NULL) = (stamp IS NULL) AND (stamp IS NULL) = (origin IS NULL))) " +
      "WITHOUT ROWID",
    "CREATE INDEX run_schedules_due ON run_schedules (next_at) WHERE next_at IS NOT NULL",
    "CREATE TRIGGER run_schedules_full BEFORE INSERT ON run_schedules WHEN (SELECT COUNT(*) " +
      "FROM run_schedules) >= 1000 BEGIN SELECT RAISE(ABORT, " +
      "'run_schedules_full: 1000 schedules are kept; cancel one first'); END",
    "CREATE TABLE platform_tiers (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "tiers TEXT NOT NULL CHECK (length(tiers) <= 1024), read_at REAL NOT NULL)",
    "CREATE TABLE socket_tickets (hash TEXT PRIMARY KEY CHECK (length(hash) = 64 " +
      "AND hash NOT GLOB '*[^0-9a-f]*'), " +
      "conversation TEXT NOT NULL CHECK (length(conversation) = 35), " +
      "grant_id TEXT NOT NULL CHECK (length(grant_id) BETWEEN 1 AND 128), " +
      "expires_at REAL NOT NULL, token_expires_at REAL NOT NULL) WITHOUT ROWID",
    "CREATE TRIGGER socket_tickets_full BEFORE INSERT ON socket_tickets " +
      "WHEN (SELECT COUNT(*) FROM socket_tickets) >= 1024 " +
      "BEGIN SELECT RAISE(ABORT, 'socket_tickets_full: as many socket tickets are " +
      "outstanding as may be; use one or wait for one to expire'); END",
    // A sandbox call's charge counts to its run, as it counts to its source's day and month.
    "CREATE TRIGGER egress_reservations_run_charged AFTER UPDATE OF charge " +
      "ON egress_reservations WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL " +
      "BEGIN UPDATE runs SET requests = requests + 1, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER egress_reservations_run_recharged AFTER UPDATE OF charge, tokens, cost " +
      "ON egress_reservations WHEN NEW.charge IS NOT NULL AND OLD.charge IS NOT NULL " +
      "AND ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) OR (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)) BEGIN " +
      "UPDATE runs SET requests = requests + 0, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    // Part 13: the owner's own agents as ledger identities (ledger.ts). Each
    // `/workspace/agents/<agent>/agent.json` is one, made as the file appears and retired as
    // it goes, in the file change's own unit: a mail recipient and sender beside the outside
    // agents, counted with them in the registry's rows and, while live, its reserved
    // mailboxes (`ledger_usage`). A retired one keeps its row, and its mail stays readable.
    // Mail to one waits `queued` in its recipient row (read by its agent through
    // `recipients_by_state`) until the `runs` lane starts the run that takes it. The identity
    // is keyed by its ledger id, which is its name's digest, so a name finds its row by the
    // key and no second index is kept.
    "CREATE TABLE native_agents (" +
      "agent_id TEXT PRIMARY KEY CHECK (length(agent_id) = 19 " +
      "AND agent_id GLOB 'ta_*' AND substr(agent_id, 4) NOT GLOB '*[^0-9a-f]*'), " +
      "agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128 " +
      "AND agent NOT GLOB '*[^A-Za-z0-9._-]*'), " +
      "created_at REAL NOT NULL, retired_at REAL, " +
      // Messages this agent sent the owner that the owner has not acked yet: its share of
      // the owner's mailbox, as an outside agent's.
      "unacked_to_owner INTEGER NOT NULL DEFAULT 0 CHECK (unacked_to_owner >= 0)) " +
      "WITHOUT ROWID",
    // An identity's name and ledger id never change: its mail names the id.
    "CREATE TRIGGER native_agents_kept BEFORE UPDATE OF agent, agent_id ON native_agents " +
      "BEGIN SELECT RAISE(ABORT, 'an agent identity never changes its name or id'); END",
    "CREATE TRIGGER native_agents_added AFTER INSERT ON native_agents BEGIN " +
      "UPDATE ledger_usage SET agents = agents + 1, " +
      "enabled_agents = enabled_agents + (NEW.retired_at IS NULL); END",
    "CREATE TRIGGER native_agents_retired AFTER UPDATE OF retired_at ON native_agents " +
      "WHEN (OLD.retired_at IS NULL) != (NEW.retired_at IS NULL) BEGIN " +
      "UPDATE ledger_usage SET enabled_agents = enabled_agents + " +
      "CASE WHEN NEW.retired_at IS NULL THEN 1 ELSE -1 END; END",
    "CREATE TRIGGER native_agents_removed AFTER DELETE ON native_agents BEGIN " +
      "UPDATE ledger_usage SET agents = agents - 1, " +
      "enabled_agents = enabled_agents - (OLD.retired_at IS NULL); END",
    // A native agent's message in its own dm room goes to the owner: its share, as above.
    "CREATE TRIGGER ledger_native_held AFTER UPDATE OF unacked ON ledger_messages " +
      "WHEN NEW.sender_kind = 'native' AND NEW.room_id = 'dm:' || NEW.sender_id " +
      "AND (OLD.unacked = 0) != (NEW.unacked = 0) BEGIN " +
      "UPDATE native_agents SET " +
      "unacked_to_owner = unacked_to_owner + CASE WHEN NEW.unacked = 0 THEN -1 ELSE 1 END " +
      "WHERE agent_id = NEW.sender_id; END",
    "CREATE TRIGGER ledger_native_removed AFTER DELETE ON ledger_messages " +
      "WHEN OLD.sender_kind = 'native' AND OLD.room_id = 'dm:' || OLD.sender_id " +
      "AND OLD.unacked > 0 BEGIN " +
      "UPDATE native_agents SET unacked_to_owner = unacked_to_owner - 1 " +
      "WHERE agent_id = OLD.sender_id; END",
    // Part 14: the placement rule (ADR-035). A body past `PLACE_BYTES` is content of the files
    // plane: a collection row, a history entry or a message body that names it holds a
    // reference on it (`file_contents.refs`) and one in its writer's files scope
    // (`file_scope_contents`, by its `filer`), counted here as each row comes and goes, so
    // content nothing names goes, its chunk becomes garbage and housekeeping deletes it from
    // R2, as a file's. Its bytes count in the files byte quota (`chunk_bytes`), the tier's
    // storage, and in its outside writer's share of it (`client_share`, `owner_reserve`).
    "CREATE TRIGGER collection_rows_placed AFTER INSERT ON collection_rows " +
      "WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER collection_rows_unplaced AFTER DELETE ON collection_rows " +
      "WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_history_placed AFTER INSERT ON collection_history " +
      "WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER collection_history_unplaced AFTER DELETE ON collection_history " +
      "WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER message_bodies_placed AFTER INSERT ON message_bodies " +
      "WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER message_bodies_unplaced AFTER DELETE ON message_bodies " +
      "WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_rows_replaced AFTER UPDATE OF content_id, filer ON " +
      "collection_rows WHEN NEW.content_id IS NOT OLD.content_id OR NEW.filer IS NOT " +
      "OLD.filer BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER message_bodies_kept BEFORE UPDATE ON message_bodies " +
      "BEGIN SELECT RAISE(ABORT, 'a message body is never changed'); END",
    // Part 15: before real data. The nightly manifest's bookkeeping (backup.ts): at most two
    // manifests, the newest finished and the one being written, each with its parts as
    // R2 verified them (`<sha256>:<size>`, comma-joined, at most MANIFEST_PARTS). The sandbox
    // meter (sandbox-time.ts): the cursor of the sandbox Worker's log, each authority's
    // running spans a run not yet metered may overlap (one open at most), the seconds a UTC
    // day, and each run's own (`runs.sandbox_ms`).
    // A generation (backup.ts): its id, the day it began, its base cursor (`ended` once the
    // base is read), its base parts and log segments as R2 verified them (lists cleared once
    // its root holds them), its log's span `s` to `e`, and when E was.
    "CREATE TABLE owner_backups (gen TEXT PRIMARY KEY CHECK (length(gen) = 16 " +
      "AND gen NOT GLOB '*[^0-9a-f]*'), day TEXT NOT NULL CHECK (length(day) = 8 " +
      "AND day NOT GLOB '*[^0-9]*'), " +
      "state TEXT NOT NULL CHECK (state IN ('writing', 'done')), " +
      "cursor TEXT CHECK (cursor IS NULL OR length(cursor) <= 16384), " +
      "parts INTEGER NOT NULL CHECK (parts BETWEEN 0 AND 16384), " +
      "part_list TEXT NOT NULL CHECK (length(part_list) <= 1196032), " +
      "segments INTEGER NOT NULL DEFAULT 0 CHECK (segments >= 0), " +
      "segment_list TEXT NOT NULL DEFAULT '' CHECK (length(segment_list) <= " +
      "1753088), " +
      "bytes INTEGER NOT NULL CHECK (bytes >= 0), s INTEGER NOT NULL CHECK (s >= 1), " +
      // The schema version it was begun under: a migration while it runs ends it.
      "schema INTEGER NOT NULL CHECK (schema >= 1), " +
      "e INTEGER, ended_at REAL, started_at REAL NOT NULL, " +
      "finished_at REAL, retry_at REAL, " +
      "CHECK (parts + segments <= 16384), " +
      "CHECK ((state = 'done') = (finished_at IS NOT NULL))) WITHOUT ROWID",
    // The exports open (export.ts): each its id, its end (under `GC_GRACE_S`), and the
    // generation it reads, pinned from deletion until then.
    "CREATE TABLE owner_exports (export_id TEXT PRIMARY KEY CHECK (length(export_id) = 32 " +
      "AND export_id NOT GLOB '*[^0-9a-f]*'), opened_at REAL NOT NULL, " +
      "ends_at REAL NOT NULL, gen TEXT NOT NULL CHECK (length(gen) = 16)) WITHOUT ROWID",
    // Whether anything changed since the last manifest began (backup.ts `mark`), and whether
    // the owner was told its manifest was given up (told once, until one is written).
    "CREATE TABLE owner_backup_state (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "changed INTEGER NOT NULL CHECK (changed IN (0, 1)), " +
      "told INTEGER NOT NULL CHECK (told IN (0, 1)))",
    "INSERT INTO owner_backup_state VALUES (1, 1, 0)",
    // The change log (changelog.ts): while a generation runs, each exported row's image as an
    // export line, by seq, until R2 holds it; and the capture's one row: its generation, the
    // log's first seq `s`, its last `last` and its end `e`, whether it captures, its
    // unshipped bytes, whether they passed `LOG_BYTES`, the seq shipped through, and the
    // segment being shipped.
    "CREATE TABLE log_capture (only INTEGER PRIMARY KEY CHECK (only = 1), gen TEXT, " +
      "s INTEGER NOT NULL DEFAULT 1, last INTEGER NOT NULL DEFAULT 0, e INTEGER, " +
      "capturing INTEGER NOT NULL DEFAULT 0 CHECK (capturing IN (0, 1)), " +
      "bytes INTEGER NOT NULL DEFAULT 0 CHECK (bytes >= 0), " +
      "overflow INTEGER NOT NULL DEFAULT 0 CHECK (overflow IN (0, 1)), " +
      "shipped INTEGER NOT NULL DEFAULT 0, pending_a INTEGER, pending_b INTEGER)",
    "INSERT INTO log_capture (only) VALUES (1)",
    "CREATE TABLE change_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, line TEXT NOT NULL)",
    "CREATE TRIGGER change_log_added AFTER INSERT ON change_log BEGIN UPDATE log_capture SET " +
      "bytes = bytes + length(CAST(NEW.line AS BLOB)) + 64, last = NEW.seq; END",
    "CREATE TRIGGER change_log_removed AFTER DELETE ON change_log BEGIN UPDATE log_capture " +
      "SET bytes = bytes - length(CAST(OLD.line AS BLOB)) - 64; END",
    "CREATE TABLE sandbox_meter (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "after INTEGER NOT NULL CHECK (after >= 0), read_at INTEGER NOT NULL, retry_at REAL)",
    "INSERT INTO sandbox_meter VALUES (1, 0, 0, NULL)",
    "CREATE TABLE sandbox_spans (" +
      // The owner's own work's (`owner`) or one outside client's id.
      "authority TEXT NOT NULL CHECK (length(authority) BETWEEN 1 AND 64), " +
      "started_at INTEGER NOT NULL, ended_at INTEGER CHECK (ended_at IS NULL " +
      "OR ended_at >= started_at), PRIMARY KEY (authority, started_at)) WITHOUT ROWID",
    // A UTC day's sandbox time: the sandbox Worker's own log (`ms`, the estimate) and what
    // E2B billed, from its signed lifecycle events (the truth): ms, vCPU-ms and MB-ms.
    "CREATE TABLE sandbox_days (day TEXT PRIMARY KEY CHECK (length(day) = 8 " +
      "AND day NOT GLOB '*[^0-9]*'), ms INTEGER NOT NULL CHECK (ms >= 0), " +
      "billed_ms INTEGER NOT NULL DEFAULT 0 CHECK (billed_ms >= 0), " +
      "vcpu_ms INTEGER NOT NULL DEFAULT 0 CHECK (vcpu_ms >= 0), " +
      "mb_ms INTEGER NOT NULL DEFAULT 0 CHECK (mb_ms >= 0), " +
      // Executions counted with no id kept to check them against (`BILLED_KEPT` passed).
      "unverified INTEGER NOT NULL DEFAULT 0 CHECK (unverified >= 0)) WITHOUT ROWID",
    // E2B's executions already counted, each by 8 bytes of its execution id's SHA-256 (each
    // counted once, whichever of its events came first), and its event's time: kept while an
    // event that old is still taken (`BILLED_WINDOW_S`).
    "CREATE TABLE sandbox_billed (digest BLOB PRIMARY KEY CHECK (length(digest) = 8), " +
      "at INTEGER NOT NULL) WITHOUT ROWID",
    "CREATE INDEX sandbox_billed_by_age ON sandbox_billed (at)",
    // Each live sandbox's last execution counted, kept until its kill (a kill of a paused
    // sandbox may carry the pause's execution, however long after), with its id for
    // reconciling; the oldest dropped past `LIVE_KEPT`.
    "CREATE TABLE sandbox_live (sandbox_id TEXT PRIMARY KEY CHECK (length(sandbox_id) " +
      "BETWEEN 1 AND 128), digest BLOB NOT NULL CHECK (length(digest) = 8), " +
      "at INTEGER NOT NULL) WITHOUT ROWID",
    "CREATE INDEX sandbox_live_by_age ON sandbox_live (at)",
    // Every exported table's three capture triggers (changelog.ts): while a generation runs, a
    // change's row image goes to the change log, so the generation ends as the owner at E.
    // The changelog test holds each to `exported()`'s columns and keys.
    "CREATE TRIGGER object_owner_logged_insert AFTER INSERT ON object_owner WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'object_owner', 'row', json_object('only', NEW.only, 'owner', NEW.owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER object_owner_logged_update AFTER UPDATE ON object_owner WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'object_owner', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'object_owner', 'row', json_object('only', NEW.only, 'owner', NEW.owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER object_owner_logged_delete AFTER DELETE ON object_owner WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'object_owner', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_admission_logged_insert AFTER INSERT ON owner_admission WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_admission', 'row', json_object('only', NEW.only, 'state', NEW.state, 'reasons', NEW.reasons, 'tier', NEW.tier)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_admission_logged_update AFTER UPDATE ON owner_admission WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_admission', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_admission', 'row', json_object('only', NEW.only, 'state', NEW.state, 'reasons', NEW.reasons, 'tier', NEW.tier)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_admission_logged_delete AFTER DELETE ON owner_admission WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_admission', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_policy_logged_insert AFTER INSERT ON owner_policy WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_policy', 'row', json_object('only', NEW.only, 'generation', NEW.generation, 'digest', NEW.digest, 'document', NEW.document, 'egress_generation', NEW.egress_generation)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_policy_logged_update AFTER UPDATE ON owner_policy WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_policy', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_policy', 'row', json_object('only', NEW.only, 'generation', NEW.generation, 'digest', NEW.digest, 'document', NEW.document, 'egress_generation', NEW.egress_generation)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_policy_logged_delete AFTER DELETE ON owner_policy WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_policy', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_proposals_logged_insert AFTER INSERT ON policy_proposals WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'policy_proposals', 'row', json_object('request_id', NEW.request_id, 'digest', NEW.digest, 'document', NEW.document, 'at', NEW.at, 'applied_at', NEW.applied_at, 'proposer', NEW.proposer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_proposals_logged_update AFTER UPDATE ON policy_proposals WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'policy_proposals', 'key', json_array(OLD.request_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.request_id IS NEW.request_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'policy_proposals', 'row', json_object('request_id', NEW.request_id, 'digest', NEW.digest, 'document', NEW.document, 'at', NEW.at, 'applied_at', NEW.applied_at, 'proposer', NEW.proposer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_proposals_logged_delete AFTER DELETE ON policy_proposals WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'policy_proposals', 'key', json_array(OLD.request_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_receipts_logged_insert AFTER INSERT ON policy_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'policy_receipts', 'row', json_object('seq', NEW.seq, 'bucket', NEW.bucket, 'kind', NEW.kind, 'at', NEW.at, 'old_digest', NEW.old_digest, 'new_digest', NEW.new_digest, 'request_digest', NEW.request_digest, 'generation', NEW.generation, 'rule', NEW.rule, 'decision', NEW.decision, 'outcome', NEW.outcome)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_receipts_logged_update AFTER UPDATE ON policy_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'policy_receipts', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'policy_receipts', 'row', json_object('seq', NEW.seq, 'bucket', NEW.bucket, 'kind', NEW.kind, 'at', NEW.at, 'old_digest', NEW.old_digest, 'new_digest', NEW.new_digest, 'request_digest', NEW.request_digest, 'generation', NEW.generation, 'rule', NEW.rule, 'decision', NEW.decision, 'outcome', NEW.outcome)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER policy_receipts_logged_delete AFTER DELETE ON policy_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'policy_receipts', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_clients_logged_insert AFTER INSERT ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_clients_logged_update AFTER UPDATE ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_clients', 'key', json_array(OLD.client)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.client IS NEW.client); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_clients_logged_delete AFTER DELETE ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_clients', 'key', json_array(OLD.client)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER agent_cards_logged_insert AFTER INSERT ON agent_cards WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'agent_cards', 'row', json_object('card_id', NEW.card_id, 'client', NEW.client, 'family', NEW.family, 'source_ref', NEW.source_ref, 'generation', NEW.generation, 'authenticated_at', NEW.authenticated_at, 'request', NEW.request, 'digest', NEW.digest, 'filed_at', NEW.filed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER agent_cards_logged_update AFTER UPDATE ON agent_cards WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'agent_cards', 'key', json_array(OLD.card_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.card_id IS NEW.card_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'agent_cards', 'row', json_object('card_id', NEW.card_id, 'client', NEW.client, 'family', NEW.family, 'source_ref', NEW.source_ref, 'generation', NEW.generation, 'authenticated_at', NEW.authenticated_at, 'request', NEW.request, 'digest', NEW.digest, 'filed_at', NEW.filed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER agent_cards_logged_delete AFTER DELETE ON agent_cards WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'agent_cards', 'key', json_array(OLD.card_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER connections_logged_insert AFTER INSERT ON connections WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'connections', 'row', json_object('id', NEW.id, 'source', NEW.source, 'kind', NEW.kind, 'display_name', NEW.display_name, 'provider', NEW.provider, 'models', NEW.models, 'status', NEW.status, 'version', NEW.version, 'expires_at', NEW.expires_at, 'created_at', NEW.created_at, 'pending_until', NEW.pending_until, 'revoked_at', NEW.revoked_at, 'revoke_due', NEW.revoke_due, 'revoke_tries', NEW.revoke_tries, 'revocable', NEW.revocable, 'egress', NEW.egress)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER connections_logged_update AFTER UPDATE ON connections WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'connections', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'connections', 'row', json_object('id', NEW.id, 'source', NEW.source, 'kind', NEW.kind, 'display_name', NEW.display_name, 'provider', NEW.provider, 'models', NEW.models, 'status', NEW.status, 'version', NEW.version, 'expires_at', NEW.expires_at, 'created_at', NEW.created_at, 'pending_until', NEW.pending_until, 'revoked_at', NEW.revoked_at, 'revoke_due', NEW.revoke_due, 'revoke_tries', NEW.revoke_tries, 'revocable', NEW.revocable, 'egress', NEW.egress)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER connections_logged_delete AFTER DELETE ON connections WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'connections', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER engine_signins_logged_insert AFTER INSERT ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'engine_signins', 'row', json_object('engine', NEW.engine, 'signed_in', NEW.signed_in, 'models', NEW.models, 'checked_at', NEW.checked_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER engine_signins_logged_update AFTER UPDATE ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'engine_signins', 'key', json_array(OLD.engine)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.engine IS NEW.engine); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'engine_signins', 'row', json_object('engine', NEW.engine, 'signed_in', NEW.signed_in, 'models', NEW.models, 'checked_at', NEW.checked_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER engine_signins_logged_delete AFTER DELETE ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'engine_signins', 'key', json_array(OLD.engine)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_notices_logged_insert AFTER INSERT ON owner_notices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_notices', 'row', json_object('seq', NEW.seq, 'at', NEW.at, 'type', NEW.type, 'detail', NEW.detail)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_notices_logged_update AFTER UPDATE ON owner_notices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_notices', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_notices', 'row', json_object('seq', NEW.seq, 'at', NEW.at, 'type', NEW.type, 'detail', NEW.detail)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_notices_logged_delete AFTER DELETE ON owner_notices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_notices', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_entries_logged_insert AFTER INSERT ON file_entries WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_entries', 'row', json_object('parent', NEW.parent, 'name', NEW.name, 'kind', NEW.kind, 'version', NEW.version, 'content_id', NEW.content_id, 'size', NEW.size, 'mode', NEW.mode, 'mtime_ms', NEW.mtime_ms, 'writer', NEW.writer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_entries_logged_update AFTER UPDATE ON file_entries WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_entries', 'key', json_array(OLD.parent, OLD.name)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.parent IS NEW.parent AND OLD.name IS NEW.name); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_entries', 'row', json_object('parent', NEW.parent, 'name', NEW.name, 'kind', NEW.kind, 'version', NEW.version, 'content_id', NEW.content_id, 'size', NEW.size, 'mode', NEW.mode, 'mtime_ms', NEW.mtime_ms, 'writer', NEW.writer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_entries_logged_delete AFTER DELETE ON file_entries WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_entries', 'key', json_array(OLD.parent, OLD.name)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_history_logged_insert AFTER INSERT ON file_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_history', 'row', json_object('version', NEW.version, 'path', NEW.path, 'op', NEW.op, 'kind', NEW.kind, 'content_id', NEW.content_id, 'size', NEW.size, 'mode', NEW.mode, 'writer', NEW.writer, 'at', NEW.at, 'prune_after', NEW.prune_after, 'released', NEW.released)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_history_logged_update AFTER UPDATE ON file_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_history', 'key', json_array(OLD.version)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.version IS NEW.version); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_history', 'row', json_object('version', NEW.version, 'path', NEW.path, 'op', NEW.op, 'kind', NEW.kind, 'content_id', NEW.content_id, 'size', NEW.size, 'mode', NEW.mode, 'writer', NEW.writer, 'at', NEW.at, 'prune_after', NEW.prune_after, 'released', NEW.released)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_history_logged_delete AFTER DELETE ON file_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_history', 'key', json_array(OLD.version)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_temps_logged_insert AFTER INSERT ON file_temps WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_temps', 'row', json_object('name', NEW.name, 'expires_at', NEW.expires_at, 'writer', NEW.writer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_temps_logged_update AFTER UPDATE ON file_temps WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_temps', 'key', json_array(OLD.name)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.name IS NEW.name); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_temps', 'row', json_object('name', NEW.name, 'expires_at', NEW.expires_at, 'writer', NEW.writer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_temps_logged_delete AFTER DELETE ON file_temps WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_temps', 'key', json_array(OLD.name)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_contents_logged_insert AFTER INSERT ON file_contents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_contents', 'row', json_object('content_id', NEW.content_id, 'size', NEW.size, 'inline', CASE WHEN NEW.inline IS NULL THEN NULL ELSE hex(NEW.inline) END, 'refs', NEW.refs)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_contents_logged_update AFTER UPDATE ON file_contents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_contents', 'key', json_array(OLD.content_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.content_id IS NEW.content_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_contents', 'row', json_object('content_id', NEW.content_id, 'size', NEW.size, 'inline', CASE WHEN NEW.inline IS NULL THEN NULL ELSE hex(NEW.inline) END, 'refs', NEW.refs)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_contents_logged_delete AFTER DELETE ON file_contents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_contents', 'key', json_array(OLD.content_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_content_chunks_logged_insert AFTER INSERT ON file_content_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_content_chunks', 'row', json_object('content_id', NEW.content_id, 'idx', NEW.idx, 'sha256', NEW.sha256)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_content_chunks_logged_update AFTER UPDATE ON file_content_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_content_chunks', 'key', json_array(OLD.content_id, OLD.idx)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.content_id IS NEW.content_id AND OLD.idx IS NEW.idx); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_content_chunks', 'row', json_object('content_id', NEW.content_id, 'idx', NEW.idx, 'sha256', NEW.sha256)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_content_chunks_logged_delete AFTER DELETE ON file_content_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_content_chunks', 'key', json_array(OLD.content_id, OLD.idx)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_chunks_logged_insert AFTER INSERT ON file_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_chunks', 'row', json_object('sha256', NEW.sha256, 'size', NEW.size, 'state', NEW.state, 'stored', NEW.stored, 'refs', NEW.refs, 'holds', NEW.holds, 'gc_after', NEW.gc_after, 'holder', NEW.holder)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_chunks_logged_update AFTER UPDATE ON file_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_chunks', 'key', json_array(OLD.sha256)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.sha256 IS NEW.sha256); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'file_chunks', 'row', json_object('sha256', NEW.sha256, 'size', NEW.size, 'state', NEW.state, 'stored', NEW.stored, 'refs', NEW.refs, 'holds', NEW.holds, 'gc_after', NEW.gc_after, 'holder', NEW.holder)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER file_chunks_logged_delete AFTER DELETE ON file_chunks WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'file_chunks', 'key', json_array(OLD.sha256)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_rows_logged_insert AFTER INSERT ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_rows', 'row', json_object('collection', NEW.collection, 'row_id', NEW.row_id, 'revision', NEW.revision, 'seq', NEW.seq, 'etag', NEW.etag, 'writer', NEW.writer, 'private', NEW.private, 'body', NEW.body, 'updated_at', NEW.updated_at, 'creator', NEW.creator, 'change', NEW.change, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_rows_logged_update AFTER UPDATE ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_rows', 'key', json_array(OLD.collection, OLD.row_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.collection IS NEW.collection AND OLD.row_id IS NEW.row_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_rows', 'row', json_object('collection', NEW.collection, 'row_id', NEW.row_id, 'revision', NEW.revision, 'seq', NEW.seq, 'etag', NEW.etag, 'writer', NEW.writer, 'private', NEW.private, 'body', NEW.body, 'updated_at', NEW.updated_at, 'creator', NEW.creator, 'change', NEW.change, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_rows_logged_delete AFTER DELETE ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_rows', 'key', json_array(OLD.collection, OLD.row_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_insert AFTER INSERT ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'change', NEW.change, 'private_writer', NEW.private_writer, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_update AFTER UPDATE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.collection, OLD.key, OLD.revision)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.collection IS NEW.collection AND OLD.key IS NEW.key AND OLD.revision IS NEW.revision); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'change', NEW.change, 'private_writer', NEW.private_writer, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_delete AFTER DELETE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.collection, OLD.key, OLD.revision)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_seqs_logged_insert AFTER INSERT ON collection_seqs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_seqs', 'row', json_object('collection', NEW.collection, 'seq', NEW.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_seqs_logged_update AFTER UPDATE ON collection_seqs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_seqs', 'key', json_array(OLD.collection)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.collection IS NEW.collection); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_seqs', 'row', json_object('collection', NEW.collection, 'seq', NEW.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_seqs_logged_delete AFTER DELETE ON collection_seqs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_seqs', 'key', json_array(OLD.collection)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_clock_logged_insert AFTER INSERT ON collection_clock WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_clock', 'row', json_object('only', NEW.only, 'change', NEW.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_clock_logged_update AFTER UPDATE ON collection_clock WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_clock', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_clock', 'row', json_object('only', NEW.only, 'change', NEW.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_clock_logged_delete AFTER DELETE ON collection_clock WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_clock', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_insert AFTER INSERT ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_agents', 'row', json_object('agent_id', NEW.agent_id, 'command_center_id', NEW.command_center_id, 'outside_client', NEW.outside_client, 'outside_family', NEW.outside_family, 'source', NEW.source, 'source_ref', NEW.source_ref, 'display_name', NEW.display_name, 'delivery_method', NEW.delivery_method, 'recipe_id', NEW.recipe_id, 'revision', NEW.revision, 'disabled_reason', NEW.disabled_reason, 'created_at', NEW.created_at, 'max_wakes_per_hour', NEW.max_wakes_per_hour, 'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_update AFTER UPDATE ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_agents', 'row', json_object('agent_id', NEW.agent_id, 'command_center_id', NEW.command_center_id, 'outside_client', NEW.outside_client, 'outside_family', NEW.outside_family, 'source', NEW.source, 'source_ref', NEW.source_ref, 'display_name', NEW.display_name, 'delivery_method', NEW.delivery_method, 'recipe_id', NEW.recipe_id, 'revision', NEW.revision, 'disabled_reason', NEW.disabled_reason, 'created_at', NEW.created_at, 'max_wakes_per_hour', NEW.max_wakes_per_hour, 'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_delete AFTER DELETE ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER native_agents_logged_insert AFTER INSERT ON native_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'native_agents', 'row', json_object('agent_id', NEW.agent_id, 'agent', NEW.agent, 'created_at', NEW.created_at, 'retired_at', NEW.retired_at, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER native_agents_logged_update AFTER UPDATE ON native_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'native_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'native_agents', 'row', json_object('agent_id', NEW.agent_id, 'agent', NEW.agent, 'created_at', NEW.created_at, 'retired_at', NEW.retired_at, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER native_agents_logged_delete AFTER DELETE ON native_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'native_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_insert AFTER INSERT ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'command_center_id', NEW.command_center_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_update AFTER UPDATE ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_messages', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'command_center_id', NEW.command_center_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_delete AFTER DELETE ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_messages', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER message_bodies_logged_insert AFTER INSERT ON message_bodies WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'message_bodies', 'row', json_object('message_id', NEW.message_id, 'room_id', NEW.room_id, 'body', NEW.body, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'meta_bytes', NEW.meta_bytes)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER message_bodies_logged_update AFTER UPDATE ON message_bodies WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'message_bodies', 'key', json_array(OLD.message_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.message_id IS NEW.message_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'message_bodies', 'row', json_object('message_id', NEW.message_id, 'room_id', NEW.room_id, 'body', NEW.body, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'meta_bytes', NEW.meta_bytes)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER message_bodies_logged_delete AFTER DELETE ON message_bodies WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'message_bodies', 'key', json_array(OLD.message_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_insert AFTER INSERT ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_update AFTER UPDATE ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_recipients', 'key', json_array(OLD.message_id, OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.message_id IS NEW.message_id AND OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_delete AFTER DELETE ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_recipients', 'key', json_array(OLD.message_id, OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_receipts_logged_insert AFTER INSERT ON ledger_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_receipts', 'row', json_object('seq', NEW.seq, 'agent_id', NEW.agent_id, 'kind', NEW.kind, 'ref', NEW.ref, 'at', NEW.at, 'detail_json', NEW.detail_json)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_receipts_logged_update AFTER UPDATE ON ledger_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_receipts', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_receipts', 'row', json_object('seq', NEW.seq, 'agent_id', NEW.agent_id, 'kind', NEW.kind, 'ref', NEW.ref, 'at', NEW.at, 'detail_json', NEW.detail_json)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_receipts_logged_delete AFTER DELETE ON ledger_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_receipts', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_readers_logged_insert AFTER INSERT ON ledger_readers WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_readers', 'row', json_object('reader', NEW.reader, 'through_seq', NEW.through_seq, 'acked_at', NEW.acked_at, 'unacked', NEW.unacked)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_readers_logged_update AFTER UPDATE ON ledger_readers WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_readers', 'key', json_array(OLD.reader)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.reader IS NEW.reader); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_readers', 'row', json_object('reader', NEW.reader, 'through_seq', NEW.through_seq, 'acked_at', NEW.acked_at, 'unacked', NEW.unacked)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_readers_logged_delete AFTER DELETE ON ledger_readers WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_readers', 'key', json_array(OLD.reader)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_spend_logged_insert AFTER INSERT ON model_spend WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'model_spend', 'row', json_object('period', NEW.period, 'source', NEW.source, 'cost', NEW.cost)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_spend_logged_update AFTER UPDATE ON model_spend WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'model_spend', 'key', json_array(OLD.period, OLD.source)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.period IS NEW.period AND OLD.source IS NEW.source); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'model_spend', 'row', json_object('period', NEW.period, 'source', NEW.source, 'cost', NEW.cost)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_spend_logged_delete AFTER DELETE ON model_spend WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'model_spend', 'key', json_array(OLD.period, OLD.source)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_reservations_logged_insert AFTER INSERT ON model_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'model_reservations', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'run', NEW.run, 'connection_id', NEW.connection_id, 'source', NEW.source, 'model', NEW.model, 'state', NEW.state, 'rule', NEW.rule, 'max_output_tokens', NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, 'est_cost', NEW.est_cost, 'tokens', NEW.tokens, 'cost', NEW.cost, 'policy_generation', NEW.policy_generation, 'day', NEW.day, 'month', NEW.month, 'created_at', NEW.created_at, 'settled_at', NEW.settled_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_reservations_logged_update AFTER UPDATE ON model_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'model_reservations', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'model_reservations', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'run', NEW.run, 'connection_id', NEW.connection_id, 'source', NEW.source, 'model', NEW.model, 'state', NEW.state, 'rule', NEW.rule, 'max_output_tokens', NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, 'est_cost', NEW.est_cost, 'tokens', NEW.tokens, 'cost', NEW.cost, 'policy_generation', NEW.policy_generation, 'day', NEW.day, 'month', NEW.month, 'created_at', NEW.created_at, 'settled_at', NEW.settled_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER model_reservations_logged_delete AFTER DELETE ON model_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'model_reservations', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_logged_insert AFTER INSERT ON egress_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'egress_reservations', 'row', json_object('id', NEW.id, 'lease_id', NEW.lease_id, 'epoch', NEW.epoch, 'run', NEW.run, 'source', NEW.source, 'charge', NEW.charge, 'rule', NEW.rule, 'max_output_tokens', NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, 'est_cost', NEW.est_cost, 'tokens', NEW.tokens, 'cost', NEW.cost, 'day', NEW.day, 'month', NEW.month, 'served', NEW.served, 'connection_id', NEW.connection_id, 'version', NEW.version, 'method', NEW.method, 'path', NEW.path, 'generation', NEW.generation, 'bytes_hint', NEW.bytes_hint, 'opened_at', NEW.opened_at, 'beat_at', NEW.beat_at, 'state', NEW.state, 'code', NEW.code, 'ended', NEW.ended, 'outcome', NEW.outcome, 'status', NEW.status, 'bytes', NEW.bytes, 'settled_at', NEW.settled_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_logged_update AFTER UPDATE ON egress_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'egress_reservations', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'egress_reservations', 'row', json_object('id', NEW.id, 'lease_id', NEW.lease_id, 'epoch', NEW.epoch, 'run', NEW.run, 'source', NEW.source, 'charge', NEW.charge, 'rule', NEW.rule, 'max_output_tokens', NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, 'est_cost', NEW.est_cost, 'tokens', NEW.tokens, 'cost', NEW.cost, 'day', NEW.day, 'month', NEW.month, 'served', NEW.served, 'connection_id', NEW.connection_id, 'version', NEW.version, 'method', NEW.method, 'path', NEW.path, 'generation', NEW.generation, 'bytes_hint', NEW.bytes_hint, 'opened_at', NEW.opened_at, 'beat_at', NEW.beat_at, 'state', NEW.state, 'code', NEW.code, 'ended', NEW.ended, 'outcome', NEW.outcome, 'status', NEW.status, 'bytes', NEW.bytes, 'settled_at', NEW.settled_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_logged_delete AFTER DELETE ON egress_reservations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'egress_reservations', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'sandbox_wait', NEW.sandbox_wait)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'sandbox_wait', NEW.sandbox_wait)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_delete AFTER DELETE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_inputs_logged_insert AFTER INSERT ON run_inputs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_inputs', 'row', json_object('run', NEW.run, 'prompt', NEW.prompt, 'bytes', NEW.bytes, 'origin', NEW.origin)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_inputs_logged_update AFTER UPDATE ON run_inputs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'run_inputs', 'key', json_array(OLD.run)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.run IS NEW.run); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_inputs', 'row', json_object('run', NEW.run, 'prompt', NEW.prompt, 'bytes', NEW.bytes, 'origin', NEW.origin)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_inputs_logged_delete AFTER DELETE ON run_inputs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'run_inputs', 'key', json_array(OLD.run)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_schedules_logged_insert AFTER INSERT ON run_schedules WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_schedules', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'input', NEW.input, 'trigger', NEW.trigger, 'cron', NEW.cron, 'next_at', NEW.next_at, 'client', NEW.client, 'stamp', NEW.stamp, 'origin', NEW.origin, 'last_run', NEW.last_run, 'last_error', NEW.last_error, 'created_at', NEW.created_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_schedules_logged_update AFTER UPDATE ON run_schedules WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'run_schedules', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_schedules', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'input', NEW.input, 'trigger', NEW.trigger, 'cron', NEW.cron, 'next_at', NEW.next_at, 'client', NEW.client, 'stamp', NEW.stamp, 'origin', NEW.origin, 'last_run', NEW.last_run, 'last_error', NEW.last_error, 'created_at', NEW.created_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_schedules_logged_delete AFTER DELETE ON run_schedules WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'run_schedules', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER conversations_logged_insert AFTER INSERT ON conversations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'conversations', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'source', NEW.source, 'client', NEW.client, 'session_id', NEW.session_id, 'last_run', NEW.last_run, 'created_at', NEW.created_at, 'last_at', NEW.last_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER conversations_logged_update AFTER UPDATE ON conversations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'conversations', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'conversations', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'source', NEW.source, 'client', NEW.client, 'session_id', NEW.session_id, 'last_run', NEW.last_run, 'created_at', NEW.created_at, 'last_at', NEW.last_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER conversations_logged_delete AFTER DELETE ON conversations WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'conversations', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    // The one storage number (founder, 2026-11-03): a body kept inline in its row is user
    // content too, counted in `body_bytes`, owner-wide and in its writer's files scope (its
    // `filer`), so the tier's storage holds every byte a user stores wherever it lives.
    "CREATE TRIGGER collection_rows_inline_added AFTER INSERT ON collection_rows WHEN NEW.content_id IS NULL " +
      "AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_rows_inline_removed AFTER DELETE ON collection_rows WHEN OLD.content_id IS NULL " +
      "AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_rows_inline_came AFTER UPDATE OF body_bytes, content_id, filer ON collection_rows " +
      "WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_rows_inline_went AFTER UPDATE OF body_bytes, content_id, filer ON collection_rows " +
      "WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_history_inline_added AFTER INSERT ON collection_history WHEN NEW.content_id IS NULL " +
      "AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_history_inline_removed AFTER DELETE ON collection_history WHEN OLD.content_id IS NULL " +
      "AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_history_inline_came AFTER UPDATE OF body_bytes, content_id, filer ON collection_history " +
      "WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_history_inline_went AFTER UPDATE OF body_bytes, content_id, filer ON collection_history " +
      "WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER message_bodies_inline_added AFTER INSERT ON message_bodies WHEN NEW.content_id IS NULL " +
      "AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER message_bodies_inline_removed AFTER DELETE ON message_bodies WHEN OLD.content_id IS NULL " +
      "AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER message_bodies_inline_came AFTER UPDATE OF body_bytes, content_id, filer ON message_bodies " +
      "WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER message_bodies_inline_went AFTER UPDATE OF body_bytes, content_id, filer ON message_bodies " +
      "WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    // A message's lines past its body: the one number counts mail at
    // its real bytes, hot as archived.
    "CREATE TRIGGER message_bodies_meta_added AFTER INSERT ON message_bodies WHEN NEW.meta_bytes > 0 " +
      "BEGIN UPDATE file_space SET body_bytes = body_bytes + NEW.meta_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.meta_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER message_bodies_meta_removed AFTER DELETE ON message_bodies WHEN OLD.meta_bytes > 0 " +
      "BEGIN UPDATE file_space SET body_bytes = body_bytes - OLD.meta_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.meta_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    // Part 16: the doors' records in the owner's object. `owner_keys`, the key store
    // (`keys.ts`): each API key's id, name, mint time, last use and revoke, its row only while
    // its owner-set grant row stands (its `client`), so the owner's list and its erasure can
    // enumerate them. `inbound_bindings` (`inbound.ts`): each inbound event source, its agent,
    // its revision, the directory route the doors keep for it, an owner-held proof and its
    // secret, and its breaker. Both are exported, so each is logged as the rest are.
    "CREATE TABLE owner_keys (key_id TEXT PRIMARY KEY CHECK (length(key_id) = 16 AND " +
      "key_id NOT GLOB '*[^0-9a-f]*'), client TEXT NOT NULL UNIQUE CHECK " +
      "(length(client) = 64), name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80), " +
      "created_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER)",
    "CREATE TABLE inbound_bindings (binding_id TEXT PRIMARY KEY CHECK " +
      "(length(binding_id) = 32), kind TEXT NOT NULL CHECK (kind IN ('capability', " +
      "'shared')), agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 64), " +
      "enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)), revision INTEGER NOT NULL " +
      "CHECK (revision >= 1), route TEXT NOT NULL UNIQUE CHECK (length(route) <= 160), " +
      "profile TEXT CHECK (profile IS NULL OR length(profile) <= 1024), " +
      "secret TEXT CHECK (secret IS NULL OR length(secret) <= 4096), " +
      "failures TEXT NOT NULL DEFAULT '[]' CHECK (length(failures) <= 64), " +
      "tripped INTEGER NOT NULL DEFAULT 0 CHECK (tripped IN (0, 1)), " +
      "created_at INTEGER NOT NULL, changed_at INTEGER NOT NULL)",
    "CREATE TRIGGER owner_keys_logged_insert AFTER INSERT ON owner_keys WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_keys', 'row', json_object('key_id', NEW.key_id, 'client', NEW.client, 'name', NEW.name, 'created_at', NEW.created_at, 'last_used_at', NEW.last_used_at, 'revoked_at', NEW.revoked_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_keys_logged_update AFTER UPDATE ON owner_keys WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_keys', 'key', json_array(OLD.key_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.key_id IS NEW.key_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_keys', 'row', json_object('key_id', NEW.key_id, 'client', NEW.client, 'name', NEW.name, 'created_at', NEW.created_at, 'last_used_at', NEW.last_used_at, 'revoked_at', NEW.revoked_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_keys_logged_delete AFTER DELETE ON owner_keys WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_keys', 'key', json_array(OLD.key_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER inbound_bindings_logged_insert AFTER INSERT ON inbound_bindings WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'inbound_bindings', 'row', json_object('binding_id', NEW.binding_id, 'kind', NEW.kind, 'agent', NEW.agent, 'enabled', NEW.enabled, 'revision', NEW.revision, 'profile', NEW.profile, 'failures', NEW.failures, 'tripped', NEW.tripped, 'created_at', NEW.created_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER inbound_bindings_logged_update AFTER UPDATE ON inbound_bindings WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'inbound_bindings', 'key', json_array(OLD.binding_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.binding_id IS NEW.binding_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'inbound_bindings', 'row', json_object('binding_id', NEW.binding_id, 'kind', NEW.kind, 'agent', NEW.agent, 'enabled', NEW.enabled, 'revision', NEW.revision, 'profile', NEW.profile, 'failures', NEW.failures, 'tripped', NEW.tripped, 'created_at', NEW.created_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER inbound_bindings_logged_delete AFTER DELETE ON inbound_bindings WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'inbound_bindings', 'key', json_array(OLD.binding_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    // Part 17: the vendor's own sign-in inside a sandbox (`signins.ts`).
    // `sandbox_signins`: the sign-in in progress, one an authority, holding that sandbox's
    // lease, its latest prompt (the vendor's URL and code, never a token) and its runner's
    // last beat; gone at its end. `platform_signins`: the served records whose vendor sign-in
    // the control record switches on, as the binder or the lane last read them.
    "CREATE TABLE sandbox_signins (authority TEXT PRIMARY KEY CHECK (authority = 'owner' " +
      "OR (length(authority) = 64 AND authority NOT GLOB '*[^0-9a-f]*')), " +
      "id TEXT NOT NULL UNIQUE CHECK (length(id) = 35 AND id GLOB 'si_*'), " +
      "engine TEXT NOT NULL CHECK (length(engine) BETWEEN 1 AND 64), " +
      "mode TEXT NOT NULL CHECK (mode IN ('in', 'out')), " +
      "region TEXT CHECK (region IS NULL OR length(region) BETWEEN 1 AND 64), " +
      "lease_id TEXT NOT NULL CHECK (length(lease_id) = 32), epoch INTEGER NOT NULL, " +
      "state TEXT NOT NULL CHECK (state IN ('starting', 'open', 'code_sent', 'signed_in', " +
      "'signed_out', 'failed', 'cancelled', 'refused', 'expired')), " +
      "url TEXT CHECK (url IS NULL OR length(url) <= 8000), " +
      "code TEXT CHECK (code IS NULL OR length(code) <= 16), " +
      "accepts_code INTEGER NOT NULL DEFAULT 0 CHECK (accepts_code IN (0, 1)), " +
      "started_at REAL NOT NULL, beat_at REAL NOT NULL) WITHOUT ROWID",
    "CREATE TRIGGER sandbox_signins_full BEFORE INSERT ON sandbox_signins WHEN (SELECT " +
      "COUNT(*) FROM sandbox_signins) >= 1000 BEGIN SELECT RAISE(ABORT, " +
      "'sandbox_signins_full: 1000 sign-ins are live'); END",
    "CREATE TABLE platform_signins (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "engines TEXT NOT NULL CHECK (length(engines) <= 256 " +
      "AND engines NOT GLOB '*[^a-z0-9_,-]*'), read_at REAL NOT NULL)",
    // Part 18: the archive (`segments.ts`). `archive_segments`: one row a
    // segment, its fence: the stream, its key range and time, its records, its content (a
    // files-plane content the row names, counted as a placed body is), its trailer's range,
    // and a bloom of the agents its rooms name; a segment never changes, a rewrite makes a
    // new one. `archive_moves`: a stream's move in flight, between its two units.
    // `archive_purges`: an agent deleted while segments may hold its mail, until the lane has
    // rewritten each; reads and the export drop its rooms at once. `ledger_ids`: the key a
    // message's id carries its seq under.
    "CREATE TABLE archive_segments (segment INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "stream TEXT NOT NULL CHECK (stream IN ('mail')), first_key INTEGER NOT NULL, " +
      "last_key INTEGER NOT NULL CHECK (last_key >= first_key), first_at REAL NOT NULL, " +
      "last_at REAL NOT NULL, records INTEGER NOT NULL CHECK (records >= 1), " +
      "bytes INTEGER NOT NULL CHECK (bytes >= 1), " +
      "content_id TEXT NOT NULL CHECK (length(content_id) = 64), " +
      "filer TEXT NOT NULL CHECK (filer = 'owner'), " +
      "trailer_offset INTEGER NOT NULL CHECK (trailer_offset >= 0), " +
      "trailer_bytes INTEGER NOT NULL CHECK (trailer_bytes >= 1), " +
      "members TEXT NOT NULL CHECK (length(members) = 128 AND members NOT GLOB " +
      "'*[^0-9a-f]*'), made_at REAL NOT NULL)",
    "CREATE INDEX archive_segments_by_last ON archive_segments (stream, last_key)",
    // The segments under the least (`SEGMENT_LEAST_BYTES`), found at once: at most one
    // stands at a time, the lone one or the one a bounded rewrite left for the next pass
    // (compaction across passes, derived from the fences alone).
    "CREATE INDEX archive_segments_small ON archive_segments (bytes) WHERE bytes < 8388608",
    "CREATE TRIGGER archive_segments_placed AFTER INSERT ON archive_segments " +
      "BEGIN UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER archive_segments_unplaced AFTER DELETE ON archive_segments " +
      "BEGIN UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER archive_segments_kept BEFORE UPDATE ON archive_segments " +
      "BEGIN SELECT RAISE(ABORT, 'a segment never changes; a rewrite makes a new one'); END",
    // No two segments of a stream overlap in key range: a lookup by key finds at most one,
    // and the chain read's frontier is the next segment's first key.
    "CREATE TRIGGER archive_segments_disjoint BEFORE INSERT ON archive_segments " +
      "WHEN EXISTS (SELECT 1 FROM archive_segments WHERE stream = NEW.stream AND " +
      "last_key >= NEW.first_key AND first_key <= NEW.last_key) BEGIN SELECT RAISE(ABORT, " +
      "'archive segments never overlap in key range'); END",
    "CREATE TABLE archive_moves (stream TEXT PRIMARY KEY CHECK (stream IN ('mail', " +
      "'rewrite')), intent_id TEXT NOT NULL CHECK (length(intent_id) = 32), " +
      "digest TEXT NOT NULL CHECK (length(digest) = 64), started_at REAL NOT NULL, " +
      // The stored figure before the move, which its second unit may not leave it above.
      "stored_before INTEGER NOT NULL CHECK (stored_before >= 0))",
    "CREATE TABLE archive_purges (agent_id TEXT PRIMARY KEY CHECK (length(agent_id) " +
      "BETWEEN 1 AND 64), at REAL NOT NULL, " +
      "next_segment INTEGER NOT NULL DEFAULT 0 CHECK (next_segment >= 0))",
    "CREATE TABLE ledger_ids (only INTEGER PRIMARY KEY CHECK (only = 1), " +
      "id_key TEXT NOT NULL CHECK (length(id_key) = 64 AND id_key NOT GLOB '*[^0-9a-f]*'))",
    "CREATE TRIGGER archive_segments_logged_insert AFTER INSERT ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_segments', 'row', json_object('segment', NEW.segment, 'stream', NEW.stream, 'first_key', NEW.first_key, 'last_key', NEW.last_key, 'first_at', NEW.first_at, 'last_at', NEW.last_at, 'records', NEW.records, 'bytes', NEW.bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'trailer_offset', NEW.trailer_offset, 'trailer_bytes', NEW.trailer_bytes, 'members', NEW.members, 'made_at', NEW.made_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_segments_logged_update AFTER UPDATE ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_segments', 'key', json_array(OLD.segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.segment IS NEW.segment); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_segments', 'row', json_object('segment', NEW.segment, 'stream', NEW.stream, 'first_key', NEW.first_key, 'last_key', NEW.last_key, 'first_at', NEW.first_at, 'last_at', NEW.last_at, 'records', NEW.records, 'bytes', NEW.bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'trailer_offset', NEW.trailer_offset, 'trailer_bytes', NEW.trailer_bytes, 'members', NEW.members, 'made_at', NEW.made_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_segments_logged_delete AFTER DELETE ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_segments', 'key', json_array(OLD.segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_insert AFTER INSERT ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_purges', 'row', json_object('agent_id', NEW.agent_id, 'at', NEW.at, 'next_segment', NEW.next_segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_update AFTER UPDATE ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_purges', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_purges', 'row', json_object('agent_id', NEW.agent_id, 'at', NEW.at, 'next_segment', NEW.next_segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_delete AFTER DELETE ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_purges', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_ids_logged_insert AFTER INSERT ON ledger_ids WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_ids', 'row', json_object('only', NEW.only, 'id_key', NEW.id_key)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_ids_logged_update AFTER UPDATE ON ledger_ids WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_ids', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_ids', 'row', json_object('only', NEW.only, 'id_key', NEW.id_key)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_ids_logged_delete AFTER DELETE ON ledger_ids WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_ids', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 2, after the baseline: a sandbox sync's own uploads name their lease (`files.ts`
  // `#endUploads`), so a lease that ends lets go of its sync's open uploads alone, never its
  // client's own writes. No index: the open uploads are at most `MAX_OPEN_INTENTS` rows.
  // `file_intents` is kept out of the export (uploads in flight, `NOT_EXPORTED`), so the
  // column needs no capture trigger.
  Object.freeze([
    "ALTER TABLE file_intents ADD COLUMN lease TEXT CHECK (lease IS NULL OR " +
      "(length(lease) = 32 AND lease NOT GLOB '*[^0-9a-f]*'))",
  ]),
  // 3, after STORE's 2: the starter package (starter.ts): a receipt for each path of the
  // carried package (at most `STARTER_FILES_MAX`, its files and retired paths together; any
  // other path loses its receipt at the next pass), and the one row of the version last
  // reconciled whole, its retry and the version whose failure the owner was told of. Both
  // are the owner's own state, exported (`export.ts`) and so captured into a generation as
  // they change: a restored owner keeps its receipts, so its edited files stay its own.
  Object.freeze([
    "CREATE TABLE starter_receipts (path TEXT PRIMARY KEY CHECK (length(CAST(path AS BLOB)) " +
      "<= 4096), version INTEGER NOT NULL CHECK (version >= 0), class TEXT NOT NULL CHECK " +
      "(class IN ('managed', 'personal')), state TEXT NOT NULL CHECK (state IN ('installed', " +
      "'edited', 'deleted', 'proposed')), installed TEXT CHECK (installed IS NULL OR " +
      "length(installed) = 64), offered TEXT CHECK (offered IS NULL OR length(offered) = 64)) " +
      "WITHOUT ROWID",
    "CREATE TABLE starter_state (only INTEGER PRIMARY KEY CHECK (only = 1), version INTEGER " +
      "NOT NULL CHECK (version >= 0), retry_at REAL, noticed INTEGER)",
    "CREATE TRIGGER starter_receipts_logged_insert AFTER INSERT ON starter_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'starter_receipts', 'row', json_object('path', NEW.path, 'version', NEW.version, 'class', NEW.class, 'state', NEW.state, 'installed', NEW.installed, 'offered', NEW.offered)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER starter_receipts_logged_update AFTER UPDATE ON starter_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'starter_receipts', 'key', json_array(OLD.path)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.path IS NEW.path); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'starter_receipts', 'row', json_object('path', NEW.path, 'version', NEW.version, 'class', NEW.class, 'state', NEW.state, 'installed', NEW.installed, 'offered', NEW.offered)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER starter_receipts_logged_delete AFTER DELETE ON starter_receipts WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'starter_receipts', 'key', json_array(OLD.path)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER starter_state_logged_insert AFTER INSERT ON starter_state WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'starter_state', 'row', json_object('only', NEW.only, 'version', NEW.version, 'retry_at', NEW.retry_at, 'noticed', NEW.noticed)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER starter_state_logged_update AFTER UPDATE ON starter_state WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'starter_state', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.only IS NEW.only); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'starter_state', 'row', json_object('only', NEW.only, 'version', NEW.version, 'retry_at', NEW.retry_at, 'noticed', NEW.noticed)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER starter_state_logged_delete AFTER DELETE ON starter_state WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'starter_state', 'key', json_array(OLD.only)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 4: which of `apps.json`'s vendors an MCP client is,
  // as its sign-in knew it (`contract/src/apps.ts`): an app's id, verified (1) by its CIMD
  // host or named (0) by its self-declared name; null when none matched, and for an API
  // key. `agents_list` answers the owner's connected apps from it. The table is exported,
  // so its capture triggers that write rows are made again with the two columns.
  Object.freeze([
    "ALTER TABLE outside_clients ADD COLUMN vendor TEXT CHECK (vendor IS NULL OR " +
      "(length(vendor) BETWEEN 1 AND 32 AND vendor NOT GLOB '*[^a-z0-9-]*'))",
    "ALTER TABLE outside_clients ADD COLUMN vendor_verified INTEGER NOT NULL DEFAULT 0 " +
      "CHECK (vendor_verified IN (0, 1) AND (vendor IS NOT NULL OR vendor_verified = 0))",
    "DROP TRIGGER outside_clients_logged_insert",
    "DROP TRIGGER outside_clients_logged_update",
    "CREATE TRIGGER outside_clients_logged_insert AFTER INSERT ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision, 'vendor', NEW.vendor, 'vendor_verified', NEW.vendor_verified)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_clients_logged_update AFTER UPDATE ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_clients', 'key', json_array(OLD.client)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.client IS NEW.client); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision, 'vendor', NEW.vendor, 'vendor_verified', NEW.vendor_verified)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 5: a live lease's network re-applied under a newer egress
  // generation (`Launcher.reapply`): the generation a re-apply is out with, whose calls are
  // admitted under it too; and the lane's retry clock, when the last was sent or failed
  // and under which generation.
  // `sandbox_leases` is kept out of the export (`NOT_EXPORTED`), so no capture trigger.
  Object.freeze([
    "ALTER TABLE sandbox_leases ADD COLUMN network_pending INTEGER CHECK (network_pending IS " +
      "NULL OR network_pending >= 1)",
    "ALTER TABLE sandbox_leases ADD COLUMN network_tried_at REAL",
    "ALTER TABLE sandbox_leases ADD COLUMN network_tried_generation INTEGER",
  ]),
  // 6 (d3 §N): the policy document's new shape, its `egress` table
  // and the optional tables (`contract/src/policy-document.ts`), with no `entries` or `spend`.
  // The old default document becomes the new default, its generation kept, since nothing it
  // says changed. Any other document has no new shape SQL can write, its digest being
  // SHA-256, so the trigger refuses the migration and the object stops loudly rather than
  // keep a document its validator refuses. The platform is dark: none is held. The trigger
  // holds the stored text as well as its digest, so a row whose digest no longer matches its
  // document stops here too, rather than have its document replaced unread.
  Object.freeze([
    "CREATE TRIGGER policy_reshape_refused BEFORE UPDATE ON owner_policy WHEN OLD.digest != " +
      "'sha256:b8a7d8f3763ebeadaace95e5a634ffa3954f88b9a75061b061e21e65222d151c' OR " +
      "OLD.document != '{\"egress\":{\"destinations\":[],\"mode\":\"open\"},\"entries\":[]," +
      "\"spend\":{\"ask_above\":null,\"daily\":null,\"monthly\":null,\"source_ceilings\":{}," +
      "\"transaction\":null}}' BEGIN " +
      "SELECT RAISE(ABORT, 'the owner policy is not the old default document, which alone " +
      "has a new shape here'); END",
    "UPDATE owner_policy SET digest = " +
      "'sha256:f90862c9625ff981a8a7a0a5604579eadad9e1787c3ac869045362377960c090', " +
      "document = '{\"egress\":{\"destinations\":[],\"mode\":\"open\"}}'",
    "DROP TRIGGER policy_reshape_refused",
  ]),
  // 7: every history entry keyed by the owner-wide change its write ticked, linked to the
  // entry it follows (`prev`), and a delete's or clear's entry moved to its own table,
  // `collection_erasures`, keyed the same way, so the feed reads deletions as a range of that
  // key and an erase never drops an earlier deletion. A rebuild: SQLite changes no CHECK in place.
  // The old table is renamed with its taking-back triggers, the new tables made with their charge,
  // placement and inline triggers, the entries copied, and the old ones deleted, so each counter
  // and content reference goes up before it comes down and no content reaches zero references. Each
  // live row's newest entry takes the row's own change; the older entries take negative keys in
  // their insertion order (`rowid`, which within a key is revision order), so no cursor moves and
  // the clock does not tick. An erased key's next revision goes past the newest an erase gave
  // (`revision_floor`), as a key with no entries left already did. A migration ends the generation
  // under way (`backup.ts`), so no capture runs mid-way.
  Object.freeze([
    "DROP TRIGGER collection_history_logged_insert",
    "DROP TRIGGER collection_history_logged_update",
    "DROP TRIGGER collection_history_logged_delete",
    "DROP TRIGGER collection_history_inline_came",
    "DROP TRIGGER collection_history_inline_went",
    "DROP TRIGGER collection_history_added",
    "DROP TRIGGER collection_history_placed",
    "DROP TRIGGER collection_history_inline_added",
    "DROP TRIGGER collection_history_kept",
    "DROP INDEX collection_erasures",
    "DROP INDEX collection_history_by_age",
    "ALTER TABLE collection_history RENAME TO collection_history_old",
    "CREATE TABLE collection_history (change INTEGER PRIMARY KEY, " +
      "collection TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, " +
      "op TEXT NOT NULL, body_json TEXT NOT NULL CHECK (length(CAST(body_json AS BLOB)) <= 2048), " +
      "at REAL NOT NULL, writer TEXT NOT NULL, " +
      "prev INTEGER CHECK (prev IS NULL OR prev < change), " +
      "body_bytes INTEGER NOT NULL, content_id TEXT, filer TEXT NOT NULL CHECK (filer = 'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), " +
      "CHECK (CASE WHEN content_id IS NULL THEN body_bytes = length(CAST(body_json AS BLOB)) ELSE body_json = '' AND body_bytes > 2048 AND length(content_id) = 64 END), " +
      "UNIQUE (collection, key, revision))",
    "CREATE TABLE collection_erasures (change INTEGER PRIMARY KEY, " +
      "collection TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, " +
      "op TEXT NOT NULL CHECK (op IN ('delete', 'clear')), at REAL NOT NULL, " +
      "writer TEXT NOT NULL, private_writer TEXT, prev INTEGER)",
    "CREATE TRIGGER collection_history_added AFTER INSERT ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_history_placed AFTER INSERT ON collection_history WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER collection_history_inline_added AFTER INSERT ON collection_history WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_erasures_added AFTER INSERT ON collection_erasures BEGIN " +
      "UPDATE collection_space SET charge = charge + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 36 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 36 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 36 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 36 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + coalesce(length(CAST(NEW.private_writer AS BLOB)), 0) + 36 + 48) ELSE 489 END) + 4091) / 4092)); END",
    "INSERT INTO collection_history (change, collection, key, revision, op, body_json, at, " +
      "writer, prev, body_bytes, content_id, filer) SELECT change, collection, key, revision, " +
      "op, body_json, at, writer, LAG(change) OVER (PARTITION BY collection, key ORDER BY " +
      "revision), body_bytes, content_id, filer FROM (SELECT *, coalesce(head, -ROW_NUMBER() " +
      "OVER (PARTITION BY head IS NULL ORDER BY id DESC)) AS change FROM (SELECT h.rowid AS id, " +
      "h.collection, h.key, h.revision, h.op, h.body_json, h.at, h.writer, h.body_bytes, " +
      "h.content_id, h.filer, r.change AS head FROM collection_history_old h LEFT JOIN " +
      "collection_rows r ON r.collection = h.collection AND r.row_id = h.key AND " +
      "r.revision = h.revision WHERE h.change IS NULL))",
    "INSERT INTO collection_erasures (change, collection, key, revision, op, at, writer, " +
      "private_writer, prev) SELECT change, collection, key, revision, op, at, writer, " +
      "private_writer, NULL FROM collection_history_old WHERE change IS NOT NULL",
    "UPDATE collection_space SET revision_floor = max(revision_floor, " +
      "coalesce((SELECT MAX(revision) FROM collection_erasures), 0))",
    "DELETE FROM collection_history_old",
    "DROP TABLE collection_history_old",
    "CREATE TRIGGER collection_history_removed AFTER DELETE ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_history_unplaced AFTER DELETE ON collection_history WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_history_inline_removed AFTER DELETE ON collection_history WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_history_kept BEFORE UPDATE ON collection_history " +
      "BEGIN SELECT RAISE(ABORT, 'a history entry is never changed'); END",
    "CREATE TRIGGER collection_erasures_removed AFTER DELETE ON collection_erasures BEGIN " +
      "UPDATE collection_space SET charge = charge - (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 36 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 36 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 36 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 36 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + coalesce(length(CAST(OLD.private_writer AS BLOB)), 0) + 36 + 48) ELSE 489 END) + 4091) / 4092)); END",
    "CREATE TRIGGER collection_erasures_kept BEFORE UPDATE ON collection_erasures " +
      "BEGIN SELECT RAISE(ABORT, 'an erasure entry is never changed'); END",
    "CREATE TRIGGER collection_history_logged_insert AFTER INSERT ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'prev', NEW.prev, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_update AFTER UPDATE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.change IS NEW.change); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'prev', NEW.prev, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_delete AFTER DELETE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_erasures_logged_insert AFTER INSERT ON collection_erasures WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_erasures', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'at', NEW.at, 'writer', NEW.writer, 'private_writer', NEW.private_writer, 'prev', NEW.prev)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_erasures_logged_update AFTER UPDATE ON collection_erasures WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_erasures', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.change IS NEW.change); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_erasures', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'at', NEW.at, 'writer', NEW.writer, 'private_writer', NEW.private_writer, 'prev', NEW.prev)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_erasures_logged_delete AFTER DELETE ON collection_erasures WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_erasures', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 8: file retention is off by default (Fact 15), so the retention the kept rows were
  // marked by may be off, each setting null (`files.ts` `#reretain`). The three columns are made
  // again without their NOT NULL (SQLite changes none in place; no index, check or trigger names
  // them), null as the new defaults are, and an owner that keeps any history re-marks it all on its
  // next housekeeping pass (`retain_cursor` '' starts one), so rows marked under the old defaults
  // are kept as the retention in force says. `file_space` is not exported, so no capture.
  Object.freeze([
    "ALTER TABLE file_space DROP COLUMN retained_keep",
    "ALTER TABLE file_space DROP COLUMN retained_recent",
    "ALTER TABLE file_space DROP COLUMN retained_days",
    "ALTER TABLE file_space ADD COLUMN retained_keep INTEGER",
    "ALTER TABLE file_space ADD COLUMN retained_recent INTEGER",
    "ALTER TABLE file_space ADD COLUMN retained_days INTEGER",
    "UPDATE file_space SET retain_cursor = '' WHERE EXISTS (SELECT 1 FROM file_history)",
  ]),
  // 9: the ledger's receipts deleted,
  // each fact on the row it describes. A recipient row holds when its reader read the
  // message (`read_at`) and why it failed (`failed_reason`), so an archive segment holds
  // them with the message; a reply holds its time to reply (`reply_s`), written as it is
  // posted, so it travels with the reply and no read needs its parent;
  // an ack is its reader's row (`through_seq`, `acked_at`); a wake's outcome its wake row
  // (`receipt_json`). The receipts' facts are copied first: each recipient's earliest read,
  // its last failure's reason, and each reply's time (its parent's time if the receipt went).
  // The capture triggers that write those rows are made again with the new columns.
  // A message's lines are counted again each time its recipient row changes (`ledger.ts`
  // `#restate`), so a segment holds exactly what it counted: a body's row keeps all but its
  // `meta_bytes`, whose change moves the files' counters by the difference, and a changed
  // acked message's `line_bytes` moves the acked bytes the archive's seal reads.
  // A migration ends the generation under way (`backup.ts`).
  Object.freeze([
    "DROP TRIGGER ledger_receipts_logged_insert",
    "DROP TRIGGER ledger_receipts_logged_update",
    "DROP TRIGGER ledger_receipts_logged_delete",
    "DROP TRIGGER ledger_recipients_logged_insert",
    "DROP TRIGGER ledger_recipients_logged_update",
    "DROP TRIGGER ledger_messages_logged_insert",
    "DROP TRIGGER ledger_messages_logged_update",
    "ALTER TABLE ledger_recipients ADD COLUMN read_at REAL",
    "ALTER TABLE ledger_recipients ADD COLUMN failed_reason TEXT",
    "ALTER TABLE ledger_messages ADD COLUMN reply_s REAL",
    "UPDATE ledger_messages SET reply_s = coalesce((SELECT json_extract(c.detail_json, " +
      "'$.reply_s') FROM ledger_receipts c WHERE c.kind = 'reply' AND c.ref = " +
      "ledger_messages.message_id), (SELECT round(ledger_messages.created_at - p.created_at, " +
      "3) FROM ledger_messages p WHERE p.message_id = ledger_messages.parent_id))",
    "UPDATE ledger_recipients SET read_at = (SELECT MIN(c.at) FROM ledger_receipts c WHERE " +
      "c.kind = 'read' AND c.ref = ledger_recipients.message_id AND " +
      "c.agent_id = ledger_recipients.agent_id), failed_reason = CASE WHEN state = 'failed' " +
      "THEN (SELECT json_extract(c.detail_json, '$.reason') FROM ledger_receipts c WHERE " +
      "c.kind = 'failed' AND c.ref = ledger_recipients.message_id AND " +
      "c.agent_id = ledger_recipients.agent_id ORDER BY c.seq DESC LIMIT 1) END",
    "DROP TABLE ledger_receipts",
    "DROP TRIGGER message_bodies_kept",
    "CREATE TRIGGER message_bodies_kept BEFORE UPDATE OF message_id, room_id, body, " +
      "created_at, body_bytes, content_id, filer ON message_bodies " +
      "BEGIN SELECT RAISE(ABORT, 'a message body is never changed'); END",
    "CREATE TRIGGER message_bodies_meta_moved AFTER UPDATE OF meta_bytes ON message_bodies " +
      "WHEN NEW.meta_bytes != OLD.meta_bytes BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + (NEW.meta_bytes - OLD.meta_bytes); " +
      "UPDATE file_shares SET body_bytes = body_bytes + (NEW.meta_bytes - OLD.meta_bytes) " +
      "WHERE who IN (CASE WHEN NEW.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, " +
      "NEW.filer); END",
    "CREATE TRIGGER ledger_messages_lines_moved AFTER UPDATE OF line_bytes ON ledger_messages " +
      "WHEN NEW.unacked = 0 AND NEW.line_bytes != OLD.line_bytes BEGIN " +
      "UPDATE ledger_usage SET acked_bytes = acked_bytes + (NEW.line_bytes - OLD.line_bytes); END",
    "CREATE TRIGGER ledger_recipients_logged_insert AFTER INSERT ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked, 'read_at', NEW.read_at, 'failed_reason', NEW.failed_reason)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_update AFTER UPDATE ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_recipients', 'key', json_array(OLD.message_id, OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.message_id IS NEW.message_id AND OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked, 'read_at', NEW.read_at, 'failed_reason', NEW.failed_reason)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_insert AFTER INSERT ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'command_center_id', NEW.command_center_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes, 'reply_s', NEW.reply_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_update AFTER UPDATE ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_messages', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'command_center_id', NEW.command_center_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes, 'reply_s', NEW.reply_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 10 (the restore, `restore.ts`; `untangle-2026-11/r5r.md`): a restore's
  // record, one row (its generation's namespace and id, its step, where the step is, the
  // owner's admission at E held until the check passes, each base part's span of tables, and
  // a failure's words), and the log's rows it stages, the last line per key (null once gone),
  // which the base rows of those keys give way to. And each finished generation's log size,
  // so the one before a newest whose log a restore refuses is kept (`backup.ts` `fallback`);
  // one finished before this migration counts 0. None is exported, so no capture.
  Object.freeze([
    "CREATE TABLE owner_restore (only INTEGER PRIMARY KEY CHECK (only = 1), ns TEXT NOT NULL " +
      "CHECK (length(ns) = 32 AND ns NOT GLOB '*[^0-9a-f]*'), gen TEXT NOT NULL CHECK " +
      "(length(gen) = 16 AND gen NOT GLOB '*[^0-9a-f]*'), step TEXT NOT NULL CHECK (step IN " +
      "('index', 'log', 'apply', 'check', 'chunks', 'clear', 'done', 'failed')), at INTEGER " +
      "NOT NULL CHECK (at >= 0), after TEXT, held TEXT, spans TEXT, failed TEXT, CHECK ((step " +
      "= 'failed') = (failed IS NOT NULL)))",
    "CREATE TABLE restore_rows (tbl TEXT NOT NULL, k TEXT NOT NULL, row TEXT, " +
      "PRIMARY KEY (tbl, k)) WITHOUT ROWID",
    "ALTER TABLE owner_backups ADD COLUMN log_bytes INTEGER NOT NULL DEFAULT 0 CHECK " +
      "(log_bytes >= 0)",
  ]),
  // 11 (the restore's wipe, `restore.ts`; `untangle-2026-11/r5w.md`): a restore's record begins
  // at the pin, on a live owner, and holds through the wipe: two steps before `index`
  // (`pinned`, the generation held and the owner's present state written; `wiped`, the object
  // emptied for it), and the generation the pin wrote of the present state (`fresh`): the
  // wipe's confirmation and its undo; and when the hold began (`since`, seconds; 0 for a
  // record from before), which a held owner's refusal names. The record made again with them,
  // its row kept. And each
  // generation's place in the order they were begun or adopted (`seq`), which no clock
  // decides; one from before counts 0, ordered by its start.
  Object.freeze([
    "CREATE TABLE owner_restore_next (only INTEGER PRIMARY KEY CHECK (only = 1), ns TEXT NOT " +
      "NULL CHECK (length(ns) = 32 AND ns NOT GLOB '*[^0-9a-f]*'), gen TEXT NOT NULL CHECK " +
      "(length(gen) = 16 AND gen NOT GLOB '*[^0-9a-f]*'), step TEXT NOT NULL CHECK (step IN " +
      "('pinned', 'wiped', 'index', 'log', 'apply', 'check', 'chunks', 'clear', 'done', " +
      "'failed')), at INTEGER NOT NULL CHECK (at >= 0), after TEXT, held TEXT, spans TEXT, " +
      "failed TEXT, fresh TEXT CHECK (fresh IS NULL OR (length(fresh) = 16 AND fresh NOT GLOB " +
      "'*[^0-9a-f]*')), since REAL NOT NULL DEFAULT 0, CHECK ((step = 'failed') = (failed " +
      "IS NOT NULL)))",
    "INSERT INTO owner_restore_next (only, ns, gen, step, at, after, held, spans, failed) " +
      "SELECT only, ns, gen, step, at, after, held, spans, failed FROM owner_restore",
    "DROP TABLE owner_restore",
    "ALTER TABLE owner_restore_next RENAME TO owner_restore",
    "ALTER TABLE owner_backups ADD COLUMN seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0)",
  ]),
  // 12 (`untangle-2026-11/r-fallback-chunks.md`): each generation's first change
  // since it began (`changed_at`, seconds; null while none), which no later begin clears, so a
  // given-up generation leaves the newest known stale and the deleted rows it holds go within
  // 30 days; one from before counts from its start, but the newest of an owner unchanged since
  // (no change marked, none being written, and no give-up told since it finished: a give-up's
  // begin cleared the mark, so `told` is its only trace).
  // The owner's one change mark it replaces goes. When the last generation was begun
  // (`began_at`), from which the next night is counted, so a given-up one is tried the next
  // night, never at once. And whether the owner was told none can be restored (`lost`; null
  // until a generation first finished), apart from `told`, the give-ups'.
  Object.freeze([
    "ALTER TABLE owner_backups ADD COLUMN changed_at REAL",
    "UPDATE owner_backups SET changed_at = started_at WHERE (SELECT changed FROM " +
      "owner_backup_state) = 1 OR (state = 'done' AND (gen != (SELECT gen FROM owner_backups " +
      "WHERE state = 'done' ORDER BY seq DESC, started_at DESC LIMIT 1) OR EXISTS (SELECT 1 " +
      "FROM owner_backups WHERE state = 'writing') OR (SELECT told FROM owner_backup_state) " +
      "= 1))",
    "ALTER TABLE owner_backup_state ADD COLUMN began_at REAL",
    "UPDATE owner_backup_state SET began_at = (SELECT max(started_at) FROM owner_backups)",
    "ALTER TABLE owner_backup_state ADD COLUMN lost INTEGER CHECK (lost IN (0, 1))",
    "UPDATE owner_backup_state SET lost = 0 WHERE EXISTS (SELECT 1 FROM owner_backups WHERE " +
      "state = 'done')",
    "ALTER TABLE owner_backup_state DROP COLUMN changed",
  ]),
  // 13 (the sweep, `backup.ts`; `untangle-2026-11/r7-sweep.md`): the sweeps owed for
  // generations in R2 no row names any more (`sweep`, counted, so one owed while a sweep ran
  // outlives its settling), and when a failed one is tried again (`sweep_retry`, seconds;
  // null: at once). An object that ever began or held a generation owes one: what a prune
  // or a give-up before this left in R2 is found by none other.
  Object.freeze([
    "ALTER TABLE owner_backup_state ADD COLUMN sweep INTEGER NOT NULL DEFAULT 0 CHECK " +
      "(sweep >= 0)",
    "ALTER TABLE owner_backup_state ADD COLUMN sweep_retry REAL",
    "UPDATE owner_backup_state SET sweep = 1 WHERE began_at IS NOT NULL OR EXISTS (SELECT 1 " +
      "FROM owner_backups)",
  ]),
  // 14 (`restore.ts`; `untangle-2026-11/r-restore-chunks.md`): a restore's two steps
  // between `chunks` and `clear`, while it holds the owner (`names`, every chunk row's name in
  // the bucket added to a filter; `sweep`, every chunk of the namespace the filter says no row
  // names deleted), the record made again with them, its row kept; and the filter, one row of
  // its bits (`names-filter.ts`), which `clear` deletes.
  Object.freeze([
    "CREATE TABLE owner_restore_next (only INTEGER PRIMARY KEY CHECK (only = 1), ns TEXT NOT " +
      "NULL CHECK (length(ns) = 32 AND ns NOT GLOB '*[^0-9a-f]*'), gen TEXT NOT NULL CHECK " +
      "(length(gen) = 16 AND gen NOT GLOB '*[^0-9a-f]*'), step TEXT NOT NULL CHECK (step IN " +
      "('pinned', 'wiped', 'index', 'log', 'apply', 'check', 'chunks', 'names', 'sweep', " +
      "'clear', 'done', 'failed')), at INTEGER NOT NULL CHECK (at >= 0), after TEXT, held " +
      "TEXT, spans TEXT, failed TEXT, fresh TEXT CHECK (fresh IS NULL OR (length(fresh) = 16 " +
      "AND fresh NOT GLOB '*[^0-9a-f]*')), since REAL NOT NULL DEFAULT 0, CHECK ((step = " +
      "'failed') = (failed IS NOT NULL)))",
    "INSERT INTO owner_restore_next (only, ns, gen, step, at, after, held, spans, failed, " +
      "fresh, since) SELECT only, ns, gen, step, at, after, held, spans, failed, fresh, since " +
      "FROM owner_restore",
    "DROP TABLE owner_restore",
    "ALTER TABLE owner_restore_next RENAME TO owner_restore",
    "CREATE TABLE restore_filter (only INTEGER PRIMARY KEY CHECK (only = 1), bits BLOB NOT " +
      "NULL CHECK (typeof(bits) = 'blob'))",
  ]),
  // 15 (`changelog.ts`, `restore.ts`; `untangle-2026-11/r-log-staged-bytes.md`): what a
  // restore stages of a generation's log, the last line per key, at its most (its peak at a
  // segment's end), in place of the segments' sum (`staged`, the renamed `log_bytes`: one from
  // before keeps that sum, never less than its peak). The capture's count of it: each key the
  // log staged and its last line's bytes as written (`log_staged`), their sum and its peak. A
  // restore's own: each staged line's bytes (`restore_rows.n`), their sum and its peak; a
  // restore under way past `index` is failed, since what it staged was never measured.
  Object.freeze([
    "ALTER TABLE owner_backups RENAME COLUMN log_bytes TO staged",
    "CREATE TABLE log_staged (tbl TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL CHECK " +
      "(n > 0), PRIMARY KEY (tbl, k)) WITHOUT ROWID",
    "ALTER TABLE log_capture ADD COLUMN staged INTEGER NOT NULL DEFAULT 0 CHECK (staged >= 0)",
    "ALTER TABLE log_capture ADD COLUMN peak INTEGER NOT NULL DEFAULT 0 CHECK (peak >= 0)",
    "ALTER TABLE restore_rows ADD COLUMN n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0)",
    "ALTER TABLE owner_restore ADD COLUMN staged INTEGER NOT NULL DEFAULT 0 CHECK (staged >= 0)",
    "ALTER TABLE owner_restore ADD COLUMN peak INTEGER NOT NULL DEFAULT 0 CHECK (peak >= 0)",
    "UPDATE owner_restore SET step = 'failed', failed = 'an update ran while it was under way: " +
      "what it staged was never measured; wipe it and restore again' WHERE step IN ('log', " +
      "'apply', 'check', 'chunks', 'names', 'sweep', 'clear')",
  ]),
  // 16 (`restore.ts`; `untangle-2026-11/r-restore-schema.md`): a restore's record keeps
  // the object's schema when it was begun (`schema`), so a restore a migration lands under is
  // failed at its next piece, and its generation's (`source`), which the generation it adopts
  // keeps. A restore under way is recorded as begun at 15, so its next piece fails it.
  Object.freeze([
    "ALTER TABLE owner_restore ADD COLUMN schema INTEGER CHECK (schema IS NULL OR schema >= 1)",
    "ALTER TABLE owner_restore ADD COLUMN source INTEGER CHECK (source IS NULL OR source >= 1)",
    "UPDATE owner_restore SET schema = 15 WHERE step IN ('index', 'log', 'apply', 'check', " +
      "'chunks', 'names', 'sweep', 'clear')",
  ]),
  // 17 (`actions.ts`; `untangle-2026-11/r5-decide.md`): the calls the owner's action
  // rules hold, each its card, its digest and its call's, the client whose share it takes
  // (indexed) and the policy generation it was asked under, and, once the owner said yes, when;
  // and the decisions' receipts, a bucket of their own, kept to the newest `receiptsPerBucket`
  // by a count on `policy_usage` their triggers keep. Neither is exported (`export.ts`), so no
  // capture, and no generation's line changes.
  Object.freeze([
    "CREATE TABLE action_requests (card_id TEXT PRIMARY KEY CHECK (length(card_id) = 36), " +
      "digest TEXT NOT NULL CHECK (length(digest) = 71), call_digest TEXT NOT NULL UNIQUE " +
      "CHECK (length(call_digest) = 71), card TEXT NOT NULL CHECK " +
      "(length(CAST(card AS BLOB)) <= 65536), client TEXT CHECK (client IS NULL OR " +
      "length(client) = 64), generation INTEGER NOT NULL CHECK (generation >= 1), " +
      "filed_at REAL NOT NULL, approved_at REAL)",
    "CREATE INDEX action_requests_by_client ON action_requests (client) " +
      "WHERE client IS NOT NULL",
    "CREATE TRIGGER action_requests_kept BEFORE UPDATE OF card_id, digest, call_digest, card, " +
      "client, generation, filed_at ON action_requests " +
      "BEGIN SELECT RAISE(ABORT, 'a held call changes only by its answer'); END",
    "CREATE TABLE action_receipts (seq INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, " +
      "act TEXT NOT NULL CHECK (length(act) <= 64), decision TEXT NOT NULL CHECK " +
      "(decision IN ('ask', 'never')), outcome TEXT NOT NULL CHECK (outcome IN ('denied', " +
      "'held', 'admitted', 'approved', 'refused')), call_digest TEXT NOT NULL CHECK " +
      "(length(call_digest) = 71), card_id TEXT CHECK (card_id IS NULL OR " +
      "length(card_id) = 36), agent TEXT CHECK (agent IS NULL OR length(agent) <= 128), " +
      "client TEXT CHECK (client IS NULL OR length(client) = 64), " +
      "generation INTEGER NOT NULL)",
    "CREATE TRIGGER action_receipts_kept BEFORE UPDATE ON action_receipts " +
      "BEGIN SELECT RAISE(ABORT, 'an action receipt is never changed'); END",
    "ALTER TABLE policy_usage ADD COLUMN action_receipts INTEGER NOT NULL DEFAULT 0",
    "CREATE TRIGGER action_receipts_added AFTER INSERT ON action_receipts BEGIN " +
      "UPDATE policy_usage SET action_receipts = action_receipts + 1; END",
    "CREATE TRIGGER action_receipts_removed AFTER DELETE ON action_receipts BEGIN " +
      "UPDATE policy_usage SET action_receipts = action_receipts - 1; END",
  ]),
  // 18 (`actions.ts`; `untangle-2026-11/r5-resume-hooks.md`): a run's held call
  // keeps the run it was held in, whose receipt (and conversation) a yes resumes under, and
  // that run's origin's family, which the receipt does not keep. Set when the call is held and
  // never changed, so the held call's trigger names them too. Not exported, so no
  // generation's line changes.
  Object.freeze([
    "ALTER TABLE action_requests ADD COLUMN run TEXT CHECK (run IS NULL OR length(run) = 36)",
    "ALTER TABLE action_requests ADD COLUMN family TEXT CHECK (family IS NULL OR " +
      "length(family) = 64)",
    "DROP TRIGGER action_requests_kept",
    "CREATE TRIGGER action_requests_kept BEFORE UPDATE OF card_id, digest, call_digest, card, " +
      "client, generation, filed_at, run, family ON action_requests " +
      "BEGIN SELECT RAISE(ABORT, 'a held call changes only by its answer'); END",
  ]),
  // 19 (`ledger.ts`; `untangle-2026-11/shapes.md`): a room is a row and its members rows, its
  // id opaque, so nothing reads members out of an id. The hot mail's rooms are kept under their
  // old ids, each `dm:<a>` (the owner and `a`) or `dm:<a>+<b>` read here once into its sorted
  // members. An agent's mail to the owner counts in its share by its `owner` recipient row. A
  // fence's bloom holds its records' room ids, every older one all ones (it may hold any room);
  // a purge names a deleted agent's room, a pending one each room it may have had (with the
  // owner, and with each of the owner's own agents). It reads other
  // tables' rows, so no generation from before it is brought forward (`FORWARD`).
  Object.freeze([
    // An id is `rm_` and 32 hex, or an old room's `dm:` and at most two ids and a `+`; a
    // members' key is two ids and a `+`; a member's id is the owner's or an agent's.
    "CREATE TABLE rooms (room_id TEXT PRIMARY KEY CHECK (length(room_id) BETWEEN 1 AND 45 " +
      "AND room_id NOT GLOB '*[^a-z0-9_:+]*'), kind TEXT NOT NULL CHECK (kind IN ('pair')), " +
      "members_key TEXT NOT NULL UNIQUE CHECK (length(members_key) <= 45 AND members_key " +
      "NOT GLOB '*[^a-z0-9_+]*'), created_at REAL NOT NULL) WITHOUT ROWID",
    "CREATE TABLE room_members (room_id TEXT NOT NULL, member_id TEXT NOT NULL " +
      "CHECK (length(member_id) <= 22), PRIMARY KEY (room_id, member_id)) WITHOUT ROWID",
    "CREATE INDEX room_members_by_member ON room_members (member_id, room_id)",
    "CREATE TRIGGER rooms_kept BEFORE UPDATE ON rooms " +
      "BEGIN SELECT RAISE(ABORT, 'a room never changes its members'); END",
    "CREATE TRIGGER rooms_removed AFTER DELETE ON rooms " +
      "BEGIN DELETE FROM room_members WHERE room_id = OLD.room_id; END",
    "INSERT INTO rooms (room_id, kind, members_key, created_at) SELECT room_id, 'pair', " +
      "CASE WHEN instr(room_id, '+') > 0 THEN substr(room_id, 4) " +
      "WHEN substr(room_id, 4) < 'owner' THEN substr(room_id, 4) || '+owner' " +
      "ELSE 'owner+' || substr(room_id, 4) END, min(created_at) " +
      "FROM ledger_messages GROUP BY room_id",
    "INSERT INTO room_members (room_id, member_id) SELECT room_id, " +
      "substr(members_key, 1, instr(members_key, '+') - 1) FROM rooms",
    "INSERT INTO room_members (room_id, member_id) SELECT room_id, " +
      "substr(members_key, instr(members_key, '+') + 1) FROM rooms",
    "DROP TRIGGER ledger_outside_held",
    "DROP TRIGGER ledger_outside_removed",
    "DROP TRIGGER ledger_native_held",
    "DROP TRIGGER ledger_native_removed",
    // An agent's message to the owner, while the owner holds it, counts in that agent's share
    // of the owner's mailbox (an outside or an own agent's).
    "CREATE TRIGGER owner_mail_held AFTER INSERT ON ledger_recipients " +
      "WHEN NEW.agent_id = 'owner' AND NEW.unacked = 1 BEGIN " +
      "UPDATE outside_agents SET unacked_to_owner = unacked_to_owner + 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = NEW.message_id); " +
      "UPDATE native_agents SET unacked_to_owner = unacked_to_owner + 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_released AFTER UPDATE OF unacked ON ledger_recipients " +
      "WHEN NEW.agent_id = 'owner' AND OLD.unacked = 1 AND NEW.unacked = 0 BEGIN " +
      "UPDATE outside_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = NEW.message_id); " +
      "UPDATE native_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_removed AFTER DELETE ON ledger_recipients " +
      "WHEN OLD.agent_id = 'owner' AND OLD.unacked = 1 BEGIN " +
      "UPDATE outside_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = OLD.message_id); " +
      "UPDATE native_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = " +
      "(SELECT sender_id FROM ledger_messages WHERE message_id = OLD.message_id); END",
    "DROP TRIGGER archive_segments_kept",
    "DROP TRIGGER archive_segments_logged_insert",
    "DROP TRIGGER archive_segments_logged_update",
    "DROP TRIGGER archive_segments_logged_delete",
    "ALTER TABLE archive_segments RENAME COLUMN members TO rooms",
    "UPDATE archive_segments SET rooms = " +
      "'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" +
      "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'",
    "CREATE TRIGGER archive_segments_kept BEFORE UPDATE ON archive_segments " +
      "BEGIN SELECT RAISE(ABORT, 'a segment never changes; a rewrite makes a new one'); END",
    "ALTER TABLE archive_purges RENAME TO archive_agent_purges",
    "CREATE TABLE archive_purges (room_id TEXT PRIMARY KEY CHECK (length(room_id) " +
      "BETWEEN 1 AND 45 AND room_id NOT GLOB '*[^a-z0-9_:+]*'), at REAL NOT NULL, " +
      "next_segment INTEGER NOT NULL DEFAULT 0 CHECK (next_segment >= 0))",
    "INSERT INTO archive_purges (room_id, at, next_segment) " +
      "SELECT 'dm:' || agent_id, at, next_segment FROM archive_agent_purges",
    // A deleted (outside) agent's rooms with the owner's own agents: `agent_` sorts first.
    "INSERT INTO archive_purges (room_id, at, next_segment) SELECT 'dm:' || p.agent_id || " +
      "'+' || n.agent_id, p.at, p.next_segment FROM archive_agent_purges p, native_agents n",
    "DROP TABLE archive_agent_purges",
    "CREATE TRIGGER rooms_logged_insert AFTER INSERT ON rooms WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'rooms', 'row', json_object('room_id', NEW.room_id, 'kind', NEW.kind, 'members_key', NEW.members_key, 'created_at', NEW.created_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER rooms_logged_update AFTER UPDATE ON rooms WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'rooms', 'key', json_array(OLD.room_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.room_id IS NEW.room_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'rooms', 'row', json_object('room_id', NEW.room_id, 'kind', NEW.kind, 'members_key', NEW.members_key, 'created_at', NEW.created_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER rooms_logged_delete AFTER DELETE ON rooms WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'rooms', 'key', json_array(OLD.room_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER room_members_logged_insert AFTER INSERT ON room_members WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'room_members', 'row', json_object('room_id', NEW.room_id, 'member_id', NEW.member_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER room_members_logged_update AFTER UPDATE ON room_members WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'room_members', 'key', json_array(OLD.room_id, OLD.member_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.room_id IS NEW.room_id AND OLD.member_id IS NEW.member_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'room_members', 'row', json_object('room_id', NEW.room_id, 'member_id', NEW.member_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER room_members_logged_delete AFTER DELETE ON room_members WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'room_members', 'key', json_array(OLD.room_id, OLD.member_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_segments_logged_insert AFTER INSERT ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_segments', 'row', json_object('segment', NEW.segment, 'stream', NEW.stream, 'first_key', NEW.first_key, 'last_key', NEW.last_key, 'first_at', NEW.first_at, 'last_at', NEW.last_at, 'records', NEW.records, 'bytes', NEW.bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'trailer_offset', NEW.trailer_offset, 'trailer_bytes', NEW.trailer_bytes, 'rooms', NEW.rooms, 'made_at', NEW.made_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_segments_logged_update AFTER UPDATE ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_segments', 'key', json_array(OLD.segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.segment IS NEW.segment); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_segments', 'row', json_object('segment', NEW.segment, 'stream', NEW.stream, 'first_key', NEW.first_key, 'last_key', NEW.last_key, 'first_at', NEW.first_at, 'last_at', NEW.last_at, 'records', NEW.records, 'bytes', NEW.bytes, 'content_id', NEW.content_id, 'filer', NEW.filer, 'trailer_offset', NEW.trailer_offset, 'trailer_bytes', NEW.trailer_bytes, 'rooms', NEW.rooms, 'made_at', NEW.made_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_segments_logged_delete AFTER DELETE ON archive_segments WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_segments', 'key', json_array(OLD.segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_insert AFTER INSERT ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_purges', 'row', json_object('room_id', NEW.room_id, 'at', NEW.at, 'next_segment', NEW.next_segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_update AFTER UPDATE ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_purges', 'key', json_array(OLD.room_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.room_id IS NEW.room_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'archive_purges', 'row', json_object('room_id', NEW.room_id, 'at', NEW.at, 'next_segment', NEW.next_segment)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER archive_purges_logged_delete AFTER DELETE ON archive_purges WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'archive_purges', 'key', json_array(OLD.room_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 20 (`untangle-2026-11/control-last-good.md`): the control record's last good copy, which
  // the object's own gate serves when KV can't be read (`contract/src/control.ts`
  // `SqlKeeper`). The platform's, not the owner's: not exported.
  Object.freeze([
    "CREATE TABLE control_kept (only INTEGER PRIMARY KEY CHECK (only = 1), text TEXT NOT NULL, " +
      "read_at INTEGER NOT NULL)",
  ]),
  // 21 (`untangle-2026-11/network-narrow-bound.md`): a live lease's sandbox owing a narrowed
  // egress policy, the latest narrowing's egress generation and since when it is owed
  // (`Launcher.reapply` gives the lease back past `NARROWED_WITHIN_S`). `sandbox_leases` is
  // kept out of the export, so no capture trigger.
  Object.freeze([
    "ALTER TABLE sandbox_leases ADD COLUMN narrowed_generation INTEGER CHECK " +
      "(narrowed_generation IS NULL OR narrowed_generation >= 1)",
    "ALTER TABLE sandbox_leases ADD COLUMN narrowed_at REAL",
  ]),
  // 22 (`runs.ts`, `egress.ts`; `untangle-2026-11/connector-credentials.md`): a run grant's
  // connectors, the services' keys its agent's MCP servers are bound to, which its calls may
  // name beside its model connection. A grant from before holds none. Not exported, so no
  // generation's line changes.
  Object.freeze([
    "ALTER TABLE run_grants ADD COLUMN connectors TEXT NOT NULL DEFAULT '[]' " +
      "CHECK (length(connectors) <= 2048)",
  ]),
  // 23 (`grants.ts`, `definition.ts`; `untangle-2026-11/registered-agent.md`): which of the
  // owner's agents a client is, `main` (`MAIN_AGENT`) until the owner names another: its
  // definition's agent and where its scoped triples are held. An agent id (`AGENT_ID`), as
  // `native_agents` holds one. The table is exported, so its capture triggers that write rows
  // are made again with the column, and no generation from before is brought forward
  // (`GRANT_AGENT`).
  Object.freeze([
    "ALTER TABLE outside_clients ADD COLUMN agent TEXT NOT NULL DEFAULT 'main' " +
      "CHECK (length(agent) BETWEEN 1 AND 128 AND agent NOT GLOB '*[^A-Za-z0-9._-]*')",
    "DROP TRIGGER outside_clients_logged_insert",
    "DROP TRIGGER outside_clients_logged_update",
    "CREATE TRIGGER outside_clients_logged_insert AFTER INSERT ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision, 'vendor', NEW.vendor, 'vendor_verified', NEW.vendor_verified, 'agent', NEW.agent)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_clients_logged_update AFTER UPDATE ON outside_clients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_clients', 'key', json_array(OLD.client)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.client IS NEW.client); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_clients', 'row', json_object('client', NEW.client, 'source', NEW.source, 'mode', NEW.mode, 'scopes', NEW.scopes, 'generation', NEW.generation, 'revoked_at', NEW.revoked_at, 'name', NEW.name, 'first_seen', NEW.first_seen, 'last_seen', NEW.last_seen, 'owner_set', NEW.owner_set, 'agents', NEW.agents, 'held', NEW.held, 'profile', NEW.profile, 'revision', NEW.revision, 'vendor', NEW.vendor, 'vendor_verified', NEW.vendor_verified, 'agent', NEW.agent)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 24 (`untangle-2026-11/drop-temp-area.md`): the temporary area `/.ta/tmp` goes, which no
  // door ever made a directory in. Any entry under it and every temporary directory's row are
  // deleted first, so their triggers take back what they charged (a dropped table's rows fire
  // none), then the table, its index and its triggers. `file_temps` was exported, so no
  // generation from before is brought forward (`TEMPS_DROPPED`).
  Object.freeze([
    "DELETE FROM file_entries WHERE parent = '/.ta/tmp' OR parent GLOB '/.ta/tmp/*'",
    "DELETE FROM file_temps",
    "DROP TABLE file_temps",
  ]),
  // 25 (`usage.ts`, `money.ts`; `untangle-2026-11/spend-periods.md`): a spend counter is kept
  // until every charge reserved in its period has settled, a day and a beat (`keptFrom`), so
  // a source holds at most three days' and two months' at once and the count is five periods'
  // (`SPEND_KEPT`). The counters past that go at the next prune, which every reservation runs
  // before it adds one. `model_spend` is exported and a generation from before may hold more,
  // so none is brought forward (`SPEND_PERIODS`).
  Object.freeze([
    "DROP TRIGGER model_spend_kept",
    "CREATE TRIGGER model_spend_kept AFTER INSERT ON model_spend " +
      "WHEN (SELECT COUNT(*) FROM model_spend) > 500 BEGIN " +
      "SELECT RAISE(ABORT, 'model_spend_full: 500 spend counters are kept'); END",
  ]),
  // 26 (`untangle-2026-11/model-reservations.md`): the object's own model reservations go,
  // which nothing has made since the in-object loop was deleted (#5389); the spend counters
  // stay, every charge now a sandbox call's (`egress.ts`). The drop takes the table's index and
  // triggers with it, the bound on its open rows and its capture among them, and moves no
  // counter: a row's spend outlives it, as it outlived each row the prune let go.
  // `model_reservations` was exported, so no generation from before is brought forward
  // (`RESERVATIONS_DROPPED`).
  Object.freeze([
    "DROP TABLE model_reservations",
  ]),
  // 27 (`untangle-2026-11/control-row.md`): the tier numbers the binder handed go, folded into
  // the control record's one kept copy (`control_kept`, migration 20), which the binding now
  // carries whole and the tiers are read from (`admission.ts`). An object that keeps no copy
  // yet admits no run until its next read of the record (its next bind, or its `runs` lane's
  // next pass). The platform's, not the owner's: `platform_tiers` was not exported.
  Object.freeze([
    "DROP TABLE platform_tiers",
  ]),
  // 28 (`untangle-2026-11/owner-control-signins.md`): the switched-on sign-ins the binder and
  // the lane handed go, folded into the same kept copy (`control_kept`), which the switches
  // are now read from (`signins.ts`, `switchedOn`). An object that keeps no copy yet starts no
  // sign-in until its next read of the record. The platform's, not the owner's:
  // `platform_signins` was not exported.
  Object.freeze([
    "DROP TABLE platform_signins",
  ]),
  // 29 (`connections.ts`; `untangle-2026-11/auto-credit.md`): what each active connection's
  // key can pay for, where its source record says how a key reports it (`credit`): whether
  // it pays (null until known), and when the `connections` lane reads it next. A row is an
  // active connection's alone: its revoke deletes it. The lane makes one for each active
  // connection it has not considered, the ones from before among them, so none needs a
  // reconnect. The provider's, read again, not the owner's: not exported.
  Object.freeze([
    "CREATE TABLE connection_credit (connection TEXT PRIMARY KEY CHECK " +
      "(length(connection) = 25), pays INTEGER CHECK (pays IS NULL OR pays IN (0, 1)), " +
      "due REAL) WITHOUT ROWID",
    "CREATE INDEX connection_credit_due ON connection_credit (due) WHERE due IS NOT NULL",
  ]),
  // 30 (`collections.ts`; `untangle-2026-11/row-stamps.md`): a row made again starts its
  // revisions at 1, so the owner-wide floor that made it go past every revision an erase gave
  // goes: it told any writer of a new row the revisions of rows hidden from it. And the
  // object's incarnation, which every cursor carries: '' until the first cursor makes one, and
  // again after a restore, so no cursor of the object before is read as a place in it. Not
  // exported (`collection_space` is the triggers' counters, the feed's floors and this).
  Object.freeze([
    "ALTER TABLE collection_space DROP COLUMN revision_floor",
    "ALTER TABLE collection_space ADD COLUMN incarnation TEXT NOT NULL DEFAULT ''",
  ]),
  // 31 (`collections.ts`; `untangle-2026-11/private-keys.md`): each writer's private rows in a
  // key space of its own (`space`: the writer, or '' for the public rows; a row's privacy is
  // whether it has one), so no write meets a row hidden from its writer: none is refused, or
  // conflicts, for a row it cannot see. A rebuild, as migration 7's: SQLite changes no key in
  // place. The old tables are renamed with their taking-back triggers, the new ones made with
  // their charge (each record and its key's index entry holding the space, the private flag
  // gone), placement and inline triggers, the rows and entries copied (an entry takes its
  // row's space; one with no row fails the migration loudly), and the old ones deleted, so
  // each counter and content reference goes up before it comes down. Both tables are
  // exported and their lines change, so no generation from before is brought forward
  // (`PRIVATE_SPACES`). A migration ends the generation under way (`backup.ts`).
  Object.freeze([
    "DROP TRIGGER collection_rows_added",
    "DROP TRIGGER collection_rows_placed",
    "DROP TRIGGER collection_rows_inline_added",
    "DROP TRIGGER collection_rows_changed",
    "DROP TRIGGER collection_rows_replaced",
    "DROP TRIGGER collection_rows_inline_came",
    "DROP TRIGGER collection_rows_inline_went",
    "DROP TRIGGER collection_rows_logged_insert",
    "DROP TRIGGER collection_rows_logged_update",
    "DROP TRIGGER collection_rows_logged_delete",
    "DROP TRIGGER collection_history_added",
    "DROP TRIGGER collection_history_placed",
    "DROP TRIGGER collection_history_inline_added",
    "DROP TRIGGER collection_history_kept",
    "DROP TRIGGER collection_history_logged_insert",
    "DROP TRIGGER collection_history_logged_update",
    "DROP TRIGGER collection_history_logged_delete",
    "DROP INDEX collection_writers",
    "DROP INDEX collection_creators",
    "DROP INDEX collection_changes",
    "ALTER TABLE collection_rows RENAME TO collection_rows_old",
    "ALTER TABLE collection_history RENAME TO collection_history_old",
    "CREATE TABLE collection_rows (collection TEXT NOT NULL, space TEXT NOT NULL CHECK " +
      "(space = '' OR space = writer), row_id TEXT NOT NULL, revision INTEGER NOT NULL, seq " +
      "INTEGER NOT NULL, etag TEXT NOT NULL, writer TEXT NOT NULL, body TEXT NOT NULL CHECK " +
      "(length(CAST(body AS BLOB)) <= 2048), updated_at REAL NOT NULL, creator TEXT NOT NULL, " +
      "change INTEGER NOT NULL, body_bytes INTEGER NOT NULL, content_id TEXT, filer TEXT NOT " +
      "NULL CHECK (filer = 'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), CHECK " +
      "(CASE WHEN content_id IS NULL THEN body_bytes = length(CAST(body AS BLOB)) ELSE body = " +
      "'' AND body_bytes > 2048 AND length(content_id) = 64 END), PRIMARY KEY (collection, " +
      "space, row_id), UNIQUE (collection, seq))",
    "CREATE TABLE collection_history (change INTEGER PRIMARY KEY, collection TEXT NOT NULL, " +
      "space TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, op TEXT NOT NULL, " +
      "body_json TEXT NOT NULL CHECK (length(CAST(body_json AS BLOB)) <= 2048), at REAL NOT " +
      "NULL, writer TEXT NOT NULL, prev INTEGER CHECK (prev IS NULL OR prev < change), " +
      "body_bytes INTEGER NOT NULL, content_id TEXT, filer TEXT NOT NULL CHECK (filer = " +
      "'owner' OR (length(filer) = 71 AND filer GLOB 'client:*')), CHECK (CASE WHEN " +
      "content_id IS NULL THEN body_bytes = length(CAST(body_json AS BLOB)) ELSE body_json = " +
      "'' AND body_bytes > 2048 AND length(content_id) = 64 END), UNIQUE (collection, space, " +
      "key, revision))",
    "CREATE TRIGGER collection_rows_added AFTER INSERT ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "INSERT INTO collection_usage (who, charge) SELECT who, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) FROM (SELECT '*' AS who UNION ALL SELECT NEW.filer) WHERE NEW.filer GLOB 'client:*' ON CONFLICT (who) DO UPDATE SET charge = charge + excluded.charge; END",
    "CREATE TRIGGER collection_rows_placed AFTER INSERT ON collection_rows WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER collection_rows_inline_added AFTER INSERT ON collection_rows WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_history_added AFTER INSERT ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + length(CAST(NEW.op AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body_json AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_history_placed AFTER INSERT ON collection_history WHEN NEW.content_id IS NOT NULL BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; END",
    "CREATE TRIGGER collection_history_inline_added AFTER INSERT ON collection_history WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "INSERT INTO collection_rows (collection, space, row_id, revision, seq, etag, writer, " +
      "body, updated_at, creator, change, body_bytes, content_id, filer) SELECT collection, " +
      "CASE WHEN private = 1 THEN writer ELSE '' END, row_id, revision, seq, etag, writer, " +
      "body, updated_at, creator, change, body_bytes, content_id, filer FROM " +
      "collection_rows_old",
    "INSERT INTO collection_history (change, collection, space, key, revision, op, " +
      "body_json, at, writer, prev, body_bytes, content_id, filer) SELECT h.change, " +
      "h.collection, CASE r.private WHEN 1 THEN r.writer WHEN 0 THEN '' END, h.key, " +
      "h.revision, h.op, h.body_json, h.at, h.writer, h.prev, h.body_bytes, h.content_id, " +
      "h.filer FROM collection_history_old h LEFT JOIN collection_rows_old r ON r.collection " +
      "= h.collection AND r.row_id = h.key",
    "DELETE FROM collection_history_old",
    "DELETE FROM collection_rows_old",
    "DROP TABLE collection_history_old",
    "DROP TABLE collection_rows_old",
    "CREATE TRIGGER collection_rows_removed AFTER DELETE ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE collection_usage SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) WHERE OLD.filer GLOB 'client:*' AND who IN ('*', OLD.filer); END",
    "CREATE TRIGGER collection_rows_unplaced AFTER DELETE ON collection_rows WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_rows_inline_removed AFTER DELETE ON collection_rows WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_rows_changed AFTER UPDATE ON collection_rows BEGIN " +
      "UPDATE collection_space SET rows_charge = rows_charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "UPDATE collection_usage SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + length(CAST(OLD.etag AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) WHERE OLD.filer GLOB 'client:*' AND who IN ('*', OLD.filer); " +
      "UPDATE collection_space SET rows_charge = rows_charge + ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))); " +
      "INSERT INTO collection_usage (who, charge) SELECT who, ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) <= 4061 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + length(CAST(NEW.etag AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.body AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + coalesce(length(CAST(NEW.content_id AS BLOB)), 0) + length(CAST(NEW.filer AS BLOB)) + 63 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.space AS BLOB)) + length(CAST(NEW.row_id AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.writer AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) - (CASE WHEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) <= 1002 THEN (length(CAST(NEW.collection AS BLOB)) + length(CAST(NEW.creator AS BLOB)) + 9 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4)) + 4096 * (((18 + 48) - (CASE WHEN (18 + 48) <= 1002 THEN (18 + 48) ELSE 489 END) + 4091) / 4092))) FROM (SELECT '*' AS who UNION ALL SELECT NEW.filer) WHERE NEW.filer GLOB 'client:*' ON CONFLICT (who) DO UPDATE SET charge = charge + excluded.charge; END",
    "CREATE TRIGGER collection_rows_replaced AFTER UPDATE OF content_id, filer ON collection_rows WHEN NEW.content_id IS NOT OLD.content_id OR NEW.filer IS NOT OLD.filer BEGIN " +
      "UPDATE file_contents SET refs = refs + 1 WHERE content_id = NEW.content_id; " +
      "INSERT INTO file_scope_contents (scope, content_id, refs) SELECT who, NEW.content_id, 1 FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE NEW.content_id IS NOT NULL ON CONFLICT (scope, content_id) DO UPDATE SET refs = refs + 1; " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_rows_inline_came AFTER UPDATE OF body_bytes, content_id, filer ON collection_rows WHEN NEW.content_id IS NULL AND NEW.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes + NEW.body_bytes; " +
      "INSERT INTO file_shares (who, entries, history, chunk_bytes, inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, 0, NEW.body_bytes FROM (SELECT '*' AS who WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT NEW.filer WHERE NEW.filer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE NEW.filer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET body_bytes = body_bytes + excluded.body_bytes; END",
    "CREATE TRIGGER collection_rows_inline_went AFTER UPDATE OF body_bytes, content_id, filer ON collection_rows WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_rows_logged_insert AFTER INSERT ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_rows', 'row', json_object('collection', NEW.collection, 'space', NEW.space, 'row_id', NEW.row_id, 'revision', NEW.revision, 'seq', NEW.seq, 'etag', NEW.etag, 'writer', NEW.writer, 'body', NEW.body, 'updated_at', NEW.updated_at, 'creator', NEW.creator, 'change', NEW.change, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_rows_logged_update AFTER UPDATE ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_rows', 'key', json_array(OLD.collection, OLD.space, OLD.row_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.collection IS NEW.collection AND OLD.space IS NEW.space AND OLD.row_id IS NEW.row_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_rows', 'row', json_object('collection', NEW.collection, 'space', NEW.space, 'row_id', NEW.row_id, 'revision', NEW.revision, 'seq', NEW.seq, 'etag', NEW.etag, 'writer', NEW.writer, 'body', NEW.body, 'updated_at', NEW.updated_at, 'creator', NEW.creator, 'change', NEW.change, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_rows_logged_delete AFTER DELETE ON collection_rows WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_rows', 'key', json_array(OLD.collection, OLD.space, OLD.row_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_removed AFTER DELETE ON collection_history BEGIN " +
      "UPDATE collection_space SET charge = charge - ((4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) <= 4061 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + length(CAST(OLD.op AS BLOB)) + length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.body_json AS BLOB)) + coalesce(length(CAST(OLD.content_id AS BLOB)), 0) + length(CAST(OLD.filer AS BLOB)) + 45 + 48) ELSE 489 END) + 4091) / 4092)) + (4096 / max(1, 3066 / ((CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4)) + 4096 * (((length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) - (CASE WHEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) <= 1002 THEN (length(CAST(OLD.collection AS BLOB)) + length(CAST(OLD.space AS BLOB)) + length(CAST(OLD.key AS BLOB)) + 18 + 48) ELSE 489 END) + 4091) / 4092))); END",
    "CREATE TRIGGER collection_history_unplaced AFTER DELETE ON collection_history WHEN OLD.content_id IS NOT NULL BEGIN " +
      "UPDATE file_scope_contents SET refs = refs - 1 WHERE content_id = OLD.content_id AND scope IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); " +
      "UPDATE file_contents SET refs = refs - 1 WHERE content_id = OLD.content_id; END",
    "CREATE TRIGGER collection_history_inline_removed AFTER DELETE ON collection_history WHEN OLD.content_id IS NULL AND OLD.body_bytes > 0 BEGIN " +
      "UPDATE file_space SET body_bytes = body_bytes - OLD.body_bytes; " +
      "UPDATE file_shares SET body_bytes = body_bytes - (OLD.body_bytes) WHERE who IN (CASE WHEN OLD.filer GLOB 'client:*' THEN '*' ELSE 'owner' END, OLD.filer); END",
    "CREATE TRIGGER collection_history_kept BEFORE UPDATE ON collection_history BEGIN " +
      "SELECT RAISE(ABORT, 'a history entry is never changed'); END",
    "CREATE TRIGGER collection_history_logged_insert AFTER INSERT ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'space', NEW.space, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'prev', NEW.prev, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_update AFTER UPDATE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.change IS NEW.change); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'collection_history', 'row', json_object('change', NEW.change, 'collection', NEW.collection, 'space', NEW.space, 'key', NEW.key, 'revision', NEW.revision, 'op', NEW.op, 'body_json', NEW.body_json, 'at', NEW.at, 'writer', NEW.writer, 'prev', NEW.prev, 'body_bytes', NEW.body_bytes, 'content_id', NEW.content_id, 'filer', NEW.filer)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER collection_history_logged_delete AFTER DELETE ON collection_history WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'collection_history', 'key', json_array(OLD.change)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE INDEX collection_writers ON collection_rows (collection, writer)",
    "CREATE INDEX collection_creators ON collection_rows (collection, creator)",
    "CREATE INDEX collection_changes ON collection_rows (change)",
  ]),
  // 32 (`connections.ts`; `untangle-2026-11/free-model-ranking.md`): how strong each active
  // connection's models are, where its source record says where its vendor lists that
  // (`strength`): the scores of its models the listing gave (a JSON list of id and score
  // pairs, null until read; within `MODELS_JSON_MAX`, as each pair is shorter than its
  // model's record), and when the `connections` lane reads it next. A row is an active
  // connection's alone: its revoke deletes it. The lane makes one for each active connection
  // it has not considered, the ones from before among them, so none needs a reconnect. The
  // vendor's, read again, not the owner's: not exported.
  Object.freeze([
    "CREATE TABLE connection_strength (connection TEXT PRIMARY KEY CHECK " +
      "(length(connection) = 25), scores TEXT CHECK (scores IS NULL OR (json_valid(scores) " +
      "AND length(CAST(scores AS BLOB)) <= 655360)), due REAL) WITHOUT ROWID",
    "CREATE INDEX connection_strength_due ON connection_strength (due) WHERE due IS NOT NULL",
  ]),
  // 33 (`connections.ts`; `untangle-2026-11/served-models.md`): which of each active
  // connection's models its vendor serves it, where its source record says where its vendor
  // lists them (`listing`): each of its models the listing lists, with its score or null (a
  // JSON list of id and score pairs, null until read; within `MODELS_JSON_MAX`, as each pair
  // is shorter than its model's record), and when the `connections` lane reads it next. It
  // replaces migration 32's scores, which held only the scored models, so read as the served
  // ones they would drop every unscored one: the lane makes each active connection's row due
  // at once, so none needs a reconnect. A row is an active connection's alone: its revoke
  // deletes it. The vendor's, read again, not the owner's: not exported.
  Object.freeze([
    "DROP TABLE connection_strength",
    "CREATE TABLE connection_listing (connection TEXT PRIMARY KEY CHECK " +
      "(length(connection) = 25), models TEXT CHECK (models IS NULL OR (json_valid(models) " +
      "AND length(CAST(models AS BLOB)) <= 655360)), due REAL) WITHOUT ROWID",
    "CREATE INDEX connection_listing_due ON connection_listing (due) WHERE due IS NOT NULL",
  ]),
  // 34 (`connections.ts`; `untangle-2026-11/listing-records.md`): each active model
  // connection's models as the `connections` lane last read them: the records its blob reaches
  // by the gateway's catalog now, of them the ones its vendor's listing lists where its record
  // names one, each with its score or null (a JSON list of record and score pairs, null until
  // read, within `MODELS_JSON_MAX`), and when the lane reads them next. It replaces migration
  // 33's listing, which held the ids of the models committed at connect, so a catalog bump
  // reached no connection: the lane makes each active connection's row due at once, so none
  // needs a reconnect. A row is an active connection's alone: its revoke deletes it. The
  // gateway's and the vendor's, read again, not the owner's: not exported.
  Object.freeze([
    "DROP TABLE connection_listing",
    "CREATE TABLE connection_models (connection TEXT PRIMARY KEY CHECK " +
      "(length(connection) = 25), models TEXT CHECK (models IS NULL OR (json_valid(models) " +
      "AND length(CAST(models AS BLOB)) <= 655360)), due REAL) WITHOUT ROWID",
    "CREATE INDEX connection_models_due ON connection_models (due) WHERE due IS NOT NULL",
  ]),
  // 35 (`connections.ts`; `untangle-2026-11/models-json-max.md`): each connection's models one
  // row a model (`connection_records`): its id, its record as the gateway listed it (within
  // `MODEL_RECORD_MAX`) and its score or null; the commit's records until the lane's first
  // read, each read's after. When the lane reads them next is the connection's row in
  // `connection_model_reads`. They replace migration 34's one JSON value a connection, whose
  // bytes bounded a count times a record. A row is an active connection's alone: its revoke
  // deletes it. Not the owner's, as 34's was not: not exported, and every active connection's
  // read is due at once.
  Object.freeze([
    "DROP TABLE connection_models",
    "CREATE TABLE connection_model_reads (connection TEXT PRIMARY KEY CHECK " +
      "(length(connection) = 25), due REAL) WITHOUT ROWID",
    "CREATE INDEX connection_model_reads_due ON connection_model_reads (due) " +
      "WHERE due IS NOT NULL",
    "CREATE TABLE connection_records (connection TEXT NOT NULL CHECK " +
      "(length(connection) = 25), model TEXT NOT NULL CHECK (length(model) BETWEEN 1 AND 256), " +
      "record TEXT NOT NULL CHECK (json_valid(record) AND length(CAST(record AS BLOB)) <= 2048), " +
      "score REAL, PRIMARY KEY (connection, model)) WITHOUT ROWID",
  ]),
  // 36 (`runs.ts`, `signins.ts`; `untangle-2026-11/place-shapes.md`, ADR-040): where a run
  // runs is the run's own field, apart from its credential. Each run's `place` (`sandbox`, a
  // paired device's `device:<id>`, or a vendor's own agent's `main:<agent>`), chosen with its
  // source as it is admitted and never moved once it starts; and its credential's kind names no
  // place (`vendor_login`). Each engine's sign-in is kept for each place it is signed in at
  // (`sandbox`, or a device's), and its `models`, which nothing read, goes. SQLite changes no
  // check nor key in place, so both tables are made again: every trigger that names one is
  // dropped first (`egress_reservations`' charges among them, which a rename would point at the
  // old table), the old one renamed, the new one made and its rows copied (each run's
  // AUTOINCREMENT sequence with them, so no run id's order is reused), the old dropped, and
  // the indexes and triggers made again, the capture triggers with the new columns. Both are
  // exported and their lines change, so no generation from before is brought forward
  // (`PLACES_KEYED`). A migration ends the generation under way (`backup.ts`).
  Object.freeze([
    "DROP TRIGGER egress_reservations_run_charged",
    "DROP TRIGGER egress_reservations_run_recharged",
    "DROP TRIGGER runs_live_full",
    "DROP TRIGGER runs_settled_once",
    "DROP TRIGGER runs_kept",
    "DROP TRIGGER runs_source_kept",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "DROP TRIGGER runs_logged_delete",
    "DROP INDEX runs_by_request",
    "DROP INDEX runs_live",
    "DROP INDEX runs_by_conversation",
    "DROP INDEX runs_waiting",
    "DROP INDEX runs_settled",
    "ALTER TABLE runs RENAME TO runs_old",
    "CREATE TABLE runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE " +
      "CHECK (length(id) = 36), agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "conversation TEXT NOT NULL CHECK (length(conversation) = 35), source TEXT NOT NULL " +
      "CHECK (length(source) BETWEEN 1 AND 64), credential TEXT NOT NULL CHECK (credential IN " +
      "('vendor_login', 'api_key')), place TEXT NOT NULL CHECK (place = 'sandbox' OR ((place " +
      "GLOB 'device:?*' OR place GLOB 'main:?*') AND length(place) <= 160 AND place NOT GLOB " +
      "'*[^!-~]*')), model TEXT CHECK (model IS NULL OR (length(model) BETWEEN 1 AND 256 AND " +
      "model NOT GLOB '*[^!-~]*')), state TEXT NOT NULL CHECK (state IN ('waiting', 'queued', " +
      "'running', 'succeeded', 'failed', 'unknown')), initiator TEXT NOT NULL CHECK " +
      "(initiator IN ('owner', 'client', 'schedule', 'mail')), client TEXT CHECK (client IS " +
      "NULL OR length(client) = 64), stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= " +
      "1024), request TEXT CHECK (request IS NULL OR length(request) = 64), unattended " +
      "INTEGER NOT NULL CHECK (unattended IN (0, 1)), mail TEXT CHECK (mail IS NULL OR " +
      "length(mail) = 36), cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK " +
      "(cancel_requested IN (0, 1)), requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= " +
      "0), tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0), cost INTEGER NOT NULL " +
      "DEFAULT 0 CHECK (cost >= 0), last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= " +
      "0), result TEXT CHECK (result IS NULL OR length(CAST(result AS BLOB)) <= 16384), " +
      "result_cut INTEGER NOT NULL DEFAULT 0 CHECK (result_cut IN (0, 1)), error TEXT CHECK " +
      "(error IS NULL OR length(CAST(error AS BLOB)) <= 1024), code TEXT CHECK (code IS NULL " +
      "OR length(code) BETWEEN 1 AND 64), exit_code INTEGER, created_at REAL NOT NULL, " +
      "started_at REAL, settled_at REAL, lease_id TEXT CHECK (lease_id IS NULL OR " +
      "length(lease_id) = 32), epoch INTEGER, beat_at REAL, sandbox_ms INTEGER CHECK " +
      "(sandbox_ms IS NULL OR sandbox_ms >= 0), sandbox_wait INTEGER NOT NULL DEFAULT 0 CHECK " +
      "(sandbox_wait IN (0, 1) AND (sandbox_wait = 0 OR state = 'waiting')), CHECK ((state IN " +
      "('waiting', 'queued', 'running')) = (settled_at IS NULL)), CHECK (state NOT IN " +
      "('queued', 'running') OR (lease_id IS NOT NULL AND epoch IS NOT NULL AND beat_at IS " +
      "NOT NULL)), CHECK (initiator != 'client' OR client IS NOT NULL), CHECK (initiator != " +
      "'owner' OR client IS NULL))",
    "INSERT INTO runs (seq, id, agent, conversation, source, credential, place, model, " +
      "state, initiator, client, stamp, request, unattended, mail, cancel_requested, " +
      "requests, tokens, cost, last_seq, result, result_cut, error, code, exit_code, " +
      "created_at, started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, " +
      "sandbox_wait) SELECT seq, id, agent, conversation, source, CASE credential WHEN " +
      "'vendor_login_in_sandbox' THEN 'vendor_login' ELSE credential END, 'sandbox', model, " +
      "state, initiator, client, stamp, request, unattended, mail, cancel_requested, " +
      "requests, tokens, cost, last_seq, result, result_cut, error, code, exit_code, " +
      "created_at, started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, sandbox_wait " +
      "FROM runs_old",
    "DELETE FROM sqlite_sequence WHERE name = 'runs'",
    "INSERT INTO sqlite_sequence (name, seq) SELECT 'runs', seq FROM sqlite_sequence WHERE " +
      "name = 'runs_old'",
    "DROP TABLE runs_old",
    "CREATE UNIQUE INDEX runs_by_request ON runs (request) WHERE request IS NOT NULL",
    "CREATE INDEX runs_live ON runs (state) WHERE state IN ('queued', 'running')",
    "CREATE INDEX runs_by_conversation ON runs (conversation, seq)",
    "CREATE INDEX runs_waiting ON runs (seq) WHERE state = 'waiting'",
    "CREATE INDEX runs_settled ON runs (settled_at, seq) WHERE settled_at IS NOT NULL",
    "CREATE TRIGGER runs_live_full BEFORE INSERT ON runs WHEN (SELECT COUNT(*) FROM runs " +
      "WHERE state IN ('queued', 'running')) >= 1000 BEGIN SELECT RAISE(ABORT, 'runs_full: " +
      "1000 runs are live'); END",
    "CREATE TRIGGER runs_settled_once BEFORE UPDATE OF state ON runs WHEN OLD.state NOT IN " +
      "('waiting', 'queued', 'running') BEGIN SELECT RAISE(ABORT, 'a run is settled once'); " +
      "END",
    "CREATE TRIGGER runs_kept BEFORE UPDATE OF seq, id, agent, conversation, initiator, " +
      "client, stamp, request, unattended, mail, created_at ON runs BEGIN SELECT RAISE(ABORT, " +
      "'a run never changes what it was admitted as'); END",
    "CREATE TRIGGER runs_source_kept BEFORE UPDATE OF source, credential, place ON runs " +
      "WHEN OLD.state != 'waiting' BEGIN SELECT RAISE(ABORT, 'a run never changes what it was " +
      "admitted as'); END",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'sandbox_wait', NEW.sandbox_wait)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'sandbox_wait', NEW.sandbox_wait)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_delete AFTER DELETE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_run_charged AFTER UPDATE OF charge ON egress_reservations WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL BEGIN UPDATE runs SET requests = requests + 1, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER egress_reservations_run_recharged AFTER UPDATE OF charge, tokens, cost ON egress_reservations WHEN NEW.charge IS NOT NULL AND OLD.charge IS NOT NULL AND ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) OR (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)) BEGIN UPDATE runs SET requests = requests + 0, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "DROP TRIGGER engine_signins_full",
    "DROP TRIGGER engine_signins_logged_insert",
    "DROP TRIGGER engine_signins_logged_update",
    "DROP TRIGGER engine_signins_logged_delete",
    "ALTER TABLE engine_signins RENAME TO engine_signins_old",
    "CREATE TABLE engine_signins (engine TEXT NOT NULL CHECK (length(engine) BETWEEN 1 AND " +
      "64), place TEXT NOT NULL CHECK (place = 'sandbox' OR (place GLOB 'device:?*' AND " +
      "length(place) <= 160 AND place NOT GLOB '*[^!-~]*')), signed_in INTEGER NOT NULL CHECK " +
      "(signed_in IN (0, 1)), checked_at REAL NOT NULL, changed_at REAL NOT NULL, PRIMARY KEY " +
      "(engine, place)) WITHOUT ROWID",
    "INSERT INTO engine_signins (engine, place, signed_in, checked_at, changed_at) SELECT " +
      "engine, 'sandbox', signed_in, checked_at, changed_at FROM engine_signins_old",
    "DROP TABLE engine_signins_old",
    "CREATE TRIGGER engine_signins_full BEFORE INSERT ON engine_signins WHEN (SELECT " +
      "COUNT(*) FROM engine_signins) >= 64 BEGIN SELECT RAISE(ABORT, 'engine_signins_full: 64 " +
      "sign-ins are known'); END",
    "CREATE TRIGGER engine_signins_logged_insert AFTER INSERT ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'engine_signins', 'row', json_object('engine', NEW.engine, 'place', NEW.place, 'signed_in', NEW.signed_in, 'checked_at', NEW.checked_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER engine_signins_logged_update AFTER UPDATE ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'engine_signins', 'key', json_array(OLD.engine, OLD.place)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.engine IS NEW.engine AND OLD.place IS NEW.place); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'engine_signins', 'row', json_object('engine', NEW.engine, 'place', NEW.place, 'signed_in', NEW.signed_in, 'checked_at', NEW.checked_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER engine_signins_logged_delete AFTER DELETE ON engine_signins WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'engine_signins', 'key', json_array(OLD.engine, OLD.place)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 37 (`devices.ts`; `untangle-2026-11/device-door.md`, ADR-040 decision 8): the owner's
  // paired devices and the pairings in flight. `devices` holds each device's key id (an
  // ADR-028 key whose directory entry is the doors', `k:<id>`), the name and system it
  // paired as, when, when it was last seen, and when a restore's fence revoked it (its key is
  // gone from the directory, so it must pair again); the owner's revoke deletes its row. It is
  // exported, so it is logged as the rest are. `device_pairings` holds each pairing in flight until its
  // device claims it or it lapses: the SHA-256 of its device code's secret, its user code,
  // what the device names itself, the owner's answer, and its poll's last time and interval.
  // A pairing is never exported: it is a code in flight, which a restored owner asks again
  // (its life since migration 54 its row's, no fixed one).
  Object.freeze([
    "CREATE TABLE devices (key_id TEXT PRIMARY KEY CHECK (length(key_id) = 16 AND key_id " +
      "NOT GLOB '*[^0-9a-f]*'), name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80), " +
      "os TEXT NOT NULL CHECK (os IN ('macos', 'windows', 'linux')), paired_at " +
      "INTEGER NOT NULL, seen_at INTEGER, revoked_at INTEGER) WITHOUT ROWID",
    "CREATE TABLE device_pairings (code TEXT PRIMARY KEY CHECK (length(code) = 64 AND code " +
      "NOT GLOB '*[^0-9a-f]*'), user_code TEXT NOT NULL UNIQUE CHECK (length(user_code) = 8 " +
      "AND user_code NOT GLOB '*[^BCDFGHJKLMNPQRSTVWXZ]*'), name TEXT NOT NULL CHECK " +
      "(length(name) BETWEEN 1 AND 80), os TEXT NOT NULL CHECK (os IN ('macos', " +
      "'windows', 'linux')), state TEXT NOT NULL CHECK (state IN ('pending', 'approved', " +
      "'denied')), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, polled_at REAL, " +
      "interval INTEGER NOT NULL CHECK (interval >= 1)) WITHOUT ROWID",
    "CREATE TRIGGER devices_logged_insert AFTER INSERT ON devices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'devices', 'row', json_object('key_id', NEW.key_id, 'name', NEW.name, 'os', NEW.os, 'paired_at', NEW.paired_at, 'seen_at', NEW.seen_at, 'revoked_at', NEW.revoked_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER devices_logged_update AFTER UPDATE ON devices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'devices', 'key', json_array(OLD.key_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.key_id IS NEW.key_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'devices', 'row', json_object('key_id', NEW.key_id, 'name', NEW.name, 'os', NEW.os, 'paired_at', NEW.paired_at, 'seen_at', NEW.seen_at, 'revoked_at', NEW.revoked_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER devices_logged_delete AFTER DELETE ON devices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'devices', 'key', json_array(OLD.key_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 38 (`runs.ts`; `untangle-2026-11/place-rule.md`, ADR-040 decision 3): a run is placed once,
  // as it is admitted, so a waiting run is not placed: its `source`, `credential`, `place` and
  // `model` are null while it waits (and stay so if it is settled from waiting), and are set
  // together at its admission (the table's check), never a guess at where it may go. Why a
  // waiting run is held until a ring is `held`, which replaces `sandbox_wait`: `line`, the
  // platform's line for room among E2B's sandboxes, which rings the owner (`sandboxRung`);
  // `place`, no place it may use can take it now, rung when what could place it changes
  // (`placeRung`). Made again as 36 made it, its triggers and indexes with it; each waiting
  // row's choice is dropped, as it is chosen again at its turn. An outside client's sandbox's
  // sign-ins are kept past its lease (`client_signins`, one row a client and engine that signs
  // in, as its runner last reported it, gone with the client's revoke), as that sandbox keeps
  // its logins: at most the owner's set grants times those engines, a bound of structure,
  // in place of its lease's list (`sandbox_leases.signins`, dropped). A run held for a place
  // is rung by the schema itself, by every write that can change where a run may go: the
  // owner's policy (its places table), a sign-in reported signed in in the owner's sandbox or
  // a client's, a connection made active, and the control record kept (its sign-in switches),
  // so no module that writes one has to remember the runs. Exported, its lines change, so no
  // generation from before is brought forward (`RUNS_UNPLACED`).
  Object.freeze([
    "DROP TRIGGER egress_reservations_run_charged",
    "DROP TRIGGER egress_reservations_run_recharged",
    "DROP TRIGGER runs_live_full",
    "DROP TRIGGER runs_settled_once",
    "DROP TRIGGER runs_kept",
    "DROP TRIGGER runs_source_kept",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "DROP TRIGGER runs_logged_delete",
    "DROP INDEX runs_by_request",
    "DROP INDEX runs_live",
    "DROP INDEX runs_by_conversation",
    "DROP INDEX runs_waiting",
    "DROP INDEX runs_settled",
    "ALTER TABLE runs RENAME TO runs_old",
    "CREATE TABLE runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE " +
      "CHECK (length(id) = 36), agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "conversation TEXT NOT NULL CHECK (length(conversation) = 35), source TEXT CHECK " +
      "(source IS NULL OR length(source) BETWEEN 1 AND 64), credential TEXT CHECK " +
      "(credential IS NULL OR credential IN ('vendor_login', 'api_key')), place TEXT CHECK " +
      "(place IS NULL OR place = 'sandbox' OR ((place GLOB 'device:?*' OR place GLOB " +
      "'main:?*') AND length(place) <= 160 AND place NOT GLOB '*[^!-~]*')), model TEXT CHECK " +
      "(model IS NULL OR (length(model) BETWEEN 1 AND 256 AND model NOT GLOB '*[^!-~]*')), " +
      "state TEXT NOT NULL CHECK (state IN ('waiting', 'queued', 'running', 'succeeded', " +
      "'failed', 'unknown')), initiator TEXT NOT NULL CHECK (initiator IN ('owner', " +
      "'client', 'schedule', 'mail')), client TEXT CHECK (client IS NULL OR length(client) = " +
      "64), stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= 1024), request TEXT CHECK " +
      "(request IS NULL OR length(request) = 64), unattended INTEGER NOT NULL CHECK " +
      "(unattended IN (0, 1)), mail TEXT CHECK (mail IS NULL OR length(mail) = 36), " +
      "cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)), " +
      "requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0), tokens INTEGER NOT NULL " +
      "DEFAULT 0 CHECK (tokens >= 0), cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0), " +
      "last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0), result TEXT CHECK (result " +
      "IS NULL OR length(CAST(result AS BLOB)) <= 16384), result_cut INTEGER NOT NULL " +
      "DEFAULT 0 CHECK (result_cut IN (0, 1)), error TEXT CHECK (error IS NULL OR " +
      "length(CAST(error AS BLOB)) <= 1024), code TEXT CHECK (code IS NULL OR length(code) " +
      "BETWEEN 1 AND 64), exit_code INTEGER, created_at REAL NOT NULL, started_at REAL, " +
      "settled_at REAL, lease_id TEXT CHECK (lease_id IS NULL OR length(lease_id) = 32), " +
      "epoch INTEGER, beat_at REAL, sandbox_ms INTEGER CHECK (sandbox_ms IS NULL OR " +
      "sandbox_ms >= 0), held TEXT CHECK (held IS NULL OR (held IN ('line', 'place') AND " +
      "state = 'waiting')), CHECK ((source IS NULL) = (place IS NULL) AND (credential IS " +
      "NULL) = (place IS NULL) AND (place IS NOT NULL OR state NOT IN ('queued', " +
      "'running'))), CHECK ((state IN ('waiting', 'queued', 'running')) = (settled_at IS " +
      "NULL)), CHECK (state NOT IN ('queued', 'running') OR (lease_id IS NOT NULL AND epoch " +
      "IS NOT NULL AND beat_at IS NOT NULL)), CHECK (initiator != 'client' OR client IS NOT " +
      "NULL), CHECK (initiator != 'owner' OR client IS NULL))",
    "INSERT INTO runs (seq, id, agent, conversation, source, credential, place, model, " +
      "state, initiator, client, stamp, request, unattended, mail, cancel_requested, " +
      "requests, tokens, cost, last_seq, result, result_cut, error, code, exit_code, " +
      "created_at, started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, held) " +
      "SELECT seq, id, agent, conversation, CASE WHEN state = 'waiting' THEN NULL ELSE " +
      "source END, CASE WHEN state = 'waiting' THEN NULL ELSE credential END, CASE WHEN " +
      "state = 'waiting' THEN NULL ELSE place END, CASE WHEN state = 'waiting' THEN NULL " +
      "ELSE model END, state, initiator, client, stamp, request, unattended, mail, " +
      "cancel_requested, requests, tokens, cost, last_seq, result, result_cut, error, code, " +
      "exit_code, created_at, started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, " +
      "CASE WHEN sandbox_wait = 1 THEN 'line' END FROM runs_old",
    "DELETE FROM sqlite_sequence WHERE name = 'runs'",
    "INSERT INTO sqlite_sequence (name, seq) SELECT 'runs', seq FROM sqlite_sequence WHERE " +
      "name = 'runs_old'",
    "DROP TABLE runs_old",
    "CREATE UNIQUE INDEX runs_by_request ON runs (request) WHERE request IS NOT NULL",
    "CREATE INDEX runs_live ON runs (state) WHERE state IN ('queued', 'running')",
    "CREATE INDEX runs_by_conversation ON runs (conversation, seq)",
    "CREATE INDEX runs_waiting ON runs (seq) WHERE state = 'waiting'",
    "CREATE INDEX runs_settled ON runs (settled_at, seq) WHERE settled_at IS NOT NULL",
    "CREATE TRIGGER runs_live_full BEFORE INSERT ON runs WHEN (SELECT COUNT(*) FROM runs " +
      "WHERE state IN ('queued', 'running')) >= 1000 BEGIN SELECT RAISE(ABORT, 'runs_full: " +
      "1000 runs are live'); END",
    "CREATE TRIGGER runs_settled_once BEFORE UPDATE OF state ON runs WHEN OLD.state NOT IN " +
      "('waiting', 'queued', 'running') BEGIN SELECT RAISE(ABORT, 'a run is settled once'); " +
      "END",
    "CREATE TRIGGER runs_kept BEFORE UPDATE OF seq, id, agent, conversation, initiator, " +
      "client, stamp, request, unattended, mail, created_at ON runs BEGIN SELECT " +
      "RAISE(ABORT, 'a run never changes what it was admitted as'); END",
    "CREATE TRIGGER runs_source_kept BEFORE UPDATE OF source, credential, place ON runs " +
      "WHEN OLD.state != 'waiting' BEGIN SELECT RAISE(ABORT, 'a run never changes what it " +
      "was admitted as'); END",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_delete AFTER DELETE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_run_charged AFTER UPDATE OF charge ON egress_reservations WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL BEGIN UPDATE runs SET requests = requests + 1, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER egress_reservations_run_recharged AFTER UPDATE OF charge, tokens, cost ON egress_reservations WHEN NEW.charge IS NOT NULL AND OLD.charge IS NOT NULL AND ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) OR (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)) BEGIN UPDATE runs SET requests = requests + 0, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER runs_rung_by_policy AFTER UPDATE OF document ON owner_policy WHEN " +
      "NEW.document != OLD.document BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_signin AFTER INSERT ON engine_signins WHEN NEW.signed_in = " +
      "1 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_signin_again AFTER UPDATE OF signed_in ON engine_signins " +
      "WHEN NEW.signed_in = 1 AND OLD.signed_in = 0 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TABLE client_signins (client TEXT NOT NULL CHECK (length(client) = 64), engine " +
      "TEXT NOT NULL CHECK (length(engine) BETWEEN 1 AND 64), signed_in INTEGER NOT NULL " +
      "CHECK (signed_in IN (0, 1)), checked_at REAL NOT NULL, changed_at REAL NOT NULL, " +
      "PRIMARY KEY (client, engine)) WITHOUT ROWID",
    "ALTER TABLE sandbox_leases DROP COLUMN signins",
    "CREATE TRIGGER runs_rung_by_client_signin AFTER INSERT ON client_signins WHEN " +
      "NEW.signed_in = 1 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_client_signin_again AFTER UPDATE OF signed_in ON " +
      "client_signins WHEN NEW.signed_in = 1 AND OLD.signed_in = 0 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_connection AFTER UPDATE OF status ON connections WHEN " +
      "NEW.status = 'active' AND OLD.status != 'active' BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_control AFTER INSERT ON control_kept " +
      "BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_control_again AFTER UPDATE OF text ON control_kept WHEN " +
      "NEW.text != OLD.text BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
  ]),
  // 39 (`notices.ts`; `untangle-2026-11/owner-notice-agent-text.md`): a refusal's notice
  // keeps the newest refusal's own words beside it as data (`said`), never inside the
  // notice's words, which are the platform's: a run's, a schedule's or a mail's refusal
  // can quote the agent's own files. Cut to a notice's characters, as `detail` is. Its
  // capture triggers are made again with the column.
  Object.freeze([
    "DROP TRIGGER owner_notices_logged_insert",
    "DROP TRIGGER owner_notices_logged_update",
    "ALTER TABLE owner_notices ADD COLUMN said TEXT CHECK (said IS NULL OR " +
      "length(said) <= 1024)",
    "CREATE TRIGGER owner_notices_logged_insert AFTER INSERT ON owner_notices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_notices', 'row', json_object('seq', NEW.seq, 'at', NEW.at, 'type', NEW.type, 'detail', NEW.detail, 'said', NEW.said)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER owner_notices_logged_update AFTER UPDATE ON owner_notices WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'owner_notices', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'owner_notices', 'row', json_object('seq', NEW.seq, 'at', NEW.at, 'type', NEW.type, 'detail', NEW.detail, 'said', NEW.said)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 40 (`runs.ts`, `devices.ts`; `untangle-2026-11/device-run.md`, ADR-040 decision 7): a
  // device's run whose heartbeat lapsed is `away`, live and unsettled (its conversation busy,
  // its grant kept, counted among the live runs), never settled twice, and only at a device;
  // a waiting run may be held for `room` at a place that would take it, rung by what frees
  // room: a sandbox lease's row gone, a device's run settled, the owner's tier changed, or the
  // control record kept (the tier's numbers), beside its rings of 38. Made again as 38 made it,
  // its triggers and indexes with it, and the rings of 38 that name it made again over it. An
  // engine's sign-ins are kept a place: the owner's sandbox and each device, whose rows go
  // with its device's row (its revoke, a restore's fence), and only for an engine whose record
  // signs in, so they are bounded by structure, as a client's are, and their cap goes.
  // Exported, its lines change, so no generation from before is brought forward (`RUNS_AWAY`).
  Object.freeze([
    "DROP TRIGGER runs_rung_by_policy",
    "DROP TRIGGER runs_rung_by_signin",
    "DROP TRIGGER runs_rung_by_signin_again",
    "DROP TRIGGER runs_rung_by_client_signin",
    "DROP TRIGGER runs_rung_by_client_signin_again",
    "DROP TRIGGER runs_rung_by_connection",
    "DROP TRIGGER runs_rung_by_control",
    "DROP TRIGGER runs_rung_by_control_again",
    "DROP TRIGGER egress_reservations_run_charged",
    "DROP TRIGGER egress_reservations_run_recharged",
    "DROP TRIGGER runs_live_full",
    "DROP TRIGGER runs_settled_once",
    "DROP TRIGGER runs_kept",
    "DROP TRIGGER runs_source_kept",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "DROP TRIGGER runs_logged_delete",
    "DROP INDEX runs_by_request",
    "DROP INDEX runs_live",
    "DROP INDEX runs_by_conversation",
    "DROP INDEX runs_waiting",
    "DROP INDEX runs_settled",
    "ALTER TABLE runs RENAME TO runs_old",
    "CREATE TABLE runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE " +
      "CHECK (length(id) = 36), agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "conversation TEXT NOT NULL CHECK (length(conversation) = 35), source TEXT CHECK " +
      "(source IS NULL OR length(source) BETWEEN 1 AND 64), credential TEXT CHECK " +
      "(credential IS NULL OR credential IN ('vendor_login', 'api_key')), place TEXT CHECK " +
      "(place IS NULL OR place = 'sandbox' OR ((place GLOB 'device:?*' OR place GLOB " +
      "'main:?*') AND length(place) <= 160 AND place NOT GLOB '*[^!-~]*')), model TEXT CHECK " +
      "(model IS NULL OR (length(model) BETWEEN 1 AND 256 AND model NOT GLOB '*[^!-~]*')), " +
      "state TEXT NOT NULL CHECK (state IN ('waiting', 'queued', 'running', 'away', " +
      "'succeeded', 'failed', 'unknown')), initiator TEXT NOT NULL CHECK (initiator IN ('owner', " +
      "'client', 'schedule', 'mail')), client TEXT CHECK (client IS NULL OR length(client) = " +
      "64), stamp TEXT CHECK (stamp IS NULL OR length(stamp) <= 1024), request TEXT CHECK " +
      "(request IS NULL OR length(request) = 64), unattended INTEGER NOT NULL CHECK " +
      "(unattended IN (0, 1)), mail TEXT CHECK (mail IS NULL OR length(mail) = 36), " +
      "cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)), " +
      "requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0), tokens INTEGER NOT NULL " +
      "DEFAULT 0 CHECK (tokens >= 0), cost INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0), " +
      "last_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0), result TEXT CHECK (result " +
      "IS NULL OR length(CAST(result AS BLOB)) <= 16384), result_cut INTEGER NOT NULL " +
      "DEFAULT 0 CHECK (result_cut IN (0, 1)), error TEXT CHECK (error IS NULL OR " +
      "length(CAST(error AS BLOB)) <= 1024), code TEXT CHECK (code IS NULL OR length(code) " +
      "BETWEEN 1 AND 64), exit_code INTEGER, created_at REAL NOT NULL, started_at REAL, " +
      "settled_at REAL, lease_id TEXT CHECK (lease_id IS NULL OR length(lease_id) = 32), " +
      "epoch INTEGER, beat_at REAL, sandbox_ms INTEGER CHECK (sandbox_ms IS NULL OR " +
      "sandbox_ms >= 0), held TEXT CHECK (held IS NULL OR (held IN ('line', 'place', 'room') AND " +
      "state = 'waiting')), CHECK ((source IS NULL) = (place IS NULL) AND (credential IS " +
      "NULL) = (place IS NULL) AND (place IS NOT NULL OR state NOT IN ('queued', " +
      "'running', 'away'))), CHECK ((state IN ('waiting', 'queued', 'running', 'away')) = " +
      "(settled_at IS NULL)), CHECK (state NOT IN ('queued', 'running', 'away') OR (lease_id " +
      "IS NOT NULL AND epoch " +
      "IS NOT NULL AND beat_at IS NOT NULL)), CHECK (state != 'away' OR place GLOB 'device:?*'), CHECK (initiator != 'client' OR client IS NOT " +
      "NULL), CHECK (initiator != 'owner' OR client IS NULL))",
    "INSERT INTO runs (seq, id, agent, conversation, source, credential, place, model, " +
      "state, initiator, client, stamp, request, unattended, mail, cancel_requested, " +
      "requests, tokens, cost, last_seq, result, result_cut, error, code, exit_code, " +
      "created_at, started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, held) " +
      "SELECT seq, id, agent, conversation, source, credential, place, model, state, " +
      "initiator, client, stamp, request, unattended, mail, cancel_requested, requests, " +
      "tokens, cost, last_seq, result, result_cut, error, code, exit_code, created_at, " +
      "started_at, settled_at, lease_id, epoch, beat_at, sandbox_ms, held FROM runs_old",
    "DELETE FROM sqlite_sequence WHERE name = 'runs'",
    "INSERT INTO sqlite_sequence (name, seq) SELECT 'runs', seq FROM sqlite_sequence WHERE " +
      "name = 'runs_old'",
    "DROP TABLE runs_old",
    "CREATE UNIQUE INDEX runs_by_request ON runs (request) WHERE request IS NOT NULL",
    "CREATE INDEX runs_live ON runs (state) WHERE state IN ('queued', 'running', 'away')",
    "CREATE INDEX runs_by_conversation ON runs (conversation, seq)",
    "CREATE INDEX runs_waiting ON runs (seq) WHERE state = 'waiting'",
    "CREATE INDEX runs_settled ON runs (settled_at, seq) WHERE settled_at IS NOT NULL",
    "CREATE TRIGGER runs_live_full BEFORE INSERT ON runs WHEN (SELECT COUNT(*) FROM runs " +
      "WHERE state IN ('queued', 'running', 'away')) >= 1000 BEGIN SELECT RAISE(ABORT, 'runs_full: " +
      "1000 runs are live'); END",
    "CREATE TRIGGER runs_settled_once BEFORE UPDATE OF state ON runs WHEN OLD.state NOT IN " +
      "('waiting', 'queued', 'running', 'away') BEGIN SELECT RAISE(ABORT, 'a run is settled once'); " +
      "END",
    "CREATE TRIGGER runs_kept BEFORE UPDATE OF seq, id, agent, conversation, initiator, " +
      "client, stamp, request, unattended, mail, created_at ON runs BEGIN SELECT " +
      "RAISE(ABORT, 'a run never changes what it was admitted as'); END",
    "CREATE TRIGGER runs_source_kept BEFORE UPDATE OF source, credential, place ON runs " +
      "WHEN OLD.state != 'waiting' BEGIN SELECT RAISE(ABORT, 'a run never changes what it " +
      "was admitted as'); END",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_delete AFTER DELETE ON runs WHEN (SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_run_charged AFTER UPDATE OF charge ON egress_reservations WHEN OLD.charge IS NULL AND NEW.charge IS NOT NULL BEGIN UPDATE runs SET requests = requests + 1, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER egress_reservations_run_recharged AFTER UPDATE OF charge, tokens, cost ON egress_reservations WHEN NEW.charge IS NOT NULL AND OLD.charge IS NOT NULL AND ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END) OR (CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) != (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)) BEGIN UPDATE runs SET requests = requests + 0, tokens = tokens + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_tokens WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.tokens, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_tokens WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.tokens, 0) ELSE 0 END)), cost = cost + ((CASE WHEN NEW.charge IN ('held', 'unknown') THEN NEW.est_cost WHEN NEW.charge IN ('succeeded', 'failed') THEN coalesce(NEW.cost, 0) ELSE 0 END) - (CASE WHEN OLD.charge IN ('held', 'unknown') THEN OLD.est_cost WHEN OLD.charge IN ('succeeded', 'failed') THEN coalesce(OLD.cost, 0) ELSE 0 END)) WHERE id = NEW.run; END",
    "CREATE TRIGGER runs_rung_by_policy AFTER UPDATE OF document ON owner_policy WHEN " +
      "NEW.document != OLD.document BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_signin AFTER INSERT ON engine_signins WHEN NEW.signed_in = " +
      "1 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_signin_again AFTER UPDATE OF signed_in ON engine_signins " +
      "WHEN NEW.signed_in = 1 AND OLD.signed_in = 0 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_client_signin AFTER INSERT ON client_signins WHEN " +
      "NEW.signed_in = 1 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_client_signin_again AFTER UPDATE OF signed_in ON " +
      "client_signins WHEN NEW.signed_in = 1 AND OLD.signed_in = 0 BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_connection AFTER UPDATE OF status ON connections WHEN " +
      "NEW.status = 'active' AND OLD.status != 'active' BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_control AFTER INSERT ON control_kept " +
      "BEGIN UPDATE runs SET held = NULL WHERE held IN ('place', 'room'); END",
    "CREATE TRIGGER runs_rung_by_control_again AFTER UPDATE OF text ON control_kept WHEN " +
      "NEW.text != OLD.text BEGIN UPDATE runs SET held = NULL WHERE held IN ('place', 'room'); " +
      "END",
    "CREATE TRIGGER runs_rung_by_lease_gone AFTER DELETE ON sandbox_leases BEGIN UPDATE " +
      "runs SET held = NULL WHERE held = 'room'; END",
    "CREATE TRIGGER runs_rung_by_device_run AFTER UPDATE OF state ON runs WHEN OLD.place " +
      "GLOB 'device:?*' AND OLD.state IN ('queued', 'running', 'away') AND NEW.state IN " +
      "('succeeded', 'failed', 'unknown') BEGIN UPDATE runs SET held = NULL WHERE held = " +
      "'room'; END",
    "CREATE TRIGGER runs_rung_by_tier AFTER UPDATE OF tier ON owner_admission WHEN NEW.tier " +
      "IS NOT OLD.tier BEGIN UPDATE runs SET held = NULL WHERE held = 'room'; END",
    "DROP TRIGGER engine_signins_full",
    "CREATE TRIGGER devices_signins_gone AFTER DELETE ON devices BEGIN DELETE FROM " +
      "engine_signins WHERE place = 'device:' || OLD.key_id; END",
    "CREATE TRIGGER devices_signins_fenced AFTER UPDATE OF revoked_at ON devices WHEN " +
      "NEW.revoked_at IS NOT NULL BEGIN DELETE FROM engine_signins WHERE place = 'device:' " +
      "|| OLD.key_id; END",
  ]),
  // 41 (`files.ts` `syncReported`; `untangle-2026-11/sync-unnamed-clear.md`): a sandbox
  // lease keeps when the newest sync report it applied started, on its VM's clock in ms, so
  // an older report, landing late (another run's first, a refused batch posted again),
  // changes nothing. One a lease, so bounded by the sandboxes; not exported, as the lease is.
  Object.freeze([
    "ALTER TABLE sandbox_leases ADD COLUMN unnamed_at INTEGER CHECK (unnamed_at IS NULL OR " +
      "unnamed_at >= 0)",
  ]),
  // 42 (`devices.ts`; `untangle-2026-11/device-root-install.md` §12): the protected install's
  // helper's own key. `device_helpers` holds, for each device whose helper claimed it, the
  // helper's Ed25519 public key (32 bytes, base64url), the one key the owner trusts its
  // report's `install` and `parent_tier` from; a device with no row is not helper-held. One a
  // device, deleted with it; never exported, since a restore revokes every device and each
  // pairs again. A pairing in flight names the helper's key, when its helper asked, and the
  // device the claim replaces, revoked at the claim.
  Object.freeze([
    "CREATE TABLE device_helpers (key_id TEXT PRIMARY KEY CHECK (length(key_id) = 16 AND " +
      "key_id NOT GLOB '*[^0-9a-f]*'), helper_key TEXT NOT NULL CHECK (length(helper_key) = " +
      "43 AND helper_key NOT GLOB '*[^A-Za-z0-9_-]*')) WITHOUT ROWID",
    "ALTER TABLE device_pairings ADD COLUMN helper_key TEXT CHECK (helper_key IS NULL OR " +
      "(length(helper_key) = 43 AND helper_key NOT GLOB '*[^A-Za-z0-9_-]*'))",
    "ALTER TABLE device_pairings ADD COLUMN replaces TEXT CHECK (replaces IS NULL OR " +
      "(length(replaces) = 16 AND replaces NOT GLOB '*[^0-9a-f]*'))",
  ]),
  // 43 (`runs.ts`; `untangle-2026-11/place-unattended.md`): a schedule's `due_s`, how long
  // after each fire its work is due (null for none), exported with it; and `run_offers`, one
  // row a run not settled that has a due (`due`, seconds since the epoch) or whose input was
  // handed to a vendor's own agent as mail (`handed`, that mail's id, which a reply names as
  // its parent), gone with its settle (`Runs.settle`). Not exported: a run's offer lives
  // only while the run does. And the rings of a run held for a place (migration 38's) for
  // what makes a vendor's own agent a place for it: an outside agent registered, enabled,
  // disabled or moved to another delivery method; a subscription to ring it; its client's
  // grant made, or changed in mode or in the agent it is; and its reading any mail, which
  // ends its skip after hand-offs left unread (`HANDOFF_MISSES`).
  Object.freeze([
    "ALTER TABLE run_schedules ADD COLUMN due_s INTEGER CHECK (due_s IS NULL OR due_s >= 1)",
    "DROP TRIGGER run_schedules_logged_insert",
    "DROP TRIGGER run_schedules_logged_update",
    "CREATE TRIGGER run_schedules_logged_insert AFTER INSERT ON run_schedules WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_schedules', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'input', NEW.input, 'trigger', NEW.trigger, 'cron', NEW.cron, 'next_at', NEW.next_at, 'client', NEW.client, 'stamp', NEW.stamp, 'origin', NEW.origin, 'last_run', NEW.last_run, 'last_error', NEW.last_error, 'created_at', NEW.created_at, 'due_s', NEW.due_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER run_schedules_logged_update AFTER UPDATE ON run_schedules WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'run_schedules', 'key', json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'run_schedules', 'row', json_object('id', NEW.id, 'agent', NEW.agent, 'input', NEW.input, 'trigger', NEW.trigger, 'cron', NEW.cron, 'next_at', NEW.next_at, 'client', NEW.client, 'stamp', NEW.stamp, 'origin', NEW.origin, 'last_run', NEW.last_run, 'last_error', NEW.last_error, 'created_at', NEW.created_at, 'due_s', NEW.due_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TABLE run_offers (run TEXT PRIMARY KEY CHECK (length(run) = 36), due REAL, " +
      "handed TEXT CHECK (handed IS NULL OR length(handed) = 36), CHECK (due IS NOT NULL OR " +
      "handed IS NOT NULL)) WITHOUT ROWID",
    "CREATE UNIQUE INDEX run_offers_by_mail ON run_offers (handed) WHERE handed IS NOT NULL",
    "CREATE TRIGGER runs_rung_by_outside_agent AFTER INSERT ON outside_agents " +
      "BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_outside_agent_again AFTER UPDATE OF disabled_reason, " +
      "delivery_method ON outside_agents BEGIN UPDATE runs SET held = NULL WHERE held = " +
      "'place'; END",
    "CREATE TRIGGER runs_rung_by_callback AFTER INSERT ON wake_callbacks BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_grant AFTER INSERT ON outside_clients BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_grant_again AFTER UPDATE OF mode, agent ON outside_clients " +
      "BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_mail_read AFTER UPDATE OF read_at ON ledger_recipients WHEN " +
      "OLD.read_at IS NULL AND NEW.read_at IS NOT NULL AND NEW.agent_id IN (SELECT agent_id " +
      "FROM outside_agents) BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
  ]),
  // 44 (`ledger.ts`, `authority.ts`; `untangle-2026-11/ledger-shape.md`): the place an outside
  // agent "was" (`command_center_id`, the old stack's command center), its `recipe_id`, the
  // `a2a` delivery no record pushes and a recipient's `unknown` state nothing writes, dropped:
  // the registry keyed by the outside identity alone, its delivery methods the wake records'
  // (`contract/src/wake-records.ts` `admittedMethods`, held by the frozen-bounds guard), and
  // a message, a stamp and a scoped grant without a place, its triples pairs. An identity
  // registered in two places keeps its enabled row, else its newest; the rest are removed as
  // `Ledger.remove` removes an agent, before any trigger is dropped, so every counter follows.
  // The two tables are made again, as 40 made the runs, with every trigger and index on or
  // naming them, but `outside_identities`: the registry's unique key is its index now. The
  // messages lose the column in place. A pending card's digest binds the request that names
  // its place, so the cards go, and the Home notices that ask the owner to approve them: a
  // client files again. Exported, its lines change, so no generation from before is brought
  // forward (`SPACE_DROPPED`).
  Object.freeze([
    "CREATE TABLE outside_agents_gone (agent_id TEXT PRIMARY KEY) WITHOUT ROWID",
    "INSERT INTO outside_agents_gone SELECT a.agent_id FROM outside_agents a WHERE EXISTS " +
      "(SELECT 1 FROM outside_agents b WHERE b.outside_client = a.outside_client AND " +
      "b.outside_family = a.outside_family AND (b.disabled_reason IS NULL, b.created_at, " +
      "b.agent_id) > (a.disabled_reason IS NULL, a.created_at, a.agent_id))",
    "CREATE TABLE outside_mail_gone (message_id TEXT PRIMARY KEY) WITHOUT ROWID",
    "INSERT INTO outside_mail_gone SELECT message_id FROM ledger_recipients WHERE agent_id IN " +
      "(SELECT agent_id FROM outside_agents_gone) UNION SELECT message_id FROM ledger_messages " +
      "WHERE sender_id IN (SELECT agent_id FROM outside_agents_gone)",
    "DELETE FROM wake_callbacks WHERE agent_id IN (SELECT agent_id FROM outside_agents_gone)",
    "DELETE FROM ledger_recipients WHERE message_id IN (SELECT message_id FROM " +
      "outside_mail_gone)",
    "DELETE FROM message_bodies WHERE message_id IN (SELECT message_id FROM " +
      "outside_mail_gone)",
    "DELETE FROM ledger_messages WHERE message_id IN (SELECT message_id FROM " +
      "outside_mail_gone)",
    "DELETE FROM ledger_readers WHERE reader IN (SELECT agent_id FROM outside_agents_gone)",
    "DELETE FROM ledger_wakes WHERE agent_id IN (SELECT agent_id FROM outside_agents_gone)",
    "DELETE FROM outside_agents WHERE agent_id IN (SELECT agent_id FROM outside_agents_gone)",
    "INSERT INTO archive_purges (room_id, at) SELECT room_id, unixepoch('subsec') FROM " +
      "room_members WHERE member_id IN (SELECT agent_id FROM outside_agents_gone) AND EXISTS " +
      "(SELECT 1 FROM archive_segments) ON CONFLICT (room_id) DO NOTHING",
    "DELETE FROM rooms WHERE room_id IN (SELECT room_id FROM room_members WHERE member_id IN " +
      "(SELECT agent_id FROM outside_agents_gone))",
    "DROP TABLE outside_mail_gone",
    "DROP TABLE outside_agents_gone",
    "DROP TRIGGER outside_agents_added",
    "DROP TRIGGER outside_agents_enabled",
    "DROP TRIGGER outside_agents_hold",
    "DROP TRIGGER outside_agents_release",
    "DROP TRIGGER outside_agents_removed",
    "DROP TRIGGER outside_agents_stamped",
    "DROP TRIGGER runs_rung_by_outside_agent",
    "DROP TRIGGER runs_rung_by_outside_agent_again",
    "DROP TRIGGER ledger_recipient_added",
    "DROP TRIGGER ledger_recipient_held",
    "DROP TRIGGER ledger_recipient_released",
    "DROP TRIGGER ledger_recipient_removed",
    "DROP TRIGGER owner_mail_held",
    "DROP TRIGGER owner_mail_released",
    "DROP TRIGGER owner_mail_removed",
    "DROP TRIGGER runs_rung_by_mail_read",
    "DROP TRIGGER outside_clients_held",
    "DROP TRIGGER wake_callbacks_enabled",
    "DROP TRIGGER outside_agents_logged_insert",
    "DROP TRIGGER outside_agents_logged_update",
    "DROP TRIGGER outside_agents_logged_delete",
    "DROP TRIGGER ledger_recipients_logged_insert",
    "DROP TRIGGER ledger_recipients_logged_update",
    "DROP TRIGGER ledger_recipients_logged_delete",
    "DROP TRIGGER ledger_messages_logged_insert",
    "DROP TRIGGER ledger_messages_logged_update",
    "DROP INDEX outside_identities",
    "DROP INDEX outside_ringing",
    "DROP INDEX recipients_by_seq",
    "DROP INDEX recipients_by_state",
    "DROP INDEX recipients_unacked",
    "ALTER TABLE outside_agents RENAME TO outside_agents_old",
    "CREATE TABLE outside_agents (agent_id TEXT PRIMARY KEY, outside_client TEXT NOT NULL, " +
      "outside_family TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('api_key', 'mcp')), " +
      "source_ref TEXT NOT NULL, display_name TEXT NOT NULL, delivery_method TEXT NOT NULL " +
      "CHECK (delivery_method IN ('mcp_event', 'routine_fire', 'webhook', 'pull')), revision " +
      "INTEGER NOT NULL, disabled_reason TEXT, created_at REAL NOT NULL, max_wakes_per_hour " +
      "INTEGER CHECK (max_wakes_per_hour IS NULL OR max_wakes_per_hour >= 1), batch_window_s " +
      "INTEGER NOT NULL DEFAULT 0 CHECK (batch_window_s >= 0), wake_tat REAL, unacked_to_owner " +
      "INTEGER NOT NULL DEFAULT 0 CHECK (unacked_to_owner >= 0), UNIQUE (outside_client, " +
      "outside_family))",
    "INSERT INTO outside_agents (agent_id, outside_client, outside_family, source, " +
      "source_ref, display_name, delivery_method, revision, disabled_reason, created_at, " +
      "max_wakes_per_hour, batch_window_s, wake_tat, unacked_to_owner) SELECT agent_id, " +
      "outside_client, outside_family, source, source_ref, display_name, delivery_method, " +
      "revision, disabled_reason, created_at, max_wakes_per_hour, batch_window_s, wake_tat, " +
      "unacked_to_owner FROM outside_agents_old",
    "DROP TABLE outside_agents_old",
    "ALTER TABLE ledger_recipients RENAME TO ledger_recipients_old",
    "CREATE TABLE ledger_recipients (message_id TEXT NOT NULL PRIMARY KEY, agent_id TEXT NOT " +
      "NULL, seq INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('queued', 'held_cap', " +
      "'woken', 'read', 'replied', 'failed')), changed_at REAL NOT NULL, unacked INTEGER NOT " +
      "NULL DEFAULT 1 CHECK (unacked IN (0, 1)), read_at REAL, failed_reason TEXT)",
    "INSERT INTO ledger_recipients (message_id, agent_id, seq, state, changed_at, unacked, " +
      "read_at, failed_reason) SELECT message_id, agent_id, seq, state, changed_at, unacked, " +
      "read_at, failed_reason FROM ledger_recipients_old",
    "DROP TABLE ledger_recipients_old",
    "ALTER TABLE ledger_messages DROP COLUMN command_center_id",
    "CREATE INDEX outside_ringing ON outside_agents (delivery_method) WHERE disabled_reason " +
      "IS NULL",
    "CREATE INDEX recipients_by_seq ON ledger_recipients (agent_id, seq)",
    "CREATE INDEX recipients_by_state ON ledger_recipients (agent_id, state)",
    "CREATE INDEX recipients_unacked ON ledger_recipients (agent_id, seq) WHERE unacked = 1",
    "CREATE TRIGGER outside_agents_added AFTER INSERT ON outside_agents BEGIN UPDATE " +
      "ledger_usage SET agents = agents + 1, enabled_agents = enabled_agents + " +
      "(NEW.disabled_reason IS NULL); END",
    "CREATE TRIGGER outside_agents_enabled AFTER UPDATE OF disabled_reason ON outside_agents " +
      "WHEN (OLD.disabled_reason IS NULL) != (NEW.disabled_reason IS NULL) BEGIN UPDATE " +
      "ledger_usage SET enabled_agents = enabled_agents + CASE WHEN NEW.disabled_reason IS NULL " +
      "THEN 1 ELSE -1 END; END",
    "CREATE TRIGGER outside_agents_hold AFTER INSERT ON outside_agents BEGIN UPDATE " +
      "outside_clients SET agents = agents + 1 WHERE client = NEW.outside_client; END",
    "CREATE TRIGGER outside_agents_release AFTER DELETE ON outside_agents BEGIN UPDATE " +
      "outside_clients SET agents = agents - 1 WHERE client = OLD.outside_client; END",
    "CREATE TRIGGER outside_agents_removed AFTER DELETE ON outside_agents BEGIN UPDATE " +
      "ledger_usage SET agents = agents - 1, enabled_agents = enabled_agents - " +
      "(OLD.disabled_reason IS NULL); END",
    "CREATE TRIGGER outside_agents_stamped BEFORE UPDATE OF agent_id, outside_client ON " +
      "outside_agents WHEN NEW.agent_id IS NOT OLD.agent_id OR NEW.outside_client IS NOT " +
      "OLD.outside_client BEGIN SELECT RAISE(ABORT, 'a registration never changes its id or " +
      "client'); END",
    "CREATE TRIGGER runs_rung_by_outside_agent AFTER INSERT ON outside_agents BEGIN UPDATE " +
      "runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_outside_agent_again AFTER UPDATE OF disabled_reason, " +
      "delivery_method ON outside_agents BEGIN UPDATE runs SET held = NULL WHERE held = " +
      "'place'; END",
    "CREATE TRIGGER ledger_recipient_added AFTER INSERT ON ledger_recipients WHEN NEW.unacked " +
      "= 1 BEGIN UPDATE ledger_messages SET unacked = unacked + 1 WHERE message_id = " +
      "NEW.message_id; INSERT INTO ledger_readers (reader, unacked) VALUES (NEW.agent_id, 1) ON " +
      "CONFLICT (reader) DO UPDATE SET unacked = unacked + 1; END",
    "CREATE TRIGGER ledger_recipient_held BEFORE UPDATE OF unacked ON ledger_recipients WHEN " +
      "OLD.unacked = 0 AND NEW.unacked = 1 BEGIN SELECT RAISE(ABORT, 'an acked recipient never " +
      "holds its message again'); END",
    "CREATE TRIGGER ledger_recipient_released AFTER UPDATE OF unacked ON ledger_recipients " +
      "WHEN OLD.unacked = 1 AND NEW.unacked = 0 BEGIN UPDATE ledger_messages SET unacked = " +
      "unacked - 1 WHERE message_id = NEW.message_id; UPDATE ledger_readers SET unacked = " +
      "unacked - 1 WHERE reader = NEW.agent_id; END",
    "CREATE TRIGGER ledger_recipient_removed AFTER DELETE ON ledger_recipients WHEN " +
      "OLD.unacked = 1 BEGIN UPDATE ledger_readers SET unacked = unacked - 1 WHERE reader = " +
      "OLD.agent_id; UPDATE ledger_messages SET unacked = unacked - 1 WHERE message_id = " +
      "OLD.message_id; END",
    "CREATE TRIGGER owner_mail_held AFTER INSERT ON ledger_recipients WHEN NEW.agent_id = " +
      "'owner' AND NEW.unacked = 1 BEGIN UPDATE outside_agents SET unacked_to_owner = " +
      "unacked_to_owner + 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = NEW.message_id); UPDATE native_agents SET unacked_to_owner = " +
      "unacked_to_owner + 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_released AFTER UPDATE OF unacked ON ledger_recipients WHEN " +
      "NEW.agent_id = 'owner' AND OLD.unacked = 1 AND NEW.unacked = 0 BEGIN UPDATE " +
      "outside_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = (SELECT " +
      "sender_id FROM ledger_messages WHERE message_id = NEW.message_id); UPDATE native_agents " +
      "SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM " +
      "ledger_messages WHERE message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_removed AFTER DELETE ON ledger_recipients WHEN OLD.agent_id = " +
      "'owner' AND OLD.unacked = 1 BEGIN UPDATE outside_agents SET unacked_to_owner = " +
      "unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = OLD.message_id); UPDATE native_agents SET unacked_to_owner = " +
      "unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = OLD.message_id); END",
    "CREATE TRIGGER runs_rung_by_mail_read AFTER UPDATE OF read_at ON ledger_recipients WHEN " +
      "OLD.read_at IS NULL AND NEW.read_at IS NOT NULL AND NEW.agent_id IN (SELECT agent_id " +
      "FROM outside_agents) BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER outside_clients_held AFTER INSERT ON outside_clients BEGIN UPDATE " +
      "outside_clients SET agents = (SELECT COUNT(*) FROM outside_agents WHERE outside_client = " +
      "NEW.client), held = (SELECT COUNT(*) FROM agent_cards WHERE client = NEW.client) WHERE " +
      "client = NEW.client; END",
    "CREATE TRIGGER wake_callbacks_enabled BEFORE INSERT ON wake_callbacks WHEN NOT EXISTS " +
      "(SELECT 1 FROM outside_agents WHERE agent_id = NEW.agent_id AND disabled_reason IS NULL) " +
      "BEGIN SELECT RAISE(ABORT, 'a doorbell subscription is an enabled agent''s'); END",
    "CREATE TRIGGER outside_agents_logged_insert AFTER INSERT ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_agents', 'row', json_object('agent_id', NEW.agent_id, 'outside_client', NEW.outside_client, 'outside_family', NEW.outside_family, 'source', NEW.source, 'source_ref', NEW.source_ref, 'display_name', NEW.display_name, 'delivery_method', NEW.delivery_method, 'revision', NEW.revision, 'disabled_reason', NEW.disabled_reason, 'created_at', NEW.created_at, 'max_wakes_per_hour', NEW.max_wakes_per_hour, 'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_update AFTER UPDATE ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'outside_agents', 'row', json_object('agent_id', NEW.agent_id, 'outside_client', NEW.outside_client, 'outside_family', NEW.outside_family, 'source', NEW.source, 'source_ref', NEW.source_ref, 'display_name', NEW.display_name, 'delivery_method', NEW.delivery_method, 'revision', NEW.revision, 'disabled_reason', NEW.disabled_reason, 'created_at', NEW.created_at, 'max_wakes_per_hour', NEW.max_wakes_per_hour, 'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_delete AFTER DELETE ON outside_agents WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_insert AFTER INSERT ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked, 'read_at', NEW.read_at, 'failed_reason', NEW.failed_reason)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_update AFTER UPDATE ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_recipients', 'key', json_array(OLD.message_id, OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.message_id IS NEW.message_id AND OLD.agent_id IS NEW.agent_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_recipients', 'row', json_object('message_id', NEW.message_id, 'agent_id', NEW.agent_id, 'seq', NEW.seq, 'state', NEW.state, 'changed_at', NEW.changed_at, 'unacked', NEW.unacked, 'read_at', NEW.read_at, 'failed_reason', NEW.failed_reason)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_recipients_logged_delete AFTER DELETE ON ledger_recipients WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_recipients', 'key', json_array(OLD.message_id, OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_insert AFTER INSERT ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes, 'reply_s', NEW.reply_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER ledger_messages_logged_update AFTER UPDATE ON ledger_messages WHEN (SELECT capturing FROM log_capture) = 1 BEGIN " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'gone', 'table', 'ledger_messages', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS NEW.seq); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'ledger_messages', 'row', json_object('seq', NEW.seq, 'message_id', NEW.message_id, 'room_id', NEW.room_id, 'sender_kind', NEW.sender_kind, 'sender_id', NEW.sender_id, 'client_message_id', NEW.client_message_id, 'body_sha256', NEW.body_sha256, 'parent_id', NEW.parent_id, 'chain_root', NEW.chain_root, 'chain_depth', NEW.chain_depth, 'created_at', NEW.created_at, 'body_bytes', NEW.body_bytes, 'unacked', NEW.unacked, 'authority', NEW.authority, 'attended', NEW.attended, 'line_bytes', NEW.line_bytes, 'reply_s', NEW.reply_s)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "DROP TRIGGER runs_kept",
    "UPDATE runs SET stamp = json_remove(stamp, '$.universe') WHERE stamp IS NOT NULL",
    "CREATE TRIGGER runs_kept BEFORE UPDATE OF seq, id, agent, conversation, initiator, " +
      "client, stamp, request, unattended, mail, created_at ON runs BEGIN SELECT RAISE(ABORT, " +
      "'a run never changes what it was admitted as'); END",
    "UPDATE run_grants SET stamp = json_remove(stamp, '$.universe') WHERE stamp IS NOT NULL",
    "UPDATE run_schedules SET stamp = json_remove(stamp, '$.universe') WHERE stamp IS NOT " +
      "NULL",
    "UPDATE outside_clients SET scopes = (SELECT json_group_array(json(pair)) FROM (SELECT " +
      "DISTINCT json_object('agent', json_extract(value, '$.agent'), 'capability', " +
      "json_extract(value, '$.capability')) AS pair FROM json_each(outside_clients.scopes))) " +
      "WHERE scopes != '[]'",
    "DELETE FROM agent_cards",
    "DELETE FROM owner_notices WHERE type = 'agent_registration'",
  ]),
  // 45 (`grants.ts`, `policy.ts`, `contract/src/capabilities.ts`, `sources/records/`;
  // `untangle-2026-11/old-names.md`): the names the port carried, named for what they mean.
  // The capabilities a grant and a run's grant hold are `read_collections`,
  // `write_collections` and `run_agents`, each rewritten where a row holds the old one; the
  // OpenRouter source is `openrouter` in each row that names a source, the two triggers
  // that keep a settled run's and a charged reservation's source made again around it. A
  // policy document's digest binds its text, which SQL cannot hash again, so a pending
  // proposal naming an old setting, tool or source goes (its agent proposes again), and a
  // policy that still names one stops the object loudly rather than be refused on its next
  // read. Both match a name as a substring anywhere in the document's text, not only at a
  // key. Exported, its lines change, so no generation from
  // before is brought forward (`NAMES_RENAMED`).
  Object.freeze([
    "CREATE TABLE renamed_capabilities (old TEXT PRIMARY KEY, new TEXT NOT NULL) " +
      "WITHOUT ROWID",
    "INSERT INTO renamed_capabilities VALUES ('read_graph', 'read_collections'), " +
      "('write_graph', 'write_collections'), ('run_graph', 'run_agents')",
    "UPDATE outside_clients SET scopes = (SELECT json_group_array(json_object('agent', " +
      "json_extract(value, '$.agent'), 'capability', coalesce((SELECT new FROM " +
      "renamed_capabilities WHERE old = json_extract(value, '$.capability')), " +
      "json_extract(value, '$.capability')))) FROM json_each(outside_clients.scopes)) WHERE " +
      "EXISTS (SELECT 1 FROM json_each(outside_clients.scopes) WHERE json_extract(value, " +
      "'$.capability') IN (SELECT old FROM renamed_capabilities))",
    "UPDATE run_grants SET scopes = (SELECT json_group_array(coalesce((SELECT new FROM " +
      "renamed_capabilities WHERE old = value), value)) FROM json_each(run_grants.scopes)) " +
      "WHERE EXISTS (SELECT 1 FROM json_each(run_grants.scopes) WHERE value IN (SELECT old " +
      "FROM renamed_capabilities))",
    "DROP TABLE renamed_capabilities",
    "UPDATE connections SET source = 'openrouter' WHERE source = 'openrouter_user_models_v1'",
    "UPDATE conversations SET source = 'openrouter' WHERE source = " +
      "'openrouter_user_models_v1'",
    "UPDATE model_spend SET source = 'openrouter' WHERE source = 'openrouter_user_models_v1'",
    "DROP TRIGGER egress_reservations_charge_kept",
    "UPDATE egress_reservations SET source = 'openrouter' WHERE source = " +
      "'openrouter_user_models_v1'",
    "CREATE TRIGGER egress_reservations_charge_kept BEFORE UPDATE OF source, " +
      "max_output_tokens, est_tokens, est_cost, day, month ON egress_reservations WHEN " +
      "OLD.charge IS NOT NULL BEGIN SELECT RAISE(ABORT, 'a reservation never changes what it " +
      "reserved'); END",
    "DROP TRIGGER runs_source_kept",
    "UPDATE runs SET source = 'openrouter' WHERE source = 'openrouter_user_models_v1'",
    "CREATE TRIGGER runs_source_kept BEFORE UPDATE OF source, credential, place ON runs " +
      "WHEN OLD.state != 'waiting' BEGIN SELECT RAISE(ABORT, 'a run never changes what it " +
      "was admitted as'); END",
    "CREATE TABLE renamed_policy_names (old TEXT PRIMARY KEY) WITHOUT ROWID",
    "INSERT INTO renamed_policy_names VALUES ('turn_requests'), ('turn_tokens'), " +
      "('turn_cost'), ('run_graph'), ('openrouter_user_models_v1')",
    "DELETE FROM policy_proposals WHERE applied_at IS NULL AND EXISTS (SELECT 1 FROM " +
      "renamed_policy_names WHERE instr(policy_proposals.document, old) > 0)",
    "CREATE TRIGGER policy_names_refused BEFORE UPDATE ON owner_policy BEGIN SELECT " +
      "RAISE(ABORT, 'the owner policy names a setting, tool or source by its old name, which " +
      "no SQL can rewrite under its digest: the owner clears it before this deploy'); END",
    "UPDATE owner_policy SET document = document WHERE EXISTS (SELECT 1 FROM " +
      "renamed_policy_names WHERE instr(owner_policy.document, old) > 0)",
    "DROP TRIGGER policy_names_refused",
    "DROP TABLE renamed_policy_names",
  ]),
  // 46 (`connections.ts`; `untangle-2026-11/sealed-scope-forward.md`): since when each
  // connection's models reads have failed, null once a read answers, so its owner is told
  // once they keep failing (`connection_models_failing`). Its table is not exported.
  Object.freeze([
    "ALTER TABLE connection_model_reads ADD COLUMN failed_since REAL",
  ]),
  // 47 (`connections.ts`; `untangle-2026-11/bring-forward-live.md`): how each connection's last
  // models read ended, as a code, null once one is kept, which the platform's probe reads
  // (`probeState`); and the owner version it ran under (`read-code-moved.md`; a digest of the
  // record's sealed values it handed before), so an object's start under a new version makes
  // a read due where the last one kept nothing or the record moved. Its table is not exported.
  // A connection's change rings the runs held for a place in its own unit (`Connections`
  // `#changed`), its commit's among them, so migration 40's ring at a commit goes.
  Object.freeze([
    "ALTER TABLE connection_model_reads ADD COLUMN failure TEXT",
    "ALTER TABLE connection_model_reads ADD COLUMN tried TEXT",
    "DROP TRIGGER runs_rung_by_connection",
  ]),
  // 48 (`runs.ts`; `untangle-2026-11/vendor-limit-reset.md`): the latest reset its vendor
  // stated for a run, from its engine's report or a refused call's settle at the egress door,
  // so the hold reads one reset whichever lands first. Its table is exported, so its capture
  // triggers image the column.
  Object.freeze([
    "ALTER TABLE runs ADD COLUMN vendor_reset REAL",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', " +
      "NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, " +
      "'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', " +
      "NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, " +
      "'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 " +
      "AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, " +
      "'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', " +
      "NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, " +
      "'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', " +
      "NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
  ]),
  // 49 (`runs.ts`, `devices.ts`; `untangle-2026-11/device-sync.md`): the place where each
  // conversation's session was written (`session_place`), the place of the run whose events
  // named it, so a run placed elsewhere is told its session moved. Every session from
  // before was the sandbox's: no device's run's session reached another place. Its table is
  // exported, so its capture triggers image the column. And each device's newest applied
  // sync report (`device_syncs`), a sandbox lease's `unnamed_at` for a device, not exported.
  Object.freeze([
    "ALTER TABLE conversations ADD COLUMN session_place TEXT CHECK (session_place IS NULL " +
      "OR session_place = 'sandbox' OR ((session_place GLOB 'device:?*' OR session_place GLOB " +
      "'main:?*') AND length(session_place) <= 160 AND session_place NOT GLOB '*[^!-~]*'))",
    "DROP TRIGGER conversations_logged_insert",
    "DROP TRIGGER conversations_logged_update",
    "CREATE TRIGGER conversations_logged_insert AFTER INSERT ON conversations WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'conversations', 'row', json_object('id', " +
      "NEW.id, 'agent', NEW.agent, 'source', NEW.source, 'client', NEW.client, 'session_id', " +
      "NEW.session_id, 'last_run', NEW.last_run, 'created_at', NEW.created_at, 'last_at', " +
      "NEW.last_at, 'session_place', NEW.session_place)) AS image) WHERE (SELECT capturing " +
      "FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE " +
      "log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 " +
      "OR (SELECT line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); " +
      "END",
    "CREATE TRIGGER conversations_logged_update AFTER UPDATE ON conversations WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'conversations', 'key', json_array(OLD.id)) " +
      "AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM " +
      "log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); INSERT INTO change_log (line) " +
      "SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE " +
      "'{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', 'conversations', " +
      "'row', json_object('id', NEW.id, 'agent', NEW.agent, 'source', NEW.source, 'client', " +
      "NEW.client, 'session_id', NEW.session_id, 'last_run', NEW.last_run, 'created_at', " +
      "NEW.created_at, 'last_at', NEW.last_at, 'session_place', NEW.session_place)) AS image) " +
      "WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < " +
      "71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND " +
      "(bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "UPDATE conversations SET session_place = 'sandbox' WHERE session_id IS NOT NULL",
    "CREATE TABLE device_syncs (key_id TEXT PRIMARY KEY CHECK (length(key_id) = 16 AND " +
      "key_id NOT GLOB '*[^0-9a-f]*'), unnamed_at INTEGER NOT NULL CHECK (unnamed_at >= 0)) " +
      "WITHOUT ROWID",
  ]),
  // 50 (`egress.ts`, `runs.ts`; `untangle-2026-11/vendor-limit-reset.md` part 7): whose
  // limit its vendor refused each call for, as the gateway's settle named it (`account` or
  // `upstream`), null where it named none, so a run's schedules are held by its calls' limit
  // (`Egress.limitOf`). Its table is exported, so its capture triggers image the column.
  Object.freeze([
    "ALTER TABLE egress_reservations ADD COLUMN limit_class TEXT CHECK (limit_class IS NULL OR " +
      "limit_class IN ('account', 'upstream'))",
    "DROP TRIGGER egress_reservations_logged_insert",
    "DROP TRIGGER egress_reservations_logged_update",
    "CREATE TRIGGER egress_reservations_logged_insert AFTER INSERT ON egress_reservations WHEN " +
      "(SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE " +
      "WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'egress_reservations', 'row', json_object('id', " +
      "NEW.id, 'lease_id', NEW.lease_id, 'epoch', NEW.epoch, 'run', NEW.run, 'source', " +
      "NEW.source, 'charge', NEW.charge, 'rule', NEW.rule, 'max_output_tokens', " +
      "NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, 'est_cost', NEW.est_cost, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'day', NEW.day, 'month', NEW.month, 'served', NEW.served, " +
      "'connection_id', NEW.connection_id, 'version', NEW.version, 'method', NEW.method, " +
      "'path', NEW.path, 'generation', NEW.generation, 'bytes_hint', NEW.bytes_hint, " +
      "'opened_at', NEW.opened_at, 'beat_at', NEW.beat_at, 'state', NEW.state, 'code', " +
      "NEW.code, 'ended', NEW.ended, 'outcome', NEW.outcome, 'status', NEW.status, 'bytes', " +
      "NEW.bytes, 'settled_at', NEW.settled_at, 'limit_class', NEW.limit_class)) AS image) " +
      "WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < " +
      "71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND " +
      "(bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER egress_reservations_logged_update AFTER UPDATE ON egress_reservations WHEN " +
      "(SELECT capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE " +
      "WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'egress_reservations', 'key', " +
      "json_array(OLD.id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT " +
      "bytes FROM log_capture) < 71303168 AND NOT (OLD.id IS NEW.id); INSERT INTO change_log " +
      "(line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE " +
      "'{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', " +
      "'egress_reservations', 'row', json_object('id', NEW.id, 'lease_id', NEW.lease_id, " +
      "'epoch', NEW.epoch, 'run', NEW.run, 'source', NEW.source, 'charge', NEW.charge, 'rule', " +
      "NEW.rule, 'max_output_tokens', NEW.max_output_tokens, 'est_tokens', NEW.est_tokens, " +
      "'est_cost', NEW.est_cost, 'tokens', NEW.tokens, 'cost', NEW.cost, 'day', NEW.day, " +
      "'month', NEW.month, 'served', NEW.served, 'connection_id', NEW.connection_id, 'version', " +
      "NEW.version, 'method', NEW.method, 'path', NEW.path, 'generation', NEW.generation, " +
      "'bytes_hint', NEW.bytes_hint, 'opened_at', NEW.opened_at, 'beat_at', NEW.beat_at, " +
      "'state', NEW.state, 'code', NEW.code, 'ended', NEW.ended, 'outcome', NEW.outcome, " +
      "'status', NEW.status, 'bytes', NEW.bytes, 'settled_at', NEW.settled_at, 'limit_class', " +
      "NEW.limit_class)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT " +
      "bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 " +
      "WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = " +
      "log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 51 (`contract/wake-kinds.json`; `untangle-2026-11/wake-copilot-agent.md`, ADR-040
  // decision 4): the registry admits `task_start`, the delivery method of GitHub's Copilot
  // agent tasks, its CHECK the wake records' list again (`admittedMethods`, held by the
  // frozen-bounds guard). SQLite changes no CHECK in place, so the table is made again as 44
  // made it: every trigger and index naming it dropped first, since a rename rewrites their
  // references, the rows copied with none of them firing, then each made again as it stood.
  // Exported, so held to a reason, though a generation's lines are the same either side.
  Object.freeze([
    "DROP TRIGGER outside_agents_added",
    "DROP TRIGGER outside_agents_enabled",
    "DROP TRIGGER outside_agents_hold",
    "DROP TRIGGER outside_agents_release",
    "DROP TRIGGER outside_agents_removed",
    "DROP TRIGGER outside_agents_stamped",
    "DROP TRIGGER runs_rung_by_outside_agent",
    "DROP TRIGGER runs_rung_by_outside_agent_again",
    "DROP TRIGGER owner_mail_held",
    "DROP TRIGGER owner_mail_released",
    "DROP TRIGGER owner_mail_removed",
    "DROP TRIGGER runs_rung_by_mail_read",
    "DROP TRIGGER outside_clients_held",
    "DROP TRIGGER wake_callbacks_enabled",
    "DROP TRIGGER outside_agents_logged_insert",
    "DROP TRIGGER outside_agents_logged_update",
    "DROP TRIGGER outside_agents_logged_delete",
    "DROP INDEX outside_ringing",
    "ALTER TABLE outside_agents RENAME TO outside_agents_old",
    "CREATE TABLE outside_agents (agent_id TEXT PRIMARY KEY, outside_client TEXT NOT NULL, " +
      "outside_family TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('api_key', 'mcp')), " +
      "source_ref TEXT NOT NULL, display_name TEXT NOT NULL, delivery_method TEXT NOT NULL CHECK " +
      "(delivery_method IN ('mcp_event', 'routine_fire', 'webhook', 'task_start', 'pull')), " +
      "revision INTEGER NOT NULL, disabled_reason TEXT, created_at REAL NOT NULL, " +
      "max_wakes_per_hour INTEGER CHECK (max_wakes_per_hour IS NULL OR max_wakes_per_hour >= 1), " +
      "batch_window_s INTEGER NOT NULL DEFAULT 0 CHECK (batch_window_s >= 0), wake_tat REAL, " +
      "unacked_to_owner INTEGER NOT NULL DEFAULT 0 CHECK (unacked_to_owner >= 0), UNIQUE " +
      "(outside_client, outside_family))",
    "INSERT INTO outside_agents (agent_id, outside_client, outside_family, source, source_ref, " +
      "display_name, delivery_method, revision, disabled_reason, created_at, max_wakes_per_hour, " +
      "batch_window_s, wake_tat, unacked_to_owner) SELECT agent_id, outside_client, " +
      "outside_family, source, source_ref, display_name, delivery_method, revision, " +
      "disabled_reason, created_at, max_wakes_per_hour, batch_window_s, wake_tat, " +
      "unacked_to_owner FROM outside_agents_old",
    "DROP TABLE outside_agents_old",
    "CREATE INDEX outside_ringing ON outside_agents (delivery_method) WHERE disabled_reason IS " +
      "NULL",
    "CREATE TRIGGER outside_agents_added AFTER INSERT ON outside_agents BEGIN UPDATE " +
      "ledger_usage SET agents = agents + 1, enabled_agents = enabled_agents + " +
      "(NEW.disabled_reason IS NULL); END",
    "CREATE TRIGGER outside_agents_enabled AFTER UPDATE OF disabled_reason ON outside_agents " +
      "WHEN (OLD.disabled_reason IS NULL) != (NEW.disabled_reason IS NULL) BEGIN UPDATE " +
      "ledger_usage SET enabled_agents = enabled_agents + CASE WHEN NEW.disabled_reason IS NULL " +
      "THEN 1 ELSE -1 END; END",
    "CREATE TRIGGER outside_agents_hold AFTER INSERT ON outside_agents BEGIN UPDATE " +
      "outside_clients SET agents = agents + 1 WHERE client = NEW.outside_client; END",
    "CREATE TRIGGER outside_agents_release AFTER DELETE ON outside_agents BEGIN UPDATE " +
      "outside_clients SET agents = agents - 1 WHERE client = OLD.outside_client; END",
    "CREATE TRIGGER outside_agents_removed AFTER DELETE ON outside_agents BEGIN UPDATE " +
      "ledger_usage SET agents = agents - 1, enabled_agents = enabled_agents - " +
      "(OLD.disabled_reason IS NULL); END",
    "CREATE TRIGGER outside_agents_stamped BEFORE UPDATE OF agent_id, outside_client ON " +
      "outside_agents WHEN NEW.agent_id IS NOT OLD.agent_id OR NEW.outside_client IS NOT " +
      "OLD.outside_client BEGIN SELECT RAISE(ABORT, 'a registration never changes its id or " +
      "client'); END",
    "CREATE TRIGGER runs_rung_by_outside_agent AFTER INSERT ON outside_agents BEGIN UPDATE runs " +
      "SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER runs_rung_by_outside_agent_again AFTER UPDATE OF disabled_reason, " +
      "delivery_method ON outside_agents BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; " +
      "END",
    "CREATE TRIGGER owner_mail_held AFTER INSERT ON ledger_recipients WHEN NEW.agent_id = " +
      "'owner' AND NEW.unacked = 1 BEGIN UPDATE outside_agents SET unacked_to_owner = " +
      "unacked_to_owner + 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = NEW.message_id); UPDATE native_agents SET unacked_to_owner = " +
      "unacked_to_owner + 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_released AFTER UPDATE OF unacked ON ledger_recipients WHEN " +
      "NEW.agent_id = 'owner' AND OLD.unacked = 1 AND NEW.unacked = 0 BEGIN UPDATE " +
      "outside_agents SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = (SELECT " +
      "sender_id FROM ledger_messages WHERE message_id = NEW.message_id); UPDATE native_agents " +
      "SET unacked_to_owner = unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM " +
      "ledger_messages WHERE message_id = NEW.message_id); END",
    "CREATE TRIGGER owner_mail_removed AFTER DELETE ON ledger_recipients WHEN OLD.agent_id = " +
      "'owner' AND OLD.unacked = 1 BEGIN UPDATE outside_agents SET unacked_to_owner = " +
      "unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = OLD.message_id); UPDATE native_agents SET unacked_to_owner = " +
      "unacked_to_owner - 1 WHERE agent_id = (SELECT sender_id FROM ledger_messages WHERE " +
      "message_id = OLD.message_id); END",
    "CREATE TRIGGER runs_rung_by_mail_read AFTER UPDATE OF read_at ON ledger_recipients WHEN " +
      "OLD.read_at IS NULL AND NEW.read_at IS NOT NULL AND NEW.agent_id IN (SELECT agent_id FROM " +
      "outside_agents) BEGIN UPDATE runs SET held = NULL WHERE held = 'place'; END",
    "CREATE TRIGGER outside_clients_held AFTER INSERT ON outside_clients BEGIN UPDATE " +
      "outside_clients SET agents = (SELECT COUNT(*) FROM outside_agents WHERE outside_client = " +
      "NEW.client), held = (SELECT COUNT(*) FROM agent_cards WHERE client = NEW.client) WHERE " +
      "client = NEW.client; END",
    "CREATE TRIGGER wake_callbacks_enabled BEFORE INSERT ON wake_callbacks WHEN NOT EXISTS " +
      "(SELECT 1 FROM outside_agents WHERE agent_id = NEW.agent_id AND disabled_reason IS NULL) " +
      "BEGIN SELECT RAISE(ABORT, 'a doorbell subscription is an enabled agent''s'); END",
    "CREATE TRIGGER outside_agents_logged_insert AFTER INSERT ON outside_agents WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'outside_agents', 'row', json_object('agent_id', " +
      "NEW.agent_id, 'outside_client', NEW.outside_client, 'outside_family', NEW.outside_family, " +
      "'source', NEW.source, 'source_ref', NEW.source_ref, 'display_name', NEW.display_name, " +
      "'delivery_method', NEW.delivery_method, 'revision', NEW.revision, 'disabled_reason', " +
      "NEW.disabled_reason, 'created_at', NEW.created_at, 'max_wakes_per_hour', " +
      "NEW.max_wakes_per_hour, 'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', " +
      "NEW.unacked_to_owner)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND " +
      "(SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, " +
      "overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log " +
      "WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_update AFTER UPDATE ON outside_agents WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', " +
      "json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND " +
      "(SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent_id IS NEW.agent_id); INSERT " +
      "INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image " +
      "ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', " +
      "'outside_agents', 'row', json_object('agent_id', NEW.agent_id, 'outside_client', " +
      "NEW.outside_client, 'outside_family', NEW.outside_family, 'source', NEW.source, " +
      "'source_ref', NEW.source_ref, 'display_name', NEW.display_name, 'delivery_method', " +
      "NEW.delivery_method, 'revision', NEW.revision, 'disabled_reason', NEW.disabled_reason, " +
      "'created_at', NEW.created_at, 'max_wakes_per_hour', NEW.max_wakes_per_hour, " +
      "'batch_window_s', NEW.batch_window_s, 'unacked_to_owner', NEW.unacked_to_owner)) AS " +
      "image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) " +
      "< 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND " +
      "(bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER outside_agents_logged_delete AFTER DELETE ON outside_agents WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'outside_agents', 'key', " +
      "json_array(OLD.agent_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND " +
      "(SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, " +
      "overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log " +
      "WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 52 (`runs.ts`; `untangle-2026-11/vendor-limit-move.md` decision 5): whether a run was
  // placed by the owner's "Move to…" (`Turn.moved`), not by the rule, so the notices of
  // where an agent's runs go read the rule's placements alone. Its table is exported, so
  // its capture triggers image the column.
  Object.freeze([
    "ALTER TABLE runs ADD COLUMN moved INTEGER NOT NULL DEFAULT 0 CHECK (moved IN (0, 1))",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', " +
      "NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, " +
      "'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', " +
      "NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, " +
      "'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', " +
      "NEW.moved)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 " +
      "AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, " +
      "'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', " +
      "NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, " +
      "'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', " +
      "NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', " +
      "NEW.moved)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
  ]),
  // 53 (`inbound.ts`; `untangle-2026-11/inbound-agent-width.md`): an inbound binding's agent
  // is an agent id by its one definition (`contract/src/text.ts` `AGENT_ID`) alone, so its
  // column names no width of its own: the 64 it held goes (the founder's answer of 2026-12-19,
  // `limits-guard.md`). SQLite changes no CHECK in place, so the table is made again as 51
  // made `outside_agents`: its capture triggers dropped first, since a rename rewrites their
  // references, the rows copied with none of them firing, then each made again as it stood.
  // Exported, so held to a reason, though a generation's lines are the same either side.
  Object.freeze([
    "DROP TRIGGER inbound_bindings_logged_insert",
    "DROP TRIGGER inbound_bindings_logged_update",
    "DROP TRIGGER inbound_bindings_logged_delete",
    "ALTER TABLE inbound_bindings RENAME TO inbound_bindings_old",
    "CREATE TABLE inbound_bindings (binding_id TEXT PRIMARY KEY CHECK (length(binding_id) = 32), " +
      "kind TEXT NOT NULL CHECK (kind IN ('capability', 'shared')), agent TEXT NOT NULL, enabled " +
      "INTEGER NOT NULL CHECK (enabled IN (0, 1)), revision INTEGER NOT NULL CHECK (revision >= " +
      "1), route TEXT NOT NULL UNIQUE CHECK (length(route) <= 160), profile TEXT CHECK (profile " +
      "IS NULL OR length(profile) <= 1024), secret TEXT CHECK (secret IS NULL OR length(secret) " +
      "<= 4096), failures TEXT NOT NULL DEFAULT '[]' CHECK (length(failures) <= 64), tripped " +
      "INTEGER NOT NULL DEFAULT 0 CHECK (tripped IN (0, 1)), created_at INTEGER NOT NULL, " +
      "changed_at INTEGER NOT NULL)",
    "INSERT INTO inbound_bindings (binding_id, kind, agent, enabled, revision, route, profile, " +
      "secret, failures, tripped, created_at, changed_at) SELECT binding_id, kind, agent, " +
      "enabled, revision, route, profile, secret, failures, tripped, created_at, changed_at FROM " +
      "inbound_bindings_old",
    "DROP TABLE inbound_bindings_old",
    "CREATE TRIGGER inbound_bindings_logged_insert AFTER INSERT ON inbound_bindings WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'inbound_bindings', 'row', " +
      "json_object('binding_id', NEW.binding_id, 'kind', NEW.kind, 'agent', NEW.agent, " +
      "'enabled', NEW.enabled, 'revision', NEW.revision, 'profile', NEW.profile, 'failures', " +
      "NEW.failures, 'tripped', NEW.tripped, 'created_at', NEW.created_at, 'changed_at', " +
      "NEW.changed_at)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT " +
      "bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 " +
      "WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = " +
      "log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER inbound_bindings_logged_update AFTER UPDATE ON inbound_bindings WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'inbound_bindings', 'key', " +
      "json_array(OLD.binding_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND " +
      "(SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.binding_id IS NEW.binding_id); " +
      "INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= 1572864 " +
      "THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', 'table', " +
      "'inbound_bindings', 'row', json_object('binding_id', NEW.binding_id, 'kind', NEW.kind, " +
      "'agent', NEW.agent, 'enabled', NEW.enabled, 'revision', NEW.revision, 'profile', " +
      "NEW.profile, 'failures', NEW.failures, 'tripped', NEW.tripped, 'created_at', " +
      "NEW.created_at, 'changed_at', NEW.changed_at)) AS image) WHERE (SELECT capturing FROM " +
      "log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET " +
      "capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line " +
      "FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER inbound_bindings_logged_delete AFTER DELETE ON inbound_bindings WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'inbound_bindings', 'key', " +
      "json_array(OLD.binding_id)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND " +
      "(SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, " +
      "overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log " +
      "WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 54 (`devices.ts`; `untangle-2026-11/pairing-life.md`): a pairing's life is its row's, no
  // fixed one, and every pairing names the key its device holds, whose proof claims it, the
  // helper's (`helper` 1) or the app's own for that pairing. Its rowid is the order pairings
  // were asked in, which a second's `created_at` cannot tell apart, so the oldest gives way past
  // `MAX_PAIRINGS`. The table is never exported, so it is made again empty: a pairing in flight
  // at the migration is gone, its device hearing `expired_token`, and its owner pairs it again.
  Object.freeze([
    "DROP TABLE device_pairings",
    "CREATE TABLE device_pairings (code TEXT PRIMARY KEY CHECK (length(code) = 64 AND code " +
      "NOT GLOB '*[^0-9a-f]*'), user_code TEXT NOT NULL UNIQUE CHECK (length(user_code) = 8 " +
      "AND user_code NOT GLOB '*[^BCDFGHJKLMNPQRSTVWXZ]*'), name TEXT NOT NULL CHECK " +
      "(length(name) BETWEEN 1 AND 80), os TEXT NOT NULL CHECK (os IN ('macos', " +
      "'windows', 'linux')), state TEXT NOT NULL CHECK (state IN ('pending', 'approved', " +
      "'denied')), created_at INTEGER NOT NULL, polled_at REAL, interval INTEGER NOT NULL " +
      "CHECK (interval >= 1), key TEXT NOT NULL CHECK (length(key) = 43 AND key NOT GLOB " +
      "'*[^A-Za-z0-9_-]*'), helper INTEGER NOT NULL CHECK (helper IN (0, 1)), replaces TEXT " +
      "CHECK (replaces IS NULL OR (length(replaces) = 16 AND replaces NOT GLOB " +
      "'*[^0-9a-f]*')))",
  ]),
  // 55 (`runs.ts`; `untangle-2026-11/vendor-limit-move-2.md`): a schedule the vendor's limit
  // holds is decided at each fire (`Runs.held`), no longer at the settle that brought the
  // limit, so every cron that settle's hold stopped or moved (its last error the hold's fixed
  // text, `VENDOR_HELD` as it was written) is due since it was made, and its next fire decides
  // it. A one-off one it moved keeps its time, as the fire's hold would move it. Whose limit
  // a run's vendor refused its model calls for is kept on the run (`vendor_limit`,
  // `Runs.vendorRefused`), each run's from its refused model calls' receipts (`charge` set:
  // never a connector's call or a free read); its table is exported, so its capture triggers
  // image the column. And each limit that stands is a row of its own (`vendor_limits`, one an
  // agent, authority, source, credential and place), which the fire's hold and the notice
  // read, so no prune of runs or receipts ends one: each from the refused runs that stand now,
  // as `Runs.#atLimit` read them, and the live ones whose batch reported the limit (code
  // `vendor_limit`; their settle keeps none, `Runs.#limited` keeping it at the report, and a
  // live run's time is its last batch's), whose limit by `whoseLimit`'s order, and its reset and
  // refusal the latest of the runs whose limit holds the source where any does, else of all,
  // as `standing` merges them (`limitHolds`: a sign-in's, or a key's account or unknown one).
  // It is exported (`export.ts`), so its capture triggers are made after its rows, as
  // migrations 51 and 53 make theirs, and a restore keeps every limit its fence does not end.
  // A limit's notice is keyed by its engine's id, no longer by the name its record gave it
  // (`vendorSubject`), so each told before is let go here, as no end of its limit reaches its
  // old key; its source's next refusal tells it again.
  Object.freeze([
    "UPDATE run_schedules SET next_at = created_at WHERE trigger = 'cron' AND last_error = " +
      "'vendor_limit: the vendor refused one of this agent''s runs for its own rate limit, " +
      "quota or billing; its schedules wait for the vendor'",
    "DELETE FROM owner_notices WHERE type = 'vendor_limit'",
    "ALTER TABLE runs ADD COLUMN vendor_limit TEXT CHECK (vendor_limit IS NULL OR " +
      "vendor_limit IN ('account', 'unknown', 'upstream'))",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', " +
      "NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, " +
      "'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', " +
      "NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, " +
      "'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', " +
      "NEW.moved, 'vendor_limit', NEW.vendor_limit)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT " +
      "json_object('t', 'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 " +
      "AND NOT (OLD.seq IS NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, " +
      "'id', NEW.id, 'agent', NEW.agent, 'conversation', NEW.conversation, 'source', " +
      "NEW.source, 'credential', NEW.credential, 'place', NEW.place, 'model', NEW.model, " +
      "'state', NEW.state, 'initiator', NEW.initiator, 'client', NEW.client, 'stamp', " +
      "NEW.stamp, 'request', NEW.request, 'unattended', NEW.unattended, 'mail', NEW.mail, " +
      "'cancel_requested', NEW.cancel_requested, 'requests', NEW.requests, 'tokens', " +
      "NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', NEW.result, " +
      "'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, 'exit_code', " +
      "NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', " +
      "NEW.moved, 'vendor_limit', NEW.vendor_limit)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "UPDATE runs SET vendor_limit = (SELECT CASE WHEN SUM(limit_class = 'account') > 0 THEN " +
      "'account' WHEN SUM(limit_class IS NULL) > 0 THEN 'unknown' ELSE 'upstream' END FROM " +
      "egress_reservations WHERE run = runs.id AND state = 'settled' AND charge IS NOT NULL " +
      "AND (status < 200 OR status > 299)) WHERE id IN (SELECT run FROM egress_reservations " +
      "WHERE state = 'settled' AND charge IS NOT NULL AND (status < 200 OR status > 299))",
    "CREATE TABLE vendor_limits (agent TEXT NOT NULL CHECK (length(agent) BETWEEN 1 AND 128), " +
      "client TEXT NOT NULL CHECK (client = '' OR length(client) = 64), " +
      "source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 64), " +
      "credential TEXT NOT NULL CHECK (credential IN ('vendor_login', 'api_key')), " +
      "place TEXT NOT NULL CHECK (length(place) <= 160 AND place <> ''), " +
      "kind TEXT CHECK (kind IS NULL OR kind IN ('account', 'unknown', 'upstream')), " +
      "reset REAL, at REAL NOT NULL, " +
      "PRIMARY KEY (agent, client, source, credential, place)) WITHOUT ROWID",
    "INSERT INTO vendor_limits (agent, client, source, credential, place, kind, reset, at) " +
      "SELECT agent, coalesce(client, ''), source, credential, place, CASE WHEN " +
      "SUM(vendor_limit = 'account') > 0 THEN 'account' WHEN SUM(vendor_limit = 'unknown') > 0 " +
      "THEN 'unknown' WHEN SUM(vendor_limit = 'upstream') > 0 THEN 'upstream' END, " +
      "CASE WHEN SUM(credential = 'vendor_login' OR vendor_limit IN ('account', 'unknown')) " +
      "> 0 THEN MAX(CASE WHEN credential = 'vendor_login' OR vendor_limit IN ('account', " +
      "'unknown') THEN vendor_reset END) ELSE MAX(vendor_reset) END, CASE WHEN " +
      "SUM(credential = 'vendor_login' OR vendor_limit IN ('account', 'unknown')) > 0 THEN " +
      "MAX(CASE WHEN credential = 'vendor_login' OR vendor_limit IN ('account', 'unknown') " +
      "THEN t END) ELSE MAX(t) END FROM (SELECT *, coalesce(settled_at, beat_at, created_at) " +
      "AS t FROM runs WHERE code = 'vendor_limit' AND state IN ('failed', 'queued', " +
      "'running', 'away')) AS r WHERE source IS NOT NULL AND credential IS NOT NULL AND place " +
      "IS NOT NULL AND (vendor_reset IS NULL OR vendor_reset > unixepoch('subsec')) AND NOT " +
      "EXISTS (SELECT 1 FROM runs AS s WHERE s.agent = r.agent AND s.client IS r.client AND " +
      "s.source = r.source AND s.credential = r.credential AND s.place = r.place AND " +
      "s.state = 'succeeded' AND s.settled_at >= r.t) " +
      "GROUP BY agent, coalesce(client, ''), source, credential, place",
    "CREATE TRIGGER vendor_limits_logged_insert AFTER INSERT ON vendor_limits WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'vendor_limits', 'row', json_object('agent', " +
      "NEW.agent, 'client', NEW.client, 'source', NEW.source, 'credential', NEW.credential, " +
      "'place', NEW.place, 'kind', NEW.kind, 'reset', NEW.reset, 'at', NEW.at)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER vendor_limits_logged_update AFTER UPDATE ON vendor_limits WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'vendor_limits', 'key', json_array(OLD.agent, " +
      "OLD.client, OLD.source, OLD.credential, OLD.place)) AS image) WHERE (SELECT capturing " +
      "FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.agent " +
      "IS NEW.agent AND OLD.client IS NEW.client AND OLD.source IS NEW.source AND OLD.credential " +
      "IS NEW.credential AND OLD.place IS NEW.place); INSERT INTO change_log (line) SELECT CASE " +
      "WHEN length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'row', 'table', 'vendor_limits', 'row', json_object('agent', " +
      "NEW.agent, 'client', NEW.client, 'source', NEW.source, 'credential', NEW.credential, " +
      "'place', NEW.place, 'kind', NEW.kind, 'reset', NEW.reset, 'at', NEW.at)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER vendor_limits_logged_delete AFTER DELETE ON vendor_limits WHEN (SELECT " +
      "capturing FROM log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN " +
      "length(CAST(image AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM " +
      "(SELECT json_object('t', 'gone', 'table', 'vendor_limits', 'key', json_array(OLD.agent, " +
      "OLD.client, OLD.source, OLD.credential, OLD.place)) AS image) WHERE (SELECT capturing " +
      "FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture " +
      "SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT " +
      "line FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 56 (`devices.ts`; `untangle-2026-11/pairing-claim-retry.md`): a claimed pairing stays,
  // naming the device its claim made, until that device's first attach, its removal or its
  // cancel, so a claim whose answer was lost is answered again. The table is never exported,
  // so it is made again empty, as at 54: a pairing in flight at the migration is gone, its
  // device hearing `expired_token`, and its owner pairs it again.
  Object.freeze([
    "DROP TABLE device_pairings",
    "CREATE TABLE device_pairings (code TEXT PRIMARY KEY CHECK (length(code) = 64 AND code " +
      "NOT GLOB '*[^0-9a-f]*'), user_code TEXT NOT NULL UNIQUE CHECK (length(user_code) = 8 " +
      "AND user_code NOT GLOB '*[^BCDFGHJKLMNPQRSTVWXZ]*'), name TEXT NOT NULL CHECK " +
      "(length(name) BETWEEN 1 AND 80), os TEXT NOT NULL CHECK (os IN ('macos', " +
      "'windows', 'linux')), state TEXT NOT NULL CHECK (state IN ('pending', 'approved', " +
      "'denied', 'claimed')), created_at INTEGER NOT NULL, polled_at REAL, interval INTEGER " +
      "NOT NULL CHECK (interval >= 1), key TEXT NOT NULL CHECK (length(key) = 43 AND key NOT " +
      "GLOB '*[^A-Za-z0-9_-]*'), helper INTEGER NOT NULL CHECK (helper IN (0, 1)), replaces " +
      "TEXT CHECK (replaces IS NULL OR (length(replaces) = 16 AND replaces NOT GLOB " +
      "'*[^0-9a-f]*')), device TEXT CHECK ((device IS NULL) = (state != 'claimed') AND " +
      "(device IS NULL OR (length(device) = 16 AND device NOT GLOB '*[^0-9a-f]*'))))",
  ]),
  // 57 (`runs.ts`; `untangle-2026-11/run-answer.md`, review 6129a): each fact a run's batches
  // read that its end decides by is kept apart on the run, so no fact overwrites another:
  // whether its device said TinyAssets quit there (`quit`), its engine stopped at a deferred
  // call (`deferred`), and its engine reported its vendor's limit (`limited`). The one `code`
  // held them before, the last batch's winning, so a deferred stop or a limit read beside a
  // quit hid it, and the run settled `succeeded`. `ending` alone derives a run's code from
  // them at its end. Each live run's is taken from the code it holds now; a settled run's code
  // is its end's. Its table is exported, so its capture triggers image the columns.
  Object.freeze([
    "ALTER TABLE runs ADD COLUMN quit INTEGER NOT NULL DEFAULT 0 CHECK (quit IN (0, 1))",
    "ALTER TABLE runs ADD COLUMN deferred INTEGER NOT NULL DEFAULT 0 CHECK (deferred IN (0, 1))",
    "ALTER TABLE runs ADD COLUMN limited INTEGER NOT NULL DEFAULT 0 CHECK (limited IN (0, 1))",
    "UPDATE runs SET quit = 1 WHERE code = 'device_quit' AND state IN ('queued', 'running', " +
      "'away')",
    "UPDATE runs SET deferred = 1 WHERE code = 'tool_deferred' AND state IN ('queued', " +
      "'running', 'away')",
    "UPDATE runs SET limited = 1 WHERE code = 'vendor_limit' AND state IN ('queued', 'running', " +
      "'away')",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', " +
      "'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', " +
      "NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', " +
      "NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', " +
      "NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, " +
      "'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, " +
      "'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', " +
      "NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, " +
      "'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', " +
      "NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, " +
      "'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, " +
      "'moved', NEW.moved, 'vendor_limit', NEW.vendor_limit, 'quit', NEW.quit, 'deferred', " +
      "NEW.deferred, 'limited', NEW.limited)) AS image) WHERE (SELECT capturing FROM " +
      "log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET " +
      "capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line " +
      "FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', " +
      "'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing " +
      "FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS " +
      "NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= " +
      "1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', " +
      "'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, " +
      "'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, " +
      "'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, " +
      "'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', " +
      "NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', " +
      "NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', " +
      "NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, " +
      "'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', NEW.moved, " +
      "'vendor_limit', NEW.vendor_limit, 'quit', NEW.quit, 'deferred', NEW.deferred, 'limited', " +
      "NEW.limited)) AS image) WHERE (SELECT capturing FROM log_capture) = 1 AND (SELECT bytes " +
      "FROM log_capture) < 71303168; UPDATE log_capture SET capturing = 0, overflow = 1 WHERE " +
      "capturing = 1 AND (bytes >= 71303168 OR (SELECT line FROM change_log WHERE seq = " +
      "log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 58 (`runs.ts`; `untangle-2026-11/run-answer-length.md`): whether a run's answer read last
  // has no word from its engine that it finished (`unfinished`, the record's `finished`), as
  // its `result` is kept, so an output cap its engine tells (pi's `length`) or a CLI that
  // exits before its output drains fails the run `unfinished` across its batches. A live
  // run's is 0: an answer it read before the deploy stands by the old rule, and one in a
  // batch after it is read by the new one. Its table is exported, so its capture triggers
  // image the column.
  Object.freeze([
    "ALTER TABLE runs ADD COLUMN unfinished INTEGER NOT NULL DEFAULT 0 CHECK (unfinished IN (0, " +
      "1))",
    "DROP TRIGGER runs_logged_insert",
    "DROP TRIGGER runs_logged_update",
    "CREATE TRIGGER runs_logged_insert AFTER INSERT ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', " +
      "'row', 'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', " +
      "NEW.agent, 'conversation', NEW.conversation, 'source', NEW.source, 'credential', " +
      "NEW.credential, 'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', " +
      "NEW.initiator, 'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, " +
      "'unattended', NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, " +
      "'requests', NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', " +
      "NEW.last_seq, 'result', NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, " +
      "'code', NEW.code, 'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', " +
      "NEW.started_at, 'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, " +
      "'sandbox_ms', NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, " +
      "'moved', NEW.moved, 'vendor_limit', NEW.vendor_limit, 'quit', NEW.quit, 'deferred', " +
      "NEW.deferred, 'limited', NEW.limited, 'unfinished', NEW.unfinished)) AS image) WHERE " +
      "(SELECT capturing FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; " +
      "UPDATE log_capture SET capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= " +
      "71303168 OR (SELECT line FROM change_log WHERE seq = log_capture.last) = " +
      "'{\"t\":\"wide\"}'); END",
    "CREATE TRIGGER runs_logged_update AFTER UPDATE ON runs WHEN (SELECT capturing FROM " +
      "log_capture) = 1 BEGIN INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image " +
      "AS BLOB)) <= 1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', " +
      "'gone', 'table', 'runs', 'key', json_array(OLD.seq)) AS image) WHERE (SELECT capturing " +
      "FROM log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168 AND NOT (OLD.seq IS " +
      "NEW.seq); INSERT INTO change_log (line) SELECT CASE WHEN length(CAST(image AS BLOB)) <= " +
      "1572864 THEN image ELSE '{\"t\":\"wide\"}' END FROM (SELECT json_object('t', 'row', " +
      "'table', 'runs', 'row', json_object('seq', NEW.seq, 'id', NEW.id, 'agent', NEW.agent, " +
      "'conversation', NEW.conversation, 'source', NEW.source, 'credential', NEW.credential, " +
      "'place', NEW.place, 'model', NEW.model, 'state', NEW.state, 'initiator', NEW.initiator, " +
      "'client', NEW.client, 'stamp', NEW.stamp, 'request', NEW.request, 'unattended', " +
      "NEW.unattended, 'mail', NEW.mail, 'cancel_requested', NEW.cancel_requested, 'requests', " +
      "NEW.requests, 'tokens', NEW.tokens, 'cost', NEW.cost, 'last_seq', NEW.last_seq, 'result', " +
      "NEW.result, 'result_cut', NEW.result_cut, 'error', NEW.error, 'code', NEW.code, " +
      "'exit_code', NEW.exit_code, 'created_at', NEW.created_at, 'started_at', NEW.started_at, " +
      "'settled_at', NEW.settled_at, 'epoch', NEW.epoch, 'beat_at', NEW.beat_at, 'sandbox_ms', " +
      "NEW.sandbox_ms, 'held', NEW.held, 'vendor_reset', NEW.vendor_reset, 'moved', NEW.moved, " +
      "'vendor_limit', NEW.vendor_limit, 'quit', NEW.quit, 'deferred', NEW.deferred, 'limited', " +
      "NEW.limited, 'unfinished', NEW.unfinished)) AS image) WHERE (SELECT capturing FROM " +
      "log_capture) = 1 AND (SELECT bytes FROM log_capture) < 71303168; UPDATE log_capture SET " +
      "capturing = 0, overflow = 1 WHERE capturing = 1 AND (bytes >= 71303168 OR (SELECT line " +
      "FROM change_log WHERE seq = log_capture.last) = '{\"t\":\"wide\"}'); END",
  ]),
  // 59 (`outbox.ts`; `untangle-2026-11/package-directory-2.md`): the outbox, the messages
  // this owner's acts send another owner, each waiting for the postmaster (ADR-032 d2): its id,
  // the owner it goes to and the door of theirs it calls. Its rowid is the order they were
  // posted in, which the postmaster reads them by, and `leased_until` the owner's clock in ms
  // before which no read hands it out again, a read's lease on it (`Outbox.read`). A row lives
  // while its act waits on its answer, at most `MAX_LIST` of them (`Outbox.post`). The table is
  // never exported: a message in flight is no part of the owner's data.
  Object.freeze([
    "CREATE TABLE outbox (id TEXT NOT NULL UNIQUE CHECK (length(id) = 32 AND id NOT GLOB " +
      "'*[^0-9a-f]*'), recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 1 AND 512), " +
      "door TEXT NOT NULL CHECK (length(door) BETWEEN 1 AND 64), leased_until INTEGER NOT " +
      "NULL DEFAULT 0 CHECK (leased_until >= 0))",
  ]),
  // 60 (`files.ts` `stage`, `outbox.ts`; `untangle-2026-11/package-directory-3.md`): a stage,
  // the entries of a copy landing whole, each at its path in the copy (a folder, a small file's
  // bytes, or a chunked file's chunk list, which it holds as an upload does), charged to the
  // file index as an entry is (`STAGED_BYTES`), all landed in one unit (`Files.land`) or let go;
  // it lives while its install runs, so it is never exported. And an outbox message's request,
  // the door's request as its act gives it (null for a door that takes none), at most
  // `POST_REQUEST_BYTES` of JSON.
  Object.freeze([
    "CREATE TABLE file_staged (stage TEXT NOT NULL CHECK (length(stage) = 32 AND stage NOT GLOB " +
      "'*[^0-9a-f]*'), path TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('file', 'dir')), " +
      "size INTEGER NOT NULL CHECK (size >= 0), mode INTEGER NOT NULL CHECK (mode IN (0, 1)), " +
      "inline BLOB CHECK (inline IS NULL OR (size <= 4096 AND length(inline) = size)), chunks " +
      "TEXT NOT NULL CHECK (length(chunks) % 64 = 0), writer TEXT NOT NULL, CHECK (kind = 'file' " +
      "OR (size = 0 AND mode = 0 AND inline IS NULL AND chunks = '')), CHECK (kind = 'dir' OR " +
      "((inline IS NULL) != (chunks = ''))), PRIMARY KEY (stage, path)) WITHOUT ROWID",
    "CREATE TRIGGER file_staged_added AFTER INSERT ON file_staged BEGIN UPDATE file_space SET " +
      "manifest_bytes = manifest_bytes + (4096 / max(1, 3066 / ((CASE WHEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4)) + 4096 * (((length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) - (CASE WHEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4091) / 4092)); INSERT INTO file_shares (who, entries, history, chunk_bytes, " +
      "inline_bytes, manifest_bytes, body_bytes) SELECT who, 0, 0, 0, 0, (4096 / max(1, 3066 / " +
      "((CASE WHEN (length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4)) + 4096 * (((length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) - (CASE WHEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(NEW.stage AS BLOB)) + length(CAST(NEW.path AS BLOB)) + " +
      "length(CAST(NEW.writer AS BLOB)) + length(CAST(NEW.kind AS BLOB)) + " +
      "coalesce(length(NEW.inline), 0) + length(CAST(NEW.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4091) / 4092)), 0 FROM (SELECT '*' AS who WHERE NEW.writer GLOB 'client:*' UNION ALL " +
      "SELECT NEW.writer WHERE NEW.writer GLOB 'client:*' UNION ALL SELECT 'owner' WHERE " +
      "NEW.writer NOT GLOB 'client:*') WHERE 1 ON CONFLICT (who) DO UPDATE SET manifest_bytes = " +
      "manifest_bytes + excluded.manifest_bytes; END",
    "CREATE TRIGGER file_staged_removed AFTER DELETE ON file_staged BEGIN UPDATE file_space SET " +
      "manifest_bytes = manifest_bytes - (4096 / max(1, 3066 / ((CASE WHEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4)) + 4096 * (((length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) - (CASE WHEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4091) / 4092)); UPDATE file_shares SET manifest_bytes = manifest_bytes - ((4096 / max(1, " +
      "3066 / ((CASE WHEN (length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4)) + 4096 * (((length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) - (CASE WHEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) <= 1002 THEN " +
      "(length(CAST(OLD.stage AS BLOB)) + length(CAST(OLD.path AS BLOB)) + " +
      "length(CAST(OLD.writer AS BLOB)) + length(CAST(OLD.kind AS BLOB)) + " +
      "coalesce(length(OLD.inline), 0) + length(CAST(OLD.chunks AS BLOB)) + 48) ELSE 489 END) + " +
      "4091) / 4092))) WHERE who IN (CASE WHEN OLD.writer GLOB 'client:*' THEN '*' ELSE 'owner' " +
      "END, OLD.writer); END",
    "ALTER TABLE outbox ADD COLUMN request TEXT CHECK (request IS NULL OR " +
      "length(CAST(request AS BLOB)) <= 25000)",
  ]),
]);

/**
 * Why no generation from before its migration can be brought forward, for each of the first
 * nine: neither the re-keying of collection history (migration 7) nor the backfill from other
 * tables' rows (migration 9) writes an exported table as a function of what a generation holds.
 */
const UNREPLAYABLE = "comes at or before the migrations that re-key collection history by " +
  "insertion order and read other tables' rows, neither of which a generation holds";

/** Why no generation from before its migration can be brought forward. */
const ROOMS_BACKFILLED = "makes each room's rows from the mail's rows, which a generation's " +
  "lines do not follow";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/registered-agent.md`).
 */
const GRANT_AGENT = "names each grant's agent, which a generation's grant lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/drop-temp-area.md`).
 */
const TEMPS_DROPPED = "drops the temporary directories' table, whose lines this schema has no " +
  "table for";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/spend-periods.md`).
 */
const SPEND_PERIODS = "keeps fewer spend counters than a generation's lines may hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/model-reservations.md`).
 */
const RESERVATIONS_DROPPED = "drops the model reservations' table, whose lines this schema has " +
  "no table for";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/private-keys.md`).
 */
const PRIVATE_SPACES = "keys each private row by its writer, which a generation's lines for a " +
  "row gone do not name";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/place-shapes.md`).
 */
const PLACES_KEYED = "keys each sign-in by its place and names each run's, which a generation's " +
  "lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/place-rule.md`).
 */
const RUNS_UNPLACED = "leaves a waiting run unplaced and names why it is held, which a " +
  "generation's lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/owner-notice-agent-text.md`).
 */
const NOTICES_SAID = "adds a refusal's own words beside its notice, which a generation's notice " +
  "lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/device-run.md`).
 */
const RUNS_AWAY = "remakes the runs with a device's away state and a hold for room, which a " +
  "generation's lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. A schema-40
 * generation's exported lines are unchanged by it: it adds a column to `sandbox_leases`, which
 * no generation holds. But migration 40's triggers on that table write `runs`, an exported
 * table, and the migrations guard refuses a null entry for a migration that reaches one. Declared
 * before the cutover, when no owner keeps a generation (`untangle-2026-11/sync-unnamed-clear.md`).
 */
const LEASE_SYNC_MARKED = "alters the sandbox leases, whose triggers write the runs, so it is " +
  "held to a reason, though the lines of a generation from just before it are otherwise " +
  "unchanged";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/place-unattended.md`).
 */
const SCHEDULES_DUE = "adds a schedule's due, which a generation's schedule lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/ledger-shape.md`).
 */
const SPACE_DROPPED = "drops each registration's and message's place, which a generation's " +
  "lines hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/old-names.md`).
 */
const NAMES_RENAMED = "names anew the capabilities and the source a generation's grant, run and " +
  "spend lines hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/vendor-limit-reset.md`).
 */
const RUNS_RESET = "adds the reset a run's vendor stated, which a generation's run lines do not " +
  "hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/device-sync.md`).
 */
const SESSIONS_PLACED = "adds the place of a conversation's session, which a generation's " +
  "conversation lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/vendor-limit-reset.md`).
 */
const CALLS_LIMITED = "adds the limit a call's vendor refused it for, which a generation's " +
  "reservation lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. A generation's lines are
 * unchanged by it: it admits one more delivery method in a CHECK. But it remakes the outside
 * agents' table, which is exported, and the migrations guard refuses a null entry for a
 * migration that reaches one. Declared before the cutover, when no owner keeps a generation
 * (`untangle-2026-11/wake-copilot-agent.md`).
 */
const METHODS_ADMITTED = "remakes the outside agents' table to admit one more delivery method, " +
  "so it is held to a reason, though the lines of a generation from just before it are " +
  "otherwise unchanged";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/vendor-limit-move.md`).
 */
const RUNS_MOVED = "adds whether the owner moved a run, which a generation's run lines do not " +
  "hold";

/**
 * Why no generation from before its migration can be brought forward. A generation's lines are
 * unchanged by it: it drops a width from a CHECK. But it remakes the inbound bindings' table,
 * which is exported, and the migrations guard refuses a null entry for a migration that
 * reaches one. Declared before the cutover, when no owner keeps a generation
 * (`untangle-2026-11/inbound-agent-width.md`).
 */
const AGENTS_WIDENED = "remakes the inbound bindings' table to take an agent id of any width " +
  "the id takes, so it is held to a reason, though the lines of a generation from just before " +
  "it are otherwise unchanged";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/vendor-limit-move-2.md`).
 */
const SCHEDULES_HELD = "makes due each repeating schedule the vendor's limit held, which a " +
  "generation's schedule lines may hold as held, and keeps on each run whose limit its " +
  "vendor refused it for, which a generation's run lines do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/run-answer.md`).
 */
const RUN_FACTS = "keeps on each run, apart, whether its device quit, its engine stopped at a " +
  "deferred call and its engine reported its vendor's limit, which a generation's run lines " +
  "do not hold";

/**
 * Why no generation from before its migration can be brought forward. Declared before the
 * cutover, when no owner keeps a generation (`untangle-2026-11/run-answer-length.md`).
 */
const RUN_UNFINISHED = "keeps on each run whether its engine said its answer finished, which " +
  "a generation's run lines do not hold";

/**
 * How a generation of an older schema is brought forward across each migration, one entry a
 * migration in `MIGRATIONS`' order (`restore.ts`; `untangle-2026-11/r-restore-schema.md`):
 * null where the migration changes no exported table (`export.ts` `exported`), so each line
 * of the schema before is the same line after it; else what it does that no generation from
 * before it is brought forward across, in the words a restore refuses it with
 * (`unforwardable`, which names the migration by its place, so no reason writes a migration's
 * or a schema's number). The migrations guard holds one entry a migration, every reason to no
 * such number, and a null one's text to naming no exported table, nor a table whose triggers
 * write one (`guards/migrations.test.ts`). A
 * migration that changes an exported table declares a form that brings each line forward
 * alone, built in its own PR; declaring one refused after the cutover strands every owner's
 * kept generations, which is the founder's call.
 */
export const FORWARD: readonly (string | null)[] = Object.freeze([
  UNREPLAYABLE,  // 1
  UNREPLAYABLE,  // 2
  UNREPLAYABLE,  // 3
  UNREPLAYABLE,  // 4
  UNREPLAYABLE,  // 5
  UNREPLAYABLE,  // 6
  UNREPLAYABLE,  // 7
  UNREPLAYABLE,  // 8
  UNREPLAYABLE,  // 9
  null,  // 10
  null,  // 11
  null,  // 12
  null,  // 13
  null,  // 14
  null,  // 15
  null,  // 16
  null,  // 17
  null,  // 18
  ROOMS_BACKFILLED,  // 19
  null,  // 20
  null,  // 21
  null,  // 22
  GRANT_AGENT,  // 23
  TEMPS_DROPPED,  // 24
  SPEND_PERIODS,  // 25
  RESERVATIONS_DROPPED,  // 26
  null,  // 27
  null,  // 28
  null,  // 29
  null,  // 30
  PRIVATE_SPACES,  // 31
  null,  // 32
  null,  // 33
  null,  // 34
  null,  // 35
  PLACES_KEYED,  // 36
  null,  // 37
  RUNS_UNPLACED,  // 38
  NOTICES_SAID,  // 39
  RUNS_AWAY,  // 40
  LEASE_SYNC_MARKED,  // 41
  null,  // 42
  SCHEDULES_DUE,  // 43
  SPACE_DROPPED,  // 44
  NAMES_RENAMED,  // 45
  null,  // 46
  null,  // 47
  RUNS_RESET,  // 48
  SESSIONS_PLACED,  // 49
  CALLS_LIMITED,  // 50
  METHODS_ADMITTED,  // 51
  RUNS_MOVED,  // 52
  AGENTS_WIDENED,  // 53
  null,  // 54
  SCHEDULES_HELD,  // 55
  null,  // 56
  RUN_FACTS,  // 57
  RUN_UNFINISHED,  // 58
  null,  // 59
  null,  // 60
]);

/**
 * Why a generation of schema `schema` (its header's) can't be brought forward to this code's,
 * or null when it can: one newer than this code's, or one a migration since it refuses
 * (`FORWARD`), named by its number.
 */
export function unforwardable(schema: unknown): string | null {
  const now = MIGRATIONS.length;
  if (typeof schema !== "number" || !Number.isInteger(schema) || schema < 1) {
    return `the generation names no schema (${String(schema)})`;
  }
  if (schema > now) {
    return `the generation is of schema ${schema}, this object's is ${now}: code older than ` +
      "its data never loads it";
  }
  for (let migration = now; migration > schema; migration--) {
    const refused = FORWARD[migration - 1];
    if (refused !== null) {
      return `the generation is of schema ${schema}: migration ${migration} cannot bring it ` +
        `forward, as it came before a restore could bring a generation forward and ${refused}`;
    }
  }
  return null;
}
