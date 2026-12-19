/**
 * Every workerd project's setup file (`project.ts` adds it, after the class check): each module
 * id the pool's module runner resolves is resolved once in each run request (a test file), so
 * a call into a test Worker's own Durable Object waits on Vitest's main Node process only as
 * the first such call of its file, as a module's first load does.
 *
 * The Workers pool (`@cloudflare/vitest-plugin`) reaches a test Worker's own objects through a
 * wrapper that imports the Worker's main module again at every call, and Vitest's module runner
 * resolves every import over RPC to its Node process, an evaluated module too (only the fetch
 * that follows is answered in the isolate). So each stub call, `runInDurableObject` and
 * `runDurableObjectAlarm` waited on Node: stopping that process held a sandbox test to its
 * timeout, the timer on time (`docs/decisions/untangle-2026-11/workerd-node-wait.md`).
 *
 * A resolution is kept for the run request it was asked in (Vitest's `ctx`). That rests on
 * what Vitest 5.0.5 is seen to do, not on a contract it states: its worker invalidates modules
 * only as a request begins, so what an import names changes for the isolate only then. A
 * worker Vitest reuses for the next file (`isolate: false`) keeps one module runner and
 * evaluates its setup files again, so the transport is wrapped once; a `ctx` whose files
 * change in place, which no new request would show, fails the call. That behaviour and these
 * fields were read in Vitest `READ`, so another installed Vitest fails every workerd project at
 * setup, sending its bump here (`deps.ts` refuses only an install that is not the lockfile's);
 * a missing field fails by name too, rather than leave the wait in place or keep a resolution
 * past a change.
 */
import installed from "vitest/package.json" with { type: "json" };

/** The Vitest whose run requests and module runner this file was read against. */
const READ = "5.0.5";
if (installed.version !== READ) {
  throw new Error(`Vitest is ${installed.version}, and ci/resolve-once.ts keeps module ` +
                  `resolutions on what Vitest ${READ} was read to do: read again where this ` +
                  "Vitest invalidates modules in a run request and where its runner resolves " +
                  "(docs/decisions/untangle-2026-11/workerd-node-wait.md, Decided 1), then set " +
                  "READ");
}

type Resolve = (id: string, importer?: string) => Promise<unknown>;

interface Transport {
  resolveId?: Resolve;
}

/** A run request: Vitest's `ctx`, and the test files it was made for, as one string. */
interface RunRequest {
  readonly ctx: object;
  readonly files: string;
}

const vitest = globalThis as {
  __vitest_mocker__?: { moduleRunner?: { vitestOptions?: { transport?: Transport } } };
  __vitest_worker__?: { ctx?: { files?: unknown } };
};

/** The run request the worker is in now; it throws where Vitest's worker state has none. */
function request(): RunRequest {
  const ctx = vitest.__vitest_worker__?.ctx;
  const files = ctx?.files;
  if (ctx === undefined || !Array.isArray(files)) {
    throw new Error("the workerd pool's worker state has no ctx with its files, so a module " +
                    "resolution cannot be kept to the run request Vitest invalidates by: find " +
                    "this Vitest's run request, and keep resolutions to it");
  }
  return { ctx, files: files.map((file: unknown) => {
    const path = (file as { filepath?: unknown } | null)?.filepath;
    if (typeof path !== "string") {
      throw new Error("the workerd pool's run request has a file entry with no filepath, so a " +
                      "change to its files cannot be told: find how this Vitest names a run " +
                      "request's test files, and compare those");
    }
    return path;
  }).join("\n") };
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
    if (now.ctx !== asked.ctx) {
      asked = now;
      resolved = new Map();
    } else if (now.files !== asked.files) {
      throw new Error("Vitest's run request changed its files in place, so a new test file " +
                      "reads modules this one resolved: keep resolutions to what this Vitest " +
                      "invalidates modules by");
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
