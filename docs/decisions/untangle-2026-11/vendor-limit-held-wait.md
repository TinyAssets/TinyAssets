# vendor-limit-held-wait as built (2026-12-19)

`untangle/vendor-limit-held-wait`: `vendor-limit-move-2.md`'s owed turn. A schedule's run
written waiting is decided at its turn by the rule its fire is decided by, so it never starts on
a source at its vendor's limit before the reset.

## Research (main c475aa79c, 2026-12-19)

- **The code.** A fire whose run another place would take, but has no room for now, writes the
  run waiting (`#pick`'s `roomless` comes before any source at its limit). At its turn the lane
  admits it again, and `admit` placed it by `choose` alone: with that place gone meanwhile, the
  plan at its limit took it before the reset, and could be refused again. `Runs.held`, the
  fire's rule, was never asked. A cron's waiting run is by design the one catch-up of the fires
  that come while it waits (`caughtUp`); a one-off's row is gone with its fire (`claim`).
- **Market leaders** (read 2026-12-19). BullMQ keeps a rate-limited job waiting, "without being
  marked as failed", until the limit goes (docs.bullmq.io/guide/rate-limiting). Temporal takes a
  missed action late by default, "unless over one year late" (docs.temporal.io/schedule), and a
  Kubernetes CronJob with no `startingDeadlineSeconds` has no deadline
  (kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/). So a job already queued waits
  for the limit and runs late; skipping is for an occurrence not yet made (the fire).
- **The notice's words** (Fact 17, found here and in review). The store cut every notice's
  text to `NOTICE_DETAIL` (1,024 characters) silently (`notices.ts` `cut`), so a long subject
  lost the holding notice's closing sentences with nothing to say so. Its callers read a notice
  in two ways: the app and the `noticeList` door show it whole, and the store finds a state's or
  a limit's notice by its subject's first characters (`state`, `outdated`, `limitNotice`), an
  event's by its whole cut text (`#keyed`), a sandbox's by its client's id (`forgetSandbox`).
  The widest subject is not one engine's: it is derived from what bounds each part. An agent's
  id is bounded by `AGENT_ID`, an outside client's by `HEX64`, an engine's by `SOURCE_ID`, its
  name is each served record's own `display_name`, the credential's words are the longer of
  the two, and an engine no record serves any more is named by its id twice. At that width, in
  a client's sandbox, the holding words overflowed `NOTICE_DETAIL` and the store cut their
  closing sentences. The derived test (decision 4) is the check, not a count here. The name's
  width is the served records' own names, not the bound a record's text may reach
  (`sources/src/check.ts` `TEXT_MAX`): at that bound the words would not fit, and the test fails
  when such a record is added, so nothing is cut unseen.

Researched in `ta-work/untangle/vendor-limit-held-wait.research.md`.

## Decided

1. **One rule, `Runs.#vendorHeld`.** `held`'s decision moves into one private method: the place
   rule's pick (`#pick`), the limits on its source (`#atLimit`, `limitsOn`), held where any
   stands; a run that repeats (a cron's) also with no reset stated, one that does not only to a
   stated reset. Held, its schedule, where one stands, keeps `VENDOR_HELD` and the notice is told
   again (`#letGo`). The fire (`held`) and a schedule's waiting run's turn (`admit`) both call
   it, in their own admission unit; there is no second copy of the check.
   - **The fire** keeps #6096's outcomes: a cron claimed with no run, a one-off moved to the
     reset, a one-off with none stated fired where the rule places it.
   - **The turn** (a waiting run, initiator `schedule`, not the owner's move): held, the run
     stays waiting, `held = 'place'`, code `place_waiting`, its input kept. It repeats where a
     standing cron's row names it its `last_run` (a one-off's row is gone with its fire; a cron
     cancelled since fires nothing again). So with a reset stated it starts at the reset; with
     none, a cron's waits until a run is served on the refused source, as its fires do, and a
     one-off's starts where the rule places it (#6096's contract: it cannot wait for a reset no
     one stated). Any change of what could place it rings it meanwhile, and the owner's "Move
     to…" places it once (`waitsForPlace`, ADR-040 decision 2).
2. **The rings.** Every end of a limit (`#end`) rings the runs held for a place
   (`placeHeldRung`): a limit's end is a change of what could place a run, so a run served on
   the source, a revoke, the fence or the ceiling rings a held run. The passed-reset sweep is
   one method, `resetsPassed`, called at each settle (`#standing`) and at each pass of the runs
   lane, in its first unit; the lane's `next` wakes at each reset ahead (`#atLimit`, the one
   read of the table) of an agent with a schedule's run held for a place. So the run starts at
   the reset with no other write.
