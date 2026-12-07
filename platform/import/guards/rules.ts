/**
 * The importer's banned names, checked by the platform's guard kit (`ci/kit/`) over its
 * TypeScript: the job's own scripts and the modules they reach.
 *
 * The importer is a job, not a Worker (untangle A1): it reads the platform's vocabulary
 * from the contract, so its expected content ids, path rules and limits are the platform's
 * own; of the owner Worker's `src` it takes the starter's package and the files plane its
 * census writes each tree through (`object.ts`), named one by one; what it may import is the
 * layer table's (`ci/kit/layers.ts`).
 * It maps each old policy to the new rules and holds what it writes to the platform's own
 * validator (`contract/src/policy-document.ts`). Its TypeScript is Node's file system and
 * SQLite: it names no child process or socket module, by import or by a load at run time
 * (`getBuiltinModule`, and Node's `process`, whose other doors to the runtime are `cli.ts`'s
 * alone), and nothing that builds code from text or reaches the Function constructor without
 * its name (`eval`, `Function`, a `constructor` read), which would also reach the global object
 * by code, past `fetch`'s rule; its one network is `fetch`, named in `stage.ts` alone
 * (`NETWORK`), which its staging and window steps are handed: the staging and files buckets
 * over R2's S3 API, the import queue and its dead-letter queue over the Queues HTTP API, and the
 * directory over the KV API, with the credentials the run is handed.
 *
 * These are names, as all the kit's checks are: deliberate code that spells none of them passes
 * unseen, a known limit (`docs/decisions/untangle-2026-11/shapes-census.md`): a split spelling
 * (`o["constr" + "uctor"]`), what `cli.ts` does with `process` or hands on of it
 * (`process.binding`), and a global object's name bound elsewhere in the same file.
 *
 * Outside this guard, as it is outside the TypeScript: the host script (`host.py`) and the
 * window's shell (`window.sh`), which make the copy, mount its images and run the job.
 */
import type { ImportRules } from "../../ci/kit/imports";

export const IMPORTS: ImportRules = Object.freeze({
  worker: "import",
  job: "import",
  called: "the importer",
  banned: Object.freeze([{
    // The global alone: the owner's files plane, which the census runs (`object.ts`), reads
    // chunks by its own `fetch`, through the chunk store it is handed, which refuses every call.
    pattern: /^fetch$/,
    global: true,
    homes: ["import/stage.ts"],
    says: "names %s: the importer's network is stage.ts's alone",
  }, {
    pattern: /^(?:WebSocket|getByName|R2Bucket|DurableObject|WorkerEntrypoint)$/,
    says: "names %s: the importer reaches no Worker",
  }, {
    // The net modules' bare names are words its data holds (a URL's scheme, a transport), so
    // anywhere else they are matched by their `node:` spelling, which the kit holds an import's
    // bare spelling to.
    pattern: /^(?:node:)?child_process$|^node:(?:http|https|http2|net|tls|dgram)$/,
    says: "names %s: the importer starts no process and opens no socket of its own",
  }, {
    pattern: /^getBuiltinModule$/,
    says: "names %s: the importer loads no module by its name at run time",
  }, {
    // Its entry script reads its arguments, streams and exit code; the runtime's other doors
    // (`binding`, `dlopen`, `getBuiltinModule`) are on the same object.
    pattern: /^(?:node:)?process$/,
    homes: ["import/cli.ts"],
    says: "names %s: Node's process object is the importer's cli.ts's alone",
  }, {
    // The globals alone: an object's own member of the name (`o.eval`) is not one.
    pattern: /^(?:eval|Function)$/,
    global: true,
    says: "names %s, which builds code from text",
  }, {
    // A function's `constructor` is the Function constructor by another name, and any object's
    // is a function (`[].constructor.constructor`). A class's own `constructor` names none.
    pattern: /^constructor$/,
    says: "names %s, which reaches the Function constructor",
  }]),
});
