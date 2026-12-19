# s6-app-serving as built (2026-12-13)

`untangle/s6-app-serving`, `tasks.md` Step 5, the founder's call 7: "Published user apps must
not go dark at `routes`, so S6's app serving comes before the cutover" (ADR-039 2.19). The
`app-serving` row of `docs/commitments.md`.

## Research, in short

- **A published app, in the old stack**, is one JSON document in the publisher's box,
  `apps/<slug>/app.json` (`slug`, `name`, `markup`, `published`; `app_room.py`), read at
  `tinyassets.io/app/<slug>` by any signed-in account, with its room at `/app/<slug>/state`
  (the collection `room:<slug>:main` in the publisher's broker store, `room_door.py`). Which
  slug answers for which owner is a shared route binding, `.published/apps.json`
  (`published_apps.py`), the router's one source (`owner_for`); the document's own flag can be
  stale (`app_play.py:89-90`). Only a raw `POST` by the signed-in owner makes or publishes
  one: no page of the old app and no MCP tool does, and nothing renders `markup`. Whether any
  exist is a fact of the live data.
- **On the platform**, `routes` hands the doors `/app*` whole (`identity.json`), and any path
  under `/app` the app does not name is `404` (`doors/src/pages.ts`). The doors' spec forbids
  serving a published app or any user content on `tinyassets.io` ("Nothing but the owner
  surface is served on our origin"), as GitHub moved Pages to `github.io` and Google hosts
  user content on `googleusercontent.com`. So S6's serving needs an origin of its own, a
  purchase and a public name, which is the founder's.
- **The import** carried the documents (`apps/` as the owner's files) and the rooms
  (collection rows), but dropped `.published` whole, unread, as "shared copies of published
  definitions; there is no commons now": the bindings, the one record of which app answers at
  which URL, were left in the final backup, uncounted, and nothing stopped `routes`.
- **Found beside it:** the commons' listings, `tinyassets.io/app/run/<id>` (`public_run.py`),
  public pages of published agent definitions whose links the MCP publish hands out
  (`share_url`). Not ADR-029's apps (their successor is the package, call 9), but their links
  go dark at `routes` too. Owed below.
- **Found in review** (6318933554): the account-deletion status link,
  `/app/account/deletion/<job id>/<token>`, which `POST /app/account/delete` hands out as
  `status_url` (`deletion_jobs.py`; the route in `onboarding/__init__.py`), answers `404`
  after `routes` as well. Its owner is withheld from the import anyway, so no owner is held
  for it; its answer is owed below.

The research, with every cite, is the PR body's.

## Decisions

1. **The import holds every owner with a published app** (the problem `published_app`, at
   `app/#<the slug's digest>`, never the slug). It holds the owner beside its tree, as
   `never_admitted` does, in the census and the bundle builder alike (`census.ts`
   `ownerProblems`, which replaces `admissionProblems`): the owner's tree is still measured,
   the others go on, the census reads not ready and both commands exit 3: the bundle builder
   while it refused an owner or held one, an excluded owner too (`cli.ts`, its summary's
   `held`; review 6319189315: an excluded publisher alone left the bundle step green). The
   precedent is the old spend cap (`r5-import.md` decision 6): counted loudly, built for from
   the census's numbers.
   - **The stop is the window's own** (review 6318933554: the exit alone stops nothing, as
     `window.sh` keeps `bundle/out` on status 3 and `close` checks only owners with a staging
     index). The bundle builder writes `held.private.json` (`bundle.ts` `HELD`), counted by
     problem and in its summary as `held`, whenever it meets an owner with a code in
     `survey.ts` `UNSERVED` (`published_app`), imported or excluded alike; `window.sh`'s
     `close` refuses before any job while it stands, in a rehearsal and the window alike, so
     the window never reaches `routes` past a publisher. (Corrected by
     `untangle/s6-app-serving-2`, `s6-app-serving-2.md`: the window stops short of `routes` by
     the checklist's `close`, run by hand before it; no code makes `routes` wait for `close`.)
     (Review 6319079318: an excluded owner skipped `ownerProblems`, so the founder, the
     likeliest publisher, would have closed the window over their own app's link.) A held
     owner has no bundle and so no ordinal: the refusal points at the bundle step's `held`
     counts. `never_admitted` stays out of `UNSERVED`: the old stack never admitted such an
     owner (`OwnerUnadmitted`), so it serves them nothing to go dark.
   - An erased or erasing owner is withheld anyway; an excluded owner (the founder's and the
     canary's) starts fresh and is backed up as before, and its published app keeps the close
     shut as any owner's does.
   - The census's words for it say what it means, that the run's close refuses while one is
     held, and that every run holds it again until `untangle/s6-app-serving-3` serves it and
     stops holding its slug, as `window.sh`'s refusal says too: no rerun lifts it
     (`refusalWords`, which was `limitWords`: it now holds every refusal whose fix is outside
     the import). They first also named "the founder letting that app
     go", which no input takes (review 6318933554): dropped, and the input is owed below.
2. **Rule 0 names `.published`'s entries** instead of dropping the folder whole: `apps.json`
   (read by the survey, kept in the final backup), a cut-short binding write (`apps.json.tmp`),
   the commons' store (`.tinyassets.db`, dropped unread as before) and its cached pictures
   (`published_previews`). Any other entry there is rule 0's loud `unknown_entry`. The folder's
   and the file's names are `rules.ts`'s `PUBLISHED` and `PUBLISHED_APPS`, which the survey
   reads by.
3. **The survey reads the bindings as the old router did** (`publishedApps`: slug to `owner`
   and an optional `name`, nothing else), fails loudly on a file the old stack could not have
   written (Fact 8), counts a binding no identity holds as an `orphan_row` fleet problem
   (`orphan_rows.apps`), and gives each owner its slugs' digests (`Owner.published`).
4. **The serving itself is cut to its own branch** (`untangle/s6-app-serving-2`), its first step
   the real backup's census count: each app it counts is served before the window on an origin
   of its own, the doors' `/app/<slug>` a redirect there; counting none, nothing can go dark.
   Building a user-content origin for apps nothing shows exist is the work Direction 5 says to
   weigh first; the gate holds the promise either way. (Corrected by
   `untangle/s6-app-serving-2`, `s6-app-serving-2.md`: the real backup's census runs inside
   the window, after the gate, so that branch moved the row instead; the serving, for each
   app a census counts, is `untangle/s6-app-serving-3`'s.)
5. **The `app-serving` row stays owed**, its proof cell saying what holds the promise now. The
   gate cannot be its proof: the importer and its tests leave at the cutover, and the table
   cites only what outlasts it (`commitments-table.md`, the cutover's own checks are not rows).
   So the row moves either to `proven-by-test-only` on S6's serving, which outlasts the
   cutover, or, the census counting none, to the table's "Not rows" as the window's own check.
   Either is `untangle/s6-app-serving-2`'s, and `untangle/window-owed-check`'s refusal
   (#6071, on main) keeps the window shut until one is done. (Corrected by
   `untangle/s6-app-serving-2`, `s6-app-serving-2.md`: the real backup's census runs inside
   the window, after that refusal, so it could never count while the row was owed. The row
   moved to "Not rows" on the window's own check, and the serving of any app a census counts
   is `untangle/s6-app-serving-3`'s.)

## Found while building (Fact 17)

- `rules.ts`'s reason for dropping `.published` misnamed what it holds: it holds the apps'
  bindings as well as the commons. Fixed here (decision 2).
- The renames left old names behind: `shapes-census.md` named `limitWords`, corrected in
  place; Step 20's S6 line in `tasks.md` pointed at Step 5's item 7, now ticked, and names
  the `untangle/s6-app-serving-2` owed line below instead. (Corrected by
  `untangle/s6-app-serving-2`, `s6-app-serving-2.md`: that line is ticked, and the S6 line
  names `s6-app-serving-2.md`'s `untangle/s6-app-serving-3` owed line.)
- The commons' listings go dark at `routes` too: owed below, with their own count and hold.

## Retro-check (Fact 17)

- Built work: the import is the one place that reads the old data; no other path carried or
  dropped the bindings.
- Planned work: `tasks.md` Step 5's item 7 is split, its rest owed on this log's lines below
  (a PR adds no `tasks.md` lines); Step 20's S6 line already says its serving comes before
  the cutover, which the `untangle/s6-app-serving-2` owed line keeps. (Corrected by
  `untangle/s6-app-serving-2`, `s6-app-serving-2.md`: `s6-app-serving-2.md`'s
  `untangle/s6-app-serving-3` owed line keeps it now.)
- Open PRs at main `1eb34e9d2`: #6071, #6070, #6069, #6068 and #6067 edit
  `docs/commitments.md` and `tasks.md` (other rows and lines; #6071 and #6068 also
  `commitments-table.md`'s counts, which this PR leaves as they are: the row stays owed).
  None touches the importer. #6070, #6067 and #6071 have merged since (merged here);
  #6071's gate is what keeps this row load-bearing. #6034, #5692
  and #5343 touch none of these files.

## Owed

- [x] ~~S6's app serving for each app the real backup's census counts, before the window: on an
  origin of its own (the founder picks the domain), the doors' `/app/<slug>` a redirect there,
  its room on the owner's collections; or, counting none, the `app-serving` row moved to the
  window's own checks. It also stops holding each slug it serves (the census, the bundle and
  the close hold every binding in `apps.json` again in every run until then); and, if the
  founder wants it, an input that takes their word to let an app go, which the census then
  stops holding (`untangle/s6-app-serving-2`, the census's count first).~~ Reworded below: the room's visitors are other owners, so they reach it
  only through the postmaster's Worker, which this line did not say (review 6321149828).
- [x] ~~S6's app serving for each app the real backup's census counts, before the window: on an
  origin of its own (the founder picks the domain), the doors' `/app/<slug>` a redirect there,
  its room on the owner's collections, which its visiting players (other owners) reach only
  through the postmaster's Worker and outbox (`postmaster.md`'s Owed line,
  `untangle/postmaster-worker`), landing with `untangle/s6-app-serving-2` or before it; or,
  counting none, the `app-serving` row moved to the window's own checks. It also stops holding each slug it serves
  (the census, the bundle and the close hold every binding in `apps.json` again in every run
  until then); and, if the founder wants it, an input that takes their word to let an app go,
  which the census then stops holding (`untangle/s6-app-serving-2`, the census's count first).~~
  The postmaster's Worker landed (`untangle/postmaster-worker`, `postmaster-worker.md`); the
  rest is owed anew below, its visitors needing the sender's half.
- [x] ~~S6's app serving for each app the real backup's census counts, before the window: on an
  origin of its own (the founder picks the domain), the doors' `/app/<slug>` a redirect there,
  its room on the owner's collections, which its visiting players (other owners) reach only
  through the postmaster's Worker (`postmaster-worker.md`) and the sender's half with its
  outbox (`postmaster-worker.md`'s Owed line), landing with `untangle/s6-app-serving-2` unless
  another sender lands it first; or, counting none, the `app-serving` row moved to the
  window's own checks. It also stops holding each slug it serves (the census, the bundle and
  the close hold every binding in `apps.json` again in every run until then); and, if the
  founder wants it, an input that takes their word to let an app go, which the census then
  stops holding (`untangle/s6-app-serving-2`, the census's count first).~~ Done in part by
  `untangle/s6-app-serving-2` (`s6-app-serving-2.md`): the real backup's census runs inside
  the window, after the gate that refused while this row was owed, so the row moved to the
  table's "Not rows" on the window's own check, which holds the promise whatever that census
  counts. The serving, for each app a census counts, is owed anew there
  (`untangle/s6-app-serving-3`).
- [ ] The commons' listings (`/app/run/<id>`): the census counts them by author and holds each
  owner with one, as `published_app` does, until a package's page answers the link
  (`untangle/s6-listings`).
- [ ] The account-deletion status link (`/app/account/deletion/<job id>/<token>`, the old
  `status_url`): after `routes` the doors answer it with the job's state, its token checked,
  instead of `404`; how is that branch's research (`untangle/deletion-status-link`).
