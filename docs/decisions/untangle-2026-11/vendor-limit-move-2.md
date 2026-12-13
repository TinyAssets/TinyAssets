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
   for room at a place another source would take, as any run. So no fire starts a run on the
   refused source before its reset or, with none stated, before a run is served there: the old
   hold's contract where nothing else can take it.
   - **Not yet: a run a fire wrote waiting** (for room at another place) is placed at its turn
     by `choose` alone, as any waiting run. Where only the source at its limit can take it
     then (that other place gone meanwhile), it starts there before the reset and may be
     refused again (review 6096). Deciding that turn by the same rule needs what the fire
     does not: an outcome for a run already written (a cron's fire is spent, and a one-off's
     row has fired), and, to wait to the reset, the ring at it considered below. So the
     claim is the fire's, the notice says a waiting run may be refused again, and the turn
     is owed (`untangle/vendor-limit-held-wait`).
   - **Considered: the fire settling waiting**, a waiting run held until the reset, a served run
     or a place change. It needs a new waiting code, a ring at the reset that `next()` has no
     reset to read for, and a cron would run its catch-up at the reset instead of at its first
     time after it. Wider than it buys, since the next fire decides again.
   - **Considered: deciding in a unit of its own before admission**, as `caughtUp` is. A source
     gone between the two units would start a scheduled run on the refused plan before its
     reset.
2. **`#hold` and `#lift` go, and a limit's notice goes one way.** The settle writes no
   schedule. A notice of a vendor's limit, one an agent, authority, engine and credential
   (`vendorSubject`), now goes only by `Runs.#letGo`: words told (a batch's or a refused
   call's settle's, `#limited`) replace the subject's others, and a run served on the
   source, once settled, lets its holding notice go; but a holding notice goes only where
   `#atLimit` then lists no limit of that engine and credential at any place. The notice
   names no place, and a limit is a place's (one sign-in in the sandbox and on the owner's
   computer may be two accounts, `vendor-limit-move.md` decision 1), so the let-go reads the
   limit's own rows rather than a second key in the notice's words.
   - **Two paths had let it go while the limit held a fire** (Fact 8): a run served at
     another place (review 6096), and an upstream refusal on the same key, whose words
     replaced the holding notice (review 6096a). Each was its own call of the notices'
     removers, so the fix is one function they all go through, not a third check, and
     `guards/vendor-notices.test.ts` holds that no other call removes or replaces a
     `vendor_limit` notice. An upstream refusal now replaces the holding notice only where
     no limit of it stands, and is told beside it otherwise; a holding notice told replaces
     an upstream one.
   - **Considered: naming the place in the subject.** It splits one notice an agent, engine
     and credential into one a place, a second key to keep beside `#atLimit`'s.
   - **Left, each with its reason:** the notice store's own bound (`NOTICES_KEPT`, the
     newest 1,000 notices of every type: a holding notice past it goes as any does, and the
     held schedule's `VENDOR_HELD` still says why); and a revoked client's sandbox's notices
     (`Notices.forgetSandbox`), every one of which goes with that sandbox
     (`revoked-sandbox-notices.md`), its schedules' `VENDOR_HELD` saying why as well.
     Neither reads a notice's type.
   - The agent-wide let-go was true only while one served run released every schedule.
     Read per source, a run served on Codex ends nothing of Claude's plan's limit, which
     still keeps back the scheduled runs only that plan can take. Letting its notice go then
     left a held schedule with no notice.
   - Behaviour changed with it: before, an upstream refusal or a served run on another source
     let the agent's schedules go back to a plan still at its limit. Now that plan stays last
     until its own reset or a run served on it, as for every other run (`vendor-limit-move.md`
     decision 1).
3. **The words.** The holding notice says where the agent's runs go until the reset or a run
   served on the refused source, scheduled runs among them, and what a schedule does where none
   can: "Where none can when a schedule fires, the fire starts no run before the reset, a
   repeating one next at its first time after it; with no reset stated, its repeating
   schedules wait until a run is served on the refused one". The upstream notice says "none
   of its runs is kept off it" for "its schedules keep their times". The sentence
   `place-rule.test.ts` holds gains the waiting run: "A run started before then, or a
   waiting one no other can take, may be refused again." Each stays under the notice's
   1,024 characters (`NOTICE_DETAIL`).
4. **Migration 53**: every cron whose last error is the old hold's text is due since it was
   made (`next_at = created_at`, a constant: no seed reads a clock), so its next fire decides
   it. A one-off the old hold moved keeps its time, as the new hold would move it.
   `run_schedules` is exported, so a generation from before it is not brought forward
   (`SCHEDULES_HELD`). This is declared before the cutover, when no owner keeps a generation, as
   migrations 48, 49 and 52 were. Its digest is pinned in the owner's lock.
5. **ADR-034 decision 7** now says a vendor's limit stops the agent's scheduled runs "where
   nothing else acceptable can take them: another subscription, or a key only by the owner's
   policy", citing this log, as the `place-limit` row does. ADR-040 decision 2 is what this
   builds.
6. **Against the Direction.** Direction 4: the strongest acceptable source ranks first and a
   limited one last. Direction 2: nothing engine-specific. Fact 15: only the vendor's stated
   reset or a run served on the source ends a limit (`#atLimit`), and only the owner's policy
   admits a key. Fact 8: every held fire keeps `VENDOR_HELD`, and the notice stands while a
   limit of its engine and credential does, at any place.

## What the recorders show

`rpc` and `rv` differ by migration 53 alone: their `ownerExport` header says schema 53. None
drives a vendor's limit or a schedule's fire.

## Untangle

Found and fixed: the schedules' second decider, which held them at the settle, agent-wide, so
the place rule never met their fire (one decision, `#pick`'s, read at the fire); the notices'
agent-wide let-go, tied to that hold, and the notice removers' separate calls, two of which
let a holding notice go while its limit held a fire (one let-go, `#letGo`, reading
`#atLimit`'s rows, the one record of the limits, and a guard that no other call removes a
`vendor_limit` notice); `#pick`'s match of a limit to a source, now one function
(`limitsOn`) that the hold reads too. Gone: `#hold`, `#lift`, `heldSubject` and
`VENDOR_BUSY` (each with one reader left, inlined). Left: a run a fire wrote waiting, placed
at its turn as any waiting run (decision 1, owed below); the notice store's bound and a
revoked sandbox's notices (decision 2). The diff adds no shim, alias, copied value,
one-caller parameter, test-only hook, optional binding or special case. The migration's
literal is the old `VENDOR_HELD` text as it was written, frozen with the migration, not a
copy that must follow the constant.

## Owed

- [ ] A run a schedule's fire wrote waiting is decided at its turn by the same rule as the
  fire (`Runs.held`'s), so it never starts on a source at its vendor's limit before the
  reset, with an outcome for the run already written (decision 1;
  `untangle/vendor-limit-held-wait`).
- [ ] live: at the dark redeploy's first scheduled run that meets a vendor's limit with another
  plan connected, the schedule's next fire lands on that plan at its time (`SOURCE_MOVED`). No
  session here can provoke a vendor's limit (with `vendor-limit-move.md`'s live line).
