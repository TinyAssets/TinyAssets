/**
 * The outbox (ADR-032 decision 2; `postmaster.md` decision 1, `package-directory-2.md`): the
 * messages this owner's acts send another owner, and the only way one leaves the object.
 *
 * An act posts its message (`post`): its row in the outbox, one unit, then the ring, `{owner}`
 * on the postmaster's queue, the owner this object's own name (`boundRing`, from its `ctx.id`,
 * never a caller's word), which the output gate sends only once the row is durable. The
 * postmaster then reads this owner's outbox (`outboxRead`) as the sender of every message in
 * it, carries each to its recipient's door as this owner visiting, and delivers each answer
 * back (`outboxAnswer`). So a ring grants nothing: one naming this owner, from wherever it
 * came, carries this owner's own messages and no one else's.
 *
 * Rings run at once and side by side (the queue's consumers scale with its backlog), so a
 * read hands out each message under a lease, in its unit (`read`): the messages whose lease
 * has run out (or that none took yet), each leased again for `CARRY_LEASE_MS`. While a lease
 * holds, no other read hands its message out, so a message is carried by one ring at a time,
 * and K posts cost their recipients K carries, never K(K+1)/2. Once it runs out with no answer
 * back (the ring that read it failed, or its answer back did not land), the next read takes it
 * again: the postmaster retries a ring whose read or answer back failed once the lease has run
 * out (`postmaster/src/index.ts`), so the retry carries what it failed on. A read also drops
 * each row no act of this instance waits on (its act's instance ended, so no answer reaches
 * it), so such a row is neither carried nor kept. The act registers its wait in the unit that
 * writes its row, so no read finds one between.
 *
 * A message may still be carried twice: the queue delivers at least once, and a ring's carries
 * may outlast the lease. Its answer lands once: the first takes the act's waiter in this
 * instance, handing it the answer, and deletes its row; a second finds no waiter and is dropped
 * (`taken: false`). The doors carried here are reads, so a second carry changes nothing at the
 * recipient; the recipient's own dedupe of a visitor's write, on (sender, id) in that write's
 * unit, is its first sender's (`package-directory-2.md`, Owed).
 *
 * The act waits on its answer at most `POST_WAIT_MS`, a liveness bound, then deletes its row
 * whatever came of it: a message never answered fails its act loudly (`unavailable`), its own
 * or a read's that handed it out and never answered, and an answer after that finds no waiter.
 * The outbox holds at most `MAX_LIST` messages, one page of the postmaster's read; a post past
 * them is refused `busy`, after a ring, so the postmaster empties it.
 */
import { randomHex } from "../../contract/src/ids";
import { CLIENT_WAIT_MS, MAX_LIST, POST_REQUEST_BYTES } from "../../contract/src/limits";
import { CARRY_LEASE_MS, type Posted, postAnswer } from "../../contract/src/postmaster";
import type { OwnerMessage } from "../../contract/src/queues";
import { Refusal } from "../../contract/src/refusal";
import { utf8Bytes } from "../../contract/src/text";
import { clockMs, inTime } from "./clock";
import { type Call, type DoorUnits, namedOwner, type ObjectReads } from "./door";

/**
 * The longest an act waits for its message's answer: half the shortest client wait
 * (`CLIENT_WAIT_MS`), as a run door's is (`RUN_WAIT_MS`), so a call that waits its pool units
 * and then its answer still answers inside its client's wait. A liveness bound only: a message
 * the postmaster has not answered by then fails its act loudly (`unavailable`), its row
 * deleted, and an answer that comes after finds no row and is dropped. The owner's alone, so
 * it lives here: a change to `contract/src/limits.ts` moves the sandbox image's recipe.
 */
export const POST_WAIT_MS = CLIENT_WAIT_MS / 2;

/** An answer as the act waiting on it takes it: the recipient's answer, or its refusal. */
type Answered = { readonly answer: unknown } | { readonly refused: Refusal };

/**
 * The postmaster's queue bound to the owner the object `id` names: the one place the object
 * rings it, so every ring names this owner (the owner-bound guard, `sandbox-bound.test.ts`).
 */
export function boundRing(queue: Queue<OwnerMessage>, id: DurableObjectId): () => Promise<void> {
  return async () => {
    await queue.send({ owner: namedOwner(id) });
  };
}

export class Outbox {
  readonly #sql: ObjectReads["storage"]["sql"];
  readonly #door: DoorUnits["door"];
  readonly #ring: () => Promise<void>;
  /** The acts of this instance waiting on an answer, by their message's id. */
  readonly #waiting = new Map<string, (answered: Answered) => void>();

