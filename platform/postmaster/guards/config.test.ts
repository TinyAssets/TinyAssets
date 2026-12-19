/**
 * The postmaster Worker's config binds the owner objects alone and serves no URL: its
 * allow-list (`rules.ts`), held by the platform's config checker (`ci/kit/config.ts`), its
 * `OWNER`, the owner Worker's `OwnerDO` by that Worker's own name as `script_name`, read from
 * the owner's config, as the doors' guard reads it (`doors/guards/config.test.ts`), and its
 * one consumer, of the queue the owner Worker rings it on (`RING`), read from the owner's
 * config, delivered at once.
 */
import { join } from "node:path";

import { configProblems, configTests } from "../../ci/kit/config";
import { PLATFORM } from "../../ci/paths";
import { type Config, readWrangler } from "../../ci/wrangler";

import { CONFIG, OBJECTS, RING } from "./rules";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The queue the owner Worker rings the postmaster on, as its config names it. */
function ringQueue(): unknown {
  const owner = readWrangler(join(PLATFORM, RING.worker))["queues"] as
    { producers: Config[] } | undefined;
  return owner?.producers.find((each) => each["binding"] === RING.producer)?.["queue"];
}

/**
 * What the kit finds in `config`, whether its namespaces are exactly `OBJECTS`, and whether it
 * consumes the ring alone, at once.
 */
function problems(config: Config): string[] {
  const found = configProblems(config, CONFIG);
  const objects = Object.entries(OBJECTS).map(([name, { worker, class_name }]) => ({
    name, class_name, script_name: readWrangler(join(PLATFORM, worker))["name"] }));
  if (!same(config["durable_objects"], { bindings: objects })) {
    found.push(`durable_objects binds exactly ${Object.entries(OBJECTS).map(([name, each]) =>
      `${name} to the ${each.worker} Worker's ${each.class_name}`).join(", ")}`);
  }
  const queues = config["queues"] as { consumers?: unknown } | undefined;
  if (typeof ringQueue() !== "string"
      || !same(queues?.consumers, [{ queue: ringQueue(), max_batch_timeout: 0 }])) {
    found.push(`queues consume exactly the ${RING.worker} Worker's ${RING.producer}, at once`);
  }
  return found;
}

/** Its one consumer, as its rules allow it, for the probes. */
const CONSUMER = Object.freeze({ queue: ringQueue(), max_batch_timeout: 0 });

/** Its one namespace, as its rules allow it, for the probes. */
const OWNER = Object.freeze({ name: "OWNER", class_name: "OwnerDO",
                              script_name: readWrangler(join(PLATFORM, "owner"))["name"] });

configTests(CONFIG, {
  problems,
  refused: ["routes", "route", "kv_namespaces", "r2_buckets", "d1_databases", "services",
            "vars", "secrets", "ai", "workflows", "worker_loaders", "migrations",
            "limits", "dispatch_namespaces", "tail_consumers", "unsafe", "env"],
  probes: [
    ["a workers.dev URL", { workers_dev: true }],
    ["a preview URL", { preview_urls: true }],
    ["ctx.exports on", { compatibility_flags: [] }],
    ["an extra flag", { compatibility_flags: ["disable_ctx_exports", "nodejs_compat"] }],
    ["the owner class by another Worker's name", { durable_objects: { bindings: [
      { ...OWNER, script_name: "other" }] } }],
    ["a second namespace", { durable_objects: { bindings: [
      OWNER, { name: "SLOTS", class_name: "SandboxSlots", script_name: "other" }] } }],
    ["a class of its own", { durable_objects: { bindings: [
      OWNER, { name: "OUTBOX", class_name: "Outbox" }] } }],
    ["no namespace", { durable_objects: { bindings: [] } }],
    ["a key wrangler adds later", { agent_memory: [] }],
    ["no consumer", { queues: { consumers: [] } }],
    ["no queues", { queues: undefined }],
    ["a producer", { queues: { consumers: [CONSUMER],
                               producers: [{ binding: "OUT", queue: "out" }] } }],
    ["another queue's consumer", { queues: { consumers: [{ ...CONSUMER, queue: "other" }] } }],
    ["a second consumer", { queues: { consumers: [CONSUMER, { queue: "other" }] } }],
    ["a batched ring", { queues: { consumers: [{ ...CONSUMER, max_batch_timeout: 5 }] } }],
  ],
});
