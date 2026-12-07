/** Test helpers for workerd tests in more than one workspace (they import `cloudflare:test`). */
import { runInDurableObject } from "cloudflare:test";

import { egressDoor } from "../contract/src/egress";
import type { SandboxStart } from "../contract/src/sandbox";

export type Row = Record<string, SqlStorageValue>;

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
