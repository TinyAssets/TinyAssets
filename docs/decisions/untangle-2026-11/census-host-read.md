# census-host-read as built (2026-12-20)

`untangle/census-host-read`: how the import window's operator, an agent with no SSH key to the
import host, settles the census's `#` entries and proves the drain. The rehearsal census on
`reh2` (Actions run 50562970643, main `303d1606f`) read `ready: false`: `pending_work: 1` (the
rehearsal's backup was taken with a box awake) and `unknown_entry: 22`, all `#` (`center/#: 16`,
`sessions/#: 2`, `shared/#: 4`). `checklist.md` had a person read each one on the host over SSH.
The research came first, as its own step (Fact 14): `platform/import/` and the workflow at
`303d1606f`, then the old stack's code (`tinyassets/`, read only) and its history.

## Research

- **Where a `#` comes from** (`survey.ts`). `unknownAt` prints a refused entry's name only when
  a platform rule gives that exact name somewhere (`published`); every other name is its digest.
  So `#` is, at a center's top (`visitLevel` with `CENTER`, its `other` handing a name to
  `OWNER_NAMED` unless `ownerNamed` refuses it): a name not UTF-8, or a name made from a
  platform file's name (`fromPlatform`, `census-ready.md` decision 12: an orphan log, a copy,
  a temporary, a lock), since every other name there is carried as the owner's. In a sessions
  folder (`SESSIONS`, no `user` or `other`) and at the shared root (`SHARED`): any name no rule
  of that level gives and no platform rule gives exactly. Below a `hollow` folder, any file.
- **What the old code writes in a sessions folder** (`.agent-sessions/<center>/`). Every writer
  that joins a name onto `agent_sessions._records_dir` or `RECORDS_DIR` (`agent_activities`,
  `agent_activity`, `agent_steering`, `harness_history`, `conversation_pending`,
  `bound_requests`, `owner_control`, `control_plane/continuations`) writes a name `SESSIONS`
  rules already. One more is in history: `agent_sessions.save`, removed at `cea945a5f`, wrote
  each record through `tempfile.mkstemp(dir=<the folder>, prefix=".record-", suffix=".tmp")`
  and renamed it over `<32 hex>.json`. A box stopped between the two (the `except` does not run
  on a kill) leaves `.record-<8>.tmp`, Python's eight temporary-name characters. No rule names
  it, so it is a `sessions/#`.
- **What the old code writes at the data root, now the shared root.** Two writers there mint a
  temporary no rule names: `cutover_control._write` (`mkstemp(prefix=".cutover-")` beside
  `.ordinary-admission.json`) and `restore_recovery.write_layout`
  (`mkstemp(prefix=".platform-layout-")` beside `.layout.json`). Both records are `SHARED`
  drops. In the broker's state, `broker/fence.py` writes `.fence.<8>` beside `fence.json`, a
  drop. The move's own `_atomic_json` writes `<name>.<pid>.tmp` beside `.owner-cutover.json`,
  a name made from a platform file's name, which the derivation already reads as the
  platform's. The other `mkstemp` writers sit inside folders ruled whole (`.provider-authority`,
  the broker's vaults) or outside the data root (`.cutover-rollback-`). The rest a `shared/#`
  can be: a name `ROOT` rules as the owner's (`wiki`, `.wiki`, `daemon_wikis`, kept in place
  for the commons, `census-ready-2.md`), a folder the move left of an old universe, whose name
  an owner chose, or a name made from a platform file's name.
