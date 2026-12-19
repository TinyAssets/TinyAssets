/**
 * The Workers pool's module resolutions kept for each run request (`ci/resolve-once.ts`, every
 * workerd project's setup file): a call into the test Worker's own Durable Object after the
 * first of its run request asks Vitest's Node process nothing, so a busy or stopped Node side
 * cannot hold it. What a call asks of the Node side is read from the worker's RPC to it, as
 * the module runner reaches it (Vitest's worker state, read at each call).
 */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { Own } from "./own-worker";

const e = env as unknown as { readonly OWN: DurableObjectNamespace<Own> };

/**
 * Vitest's worker state in this isolate: its `rpc` is the worker's way to the Node side, its
 * `ctx` the run request (one per test file; Vitest invalidates modules as each begins).
 */
const worker = (globalThis as unknown as { __vitest_worker__: { rpc: object;
  ctx: { files: unknown[] } } }).__vitest_worker__;

/** The pool's module runner: its way in (`import`) and the transport `resolve-once.ts` wraps. */
const runner = (globalThis as unknown as { __vitest_mocker__: { moduleRunner: {
  import: (id: string, options?: { invalidate: boolean }) => Promise<unknown>;
  vitestOptions: { transport: { resolveId: unknown } } } } }).__vitest_mocker__.moduleRunner;

const MAIN = new URL("own-worker.ts", import.meta.url).pathname;

/** The module calls (`resolve`, `fetch`) `act` made to Vitest's Node side, each with its id. */
async function askedOfNode(act: () => Promise<unknown>): Promise<string[]> {
  const rpc = worker.rpc;
  const asked: string[] = [];
  worker.rpc = new Proxy(rpc, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if ((key !== "resolve" && key !== "fetch") || typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]) => {
        asked.push(`${key} ${String(args[0])}`);
        return (value as (...all: unknown[]) => unknown)(...args);
      };
    },
  });
  try {
    await act();
  } finally {
    worker.rpc = rpc;
  }
  return asked;
}

describe("a call into the test Worker's own object", () => {
  it("asks Vitest's Node side nothing once the Worker is loaded", async () => {
    const own = e.OWN.getByName("one");
    expect(await own.ping()).toBe("pong");
    expect(await askedOfNode(async () => {
      expect(await own.ping()).toBe("pong");
      expect(await e.OWN.getByName("two").ping()).toBe("pong");
      await runInDurableObject(own, () => undefined);
      await runDurableObjectAlarm(own);
    })).toEqual([]);
  });

  it("is read where a module new to the isolate is asked of the Node side", async () => {
    // The pool's own way in (`moduleRunner.import`), as it imports the Worker at each call.
    const fresh = `${MAIN}?${crypto.randomUUID()}`;
    const asked = await askedOfNode(() => runner.import(fresh));
    expect(asked).toEqual([`resolve ${fresh}`, expect.stringMatching(/^fetch .*own-worker\.ts/)]);
  });

  it("asks again, once, in a new run request", async () => {
    // A worker Vitest reuses for the next file (`isolate: false`) begins a new request, after
    // which an import may resolve elsewhere (a file added beside a folder's index).
    const own = e.OWN.getByName("one");
    expect(await own.ping()).toBe("pong");
    const ctx = worker.ctx;
    worker.ctx = { ...ctx };
    try {
      expect(await askedOfNode(async () => {
        expect(await own.ping()).toBe("pong");
        expect(await own.ping()).toBe("pong");
      })).toEqual([`resolve ${MAIN}`]);
    } finally {
      worker.ctx = ctx;
    }
  });

  it("fails loudly where a run request's files change in place", async () => {
    // A later Vitest that kept one `ctx` for a reused worker's next file would look so.
    const own = e.OWN.getByName("one");
    expect(await own.ping()).toBe("pong");
    const files = worker.ctx.files;
    worker.ctx.files = [...files, { filepath: "/another.test.ts" }];
    try {
      expect(await own.ping().then(() => "answered", (error: unknown) => String(error)))
        .toMatch(/changed its files in place/);
    } finally {
      worker.ctx.files = files;
    }
    expect(await own.ping()).toBe("pong");
  });

  it("fails loudly where a run request's files are not Vitest's file entries", async () => {
    // A Vitest whose `files` held bare paths would make every entry read the same.
    const own = e.OWN.getByName("one");
    expect(await own.ping()).toBe("pong");
    const files = worker.ctx.files;
    worker.ctx.files = files.map((file) => (file as { filepath: string }).filepath);
    try {
      expect(await own.ping().then(() => "answered", (error: unknown) => String(error)))
        .toMatch(/a file entry with no filepath/);
    } finally {
      worker.ctx.files = files;
    }
    expect(await own.ping()).toBe("pong");
  });

  it("is one wrap of the transport, however often its setup file is evaluated", async () => {
    // Such a reused worker evaluates the setup files again for each file (`invalidate`).
    const transport = runner.vitestOptions.transport;
    const wrapped = transport.resolveId;
    await runner.import(new URL("../resolve-once.ts", import.meta.url).pathname,
                        { invalidate: true });
    expect(transport.resolveId).toBe(wrapped);
  });
});
