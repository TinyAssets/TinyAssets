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
- **The notice store (review 6096b, 2026-12-13).** `Notices` keeps and lets go every owner
  notice, by type, through `add`, `once`, `refused`, `state`, `outdated` and `saidGone`; and
  `forgetSandbox` and the newest-1,000 prune, which read no type (`notices.ts`). The owner's
  sources call them from 16 files, each with its own fixed types; only `runs.ts` names
  `VENDOR_LIMIT`, through the run host (`launch.ts`), and `saidGone` had no other caller. A
  call-site guard reads only what is spelled: a type in a variable, an alias, `.call` or
  `state(type, subject, null)` passed it (review 6096b). A refusal in the store, where every
  path ends, fails closed whatever the call's spelling.
- **Which limits hold (review 6096d, 2026-12-13).** `#atLimit` held a key's limit only where
  its egress door's receipts name one of the key's own (`limitOf` account or unknown); with
  no refused call on record (a batch's report alone, as Claude Code's `rate_limit_event`, or
  receipts pruned) it held nothing. The notice's words and `#limited`'s `holds` and `said`
  each read only "not upstream", so such a limit was told in the holding words ("the fire
  starts no run before the reset") while its fires went to the key: the reviewer's path,
  reproduced by `runs.test.ts`'s Claude Code key with a batch's reset and no receipt. Four
  copies of one rule, which disagreed for that case; the readers that only report the kind
  (a run's receipt, the canary's `probeState`) decide nothing.
- **Pruned receipts (review 6096e, 2026-12-19).** Whose a key's limit was lived only in the
  egress door's receipts (`Egress.limitOf`), which it prunes to the owner's newest 2,000
  settled ones (`#prune`, `receiptsKept`) apart from the runs. Once a key's refused receipt
  went, `#atLimit` dropped the limit: the next fire ran on the key days before its reset,
  while the notice still said it was held. `#hold` on main moved the schedules at the settle
  and read no receipt later, so this was a change of this branch's, and `vendor-limit-move.md`
  had left the same gap for the owner's own runs ("Considered: the run row carrying the
  class"). Every other reader of a receipt reports it (a run's receipt, the canary's probe)
  or bounds a cap by counters, never receipts (`spec.md`, "The caps read counters, never
  receipts").
- **Pruned runs (review 6096f, 2026-12-19).** The run row the limit moved to is pruned by count
  too: `Runs.#prune` keeps the owner's newest `RUNS_KEPT` (2,000) settled runs across every
  agent, a count, not a time, so another agent's five-minute cron (2,016 settles a week)
  pushes a refused run out before a weekly reset, and the next fire started a run on the plan.
  This log had said the opposite. A limit now lives in a table of its own (decision 2).
  Its key, agent, authority, source, credential and place, is kept: vendor-limit-stop.md
  decision 3 keeps one agent's untrusted sandbox from holding another's schedules. The key's
  product is no bound the owner's database holds (a thousand agents at 101 places is 101,000
  rows a source, each outside client's authority as many again, against the owner-bound
  guard's 415.8 MB of headroom on this branch), nor is sparing refused runs in `#prune`, which
  is the same product of whole run rows; so the table's bound is a recorded ceiling (Fact 15).
- **Connectors' refusals (review 6096f, Fact 17).** The fold of whose a key's limit was read
  every refused receipt of the run, its MCP connectors' calls among them: a connector's 404
  read as `unknown`, which holds, beside a model call its vendor refused for an upstream
  provider's limit. The old `Egress.limitOf` did the same. Only a model call is metered, and
  the gateway names whose limit only on one; its receipt keeps that (`charge`, set by the
  reserve), so neither a connection row nor a join decides it.
- **The reset beside a notice (review 6096e).** The reset told beside a holding notice was the
  last run's, while `held` waits for the latest of its subject's limits that stand: a
  five-hour window after a seven-day one showed three hours while fires were held for days.
- **The notice and the row (review 6096g, 2026-12-19).** The holding notice was told at the
  batch that reported the limit, and its row written at the run's settle, only a settle
  `failed`/`vendor_limit`, so the two drifted: a run cancelled, lost or revoked after its report
  told the limit and kept no row; a restore brought the notice back (`owner_notices` is
  exported) and not the row (`vendor_limits` was not); the ceiling's eviction and a revoked
  client's or computer's rows ended nothing of the notice, or nothing at all. The settle's code
  is final, but the report is the moment the vendor refused, and a refused model call's settle
  lands before or after the run's. Researched in
  `ta-work/untangle/vendor-limit-move-2.research.md` section 7.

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
   refused source before its reset or, with none stated, a cron's before a run is served
   there: the old hold's contract where nothing else can take it. The one exception is a
   one-off with no reset stated, which fires on the refused source (above). The limit is a row
   of its own (decision 2), so no prune of the receipts or the runs changes any of this.
   - **A run a fire wrote waiting** (for room at another place) was placed at its turn by
     `choose` alone, as any waiting run: where only the source at its limit could take it then
     (that other place gone meanwhile), it started there before the reset (review 6096). Its
     turn is now decided by the same rule, and it waits to the reset, or as its fire would
     with none stated (`vendor-limit-held-wait.md`).
   - **Considered: the fire settling waiting**, a waiting run held until the reset, a served run
     or a place change. It needs a new waiting code, a ring at the reset that `next()` read no
     reset for until `vendor-limit-held-wait.md`, and a cron would run its catch-up at the reset
     instead of at its first time after it. Wider than it buys, since the next fire decides
     again.
   - **Considered: deciding in a unit of its own before admission**, as `caughtUp` is. A source
     gone between the two units would start a scheduled run on the refused plan before its
     reset.
2. **`#hold` and `#lift` go, and a limit's notice is kept and let go one way.** The settle
   writes no schedule. A notice of a vendor's limit, one a subject (`vendorSubject`: an
   agent, authority, engine and credential), is kept and let go only by the store's
   `Notices.limitNotice`, which keeps one notice a subject. Every other method of the store
   refuses the type by throwing (`add`, `once`, `refused`, `state`, `outdated`), so no call
   reaches one by any spelling. `limitNotice` is reached through one run-host method,
   `noticeVendorLimit`, which only `Runs.#letGo` calls:
   - the notice is read from the limits' rows alone (`#atLimit`, review 6096g): holding words,
     with the latest reset of the subject's holding rows beside them, while one holds at any
     place; else the words just told (`#limited`) where their limit holds nothing; else none.
     No notice's words are read to decide it (review 6096c);
   - `#limited` keeps the row first (`#keep`) and only then tells, by the row it kept, so no
     notice is told before its row;
   - every end of a row runs through `#end`, which tells each subject that lost one again from
     the rows that remain, so a run served on the source lets the subject's notice go only
     where no limit of it holds at another place, and no end leaves holding words behind.
   So a notice of a limit that holds nothing ("none of its runs is kept off it") is never
   told while a limit of its subject stands: the owner sees one notice a key, never two that
   disagree (review 6096b). Whether a limit holds is one function, `limitHolds` (a
   credential and whose the run's refused calls said it was): a sign-in's always; a key's
   only where they named one of the key's own, not an upstream provider's and not none.
   `#atLimit` holds by it, and `#limited`'s `holds` and `vendorNotice`'s words tell by it, so
   no notice says a fire is held that is not (review 6096d). A limit that stands is a row of
   its own (`vendor_limits`, migration 55; review 6096f), one an agent, authority, source,
   credential and place, holding whose limit it is and its reset. The batch that reports the
   limit writes it (`#limited`, `#keep`), as does a refused model call's settle on a live run
   that reported it, never the run's settle, so a run cancelled, lost or revoked after its report
   keeps it (review 6096g). It is merged with the one standing there: the latest reset
   (`latest`), whose by `whoseLimit` (the account's where any says so, else unknown where any
   names none, else an upstream provider's), and the refusal's time. A refused model call's
   settle on a run that ended unserved, however it ended (`vendorRefused`), changes a row that
   stands and never starts one, so a limit a served run ended stays ended. It ends only by
   `#end`, at the event that ends it: a run served at its key, with or without a reset (the
   vendor served it); its reset passing (reads hold only a reset ahead, and each settle deletes
   the passed ones, and each runs-lane pass since `vendor-limit-held-wait.md`); the ceiling; its
   outside client revoked (`Runs.clientRevoked`, as its sandbox's sign-ins go; a change of its
   grant keeps both); its computer revoked (`Runs.endPlace`); its key revoked (`Runs.keyRevoked`,
   the `api_key` rows of each engine the connection's source feeds: a key's limit is its billing's,
   and another key of that source is tried again, its next refusal kept); and a restore's fence
   (`Runs.fenced`, every client's and computer's). The merge is one function,
   `standing`: whose by `whoseLimit`, and the reset and the refusal's time of whichever holds
   (`limitHolds`), the latest where both or neither do, so an upstream refusal on a key never
   moves the reset of the key's own limit. `#atLimit`, so `held`, `#pick` and `#letGo`, reads
   the table, `limitHolds` of its `kind`: the notice is kept or let go, and its reset told,
   from the table. `#limited` tells by the row `#keep` merged, whose its `kind` says, not the
   run's own words. A refused call's settle after the run settled tells only while its limit
   stands. Past `VENDOR_LIMITS_KEPT` (2,000) standing at once, the oldest refusal's goes with
   its notice (`#end`) and the owner is told once (`VENDOR_LIMITS_FULL`): a technical ceiling
   of the owner's database (`limits-audit.md`), as the key's product is none it holds. The
   table is exported (review 6096g), at most that many rows, so a restore keeps every limit
   its fence does not end, beside the notice the backup brings back. The run keeps its own
   record (`runs.vendor_limit`, each refused model call's settle folding its class in, review
   6096e), which its receipt and the canary's probe read; the hold reads the table.
   `Egress.limitOf` and the run host's `limitOf` go. Beside a holding notice is the latest
   reset its subject's limits stated, the run's own and every other standing at any place,
   which is what a held fire waits for (review 6096e). The notice names no place, and a limit is a
   place's (one sign-in in the sandbox and on the owner's computer may be two accounts,
   `vendor-limit-move.md` decision 1), so `#letGo` reads the limit's own rows rather than a
   second key in the notice's words.
   - **Three paths had let it go, or contradicted it, while the limit held a fire**
     (Fact 8): a run served at another place (review 6096); an upstream refusal on the same
     key, whose words replaced the holding notice (review 6096a); and the upstream words then
     told beside it (review 6096b). A call-site guard could be evaded by a type in a
     variable, an alias, `.call` or `state(type, subject, null)` (review 6096b), so the
     refusal is the store's, which fails closed. `guards/vendor-notices.test.ts` now holds
     only that `limitNotice` and `noticeVendorLimit` are named nowhere but their one caller
     each, each place named by its member's exact syntax kind, its class or interface and its
     name, so a method or a class's property of an allowed name does not pass for it
     (reviews 6096c and 6096d), that no member of the store or the run host is computed
     from anything but a literal (review 6096e), and that text naming `vendor_limits` is
     written only in `#atLimit`, `#keep` and `#end`, beside the migrations and restore's load
     list (review 6096g), so no row is written or ended where the notice is not told again. It
     reads syntax, not types, so a store or host held under another name and then computed
     passes it, as does a table name built from pieces.
   - **Every other remover of a notice, and why it cannot reach a `vendor_limit` one:**
     - `notices.ts`: `add`, `once`, `refused`, `state` and `outdated` throw on the type
       before any write; `saidGone`, whose only caller was the let-go, is gone; the private
       `#keyed` and `#insert` are reached only through those and `limitNotice`.
     - `launch.ts`: the run host's `noticeOnce`, `noticeBeside` and `noticeState` pass
       through to `once`, `refused` and `state`, which refuse it; its own calls name fixed
       types. Its `noticeOutdated` and `noticeSaidGone` are gone.
     - `definition.ts`: `outdated` and `state` with the instructions notices' fixed types,
       refused if ever given this one.
     - `owner-do.ts`, `import.ts` and every other caller: `add`, `once` or `state` with a
       fixed type of its own, refused if ever given this one.
     - `client-gone.ts`: `forgetSandbox`, the revoked sandbox's notices of every type. Left:
       each goes with that sandbox (`revoked-sandbox-notices.md`), its schedules'
       `VENDOR_HELD` saying why.
     - The store's prune to the newest `NOTICES_KEPT` (1,000) notices of every type. Left: a
       holding notice past it goes as any does; the next fire its limit holds tells it again
       (`Runs.held`, review 6096j), the held schedule's `VENDOR_HELD` saying why meanwhile.
     - Migration 55's delete (`schema.ts`): every `vendor_limit` notice told under the old
       key, the record's name, which no end of its limit reaches by the engine's id (review
       6096i). Left: none; the next fire its limit holds tells it again (`Runs.held`, review
       6096j), as does its source's next refusal.
     - `restore.ts`: replaces the whole table with the backup's, every type alike, and
       `vendor_limits` with it, so each holding notice comes back with its row; its fence
       ends a fenced client's and computer's rows through `#end` (review 6096g).
     - A frozen migration's `agent_registration` delete (`schema.ts`): a fixed type.
   - **An engine no record serves** (reviews 6096h and 6096i): a notice's key, which its words
     start with (`vendorSubject`), is its agent, authority, engine's id and credential, and
     the record's name is in the words alone (`vendorNotice`, the engine's id where no record
     serves it: a deploy dropped it, or a restore brought back its row). So ending such a row,
     the reset's sweep at every settle among them, never waits on a record (before 6096h the
     sweep threw and rolled back every settle and admission), and lets go the notice told
     while a record named the engine (before 6096i the name in the key kept it, matched by
     exact prefix, until `NOTICES_KEPT` pushed it out). Rejected: matching the let-go by name
     and id both, a second key for one case.
   - **Not ends of a limit (review 6096g):** an agent's `agent.json` going, which keeps its
     identity ("live again as itself"): the limit is its vendor account's at that place, and
     the agent is in the key only so a forged event isolates (`vendor-limit-stop.md` decision
     3), and a retired agent runs nothing meanwhile; a sign-in signing out, a lapse whose
     account's limit is the same when signed in again; and a change of an outside client's
     grant, which keeps its sandbox and its logins. Each such row still ends by its reset, a
     run served there or the ceiling, told.
   - **Considered: keeping the row at any settle of a run the vendor refused** (review 6096g),
     or holding the words until that settle. It still tells before the row, so a fire between
     the two, or a run never settled, meets words with no row; held words would leave the owner
     untold while the run stalls, when Stop is pressed.
   - **Considered: rebuilding the rows at a restore from the runs.** A second writer, reading
     runs `#prune` may have taken: the gap review 6096f closed.
   - **Considered: naming the place in the subject.** It splits one notice an agent, engine
     and credential into one a place, a second key to keep beside `#atLimit`'s.
   - **Considered: rewording the upstream notice** to stand beside a holding one. Two notices
     of one key would still say two things of it; one notice a subject says one.
   - The agent-wide let-go was true only while one served run released every schedule.
     Read per source, a run served on Codex ends nothing of Claude's plan's limit, which
     still keeps back the scheduled runs only that plan can take. Letting its notice go then
     left a held schedule with no notice.
   - Behaviour changed with it: before, an upstream refusal or a served run on another source
     let the agent's schedules go back to a plan still at its limit. Now that plan stays last
     until its own reset or a run served on it, as for every other run (`vendor-limit-move.md`
     decision 1). And a run served with no limit standing now lets an upstream notice go too,
     since the provider has served it since.
   - Behaviour changed by the table (review 6096f), against both main and ada5eb57a:
     - a limit outlives its refused run's row: no count of other runs settled ends it (on
       ada5eb57a, the prune of that row ended it; on main, `#hold` moved the cron once at the
       settle);
     - one limit a key, not one a refused run: a refusal with no reset after one with a reset
       keeps the stated one, where before the no-reset run's row outlived it until a run was
       served; once the stated one has passed, the next refusal starts afresh;
     - an attended run's week (`VENDOR_WINDOW_S`) runs from the key's latest refusal, not each
       refusal's own;
     - a served run and a refusal are ordered as each happened, the refusal when its engine
       reported it and the served run at its settle, where before a served one in the same
       second counted as after;
     - only a model call's refusal says whose a key's limit is, so a run whose refused calls
       were only its connectors' or free reads keeps no record of whose (`null`), and its
       key's limit holds nothing, told in the no-record words;
     - past 2,000 limits standing at once, the oldest goes with its notice, told
       (`VENDOR_LIMITS_FULL`).
   - Behaviour changed by keeping the row where it is told (review 6096g), against main and
     59a961882:
     - a limit is kept when its run's engine reports it, not when its run settles, so a run
       cancelled, lost or revoked after its report keeps it, and a cron that fires while the
       reporting run is still live is held;
     - a refused call's settle on a run that ended unserved, however, changes the limit
       standing at its key;
     - a restore keeps every standing limit but its fenced clients' and computers';
     - an outside client's revoke, a computer's revoke and a key's revoke end their limits,
       with their notices;
     - every end of a limit tells its subject again from the rows, so no holding words
       outlive their rows, and a report whose own reset has already passed is told none.