3. **The owner told** as the fire tells them: a cron's schedule keeps `VENDOR_HELD`, the
   holding notice is told again with the reset beside it, and the run's code `place_waiting`
   reads in the app "your notices say what it waits for".
4. **The words, and a cut never silent.**
   - The holding notice says what a waiting run does, what holds first and detail last:
     "Where none can, a schedule's fire starts no run before the reset: a repeating one next
     fires after it, a waiting run of it starts at it. With none stated, a repeating schedule
     waits for a run served on it; only a one-off's run and a run someone waits on go to it,
     the latter also a week after the refusal whatever the reset. Runs started before then, or
     waiting ones no schedule started, may be refused again." Shortened in words, not meaning,
     to fit the widest subject: the test computes the longest notice (1,003 characters at this
     head), so no figure here is the check.
   - That widest is derived, not picked: `place-rule.test.ts` "is told whole, never cut" builds
     every notice `vendorNotice` tells (exported for it, a pure function) for the agent's and
     an engine's ids at their grammars' widest, a client's id, every served record on each
     credential and an engine no record serves, and holds the longest within `NOTICE_DETAIL`.
     A record, grammar or rewording that breaks the fit fails there.
   - The store's cut says it cut: past `NOTICE_DETAIL` a text keeps its first characters and
     ends in `CUT_SHORT` ("… (cut short)"), within `NOTICE_DETAIL` in all, the same for `said`.
     A subject is matched by its first characters before that marker's room, so a cut notice
     is still found by its subject. Every notice's words put the subject and what holds first,
     so a cut loses only detail.
5. **Rejected.**
   - *Ending the waiting run with a told code* (`refuseWaiting`). It loses a one-off its fire
     would have moved to the reset, drops the catch-up `caughtUp` keeps, and shows a failure for
     a limit that lifts in hours; BullMQ keeps such a job waiting.
   - *A held kind or code of its own* (`held = 'limit'`, `vendor_held`). Migration 56 to widen
     the runs table's CHECK, app words and a ring of its own, where `place` already means
     "until what could place it changes" and a limit's end is such a change.
   - *Waking only at `#end`.* A reset passes with no write, so nothing would ring until some
     settle swept it.
   - `vendor-limit-move-2.md` decision 1's two rejected shapes stay rejected for the fire. The
     turn is decided inside its own admission unit, as `choose` is, so no source changes between
     the decision and the placing.
6. **Against the Direction.** Direction 2: the rule reads `vendor_limits` rows, nothing
   engine-specific. Direction 4: the strongest acceptable source still ranks first. Direction 8:
   the lane's own alarm carries the reset. Fact 8: the run is never dropped or failed for a
   limit that lifts; it waits, told; and no notice is cut without saying so. Fact 15: only the
   stated reset, a run served there, or the end of what it was the limit of releases it; and a
   run whose schedule no longer repeats is decided as a one-off (a cron cancelled while its
   run waits with no reset stated: at its turn it starts where the rule places it, as a
   one-off's fire would, `admit`'s `repeats`). ADR-034 decision 7 now holds for a scheduled run
   already waiting.

## What the recorders show

Nothing: no recorder drives a vendor's limit, a schedule or a waiting run, and no door, method
or migration changes.

## Untangle

Found and fixed: the turn of a schedule's waiting run placed by `choose` alone, a second
decider beside the fire's rule (one method, `#vendorHeld`, both call); a passed reset ended only
at a settle (one sweep, `resetsPassed`, at each settle and each pass); a limit's end ringing
nothing, which nothing needed while a limited source was always taken last (`#end` rings);
`choose`'s and `held`'s copies of one long `Pick` of the admission (one type, `Placing`); the
holding notice cut by the store for long subjects, and every notice's cut silent (Fact 17,
decision 4: `CUT_SHORT`); a worst case picked by hand where it can be derived (decision 4).
Left: none. One export is for a test: `vendorNotice`, a pure function, so the widest notice is
built by the code that tells it. The diff adds no shim, alias, copied value, one-caller
parameter or optional binding.

## Owed

None. The live check of a schedule meeting a vendor's limit is `vendor-limit-move-2.md`'s.
