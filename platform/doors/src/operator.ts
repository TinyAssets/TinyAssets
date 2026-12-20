/**
 * The operator channel's consumer (d3 §G; `operator_research.md` §1.4): the operator queue's,
 * as the ring's and the erasure's are. The deploy kit puts one MAC'd message on the queue for
 * each platform act it asks for (`contract/src/operator-message.ts`, `deploy/operator.ts`), and
 * reads the answer this writes to the operator bucket (`OPERATOR_LOG`), which keeps it, and the
 * acceptance record before it, under a lock: the channel's audit log. It is permanent, and
 * shares no file with the cutover's import.
 *
 * Every gate holds before anything is written, in this order, and a message that fails one
 * is dropped loudly (acknowledged, so the queue never retries it):
 * 1. `OPERATOR_KEYRING` is set and is a ring (`parseRing`);
 * 2. the message is in its exact shape (`operatorMessage`);
 * 3. its kid is in the ring and its MAC holds under that kid's key, in constant time;
 * 4. no answer to its ask is in the bucket: once answered, a message is a replay;
 * 5. its acceptance record (`asks/<ask>.json`) is made now, by a put that only makes, and only
 *    when its `at` is within `OPERATOR_WINDOW_S` of the doors' clock; one already there must
 *    name the message's op, owner and args digest, so a redelivery goes on and a used ask
 *    is never given another meaning.
 * Then the message is answered (`answers/<ask>.json`, a put that only makes): refused
 * (`owner_erased`, as the object and the sign-in refuse it) when the directory's `o:` record
 * says the owner is erased; otherwise by its op in `OPS`, its result or its refusal, and
 * refused (`invalid`) when `OPS` takes no such op, its args are not exactly the op's
 * (`OPERATOR_OPS`), or it is not addressed as its op is (`addressed`: an op of the platform's
 * own to the platform's reserved principal, any other to an owner).
 * A refusal of the moment, or any failure, is retried by the queue, and then left in the
 * dead-letter queue the kit names when no answer comes. Every op is idempotent from the
 * owner's own state, since the queue delivers at least once: an erasure's redelivery is
 * answered by the state its first delivery left, `erasing`, or `owner_erased` once the
 * outside step wrote the directory's record.
 *
 * `canary.key` and `canary.revoke` are the platform's own probe keys (`deploy/probe-keys.ts`:
 * the canary's, H2's), minted and revoked for an owner the control record, read fresh, names
 * among its `canary` owners alone: a key reads the owner's files, a power the channel holds for
 * the platform's own test accounts and no other owner. A mint's args are the key's id and its
 * secret's hash, which the answer keeps; the secret never reaches the doors. `canary.move` is
 * the canary's full run moved onto its owner's key, for the same owners alone: the answer to
 * the key offer that no person makes for a test account (`canary-key-choice.md`); and
 * `canary.state` reads such an owner's notices' types and connections' state, and its full
 * run's refused calls, for a failed full run to name why (`bring-forward-live.md`).
 */
import {
  acceptance, acceptanceKey, acceptanceOf, addressed, answerKey, answerOf, locatedNamespaces,
  type LocatedPage, macHolds, namespacesCursor, type OperatorArgs, type OperatorMessage,
  operatorMessage, type OperatorOp, OPERATOR_OPS, OPERATOR_WINDOW_S, PLATFORM_OPS, type Refused,
} from "../../contract/src/operator-message";
import { keyed } from "../../contract/src/checks";
import { requireFresh } from "../../contract/src/control";
import { parseRing } from "../../contract/src/envelope";
import { hand } from "../../contract/src/handed";
import { HEX64 } from "../../contract/src/ids";
import type { NamespaceFound } from "../../contract/src/files";
import type {
  EraseRequest, RestoreBeginRequest, RestoreNamesRequest, RestorePinRequest,
  RestoreWipeRequest, TierRequest,
} from "../../contract/src/owner";
import { Refusal, refusalOf } from "../../contract/src/refusal";

import { admit } from "./authorize";
import { bindPlatformFor } from "./binder";
import { now } from "./config";
import { controlRead } from "./control";
import type { DoorsEnv } from "./env";
import { readOwner } from "../../contract/src/owner-record";
import { deleteKey, putKey } from "./directory";
import { revokeAll } from "./revoke";

