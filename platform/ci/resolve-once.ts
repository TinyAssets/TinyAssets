/**
 * Every workerd project's setup file (`project.ts` adds it, after the class check): each module
 * id the pool's module runner resolves is resolved once in each run request, so a call into a
 * test Worker's own Durable Object never waits on Vitest's main Node process.
 *
 * The Workers pool (`@cloudflare/vitest-plugin`) reaches a test Worker's own objects through a
 * wrapper that imports the Worker's main module again at every call, and Vitest's module runner
 * resolves every import over RPC to its Node process, an evaluated module too (only the fetch
 * that follows is answered in the isolate). So each stub call, `runInDurableObject` and
 * `runDurableObjectAlarm` waited on Node: stopping that process held a sandbox test to its
 * timeout, the timer on time (`docs/decisions/untangle-2026-11/workerd-node-wait.md`).
 *
 * A resolution is kept for the run request it was asked in (Vitest's `ctx`, one a test file),
 * the span Vitest keeps its own warm modules for: it invalidates modules only as a request
 * begins, so a module, and what an import names, changes for the isolate only then. A worker
 * Vitest reuses for the next file (`isolate: false`) keeps one module runner and evaluates its
 * setup files again, so the transport is wrapped once. These are the pinned Vitest's fields
 * (`deps.ts` refuses another install); where they are not, this fails loudly rather than leave
 * the wait in place.
 */

type Resolve = (id: string, importer?: string) => Promise<unknown>;

interface Transport {
  resolveId?: Resolve;
}

const vitest = globalThis as {
  __vitest_mocker__?: { moduleRunner?: { vitestOptions?: { transport?: Transport } } };
  __vitest_worker__?: { ctx?: object };
};

/** The run request the worker is in now; it throws where Vitest's worker state has none. */
function request(): object {
  const ctx = vitest.__vitest_worker__?.ctx;
  if (ctx === undefined) {
    throw new Error("the workerd pool's worker state has no ctx, so a module resolution cannot " +
                    "be kept to the run request Vitest invalidates by: find this Vitest's run " +
                    "request, and keep resolutions to it");
  }
  return ctx;
}

const transport = vitest.__vitest_mocker__?.moduleRunner?.vitestOptions?.transport;
if (transport === undefined || typeof transport.resolveId !== "function") {
  throw new Error("the workerd pool's module runner has no vitestOptions.transport.resolveId, " +
                  "so a call into a test Worker's own object would wait on Vitest's Node side: " +
                  "find where this Vitest resolves an import, and resolve it once there");
}
request();

const WRAPPED = Symbol.for("tinyassets.resolve-once");
if (!(WRAPPED in transport)) {
  const ask = transport.resolveId.bind(transport);
  let asked = request();
  let resolved = new Map<string, Promise<unknown>>();
  transport.resolveId = (id, importer) => {
    const now = request();
    if (now !== asked) {
      asked = now;
      resolved = new Map();
    }
    const key = `${importer ?? ""}\n${id}`;
    let answer = resolved.get(key);
    if (answer === undefined) {
      answer = ask(id, importer);
      resolved.set(key, answer);
    }
    return answer;
  };
  Object.defineProperty(transport, WRAPPED, { value: true });
}
