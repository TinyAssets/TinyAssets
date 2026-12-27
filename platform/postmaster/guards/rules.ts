/**
 * The postmaster Worker's allow-lists (ADR-032 decision 2; `postmaster-worker.md`), checked by
 * the platform's guard kit (`ci/kit/`).
 *
 * It is the one carrier of traffic between owners, so it reaches the owner objects, and reads
 * the owner directory's record of each recipient before it names one (`contract/src/
 * owner-record.ts`), and nothing else; nothing but its queue, the owner objects' ring,
 * reaches it.
 */
import type { ConfigRules } from "../../ci/kit/config";
import type { ImportRules } from "../../ci/kit/imports";

/**
 * Its config: the keys that name the Worker, its entry and its runtime, `durable_objects`,
 * exactly `OBJECTS`, one KV namespace, `DIRECTORY` (the owner directory, the doors' own, by
 * its placeholder id), and `queues`, a consumer of the owner objects' ring alone, which it
 * produces onto none of (its own guard, `config.test.ts`). Every other key wrangler's schema
 * offers is refused: each other binding kind (a service, a bucket, a var, a secret, a Worker
 * Loader), a class of its own, `routes`, environments, and any key wrangler adds later. The
 * one flag is `disable_ctx_exports`.
 */
export const CONFIG: ConfigRules = Object.freeze({
  worker: "postmaster",
  main: "src/index.ts",
  keys: Object.freeze(["$schema", "name", "main", "compatibility_date", "compatibility_flags",
                       "workers_dev", "preview_urls", "durable_objects", "kv_namespaces",
                       "queues"]),
  flags: Object.freeze({ exactly: Object.freeze(["disable_ctx_exports"]) }),
  kv: Object.freeze(["DIRECTORY"]),
  queues: Object.freeze({ producers: Object.freeze([]), consumes: true }),
});

/**
 * The one queue it consumes, by the binding the owner Worker produces onto it as: the ring,
 * delivered at once (`max_batch_timeout` 0), since an act waits on its answer.
 */
export const RING = Object.freeze({ worker: "owner", producer: "POSTMASTER" });

/**
 * Where its source names objects (the doors' binder guard, `doors/guards/binder.test.ts`):
 * its entry, the owner objects (`env.OWNER`), the one place beside the doors' binder that
 * names an owner's object: the sender's, under the postmaster binding it builds, and the
 * recipient's, under the visitor binding.
 */
export const NAMED_OBJECTS = Object.freeze({
  "postmaster/src/index.ts": Object.freeze(["env.OWNER"]),
});

/** The other Workers' namespaces it binds, by binding: each Worker's folder and class. */
export const OBJECTS = Object.freeze({
  OWNER: Object.freeze({ worker: "owner", class_name: "OwnerDO" }) });

/**
 * Its source names no other binding of the owner's world (`FILES`, `GATEWAY`, `BLOBS`,
 * `CODEMODE_VM`, `SANDBOX`), nor `storage` (it keeps nothing), nor `process`, over its whole
 * import closure; the control record it cannot bind (`CONFIG` admits the directory's
 * namespace alone). Nor does that closure hold the module of each banned name that the
 * owner's door types leave unreached (`unreached`): the gateway's and the sandbox's
 * contracts it reaches by those types alone (`env.ts` types `OWNER` by the owner's doors,
 * whose answers carry their values), so their names hold them. What it may import is the
 * layer table's (`ci/kit/layers.ts`).
 */
export const IMPORTS: ImportRules = Object.freeze({
  worker: "postmaster",
  called: "the postmaster",
  banned: Object.freeze([{
    pattern: /^(?:FILES|GATEWAY|BLOBS|CODEMODE_VM|SANDBOX|storage|process|node:process)$/,
    says: "names %s",
  }]),
  unreached: Object.freeze([
    { path: "contract/src/files.ts",
      reason: "the files Worker's contract (`FILES`, its `BLOBS` keys), which it never binds" },
    { path: "contract/src/codemode.ts",
      reason: "the codemode Worker's contract (`CODEMODE_VM`), which it never binds" },
    { path: "contract/src/migrate.ts",
      reason: "an object's tables' migrations (`storage`): it keeps nothing" },
  ]),
});
