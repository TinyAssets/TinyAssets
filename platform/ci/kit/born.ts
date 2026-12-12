/**
 * The schema a lock's pinned migrations end at (`born`, `contract/src/migrate.ts`
 * `MigrationLock`), made with Node's SQLite: what `pin` writes into each lock and what the
 * migrations guard (`holdLocks`) holds each lock to. A module of its own, so the deploy kit,
 * which reads the locks (`locks.ts`), loads no SQLite.
 *
 * It is the end of a replay of the migrations on an empty database, as `sqlite_schema` holds
 * it, in rowid order: each entry's text; each table's rows, with their rowids, right after its
 * own `CREATE`, where no trigger on it exists yet to fire; then `sqlite_sequence`. Rowid order
 * is behaviour: SQLite fires a table's triggers for one event newest first. The text is
 * SQLite's own as stored (from the name on, `ALTER`'s rewrites kept), which runs again to the
 * same text; that workerd's SQLite, which runs it, stores it the same is the owner's and the
 * sandbox's schema tests' (`owner/test/owner.test.ts`, `sandbox/test/sandbox.test.ts`).
 *
 * Node runs this file as it is (type stripping), so its own imports name their `.ts` files.
 */
import { DatabaseSync } from "node:sqlite";

import { type Migration, migrationDigest } from "../../contract/src/migrate.ts";
import { type Lock, type Locks, lockProblems, PIN, readLock } from "./locks.ts";

/** `migrations`' end, as statements that make it on an empty database (see the header). */
export function bornOf(migrations: readonly Migration[]): string[] {
  const db = new DatabaseSync(":memory:");
  try {
    for (const statements of migrations) {
      db.exec("BEGIN");
      for (const statement of statements) {
        db.exec(statement);
      }
      db.exec("COMMIT");
    }
    return statementsOf(db);
  } finally {
    db.close();
  }
}

function statementsOf(db: DatabaseSync): string[] {
  const entries = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema " +
    "WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*' ORDER BY rowid").all() as
    { type: string; name: string; tbl_name: string; sql: string }[];
  const out: string[] = [];
  const made = new Set<string>();
  for (const { type, name, tbl_name: table, sql } of entries) {
    if (type !== "table" && type !== "view" && !made.has(table)) {
      throw new Error(`the ${type} ${name} comes before its table ${table}`);
    }
    out.push(sql);
    made.add(name);
    if (type === "table") {
      out.push(...rowsOf(db, name));
    }
  }
  const sequence = db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'sqlite_sequence'").all();
  if (sequence.length > 0) {
    for (const { name, seq } of db.prepare("SELECT quote(name) AS name, seq FROM " +
        "sqlite_sequence ORDER BY rowid").all() as { name: string; seq: number }[]) {
      out.push(`DELETE FROM sqlite_sequence WHERE name = ${name}`,
               `INSERT INTO sqlite_sequence (name, seq) VALUES (${name}, ${seq})`);
    }
  }
  return out;
}

/** Each row of `table` as an `INSERT` of its stored columns, its rowid too where it has one. */
function rowsOf(db: DatabaseSync, table: string): string[] {
  const quoted = `"${table.replaceAll('"', '""')}"`;
  const { wr } = db.prepare(`PRAGMA table_list(${quoted})`).get() as { wr: number };
  const columns = [...wr === 1 ? [] : ["rowid"],
                   ...(db.prepare(`PRAGMA table_xinfo(${quoted})`).all() as
                       { name: string; hidden: number }[])
                     .filter((column) => column.hidden === 0)
                     .map((column) => `"${column.name.replaceAll('"', '""')}"`)];
  const values = db.prepare(`SELECT ${columns.map((column) => `quote(${column})`)
    .join(" || ', ' || ")} AS v FROM ${quoted}${wr === 1 ? "" : " ORDER BY rowid"}`).all() as
    { v: string }[];
  return values.map(({ v }) => `INSERT INTO ${quoted} (${columns.join(", ")}) VALUES (${v})`);
}

/**
 * The lock after a pin of `migrations` at `commit`: marked once, every migration pinned, and
 * born at their end.
 */
export function pin(migrations: readonly Migration[], lock: Lock, commit: string,
                    at: string): Lock {
  const problems = lockProblems(migrations.slice(0, lock.deployed.length), lock);
  if (problems.length > 0) {
    throw new Error(`refusing to pin: ${problems.join("; ")}`);
  }
  return { first_deploy: lock.first_deploy ?? { at, commit },
           deployed: migrations.map(migrationDigest), born: bornOf(migrations) };
}

/** How `lock`'s `born` is not the schema its pinned migrations end at, as the code holds them. */
export function bornProblems(migrations: readonly Migration[], lock: Lock): string[] {
  const pinned = migrations.slice(0, lock.deployed.length);
  return JSON.stringify(lock.born) === JSON.stringify(bornOf(pinned)) ? []
    : [`the born schema is not of the ${pinned.length} pinned migrations: pin again ` +
       `(${PIN} <worker> HEAD, in platform/)`];
}

/**
 * Each problem of each of `locks` (`lockProblems`, `bornProblems`), by its lock: the migrations
 * guard.
 */
export function holdLocks(locks: Locks): string[] {
  return Object.entries(locks).flatMap(([path, migrations]) => {
    const lock = readLock(path);
    return [...lockProblems(migrations, lock), ...bornProblems(migrations, lock)]
      .map((problem) => `${path}: ${problem}`);
  });
}
