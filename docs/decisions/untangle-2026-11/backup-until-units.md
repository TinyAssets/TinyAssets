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
- **Found: a step's leave at the pass's end** (a peer's check of 772ddbc29, PR comment
  7869762777, verified here). `Backups.#ship` checked the deadline before each segment, then
  answered `true` after the last one landed without checking again, and its callers in
  `#carry` take `true` as leave to begin the next outside call: a burst's part puts
  (`#burst`) after the log so far, or the root (`#finish`) after the last segment. So a
  segment that landed at or past the pass's end was followed by a burst or the root put
  anyway: a pin call or a lane pass ran past its end by one more outside operation, which the
  `Lane` contract ("taking no new row once `until` has passed") and `RESTORE_PASS_MS` rule
  out. `#sweep` had the same shape, though its doc said "false when it ran out of time":
  after a page's call ended at the pass's end, settled or failed, it answered `true`, and
  `#run` went on to open tonight's generation. Before the fix, the new tests below fail at
  30,000 and 30,001 ms into a 30 s pass, and pass at 0 and 29,999 ms.
- **Found: the root put after the tail's delete** (review 6134 at 4558e31d2, Important; and
  the Codex session's PR comment 7870676635, verified here). `#finish` deletes a
  generation's tail (segments past E, which a generation whose E was fixed again after a
  crash lists) and then puts the root, with no check between: a delete that landed at the
  pass's end still had the root put, and so did one during which the owner's erasure began,
  though the root carries the key and `#carry` puts none once the lane is halted. Before the
  fix the tail cases fail at 30,000 and 30,001 ms, and the erasure cases at 0, 30,000 and
  30,001 ms.
- **Found: no clock read before tonight's generation opens** (review nit 4; the Codex
  session's comment 7870711087). `#sweep`'s exits after a page stopped `#run` opening one
  only when a sweep was made: with none owed, or a failed one's retry not yet due, it
  answered `true` without reading the clock, and `#run` opened tonight's generation past the
  pass's end.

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
- **A step's leave** (`owner/src/backup.ts`): `#ship` answers `!until.passed()` at its one
  exit that gives leave, its "nothing left" exit a `break` into it. `#finish` takes `until`
  and answers what stopped it after its tail's delete landed: `"halted"` (an erasure begun:
  no root, and `#carry` ends the lane, no retry set) or `"passed"` (the pass's end: no root,
  and `#carry` answers false, so the same generation goes on `MANIFEST_CONTINUE_S` later and
  deletes the tail its row still lists again, harmlessly), or null once the root is put.
  `#run` reads the clock once before it opens tonight's generation. `#sweep`'s exits are
  main's again (decision 7). The segment or page that landed is kept, and what follows is
  the next pass's.
- **The restore's wait, held** (`deploy/guards/operator.test.ts`): a guard reads
  `RESTORE_PASS_MS`, `LANE_HUNG_S` and `LANE_PASS_S` from the owner's sources as text (the
  kit may not import them) and holds a call's pass, a lane's pass it may join (with its last
  call's allowance) and its own last step's allowance under the kit's `WAIT_MS`: 30 + 60 +
  15 s against 120 s. `RESTORE_PASS_MS`'s doc names both callers, the wait and the guard. A
  step under way at a pass's end is not cut short, and a burst's puts carry no bound of
  their own; that is stated in the doc, not checked.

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
6. **Decided: the leave is the step's, given at its handoff.** A step whose `true` lets its
   caller begin what follows gives it only while the pass has time left, checked once in
   the step after its own outside calls, never once a caller: `#ship` has three callers in
   `#carry`, and `#sweep` two. Not in the store either (a store that refuses a call past the
   end): a burst's parts land and are recorded together, so a call may only be refused
   before an operation begins, which the step knows and the store does not. `#sweep`'s
   "hold begun" exit stays `true`: it follows only the loop's own check and a local write.
7. **Decided: the rule, once.** After each awaited outside call, before the next outside
   write, a step checks both the lane's halt and the pass's end: a halt ends the lane (the
   root carries the key), the end leaves what follows to the next pass. Swept over every
   step: `#ship` checks both before each segment, and its callers check the halt after its
   leave; `#sweep` checks both before each page; `#finish` checks both after its tail's
   delete (the one place that lacked it); a burst checks the halt before each part put, and
   the end only before it begins, as its parts are one operation (decision 6). Opening
   tonight's generation is new work but no outside call, so `#run` checks the end once
   before it, and `#sweep`'s two exits that read the clock after a page (this PR's earlier
   form) go: they stood in for that check only when a sweep was made. #6127's replacement of
   a generation begun before a migration is not new work: it is given up and begun again in
   one unit in `#carry`, before its loop, and its zero-budget tests still pass.

