/**
 * The Workers pool's module resolutions kept in the isolate (`ci/resolve-once.ts`, every
 * workerd project's setup file): a call into the test Worker's own Durable Object asks
 * Vitest's Node process nothing, so a busy or stopped Node side cannot hold a test that waits
 * only on workerd. What a call asks of the Node side is read from the worker's RPC to it, as
 * the module runner reaches it (Vitest's worker state, read at each call).
 */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import type { Own } from "./own-worker";

const e = env as unknown as { readonly OWN: DurableObjectNamespace<Own> };

/** Vitest's worker state in this isolate: its `rpc` is the worker's way to the Node side. */
const worker = (globalThis as unknown as { __vitest_worker__: { rpc: object } }).__vitest_worker__;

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
    const runner = (globalThis as unknown as { __vitest_mocker__: { moduleRunner: {
      import: (id: string) => Promise<unknown> } } }).__vitest_mocker__.moduleRunner;
    const fresh = `${new URL("own-worker.ts", import.meta.url).pathname}?${crypto.randomUUID()}`;
    const asked = await askedOfNode(() => runner.import(fresh));
    expect(asked).toEqual([`resolve ${fresh}`, expect.stringMatching(/^fetch .*own-worker\.ts/)]);
  });
});