  constructor(storage: ObjectReads["storage"], door: DoorUnits["door"],
              ring: () => Promise<void>) {
    this.#sql = storage.sql;
    this.#door = door;
    this.#ring = ring;
  }

  /**
   * `door` of `recipient`'s object, called by this owner visiting, through the postmaster, with
   * `request` (none, or JSON within `POST_REQUEST_BYTES`, else `invalid`): its answer, or its
   * refusal, unchanged. Outside a unit: the post is one, the ring and the wait none, the row's
   * delete another.
   */
  async post(recipient: string, door: string, request?: object): Promise<unknown> {
    const id = randomHex(16);
    const text = request === undefined ? null : JSON.stringify(request);
    if (text !== null && utf8Bytes(text) > POST_REQUEST_BYTES) {
      throw new Refusal("invalid", `a message's request is at most ${POST_REQUEST_BYTES} ` +
                        "bytes of JSON");
    }
    // The wait is registered in the row's own unit, wrapped, so the unit hands it back unawaited.
    const { answered } = await this.#door(() => {
      if (this.#sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM outbox").one().n >= MAX_LIST) {
        return { answered: null };
      }
      this.#sql.exec("INSERT INTO outbox (id, recipient, door, request) VALUES (?, ?, ?, ?)", id,
                     recipient, door, text);
      return { answered: new Promise<Answered>((resolve) => this.#waiting.set(id, resolve)) };
    });
    const posted = answered !== null;
    try {
      await this.#ring();
      if (answered === null) {
        throw new Refusal("busy", `the outbox holds ${MAX_LIST} messages the postmaster has ` +
          "not carried yet");
      }
      const answer = await inTime(answered, POST_WAIT_MS);
      if (answer === "late") {
        throw new Refusal("unavailable", "the postmaster did not carry this message in time");
      }
      if ("refused" in answer) {
        throw answer.refused;
      }
      return answer.answer;
    } finally {
      if (posted) {
        this.#waiting.delete(id);
        await this.#door(() => this.#sql.exec("DELETE FROM outbox WHERE id = ?", id));
      }
    }
  }

  /**
   * In a unit: the messages waiting whose lease has run out (or that none took yet), in the
   * order they were posted, each leased again for `CARRY_LEASE_MS`; each row no act of this
   * instance waits on, dropped.
   */
  read(): Posted[] {
    for (const { id } of this.#sql.exec<{ id: string }>("SELECT id FROM outbox").toArray()) {
      if (!this.#waiting.has(id)) {
        this.#sql.exec("DELETE FROM outbox WHERE id = ?", id);
      }
    }
    const now = clockMs();
    const messages = this.#sql.exec<{ id: string; recipient: string; door: string;
                                      request: string | null }>(
      "SELECT id, recipient, door, request FROM outbox WHERE leased_until <= ? ORDER BY rowid",
      now).toArray().map(({ id, recipient, door, request }) => (
        { id, recipient, door, request: request === null ? null : JSON.parse(request) }));
    this.#sql.exec("UPDATE outbox SET leased_until = ? WHERE leased_until <= ?",
                   now + CARRY_LEASE_MS, now);
    return messages;
  }

  /**
   * In a unit: a message's answer, handed to the act waiting on it in this instance, whose
   * waiter it takes, so a second answer finds none; whether one took it. Its row goes either
   * way: one whose act's instance ended is carried no more.
   */
  answer(given: unknown): { taken: boolean } {
    const answered = postAnswer(given);
    this.#sql.exec("DELETE FROM outbox WHERE id = ?", answered.id);
    const waiter = this.#waiting.get(answered.id);
    this.#waiting.delete(answered.id);
    waiter?.("refused" in answered ? { refused: answered.refused }
      : { answer: answered.answer });
    return { taken: waiter !== undefined };
  }
}

/** What the outbox's doors reach. */
export interface OutboxDoorNeeds {
  readonly outbox: Outbox;
}

export const outboxDoors = Object.freeze({
  /** The postmaster's read of the messages this owner's acts sent, each waiting to be carried. */
  outboxRead(o: OutboxDoorNeeds, _call: Call<undefined, "postmaster">): { messages: Posted[] } {
    return { messages: o.outbox.read() };
  },
  /** The postmaster's delivery of a message's answer, or its refusal: whether an act took it. */
  outboxAnswer(o: OutboxDoorNeeds, { request }: Call<unknown, "postmaster">):
      { taken: boolean } {
    return o.outbox.answer(request);
  },
});
