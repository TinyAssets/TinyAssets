# #6087 as built (2026-12-13)

`untangle/sandbox-look-clock`: `ci-timeouts.md`'s owed line, that the sandbox Worker's tests of
the look hang or fail on the host's clock. Research first (Fact 14):
`/home/user/ta-work/untangle/sandbox-look-clock.research.md` on the build host. Lines below
are at 5e06ed312.

## What read the host's clock

1. **The runtime fired the looks the code armed, beside the test's own.** `#arm` arms the
   alarm at once while a slot is owed, a move is due or a row releases or renews, and a refused
   resume 480 ms on (`control.ts` `#arm`, `#needAt`, `#later`). The tests run each look by hand
   (`runDurableObjectAlarm`, which runs an alarm only if one is still scheduled), and the
   runtime ran the same alarm by the host's clock whenever it came due, at a moment the host's
   load chose. `:2144` was reproduced here (one of three runs beside 8 CPU hogs): `madeFrom`'s
   `move_after = 0` armed a look at once, and the runtime moved the sandbox before the test's
   `/age` put the client's window ten seconds off. `:1148` (read "paused" after its last look),
   `:1177` (a third give-back) and `:1207` (a second slot held) are the same race in
   `ci-timeouts`' loaded logs.
   **`:1005` is not shown to be this race.** In job 151041449215 it logged its first look's
   malformed-record line (11:07:49.21) and nothing more until its 5 s timeout; the log names no
   step past that. No look is armed before its own (its start arms the idle look a minute on),
   so no look of the runtime's runs ahead of the test's first. It passed in twelve loaded runs,
   and in three runs of its describe with `AHEAD_MS` 0 beside 8 CPU hogs, where its neighbours
   failed the race, it passed in 208 to 966 ms. Main's `:1023` ("is armed again when a look
   fails, before the edge") stalled the same way on #6072's CI (job 151126660159, to its 11 s
   timeout): one failed look logged, then nothing, before a second look that renews. Its retry
   comes due 480 ms on, so it could meet the runtime's look; but run here with `AHEAD_MS` 0 and
   its second look started at the moment the retry came due, three times, it passed in 518 to
   546 ms. Owed below.
2. **The fake E2B read the host's clock on its own.** It runs in its own isolate and stamped
   `startedAt: Date.now()` (`fake-e2b.ts:259`, `:323`, `:480`), which the Worker read against
   its own `Date.now()`: "2 s before the edge" (`sandbox.test.ts:974`) held only if the host
   ran the steps between inside 2 s.
3. **A move's carry-out was cut by the runtime's own timer.** `fetchUntil` cut each call with
   `AbortSignal.timeout` (`transport.ts:68-73`), which no test drives, so `:2048` waited the
   carry-out's whole 3 s share in every run.
4. `#pause`'s 705 ms doubling sleeps on `setTimeout` already, and no test reaches it (`busy`
   is scripted once, for a release, which pauses once): nothing to move.

## Decided

1. **The tests' clock is a fake `Date`, still, a day ahead of the host's** (`sandbox.test.ts`
   `AHEAD_MS`, installed in `beforeEach`, off in `afterEach`). The objects run in the test's
   isolate and read it, so every alarm they arm is a day past the host's clock: the runtime
   fires none in the run, every look is the test's, and time passes only as a test moves it.
2. **The fake E2B keeps the test's clock**: `/reset` hands it the test's `Date.now()`, which
   stamps every window's start (`fake.now`); `/age` moves one window as before.
3. **The Worker's deadlines run on `setTimeout`**: `fetchUntil` takes `timeout()`, which moves
   from `gateway/src/deadline.ts` to `contract/src/deadline.ts`, the gateway's three callers
   with it, so the platform has one timeout a test's fake timers drive, not two. `:2048` fakes
   `setTimeout` and advances the carry-out's share (`CARRY_OUT_MS`, as the design states it).
   A live sandbox is cut at the same deadline, with the same `TimeoutError`.
4. **Each wait for a look the runtime might take is gone**: "or the runtime ran it already",
   "whichever look takes it" and the polls for an alarm the runtime might be running read the
   alarm at once (`toBe(Date.now())`) and the record after the test's look. The pages test moves
   the day on the suite's clock. The fake's `born` 404 stays, for a look a test leaves running
   (one cut at its timeout).