/**
 * An op: what it does to the owner with its args, exactly `OPERATOR_OPS` names, and its result;
 * an op of the platform's own (`PLATFORM_OPS`) is given the platform's reserved principal.
 */
type Op = (env: DoorsEnv, owner: string, args: OperatorArgs) => Promise<unknown>;

/** The platform's change of `owner`'s admission: a suspension's reason, held or lifted. */
function suspension(env: DoorsEnv, owner: string, { reason }: OperatorArgs,
                    suspended: boolean): Promise<unknown> {
  const { binding, stub } = bindPlatformFor(env, owner);
  return stub.admissionSet(binding,
                           hand("admission_change", { reason: reason as string, suspended }));
}

/**
 * The platform's reach into `owner` for its probes (`canary.key`, `canary.revoke`,
 * `canary.move`, `canary.state`): refused unless the control record, read fresh, names the owner
 * a canary owner.
 */
async function canaryOwner(env: DoorsEnv, owner: string): Promise<ReturnType<
                             typeof bindPlatformFor>> {
  const read = await controlRead(env);
  requireFresh(read, "key");
  if (read.kind !== "read" || !read.control.canary.includes(owner)) {
    throw new Refusal("refused", "the platform acts on an owner's keys or runs only for an " +
                                 "owner the control record names a canary owner");
  }
  return bindPlatformFor(env, owner);
}

/**
 * A probe key for a canary owner (`canary.key`): the object's mint, the retired keys' directory
 * entries deleted, and the new key's written with the hash the probe sent. A redelivery writes
 * the same again.
 */
async function canaryKey(env: DoorsEnv, owner: string, { key_id, hash }: OperatorArgs):
    Promise<{ key_id: string; created_at: number; retired: number }> {
  const { binding, stub } = await canaryOwner(env, owner);
  if (typeof hash !== "string" || !HEX64.test(hash)) {
    throw new Refusal("invalid", "canary.key's hash is the SHA-256 of the key's secret, as hex");
  }
  const minted = await stub.probeKeyMint(binding, { key_id: key_id as string });
  for (const retired of minted.retired) {
    await deleteKey(env, retired as string);
  }
  await putKey(env, minted.key_id, { o: owner, h: hash, c: minted.created_at });
  return { key_id: minted.key_id, created_at: minted.created_at, retired: minted.retired.length };
}

/**
 * One of a canary owner's probe keys revoked now (`canary.revoke`, H2's revoke probe): the
 * object's revoke, then the key's directory entry, as the owner's `keys/revoke` does.
 */
async function canaryRevoke(env: DoorsEnv, owner: string, { key_id }: OperatorArgs):
    Promise<{ key_id: string; revoked_at_ms: number }> {
  const { binding, stub } = await canaryOwner(env, owner);
  const revoked = await stub.probeKeyRevoke(binding, { key_id: key_id as string });
  await deleteKey(env, revoked.key_id);
  return revoked;
}

/**
 * Each op the channel takes, by its owner door, whose answer is its result: the args are the
 * door's own request, which it checks.
 */
