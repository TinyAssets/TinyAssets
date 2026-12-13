# vendor-limit-move-2 as built (2026-12-13)

`untangle/vendor-limit-move-2`: `vendor-limit-move.md`'s owed second cut. A schedule the
vendor's limit holds is decided at its fire by the place rule, so it moves to another
subscription at its own time, and is held only where nothing else can take it.

## Research (main 611d7a8e2, 2026-12-13)

- **The code.** The hold ran at the settle that brought the limit (`Runs.#hold`, from
  `#limited`): every schedule of the agent under that authority moved past the stated reset,
  a cron with none stopped, until a run of the agent was served on any source (`#lift`). So
  the place rule, which since `vendor-limit-move.md` tries a source at its limit after every
  other acceptable one (`#pick`, `#atLimit`), never met a held schedule's fire: a second
  decider, agent-wide and ahead of the fire.
- **The vendors.** Only Claude Code's sign-in may run unattended in the sandbox; Codex's only at
  a device (each record's `cli.unattended`). So a schedule's run moves to a plan on the owner's
  computer, or to a key the owner lets run.
- **Market leaders** (read 2026-12-13). LiteLLM routes each request against the deployments
  not cooling down at that moment (docs.litellm.ai/docs/routing). A Kubernetes CronJob skips an
  occurrence it cannot start, "future occurrences are still scheduled"
  (kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/). Temporal's default overlap
  policy skips a fire, and pausing a schedule is a separate act (docs.temporal.io/schedule). So
  each fire is decided when it comes, and a fire nothing can take is skipped. The schedule is
  never paused.

## Decided

1. **A held schedule is decided at its fire** (`Runs.held`, in the admission's own unit,
   called from the lane's `ask`, so the rule's read and the hold are one): the rule picks the
   run's source as admission would (`#pick`, unattended, with the agent's file the lane read).
   Where that source is one `#atLimit` lists, nothing else acceptable could take it, a key only
   by the owner's policy (ADR-034 d7, ADR-040 d2). Then:
   - a cron's fire is claimed with no run, and its next fire is decided again;
   - a one-off moves to the latest reset its vendor stated and is decided again there. With no
     reset stated it cannot wait for one, so it fires where the rule places it (the old
     contract: it cannot repeat).
   Each keeps `VENDOR_HELD` as its last error, which the next fire that starts a run clears
   (`ran`). Elsewhere the run fires where the rule places it, told by `SOURCE_MOVED`, or waits
   for room at a place another source would take, as any run. So no run of it starts on the
   refused source before its reset or, with none stated, before a run is served there: the old
   hold's contract where nothing else can take it.
   - **Considered: the fire settling waiting**, a waiting run held until the reset, a served run
     or a place change. It needs a new waiting code, a ring at the reset that `next()` has no
     reset to read for, and a cron would run its catch-up at the reset instead of at its first
     time after it. Wider than it buys, since the next fire decides again.
   - **Considered: deciding in a unit of its own before admission**, as `caughtUp` is. A source
     gone between the two units would start a scheduled run on the refused plan before its
     reset.
2. **`#hold` and `#lift` go.** The settle writes no schedule. What `#lift` also did for the
   notices is now this: a run served on a source lets go that source's holding notice, of its
   agent, engine and credential (`vendorSubject`), and no other's. An upstream refusal replaces
   only its own (`noticeOutdated`, as before). The agent-wide let-go was true only while one
   served run released every schedule. Read per source, a run served on Codex ends nothing of
   Claude's plan's limit, which still keeps back the scheduled runs only that plan can take.
   Letting its notice go then left a held schedule with no notice (Fact 8). For the same
   reason, a holding limit no longer lets go another key's upstream notice.
   - Behaviour changed with it: before, an upstream refusal or a served run on another source
     let the agent's schedules go back to a plan still at its limit. Now that plan stays last
     until its own reset or a run served on it, as for every other run (`vendor-limit-move.md`
     decision 1).
3. **The words.** The holding notice says where the agent's runs go until the reset or a run
   served on the refused source, scheduled runs among them, and what a schedule does where none
   can: "Where none can, none of its scheduled runs starts before the reset, a repeating one
   next at its first time after it; with no reset stated, its repeating schedules wait until a
   run is served on the refused one". The upstream notice says "none of its runs is kept off
   it" for "its schedules keep their times". The sentence `place-rule.test.ts` holds is kept
   word for word.
4. **Migration 53**: every cron whose last error is the old hold's text is due since it was
   made (`next_at = created_at`, a constant: no seed reads a clock), so its next fire decides
   it. A one-off the old hold moved keeps its time, as the new hold would move it.
   `run_schedules` is exported, so a generation from before it is not brought forward
   (`SCHEDULES_HELD`). This is declared before the cutover, when no owner keeps a generation, as
   migrations 48, 49 and 52 were. Its digest is pinned in the owner's lock.
5. **ADR-034 decision 7** now says a vendor's limit stops the agent's scheduled runs "where no
   other subscription can take them", citing this log. ADR-040 decision 2 is what this builds.
6. **Against the Direction.** Direction 4: the strongest acceptable source ranks first and a
   limited one last. Direction 2: nothing engine-specific. Fact 15: only the vendor's stated
   reset or a run served on the source ends a limit (`#atLimit`), and only the owner's policy
   admits a key. Fact 8: every held fire keeps `VENDOR_HELD`, and the notice stands while its
   limit does.

## What the recorders show

`rpc` and `rv` differ by migration 53 alone: their `ownerExport` header says schema 53. None
drives a vendor's limit or a schedule's fire.

## Untangle

Found and fixed: the schedules' second decider, which held them at the settle, agent-wide, so
the place rule never met their fire (one decision, `#pick`'s, read at the fire); the notices'
agent-wide let-go, tied to that hold (each limit's notice now ends with its own source's limit);
`#pick`'s match of a limit to a source, now one function (`limitsOn`) that the hold reads too.
Gone: `#hold`, `#lift`, `heldSubject` and `VENDOR_BUSY` (each with one reader left, inlined).
Left: none. The diff adds no shim, alias, copied value, one-caller parameter, test-only hook,
optional binding or special case. The migration's literal is the old `VENDOR_HELD` text as it
was written, frozen with the migration, not a copy that must follow the constant.

## Owed

- [ ] live: at the dark redeploy's first scheduled run that meets a vendor's limit with another
  plan connected, the schedule's next fire lands on that plan at its time (`SOURCE_MOVED`). No
  session here can provoke a vendor's limit (with `vendor-limit-move.md`'s live line).
