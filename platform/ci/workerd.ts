/** Test helpers for workerd tests in more than one workspace (they import `cloudflare:test`). */
import { runInDurableObject } from "cloudflare:test";

import { egressDoor } from "../contract/src/egress";
import type { SandboxStart } from "../contract/src/sandbox";

import { deadline } from "./deadline";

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

/** How often a wait reads again. */
const POLL_MS = 10;

/**
 * What `read` answers once `done` holds of it (an event the test caused, or a record it
 * reads), polled every `POLL_MS`; at the test's deadline less a poll (`deadline.ts`), a
 * liveness bound only, what it answered last, so the caller's own assertion says what came
 * while the test still runs. A read still pending then is left. It polls and waits on
 * workerd's own timer, which the fake clock leaves alone, so a test on the fake clock polls
 * the same (`vi.waitFor` would move it).
 */
export async function polled<T>(read: () => Promise<T> | T,
                                done: (value: T) => boolean): Promise<T> {
  let last: { value: T } | null = null;
  let over = false;
  const loop = async (): Promise<T> => {
    for (;;) {
      last = { value: await read() };
      if (done(last.value) || over) {
        return last.value;
      }
      await scheduler.wait(POLL_MS);
    }
  };
  const left = deadline() - performance.now() - POLL_MS;
  const ends = scheduler.wait(Math.max(0, left)).then(() => {
    over = true;
    if (last === null) {
      throw new Error("no read answered before the test's deadline");
    }
    return last.value;
  });
  try {
    return await Promise.race([loop(), ends]);
  } finally {
    over = true;
  }
}

/** Wait until `check` holds (`polled`), or fail naming `what` it waited for. */
export async function until(check: () => Promise<boolean> | boolean, what: string):
    Promise<void> {
  if (!await polled(check, (held) => held)) {
    throw new Error(`timed out waiting for ${what}`);
  }
}
