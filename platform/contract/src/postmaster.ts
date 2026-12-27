/**
 * What crosses between the postmaster (`platform/postmaster`; ADR-032 decision 2,
 * `docs/decisions/untangle-2026-11/postmaster.md`) and a sender's object: the messages it reads
 * from the sender's outbox and the answers it delivers back (`owner/src/outbox.ts`). The ring
 * that sends it there is the contract's `OwnerMessage` on its queue (`QUEUES.POSTMASTER`), the
 * owner its sender's object's own name; it grants nothing, since the postmaster carries only
 * what that owner's own outbox holds, each message as that owner visiting its recipient.
 */
import { keyed } from "./checks.ts";
import { CLIENT_WAIT_MS } from "./limits.ts";
import { Refusal, refusalOf } from "./refusal.ts";

/**
 * A message waiting in a sender's outbox: its id there, the owner it goes to, the door of the
 * recipient's object it calls, and that door's request (null for a door that takes none), as
 * the postmaster hands it (`doors.ts` `requestFor`).
 */
export interface Posted {
  readonly id: string;
  readonly recipient: string;
  readonly door: string;
  readonly request: object | null;
}

/**
 * A message as the postmaster reads it from an outbox: exactly its four names, or `invalid`.
 * Its request may be missing, read as none: an owner Worker from before requests sends no such
 * name, and the postmaster reads its outbox all the same (`platform.json` `forward`).
 */
export function posted(value: unknown): Posted {
  if (keyed(value, ["id", "recipient", "door"], ["request"]) && typeof value["id"] === "string"
      && typeof value["recipient"] === "string" && typeof value["door"] === "string") {
    const request = value["request"] ?? null;
    if (request === null || typeof request === "object") {
      return { id: value["id"], recipient: value["recipient"], door: value["door"], request };
    }
  }
  throw new Refusal("invalid", "an outbox's message is its id, its recipient, its door and " +
                    "its request");
}

/**
 * An outbox as the postmaster reads it (`outboxRead`): exactly `{messages}`, each a message
 * `posted` reads, or `invalid`.
 */
export function outboxRead(value: unknown): readonly Posted[] {
  if (keyed(value, ["messages"]) && Array.isArray(value["messages"])) {
    return value["messages"].map(posted);
  }
  throw new Refusal("invalid", "an outbox is its messages");
}

/**
 * The postmaster's own refusals, in the words a sender's act reads (`postmaster/src/index.ts`):
 * a visit to a name the platform holds no admitted owner under, never or no longer; and a carry
 * that failed with no refusal, that message's answer alone, the failure logged.
 */
export const NO_OWNER = "no owner the platform admitted has that name";
export const CARRY_FAILED = "the postmaster could not carry this message; ask again";

/**
 * How long a read's hand-out of a message holds (`owner/src/outbox.ts` `read`): no other read
 * hands it out again until it runs out, so a message is carried by one ring at a time; then the
 * next read takes it again, the one a ring retried for an answer back that did not land, which
 * the postmaster asks the queue for once this has run out (`postmaster/src/index.ts`). A third
 * of an act's wait on its answer (`POST_WAIT_MS`, half the shortest client wait), so a retried
 * ring answers inside that wait; a ring's carries that outlast it may carry a message twice,
 * which its answer's dedupe absorbs. In whole seconds, as the queue delays a retry.
 */
export const CARRY_LEASE_MS = CLIENT_WAIT_MS / 6;

/** A refusal as it crosses back: every field `Refusal` keeps. */
export interface RefusedAnswer {
  readonly code: string;
  readonly message: string;
  readonly retryAfterS?: number;
  readonly facts?: Readonly<Record<string, unknown>>;
}

/**
 * A message's answer, as the postmaster delivers it back: the recipient's answer, or its
 * refusal, unchanged.
 */
export type PostAnswer =
  | { readonly id: string; readonly answer: unknown }
  | { readonly id: string; readonly refused: RefusedAnswer };

/** `error` as an answer carries it back, or null where it is no refusal. */
export function refusedAnswer(error: unknown): RefusedAnswer | null {
  const refusal = refusalOf(error);
  return refusal === null ? null : {
    code: refusal.code, message: refusal.message,
    ...(refusal.retryAfterS === undefined ? {} : { retryAfterS: refusal.retryAfterS }),
    ...(refusal.facts === undefined ? {} : { facts: refusal.facts }),
  };
}

/**
 * An answer as the sender's object reads it (`outboxAnswer`): exactly `{id, answer}`, or
 * `{id, refused}` holding a refusal `refusalOf` reads, as that refusal; else `invalid`.
 */
export function postAnswer(value: unknown):
    { readonly id: string; readonly answer: unknown } | { readonly id: string;
                                                           readonly refused: Refusal } {
  if (keyed(value, ["id", "answer"]) && typeof value["id"] === "string") {
    return { id: value["id"], answer: value["answer"] };
  }
  if (keyed(value, ["id", "refused"]) && typeof value["id"] === "string") {
    const given = value["refused"];
    if (keyed(given, ["code", "message"], ["retryAfterS", "facts"])
        && typeof given["message"] === "string") {
      const refused = refusalOf(Object.assign(new Error(given["message"]),
                                              { ...given, name: "Refusal" }));
      if (refused !== null) {
        return { id: value["id"], refused };
      }
    }
  }
  throw new Refusal("invalid", "an answer is its message's id, and its answer or its refusal");
}