3. **The words.** The holding notice says where the agent's runs go until the reset or a run
   served on the refused source, scheduled runs among them, and what a schedule does where none
   can: "Where none can when a schedule fires, the fire starts no run before the reset, a
   repeating one next at its first time after it; with no reset stated, its repeating
   schedules wait until a run is served on the refused one". The upstream notice says "none
   of its runs is kept off it" for "its schedules keep their times". A key's limit with no
   refused call on record has words of its own, which hold nothing as `#atLimit` holds
   nothing: "its report named a limit, but no call of its key that its vendor refused is on
   record, so nothing says whose limit it was and none of its runs is kept off it", with no
   reset beside it. The sentence
   `place-rule.test.ts` holds gains the waiting run: "A run started before then, or a
   waiting one no other can take, may be refused again." Each stays under the notice's
   1,024 characters (`NOTICE_DETAIL`). (Corrected by `vendor-limit-held-wait.md` decision 4:
   the holding words did not fit the widest subject, which its derived test computes, and now
   say a schedule's waiting run starts at the reset.)
4. **Migration 55**: every cron whose last error is the old hold's text is due since it was made
   (`next_at = created_at`, a constant: no seed reads a clock), so its next fire decides it. A
   one-off the old hold moved keeps its time, as the new hold would move it. It adds
   `runs.vendor_limit` (decision 2), each run's from its refused model calls' receipts (`charge`
   set) as they were read until now, its capture triggers rebuilt to image it; and the
   `vendor_limits` table, one row a key from the refused runs `#atLimit` listed at the migration
   and the runs still live whose batch reported the limit (code `vendor_limit`, their time their
   last batch's, as their settle keeps none; review 6096h) (whose by `whoseLimit`'s order; its
   reset, by the clock as migration 44's `archive_purges` reads it, and its refusal, the latest
   of the runs whose limit holds the source where any does, else of all, as `standing` merges
   them, review 6096g), exported, its three capture triggers made after its rows, as migrations
   51 and 53 make theirs. It lets go every `vendor_limit` notice told before it, keyed by the
   record's name, which no end of its limit reaches by the engine's id (review 6096i); the next
   fire its limit holds tells it again (`Runs.held`, review 6096j), as does its source's next
   refusal, so a standing limit whose fires never reach its source is told at its next fire.
   `run_schedules` and `runs` are exported, so a generation from before it is not brought
   forward (`SCHEDULES_HELD`). This is declared before the cutover, when no owner keeps a
   generation, as migrations 48, 49 and 52 were. It was 53 until #6115
   (`inbound-agent-width.md`) took 53 first, then 54 until #6121 (`pairing-life.md`) took 54; it
   touches neither one's tables, so it follows them unchanged. Its digest is pinned in the
   owner's lock, again from main's copy after reviews 6096e to 6096i and after #6115 and #6121,
   as only this branch pins it.
5. **ADR-034 decision 7** now says a vendor's limit stops the agent's scheduled runs "where
   nothing else acceptable can take them: another subscription, or a key only by the owner's
   policy", citing this log, as the `place-limit` row does. ADR-040 decision 2 is what this
   builds.
6. **Against the Direction.** Direction 4: the strongest acceptable source ranks first and a
   limited one last. Direction 2: nothing engine-specific. Fact 15: only the vendor's stated
   reset or a run served on the source ends a limit (`vendor_limits`), or the end of what it was
   the limit of (an outside client's sandbox, a computer or a key, revoked or fenced), past a
   recorded technical ceiling of the owner's database (`VENDOR_LIMITS_KEPT`, its eviction told),
   and only the owner's policy admits a key. Fact 8: every held fire keeps `VENDOR_HELD`; the
   notice is told from the rows alone (`#letGo`), its row kept before it is told (`#limited`),
   every end of a row telling again (`#end`), and every fire a row holds telling again
   (`Runs.held`, review 6096j), so holding words stand while a row that holds stands, at any
   place (`guards/vendor-notices.test.ts`), save from the store's bound or migration 55's delete
   until the next fire it holds; its words say a fire is held only where `limitHolds` holds it;
   and the store throws on any other way to keep or let go a `vendor_limit` notice.

## What the recorders show

`rpc` and `rv` differ by migration 55 alone: their `ownerExport` header says schema 55. None
drives a vendor's limit or a schedule's fire.

## Untangle

Found and fixed: the schedules' second decider, which held them at the settle, agent-wide, so
the place rule never met their fire (one decision, `#pick`'s, read at the fire); the notices'
agent-wide let-go, tied to that hold, and the notice removers' separate calls, which let a
holding notice go, or told an upstream one that contradicted it, while its limit held a fire
(one store method, `limitNotice`, one notice a subject, reached only from `#letGo`, which reads
`#atLimit`'s rows, the one record of the limits); the rule of which limits hold, copied
into `#atLimit`, `#limited` and the notice's words and disagreeing for a key's limit with no
refusal on record (one function, `limitHolds`); whose a key's limit was, read from receipts
the egress door prunes apart from the runs (kept on the run, `vendor_limit`), then the limit
itself kept on run rows `#prune` deletes by count (a table of its own, `vendor_limits`); the
notice and that row written at two moments and ended in places that told nobody, so a cancel,
a restore, the ceiling or a revoke left one without the other (one writer, `#keep`, reached
where the limit is told, `#limited`, and one ender, `#end`, which tells again; review 6096g);
the fold counting a connector's refused call or a free read
as a model call's (only a metered call's, by its receipt's `charge`); the reset beside
a holding notice, the last run's rather than the latest its standing limits stated;
`#pick`'s match of a limit to a source, now one function (`limitsOn`) that the hold reads
too. Found and fixed beside it (Fact 17): a restore failed on any run live at E, as the
export leaves out `runs.lease_id` and the table's CHECK requires one of a live run; its load
now makes one held by no one (`Load.live`), so the runs lane settles a sandbox's run lost, and
the fence settles a computer's (`device_revoked`) and a vendor's own agent's (`lost`), which
nothing reports or answers again once every computer is revoked and no hand-off's record is
in the backup (`Runs.fenced`, review 6096h; `restore.test.ts`); its conversation's next input
then runs, at a computer paired again or on the owner's plan, and no authority of the backup's
comes back (`device-run.test.ts`, `place-unattended.test.ts`). `r5r.md`'s line that runs live at
E need no fence is corrected to this (review 6096i). Found and left to its own PR: after a
migration the old schema's generation is still served to exports (`backup.ts`, review 6096j),
owed below (#6127). Gone: `#atLimit`'s correlated `NOT EXISTS`
over the runs, `#hold`, `#lift`, `heldSubject`, `VENDOR_BUSY`, `VENDOR_HOLDS` (each with one
reader left, inlined), `Notices.saidGone`, the host's `noticeOutdated` and `noticeSaidGone`,
`Egress.limitOf` and the run host's `limitOf`; the call-site deny-list guard shrinks to holding
the one method's one caller, the store's refusal closing its evasions. The store's refusal of
`VENDOR_LIMIT` in its general methods is the one place that type's rule lives, so no caller
carries a check of its own. Left: a run a fire wrote waiting, placed at its turn as any waiting
run (decision 1, done since by `vendor-limit-held-wait.md`); the notice store's bound, a
revoked sandbox's notices and a restore (decision 2); the table's ceiling, past which the oldest
limit goes, told (decision 2).
The diff adds no shim, alias, copied value, one-caller parameter, test-only hook or optional
binding. The migration's literal is the old `VENDOR_HELD` text as it was written, frozen with
the migration, not a copy that must follow the constant.

## Owed

- [x] A run a schedule's fire wrote waiting is decided at its turn by the same rule as the
  fire (`Runs.held`'s), so it never starts on a source at its vendor's limit before the
  reset, with an outcome for the run already written (decision 1;
  `untangle/vendor-limit-held-wait`).
- [ ] live: at the dark redeploy's first scheduled run that meets a vendor's limit with another
  plan connected, the schedule's next fire lands on that plan at its time (`SOURCE_MOVED`). No
  session here can provoke a vendor's limit (with `vendor-limit-move.md`'s live line).
- [ ] After a migration an export serves a generation a restore loads (`backup.ts`, found at
  review 6096j; #6127, `untangle/export-after-migrate`), ticked once #6127 merges.
