# window-owed-check as built (2026-12-13)

`untangle/window-owed-check`, owed by `commitments-table.md` (its decision 7 and Owed line) and by
`manifest-content.md` section 5's last two lines: the window does not open while a commitment is
owed, while `ci/guards/rules.ts` owes the cutover guard a row, or while a manifest entry is marked
`anchors` (`tasks.md` §9 step 10, "Before it opens"). Research first (Fact 14), at `1eb34e9d2`.

## Research

- **When the window opens.** By hand: `checklist.md` disables Stripe's endpoint, stops the old
  stack and takes the full backup before the census, so the founder's run of the gate, before
  any of those, opens the window (decision 6). The real census (`import-window.yml` with
  `rehearsal` false) is step 10's first runner act, inside the open window, and its gate is the
  runner's backstop. Its steps before any write are the dispatch's refusal
  (inputs and secrets alone, no checkout), the checkout, the hosts' listing (read-only), setup-node,
  the bundle and the SSH key, all on the runner; the first write is `host.py ensure`'s Droplet and
  reserved IP. `window.sh` runs on that host, after the write, with no table or manifest in its
  stage. The deploy kit is not on the window's path until `routes`, inside it. So the refusal is
  a workflow step after checkout, before the hosts' listing.
- **Only the real census.** Rehearsals run before every row is proven, by design. The later real
  modes run after it: a gate there could strand the window midway, and `clean` must never be
  refused. A census refusal strands nothing: no `routes` has run, so it is the handback's step 2,
  the old stack's restart.
- **Three lists, one reader each.** The table's is Python (`commitments.py` `rows`); the cutover
  guard's owed rows are TypeScript data (`ci/guards/rules.ts` `OWED`); the anchored entries are the
  kit's (`ci/kit/cutover.ts`). So the gate is a ci script beside the dry run, reading the two TS
  lists through their own modules and the table through `python3 scripts/commitments.py`. The
  other way round, a Python gate would import `rules.ts` through Node, and `scripts/tests` runs in
  a job with no Node. `owedLists()` cannot run under plain Node (other workspaces' `rules.ts`
  import without extensions), and the cutover guard reads `ci`'s rows alone, so the gate imports
  `ci/guards/rules.ts`.
- **"A row is owed" in `manifest-content.md`** is a cutover guard row, not a commitments row
  (`commitments-table.md`'s research says so), so the gate has three reasons, not two.
- **The scheduled line.** `commitments.py` only asked that an owed row name a branch or the text
  `tasks.md`. Every owed row on main names a branch an open line schedules; `gradual` names a done
  one beside it, so the rule is "some branch it names".

## Decisions

1. **The gate** (`platform/ci/window.ts`): `refusals(table, owed, manifest)`, each reason a code and
   a count, `commitments-owed N` or `commitments-unreadable (exit N)`, `cutover-owed N`,
   `manifest-anchored N`, each count read at the run. Run as a command it prints one line, those
   codes and where to read what blocks it, and exits 1 when refused. The table's command's own
   words are not printed. The manifest deletes it and its test with the kit.
2. **The workflow step**, after checkout and setup-node (moved up), before the hosts' listing,
   `if: inputs.mode == 'census' && inputs.rehearsal == false`, with no secret.
3. **The table as a command** (`python3 scripts/commitments.py`): when `problems` finds none, each
   owed row's id by `rows`, a line each; otherwise each problem on stderr and exit 1. No table, a
   malformed row or an unknown state fails it, so the gate refuses rather than passes.
4. **An owed row names a scheduled branch:** some branch its state names stands, by its whole name,
   in an unticked line of `tasks.md` or of a decision log. The lines are `review_checks.py`'s
   `owed_items`; the decision logs' walk is its new `open_items`, which `--owed` now uses too. The
   `tasks.md`-only form goes (no row used it, and no line can be checked against it). The table's
   State line says so. Since the rule reads `tasks.md` and the logs until no row is owed, neither
   may become a delete before then: `scheduled`'s docstring, IQ2's line in `manifest-content.md`
   and `untangle/manifest-history`'s in `tasks.md` say so (thread 4903122406).
   Superseded 2026-12-27 by `limits-literals-doors.md` decision 5: each branch it names, not some.
5. **`anchored`** is exported from the kit, the one definition the dry run and the gate share.
6. **The founder's order:** `checklist.md` runs the gate before Stripe or the old stack is
   touched, since those come before the census and no runner step precedes them; that run opens
   the window. Nothing merges to main from it until the census, which checks out main, and a
   census refusal is the handback's step 2 (thread 4903122394).
7. **The `erasure` row** (thread 4902918268) promises erasure within the recovery window
   (`complete_at`, `RECOVERY_WINDOW_S`), the off-account copy included (`KEEP_DAYS`, derived from
   that window). Its new proof, `offsite.test.ts`'s bucket test, failed with `KEEP_DAYS` raised
   past the window and with the window cut under the keep (both mutations here, restored). The
   copy's part holds while a night passes at least once in every `HIDE_NIGHTS` (seven), so the row
   says so, cites the sync's hide test, and names the canary's `watch` (alarming past two nights,
   `OVERDUE_MS`) as its live check (thread 4903122401). So `complete_at` bounds the platform's
   stores and the off-account copy; a third clause bounds an imported owner's pre-cutover data in
   the old stack's backups by the hold, which deletes them all (`tasks.md` Step 16): the review
   found the `tinyassets-backups` releases and the off-region store missing from the manifest's
   hold phase, and both are named there now, as a new `repo` kind and a `bucket` (thread
   4903353323).

## Found while building (Fact 17)

- The site's links to the old specs are the cutover guard's three owed rows, which `tasks.md` put
  in the site's cutover PR, right after `routes`, inside the window, while step 10 opens the
  window only once `rules.ts` owes nothing. The gate would never open. The links go before the
  window, in a PR of their own; `tasks.md`'s site line and `rules.ts`' comment said so. They went
  there, the rows and that comment with them (`site-spec-links.md`).

## Retro-check (Fact 17), open PRs as read on 2026-12-13

Every row these PRs leave owed names a branch an open line schedules, so each passes the new rule
and either order merges.
- #6067 (`untangle/custom-source`): its `custom-source` row is owed to
  `untangle/custom-source-run` and `untangle/custom-source-app`, open lines of its
  `custom-source.md`.
- #6069 (`untangle/limits-guard`): `limits` stays owed, to
  `untangle/limits-literals`, `untangle/inbound-agent-width`, `untangle/fallbacks-vendor-limit`
  and `untangle/hook-timeout-setting`, open lines of its `limits-guard.md`; it adds one entry
  marked `anchors`, which the gate counts until it is exact.
- #6068 (`untangle/no-model-call-guard`) moves `no-model-call` to
  `proven-by-test-only`, citing its guard.
- #6070 (`untangle/place-app-2`, merged into this branch) proves `place-steer` and `place-app`
  and adds `place-overrides`, owed to `untangle/place-app-overrides`, an open line of
  `place-app-2.md`; the table now owes 11 rows.
- #6034, #5692 and #5343 touch none of the table, the manifest, the parsers, `window.sh` or the
  workflow.

## Owed

- [x] The site's links to the deleted specs, the cutover guard's three owed rows, gone before the
  window, so its gate can open (`untangle/site-spec-links`, `tasks.md` Step 5's site line).
  Done there (`site-spec-links.md`).
