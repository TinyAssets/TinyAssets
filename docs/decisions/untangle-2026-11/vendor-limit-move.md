# vendor-limit-move as built (2026-12-13)

`untangle/vendor-limit-move`: ADR-040 decision 2's "A subscription at its limit. The run waits,
or it goes to another subscription source the owner has. It never goes to a metered source by
default." The hold and the notice were built (`vendor-limit-stop.md`, `vendor-limit-reset.md`);
the move was owed under `untangle/vendor-limit-stop`'s name, which had landed, so the owed lines
moved to this branch.

## Research (main 1eb34e9d2, 2026-12-13)

- **The code.** `runs.ts` `#pick` is the one rule (`choose`, `preview`, the lane's waiting
  runs, mail and schedule runs). It knew nothing of a vendor's limit: an agent whose plan had
  just refused a run was placed on that plan again, the strongest. The limit's record is already
  on the run row: `code = 'vendor_limit'`, the vendor's latest stated reset (`vendor_reset`), and
  for a key whose limit (`limitOf`). A settled run's grant, and with it a key's connection, is
  gone (`settle`).
- **The vendors' verdicts.** Claude Code's sign-in may run unattended in the sandbox and at a
  device; Codex's only at a device; Gemini's at neither (each record's `cli.unattended`). So an
  unattended run in the sandbox has one plan today, and moves to a device's plan or a sign-in
  elsewhere; an attended one can move to Codex or Gemini in the sandbox.
- **Market leaders** (read 2026-12-13). LiteLLM's router cools a deployment down on a 429 and
  serves from the others, then its fallbacks (docs.litellm.ai/docs/routing); Copilot moves the
  next request to an included model once premium requests run out
  (docs.github.com/en/copilot/concepts/billing/copilot-requests); Claude Code's
  `--fallback-model` and OpenRouter's model fallbacks retry one call inside the loop. None re-runs
  an agent's turn elsewhere: the limited source is skipped for the next request until its window
  passes.

## Decided

1. **A source at its vendor's limit is read from the record the limit already has**
   (`Runs.#atLimit`), never kept apart: for an agent and authority, each engine, credential and
   place a run settled `vendor_limit` on, with no run of theirs served there since, while its
   stated reset is ahead. The reset passing, a served run or, for a run a person waits on
   (decision 3), a week after the refusal (`VENDOR_WINDOW_S`, decision 3) ends it by what the
   records say: no table, migration or timer of its own. Its scope is the hold's
   (`vendor-limit-stop.md` decision 3), so a sandbox's forged event moves only its own
   authority's runs of that agent.
   - **A plan at another place is another source.** Nothing on record tells two accounts
     apart: a sign-in reports only that its engine is signed in, so the same vendor's plan in
     the sandbox and on the owner's computer may be two accounts, each with its own limit.
     Where it is one account, the cost is bounded: one more refused run there, and then both
     rank as limited (corrected after review 6320683330).
   - **"Since" is the order runs settle in** (`settled_at`), as `#lift` meets them (it runs at
     the served run's settle) and `#prune` keeps them, a run served in the refusal's own
     millisecond counted as after it (the refused run itself is no served one). A waiting run
     takes its `seq` when written and is placed later, so one served after the refusal can hold
     a lower `seq`: read by `seq`, its success ended the schedules' hold but not this limit, so
     `seq` breaks no tie either (corrected after reviews 6319073948 and 6319318893). The
     schedules' hold is now this limit, read at each fire (`vendor-limit-move-2.md`).
   - **A plan's limit is the run row's.** A key's is whose the egress door's receipts say
     (`limitOf`): an upstream provider's holds nothing, as its hold does not. The receipts are
     pruned apart from the runs (`egress.ts` keeps the owner's newest settled ones), so once a
     key run's are gone nothing says whose limit it was, and it holds nothing: the key is tried
     again, and its next refusal is on record (corrected after review 6319073948).
     - **Considered: the run row carrying the class**, as a settled code of its own for an
       upstream refusal or a column. No such code exists: an upstream refusal settles
       `vendor_limit` with its class beside it (`vendor-limit-reset.md` part 7), and the canary
       reads that pair (`deploy/canary.ts` `upstreamTill`), as do the receipts and their tests.
       A new code moves the canary, the receipt and the handed shape; a column is a migration,
       an export header and a restore. Each is wider than what it buys: one more refused call
       on a key whose receipts were pruned, which the next refusal records.
       - Changed by `vendor-limit-move-2.md` (decision 2, review 6096e): the run row carries
         it (`runs.vendor_limit`, migration 54). A pruned receipt let a schedule's fire run on
         the key days before its reset while the notice said it was held, which is wider than
         a migration.
   - A settled run keeps no connection, so a key is told apart by its engine and place: two keys
     on one engine at one place are one source here. The key side's own move is the vendor's
     fallback list (`model-fallbacks.md`).
2. **The rule tries such a source after every other acceptable one** (`#pick`): the other
   subscriptions at any place, then a key the owner's policy makes acceptable (a limited plan
   cannot take the run now, decision 2's test for a fallback), then the limited source, as
   before. A place another source would take but that has no room makes the run wait for room
   first. So nothing reaches a key without the owner's choice, and a run nothing else can take
   goes where it went.
3. **Which runs.** `#atLimit` reads only the run's `unattended`. Every unattended run: a
   schedule's, a run's own launch (`run_start` from inside a run,
   `unattended: account.run !== null`), an inbound event's, and mail the owner did not post,
   an agent's or an outside client's (`launch.ts` `unattended: !mail.attended`; `ledger.ts`
   marks attended only the owner's own post). A run a person waits on (admitted
   `unattended: false`: the app's, `converse`'s, a `run_start` made outside a run, a mail the
   owner posted), whoever's authority it runs under, only while a stated reset stands: with
   none, that run is the try that tells whether the limit is cleared (`vendor-limit-stop.md`
   decision 4's "Why the owner runs it"), and its success ends it.
   - **An inbound event's mail is unattended** (corrected after review 6320427322). A bound
     app's event (`/hooks/inbound`) is posted in the owner's seat in the agent's room, so the
     ledger, which marked a post attended whenever the owner's seat posted it, marked it a
     person's: its run went back to a plan refused with no reset, to be refused again, and
     took a sign-in whose vendor allows no unattended run (`place-terms`). The inbound door now
     says no person sent it (`Ledger.post`'s `attended`, whose default stays the owner's own
     post, and which `InboundDoorNeeds` types as `false`). What moves with it, for an inbound
     event's run: the unattended order of places (`placement.json`, so the owner's AI app may
     take it at its own pass), only a credential its record allows unattended at that place,
     the hold of a source at its limit with no reset, and its notices' "(unattended)".
     Considered: an inbound actor of its own in the ledger, beside the owner, an outside
     client and an agent's run. Every check of the owner's seat (`#sender`, `#room`,
     `#identity`) would then test it too, for one fact the door already knows.
   - **The app's order words name the set the code runs by** (`app.js` `ORDER_WORDS`):
     "Schedules and mail" became "A run no one waits for", and "... with a due time" the
     same, since an inbound event's run, a run's own launch and an outside client's mail are
     unattended while the owner's own mail is not, so "Schedules and mail" named the wrong
     set (`place-app-overrides.md` carries the correction).
   - **A stated reset holds a run a person waits on at most a week from the refusal**
     (`VENDOR_WINDOW_S`, a `limits-audit.md` row): the reset is the untrusted VM's report, which
     may state any `Date` (`run-events.ts` `resetAt`), so a forged one years off would keep the
     runs people wait on off their plan until the owner pinned one, where before this change
     the next such run went to the plan and ended the hold. A week is the longest window a vendor
     states for a plan's limit (Claude's weekly limits "reset every seven days"; Codex's
     five-hour window, with "weekly limits may also apply"; read 2026-12-13). Past it a run a
     person waits on tries the source again, as with no reset stated (corrected after reviews
     6319639304, 6320103166 and 6320300341).
     - Considered: capping the reset where it is read, for the schedules' hold too (`#hold`).
       A forged reset years off holds the schedules no longer than a forged refusal with no
       reset already does (until a served run of the agent lets them go, `#lift`), so a cap
       there buys nothing and changes that hold's settled contract. That hold is now the
       rule's own at each fire, so the week caps it for no schedule: a scheduled run
       never goes back to a plan at its limit before a stated reset
       (`vendor-limit-move-2.md`).
4. **No run is re-run.** The run that met the limit settles `vendor_limit`; its agent's next
   input is placed again (ADR-040 decision 1: "Only the next input is placed again"). A run that
   met the limit after its tool calls would repeat them, and another engine cannot resume its
   session.
5. **The owner is told of every move the rule makes** by `SOURCE_MOVED`, which compares the
   source, the credential and the place as the notice tells it (`#placeWords`) of the last run
   the rule placed of the same kind, not only the engine of a plan (corrected after review
   6319073948). One comparison feeds the decision and the words, so a spill from one of the
   owner's computers to another, both "your computer", is no move told (corrected after review
   6319639304): "its runs now run on your codex plan, in your sandbox", "… on your claude-code
   plan, in your computer", "… on your <key> key, in your sandbox". A settled run keeps no
   connection, so a move between two keys of one engine is not told. The vendor's notice says
   where the agent's other runs go until the reset, a run served on the refused source or, for
   a run someone is waiting on, a week after the refusal (`VENDOR_WINDOW_S`), and that a run
   nothing else can take goes back to it; in words true for every reader, the owner and an
   outside client alike: "a run someone is waiting on goes back to the refused one", and
   "scheduled runs, runs started by a run, and mail or events from agents and outside apps
   stay off it".
   - **A run the owner moved is not the rule's** ("Move to…", `Launcher.move`, admitted with
     `turn.moved`): ADR-040 decision 2's "that run, once". It tells neither `SOURCE_MOVED` nor
     `MODEL_CHOSEN` (the same state, "told when its model, source or place moves", which it
     would set to the moved place and the next run back), and the next run is read against the
     last run the rule placed (corrected after review 6319318893).
   - **The run row keeps whether a move placed it** (`runs.moved`, migration 52, set at its
     admit): nothing else records a move, and the next run's notice needs it. It is all a move
     keeps: a run the move cannot place waits again as before (`Moved`, `runMove`). Considered:
     keeping the rule's last placement apart (the notices' store is the owner's messages, not a
     record; a table is a migration too, with its own prune); telling only a move a limit makes
     (the move back still needs the last run the rule placed). A run from before the migration
     reads as the rule's, which at most tells one move once.
