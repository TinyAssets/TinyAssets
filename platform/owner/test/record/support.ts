/**
 * What the owner's recorders share (`*.record.ts`, run by `ci/record.ts`).
 */
import { env } from "cloudflare:test";

import { until } from "../../../ci/workerd";
import { PLATFORM_CALLER } from "../../../contract/src/binding";
import { takesStop } from "../../../contract/src/doors";
import { outboxRead } from "../../../contract/src/postmaster";
import { QUEUES } from "../../../contract/src/queue-names";
import { ownerRows } from "../../src/door-steps";
import type { OwnerDO } from "../../src/owner-do";

/** An export's page whose object is not yet written: ask again by its cursor (`ownerExport`). */
function pending(value: unknown): value is { pending: true; next: string; export_id: string } {
  return typeof value === "object" && value !== null
    && (value as { pending?: unknown }).pending === true;
}

/**
 * The doors that take their caller's stop, read once: `ownerRows()` checks the whole table at
 * each read, a cost that grows with the table, and the recorders make a call for each of their
 * lines (`docs/decisions/untangle-2026-11/recorder-weight.md`).
 */
const STOPS = new Set(ownerRows().filter(takesStop).map((row) => row.door));

/** The words the recorders answer a posted message in: the postmaster's suite carries one. */
const NOT_CARRIED = "the owner's recorders carry no message: the postmaster's suite does";

/**
 * The rings the recorders have seen recorded, by owner: each recorded owner rings only by the
 * recorders' own calls, so the count read last stands until a call rings again.
 */
const RUNG = new Map<string, number>();

/**
 * `call` on `stub`'s object, the recorders playing the postmaster, as `outbox.test.ts` does:
 * once the call rings the postmaster's queue for its object's owner (the ring the suite's
 * queue fake records, `test/fake-queues.ts`), the event a post causes, each message the
 * outbox hands out is answered `unavailable` in the recorders' own words (`NOT_CARRIED`), so a
 * door that posts (`packageList`) records its post and its taking the answer, and never waits
 * out `POST_WAIT_MS`. A call that settles first is left alone. Carrying a message to another
 * owner is the postmaster's suite's.
 */
async function answered(stub: DurableObjectStub<OwnerDO>, call: () => Promise<unknown>):
    Promise<unknown> {
  const owner = stub.id.name;
  if (owner === undefined) {
    throw new Error("the recorders answer the outbox of an object named by its owner alone");
  }
  const before = RUNG.get(owner) ?? 0;
  const rings = async () => {
    const count = (await env.QUEUES_SENT.of(QUEUES.POSTMASTER, owner)).length;
    RUNG.set(owner, count);
    return count;
  };
  let settled = false;
  const done = call();
  // Handled at once, either way, so a refusal is not unhandled while the ring is waited on.
  void done.then(() => {
    settled = true;
  }, () => {
    settled = true;
  });
  await until(async () => settled || await rings() > before, "the call, or its ring");
  if (!settled) {
    const binding = { owner, caller: PLATFORM_CALLER, origin: null, postmaster: true } as never;
    for (const { id } of outboxRead(await stub.outboxRead(binding))) {
      await stub.outboxAnswer(binding, { id, refused: { code: "unavailable",
                                                        message: NOT_CARRIED } });
    }
  }
  return await done;
}

/**
 * `door` called over RPC as `binding` with `request` (and a waiting caller's stop where it takes
 * one), answered once it is written: a page
 * answered `pending` (its object not yet written, `ownerExport`) is asked again by its cursor,
 * as the door says to, until its object is there, so how far the generation had gone when it
 * was first asked never shows in a line. A message it posts is answered as `answered` says.
 */
export async function asked(stub: DurableObjectStub<OwnerDO>, door: string, binding: unknown,
                            request: unknown): Promise<unknown> {
  // A door that takes its caller's stop is handed one the caller never closes, as the doors
  // hand it a waiting caller's (`callDoor`).
  const stop = STOPS.has(door) ? [new IdentityTransformStream().readable] : [];
  const call = (body: unknown) =>
    (stub as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[door]!(
      binding, body, ...stop);
  let value = await answered(stub, () => call(request));
  if (pending(value)) {
    const again = { cursor: value.next, export_id: value.export_id };
    await until(async () => !pending(value = await call(again)), `${door}'s object`);
  }
  return value;
}