const OPS: Readonly<Record<OperatorOp, Op>> = Object.freeze({
  "owner.state": (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.ownerState(binding);
  },
  "owner.tier": async (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.tierSet(binding, hand("tier_change", args as unknown as TierRequest));
  },
  "owner.suspend": (env, owner, args) => suspension(env, owner, args, true),
  "owner.lift": (env, owner, args) => suspension(env, owner, args, false),
  "owner.admit": (env, owner) => admit(env, owner),
  // The owner's erasure, for an owner who asked by other means (it cannot sign in): its
  // object's mark and job, as its own door begins them; the erasure queue's outside step and
  // the job's wipe then run as for any erasure (`erase.ts`). Only an owner the platform
  // signed up: an erasure bars its name for good, so a mistyped one is never barred.
  "owner.erase": async (env, owner, args) => {
    if (await readOwner(env, owner) === null) {
      throw new Refusal("refused", "the platform holds no owner of that name: only an owner " +
                                   "who signed up is erased");
    }
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.erasureBegin(binding, args as unknown as EraseRequest);
  },
  // A key rotation's sweep of the owner (`deploy/operator.ts`): every blob it holds under
  // the files keyring's retiring kids, or the gateway's, brought under the active kid; each
  // answer counts what is left, so the platform asks again, never refused for a hold.
  "owner.rewrap": (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.dataKeyRewrap(binding);
  },
  "owner.reseal": (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.gatewayReseal(binding);
  },
  "canary.key": canaryKey,
  "canary.revoke": canaryRevoke,
  // The object's move onto its key of a canary owner's run that waits for that key's offer
  // alone (`probeRunMove`).
  "canary.move": async (env, owner, { run_id }) => {
    const { binding, stub } = await canaryOwner(env, owner);
    return stub.probeRunMove(binding, { run_id: run_id as string });
  },
  // A canary owner's state, read: its notices' types, its connections' and its full run's
  // (`probeState`).
  "canary.state": async (env, owner, { run_id }) => {
    const { binding, stub } = await canaryOwner(env, owner);
    return stub.probeState(binding, { run_id: run_id as string });
  },
  "restore.source": (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreSource(binding);
  },
  "restore.begin": (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreBegin(binding, args as unknown as RestoreBeginRequest);
  },
  // Once done, the fence's outside half (`owner/src/restore.ts`): the restored owner's API keys
  // out of the directory, and every OAuth grant it gave revoked, as the erasure's are.
  "restore.step": async (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    const step = await stub.restoreStep(binding);
    if (step.done) {
      for (const keyId of step.keys) {
        await deleteKey(env, keyId);
      }
      await revokeAll(env, owner);
    }
    return step;
  },
  "restore.pin": (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restorePin(binding, args as unknown as RestorePinRequest);
  },
  // The wipe ends its own call with the object's reset: the queue's redelivery answers it,
  // from the record the wipe left.
  "restore.wipe": (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreWipe(binding, args as unknown as RestoreWipeRequest);
  },
  "restore.release": (env, owner) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreRelease(binding);
  },
  "restore.names": (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreNames(binding, args as unknown as RestoreNamesRequest);
  },
  // A namespace of the owner's that its object does not adopt, held by its own, so its erasure
  // takes that one too (`deploy/offsite.ts` `recover`, when a begin finds the owner live).
  "restore.hold": (env, owner, args) => {
    const { binding, stub } = bindPlatformFor(env, owner);
    return stub.restoreHold(binding, args as unknown as RestoreBeginRequest);
  },
  // A restore when no object names a namespace (after an account's loss, `deploy/offsite.ts`
  // `recover`, or of a lost object, `deploy/deploy.ts` mode `restore`): each namespace as it is
  // found (`located`), read in the files Worker one namespace at a time (each opens a part of
  // up to a chunk).
  "restore.locate": async (env, _platform, args): Promise<LocatedPage> => {
    const found: Record<string, NamespaceFound> = {};
    for (const ns of locatedNamespaces(args)) {
      found[ns] = await located(env, ns);
    }
    return { located: found };
  },
  // A lost object's restore: the namespaces the files bucket holds, a page at a time, which it
  // locates to find its owner's.
  "restore.namespaces": (env, _platform, args) =>
    env.FILES_LOCATE.namespaces(namespacesCursor(args)),
});

/**
 * `ns` as the files Worker finds it (`FilesLocate.locate`), and, when it names an owner the
 * directory records erased, deleted whole first, its mark first (`FilesLocate.erase`), and
 * answered `erased`: no object of that owner named it, so its erasure did not reach it (an
 * owner erased between a recover cut short and its run again, or one whose object was lost),
 * and nothing ever brings it back (`docs/decisions/untangle-2026-11/r8-lost-object.md`).
 */
async function located(env: DoorsEnv, ns: string): Promise<NamespaceFound> {
  const found = await env.FILES_LOCATE.locate(ns);
  if (found === null || found === "erased" || (await readOwner(env, found.owner))?.s !== "erased") {
    return found;
  }
  await env.FILES_LOCATE.erase(ns);
  return "erased";
}

