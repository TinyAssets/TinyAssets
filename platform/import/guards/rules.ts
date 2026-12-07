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
 * SQLite. Of Node's own modules its closure names, in either spelling, only `buffer`, `crypto`,
 * `fs`, `os`, `path` and `sqlite`: every other is refused, so no process, socket, DNS, `vm`,
 * worker, inspector or module loader (`module`'s `createRequire`) is imported; packages are the
 * layer table's, which gives its own files none. It loads no module or native library at run
 * time (`getBuiltinModule`; SQLite's `loadExtension` and its switches, `allowExtension` and
 * `enableLoadExtension`; and Node's `process`, whose other doors to the runtime, `binding` and
 * `dlopen`, are `cli.ts`'s alone). It names nothing that builds
 * code from text or reaches the Function constructor without its name (`eval`, `Function`, a
 * `constructor` read), which would also reach the global object by code, past `fetch`'s rule.
 * Its one network is `fetch`, named in `stage.ts` alone (`NETWORK`), which its staging and
 * window steps are handed: the staging and files buckets over R2's S3 API, the import queue and
 * its dead-letter queue over the Queues HTTP API, and the directory over the KV API, with the
 * credentials the run is handed.
 *
 * These are names, as all the kit's checks are: deliberate code that spells none of them passes
 * unseen, a known limit (`docs/decisions/untangle-2026-11/shapes-census.md`): a split spelling
 * (`o["constr" + "uctor"]`), what `cli.ts` does with `process` or hands on of it
 * (`process.binding`), and a global object's name bound elsewhere in the same file. SQL's
 * `load_extension()` is text too: Node's behaviour holds it closed, not these bans (below).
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
    // The Node modules its closure imports (the owner's files plane takes `buffer`). Matched by
    // the `node:` spelling, which the kit holds an import's bare one to: bare, the names are
    // words its data holds (`check.https`, `way === "http"`).
    pattern: /^node:(?!(?:buffer|crypto|fs|os|path|sqlite)$).+$/,
    says: "names %s: of Node's own modules the importer names buffer, crypto, fs, os, path " +
          "and sqlite alone",
  }, {
    // SQLite's door to a native library is the database's `loadExtension`, named however its
    // options are built (`JSON.parse`). The switches' bans (`allowExtension`,
    // `enableLoadExtension`) do not hold SQL's `load_extension()`: options built from text
    // name neither, and SQL is text no name ban sees. Node holds it: its switches set
    // `SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION`, which opens SQLite's C call alone, so the SQL
    // function answers `not authorized`, though Node's docs say both open. The isolation test
    // pins that on the job's exact Node (the platform's `.node-version`, the image window.sh
    // pulls and the Node CI's legs run), so a bump is one line CI tests, and one that opens it
    // fails CI.
    pattern: /^(?:getBuiltinModule|allowExtension|enableLoadExtension|loadExtension)$/,
    says: "names %s: the importer loads no module or native library at run time",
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