5. **`budgets.json`'s `sandbox/workerd` figure is re-measured**, since this moves it: it was
   `:2048` (2,678 ms). Read by hand from this PR's CI run 49125594938 (at de0b927fd), each
   test over its runner's speed against run 49109885491's 22.6 ms reference (`budgets.mjs`'s
   `derive` refuses a read of one project), the slowest is 207 ms ("creates the authority's
   sandbox ..."), so the project's budget is the 5 s floor times the runner's speed (10,712 ms
   before), until `untangle/budgets-remeasure` rewrites the file.
   Corrected by `budgets-remeasure.md`: rewritten from three merge-group runs (72 ms, "a template
   move never moves in a start ..."), and a guard now refuses a figure read by hand.
6. **The untangle skill says what PRs do**: a PR ticks its own `tasks.md` line, adding none
   but owed lines beside or under it (this one's owed stall sits beside its ticked line), and
   `owed-in-decisions.md` is corrected to match. Retro-check: open PRs and `tasks.md` already
   add owed lines this way, so nothing else changes.

Weighed: a clock binding on the object (a test-only binding); deleting alarms after each test
(#6042 tried it: a running look re-arms); waiting for whichever look ran (the special case
decision 4 removes); a raised timeout, retry or quarantine (not fixes).

## Proof

Mutations, each run once against `sandbox/test/sandbox.test.ts` and restored by sed:

| Mutation | Result |
|---|---|
| `AHEAD_MS` 0: the tests' clock is the host's | 5 fail, unloaded (list below) |
| the fake's reset keeps the host's clock | 17 fail, "does nothing before the window" first |
| `fetchUntil` back on `AbortSignal.timeout` | `:2048` slows back to 3,091 ms, passing |

With `AHEAD_MS` 0 the runtime runs each look armed at once before the test reads it: "pauses on
release once the runner has no live job ...", "reaps an idle sandbox whose release's pause did
not land ...", "arms the look at once while a slot is owed ...", "runs a job living on a runner
speaking protocol 14 ..." and "kills no sandbox a start made in place of a gone one ...".

Under load: `npm run test:workerd -w sandbox` (the whole leg) beside 8 CPU hogs started before
it (`ci-timeouts`' `hogs.sh`), on the build host (4 cores, load average 12 to 27 from other
sessions), three runs each, alternated, the calibration as read:

| Run | Calibration | Result | `:2048` | Slowest in `sandbox.test.ts` |
|---|---|---|---|---|
| main 1 | 37.9 ms | 193 passed | 3,452 ms | 3,452 ms (`:2048`) |
| main 2 | 85.7 ms | 193 passed | 3,312 ms | 3,312 ms (`:2048`) |
| main 3 | 160.6 ms | 193 passed | 3,446 ms | 3,446 ms (`:2048`) |
| this 1 | 98.2 ms | 193 passed | 586 ms | 2,219 ms (`:464`, KV down) |
| this 2 | 154.1 ms | 193 passed | 567 ms | 1,286 ms (`:2144`) |
| this 3 | 224.1 ms | 193 passed | 440 ms | 2,052 ms (`:1113`) |

Main also ran `sandbox.test.ts` alone beside the hogs three times: `:2048` 3,723 to 3,758 ms
each, and `:2144` failed once (the move made before the `/age`). Unloaded, `:2048` went from
3,127 ms to 109 ms and the file's slowest test from 3,127 ms to 221 ms.

## Owed

- [x] ~~`sandbox.test.ts`'s look tests stall to their timeout on CI after a first look that
  logged: `:1005` (job 151041449215, 5 s) and `:1023` (job 151126660159, 11 s), each in or after
  a look that renews (`:1005`'s first look renews too, so start from after the logged line),
  not shown to be the runtime's race (What read the host's clock, 1): find what the
  renewing look waits on (`quiet-wait`, `renew-wait`, the pause, the resume, the line's hold)
  and fix it before a repeat fails `sandbox/workerd`'s budget, now its 5 s floor
  (`untangle/sandbox-stall-1005`).~~ No wait in the look is shown to hang: the logged line is a
  batch flushed at the test's end, and the reports past their timeouts (`:1023` 10.6 s, `:1005`
  0.9 s) are workerd frozen (a wait on Node under either is not shown, and none is left in an
  own object's call past its test file's first, `workerd-node-wait.md`), in windows that line
  up with the guards' template files finishing; the guards now run in their own leg, unproven,
  its proof owed in `sandbox-stall-1005.md` (#6089).
