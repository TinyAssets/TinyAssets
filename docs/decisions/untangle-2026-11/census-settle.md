# census-settle as built (2026-12-20)

`untangle/census-settle`: `census-ready.md`'s owed line for the 22 `#` entries of run
50562970643, settled from the `described` of `reh2`'s next census, Actions run 50574054820
(mode `census`, main `69db7df54`): exit 3, `most_entries` 40, `entries` 0, `unknown_entry` 22,
`pending_work` 1, `ready: false`. Its `described`, read in full from the job's log (counts and
kinds only; no name, as the census prints none):

| Count | Level | Shape |
|---|---|---|
| 4 | `center/#` | made from `.effector_consents.db`, by a backup copy's suffix, a file, 1 KiB to 1 MiB, a SQLite store of 1 table, not all named by one ruled store, written 30 to 365 days before the backup |
| 6 | `center/#` | made from `auto_ship_attempts.jsonl`, by a lock's suffix, a file, 0 bytes, written 30 to 365 days before the backup |
| 6 | `center/#` | made from `branch_tasks.json`, by a lock's suffix, a file, 0 bytes, written 30 to 365 days before the backup |
| 2 | `sessions/#` | 32 hex digits, extension `.lock`, a file, 0 bytes, written 30 to 365 days before the backup |
| 1 | `shared/#` | a name an owner's rule gives, a folder, below it 1489 files, 32 folders, 0 other entries and 0 SQLite stores, 1 MiB to 1 GiB, at its top 2 names a center's rules give and 0 a sessions folder's, written 30 to 365 days before the backup |
| 1 | `shared/#` | another name, dotted, a folder, below it 0 files, 0 folders, 0 other entries and 0 SQLite stores, 0 bytes, at its top 0 names a center's rules give and 0 a sessions folder's, written 30 to 365 days before the backup |
| 1 | `shared/#` | another name, dotted, a folder, below it 0 files, 3 folders, 0 other entries and 0 SQLite stores, 0 bytes, at its top 0 names a center's rules give and 0 a sessions folder's, written 30 to 365 days before the backup |
| 1 | `shared/#` | letters, digits, - and _ alone (a center id's characters), a folder, below it 0 files, 1 folder, 0 other entries and 0 SQLite stores, 0 bytes, at its top 0 names a center's rules give and 0 a sessions folder's, written 30 to 365 days before the backup |

`pending_work: 1` is the proof run's (`census-ready.md`'s last owed line), not this branch's.

## Research

Done first, as its own step (Fact 14): the shapes above against `platform/import/` at
`69db7df54` (`rules.ts`, `describe.ts`, `survey.ts`), then the old stack's code (`tinyassets/`,
read only) and its full history (`git log -S`, the repository unshallowed for it).

- **What a shape says of the name** (`describe.ts` `nameWords`). `made from <base>` is said only
  when `<base>` is `published` and the name begins with it, then `.` or `-` (`fromPlatform`);
  `with a leading dot` is added when the name has one and the base has none. So the 16
  `center/#` are named `<base>` then a suffix: no leading dot of their own.
