/**
 * Every workerd project's setup file (`project.ts` adds it, after the class check): each module
 * id the pool's module runner resolves is resolved once in the isolate, so a call into a test
 * Worker's own Durable Object never waits on Vitest's main Node process.
 *
 * The Workers pool (`@cloudflare/vitest-plugin`) reaches a test Worker's own objects through a
 * wrapper that imports the Worker's main module again at every call, to see it change under
 * watch, and Vitest's module runner resolves every import over RPC to its Node process, an
 * evaluated module too (only the fetch that follows is answered in the isolate). So each stub
 * call, `runInDurableObject` and `runDurableObjectAlarm` waited on Node: stopping that process
 * held a sandbox test to its timeout, the timer on time
 * (`docs/decisions/untangle-2026-11/workerd-node-wait.md`). A run never changes a module under
 * a worker (Vitest makes a new worker instead), so one resolution per id and importer holds for
 * the isolate's life. These are the pinned Vitest's runner fields (`deps.ts` refuses another
 * install); where they are not, this fails loudly rather than leave the wait in place.
 */

type Resolve = (id: string, importer?: string) => Promise<unknown>;

interface Transport {
  resolveId?: Resolve;
}

const runner = (globalThis as { __vitest_mocker__?: { moduleRunner?: {
  vitestOptions?: { transport?: Transport } } } }).__vitest_mocker__?.moduleRunner;
const transport = runner?.vitestOptions?.transport;
if (transport === undefined || typeof transport.resolveId !== "function") {
  throw new Error("the workerd pool's module runner has no vitestOptions.transport.resolveId, " +
                  "so a call into a test Worker's own object would wait on Vitest's Node side: " +
                  "find where this Vitest resolves an import, and resolve it once there");
}

/** The transports already resolving once: a setup file runs again for each test file. */
const ONCE = Symbol.for("tinyassets.resolveOnce");
const marked = transport as Transport & { [ONCE]?: true };
if (marked[ONCE] !== true) {
  const ask = transport.resolveId.bind(transport);
  const resolved = new Map<string, Promise<unknown>>();
  transport.resolveId = (id, importer) => {
    const key = `${importer ?? ""}\n${id}`;
    let answer = resolved.get(key);
    if (answer === undefined) {
      answer = ask(id, importer);
      resolved.set(key, answer);
    }
    return answer;
  };
  marked[ONCE] = true;
}
