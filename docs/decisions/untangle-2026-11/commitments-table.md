# commitments-table as built (2026-12-13)

`untangle/commitments-table`, `tasks.md` Step 5's line for the founder's "Also decided"
(`founder-answers.md`): "The commitments-to-proof table: one row per commitment with its test or
live check, updated by every PR that touches a commitment and checked by reviewers. The last
gate before the cutover is that every row is proven." `placement.md` §7 adds ADR-040's
placement commitments. The table is `docs/commitments.md`.

## Research (Fact 14, read at `f93879519`)

The question was whether a list in the repository already plays this role and should become
the table, rather than a second list beside it. Each candidate, read:

- **The canary's checks** (`platform/deploy/canary.ts`): live checks of the public routes, the
  sign-in's start, E2B's template and hook, the off-account copy, the keyed handle set and the
  full run. They are proofs, not promises: nothing in them says "a key never enters a sandbox"
  or "a run past the tier waits". Rows cite them as proofs.
- **`docs/reference/executable-gates.md`**: the gates a PR runs and their entry points, pinned at
  1,231 bytes ("Add a row only by deleting one"), with the `docs/reference/*.md` aggregate 24
  bytes under its pin. It lists gates, not promises, and could not hold 45 rows.
- **The decision logs' owed lines** (`review_checks.py --owed`, 243 open at this commit): each
  is one PR's debt, kept per log on purpose, so that no shared list grows with every PR (the
  owed record's comment in `review_checks.py`). None is a commitment. An owed row names the
  branch whose owed line it waits on.
- **The dry run's checks** (`platform/ci/dry-run.ts`, `tests.yml`'s `cutover-dry-run` jobs):
  every leg, the typecheck and the process leg on the manifest's tree. They are deleted with
  the cutover. What they give the table: the process leg runs `scripts/tests/` on the
  manifest's tree, so a guard there proves that every cited proof outlasts the cutover.
- **`platform/deploy/checklist.md`**: the operator's steps for each mode. Not promises.
- **`tasks.md`**: the plan, ticked per branch. Two ticks were stale (below).
- **The founder's conformance check** (`founder-answers.md`, 2026-11-21): its mapper's rows are
  not in the repository. Its shortfalls became `tasks.md` lines, which the owed rows cite.

None plays the role, so the table is a new file. Its home:

- `docs/commitments.md`, beside `docs/architecture.md` (what is built) and `docs/decisions/`
  (why): the table is what is promised.
- Not under `docs/reference/`, whose aggregate pin it would break. Not in this folder: the
  untangle logs become deletes at the cutover (`untangle/manifest-history`, founder call 18),
  and the table outlives the window.
- So the table backticks no untangle log. A live proof is cited by its Actions run id and
  date, and a pending live check by its log's name in words. Once the logs are deletes, the
  cutover guard (no kept file names a path the cutover deletes) never needs an edit of the
  table.
- The cutover's own checks are not rows: `cutover.test.ts` and `dry-run.ts` are deleted by the
  manifest, so a row citing them would fail that same guard and the dry run's process leg.
  The dark rehearsal is the window's own step (`tasks.md` §9 item 7).

The mechanical check, and where it lives:

- The doc guards that exist: `scripts/tests/test_rulebook_ratchet.py` (the rulebook's bytes),
  `test_skill_mirrors.py`, `test_untangle_check.py` over `review_checks.py` (bodies and owed
  lines), `platform/ci/guards/environment.test.ts` (reads `environment-variables.md`) and the
  cutover guard (reads every tracked file).
- `tests.yml`'s required `process` job runs `scripts/tests/` on every event, and the dry run
  runs it again on the manifest's tree. So a small pytest file there is checked twice with
  no new job, and a proof the cutover deletes fails before the window.
- Not in `review_checks.py`: its commands serve the PR body and the queue. The table's own
  command and owed rule came later (`window-owed-check.md`).

The cutover's gate: `platform/deploy` has no window precheck. The window's runner is
`import-window.yml`'s first step and `window.sh`, which refuse on their inputs, the host and the
secrets alone. `manifest-content.md` already owes "the window's runner refuses to open while a row
is owed" for the cutover guard's owed rows (`untangle/window-owed-check`). This table's owed rows
join that branch, as the user asked: no gate system of our own here. That branch's gate later made
the runner refuse on the table, `rules.ts` and the manifest too (`window-owed-check.md`).

`REVIEW.md` held 5,011 of its 5,020 pinned bytes. The rule's line takes 71.

## Decision

1. **The table** (`docs/commitments.md`): one row per commitment, with its id, the commitment
   in plain words and its source, its proof, and its state (`proven`, `proven-by-test-only`,
   or `owed:` naming the branch that owes it, which an unticked line of `tasks.md` or a decision
   log schedules: `window-owed-check.md` decision 4). Its sources are `AGENTS.md`'s
   Direction, the Facts that are product promises (9, 11 and 15), ADR-032 to ADR-040, and
   ADR-040's placement commitments as the `place-` rows. Engineering rules (Facts 1, 2, 4, 5,
   6, 8, 10, 13, 14, 16, 17, and ADR-038's review check) are how we build, not promises, so they
   are not rows.
2. **What is not a row**, and why, is in the table's header: Direction 1's measure and
   Direction 7's listings, which the founder put after the cutover (shortfall 4, "the cutover's
   bar is that the shapes exist"), and the cutover itself.
3. **45 rows: 1 `proven`, 40 `proven-by-test-only`, 4 `owed`** (as of
   `untangle/s6-app-serving-2`, which moved `app-serving` to the header's "Not rows" as the
   window's own check, after `untangle/vendor-limit-move-2`, which proved `place-limit` by test, after
   `untangle/custom-source-run`, which proved `custom-source` by test, after
   `untangle/unbound-doors`, which proved `postmaster` by test, after
   `untangle/deploy-splits`, which proved `gradual` by test, after
   `untangle/place-app-overrides`, which proved `place-overrides` by test; `untangle/place-app-2`
   proved `place-steer` and `place-app` and split the overrides into `place-overrides`;
   `no-model-call` moved by #6068, `untangle/no-model-call-guard`).
   - `proven`: `canary`, by stage deploy run 49069307961 (2026-12-13), whose full run made both
     calls (`canary-full-run.md`). Every other live run so far shows only part of its row: stage
     deploy run 49055498074 (2026-12-13) ran the canary's full run on pi alone (`engines`) and shows
     the egress door's injection, not a key's absence from the sandbox (`credentials`); stage deploy
     run 48024760976 (2026-12-08) ran the keyed checks on the stage's host, not `tinyassets.io`
     (`doors`); `sandbox-template.yml` pair run 49073124450 (2026-12-13, recorded by #6066 in
     `passed.json`) shows every route probe's MCP answer, not a full run on each CLI
     (`engines`). Each names that run and the live check it still owes.
   - `owed`: `packages`, `limits`, `place-copilot`,
     `place-desktop`. Each names its branch, and each was
     already a `tasks.md` line or an owed line of its own log. `no-model-call` was owed too,
     opened by this PR after review 6318432475 because its one test held the gateway's door
     alone; #6068's guard (`ci/guards/model-calls.test.ts`) proves it now.
   - Every cited file and test name was checked on main with `git grep`, and the guard checks
     them on every PR.
4. **The rule.** `REVIEW.md` gains one Important line: "A commitment added or changed without
   its `docs/commitments.md` row." The table's header says the same to builders.
   `REVIEW.md`'s pin rises from 5,020 to 5,082 bytes. That stays within
   `POST_CUT_AGGREGATE_TOTAL`, the ratchet's displacement bound (58,299; the pins sum to
   49,920), so the bytes are displaced against the earlier prune that bound records. No rule
   in `REVIEW.md` was cut to make room.
5. **The guard** (`scripts/commitments.py`, run by `scripts/tests/test_commitments.py`): every
   backticked path in a proof is a file, every quoted name after it is in that file, an id is never
   repeated, a `proven` row names its `live:` run, a `proven-by-test-only` row cites a file, and an
   `owed:` row names a branch an unticked line schedules (`window-owed-check.md` decision 4).
   Superseded 2026-12-27 by `limits-literals-doors.md` decision 5: each branch it names.
   Each refusal has its own case. A test name is
   cited by a fragment from one source line, since names wrap across lines. A test file an anchored
   manifest edit cuts by hand (`isolation`'s `binder.test.ts`, `busy`'s `memory-counts.test.ts`,
   `erasure`'s `erasure.test.ts`, `kill`'s and `gradual`'s `deploy.test.ts`) is set aside on the dry
   run's tree, so the guard reads the manifest (from `HEAD` there, since the tree deletes it) and
   holds a cited name to that edit's names instead: one it cuts fails on either tree. The first CI
   run on the manifest's tree found these five. Every anchor is made exact before the window
   (`ci/kit/cutover.ts`), and then the files are on that tree again. Since a staying file may not
   read the manifest once it goes (the cutover's guard, which refused the first cut, a test file
   reading it), the check is a module, and the manifest's anchored edit of it takes out that
   reading; the test file's exact edit takes that reading's test (and both take the table's
   command and its tests with the window, `window-owed-check.md`). The module is why: an anchored
   edit of the test file would set the whole test aside on the dry run's tree, so the table would go
   unchecked there.
6. **The doc home.** `scripts/check_shapes.py`'s `DOC_HOMES` registers `docs/commitments.md`,
   beside `docs/architecture.md`.
7. **The gate.** `tasks.md` §9 step 10's "Before it opens" now also says that no row is owed.
   `tasks.md`'s line was split: the table, the review rule and the guard done here, the
   window's refusal done later (`window-owed-check.md`).

## Found while building (Fact 17)

- `tasks.md`'s question 6 and ADR-040's Consequences named the founder's ceiling page by a
  branch, `untangle/sandbox-ceiling-alert`, that no `tasks.md` line uses (Step 5's ticked
  "The E2B team's ceiling, told before it is reached" is the line). #5867 built it; both
  now say so.
- `tasks.md` Step 5's items 2 (`untangle/agent-hooks`) and 6 (`untangle/mcp-keys`) read open,
  though `agent-hooks.md` and `mcp-keys.md` are as built, with only live checks owed. Both are
  ticked, each naming its log.
- `place-app.md` put the app's half of placement after the cutover: the steer before a
  sandbox opens (ADR-040 decision 5), the connects with a key second, the pin shown apart and
  the fallback switch (decision 2), and the overrides UI (decision 3). That was our own cut,
  not the founder's: ADR-040's Consequences put the placement lanes ahead of the cutover, and
  the founder's gate holds every placement commitment before the window. So all of
  `untangle/place-app-2` moves before the window, in `place-app.md`'s owed line,
  `placement.md`'s and `tasks.md` PL9, and the `place-steer` and `place-app` rows stay owed
  until it is built.
- `placement.md` still owed the founder's page at the E2B ceiling, which #5867 built
  (`sandbox-ceiling-alert.md`). The line is ticked, and the `place-ceiling` row holds it.
- `tasks.md`'s item 15 owed gradual deploys to `untangle/gradual-deploy`, which the A2b series
  split (`deploy-stages.md`): its 0% path is done in `untangle/deploy-zero`, and the split
  stages are owed to `untangle/deploy-splits`. The item is split to say so, and the `gradual`
  row names both.

## Retro-check (Fact 17)

- Built work: the table is the check. Every commitment the merged code keeps has its row and
  its proof.
- Planned work: each owed row names the branch that owes it. That PR moves its row to a
  proven state, which review checks.
- Open PRs, read again at main 59d510afc (#6034, #5343, #5692); #6060, #6064 and #6066 merged
  before it:
  - #6060 (`untangle/vendor-names-guard`) built `engines-data`'s guard and merged first
    (59d510afc), so this PR moves that row to `proven-by-test-only` on
    `platform/ci/guards/vendor-names.test.ts`, which owes no entry.
  - #6034 edits `platform/owner/test/export.test.ts`, which `export` cites; both cited names
    are still there at its head.
  - #6066 records pair run 49073124450, which `engines`'s `live:` already names.
  - #5343 (the old stack) and #5692 (starter OKF spec copies) touch no row's promise or proof;
    nor did #6064 (the desktop helper's key file).

## Untangle check

- **Hidden link, made visible:** a cited test and its row now fail together, here and in the
  dry run.
- **Hidden link, avoided:** the table cites no untangle log by path, so the cutover's deletion
  of those logs needs no edit of it.
- **Hidden link, made visible:** the check's reading of the manifest leaves with the manifest,
  by the manifest's own edit of `scripts/commitments.py`, not by a reader noticing it later.
- The diff adds no shim, copy of a value, one-caller parameter, test-only hook or special case.

## Owed

- [x] The window's runner refuses to open while a row of `docs/commitments.md` is owed,
  reading the rows by `scripts/commitments.py`'s `rows` (`untangle/window-owed-check`). Done
  there (`window-owed-check.md`): `python3 scripts/commitments.py` names each owed row by `rows`,
  or fails when the table does not hold, and the window's gate (run by hand to open the window,
  then by the real census) refuses on either.
- [x] A check that fails when the gateway or the owner's object makes a model call of its
  own, outside a run's metered call, so `no-model-call` is proven
  (`untangle/no-model-call-guard`, research first). Done by #6068.