- **The 4 consents stores** (`made from .effector_consents.db`, a backup copy's suffix, a
  SQLite store of 1 table). `storage/platform_state_move.py` `_move_one` moved each command
  center's consents store out of the center on 2026-10-03: it creates the new one empty in
  `.universe-sidecars` and renames the old `<center>/.effector_consents.db`
  (`effector_consents.py` `legacy_consents_db_path`) to the same name plus
  `SUPERSEDED_SUFFIX`, `.premigration`, "kept, not deleted, so an operator can still read it".
  Nothing is carried forward: "every consent is granted again". It is the only writer of that
  suffix, and it runs on the centers alone (`command_centers`: the root's undotted folders).
  `storage/__init__.py`'s `.legacy-<stamp>` copies are of the main store's older names only.
  One table is `effector_consents`; the old store has no tabled rule
  (`.effector_consents.db` drops whole), hence "not all named by one ruled store". The owner-box
  move carried every center entry to its owner (`box_layout_migration.py` `classify`), so the
  file is in each image's center. `census-ready.md`'s decision 12 already names it, refused
  as a derived name until a rule from its writer settles it.
- **The 12 locks** (`made from auto_ship_attempts.jsonl` and `branch_tasks.json`, a lock's
  suffix, 0 bytes). Until 1871d58cf (2026-10-10), `auto_ship_ledger.py` and `branch_tasks.py`
  each took `fcntl.flock` on `<center>/<file>.lock` (`LOCK_FILENAME`, `_lock_path`:
  `auto_ship_attempts.jsonl.lock`, `branch_tasks.json.lock`), created on demand and never
  removed. That commit renamed both to the dotted names `CENTER` rules
  (`.auto_ship_attempts.jsonl.lock`, `.branch_tasks.json.lock`) and left the old ones in place.
  e09750aab, the same day, did the same to `subscriptions.py`'s `subscriptions.json.lock` and
  `bid/execution_log.py`'s `bid_execution_log.json.lock`. A history search of every lock-name
  constant in `tinyassets/` finds these four visible names and no other. A `flock` lock is
  empty: 0 bytes, as reported. 6 and 6 is as many as the centers `reh2`'s images record
  (`census-ready-2.md`: 6 `universe_owner` rows for 6 centers), one lock of each per center.
- **The 2 session locks** (`sessions/#`, 32 hex digits, `.lock`, 0 bytes). `agent_sessions.py`,
  until cea945a5f (2026-10-21), took `fcntl.flock` on
  `_record_path(...).with_suffix(".lock")`: `<first 32 hex of the key's SHA-256>.lock` in
  `.agent-sessions/<center>/`, beside the record `<32 hex>.json` (`SESSIONS` drops the records
  by `MINTED_IN`), so two turns never resumed one native session at once. Created on demand,
  never removed, empty. `census-host-read.md`'s sweep of that history found the same file's
  `.record-<8>.tmp` and missed this lock.
- **The shared root's folder under a name an owner's rule gives.** At the shared root (the old
  data root) such a name can be `wiki`, `.wiki` or `daemon_wikis` (`ROOT`'s `user` rules); the
  move kept `wiki` and `.wiki` in place for the commons (`box_layout_migration.py` `classify`'s
  `published`). The old wiki's top holds `index.md` and `log.md` (`api/wiki.py`, beside
  `pages`, `drafts` and `raw`), both `CENTER`'s `user` names: the "2 names a center's rules
  give". So it is the commons wiki, 1489 files. `storage_accounting.py` `ROOT_ENTRIES` calls it
  `commons_pages`: pages record no author; each write records its last writer in
  `.storage_accounting.db` `commons_writers` ("founder 2026-09-30, Q3"), and a page with no
  record is the platform's. (This bullet first said the move put each writer's
  `commons_writers` rows in their image, and a later draft that it dropped them; neither: see
  "Where those rows went", below.)
- **The three shared folders holding no file.** The move's `classify` reads a folder at the
  data root that is no center, no account, no `ROOT_ENTRIES` name, `runs` or `.published` as
  `unknown_dir`, and every file below it as `dropped`; `_publish_cutover` unlinks each dropped
  file and leaves the folders (only centers, their sessions and sidecars, `runs`, the CLI
  homes, `.platform/credential-vaults` and `.boxhost` are removed whole, `_remove_tree`). A
  folder of a center the move knew is removed whole, so one of a center id's characters that
  stays is no center the move knew. A sweep of the dotted names the old code joins onto a folder
  and of `ROOT_ENTRIES` finds none a rule does not already give (`owner-sessions.db`, inside
  `.runtime`, aside). So what each of the three was cannot be read from the repo: what the move
  left of a folder it could not place, or a folder made since and emptied.
