/**
 * The running test's deadline: when its own timeout ends it, on `performance`'s clock (a test
 * that fakes `Date` leaves it be). Every project's setup file (`class-check.ts`) sets it as
 * each test begins, before the test's own hooks, so it falls a little before the test's real
 * end, never after. A wait bounded by it ends first, and can say what never came, where a
 * wait with a budget of its own as long as the test's ends in a bare "Test timed out".
 */
let ends = Number.NaN;

/** Set as each test begins, and cleared as it ends (`class-check.ts`). */
export function setDeadline(at: number): void {
  ends = at;
}

/** The running test's deadline; outside a test, which has none, a loud failure. */
export function deadline(): number {
  if (Number.isNaN(ends)) {
    throw new Error("a wait runs only inside a test, whose timeout bounds it");
  }
  return ends;
}
