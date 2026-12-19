/**
 * The doors Worker's config allow-list (research §13), checked by the platform's guard kit
 * (`ci/kit/config.ts`); what it checks against the other Workers' configs and sources is
 * `config.test.ts`'s. It names each binding and each Worker the doors reach, and the values
 * that are themselves a security statement; a queue's, bucket's or namespace's own name is the
 * config's alone.
 *
 * - `OWNER` (`OBJECTS`): the owner Worker's `OwnerDO` namespace, by the owner Worker's own
 *   name as `script_name`, which must be its own SQLite class. The binder is the trust root
 *   and reaches every owner's object by name; only `src/binder.ts` names it.
 * - `GATEWAY`, `EGRESS`, `FILES` and `FILES_LOCATE` (`SERVICES`): one entrypoint each of the
 *   gateway and files Workers, each serving exactly what is listed, so the doors make no model
 *   call, hold no keyring and read no chunk, generation or key: of a generation,
 *   only the owner its header names (`locate`, the operator channel's `restore.locate`).
 * - `OAUTH_KV`, `DIRECTORY` and `CONTROL`: three KV namespaces, distinct, with placeholder ids
 *   (`not-provisioned-…`), so the checked-in config cannot deploy: the kit writes the ids.
 * - Four vars, each as checked in its inert value: `DCR_ENABLED` `"false"`; `OWNER_ISSUER`
 *   and `UPSTREAM` unset (`not-configured`), so every sign-in fails loudly until the deploy
 *   kit fills both from the issuer's live discovery (`deploy/deploy.ts`); and
 *   `FOREIGN_ISSUERS` empty (`[]`) until a provider's issuer is listed, so any other
 *   issuer is refused, never taken for a new owner.
 * - Four secrets, declared by name (`secrets.required`, which binds nothing):
 *   `ROUTING_KEYRING`, the routing keyring sandbox tokens are MAC'd under, the owner Worker's
 *   too (`SHARED_SECRETS`); `WORKOS_API_KEY`, the upstream's client secret;
 *   `E2B_WEBHOOK_SECRET`, E2B's lifecycle webhook's signature secret; and
 *   `OPERATOR_KEYRING`, the ring the operator channel's messages are MAC'd under.
 * - No `ratelimits`: no number of ours bounds any caller (the founder's rule); Cloudflare's
 *   own DDoS protection is in front of every Worker.
 * - `ASSETS`: the owner app's files (`app/`), Workers Static Assets, the Worker first on every
 *   request, so only `src/pages.ts`'s named pages and files are served, each with its
 *   headers; no HTML handling or not-found page of the assets' own.
 * - The consumer of every queue the platform's Workers produce onto, and of no other: the
 *   sandbox line's ring (`src/ring.ts`), which turns `{owner}` into that owner's
 *   `sandboxRung` and nothing else, the erasure queue, the operator channel's and the import
 *   window's.
 * - The operator channel (`src/operator.ts`, `OPERATOR_CHANNEL`), permanent: the operator
 *   queue's producer (`OPERATOR`) and the operator bucket (`OPERATOR_LOG`), where its
 *   acceptance records and answers are kept. The kit sends to the queue over the Queues API;
 *   no doors source sends on `OPERATOR` yet. The binding is the queue's name's one home
 *   (`QUEUES.OPERATOR`, which the entry dispatches by and the kit sends to), what the kit
 *   makes the queue from, and what makes the doors' consumer of it one of a queue the
 *   platform's Workers produce onto.
 * - The cutover's import window (`src/import/`), deleted at the cutover with
 *   `platform/import/` and named here as its bindings alone (`IMPORT_WINDOW`): the import
 *   queue's producer (`IMPORTS`, the consumer's own continuation) and the staging bucket
 *   (`IMPORT_STAGING`), which no other Worker binds.
 * - No routes, custom domain, workers.dev or preview URL, no environment, no migration
 *   (the doors define no Durable Object class).
 * - `triggers`: the canary's clock (`src/canary-clock.ts`), whose schedule is the config's.
 * - `version_metadata` (`CF_VERSION_METADATA`): the serving version, which every answer names
 *   (`src/index.ts`).
 * - Flags carrying `disable_ctx_exports` (no way to the Worker's own namespaces) and
 *   `global_fetch_strictly_public`, which Client ID Metadata Documents require: the provider
 *   fetches each client's metadata URL, the flag keeps that fetch off same-zone routing (its
 *   SSRF protection), and without it the provider neither fetches nor advertises CIMD (OP
 *   docs/authorization-server.md:62-68). The config's others (`nodejs_compat`,
 *   `enable_request_signal`) are its own.
 */