- **What the old code writes at a center's top under a derived name.** `census-ready.md`'s
  "Derived names" table is the sweep: SQLite's logs, backup copies, temporaries
  (`mkstemp(prefix=<name>.)`, `subscription_lease.py`'s `.<name>.<8>.tmp`, `with_suffix`),
  locks. Each is refused by decision 12 and settled by a rule from the writer: what decides it
  is which platform name it is made from and which suffix family was added, never the tag.
- **What may leave the host.** The census's job output reaches the log only through
  `copy release` (`copy.ts`), which withholds any output holding a principal, an owner's key
  (`sha256(principal)[:16]`, the per-owner table's key) or the copy's path. So a description
  keyed by the owner's digest prefix would never leave the host; owner ordinals and counts may.
  `checklist.md`'s rule: an entry is settled by its count and kind, never its name.
- **What the backup's time is.** `manifestOf` holds the archive's name to
  `tinyassets-data-<UTC stamp>.tar.gz`, so an entry's age can be read against the backup
  without any new input.
- **The drain read.** It needs root on the old droplet (the broker's store is in the Docker
  volume). `install-host-services.yml` already reaches the droplet with `sudo` and, dispatched
  with `run_backup`, starts `tinyassets-backup.service` (the unit the census's manifest comes
  from) and verifies it. It reinstalls the same host services every deploy installs first, under
  the host-mutation lock. The import window's workflow reaches no production host, by design.
- **A fresh rehearsal backup.** `census` reuses a run's copy once made (`window.sh`), so a new
  backup needs `clean` of `reh2`, then `census` (a new copy of the store's newest manifest).
  Without the window's stop, a box can wake at any time: the read says whether one holds work
  just before the backup, and the census's `pending_work` says so of the copy itself.

## Decisions

1. **The census's report describes every placed problem** (a new field, `described`, replacing
   `unknown_entries`): each `unknown_entry`, `unknown_center` and shared `orphan_row`, by its
   code, its level (`withoutDigest`) and its shape, tallied. A shape is words from a closed
   vocabulary (`describe.ts`), so it holds no path, no content and no name an owner may have
   chosen, a rule's included. The one name a shape may say is a platform rule's (`published`),
   which `census-ready.md`'s decision 5 already prints where it finds one unruled:
   - the name, never itself: `a name not UTF-8`; `a name a platform rule gives` (`at` names
     it already) or `a name an owner's rule gives` (`ownerRuled`: an owner's rule's names,
     such as `notes` or `workspace`, are names an owner may choose, so `published` leaves them
     out and so does the shape); `made from <base>` (the platform name `fromPlatform` found,
     now returned), said only when that base is `published` and the entry is no unknown
     center, whose name is the owner's, else `made from a platform name`, and the suffix's
     family (SQLite's log or super-journal, a backup copy, a temporary, a lock, a digest, or
     another suffix, never its text); or a generic shape (64 or 32 hex, a UUID, a dotted name
     ending in Python's eight temporary-name characters, a center id's characters, another
     name), with a leading dot and an extension from a closed list of common ones, so a name's
     own text never is said;
   - what it is: a file (its size's bucket; a SQLite store, with how many tables and which
     ruled store's table set holds all of them), a folder (files, folders and stores below,
     their bytes' bucket, how many names at its top a center's or a sessions folder's rules
     give), a link, or another kind;
   - its age: the file's, or the newest below a folder's, against the backup's stamp, by bucket;
   - for an orphan row, its actor's kind: an empty actor, `host`, `system`, the platform beyond
     its selector, a principal no identity holds, a universe no image records, one recorded only
     after the row, one whose records name no holder, or two holders'.
2. **Part of `census`, not a new mode.** A `describe` mode would mount every image again to
   say what the census already walked, and add a mode to the workflow, `window.sh` and the
   guards. The shape leaves through the same report and the same `copy release`, so the privacy
   rule holds the same way: words, counts and platform rules' names only. The per-owner table
   on the host keeps each `place` line for a read by hand.
3. **The shape is made where the problem is** (`survey.ts`, one helper for a refused entry),
   beside its `place`, so a placed problem always carries both and the report reads neither the
   disk nor the rules again. The backup's time reaches it as one argument (`backupTime`, from
   the manifest's stamp, `backup.ts`).
4. **The minted temporaries the research found are ruled now**, each a drop, from its writer
   (`rules.ts` `MINTED_IN`): `.record-<8>.tmp` in a sessions folder; `.cutover-<8>` and
   `.platform-layout-<8>` at the shared root; `.fence.<8>` in the broker's state. Each is a write
   a stop cut short of a record that drops.
5. **The drain read is printed by the backup that follows it.** `install-host-services.yml`'s
   backup step (dispatched with `run_backup`) prints the read, the same query the checklist
   held, right before it starts the backup, then takes and verifies it as before. It refuses
   nothing: the census's `pending_work` is the authority on the copy, and a backup taken while a
   box holds work is retaken. The query now lives there alone, and `checklist.md` points to it.
   So the agent operator gets a backup and the read beside it by one dispatch. A read that
   printed no work kind says no box held work just before the backup, not that none woke
   between the two; the census's `pending_work` says whether the copy holds work.
6. **What needs the founder.** Nothing here needs a founder act or spend: one more full backup
   in the store the nightly backup already writes is small spend (Fact 4), and the dispatch
   installs what every deploy installs. If a box never sleeps without the window's stop (the
   read prints the same kind on every try), a drained rehearsal backup needs the stop, which is
   the founder's window: the proof then waits for it.

## Checked and left

- The per-owner table's `place` lines stay: a person with the host's key can still read an
  entry the shape cannot settle, and the decision log names that as the fallback.
- A shape is a description, not a rule: a refused entry stays refused until a rule or the
  decision log settles it.
- Owner ordinals are left out of the shape: an entry is settled by count and kind, and the
  ordinals would split the tally without changing a ruling.
- Each word source in `describe.ts` was swept for anything an owner chose (review of #6156,
  which found the first version printing any rule's name, an owner's rule's and a platform
  name's stem included, as `a name the rules hold: <name>`). A name is said only by its kind,
  and a base only when `published`, never an unknown center's. A suffix is said only by its
  family. An extension is said only from a closed list of common ones, so it is no more the
  owner's text than a size's bucket. An unknown store's tables are said only by count and by
  which ruled store's set holds them all; the store names come from `TABLED_STORES`, platform
  rules alone. A folder is said only by counts, and an actor by closed words.
- A store that does not open is told by SQLite's own error (`backup.ts` `storeRefused`); any
  other error is rethrown (Fact 8). The same narrowing replaced the two bare catches around
  `openStore` and `intact` in `survey.ts` `checkStore`, which turned a bug into `integrity`.
  `systemError` has one copy, in `backup.ts`.

## Proof

`npm run test -w import`: 11 files, 276 tests pass. `guards/census.test.ts` asserts the exact
`described` of a copy holding every kind: a file, a folder, a store, a derived name, an owner's
actor. The report holds no name, place, suffix text, content or digest. A test fails first on
the first version: an unknown center named `workspace`, shared-root folders `notes` and
`status`, `status.tmp` (made from a stem), a misplaced `status.json` and a sessions entry
`.tinyassets.db.bak`, whose shapes printed `a name the rules hold: workspace` and the like. All
four temporaries drop, and a name one character off each is refused: `.record-` with nine
characters, `.cutover-` in capitals, `.platform-layout-` with seven and `.fence.` with nine.
Each mutation below was run against `census.test.ts` and restored, and each failed a test:
- no `.record-` rule;
- `.cutover-` of any case, `.platform-layout-` of 7 or 8, `.fence.` of 8 or 9;
- the backup's month unshifted;
- an owner's rule's name printed;
- a platform rule's name printed;
- an unknown center's base printed;
- any base printed, a stem's included;
- no base ever printed;
- an owner's rule's word dropped.

The first version's mutations, also each failing a test, were: no `.cutover-` or `.fence.`
rule, a temporary of 8 or more characters, two universe reasons swapped, and the shape left out
of the report. The drain read was run on a sample table (`running 2`, `snapshot 1`); it has
not run on a host.

## Owed

None of its own. The live steps this PR opens are owed where they were: `census-ready.md`'s
two new lines (the 22 `#` entries settled from `described`; the proof run) and
`census-ready-2.md`'s new line (each `#` entry's shape settles it with no read of its `place`
line on the host).