/** A put that only makes: null when the key is already there. */
const ONLY_NEW = Object.freeze({ onlyIf: Object.freeze({ etagDoesNotMatch: "*" }) });

/**
 * The message's acceptance record made, or the one there held to it: null, or why the message
 * is dropped.
 */
async function accept(env: DoorsEnv, message: OperatorMessage): Promise<string | null> {
  const key = acceptanceKey(message.ask);
  const mine = acceptanceOf(message);
  let held = await env.OPERATOR_LOG.get(key);
  if (held === null) {
    if (Math.abs(now() - message.at) > OPERATOR_WINDOW_S) {
      return `was signed more than ${OPERATOR_WINDOW_S} s from now`;
    }
    if (await env.OPERATOR_LOG.put(key, JSON.stringify(mine), ONLY_NEW) !== null) {
      return null;
    }
    // Another delivery made it first: held to it as any record there is.
    held = await env.OPERATOR_LOG.get(key);
    if (held === null) {
      throw new Error(`the acceptance record of ${message.ask} is neither made nor there`);
    }
  }
  const record = acceptance(await held.json());
  return record.op === mine.op && record.owner === mine.owner && record.digest === mine.digest
    ? null : "names another op, owner or args under an ask already accepted";
}

/** The message's outcome: refused for an erased owner or an op `OPS` lacks; else its op's. */
async function verdict(env: DoorsEnv, message: OperatorMessage):
    Promise<{ result: unknown } | { refused: Refused }> {
  const refused = (code: Refused["code"], text: string) => ({ refused: { code, message: text } });
  if ((await readOwner(env, message.owner))?.s === "erased") {
    return refused("owner_erased", "the owner is erased");
  }
  if (!Object.hasOwn(OPS, message.op)) {
    return refused("invalid", `the operator channel takes no op ${message.op}`);
  }
  const op = message.op as OperatorOp;
  if (!keyed(message.args, OPERATOR_OPS[op])) {
    return refused("invalid", `${op} takes exactly ${
      OPERATOR_OPS[op].join(", ") || "no args"}`);
  }
  if (!addressed(op, message.owner)) {
    return refused("invalid", PLATFORM_OPS.includes(op)
      ? `${op} is the platform's own: it is addressed to the platform's reserved principal`
      : `${op} is addressed to an owner, not the platform's reserved principal`);
  }
  try {
    return { result: await OPS[op](env, message.owner, message.args) };
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal === null || refusal.transient) {
      throw error;
    }
    return refused(refusal.code, refusal.message);
  }
}

/** One message through the gates, then answered: null, or why a gate dropped it. */
async function take(env: DoorsEnv, body: unknown): Promise<string | null> {
  const ring = parseRing(env.OPERATOR_KEYRING);
  if (ring === null) {
    return "finds OPERATOR_KEYRING unset or no keyring";
  }
  let message: OperatorMessage;
  try {
    message = operatorMessage(body);
  } catch {
    return "is out of shape";
  }
  if (!(await macHolds(ring, message))) {
    return "has a MAC that does not hold under its kid";
  }
  if (await env.OPERATOR_LOG.head(answerKey(message.ask)) !== null) {
    return "is answered already: a replay";
  }
  const dropped = await accept(env, message);
  if (dropped !== null) {
    return dropped;
  }
  const answer = answerOf(message, now(), await verdict(env, message));
  // A put that only makes: a delivery that answered first keeps its answer.
  await env.OPERATOR_LOG.put(answerKey(message.ask), `${JSON.stringify(answer)}\n`, ONLY_NEW);
  return null;
}

/** The operator queue's consumer: each message gated, then answered; a failure retried. */
export async function operatorQueue(batch: MessageBatch<unknown>, env: DoorsEnv): Promise<void> {
  for (const message of batch.messages) {
    let dropped: string | null;
    try {
      dropped = await take(env, message.body);
    } catch (error) {
      console.error("an operator message failed; the queue tries again", error);
      message.retry();
      continue;
    }
    if (dropped !== null) {
      console.error(`an operator message ${dropped}; dropped`);
    }
    message.ack();
  }
}
