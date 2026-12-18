# #6042 as built (2026-12-12)

`fix/sandbox-pages-hang`: two sandbox workerd tests failed in merge queues. In job 150784885011
"pages at 80% and at all of the ceiling" (`sandbox.test.ts:707`) died as a bare "Test timed out
in 5000ms"; in job 150789115023 "starts nothing when no sandbox numbers were ever read"
(`sandbox.test.ts:516`) saw two `GET /sandboxes/sbx00013` calls it never made.

## Decided

1. **A wait is bounded by the test's own timeout, on `performance`'s clock.** The sandbox's
   `seenOnce` waited 5 s inside a test whose timeout is 5 s, so a missed page could only ever
   show as the runner's bare timeout, never as the page. The shared waits (`ci/workerd.ts`
   `polled` and `until`, called from 26 files) carried the same defect as a count of tries, each
   caller guessing one (50, 400, 1500, 3000) against a class timeout it did not read.
   - `ci/deadline.ts` holds the running test's deadline, `performance.now()` plus
     `context.task.timeout`, and imports nothing of a runtime. `ci/class-check.ts`, the setup
     file every project already runs, sets it in its `beforeEach` (`setDeadline`) and clears it
     to NaN in an `afterEach`. It is conservative: setup hooks run before the file's own
     `beforeEach`, and the test's timer starts after every hook. The module is taken byte for
     byte from `fix/desktop-runner-waits` (37c534cad), so the two branches add the same file.
   - `performance`, not `Date`: tests fake `Date` (`vi.setSystemTime`) and `setTimeout`. The
     poll and the deadline wait on workerd's `scheduler.wait`, which no test fakes.
   - `polled` answers the last value it read at the deadline less one poll, so the test's own
     assertion fails with what it saw; `until` throws "timed out waiting for <what>". `tries` is
     gone: no caller needs a bound shorter than its test. Outside a test `deadline()` throws
     "a wait runs only inside a test, whose timeout bounds it".
   - The setup file and the test file share one instance of the module in the workerd pool:
     the sandbox tests pass with the shared `polled`, which throws if no deadline was set.
   - `sandbox.test.ts` uses the shared `polled` and `until`; its own copy and `testEnds` are
     deleted. `seenOnce` throws "the fake never saw <what>" with the counts it did see.
2. **The fake's `born` 404, rather than a fake per test.** A look alarm armed in one test is
   fired by the runtime after the next test's reset and calls the fake for a sandbox the reset
   forgot (job 150789115023: test :462's look backing off after an envd 401). At each reset the
   fake records its id counter as `born`; a call naming a sandbox at or below it is answered
   404, as E2B answers a sandbox it no longer holds, and is kept out of the record. A fake per
   test would need each test's owners bound to their own fake, a change to every test's setup
   for the same effect. The test "leaves no call in the next test's record from a look still
   running after it" holds it.
3. **The alarm deletion was tried and dropped.** An `afterEach` deleting each made owner's
   alarm showed no effect in its mutation check: a look already running when the test ended
   re-arms its alarm after the deletion, so the same two or three leftover looks still ran.
   604d4443f removed it; the `born` check is what keeps them out of the next test.
4. **Not proven:** that job 150784885011's 5 s stall was a leaked look. No look ran in that
   test's window, nothing else on the platform line can suppress those pages, and 14 local runs
   delivered every page within two polls. That job's file took 34.4 s against 13.6 s for the same
   commit in another job, with non-queue tests inflated too. The next such failure names the page
   the fake never saw.

## Owed

- [x] fix/desktop-runner-waits: the desktop runner's node-side waits
  (`desktop/runner/capacity.test.ts:236`'s `until` and its two inline 5 s loops,
  `device.test.ts:246`'s `until` at 10 s) use the shared deadline (`ci/deadline.ts`) instead of
  their own `Date.now()` budgets. Done (#6046).
- [x] process/budgets-remeasure: re-measure the sandbox/workerd medium budget with
  `node ci/budgets.mjs` (`ci/budgets.json` records a slowest test of 192 ms; the carry-out test
  takes about 3 s on CI). Done (#6085): `node ci/budgets.mjs` over CI run 49109885491
  re-measured every figure, sandbox/workerd 192 to 2,678 ms; the merge-group re-measure left
  is owed in `ci-timeouts.md` (`untangle/budgets-remeasure`).
