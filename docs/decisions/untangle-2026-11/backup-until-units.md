# backup-until-units as built (2026-12-19)

`untangle/backup-until-units`: another builder's finding that `Backups.run`'s `until` was
passed in two units, one caller's deadline off by a factor of 1000. Read at main 9004ffb09
(#6122).

## Research (Fact 14), in short

Each claim about our code read at that commit:

- **The comparison is in seconds.** `owner/src/backup.ts` `#sweep`, `#ship` and `#carry`
  compared `until` with `clock()`, the owner's clock in seconds (`clock.ts`). Its doc said
  `until` was in milliseconds, and so did `clock.ts`, which listed "a pass's `until`" among
  the millisecond values.
- **The nightly schedule was right.** `schedule.ts` handed every lane `clock() +
  LANE_PASS_S`, seconds, as `Lane.run`'s doc said, and every lane (`backup`, `files`,
  `connections`, `launch`, `sandbox-time`, `wakes`) compared `clock()`. `files.ts` converted
  once, `(until - clock()) * 1000`, for its delete floor and `inTime`.
- **The restore's pin was wrong.** `restore.ts` `restorePin` handed `backups.run`
  `clock() * 1000 + RESTORE_PASS_MS`, milliseconds (about 1.8e12), against a clock of about
  1.8e9 seconds. `clock() < until` held until about the year 55,000, so the pass carried the
  pin's fresh generation to its end in one call instead of for at most 30 s. The deploy kit
  asks `restore.pin` again and again, waiting `WAIT_MS` (120 s) for each answer
  (`deploy/operator.ts`, `deploy/deploy.ts` restore mode). So for an owner whose present
  state takes more than about two minutes to write (the kit's note puts the worst stream's
  under 42 minutes), the first ask failed, "the doors did not answer in 120 s", and the run
  stopped with the owner held. `restoreStep` was right (`clock() + RESTORE_PASS_MS / 1000`).
  No test saw it: a test owner's fresh generation is written within any pass.
- **The same bug, twice.** `o4b.md` found the `runs` lane comparing seconds with a
  millisecond `until`, and fixed it by a convention: one unit, every lane comparing
  `clock()`. The pin (`r5w.md`) was written later and broke the convention, because nothing
  but the convention said it. A rule every caller has to know is a hidden link.
- **The sweep of `platform/owner`.** Every other `* 1000` or `/ 1000` converts a value at a
  row's or an API's edge and compares in one unit: the erasure's grace (`erase.ts`,
  `erasure.ts`), Lifecycle's job times (`schedule.ts`, `relay.ts`), a credential's lease
  (`connections.ts`, `egress.ts`), a sync's start (`runs.ts`), the sandbox meter
  (`sandbox-time.ts`), a refusal's retry and dates. None is a deadline in the wrong unit.
  One more deadline was built by hand, right but in a shape of its own: a sandbox start's
  retry bound, `clockMs() + LANE_CALL_MS` (`sandbox.ts` `startOutcome`). `runWakes`'s
  `until = Infinity` default was read only by tests.
