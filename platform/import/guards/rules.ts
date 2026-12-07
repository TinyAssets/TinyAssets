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
 * SQLite: it starts no child process, opens no socket of its own and builds no code from text
 * (`eval`, `Function`, which would also reach the global object by code, past `fetch`'s rule),
 * and its one network is `fetch`, named in `stage.ts` alone (`NETWORK`), which its staging and
 * window steps are handed: the staging and files buckets over R2's S3 API, the import queue and
 * its dead-letter queue over the Queues HTTP API, and the directory over the KV API, with the
 * credentials the run is handed.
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
    pattern: /^(?:node:)?child_process$|^node:(?:http|https|http2|net|tls|dgram)$/,
    says: "names %s: the importer starts no process and opens no socket of its own",
  }, {
    // The globals alone: an object's own member of the name (`o.eval`) is not one.
    pattern: /^(?:eval|Function)$/,
    global: true,
    says: "names %s: the importer builds no code from text",
  }]),
});
