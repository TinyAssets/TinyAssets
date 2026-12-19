/**
 * The postmaster Worker's allow-lists (ADR-032 decision 2; `postmaster-worker.md`), checked by
 * the platform's guard kit (`ci/kit/`).
 *
 * It is the one carrier of traffic between owners, so it reaches the owner objects and
 * nothing else, and nothing but a service binding reaches it.
 */
import type { ConfigRules } from "../../ci/kit/config";
import type { ImportRules } from "../../ci/kit/imports";

/**
 * Its config: the keys that name the Worker, its entry and its runtime, and
 * `durable_objects`, exactly `OBJECTS` (its own guard, `config.test.ts`). Every other key
 * wrangler's schema offers is refused: each other binding kind (a service, a bucket, a KV
 * namespace, a var, a secret, a Worker Loader), a class of its own, `routes`, environments,
 * and any key wrangler adds later. The one flag is `disable_ctx_exports`.
 */
export const CONFIG: ConfigRules = Object.freeze({
  worker: "postmaster",
  main: "src/index.ts",
  keys: Object.freeze(["$schema", "name", "main", "compatibility_date", "compatibility_flags",
                       "workers_dev", "preview_urls", "durable_objects"]),
  flags: Object.freeze({ exactly: Object.freeze(["disable_ctx_exports"]) }),
});

/**
 * Where its source names objects (the doors' binder guard, `doors/guards/binder.test.ts`):
 * its entry, the owner objects (`this.env.OWNER`), the one place beside the doors' binder
 * that names an owner's object, under the visitor binding it builds.
 */
export const NAMED_OBJECTS = Object.freeze({
  "postmaster/src/index.ts": Object.freeze(["this.env.OWNER"]),
});

/** The other Workers' namespaces it binds, by binding: each Worker's folder and class. */
export const OBJECTS = Object.freeze({
  OWNER: Object.freeze({ worker: "owner", class_name: "OwnerDO" }) });

/**
 * Its source names no other binding of the owner's world (`FILES`, `GATEWAY`, `BLOBS`,
 * `CODEMODE_VM`, `SANDBOX`), nor `storage` (it keeps nothing), nor `process`, over its whole
 * import closure; the control record it cannot bind (`CONFIG` refuses a KV namespace). What
 * it may import is the layer table's (`ci/kit/layers.ts`).
 */
export const IMPORTS: ImportRules = Object.freeze({
  worker: "postmaster",
  called: "the postmaster",
  banned: Object.freeze([{
    pattern: /^(?:FILES|GATEWAY|BLOBS|CODEMODE_VM|SANDBOX|storage|process|node:process)$/,
    says: "names %s",
  }]),
});
