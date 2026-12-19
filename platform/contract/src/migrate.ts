/**
 * How a Durable Object's schema migrates on wake, for every object that keeps tables (the
 * owner's, `owner/src/schema.ts`; the sandbox Worker's two, `sandbox/src/schema.ts`): a
 * stateless library more than one Worker runs, so it is the contract's. It holds no state
 * and reaches no binding: each object hands it its own store (`MigrationStorage`).
 *
 * `schema_version` holds one row: how many of the object's migrations it has applied. The
 * rest are applied in order, each in its own transaction with its version bump, so a crash
 * mid-way leaves a whole number of migrations applied. A stored version past the code's
 * list stops the object loudly: code older than its data never runs against it.
 *
 * A migration is append-only from its Worker's first deploy: a new shape is a new entry at
 * the end, held by the Worker's migration lock and its migrations guard.
 *
 * A new object (version 0) is born from the schema its lock's pinned migrations end at
 * (`MigrationLock`), not by replaying each: the same tables, rows, triggers in the same order
 * and digest record as a replay (the owner's and the sandbox's schema tests hold it in
 * workerd), at the cost of the final schema rather than its history. Only the migrations past
 * the pins are then applied. So every migration's seed is a constant: a fresh object's rows
 * are the ones its lock was pinned with, and time is set by code at start, never by a seed.
 */
import { sha256Hex } from "./digest.ts";

export type Migration = readonly string[];

/** What `migrate` needs of an object's storage. */
export interface MigrationStorage {
  readonly sql: Pick<SqlStorage, "exec">;
  transactionSync<T>(closure: () => T): T;
}

/** A migration's digest: SHA-256 over its statements as JSON, as the code evaluates them. */
export function migrationDigest(migration: Migration): string {
  return sha256Hex(JSON.stringify(migration));
}

/** What a start answers when a migration it applied before reads differently now. */
export const MIGRATION_CHANGED = "an applied migration's text changed since it ran; refusing to run";
/** What a start answers when a migration it applied has no digest to check it against. */
export const MIGRATION_UNPINNED = "an applied migration has no digest; refusing to run";

/**
 * What `migrate` reads of its object's migration lock (`ci/kit/locks.ts`): `deployed`, each
 * pinned migration's digest in order, and `born`, the schema they end at as statements, which
 * the lock's `pin` makes. Both empty, before a lock's first deploy, a new object replays.
 */
export interface MigrationLock {
  readonly deployed: readonly string[];
  readonly born: readonly string[];
}

/** How many of its migrations `sql`'s object has applied (`schema_version`); 0 before any. */
export function appliedVersion(sql: Pick<SqlStorage, "exec">): number {
  const made = sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND " +
                          "name = 'schema_version'").toArray().length > 0;
  return made ? sql.exec<{ version: number }>("SELECT version FROM schema_version").toArray()[0]
    ?.version ?? 0 : 0;
}

/**
 * Apply every migration past the stored version; return the version now stored. Each
 * applied migration's digest is kept beside the version (`schema_digests`), and every start
 * checks the migrations it already applied against them first, as Flyway's `validate`
 * does: one whose text changed since it ran (a hotfix branch, a revert, a squash after the
 * first deploy) stops the object loudly before anything runs, whatever the repo's guard
 * missed; so does one whose digest row is gone (Fact 8: the check never passes by default).
 * A new object is first born at `lock`'s pins (`born`), held to the code's digests the same
 * way before anything is written.
 */
export function migrate(store: MigrationStorage, migrations: readonly Migration[],
                        lock: MigrationLock): number {
  const sql = store.sql;
  sql.exec(
    "CREATE TABLE IF NOT EXISTS schema_version " +
      "(only INTEGER PRIMARY KEY CHECK (only = 1), version INTEGER NOT NULL)",
  );
  sql.exec("CREATE TABLE IF NOT EXISTS schema_digests (version INTEGER PRIMARY KEY, " +
             "sha256 TEXT NOT NULL CHECK (length(sha256) = 64))");
  const current = appliedVersion(sql);
  if (current > migrations.length) {
    throw new Error(
      `schema version ${current} is newer than this code's ${migrations.length}; refusing to run`,
    );
  }
  const applied = new Map(sql.exec<{ version: number; sha256: string }>(
    "SELECT version, sha256 FROM schema_digests").toArray()
    .map((row) => [row.version, row.sha256]));
  for (let version = 1; version <= current; version++) {
    const held = applied.get(version);
    if (held === undefined) {
      throw new Error(`${MIGRATION_UNPINNED} (migration ${version})`);
    }
    if (held !== migrationDigest(migrations[version - 1]!)) {
      throw new Error(`${MIGRATION_CHANGED} (migration ${version})`);
    }
  }
  const from = current === 0 ? birth(store, migrations, lock) : current;
  for (let version = from + 1; version <= migrations.length; version++) {
    const statements = migrations[version - 1] ?? [];
    store.transactionSync(() => {
      for (const statement of statements) {
        sql.exec(statement);
      }
      sql.exec(
        "INSERT INTO schema_version (only, version) VALUES (1, ?) " +
          "ON CONFLICT (only) DO UPDATE SET version = excluded.version",
        version,
      );
      sql.exec("INSERT OR REPLACE INTO schema_digests (version, sha256) VALUES (?, ?)", version,
               migrationDigest(statements));
    });
  }
  return migrations.length;
}

/**
 * A new object's schema, in one transaction: `lock`'s `born` statements, each in an `exec` of
 * its own (Cloudflare caps a statement at 100 KB), then the version its pins end at and their
 * digests. The pins are held to the code's first: a lock past the code, or a pin the code
 * reads differently, refuses before anything is written. The version now stored.
 */
function birth(store: MigrationStorage, migrations: readonly Migration[],
               lock: MigrationLock): number {
  const pinned = lock.deployed.length;
  if (pinned > migrations.length) {
    throw new Error(`the migration lock pins ${pinned} migrations and this code holds ` +
                    `${migrations.length}; refusing to run`);
  }
  for (const [index, digest] of lock.deployed.entries()) {
    if (digest !== migrationDigest(migrations[index]!)) {
      throw new Error(`${MIGRATION_CHANGED} (migration ${index + 1})`);
    }
  }
  if (pinned === 0) {
    return 0;
  }
  store.transactionSync(() => {
    for (const statement of lock.born) {
      store.sql.exec(statement);
    }
    store.sql.exec("INSERT INTO schema_version (only, version) VALUES (1, ?)", pinned);
    for (const [index, digest] of lock.deployed.entries()) {
      store.sql.exec("INSERT INTO schema_digests (version, sha256) VALUES (?, ?)", index + 1,
                     digest);
    }
  });
  return pinned;
}

/**
 * In the caller's transaction: the object's schema made afresh, as a new object's start makes
 * it. Every table of `tables` (each one its migrations made, as the object names them) is
 * dropped with its indexes and triggers, and this module's own two with them, then the object
 * is born again at `lock` (`migrate`). The runtime's own tables, which no migration made,
 * stay. The version now stored.
 */
export function remigrate(store: MigrationStorage, migrations: readonly Migration[],
                          lock: MigrationLock, tables: readonly string[]): number {
  for (const table of [...tables, "schema_version", "schema_digests"]) {
    store.sql.exec(`DROP TABLE IF EXISTS ${table}`);
  }
  return migrate(store, migrations, lock);
}
