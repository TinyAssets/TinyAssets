/** Test helpers for workerd tests in more than one workspace (they import `cloudflare:test`). */
import { runInDurableObject } from "cloudflare:test";

import { egressDoor } from "../contract/src/egress";
import { type Migration, migrate, type MigrationLock } from "../contract/src/migrate";
import type { SandboxStart } from "../contract/src/sandbox";

export type Row = Record<string, SqlStorageValue>;

/**
 * The tables an object's migrations made: every table but SQLite's own (`sqlite_*`) and the
 * runtime's (`_cf_*`, and Lifecycle's `cf_*`).
 */
export const MADE_TABLES = "SELECT name FROM sqlite_master WHERE type = 'table' " +
  "AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'cf_*'";

/**
 * `storage` made again as a new object's migrations make it: every table they made dropped
 * (`MADE_TABLES`), then `migrations` applied from none, born at `lock` (`migrate`).
 */
export function migratedAfresh(storage: DurableObjectStorage, migrations: readonly Migration[],
                               lock: MigrationLock): void {
  for (const { name } of storage.sql.exec<{ name: string }>(MADE_TABLES).toArray()) {
    storage.sql.exec(`DROP TABLE "${name}"`);
  }
  migrate(storage, migrations, lock);
}

/** What an object's schema holds (`madeOf`). */
export interface Made {
  /** Every `sqlite_schema` entry but the runtime's (`_cf_*`), in rowid order. */
  readonly schema: Row[];
  /** Every row of every table, by table, each with its rowid where it has one. */
  readonly rows: Record<string, Row[]>;
  /** `sqlite_sequence`, by name. */
  readonly sequence: Row[];
}

/**
 * What `sql`'s object holds, to hold two ways of making it equal (a birth and a replay,
 * `migrate`). Rowid order is behaviour: SQLite fires a table's triggers for one event newest
 * first. `sqlite_sequence` is read by name: its own rowids are where each row was first set.
 */
export function madeOf(sql: SqlStorage): Made {
  const schema = sql.exec<Row>("SELECT type, name, tbl_name, sql FROM sqlite_schema " +
    "WHERE name NOT GLOB '_cf_*' ORDER BY rowid").toArray();
  const withoutRowid = new Set(sql.exec<{ name: string; wr: number }>("PRAGMA table_list")
    .toArray().filter((table) => table.wr === 1).map((table) => table.name));
  const tables = schema.filter((entry) => entry.type === "table")
    .map((entry) => String(entry.name));
  return {
    schema,
    rows: Object.fromEntries(tables.filter((table) => table !== "sqlite_sequence")
      .map((table) => [table, sql.exec<Row>(withoutRowid.has(table) ? `SELECT * FROM "${table}"`
        : `SELECT rowid AS "(rowid)", * FROM "${table}" ORDER BY rowid`).toArray()])),
    sequence: tables.includes("sqlite_sequence")
      ? sql.exec<Row>("SELECT name, seq FROM sqlite_sequence ORDER BY name").toArray() : [],
  };
}

/** A run's own secret, as its start's MCP URL carries it (`/r/<run>/<secret>/mcp`). */
export function secretOf(start: SandboxStart): string {
  const door = egressDoor(new URL(start.urls.mcp).pathname);
  if (door?.door !== "mcp" || door.secret === undefined) {
    throw new Error(`the start of ${start.run} carries no run secret`);
  }
  return door.secret;
}

/** Rows a query returns in `stub`'s own storage. */
export function sqlIn(stub: DurableObjectStub, statement: string,
                      ...params: SqlStorageValue[]): Promise<Row[]> {
  return runInDurableObject(stub, (_instance, state) =>
    state.storage.sql.exec<Row>(statement, ...params).toArray());
}

/**
 * What `read` answers once `done` holds of it (an event the test caused, or a record it
 * reads), polled every 10 ms; past `tries` polls, a liveness bound only, what it answered
 * last. It polls on workerd's own timer, which the fake clock leaves alone, so a test on the
 * fake clock polls the same (`vi.waitFor` would move it).
 */
export async function polled<T>(read: () => Promise<T> | T, done: (value: T) => boolean,
                                tries = 500): Promise<T> {
  for (let i = 1; ; i++) {
    const value = await read();
    if (done(value) || i >= tries) {
      return value;
    }
    await scheduler.wait(10);
  }
}

/** Wait until `check` holds (`polled`), or fail naming `what` it waited for. */
export async function until(check: () => Promise<boolean> | boolean, what: string,
                            tries = 500): Promise<void> {
  if (!await polled(check, (held) => held, tries)) {
    throw new Error(`timed out waiting for ${what}`);
  }
}