- **How others do it.** Go's `context.WithDeadline` takes a `time.Time` and `WithTimeout` a
  `time.Duration`, never a number (https://pkg.go.dev/context, read 2026-12-19). Rust's
  `std::time::Instant` is "opaque and useful only with `Duration`": "There is no method to
  get 'the number of seconds' from an instant"
  (https://doc.rust-lang.org/std/time/struct.Instant.html, read 2026-12-19). A deadline that
  is not a number cannot be built or compared in the wrong unit.

## What was built

- **`Deadline`** (`owner/src/clock.ts`): a class whose instant is private, made only by
  `Deadline.afterMs(ms)` and read only by `passed()` and `leftMs()`. `Lane.run(now, until)`,
  `Backups.run`, every lane's pass and `runWakes` take one. The schedule hands
  `Deadline.afterMs(LANE_PASS_S * 1000)`; the restore's step and pin each hand
  `Deadline.afterMs(RESTORE_PASS_MS)`. A lane asks `until.passed()`; the files lane's delete
  floor and its `inTime` read `until.leftMs()`. A sandbox start's retry bound is one too,
  `Deadline.afterMs(LANE_CALL_MS)`, a wait taken while it fits in `bound.leftMs()`.
- **`runWakes`** takes its `until` as a required argument, before the defaulted ones; the
  doorbell's pass hands only that, its other two being the defaults.
- **Docs**: `Backups.run`, `clock.ts` `clockMs`, `Lane.run` and `runWakes` no longer name a
  unit for `until`; `o4b.md`'s bullet is corrected to point here.

## Decisions

1. **A class, not a branded number.** A number branded `Deadline` still compares with
   `clock()` or `clockMs()` with no error, and the comparison is where `o4b.md`'s bug
   lived. With the instant private, neither the making nor the comparing can pick a unit.
   This replaces `o4b.md`'s "one unit, every lane compares `clock()`", a better design
   recorded here. Main's wrong caller no longer compiles: a number is not a `Deadline`.
2. **Milliseconds inside, and in the maker's name.** The instant is `clockMs()`, whole, as
   `clock.ts` says (never `clock() * 1000`). Callers hold budgets in both units
   (`RESTORE_PASS_MS`, `DELETE_FLOOR_MS`; `LANE_PASS_S`), so the maker names its unit and the
   schedule converts once.
3. **`now` stays seconds.** A lane's `now` is the unit its rows keep, not a deadline.
4. **`runWakes`'s `Infinity` default goes.** Only tests used it, so it was a binding for
   tests (`REVIEW.md`); they hand `passEnd()` or an already passed `Deadline.afterMs(-1000)`.
5. **The schedule's test checks behaviour.** It checked the number handed to the lane, which
   repeated the code. It now holds the clock and checks that the deadline has not passed a
   second before `LANE_PASS_S` and has passed at it. That fails on both wrong units.

## Tests

- `restore.test.ts` "carries the pin's fresh generation on for one short pass a call, ...":
  a part's put held at the files gate, the clock moved an hour on, the pin answers
  `written: false` with its generation still `writing`, and asked again it is written. Run
  on main's source it fails: `written: true` in one call.
- `restore.test.ts` "takes no piece past its call's pass: ...": a part's read held, the clock
  moved an hour on, the step answers `index`, not done, and stepping on ends `done`. It
  passes on main (`restoreStep` was right) and holds the step's bound.
- `schedule.test.ts` "gives each pass a wall-clock budget ...": decision 5.

## Mutations

Each run once on the built tree by its killer, the file put back byte for byte after:

- The pin's pass `Deadline.afterMs(RESTORE_PASS_MS * 1000)`, the old unit's factor: fails
  "carries the pin's fresh generation on for one short pass a call".
- `restoreStep`'s pass `Deadline.afterMs(RESTORE_PASS_MS * 1000)`: fails "takes no piece
  past its call's pass".
- The schedule handing `Deadline.afterMs(LANE_PASS_S)`, seconds as milliseconds: fails
  "gives each pass a wall-clock budget".
- The schedule handing `Deadline.afterMs(LANE_PASS_S * 1000 * 1000)`: fails the same.
- `passed()` comparing `clock()`, seconds, as `backup.ts` did: fails both restore tests.
- The files lane reading `until.leftMs() / 1000` against its floor: fails
  `files-upload.test.ts` "being deleted is never held; ...".
- A sandbox start's wait taken while it fits in `bound.leftMs() * 1000`: fails
  `runs.test.ts` "sends a start refused for the moment again, ...".

## Owed

- [ ] `untangle/restore-pass-wait`: tie `RESTORE_PASS_MS` (`owner/src/restore.ts`, 30 s)
  under the deploy kit's `WAIT_MS` (`deploy/operator.ts`, 120 s), which `r5r.md` relies on
  ("well inside the kit's 120 s wait") but nothing checks: one constant the kit's wait is
  held against by a guard, its `limits-audit.md` row with it.