- **What the recorded decisions settle.** `census-ready.md` decision 12, and
  `census-host-read.md`'s research: a derived name is refused, then settled by a rule from its
  writer, by which platform name and which suffix family. Decision 8 (the founder call of
  `census-ready.md`'s Owed, settled as engineering calls): `OWNER_NAMED` holds only at the
  image root and a center's top; "at every other level (the shared root, ...) a name no rule
  gives is refused as before". `census-ready-2.md`, "Checked and left": the shared root's
  `wiki`, `.wiki` and `daemon_wikis` "are the commons' pages, ruled only at the root as the
  owner's. Whether any exists, and whose each page is, is read on the host first; ruling them
  blind could carry one owner's page to another or drop it." Its decision 2: a folder the move
  emptied is `hollow` by its name, one rule per named folder. `rules.ts`: no default for a name
  no rule gives, the one exception `OWNER_NAMED`.
- **What settling in the decision log does.** No census input reads a decision log: an entry
  settled there stays refused, and a refusal at the shared root is the fleet's, so the run is
  not `ready` while one stands (`checklist.md`: "Until then the census refuses its owner").
  No file is named the window's decision log; this file is where these are recorded.

### At the coordinator's two calls (the shared root's four)

The coordinator, owning both as engineering calls (nothing is lost: the final backup keeps
everything), asked for the three folders by shape and the commons wiki page by page to its last
writer, researched first. Read at `7e0d0fdfc`:

- **The three folders: where a shape rule can stand.** `survey.ts` `visitLevel` walks the
  shared root against `SHARED` (`fleetStores`, which the census and the bundle builder both
  call) and refuses a name no rule gives, as `shared/<name or #>`; it has no `other` there.
  The test the call needs is the one `hollowFiles` makes of a named `hollow` folder, inverted:
  every entry below, at any depth, is a folder (by `lstat`, a link unfollowed and not a
  folder). `ownerNamed(at, name)` is the precedent for a rule that holds at one level for a
  name no rule gives, decided in `rules.ts` and read by the walk. A name not UTF-8 is refused
  before any rule is asked, at every level, and stays so.
- **The commons wiki's writers.** `storage_accounting.py` `record_commons_writer` writes one
  `commons_writers` row per page (`rel_path`, its primary key, relative to the wiki root), the
  last writer's principal, the line-ending-insensitive SHA-256 of what they wrote
  (`_content_digest`) and `recorded_at`; `_commons_pages` charges a page to that writer only
  while the page's bytes still hash to it. So "last" is the row whose digest matches the page.
  Rows exist only since 2ffb29aef (2026-10-01): a page last written before has none. The log
  (`log.md`) has none by design (`record_commons_log` counts bytes per writer in
  `commons_log_bytes`), nor does `index.md`, which the wiki code rewrites.
- **Where those rows went: there were none.** The move rules `commons_writers` `owner` with
  no key column (`box_layout_migration.py`: `add(".storage_accounting.db", "pending
  commons_writers", "owner")`, no `principals`, `centers` or `references`, and it is in no list
  the later "historical joins" widen). Its census's table loop counts
  `refusals["attribution_rule_pending"]` for such a table whenever it holds a row; `ready` is
  `not any(refusals.values())`; `_build_cutover` (and `_owner_plan` before it) raises `cutover
  census refused` when not `ready`, and `_publish_cutover` runs only after it. So a completed
  move found the table empty (as of cea945a5f, the move's first version, unchanged since): no
  page of the shared wiki has a writer record, in an image or in the copy the move began
  from. The move's own report shows the count per copy: `.owner-
  cutover.json` (the journal at the shared root, which `SHARED` drops) keeps the census report
  (`journal.update(..., report=report)`), whose `tables` row
  `.storage_accounting.db/commons_writers` `total` is 0, or absent with the table. A row an
  image's `.storage_accounting.db` holds now was written in the box since, by the same code
  with the image root as its data root, so its `rel_path` is a page of that image's own `wiki`
  (which `ROOT` carries as the owner's), not of the shared one.
- **So per-page archiving cannot be done soundly in this PR.** The copy the census reads holds
  no record of who last wrote any shared page. A row of an image's own wiki can match a shared
  page only where the same text sits at the same path, which says the image's owner wrote that
  text in their wiki, not who wrote the commons page. Each of the 1489 files would be refused,
  `index.md` and `log.md` always. The copy the move began from held none either: the move
  would not run while one existed.

### At the coordinator's call on the commons wiki (option a)

Read at `bd70ae52d`, before the rule:

- **The shape to follow.** `.published/.tinyassets.db`, the commons' definitions, is a `drop`
  rule in `SHARED_OWN`: kept in the final backup alone, unread. `wiki` and `.wiki` at the shared
  root take the same: `named("wiki .wiki", drop(...))` in `SHARED_OWN`.
- **What a platform rule for `wiki` would change elsewhere.** `published(name)` is every name
  a rule of any kind but `user` gives, at any level; `ownerRuled` is a `user` rule's name
  that is not one. No name today is given by both (a probe of every level's rules found
  none), so `wiki` and `.wiki` would be the first, and a `drop` for them at the shared root
  would make both `published`. That would print `wiki` wherever it is refused, make the
  dotted `.wiki` a prefix base and both stems a `stem` row base (`fromPlatform` through
  `madeFrom`'s `published`, `PUBLISHED_STEMS`), so an owner's `.wiki-old`, `.wiki.bak`,
  `wiki.tmp` or `wiki.new` at the image root or a center's top, carried today as theirs
  (`OWNER_NAMED`), would be refused, though `wiki` and `.wiki` there are the owner's own
  folders (`ROOT`'s and `CENTER`'s `user` rules). The sound rule is the one `ownerRuled`
  already states (`census-host-read.md` decision 1: an owner's rule's names "are names an owner
  may choose"): a name any `user` rule gives is an owner's word, never `published`, whatever
  another level's rule does with it. With no overlap today, that changes nothing but these two.

### At review (`29e8cf386`)

The review's two findings, each checked against the code before any change:

- **The account of the move was untrue.** Read at main's `tinyassets/box_layout_migration.py`:
  `commons_writers` is `owner` with no key (line 254); the table loop counts
  `attribution_rule_pending` whenever such a table holds a row (702 to 704); `ready` is `not
  any(refusals.values())` (863); `_build_cutover` raises `cutover census refused` when not
  `ready` (2370 to 2372), and `_publish_cutover` runs only after it (2676 to 2677). It holds:
  the move never ran with a writer row present, so it dropped none; it found the table empty.
  Corrected in "Where those rows went", decision 5, `rules.ts`'s wiki reason and the PR body.
  The census report sits in `.owner-cutover.json` (`journal.update(..., report=report)`,
  2530), so the move's own `tables` row shows the count per copy. The drop stands: no page
  has a recorded owner either way. The restore pointer read a table a completed move proves
  empty; decision 5 now says what a page asked back comes from.
- **`MOVE_LEFT` was typed `hollow`, but the walk dropped the folder whole.** It holds: a
  `hollow` rule elsewhere walks its folder and refuses each file by place, and `visitLevel`
  read only that `moveLeft` answered. `MOVE_LEFT` is now a `drop`, and `visitLevel` takes it
  through its one rule lookup (`ruleOf(...) ?? leftByMove(...)`), so its kind is what the
  walk does with it. The test that named its kind failed first (it expected `drop`); the six
  `MOVE_LEFT` mutations were run again on the new shape, each failing as many tests as before.

## Decisions

1. **The consents store set aside is the store's own rule** (`rules.ts` `CENTER`,
   `.effector_consents.db.premigration`, `store("drop")`), from its one writer: old consents
   the old stack itself stopped reading, dropped as `.effector_consents.db` is. An exact name,
   as `ROOT`'s `.tinyassets.db.prebudgetrepair.bak` is: the suffix has one writer and one store,
   so no family. Settles the 4 `center/#` made from `.effector_consents.db`.
2. **The four locks' names before they were dotted drop at a center's top** (`CENTER`,
   `branch_tasks.json.lock`, `auto_ship_attempts.jsonl.lock`, `subscriptions.json.lock`,
   `bid_execution_log.json.lock`), from their writers before 1871d58cf and e09750aab: empty
   locks, as their dotted names (`PLATFORM_NAMES`) drop. Settles the 12 `center/#` made from
   `auto_ship_attempts.jsonl` and `branch_tasks.json`; the other two are the same writers'
   class, ruled on discovery (Fact 17), though `reh2` holds none.
3. **A session record's resume lock drops in a sessions folder** (`SESSIONS` `MINTED_IN`,
   `<32 hex>.lock`), from `agent_sessions.py` before cea945a5f, beside the records
   (`<32 hex>.json`) the same family already drops. Settles the 2 `sessions/#`.
4. **At the shared root, a folder no rule names whose whole tree holds folders alone is the
   move's leftover, dropped** (the coordinator's call, engineering: nothing is lost, the final
   backup keeps it). `rules.ts` `MOVE_LEFT`, a `drop` rule, where `moveLeft(at)` holds (the
   shared root alone), taken by `visitLevel` only for a folder every entry below which, at
   any depth, is a folder (`survey.ts` `leftByMove`, asked where `ruleOf` answers none), and
   then read as any `drop` is: left unread, whole. It is `rules.ts`'s second exception to "no
   default", beside `OWNER_NAMED`, and narrows decision 8 at the shared root to that shape. A
   folder holding any file, link or other entry, a file, a link and a name not UTF-8 are
   refused there as before, whatever the name. Settles the 3 `shared/#` folders holding no file.
