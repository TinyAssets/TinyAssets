/**
 * The sandbox line's doorbell (`sandbox/src/slots.ts`): the ring queue's consumer.
 * The sandbox Worker, which binds no `OWNER`, puts `{owner}` on the queue when a sandbox of
 * the platform frees and that owner is first in line; the binder rings that owner's object
 * by the message, one of the ring queue's batch (`sandboxRungBy`), whose runs held on the line
 * then start again through their whole admission. A ring grants nothing, so a malformed
 * message is dropped loudly, never guessed at. A ring that
 * fails is retried by the queue; one the queue gives up on is rung again by the line's own
 * back-off.
 */
import { sandboxRungBy } from "./binder";
import type { DoorsEnv } from "./env";

export async function ringQueue(batch: MessageBatch<unknown>, env: DoorsEnv): Promise<void> {
  for (const message of batch.messages) {
    try {
      if (await sandboxRungBy(env, batch, message) === null) {
        console.error("a sandbox ring is out of shape; dropped");
      }
      message.ack();
    } catch (error) {
      console.error("a sandbox ring did not reach its owner; the queue tries again", error);
      message.retry();
    }
  }
}