6. **Against the Direction.** Direction 4's strongest source still ranks within what is
   acceptable; Direction 2: the verdicts and matchers stay records; Fact 15: only the vendor's
   reset, a served run or, for a run a person waits on (decision 3), a week after the refusal
   ends a limit (`VENDOR_WINDOW_S`, the longest window a
   vendor states, a recorded vendor limit with its `limits-audit.md` row), no guessed window;
   Fact 8: the notices say where runs went.

## The cut

A held schedule does not fire before its reset (`#hold`, at the settle that brings the limit), so
the rule meets it only after a served run of its agent lets the hold go (`#lift`, on any source),
which any of its runs the rule moves to another plan now gives. Deciding a held schedule at its
fire, with the agent's file the lane reads there, changes the hold's settle-time contract and its
tests, so it is the second cut (Owed). Built by `untangle/vendor-limit-move-2`: `#hold` and
`#lift` are gone, and a schedule's fire is held only where the rule finds nothing else
(`vendor-limit-move-2.md`).

## What the recorders show

`rpc` and `rv` differ, by migration 52 alone: their `ownerExport` header says schema 52. None
drives a vendor's limit, and with none on the rows `#atLimit` is empty.

## Untangle

Found and fixed: the rule's blindness to a limit the runs' rows already record (one read in the
rule, so every caller gets it); the notices of where an agent's runs go told of a run the owner
moved, `MODEL_CHOSEN`'s among them (one flag on the run, read where both are told). Left, each
with its reason: the schedules' settle-time hold (Owed, since built by
`vendor-limit-move-2.md`); a key told apart by engine and place
(decision 1). One exception to what the diff adds: `Ledger.post`'s `attended`, a parameter only
the inbound door passes, as decision 3 says why (an inbound actor of its own was wider).
Otherwise the diff adds no shim, alias, copied value, one-caller parameter, test-only hook,
optional binding or special case.

## Owed

- [x] ~~A schedule the vendor's limit holds is decided at its fire by the place rule (`#pick`
  with the agent's file the lane reads), held then only where nothing else can take it, so it
  moves to another subscription without waiting for a served run
  (`untangle/vendor-limit-move-2`).~~ Done by `untangle/vendor-limit-move-2`
  (`vendor-limit-move-2.md`).
- [ ] live: at the dark redeploy's first run that meets a vendor's limit with another plan
  connected, the agent's next run lands on that plan (`SOURCE_MOVED`). No session here can provoke
  a vendor's limit.
