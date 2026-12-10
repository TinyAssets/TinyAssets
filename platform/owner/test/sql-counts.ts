/**
 * `storage` with every statement's rows read and written counted, as its cursors count them
 * (`rowsRead`, `rowsWritten`, triggers' work included): exact, whatever the host.
 */
export function countedStorage(storage: DurableObjectStorage) {
  const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = [];
  const bound = <T extends object>(target: T, prop: string | symbol) => {
    const value = Reflect.get(target, prop, target) as unknown;
    return typeof value === "function" ? value.bind(target) : value;
  };
  const sql = new Proxy(storage.sql, { get: (target, prop) => prop !== "exec"
    ? bound(target, prop)
    : (query: string, ...bindings: unknown[]) => {
      const cursor = target.exec(query, ...bindings);
      cursors.push(cursor);
      return cursor;
    } });
  return {
    storage: new Proxy(storage, { get: (target, prop) => prop === "sql" ? sql
      : bound(target, prop) }),
    /** The rows read and written since the last take. */
    take: () => {
      const rows = cursors.reduce((sum, cursor) => ({ read: sum.read + cursor.rowsRead,
                                                      written: sum.written + cursor.rowsWritten }),
                                  { read: 0, written: 0 });
      cursors.length = 0;
      return rows;
    },
  };
}
