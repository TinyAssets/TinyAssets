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
  record is the platform's. The move placed `commons_writers` rows `owner`
  (`box_layout_migration.py`, `add(".storage_accounting.db", "pending commons_writers",
  "owner")`), so each image's `.storage_accounting.db` holds its owner's rows; `ROOT` drops that
  store whole.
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
4. **The shared root's 4 are not settled here.** None is a platform file a rule can name from
   its writer, and no recorded decision settles them (Research: decision 8 refuses a name no
   rule gives at the shared root; `census-ready-2.md` leaves the commons wiki to a read of
   whose each page is; `rules.ts` holds no default for an unnamed entry). Each is recorded
   below by count and kind, with the question it leaves, owed in `census-ready.md`.

## The shared root's four, by count and kind

- **1, the commons wiki** (a name an owner's rule gives; a folder of 1489 files in 32 folders,
  1 MiB to 1 GiB, `index.md` and `log.md` at its top). The old stack's global wiki, which the
  move kept in place for the commons. Its pages name no author; the last writer of each is in
  the `commons_writers` rows the move put in each writer's image (`.storage_accounting.db`,
  which `ROOT` drops whole), and a page with none was charged to the platform. Open: what the
  import does with it. The choices the code allows: archive each page to its last writer read
  from every image's `commons_writers` (the shape `census-ready-2.md` decision 5 gave the
  commons' branch versions, by `rowid` there and by `rel_path` here), with a page no record
  names refused or dropped; archive it whole to one owner; or drop it (kept in the final
  backup, as `.published/.tinyassets.db`, the commons' definitions, is). Fact 9 bears on all
  three: the pages are what owners' agents wrote.
- **3, folders holding no file** (two dotted names no rule gives, one empty and one holding 3
  empty folders; one of a center id's characters holding 1 empty folder; 0 bytes each). What
  the move left of a folder it could not place (`unknown_dir`, every file unlinked), or a
  folder made since and emptied: the repo cannot tell which, and their names may be owners'.
  Nothing in them is a file. Open: whether the shared root takes a folder that holds no file,
  whatever its name, as the move's leftover (a rule by shape, `hollow`'s for an unnamed folder,
  so a file there later is still refused), which decision 8 and `rules.ts` refuse as written.

## Proof

Tests first, run against main's `rules.ts` before the rules: both new tests failed (the census
refused all 6 entries, `unknown_entry: 6`; `ruleOf` gave the consents copy no rule). Then the
rules: `npm run test -w import`, 11 files, 278 tests pass.

- `guards/census.test.ts` "drops what the old code left beside its own files in a center and
  its sessions folder, and refuses a name one step off each": a center holding the consents
  copy (a store of the `effector_consents` table) and the four old locks, empty, and a sessions
  folder holding a resume lock beside its record: `ready`, no problem, none carried. Then a
  lock of a lock, another suffix and 31 hex: 3 `unknown_entry` (`center/#: 2`,
  `sessions/#: 1`).
- `guards/rules.test.ts` "drops what the old code left beside its own files, by each writer's
  exact name ...": each name's rule where its writer wrote it and nowhere else; a resume lock
  of 31, 33 or capital hex, or with `.tmp` after, has none; nor does a copy of the consents copy,
  a lock's temporary or another case.
- "refuses a copy the old code made of a store under any suffix" holds a copy of the consents
  copy (`.premigration.bak-1`) where it held the consents copy: refused still, as decision 12
  says of a suffix no rule names.

## Mutations

Each run against `guards/rules.test.ts` and `guards/census.test.ts` (90 tests), then restored
(the diff checked unchanged after); each failed a test:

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

## Untangle check

- Each rule sits where its kind is ruled: the consents copy beside the consents store in
  `CENTER`, the old locks in `CENTER` beside the rules the centers' writers' names take, the
  resume lock in `SESSIONS` `MINTED_IN` beside its record's family. No second list: the names
  the census may print are still `rules.ts`'s own, and `published` now holds the five exact
  names, which are the platform's.
- No default: each rule is an exact name or a minted family by its writer's grammar; the shared
  root's 4 are left refused rather than taken by shape.
- A stale test changed, not kept: the suffix test's consents copy is now ruled, so it holds a
  copy of that copy, the shape it was there to refuse.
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

## Owed

None of its own. `census-ready.md` owes the census that shows the 18 gone and the shared
root's 4, with their question.