5. **The commons wiki drops whole as the commons'** (the coordinator's call, option a):
   `wiki` and `.wiki` at the shared root, a `drop` in `SHARED_OWN`, the shape
   `.published/.tinyassets.db`, the commons' definitions, has; unread, carried to no one, kept
   verbatim in the final backup. Why, as the coordinator gave it: no writer record of a shared
   page survived the move (Research, "Where those rows went": it refuses while one exists), so
   no page has an owner to carry it to;
   naming one owner would hand every writer's text to a person who did not write it; the
   commons is no longer a product surface (`AGENTS.md` Direction drops the global goals
   engine); and nothing is lost, the final backup keeping it through its 14-day hold
   (`platform/deploy/platform.json` `final_backup`; deleted after it only on the founder's
   word). A page asked back comes from that backup verbatim; no record names its writer, so
   who receives it is the founder's word. Not owed work.
6. **A name any `user` rule gives is never `published`** (`rules.ts` `PUBLISHED_NAMES`,
   `OWNER_RULED`): it stays an owner's word, whatever another level's platform rule does
   with it, so `wiki` and `.wiki`, dropped at the shared root, are neither printed nor a
   base a derived name is refused by at the image root or a center's top (Research, "At the
   coordinator's call on the commons wiki"). No other name is given by both.

