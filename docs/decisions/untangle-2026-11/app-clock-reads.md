# app-clock-reads as built (2026-12-13)

On #6086's head 45ebe3404, one `npm run test:app -w doors` run gave 48 of 49. Test 41,
"after an approval the list reads itself again until its computer settles, ...", saw 34 reads
against 35 to 41, and the rerun gave 49 of 49 (#6086 review 6321853098, 2026-12-13). The test
and its range came in #5901 (48f161582), with no log.

## Research, in short

- The count is the list's reads (`fetch` of `/app/api/devices`), not clock reads. After an
  approval whose computer never comes on, the page reads the list every `SETTLE.everyMs`
  (3 s) for `devicesForMs` (120 s): reads at 3 s, 6 s, ... 120 s, 40 in all
  (`platform/doors/app/app.js` `waitAgain`, the "Pair it" action). Each read's
  `waitAgain` sets the next timer when its answer has been handled.
- Playwright 1.63's `clock.runFor` fires the timers due by its end, yields one real
  `setTimeout(0)` after each, and sets the clock to the end. It never waits for what a callback
  started (`packages/injected/src/clock.ts` at v1.63.0, `_runTo` and `_callFirstTimer`).
  The read's answer comes back through the browser and the test's Node route in real time. When
  it lands after the test's next `runFor` has begun, the next timer is due a whole step late,
  and one read is lost. The count was 40 less the reads lost to answer latency.
- `approve()` returned when "Paired" showed. That is drawn in the same task that *sends* the
  approval's read. Test 42 moved the clock straight after it, so the first settle read could
  slip the same way.
- Reproduced with each list answer held 30 ms of real time. In phase 3 only, the old test saw
  `4 reads`. With every answer held, the old tests 41 and 42 hung on "not seen yet". With the
  window shortened by one read, the old range passed (39 is inside 35 to 41).
- Others step to the next timer and let what it started finish before stepping again
  (@sinonjs/fake-timers `nextAsync`, Vitest `advanceTimersToNextTimerAsync`). Those flush
  microtasks only. A read that crosses processes has to be waited on by the page's own
  promise. Full research: the PR body.

## Decisions

- The settle tests move the page's clock only from one settle timer to the next, each read a
  timer starts handled before the clock moves on. So what the page reads in a stretch of its
  time follows from its timers alone, and the count is exact. The app is unchanged.
  - `platform/doors/test/app.e2e.mjs` `settlingPage`: `after(ms)` was one `runFor(ms)` and
    one microtask. It now runs to each due settle timer in turn (`__pending` holds each timer
    by when it is due), then waits for the promise that timer's callback returned (`__reads`).
  - A settle callback that returns no promise throws, and `runFor` rethrows it. The harness
    fails loudly rather than racing again (Fact 8).
  - `approve(name)` also waits for its pairing's row to go. The approval's read paints that,
    and its `waitAgain` runs in the same synchronous run.
- Test 41's phase 3 asserts the reads' page-clock times: exactly 3 s, 6 s, ... 120 s after the
  approval, then none. `asked()` returns each read's time. The 35-to-41 range goes, and no
  number is widened. Its loop of forty `after(3_000)` calls becomes `after(120_000)`.
- Retro-check: `settlingPage` is the only Playwright fake clock in the repo, and tests 41 to 43
  are its callers, all on the one harness. No other test counts timer fires.

## Proof

Each mutation was run once against the whole `test:app -w doors`, restored by sed, and the
tree checked clean. "Held" means each list answer held 30 ms of real time.

- E1/E2, phase 3's answers held: main's harness fails 41 with `4 reads`; this one, 49 of 49.
- E3/E4, every answer held: main's harness hangs 41 and 42 on "not seen yet"; this one, 49
  of 49.
- M1, the approval opens no window (the re-read after approval removed): 41, 42 and 43 fail.
- M2, the window ends one read early: main's harness passes 49 of 49 (39 reads is in range);
  this one fails 41 on the times.
- M3, the settle callback returns no promise: 41, 42 and 43 fail with "a settle timer's
  callback returned no promise of its read". Its first run also timed out 17 and 18; its
  second failed only 41, 42 and 43.
- M4, `approve()` without its row wait, every answer held: 41 and 42 fail.
- M5, `after()` without waiting for reads, every answer held: 41 fails on the times.

Owed: nothing for this change. One thing found and left:

- [ ] `untangle/app-signin-timeout`: in M3's run here, tests 17 ("the owner signs in to a
  subscription inside its sandbox ...") and 18 timed out waiting for the sign-in link and
  button. M3 touches only the devices settle callback, which neither test reaches, and its
  second run passed both. Find the cause, or close this if it never recurs.
