# canary-vendor-wait as built (2026-12-08)

`untangle/canary-vendor-wait`, the research's PR order step 4 (`vendor-limit-fallbacks.research.md`
§5 and §7, and `vendor-reset-body.research.md` §4, the coordinator's, not in the repo), owed by
`vendor-limit-reset.md`. Read at main 9a1322d5c (#5966); no key, and nothing called on stage,
production or a vendor.

## Why

On stage, 2026-12-08, the deploys' full runs from 09:37Z ended `vendor_limit` (429) on the
canary owner's free OpenRouter key. Where that is the key's own account limit (50 counted
requests a day under 10 credits, or 20 a minute), it is a property of the test fixture and
says nothing of the platform: placement, the sandbox, the engine, the egress door, the gateway
and the sealed key all reached the vendor. Yet each such run read red (exit 13), the held
record kept that red a day, and an armed canary pages on the second red. The vendor states a
reset for its own limits alone (`vendor-limit-reset.md`), so a stated reset is what tells it.
The 2026-12-08 and 12-09 refusals stated none, and were most likely an upstream provider's busy
pool, not the key's account limit (`vendor-limit-reset.md` part 7: leading, not proven).

## The outcome

- **A full run that ended `vendor_limit` with a reset its vendor stated waits** (exit 0): the
  check's state is `waiting`, never `passed`, and its line reads `the full run waits, the
  answer path unproven: its vendor refused the canary owner's key; the first canary after +Ns
  (its vendor's reset, held to its record's day) runs it again (a deploy's, or the clock's once
  it dispatches): <the run's line>`. The time is the hold's end, named from the clock the line
  is written at, through `since`: the vendor's reset, or its record's day's end when that comes
  first, when the next full run is due (`land/carried-nits-1208`);
  the run's line, which keeps the vendor's reset, is the failed line's, codes, counts and times
  alone (`canary-codes-only.md`).
- **The reset** is the run's own, as its owner's probe reads it (`ProbedRun.reset`: the latest
  its vendor stated, at the gateway or by its engine, `vendor-limit-reset.md`). A run whose
  vendor stated none (an upstream pool's 429), or any other code with a reset, fails, exit 13,
  as before.
  - Reversed for an upstream pool's refusal by `canary-upstream-wait.md`
    (`vendor-limit-reset.md` part 7, its part 3): on the class the gateway reads from the
    vendor's own field (`limit=upstream`) it waits, holding nothing, until the answer path has
    been unproven a day; `unknown`, or no class, still fails.
- **Only a limit that still holds waits** (#5969's review): the reset must fall after the run
  settled, as its receipt holds it, and still be ahead when the line is written. The owner
  settles `vendor_limit` once any batch brought the refusal and keeps the latest reset, so a
  per-minute 429, a retry served and then another failure settles `vendor_limit` with a reset
  already past: that is the run's red, exit 13. Its record is no wait either (its reset is
  before it settled), so the next canary holds that red its day rather than running again. A
  reset that falls after the run settled but passes before its line is written fails too; its
  record is then held only to that reset, so the next canary runs one.
- **The held record is due at the reset.** The record is the failed run's, unchanged
  (`deploy:canary:full-run`); a wait is held while `now < reset`, within the day after its
  `at` (no record of the right shape holds the canary past a day, `canary-held-record.md`: a
  reset is bounded only by `RESET_LATEST_S`, a `Date`'s). Every canary before it, `--full`
  among them, prints the wait and starts no full run; the first after it runs one.
- **`--full` reads the record now**, and holds only that wait: a deploy still proves its own
  code's full run over a held pass or red, and over a record of the wrong shape, which it
  writes over as before.
- **A record `--full` cannot read** (#5969's review): main's `--full` never read one, so a KV
  read's failure never stopped a deploy. Under `--full` it is now taken as none: the full run
  runs, and its line ends `; its held record unread, so --full ran it as with none`, fixed
  text, loud but not blocking. Without `--full` the read's failure fails the check, exit 13, as
  before.
- **The run code is the contract's:** `VENDOR_LIMIT` moves from `owner/src/runs.ts` to
  `contract/src/run-events.ts`, beside the runner's refusal codes, so the owner settles it and
  the canary reads it from one value. The owner's behaviour is unchanged.

## Why a wait is honest, and still loud

- It never passes: the canary's rule is that a waiting check is not a pass, and its line says
  the answer path is unproven and when the vendor said its limit lifts.
- It needs the vendor's own stated reset. Nothing is inferred from timing (Fact 8).
- The trust is the run's outcome's: the reset may be the engine's, the sandbox's report, which
  could as well report a pass (`vendor-limit-reset.md` decision 1). A forged wait holds the
  canary no longer than a forged pass: a day.

## How the deploy kit and the alarm take it

- **The kit** (`deploy.ts` `canary`) stops a deploy only on a non-zero exit, and the canary's
  output is the apply job's (`stdio: "inherit"`). A wait exits 0, so the deploy goes on, and
  its `waits the full run: …` line stays in the job's log. No distinct exit code is needed:
  nothing in the kit reads a wait apart from a pass, and exit 13 stays the failure.
- **The alarm** (`alarm.ts`) acts on failed checks alone, as for every wait: a wait neither
  pages nor counts as the first red. That is the outcome wanted: no page for a fixture's limit.
  - Corrected by `alarm-wait-green.md`: reading failed checks alone, a wait also closed an
    open `platform-down` issue as recovered. Only a run whose every check passed closes it.

## Rejected

- **Passing on `vendor_limit`:** a pass would claim an answer path no run proved (Fact 8).
- **Failing every deploy until the reset (often 00:00Z):** red all day, paging once armed, for
  the test key's own limit.
- **Inferring "probably daily" from timing:** a real-looking guess where the vendor stated
  nothing (Fact 8); a run with no reset fails.
- **A distinct failing exit code:** it would still stop the deploy and page.

## Decided past the research

1. **`--full` holds a wait.** The research made the record due at the reset, but `--full`,
   which every deploy passes, read no record. Without this a deploy would spend a run the
   vendor refuses until then, and the day would never hold one run. It holds nothing else.
2. **A wait is held within its day.** A stated reset is bounded only by a `Date`'s range.
3. **`VENDOR_LIMIT` moved to the contract**, a source move in the owner with no behaviour
   change: the kit may not import the owner's code, and a literal in the canary would copy it.
4. **The fresh line names the reset from when it is written**, after the run and its probe,
   not from the run's start.
5. **A wait is a reset after the run settled** (#5969's review asked that the reset be ahead
   when the line is written). The record must say whether it waits, or a run whose reset had
   passed would fail but leave a record the next canary does not hold, and once armed the
   clock would start one every ten minutes. Its receipt's `settled` says it, with no new field.

## Problems found (untangle step 2)

- `vendor_limit` was the owner's private constant; the canary would have needed a copy.
- `--full` skipped the record's read entirely, so the hold had two entry points; now one read
  and one hold rule, `--full` deciding only which records hold.
- `heldOf` threw for a record of the wrong shape, whatever the caller wanted; it answers none,
  and the caller fails it, or, under `--full`, writes over it.

## The tests that fail first

`deploy/guards/canary.test.ts`, each failing on main:

- "waits, never passes, on a full run its vendor refused for the canary key's own limit, until
  the reset it stated; fails one it refused with no reset": fresh and under `--full`, exit 0,
  `waiting`, the line names `reset=+Ns`; no reset is exit 13, and `--full` runs over it; a
  reset on another code is exit 13.
- "holds a full run that waits for its vendor's reset until then …": the canary ten minutes on,
  and `--full`, start no run and print the wait; at the reset one runs; a reset three days on
  is held a day.
- "names how its vendor refused …": its stated-reset case now waits.

From #5969's review, each failing on its first head (fc21400f8):

- "fails, never waits, a full run whose vendor's stated reset passed before it settled or
  before its line, and holds that red its day": a reset 60 s after creation, before the run
  settled, is exit 13 fresh and under `--full`, and the canary ten minutes on holds that red,
  starting none; a reset after it settled but already past is exit 13.
- "runs the deploy's full run over a held record it cannot read, saying so; any other canary
  fails on that read, starting none".
