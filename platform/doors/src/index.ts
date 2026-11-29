/**
 * The doors Worker (ADR-032 Decision 2): the binder, our authorization server, the
 * stateless MCP door, `/api` keys, `/hooks/inbound` and the owner surface (`doors.ts`).
 * Its checked-in config is not deployable (no routes, placeholder KV ids): the deploy kit
 * (`platform/deploy/`) writes the deployed one. The upstream sign-in is the configured
 * owner issuer's (`upstream.ts` `upstreamOf`), or `UNWIRED` until the deploy configures it,
 * so a sign-in fails loudly; the source records are the bundled ones. Every answer names the
 * version that served it (`versioned`).
 */
import { QUEUES } from "../../contract/src/queue-names";

import { canaryClock } from "./canary-clock";
import { controlWatch } from "./control";
import type { DoorsEnv } from "./env";
import { serve, versioned } from "./doors";
import { ringQueue } from "./ring";
import { erasureQueue } from "./erase";
import { importQueue } from "./import";
import { operatorQueue } from "./operator";
import { pagerQueue } from "./pager";
import { bundledSources } from "../../sources/src/catalog";

// workerd serves every named export of the entry as a handler or an entrypoint, so the entry
// exports its handlers and classes alone (`ci/guards/kit.test.ts`).
export default Object.freeze({
  fetch: async (request: Request, env: DoorsEnv, ctx: ExecutionContext): Promise<Response> =>
    versioned(await serve(request, env, ctx, bundledSources()), env.CF_VERSION_METADATA),
  // Five queues, each by its producer's name and to its one consumer: the sandbox line's
  // doorbell (`ring.ts`) and its pages (`pager.ts`), the erasure's outside record
  // (`erase.ts`), the operator channel (`operator.ts`) and the cutover's import window
  // (`import/`). A batch of any other queue is no one's, and fails loudly.
  queue: async (batch: MessageBatch<unknown>, env: DoorsEnv): Promise<void> => {
    switch (batch.queue) {
      case QUEUES.RING:
        return ringQueue(batch, env);
      case QUEUES.PAGES:
        return pagerQueue(batch, env);
      case QUEUES.ERASURES:
        return erasureQueue(batch, env);
      case QUEUES.OPERATOR:
        return operatorQueue(batch, env);
      case QUEUES.IMPORTS:
        return importQueue(batch, env);
    }
    throw new Error(`the doors consume no queue ${JSON.stringify(batch.queue)}`);
  },
  // The config's one schedule, the clock: the platform canary's dispatch (`canary-clock.ts`)
  // and the control record's watch (`control.ts`), each run whatever the other does, the tick
  // failing with the first that fails.
  scheduled: async (controller: ScheduledController, env: DoorsEnv): Promise<void> => {
    const ticks = await Promise.allSettled([canaryClock(env, controller.scheduledTime),
                                            controlWatch(env, controller.scheduledTime)]);
    for (const tick of ticks) {
      if (tick.status === "rejected") {
        throw tick.reason;
      }
    }
  },
});