## The shared root's four, by count and kind

- **1, the commons wiki** (a name an owner's rule gives; a folder of 1489 files in 32 folders,
  1 MiB to 1 GiB, `index.md` and `log.md` at its top). The old stack's global wiki, which the
  move kept in place for the commons. Its pages name no author, and no record of a page's
  last writer exists (Research). Settled by decision 5. The shapes weighed: drop it whole
  (taken); archive it whole to one owner; per page from the copy the move began from (it
  held no record: the move would not run while one existed).
- **3, folders holding no file** (two dotted names no rule gives, one empty and one holding 3
  empty folders; one of a center id's characters holding 1 empty folder; 0 bytes each). What
  the move left of a folder it could not place (`unknown_dir`, every file unlinked), or a
  folder made since and emptied: the repo cannot tell which, and their names may be owners'.
  Nothing in them is a file. Settled by decision 4.

## Proof

Tests first, each run against the code before its change and failing there. Then
`npm run test -w import`: 11 files, 283 tests pass.

- Decisions 1 to 3, against main's `rules.ts`: both tests failed (the census refused all 6
  entries, `unknown_entry: 6`; `ruleOf` gave the consents copy no rule).
  - `guards/census.test.ts` "drops what the old code left beside its own files in a center
    and its sessions folder, and refuses a name one step off each": a center holding the
    consents copy (a store of the `effector_consents` table) and the four old locks, empty,
    and a sessions folder holding a resume lock beside its record: `ready`, no problem, none
    carried. Then a lock of a lock, another suffix and 31 hex: 3 `unknown_entry`
    (`center/#: 2`, `sessions/#: 1`).
  - `guards/rules.test.ts` "drops what the old code left beside its own files, by each
    writer's exact name ...": each name's rule where its writer wrote it and nowhere else; a
    resume lock of 31, 33 or capital hex, or with `.tmp` after, has none; nor does a copy of
    the consents copy, a lock's temporary or another case.
  - "refuses a copy the old code made of a store under any suffix" holds a copy of the
    consents copy (`.premigration.bak-1`) where it held the consents copy: refused still, as
    decision 12 says of a suffix no rule names.
