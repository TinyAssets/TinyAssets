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
