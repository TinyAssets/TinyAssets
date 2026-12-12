/**
 * What the owner's recorders share (`*.record.ts`, run by `ci/record.ts`).
 */
import { until } from "../../../ci/workerd";
import { takesStop } from "../../../contract/src/doors";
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

/**
 * `door` called over RPC as `binding` with `request` (and a waiting caller's stop where it takes
 * one), answered once it is written: a page
 * answered `pending` (its object not yet written, `ownerExport`) is asked again by its cursor,
 * as the door says to, until its object is there, so how far the generation had gone when it
 * was first asked never shows in a line.
 */
export async function asked(stub: DurableObjectStub<OwnerDO>, door: string, binding: unknown,
                            request: unknown): Promise<unknown> {
  // A door that takes its caller's stop is handed one the caller never closes, as the doors
  // hand it a waiting caller's (`callDoor`).
  const stop = STOPS.has(door) ? [new IdentityTransformStream().readable] : [];
  const call = (body: unknown) =>
    (stub as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[door]!(
      binding, body, ...stop);
  let value = await call(request);
  if (pending(value)) {
    const again = { cursor: value.next, export_id: value.export_id };
    await until(async () => !pending(value = await call(again)), `${door}'s object`, 3000);
  }
  return value;
}
