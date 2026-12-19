/**
 * The postmaster Worker (`platform/postmaster`; ADR-032 decision 2, `postmaster.md`,
 * `postmaster-worker.md`, `package-directory-2.md`): the one carrier of traffic between
 * owners, and, beside the doors' binder, the one source that names an owner's object (the
 * binder guard, `doors/guards/binder.test.ts`). It binds only the owner objects' namespace,
 * serves no URL, and no Worker binds it: its one way in is its queue, the owner objects' ring.
 *
 * A ring is `{owner}`, the sender's object's own name (`owner/src/outbox.ts` `boundRing`),
 * and grants nothing: the postmaster reads that owner's outbox, under its own binding (a
 * `postmaster` binding, which only it builds and only the outbox's doors take), and carries
 * each message as that owner visiting its recipient (the visitor binding,
 * `contract/src/binding.ts`, which no other Worker builds and its parser refuses for an owner
 * calling itself or the platform). It names a recipient's object only when the platform's
 * record (`contract/src/owner-record.ts`, the owner directory) holds an owner it admitted under
 * that name, so a visit makes no object, and no storage, under a name no owner holds: one
 * the platform never admitted, or erased, is refused `not_found` (`NO_OWNER`) in the same
 * words. Which doors take a visitor, and what a visitor may do there, is the recipient's own
 * steps' (`owner/doors.json`), so it carries any door of the contract that takes a binding.
 *
 * It answers the sender with the recipient's answer or refusal, unchanged (Fact 8). A carry
 * that fails with no refusal (an outage, a disconnect) is logged and answered `unavailable`
 * (`CARRY_FAILED`), that message's alone, and the rest of the outbox is carried. Only a failed
 * read of the outbox, or of an answer back, retries the ring (the queue's own): the sender
 * hands each message to one read alone (`outbox.ts`), and takes its first answer alone.
 */
import {
  handBinding, PLATFORM_CALLER, postmasterBinding, visitorBinding,
} from "../../contract/src/binding";
import { doorTable, UNBOUND_DOORS } from "../../contract/src/doors";
import {
  CARRY_FAILED, NO_OWNER, outboxRead, type PostAnswer, type Posted, refusedAnswer,
} from "../../contract/src/postmaster";
import { readOwner } from "../../contract/src/owner-record";
import { ownerMessage } from "../../contract/src/queues";
import { Refusal } from "../../contract/src/refusal";

import type { PostmasterEnv } from "./env";

/** An owner's object's doors by name, as the postmaster calls them. */
type Doors = Readonly<Record<string, (...args: unknown[]) => Promise<unknown>>>;

/** `sender`'s message, carried to its recipient's door as `sender` visiting: its answer. */
async function carried(env: PostmasterEnv, sender: string, message: Posted):
    Promise<PostAnswer> {
  try {
    const binding = handBinding("visitor", visitorBinding({ owner: message.recipient,
                                                           caller: sender, origin: null }));
    if (!doorTable().some((row) => row.door === message.door)
        || UNBOUND_DOORS.includes(message.door)) {
      throw new Refusal("invalid", "the postmaster carries an owner's bound doors alone");
    }
    if ((await readOwner(env, binding.owner))?.s !== "admitted") {
      throw new Refusal("not_found", NO_OWNER);
    }
    const doors = env.OWNER.getByName(binding.owner) as unknown as Doors;
    return { id: message.id, answer: await doors[message.door]!(binding) };
  } catch (error) {
    const refused = refusedAnswer(error);
    if (refused === null) {
      console.error(`a message to ${message.recipient}'s ${message.door} was not carried`, error);
      return { id: message.id, refused: refusedAnswer(new Refusal("unavailable", CARRY_FAILED))! };
    }
    return { id: message.id, refused };
  }
}

/** The ring of `sender`: each message its outbox holds, carried and answered back. */
async function rung(env: PostmasterEnv, sender: string): Promise<void> {
  const binding = handBinding("postmaster", postmasterBinding({
    owner: sender, caller: PLATFORM_CALLER, origin: null, postmaster: true }));
  const outbox = env.OWNER.getByName(sender);
  for (const message of outboxRead(await outbox.outboxRead(binding))) {
    await outbox.outboxAnswer(binding, await carried(env, sender, message));
  }
}

export default Object.freeze({
  /**
   * The ring queue's batch: each ring's outbox carried. A ring out of shape is dropped
   * loudly, never guessed at; one whose outbox could not be read, or answered, is retried by
   * the queue.
   */
  async queue(batch: MessageBatch<unknown>, env: PostmasterEnv): Promise<void> {
    for (const message of batch.messages) {
      let sender: string;
      try {
        ({ owner: sender } = ownerMessage(message.body));
      } catch {
        console.error("a ring is out of shape; dropped");
        message.ack();
        continue;
      }
      try {
        await rung(env, sender);
        message.ack();
      } catch (error) {
        console.error("a ring's outbox was not carried; the queue tries again", error);
        message.retry();
      }
    }
  },
});