- Decision 4, against `7e0d0fdfc`: the census test failed (`ready` false).
  - `census.test.ts` "drops a folder no rule names at the shared root whose whole tree holds
    folders alone, whatever its name, and refuses one holding a file, a link or anything
    else": an empty dotted folder, one holding 3 folders, one of a center id's characters
    holding a folder, and `.agents` (a platform name elsewhere) holding folders: `ready`. Then
    a file 3 folders down, a link below, a file at the top and a link to a folder of folders:
    4 `unknown_entry`, `shared/#: 4`.
  - "takes a folder of folders by its shape at the shared root alone": one in a sessions
    folder is refused (`sessions/#: 1`).
  - `rules.test.ts` "leaves a folder the move emptied of every file at the shared root to one
    named rule (`MOVE_LEFT`), there alone, never a default": `moveLeft` answers it at
    `SHARED` alone, and `ruleOf` still answers `null`.
  - Three tests used an empty folder at the shared root as their refused example (`.npm`,
    `old universe`, `notes` and `status`); each now holds a file, so each still tests what it
    did (a platform name out of place, a place and shape, no owner's name said).
- Decisions 5 and 6, against `bd70ae52d`: both tests failed (`unknown_entry: 2`; no rule
  for `wiki` at the shared root).
  - `census.test.ts` "drops the commons wiki at the shared root whole, unread and carried to
    no one": `wiki` and `.wiki` in `api/wiki.py`'s layout (`index.md`, `log.md`,
    `pages`, `raw`): `ready`, no problem, no page in any owner's tree.
  - `rules.test.ts` "drops the commons wiki at the shared root, and keeps `wiki` and `.wiki`
    an owner's word everywhere else ...": the shared root drops both, the image root and a
    center keep their `user` rules, neither is `published`, both are `ownerRuled`, and an
    owner's `.wiki-old`, `.wiki.bak`, `wiki.tmp` and `wiki.new` at the root and a center's
    top stay `OWNER_NAMED`.

## Mutations

Each run against `guards/rules.test.ts` and `guards/census.test.ts`, then restored (the diff
checked unchanged after); each failed a test:

