/**
 * The owner's migrations held to their lock, `owner/migrations.json` (`ci/kit/locks.ts`,
 * which says what a lock holds and when a migration is pinned).
 */
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { exported } from "../src/export";
import type { Migration } from "../../contract/src/migrate";
import { FORWARD, MIGRATIONS, unforwardable } from "../src/schema";
import { holdLocks } from "../../ci/kit/locks";
import { workerSources } from "../../ci/kit/sources";
import { LOCKS } from "./locks";

describe("append-only migrations", () => {
  it("hold every migration to its pin", () => {
    expect(holdLocks(LOCKS)).toEqual([]);
  });
});

/**
 * Each place a `REPLACE` could meet an exported table (review L5-2): SQLite's REPLACE
 * conflict resolution deletes the row it replaces with no delete trigger (recursive triggers
 * are off), so the change log would miss that row's `gone` and a replay would bring it back.
 * A statement in a source (`INSERT OR REPLACE INTO`, `REPLACE INTO`, `UPDATE OR REPLACE`),
 * its string pieces joined, or a table whose own constraint resolves `ON CONFLICT REPLACE`.
 */
export function replaceProblems(sources: ReadonlyMap<string, string>,
                                migrations: readonly Migration[],
                                tables: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  // Its target: anything up to a space or a parenthesis. Only a plain literal name of a
  // table not exported passes (review L6-2): a template, a quoted name or a schema prefix
  // could name an exported one, so it fails too.
  const statement = /\b(?:INSERT\s+OR\s+REPLACE\s+INTO|REPLACE\s+INTO|UPDATE\s+OR\s+REPLACE)\s+([^\s(]+)/gi;
  const passes = (target: string) => /^[a-z_][a-z0-9_]*$/.test(target) && !tables.has(target);
  for (const [path, source] of sources) {
    const joined = source.replace(/["'`]\s*\+\s*["'`]/g, "");
    for (const found of joined.matchAll(statement)) {
      if (!passes(found[1]!)) {
        problems.push(`${path}: a REPLACE against ${found[1]}, an exported table or no plain name`);
      }
    }
  }
  for (const sql of migrations.flat()) {
    const table = /^\s*CREATE\s+TABLE\s+([A-Za-z_]+)/i.exec(sql)?.[1];
    if (table !== undefined && tables.has(table) && /ON\s+CONFLICT\s+REPLACE/i.test(sql)) {
      problems.push(`the exported ${table} resolves a conflict by REPLACE`);
    }
    for (const found of sql.matchAll(statement)) {
      if (!passes(found[1]!)) {
        problems.push(`a migration REPLACEs into ${found[1]}, an exported table or no plain name`);
      }
    }
  }
  return problems;
}

describe("no REPLACE against an exported table (review L5-2)", () => {
  const tables = new Set(Object.keys(exported()));

  it("holds for every source and migration", () => {
    expect(replaceProblems(workerSources(), MIGRATIONS, tables)).toEqual([]);
  });

  it("sees each way one would come", () => {
    const at = (source: string) => replaceProblems(new Map([["x.ts", source]]), [], tables);
    expect(at('sql.exec("INSERT OR REPLACE INTO file_entries (parent) VALUES (?)")')).toHaveLength(1);
    expect(at('sql.exec("REPLACE INTO runs (seq) VALUES (1)")')).toHaveLength(1);
    expect(at('sql.exec("UPDATE OR REPLACE outside_clients SET name = ?")')).toHaveLength(1);
    expect(at('sql.exec("INSERT OR " +\n  "REPLACE INTO connections (id) VALUES (?)")')).toHaveLength(1);
    expect(replaceProblems(new Map(), [["CREATE TABLE owner_notices (seq INTEGER PRIMARY KEY " +
      "ON CONFLICT REPLACE)"]], tables)).toHaveLength(1);
    // A target it cannot read as a plain name fails, whatever it names (review L6-2).
    expect(at("sql.exec(`INSERT OR REPLACE INTO ${table} (k) VALUES (?)`)")).toHaveLength(1);
    expect(at('sql.exec("INSERT OR REPLACE INTO \\"schema_digests\\" (k) VALUES (?)")'))
      .toHaveLength(1);
    expect(at('sql.exec("REPLACE INTO main.schema_digests (k) VALUES (?)")')).toHaveLength(1);
    expect(at('sql.exec("UPDATE OR REPLACE [runs] SET k = 1")')).toHaveLength(1);
    expect(replaceProblems(new Map(), [["INSERT OR REPLACE INTO main.runs (seq) VALUES (1)"]],
                           tables)).toHaveLength(1);
    // A table not exported may: the applied migrations' digests are the start's own check.
    expect(at('sql.exec("INSERT OR REPLACE INTO schema_digests (version) VALUES (?)")'))
      .toEqual([]);
  });
});

/**
 * The export's shape (`exported`: each table's columns, key and omitted ones) and the schema
 * it is of. A shape is one schema's: changed with no migration, two generations of one schema
 * would read two ways. Pinned again, with its count, at each new migration.
 */
const EXPORT_SHAPE = { schema: 35, sha256:
  "c33e3a62020f259faf5a52aeadf081843c5e60fd6af8f5c55e69c8d9b9ae9449" };

/**
 * Prepare, without executing, every kind of row change. Updating all writable columns
 * includes UPDATE OF triggers. SQLite compiles nested triggers and foreign-key actions too.
 * OpenWrite names the b-tree in P2 and the DELETE truncate optimization (Clear) in P1.
 * An index's root belongs to its table, including the primary index of a WITHOUT ROWID table.
 */
function tableWrites(db: DatabaseSync, table: string): Set<string> {
  const info = db.prepare("SELECT wr FROM pragma_table_list WHERE schema = 'main' AND name = ? " +
    "COLLATE NOCASE").get(table);
  if (!info) return new Set();  // a create or drop names a table present on only one side
  const roots = new Map(db.prepare("SELECT rootpage, tbl_name FROM sqlite_schema WHERE rootpage > 0")
    .all().map((row) => [Number(row.rootpage), String(row.tbl_name).toLowerCase()]));
  const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
  const name = quote(table);
  const fields = db.prepare("SELECT name, hidden FROM pragma_table_xinfo(?)").all(table);
  const writable = fields.filter((field) => field.hidden === 0).map((field) => String(field.name));
  // SQLite matches UPDATE OF by spelling. An unshadowed rowid alias can fire a trigger
  // that an update naming the INTEGER PRIMARY KEY column does not fire.
  if (info.wr === 0) {
    const declared = new Set(fields.map((field) => String(field.name).toLowerCase()));
    writable.push(...["rowid", "_rowid_", "oid"].filter((alias) => !declared.has(alias)));
  }
  const columns = writable.map(quote);
  const changes = [
    "INSERT INTO " + name + " DEFAULT VALUES",
    "UPDATE " + name + " SET " + columns.map((column) => column + " = " + column).join(", "),
    "DELETE FROM " + name,
  ];
  const targets = new Set<string>();
  for (const change of changes) {
    const touched = new Set<string>();
    for (const instruction of db.prepare("EXPLAIN " + change).iterate()) {
      if (instruction.opcode === "OpenWrite" || instruction.opcode === "Clear") {
        const root = instruction.opcode === "OpenWrite" ? instruction.p2 : instruction.p1;
        const target = roots.get(Number(root));
        if (target === undefined) throw new Error("unknown SQLite write root in " + change);
        touched.add(target);
      }
    }
    if (!touched.has(table)) throw new Error("SQLite did not identify the write to " + table);
    for (const target of touched) targets.add(target);
  }
  return targets;
}

/**
 * Prepare changes against the catalog immediately before and after each migration statement.
 * Dropping a trigger can remove its only route to an exported table. Adding a column named
 * by an existing UPDATE OF trigger can make a previously unreachable write possible.
 */
function migrationObjects(migrations: readonly Migration[], forward: readonly (string | null)[]) {
  const before = new DatabaseSync(":memory:");
  const after = new DatabaseSync(":memory:");
  const exportedTables = new Set(Object.keys(exported()));
  const seenTables = new Set<string>();
  const catalog = (db: DatabaseSync) => new Map(db.prepare(
    "SELECT type, name, tbl_name, sql FROM sqlite_schema " +
    "WHERE type IN ('table', 'trigger', 'index') AND name NOT GLOB 'sqlite_*' AND sql IS NOT NULL",
  ).all().map((row) => [`${row.type}:${row.name}`, {
    type: String(row.type), table: String(row.tbl_name).toLowerCase(), sql: String(row.sql),
  }] as const));
  try {
    const removedTables: Set<string>[] = [];
    const problems: string[] = [];
    migrations.forEach((migration, index) => {
      const removed = new Set<string>();
      removedTables.push(removed);
      const reached = new Set<string>();
      const captured = new Set(exportedTables);
      const introduced = new Set<string>();
      for (const row of before.prepare("SELECT lower(name) AS name FROM sqlite_schema WHERE type = 'table'").all()) {
        seenTables.add(String(row.name));
      }
      for (const sql of migration) {
        if (forward[index] !== null) {
          before.exec(sql);
          after.exec(sql);
          continue;
        }
        // Let SQLite split the statements, including trigger bodies and trailing comments.
        let remaining = sql + "\n;SELECT 1";
        for (;;) {
          const statement = after.prepare(remaining).sourceSQL;
          remaining = remaining.slice(statement.length);
          if (remaining.length === 0) break;
          const old = catalog(before);
          after.exec(statement);
          const current = catalog(after);
          const text = statement.toLowerCase();
          const words = new Set(text.match(/[\w$\u0080-\uFFFF]+/g));
          const tables = new Set(exportedTables);
          for (const objects of [old, current]) {
            for (const [key, object] of objects) {
              if (object.type === "table") tables.add(object.table);
              // The historical writer's <table>_logged_<event> triggers (changelog.ts)
              // can still identify a captured table after today's export has removed it.
              if (object.type === "trigger" && ["insert", "update", "delete"].some((event) =>
                key.toLowerCase() === "trigger:" + object.table + "_logged_" + event)) {
                captured.add(object.table);
              }
            }
          }
          const named = new Set([...tables].filter((table) => words.has(table) ||
            ['"', "'", "`"].some((q) => text.includes(q + table.replaceAll(q, q + q) + q)) ||
            text.includes("[" + table + "]")));
          const declarations = new Set<string>();
          const replaced = [...old].filter(([key, object]) => current.get(key)?.sql !== object.sql);
          // A first, empty exported table has no lines in an older generation. Only the
          // table declaration and its new indexes/triggers get this allowance. A rename
          // replaces a catalog entry, and CREATE TABLE AS has a query plan even on empty input.
          if (!replaced.length) {
            for (const [key, object] of current) {
              if (old.has(key)) continue;
              if (object.type === "table" && !seenTables.has(object.table) &&
                  !before.prepare("EXPLAIN QUERY PLAN " + statement).get()) {
                introduced.add(object.table);
              }
              if (introduced.has(object.table)) declarations.add(object.table);
            }
          }
          for (const [, object] of replaced) {
            removed.add(object.table);
            named.add(object.table);
          }
          for (const table of named) {
            if (!declarations.has(table)) reached.add(table);
            for (const db of [before, after]) {
              for (const target of tableWrites(db, table)) {
                if (!declarations.has(target)) reached.add(target);
              }
            }
          }
          before.exec(statement);
        }
      }
      for (const table of reached) {
        if (captured.has(table)) problems.push(`migration ${index + 1} names or reaches ${table}`);
      }
    });
    return { removedTables, problems };
  } finally {
    before.close();
    after.close();
  }
}

function forwardChanges(migrations: readonly Migration[], forward: readonly (string | null)[]): string[] {
  return migrationObjects(migrations, forward).problems;
}

describe("every migration says how a generation from before it is brought forward", () => {
  it("one entry a migration, null only where it names or reaches no exported table", () => {
    expect(FORWARD).toHaveLength(MIGRATIONS.length);
    expect(forwardChanges(MIGRATIONS, FORWARD)).toEqual([]);
  });

  it("allows the first empty exported table and its indexes and capture triggers", () => {
    const make = [
      'CREATE TABLE main."Object_Owner" (owner TEXT PRIMARY KEY)',
      'CREATE INDEX lookup_owner ON Object_Owner (owner)',
      'CREATE TRIGGER remember_owner AFTER INSERT ON Object_Owner BEGIN ' +
        'INSERT INTO log_capture VALUES (1); END',
    ];
    const first = ["CREATE TABLE log_capture (gen INTEGER)"];
    expect(forwardChanges([first, make], ["reviewed", null])).toEqual([]);
    const problem = "migration 2 names or reaches object_owner";
    expect(forwardChanges([first, [...make, "INSERT INTO Object_Owner VALUES ('seed')"]],
      ["reviewed", null])).toContain(problem);
    expect(forwardChanges([first, ["CREATE TABLE Object_Owner AS SELECT gen FROM log_capture"]],
      ["reviewed", null])).toContain(problem);
  });

  it("checks earlier exported tables reached from a new one, including a re-created name", () => {
    const make = "CREATE TABLE object_owner (owner TEXT)";
    const old = "CREATE TABLE file_chunks (n INTEGER)";
    const writes = "CREATE TRIGGER touch_old AFTER UPDATE ON object_owner BEGIN DELETE FROM file_chunks; END";
    expect(forwardChanges([[old], [make, writes]], ["reviewed", null]))
      .toEqual(["migration 2 names or reaches file_chunks"]);
    expect(forwardChanges([[make], ["DROP TABLE object_owner"], [make]], ["reviewed", "reviewed", null]))
      .toContain("migration 3 names or reaches object_owner");
  });

  it("follows a historical writer that later migrations remove", () => {
    const through25 = MIGRATIONS.slice(0, 25);
    const reasons = FORWARD.slice(0, 25);
    const count = ["UPDATE model_reservations SET cost = cost + 1"];
    expect(forwardChanges([...through25, count], [...reasons, null]))
      .toContain("migration 26 names or reaches model_spend");
    expect(forwardChanges([...through25, ["SELECT 1"]], [...reasons, null])).toEqual([]);
  });

  it("keeps a captured historical table in review after removal from the current export", () => {
    const historical = MIGRATIONS.slice(0, 18);
    const reasons = [...FORWARD.slice(0, 18), null];
    expect(forwardChanges([...historical, ["DELETE FROM file_temps"]], reasons))
      .toContain("migration 19 names or reaches file_temps");
    expect(forwardChanges([...historical, ["DELETE FROM platform_tiers"]], reasons)).toEqual([]);
  });

  it("recognizes a retired table with an escaped identifier", () => {
    const base = ['CREATE TABLE "a""b.c" (k INTEGER)', "CREATE TABLE object_owner (owner TEXT)",
      'CREATE TRIGGER capture_history AFTER DELETE ON "a""b.c" BEGIN DELETE FROM object_owner; END'];
    expect(forwardChanges([base, ['DELETE FROM main."A""B.C"']], ["reviewed", null]))
      .toContain("migration 2 names or reaches object_owner");
  });

  it("identifies both direct and indirect changes when only a trigger name is dropped", () => {
    const migrations = [MIGRATIONS[0]!, [
      'DROP TRIGGER main."object_owner_logged_insert"',
      'DROP TRIGGER "file_scope_chunks_removed"',
    ]];
    const changed = forwardChanges(migrations, [FORWARD[0]!, null]);
    expect(changed).toContain("migration 2 names or reaches object_owner");
    expect(changed).toContain("migration 2 names or reaches file_chunks");
  });

  it("checks SQLite table names independently of spelling in a predicate or a write", () => {
    const before = MIGRATIONS[0]!;
    const version = (sql: string) =>
      forwardChanges([before, [sql]], [FORWARD[0]!, null]);
    expect(version('CREATE TRIGGER owner_size BEFORE INSERT ON "Object_Owner" ' +
      "WHEN length(NEW.owner) > 4 BEGIN SELECT RAISE(ABORT, 'size'); END"))
      .toContain("migration 2 names or reaches object_owner");
    expect(version('update "ObJeCt_OwNeR" set owner = upper(owner)'))
      .toContain("migration 2 names or reaches object_owner");
    const changesOwner = 'create trigger indirect after update on "Log_Capture" begin ' +
      'update [Object_Owner] set owner = upper(owner); end';
    expect(forwardChanges([[...before, changesOwner], ["update LOG_CAPTURE set capturing = 0"]],
      [FORWARD[0]!, null])).toContain("migration 2 names or reaches object_owner");
    expect(forwardChanges([[...before, changesOwner], ["drop trigger indirect"]],
      [FORWARD[0]!, null])).toContain("migration 2 names or reaches object_owner");
  });

  it("follows a write with a conflict policy from an internal table to an exported one", () => {
    const before = MIGRATIONS[0]!;
    const migration = ["UPDATE log_capture SET capturing = 0"];
    const changes = (body: string) => forwardChanges([
      [...before, "CREATE TRIGGER on_capture AFTER UPDATE OF capturing ON log_capture BEGIN " +
        body + "; END"], migration,
    ], [FORWARD[0]!, null]);
    expect(changes("SELECT owner FROM object_owner")).toEqual([]);
    expect(changes("UPDATE log_capture SET gen = gen")).toEqual([]);
    expect(changes("UPDATE OR IGNORE object_owner SET owner = upper(owner)"))
      .toContain("migration 2 names or reaches object_owner");
  });

  it.each(["rowid", "_rowid_", "oid"])(
    "follows a write through an UPDATE OF %s trigger on an internal table", (key) => {
      const trigger = `CREATE TRIGGER capture_key AFTER UPDATE OF ${key} ON log_capture ` +
        "BEGIN UPDATE object_owner SET owner = upper(owner); END";
      const base = [...MIGRATIONS[0]!, trigger];
      for (const sql of [`UPDATE log_capture SET ${key} = ${key}`, "DROP TRIGGER capture_key"]) {
        expect(forwardChanges([base, [sql]], [FORWARD[0]!, null]))
          .toContain("migration 2 names or reaches object_owner");
      }
    });

  it("follows a foreign-key cascade to an exported table without a named trigger", () => {
    const migration = (action: string) => [
      "CREATE TABLE log_capture (gen INTEGER PRIMARY KEY)",
      "CREATE TABLE object_owner (owner INTEGER REFERENCES log_capture(gen) ON DELETE " + action + ")",
    ];
    const remove = ["DELETE FROM log_capture"];
    expect(forwardChanges([migration("CASCADE"), remove], ["reviewed", null]))
      .toContain("migration 2 names or reaches object_owner");
    expect(forwardChanges([migration("NO ACTION"), remove], ["reviewed", null])).toEqual([]);
  });

  it("only updates writable names on a WITHOUT ROWID table or one with a generated rowid alias", () => {
    const reaches = (definition: string) => forwardChanges([
      [definition, "CREATE TABLE object_owner (owner TEXT)",
       "CREATE TRIGGER capture_change AFTER UPDATE OF gen ON log_capture BEGIN " +
       "DELETE FROM object_owner; END"], ["UPDATE log_capture SET gen = gen"],
    ], ["reviewed", null]);
    for (const definition of ["CREATE TABLE log_capture (gen INTEGER PRIMARY KEY) WITHOUT ROWID",
      "CREATE TABLE log_capture (gen INTEGER PRIMARY KEY, ROWID INTEGER AS (gen + 1))"]) {
      expect(reaches(definition)).toContain("migration 2 names or reaches object_owner");
    }
  });

  it("follows a nested insert and delete through a dropped trigger", () => {
    const indirect = "CREATE TRIGGER capture_removed AFTER DELETE ON log_capture BEGIN " +
      "INSERT INTO ledger_marker VALUES (1); END";
    const marker = "CREATE TABLE ledger_marker (value INTEGER)";
    const clear = "CREATE TRIGGER marker_added AFTER INSERT ON ledger_marker BEGIN " +
      "DELETE FROM file_entries; END";
    const before = [...MIGRATIONS[0]!, marker, indirect, clear];
    expect(forwardChanges([before, ["DROP TRIGGER capture_removed"]], [FORWARD[0]!, null]))
      .toContain("migration 2 names or reaches file_entries");
  });

  it("sees an installed UPDATE OF trigger when a later migration adds its column", () => {
    const later = "CREATE TRIGGER future_capture AFTER UPDATE OF future ON log_capture " +
      "BEGIN UPDATE object_owner SET owner = upper(owner); END";
    const migrations = [[...MIGRATIONS[0]!, later], ["ALTER TABLE log_capture ADD COLUMN future INTEGER"]];
    expect(forwardChanges(migrations, [FORWARD[0]!, null]))
      .toContain("migration 2 names or reaches object_owner");
  });

  it("identifies the exported table of a removed request constraint or read index", () => {
    const drop = ['DROP INDEX main."runs_by_request"', 'DROP INDEX collection_changes'];
    const changed = forwardChanges([...MIGRATIONS, drop], [...FORWARD, null]);
    expect(changed).toContain(`migration ${MIGRATIONS.length + 1} names or reaches runs`);
    expect(changed).toContain(`migration ${MIGRATIONS.length + 1} names or reaches collection_rows`);
  });

  it("finds the table of a dropped trigger even when the same migration reinstalls it", () => {
    const create = MIGRATIONS[0]!.find((sql) =>
      sql.startsWith("CREATE TRIGGER object_owner_logged_insert "))!;
    const drop = 'DROP TRIGGER "object_owner_logged_insert"';
    const migrations = [MIGRATIONS[0]!, [drop + "; " + create + "; -- restored before commit"]];
    expect([...migrationObjects(migrations, [FORWARD[0]!, null]).removedTables[1]!]).toEqual(["object_owner"]);
  });

  it("brings a generation forward from schema 31 on (migration 31 keys each private row " +
     "by its writer), and none before it or newer than the code", () => {
    const schemas = Array.from({ length: MIGRATIONS.length + 1 }, (_, at) => at + 1);
    expect(schemas.filter((schema) => unforwardable(schema) === null))
      .toEqual(schemas.filter((schema) => schema >= 31 && schema <= MIGRATIONS.length));
  });

  it("holds the export's shape to the schema it is of", () => {
    expect({ schema: MIGRATIONS.length, sha256: createHash("sha256")
      .update(JSON.stringify(exported())).digest("hex") }).toEqual(EXPORT_SHAPE);
  });
});
