/**
 * A new owner object's storage in the job's memory, which the census's object writes through
 * (`object.ts`): a database in Node's SQLite behind `OwnerStorage` (rows by column, a blob as
 * an `ArrayBuffer` as the runtime answers it, `transactionSync` nested by savepoints), with the
 * owner's own schema (`MIGRATIONS`, born at its lock by the contract's `migrate`).
 *
 * Made once a process, which every object starts from in a transaction of its own and leaves
 * as it found it. One object at a time, so the job holds one owner's object at once: up to
 * about `INDEX_BYTES` of index and the rows' bounded charge, with SQLite's pages and the
 * transaction's journal, given back after.
 */
import { DatabaseSync, type StatementSync } from "node:sqlite";

import { migrate } from "../contract/src/migrate";
import type { OwnerStorage } from "../owner/src/gate";
import { MIGRATIONS } from "../owner/src/schema";
import LOCK from "../owner/migrations.json" with { type: "json" };

type Value = null | number | bigint | string | Uint8Array;

/** The most statements kept prepared at once; past it, the cache starts again. */
const PREPARED = 1024;

/**
 * One statement's rows, as the runtime's `exec` answers them: objects by column, a blob as an
 * `ArrayBuffer`, each read once.
 */
class Rows<T extends Record<string, SqlStorageValue>> implements Iterator<T>, Iterable<T> {
  readonly #rows: Iterator<Record<string, unknown>>;
  readonly columnNames: string[];
  readonly rowsWritten: number;

  constructor(statement: StatementSync, bindings: Value[]) {
    this.columnNames = statement.columns().map((column) => column.name);
    if (this.columnNames.length === 0) {
      this.rowsWritten = Number(statement.run(...bindings).changes);
      this.#rows = [][Symbol.iterator]();
    } else {
      this.rowsWritten = 0;
      this.#rows = (statement.all(...bindings) as Record<string, unknown>[])[Symbol.iterator]();
    }
  }

  /** Not counted here: the files plane never reads it. */
  get rowsRead(): number {
    throw new Error("the census's object counts no rows read");
  }

  next(): IteratorResult<T> {
    const found = this.#rows.next();
    if (found.done === true) {
      return { done: true, value: undefined };
    }
    const row: Record<string, unknown> = {};
    for (const [column, value] of Object.entries(found.value)) {
      row[column] = value instanceof Uint8Array
        ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
    }
    return { done: false, value: row as T };
  }

  [Symbol.iterator](): this {
    return this;
  }

  toArray(): T[] {
    return [...this];
  }

  one(): T {
    const rows = this.toArray();
    if (rows.length !== 1) {
      throw new Error(`expected exactly one row, found ${rows.length}`);
    }
    return rows[0]!;
  }

  /** Not answered here: the files plane reads rows by column. */
  raw<U extends SqlStorageValue[]>(): IterableIterator<U> {
    throw new Error("the census's object reads rows by column");
  }
}

/**
 * A value bound as the runtime binds it: bytes, an `ArrayBuffer` or a view, as a blob of them.
 * Node's SQLite binds empty bytes that have no memory (an empty `ArrayBuffer`'s view,
 * `Buffer.alloc(0)`) as NULL, since SQLite reads a blob at no address as NULL, where the runtime
 * binds an empty blob; a new empty view has memory, so it binds as one. Else the empty file the
 * files plane keeps inline is stored as no content, and the next one finds its id naming other
 * content (`Files` `#known`).
 */
function bound(value: unknown): Value {
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  return ArrayBuffer.isView(bytes) && bytes.byteLength === 0 ? new Uint8Array(0) : bytes as Value;
}

/**
 * The object's storage over `db`: SQL, a blob bound as bytes (`bound`), and `transactionSync`
 * nested by savepoints, as the runtime's nests.
 */
function storageOf(db: DatabaseSync): OwnerStorage {
  // Each statement prepared once (a prepare costs more than its run), up to `PREPARED`.
  const prepared = new Map<string, StatementSync>();
  let depth = 0;
  return {
    sql: {
      exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: unknown[]) {
        let statement = prepared.get(query);
        if (statement === undefined) {
          if (prepared.size === PREPARED) {
            prepared.clear();
          }
          statement = db.prepare(query);
          prepared.set(query, statement);
        }
        return new Rows<T>(statement, bindings.map(bound));
      },
    },
    transactionSync<T>(closure: () => T): T {
      const name = `unit_${depth}`;
      db.exec(`SAVEPOINT ${name}`);
      depth += 1;
      try {
        const value = closure();
        db.exec(`RELEASE ${name}`);
        return value;
      } catch (error) {
        db.exec(`ROLLBACK TO ${name}`);
        db.exec(`RELEASE ${name}`);
        throw error;
      } finally {
        depth -= 1;
      }
    },
  };
}

let schema: { readonly db: DatabaseSync; readonly storage: OwnerStorage; open: boolean } | null =
  null;

/** `use` handed a new object's storage, every write it made taken back after. */
export function inMemory<T>(use: (storage: OwnerStorage) => T): T {
  if (schema === null) {
    const db = new DatabaseSync(":memory:");
    const storage = storageOf(db);
    migrate(storage, MIGRATIONS, LOCK);
    schema = { db, storage, open: false };
  }
  if (schema.open) {
    throw new Error("one census object at a time: one is open");
  }
  const { db, storage } = schema;
  schema.open = true;
  db.exec("BEGIN");
  try {
    return use(storage);
  } finally {
    db.exec("ROLLBACK");
    schema.open = false;
  }
}
