# s6-app-serving-2 as built (2026-12-19)

`untangle/s6-app-serving-2` (#6138): decision 4's branch in `s6-app-serving.md`, its owed serving
line, and the `app-serving` row of `docs/commitments.md` that was owed on it (founder call 7,
ADR-039 2.19: "published apps never go dark at `routes`").

## Research (main 41cc0dc6e, 2026-12-19)

- **What names this branch.** Several places name it, and each says it owes one of three
  things:
  - The serving. `s6-app-serving.md`'s open owed line: S6's serving for each app the real
    backup's census counts, on an origin of its own, or, counting none, the row moved to the
    window's own checks. It would also stop holding each slug it serves, and add the founder's
    input to let an app go if they want it. The row's state says the same. `tasks.md`'s S6
    line points at that owed line.
  - The visitors. `postmaster-worker.md`'s open line on the postmaster's sender's half names
    S6's visiting players as one first sender, "before the window". `postmaster.md` decision 3,
    its Found line and `tasks.md` item 16 say that sender waits behind the `app-serving` row.
  - The words. The census's `published_app` words (`census.ts` `refusalWords`), the window's
    `close` refusal (`window.sh`), the tests of both (`census.test.ts`, `runner.test.ts`) and
    the close paragraph in `checklist.md` each name this branch as the one that serves each
    app and stops holding its slug.
- **The real backup's census cannot run while the row is owed.**
  - The window's gate (`platform/ci/window.ts`) refuses while `scripts/commitments.py` names
    an owed row.
  - The founder's run of that gate is what opens the window, before Stripe or the old stack
    is touched (`checklist.md`, "The window's gate comes first"). `import-window.yml` runs the
    gate again in the real census, before any host is made.
  - The window's full backup comes after the old stack stops, and that comes after the gate.
  - So the count the row waited on could only come after the gate, which refused while the
    row was owed. The row could never be closed by that count. The real count is the window's
    own, and only the window's own check can act on it.
- **The window's own check holds the promise, whatever the count.**
  - No app can be published after the copy. The old stack stops taking requests before the
    window's backup, so the copy holds every binding.
  - The census holds every owner with a binding in `apps.json`. That owner gets
    `published_app`, the census reads not ready, and it exits 3 (`census.ts`
    `ownerProblems`).
  - The bundle builder writes `held.private.json` for such an owner, imported or excluded alike
    (`bundle.ts` `HELD`).
  - `close` refuses before any job while that file stands, in a rehearsal and in the window
    alike, and no rerun lifts it (`window.sh`).
  - The checklist runs `close` before `routes` ("After the admit, before `routes`"), so the
    window stops short of `routes` by that step, run by hand: no code makes `routes` wait for
    `close` (Checked and left). The handback then restarts the old stack, which serves the app
    again.
  - Proven by `census.test.ts` "holds every owner with a published app from the import until a
    door serves it," and "keeps the close shut on an excluded owner's published app, still
    backing them up", and by `runner.test.ts` "refuses the run's close while its bundle held an
    owner whose published app no door serves, before any job".
  - This is what `s6-app-serving.md` decision 5 asked before moving the row to "Not rows": a
    window's own check, which leaves with the window.
- **The rehearsal's count.** reh2 (Actions run 50516782066, 2026-12-19) read a full backup of
  all 8 owners, all live. It found no `published_app`, and `orphan_rows.apps` was 0. So
  `apps.json` held no binding that night. A malformed file would have ended the census with
  exit 2, not 3 (`ta-work/untangle/census-reh2.md` §4).
  - It is a rehearsal's copy, not the window's. An app published since then is for the
    window's census to count, and the window's `close` to hold.
  - So the zero is the evidence that decision 4 weighs under Direction 5: it is the reason not
    to build an origin now for apps nothing shows exist. It is not the row's proof.
- **The commons' listings** (`/app/run/<id>`, `public_run.py`) are not counted. They are
  commons-catalog definitions in `.published/.tinyassets.db`, which the import drops unread,
  pointing at `untangle/s6-listings` (`rules.ts`).
  - Founder call 7's apps are ADR-029's `apps/<slug>/app.json` (ADR-039 2.19), routed by
    `apps.json`. `s6-app-serving.md`'s research set the listings apart: the package is their
    successor (call 9).
  - Moving the row needs no claim of "none", so it needs no count of the listings either. They
    stay on their own line, which counts and holds them.

## Decided

1. **The `app-serving` row moves to the table's "Not rows" as the window's own check**
   (`s6-app-serving.md` decision 5's second branch). The header now says what holds it: the
   census's `published_app` and the `close` refusal, which the checklist runs before `routes`.
   `commitments-table.md` decision 3 is corrected to 45 rows, 4 of them owed.
   - The row moves now because the window's check holds the promise at any count. It does not
     move because something counted none: no census of the real backup has run, and none could
     while the row was owed.
   - Considered: keeping the row owed until the window's census. That is the deadlock above.
     The gate would never open.
2. **The serving is owed only for an app a census counts** (`untangle/s6-app-serving-3`, Owed
   below).
   - A rehearsal's count comes before the window opens. The window's own count means the
     window is handed back first.
   - The line is ticked once the window's census counts none (`live:`).
   - The words that name what lifts the hold now name that branch: `census.ts`'s
     `published_app` words, `window.sh`'s `close` refusal, both tests, and `checklist.md`'s
     close paragraph.
   - Considered: building the origin now. It needs a purchase and a public name, which are the
     founder's call. It would be built for apps that no census shows exist, and decision 4
     already weighed that cost under Direction 5.
3. **Every other line that named this branch is settled.**
   - `s6-app-serving.md`'s owed line is ticked as done in part, and what is left is owed below.
     Its decision 1 words are corrected, and decisions 4 and 5 and its Found and Retro-check
     lines that pointed at the `-2` owed line each carry a "Corrected by" note naming
     `untangle/s6-app-serving-3` (decision 4 and those two lines: review of 585adbdec).
   - `postmaster-worker.md`'s line on the sender's half is struck and owed anew. S6's visitors
     are now `untangle/s6-app-serving-3`'s, and that branch comes before the window only for a
     counted app.
   - `postmaster.md` decision 3 and its Found line, and `tasks.md` item 16, now say the
     window's `close`, which the checklist runs before `routes`, holds that sender, not a row.
   - The header's "Not rows" line first said the `close` refusal alone stopped the window
     short of `routes`; it names the checklist's step by hand now (review of 585adbdec). The
     same overstatement in `s6-app-serving.md` decision 1 carries a "Corrected by" note, and
     `bundle.ts`'s `HELD` comment names the hand step (review 6138a, pre-existing).
   - The `tasks.md` S6 line points at the Owed line below.

## Checked and left

- **`routes` does not read the close.** `deploy.ts`'s `routes` mode reads no record of the
  window's close. Only rotation refuses while the doors hold `IMPORT_KEY`.
  - The window's order is the checklist's ("After the admit, before `routes`, run `close`"),
    run by hand, as the gate is.
  - A `routes` that refused while the doors hold `IMPORT_KEY` would also refuse the stage
    host's `routes` runs. A rehearsal's close keeps the key on the one doors Worker until the
    window.
  - This is how the window was already designed, not a gap this change opens. The row's proof
    cell said the same before the move.
- **The commons' listings** stay on `s6-app-serving.md`'s `untangle/s6-listings` line (above).
- **The tests pin the branch's name in the words.** They check that the refusal names what
  lifts it, and they change with the owed branch. No other reader parses the words.

## Retro-check (Fact 17)

- **Built work.** The census's and the close's words were the only code naming the serving
  branch. They now name `untangle/s6-app-serving-3`, and so do their tests.
- **Planned work.** The postmaster's sender's half, the `tasks.md` S6 line and item 16 were
  re-pointed (decision 3). `untangle/package-directory-2` and `untangle/s6-listings` are
  unaffected.
- **Open PRs at main `41cc0dc6e`.** None of #6136, #6135, #6134, #6133, #6131, #6128, #6117,
  #6112, #6110, #6109, #6108, #6107, #6106, #6105, #6034 or #5692 touches these files. #5343
  edits only `openspec/changes/device-first-build/tasks.md`.

## Owed

- [ ] S6's app serving, for each app a census counts (`published_app`), before the window
  goes on: a rehearsal's count before the window opens, or the window's own, whose census then
  reads not ready and whose `close` refuses, so the window is handed back first. Each such app
  is served on an origin of its own (the founder picks the domain), the doors' `/app/<slug>` a
  redirect there, its room on the owner's collections, which its visiting players (other
  owners) reach only through the postmaster's Worker and the sender's half with its outbox
  (`postmaster-worker.md`'s Owed line), landing with this branch unless another sender lands
  it first. The census stops holding each slug it serves; and, if the founder wants it, an
  input takes their word to let an app go, which the census then stops holding
  (`untangle/s6-app-serving-3`). With none counted, the real window's census, its
  `published_app` count 0, ticks this line (`live:` that census).
