/**
 * The owner suite's consumer of the queues the owner's object produces to, bound by config in
 * their consumers' place (`vitest.config.ts`): the erasure queue (`ERASURES`, the doors') and
 * the postmaster's ring (`POSTMASTER`, the postmaster's). It records each `{owner}` the
 * owner's object sends, by queue, and acks it. It confirms or carries nothing: a test is the
 * doors, and confirms the outside record through the object's own door
 * (`erasureOutsideDone`), or the postmaster, and reads and answers the outbox through the
 * object's own doors (`outboxRead`, `outboxAnswer`), when it chooses. A test reads what was
 * sent through `Sent`, an entrypoint bound to the test Worker alone.
 *
 * A copy of this Worker runs in each workerd process and outlives a test, so the record is
 * kept by queue and owner, and each test names a fresh owner. It is transpiled alone
 * (`ci/workers.ts` `fake()`), so it imports types only.
 */
import { WorkerEntrypoint } from "cloudflare:workers";

import type { OwnerMessage } from "../../contract/src/queues";

const sent = new Map<string, OwnerMessage[]>();

/** The record's key: a queue, then an owner. */
function key(queue: string, owner: string): string {
  return JSON.stringify([queue, owner]);
}

export default {
  async queue(batch: MessageBatch<OwnerMessage>): Promise<void> {
    for (const message of batch.messages) {
      const at = key(batch.queue, message.body.owner);
      sent.set(at, [...(sent.get(at) ?? []), message.body]);
      message.ack();
    }
  },
};

/** The test's handle on the record. */
export class Sent extends WorkerEntrypoint {
  /** Every message sent to `queue` for `owner` so far, oldest first. */
  async of(queue: string, owner: string): Promise<OwnerMessage[]> {
    return [...(sent.get(key(queue, owner)) ?? [])];
  }
}