## Tests

- `restore.test.ts` "carries the pin's fresh generation on for one short pass a call, ...":
  a part's put held at the files gate, the clock moved an hour on, the pin answers
  `written: false` with its generation still `writing`, and asked again it is written. Run
  on main's source it fails: `written: true` in one call.
- `restore.test.ts` "takes no piece past its call's pass: ...": a part's read held, the clock
  moved an hour on, the step answers `index`, not done, and stepping on ends `done`. It
  passes on main (`restoreStep` was right) and holds the step's bound.
- `schedule.test.ts` "gives each pass a wall-clock budget ...": decision 5.
- `export.test.ts` "a pass's end, where one step hands the pass to the next", each case at 0,
  29,999, 30,000 and 30,001 ms into a 30 s pass on a held clock, moved as a call lands
  (`heldPass`, which wraps the store; every write by SQL in the object, so no door syncs
  the schedule and no alarm's pass races it): the burst begun after a segment lands (no part
  put at the end, the segment kept); the root put after the last segment lands (no root at
  the end, the generation still writing); tonight's generation opened after the sweep's last
  page lands, its answer kept or lost (none opened at the end; the sweep settled, or still
  owed and backed off). The 30,000 and 30,001 ms cases fail before the fix.
- The same block, after review 6134: the root put after its tail's delete lands (no root at
  the end, the generation writing with its retry set, then finished by the next pass); no
  root once the erasure is marked as that delete lands, at 0, 30,000 and 30,001 ms (the
  generation writing, no retry set); the same with the erasure begun at its door
  (`ownerErase`, after a `fileMkdir`) while the files gate holds the delete, as the Codex
  session reproduced it; the root after the unit that sizes a segment ends and finds
  nothing left (a stand-in for a log emptied under the pass, which no writer does today);
  and tonight's generation opened with no sweep to make, none owed or a failed one's retry
  not yet due, the clock moved on after the pass began.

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
- `#ship`'s end answering `true` again (main's): fails the burst, root and nothing-left
  cases at 30,000 and 30,001 ms (6).
- `#ship`'s "nothing left" exit answering `true` again: fails the nothing-left cases at
  30,000 and 30,001 ms (2). An earlier form of this log called it equivalent, as no outside
  call comes between the loop's check and that exit; review 6134 showed it is not: the
  wait for the unit that sizes the segment comes between, and can end past the pass.
- `#finish` without its halt check: fails the erasure cases (3) and the door's (1).
  Without its end check: fails the tail cases at 30,000 and 30,001 ms (2). `#carry`
  ignoring its answer: fails the same 2, by the retry left unset. `#carry` answering false
  on a halt: fails the erasure cases (3), by the retry set.
- `#run` opening tonight's generation without its check: fails the sweep cases at 30,000 and
  30,001 ms (4) and the no-sweep cases at the same offsets (4).
- `RESTORE_PASS_MS` raised to 60 s: fails the deploy guard (135 s against 120 s).

## Owed

None. The restore's wait, owed here before as `untangle/restore-pass-wait`, landed in this PR
(What was built); `limits-audit.md` already lists `RESTORE_PASS_MS` as a timing, which the
audit does not bound.
