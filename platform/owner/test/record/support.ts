/**
 * What the owner's recorders share (`*.record.ts`, run by `ci/record.ts`).
 */
import { until } from "../../../ci/workerd";
import { PLATFORM_CALLER } from "../../../contract/src/binding";
import { takesStop } from "../../../contract/src/doors";
import { outboxRead } from "../../../contract/src/postmaster";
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

/** How long a call runs before the recorders read its object's outbox (`answered`). */
const LOOK_MS = 50;

/**
 * `call` on `stub`'s object, the recorders playing the postmaster, as `outbox.test.ts` does:
 * while it runs past `LOOK_MS`, each message its object's outbox holds is answered
 * `unavailable` in the recorders' own words (`NOT_CARRIED`), so a door that posts
 * (`packageList`) records its post and its taking the answer, and never waits out
 * `POST_WAIT_MS`. Carrying it to another owner is the postmaster's suite's.
 */
async function answered(stub: DurableObjectStub<OwnerDO>, call: Promise<unknown>):
    Promise<unknown> {
  let settled = false;
  const done = call.finally(() => {
    settled = true;
  });
  const quiet = done.then(() => undefined, () => undefined);
  while (!settled) {
    await Promise.race([quiet, new Promise((resolve) => setTimeout(resolve, LOOK_MS))]);
    if (settled) {
      break;
    }
    const owner = stub.id.name;
    if (owner === undefined) {
      throw new Error("the recorders answer the outbox of an object named by its owner alone");
    }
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
  let value = await answered(stub, call(request));
  if (pending(value)) {
    const again = { cursor: value.next, export_id: value.export_id };
    await until(async () => !pending(value = await call(again)), `${door}'s object`);
  }
  return value;
}