| Mutation | Failed |
|---|---|
| No consents copy rule | 2 |
| The consents copy a `drop`, not its store's rule | 1 |
| No old visible locks | 2 |
| Only the two locks `reh2` held (no `bid_execution_log.json.lock`) | 2 |
| No resume lock rule | 2 |
| A resume lock of 31 or 32 hex | 2 |
| A resume lock of any case | 1 |
| A resume lock unanchored at its end | 1 |
| No folder of folders taken | 1 |
| `MOVE_LEFT` taken at every level | 3 |
| Only the folder's top level read | 2 |
| A link read as a folder | 1 |
| A file at the shared root's top taken | 3 |
| An empty folder alone taken (no folder below) | 1 |
| No commons wiki rule | 2 |
| `wiki` alone, not `.wiki` | 2 |
| `published` by platform rules alone (decision 6 undone) | 1 |
| `ownerRuled` leaving out a name a platform rule also gives | 1 |

## Untangle check

- Each rule sits where its kind is ruled: the consents copy beside the consents store in
  `CENTER`, the old locks in `CENTER` beside the rules the centers' writers' names take, the
  resume lock in `SESSIONS` `MINTED_IN` beside its record's family. No second list: the names
  the census may print are still `rules.ts`'s own, and `published` now holds the five exact
  names, which are the platform's.
- One shape for a folder the move left, named once: `MOVE_LEFT` in `rules.ts` beside
  `OWNER_NAMED`, held where `moveLeft(at)` says, as `ownerNamed(at, name)` is; `visitLevel`,
  the one walk the census and the bundle builder share (`fleetStores`), asks it for a name no
  rule gives, through the same rule lookup, so a `drop` it is read as every `drop` is.
  `ruleOf` never answers it, so nothing that asks whether a rule claims a name is misled.
  `rules.ts`'s header names both exceptions.
- The commons wiki is one `named` row in `SHARED_OWN`, beside the commons' other drops. The
  one statement of what an owner's word is (`OWNER_RULED`, every `user` rule's name) is
  now what `PUBLISHED_NAMES` is read against, so the two cannot overlap and no name is both
  printed and withheld; before, `OWNER_RULED` was derived from `PUBLISHED_NAMES` and a name
  both kinds give would have been published silently.
- No default: each rule is an exact name, a writer's grammar, or the one named shape; a folder
  holding anything but folders is refused as before.
- Stale tests changed, not kept: the suffix test's consents copy, now ruled, is a copy of that
  copy; three tests' empty shared folders, now dropped, each hold a file.
- No special case, shim, fallback or test-only hook added.

## Checked and left

- `describe.ts` needs no word for these: each shape named its writer's base and suffix family
  or its generic shape, which is what settled it.
- The derived-name sweep (`census-ready.md`, "Derived names") covered the `.lock` and
  `.premigration` suffixes as families of a platform name, refused by design; these rules are
  its settling, not a gap in it. `census-host-read.md`'s research of the sessions folder's
  history missed the resume lock; it is corrected here, not there.
- The dotted locks' rule (`PLATFORM_NAMES`) and the old names' stay apart: one is
  `classify`'s platform list, the other names history's writers.
- `MOVE_LEFT` drops a folder of folders without a count in the report, as every `drop` and
  `hollow` folder is: nothing in it is a file, and the final backup keeps it.
- A name not UTF-8 at the shared root is refused before any rule is asked, at every level, and
  stays so whatever it holds.
- `census-ready.md` decision 8 now points to decision 4 for the shared root's folders of
  folders; `census-ready-2.md`'s `hollow` (decision 2) is unchanged: a named folder there is
  walked file by file, a folder of folders under any other name is dropped whole.
- `census-ready.md` decision 4 (what `published` is) points to decision 6, and
  `census-ready-2.md`'s "Checked and left" on the shared wiki points to decision 5.
- `daemon_wikis` is not ruled at the shared root: the move kept only `wiki` and `.wiki` there
  (`classify`'s `published`), and `reh2` holds none.

## Owed

None of its own. `census-ready.md` owes the operator's census that shows all 22 gone.