import type { ConfigRules } from "../../ci/kit/config";
import type { Exemption } from "../../ci/kit/module-state";
import type { Owed } from "../../ci/kit/owed";

/**
 * The import window's bindings (`src/import/`), each named once here: deleted at the
 * cutover with `platform/import/`, as the cutover's manifest names them (`platform/cutover.json`).
 */
export const IMPORT_WINDOW = Object.freeze({ bucket: "IMPORT_STAGING", producer: "IMPORTS" });

/** The operator channel's bindings (`src/operator.ts`), each named once here. */
export const OPERATOR_CHANNEL = Object.freeze({ bucket: "OPERATOR_LOG", producer: "OPERATOR" });

/**
 * The secrets the doors share with another Worker, by its folder: the routing keyring, the
 * owner's.
 */
export const SHARED_SECRETS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  owner: Object.freeze(["ROUTING_KEYRING"]) });

/** The other Workers' namespaces the doors bind, by binding: each Worker's folder and class. */
export const OBJECTS = Object.freeze({
  OWNER: Object.freeze({ worker: "owner", class_name: "OwnerDO" }) });

/**
 * The doors' service bindings, in order, by binding: each Worker's folder, the one entrypoint
 * bound, which extends `WorkerEntrypoint` itself (RPC serves inherited methods too), and
 * exactly the members it serves.
 */
export const SERVICES = Object.freeze({
  GATEWAY: Object.freeze({ worker: "gateway", entrypoint: "ConnectGateway",
                           serves: Object.freeze(["exchange", "seal", "sealDoorbell", "verify",
                                                  "verifyDoorbell"]) }),
  EGRESS: Object.freeze({ worker: "gateway", entrypoint: "EgressGateway",
                          serves: Object.freeze(["forward"]) }),
  FILES: Object.freeze({ worker: "files", entrypoint: "FilesUpload",
                         serves: Object.freeze(["putChunks"]) }),
  FILES_LOCATE: Object.freeze({ worker: "files", entrypoint: "FilesLocate",
                                serves: Object.freeze(["erase", "locate", "namespaces"]) }),
});

export const CONFIG: ConfigRules = Object.freeze({
  worker: "doors",
  main: "src/index.ts",
  keys: Object.freeze(["$schema", "name", "main", "compatibility_date", "compatibility_flags",
                       "workers_dev", "preview_urls", "vars", "durable_objects", "services",
                       "kv_namespaces", "secrets", "queues", "assets", "r2_buckets",
                       "triggers", "version_metadata"]),
  flags: Object.freeze({ carries: Object.freeze(["disable_ctx_exports",
                                                 "global_fetch_strictly_public"]) }),
  secrets: Object.freeze([...SHARED_SECRETS["owner"]!, "WORKOS_API_KEY", "E2B_WEBHOOK_SECRET",
                          "OPERATOR_KEYRING"]),
  vars: Object.freeze({ DCR_ENABLED: ["false"], OWNER_ISSUER: ["not-configured"],
                        FOREIGN_ISSUERS: ["[]"], UPSTREAM: ["not-configured"] }),
  kv: Object.freeze(["OAUTH_KV", "DIRECTORY", "CONTROL"]),
  buckets: Object.freeze([IMPORT_WINDOW.bucket, OPERATOR_CHANNEL.bucket]),
  queues: Object.freeze({ producers: Object.freeze([IMPORT_WINDOW.producer,
                                                    OPERATOR_CHANNEL.producer]),
                          consumes: true }),
  exact: Object.freeze({
    assets: { directory: "./app", binding: "ASSETS", run_worker_first: true,
              html_handling: "none", not_found_handling: "none" },
    version_metadata: { binding: "CF_VERSION_METADATA" },
  }),
});

/** What the doors still owe the platform's guards (`ci/kit/owed.ts`). Nothing, now. */
export const OWED: readonly Owed[] = Object.freeze([]);

/**
 * The doors' module state, each by design (`ci/kit/module-state.ts`): the isolate's keeper of
 * the control record (`src/control.ts` `KEEPER`), whose memory is the copy last served, the
 * platform's one record and no owner's, which the doors serve when KV can't be read. Safe to
 * lose: a fresh isolate finds the location's copy in its cache, and KV holds the record.
 */
export const MODULE_STATE: readonly Exemption[] = Object.freeze([
  Object.freeze({ file: "doors/src/control.ts", symbol: "KEEPER",
                  reason: "the isolate's last good copy of the control record, held in its " +
                    "keeper" }),
]);
