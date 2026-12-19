# census-ready-2 as built (2026-12-19)

`untangle/census-ready-2`: the rulings `census-ready.md`'s first owed line asked for, after the
re-census of `reh2` (Actions run 50547805271, main `bd964b4b5`) returned `ready: false` with
`unknown_entry: 51` and `pending_work: 1`. Its `unknown_entries`: 23 platform names out of
place, each in one place (4 at a center's top, 3 in a sessions folder, 16 at the shared root),
and 28 counted by level alone (`center/#: 22`, `sessions/#: 2`, `shared/#: 4`). `owner_named`
counted `root: 27, center: 4`: carried as the owner's (`census-ready.md` decision 8), not
problems. The research came first, as its own step (Fact 14): the report, then the old stack's
code that writes each name, read here at main `bd964b4b5` (`tinyassets/`, read only).

## Research, in short

- **The shared root was the data root.** Before the owner-box move the shared volume's root
  was the old stack's data root. `box_layout_migration.py` moved each owner's entries into
  their image, then unlinked, file by file, what its census (`_census_files` `classify`)
  dropped or regenerated (`_publish_cutover`, `discarded_files`); it removed whole only each
  center's own folder, `.agent-sessions/<center>`, `.universe-sidecars/<center>`, `runs`, the
  CLI homes, `.platform/credential-vaults` and `.boxhost` (`_remove_tree`). So the folders
  that held dropped files stay, and so do the names it placed `published`: `wiki`, `.wiki`,
  `.published` and `.command-center-packages`, kept in place for the commons.
- **The data root's own names are one list already.** `storage_accounting.py` `ROOT_ENTRIES`
  names every entry of a data root with its kind. The shared root's 10 runtime folders
  (`.agent-turn-runners`, `.consumer_liveness`, `.delivery-locks`, `.executors`, `.owner_tree`,
  `.platform`, `.run-execution-locks`, `.run-file-custody`, `.run-file-operation-locks`,
  `.universe-tool-slots`) are all in it, and all in `rules.ts`'s `ROOT` runtime list already:
  the image root is the owner box's data root (`owner_runtime.py`).
- **What the move did with each of the 10** (at the review of `b04e6de69`, `_census_files`
  `classify`). Seven are in its `regenerated` set (`.agent-turn-runners`, `.consumer_liveness`,
  `.delivery-locks`, `.owner_tree`, `.run-execution-locks`, `.run-file-operation-locks`,
  `.universe-tool-slots`): every file under them platform runtime, unlinked. The other three
  it read file by file. In `.run-file-custody` (accounted "uploads (blobs)") only
  `.blob-root.lock` is regenerated; each upload, `<id>.body`, went to its owner's image
  (`blob_targets`) or was unlinked. In `.executors` only `<id>/.codex/config.toml` (CLI
  state) was dropped. In `.platform` the agent homes, the credential vaults and the
  `external-agent-refresh-<hex>` locks were dropped or removed, and a command center's
  trusted state (`command_center_layout.py`: `.platform/cc-<ulid>/`) is none of those. Any
  other file in the three was `unattributed`, and the move refused to run while one was
  (`unattributed_files`). So after a finished move they hold folders alone, but for the
  custody's lock; a file there now was written since, or is one no rule placed. The same
  holds for `.agent-sessions` and `.universe-sidecars`, whose files went to owners or were
  unlinked. `.scoped-reset-staging` (an operator reset's staged home) and the data root's
  other runtime names were not in `regenerated` either.
- **The move's own copies of what was published.** `_build_databases` and
  `_database_target` wrote the rows its census placed `published` into `.published/<store>`:
  the public rows of `.runs.db`'s `branch_versions` into `.published/.runs.db`, and
  `packages.db`'s `blobs` and `package_versions` into
  `.published/.command-center-packages/packages.db`. The first is the only copy of each
  owner's public branch versions from before the move (their image's `.runs.db` holds what
  they published since); the second is the commons' catalogue.
- **Whose a public branch version is** (at the review of `b04e6de69`). The move marked a
  public row `published` before any owner check (`box_layout_migration.py`, the
  `branch_versions` `public` test), so `.published/.runs.db` holds every public row whoever its
  `publisher` is. `publish_branch_version` charges a version to its publisher by
  `storage_accounting.py` `account_for_actor`: a person is their own account, `universe:<id>`
  is the universe's owner (`universe_owner.py` `owner_of`), and the host, `system` and an empty
  actor are no account. Its callers pass the request's credential-checked subject
  (`api/branches.py` `_request_branch_actor`, `api/publish_requests.py`, `api/evaluation.py`),
  or `"platform"` for the platform's own default selector (`selector_dispatch.py`,
  `DEFAULT_SELECTOR_BRANCH_DEF_ID`); the parameter's default is `""`. A center's name in an
  image is the universe's id: the move made each image's centers list from the universes it
  admitted (`Centers(tree).create`).
- **The broker's outbound proxy.** `outbound_connections.py` `broker_dispatch_config` keeps
  each grant's egress proxy state and `audit.jsonl` at `.outbound-proxy/<sha256 of the grant>/`
  beside the ledger, `.broker/outbound.db`.
- **A universe's legacy stores.** `storage_accounting.py` names `checkpoints.db`,
  `knowledge.db`, `story.db`, `episodic.db`, `temporal.db`, `versions.db`,
  `draft_versions.db` and `promises.db` the "legacy single-tenant domain store"; the old API
  reads them in a universe's folder (`api/universe.py` `<udir>/story.db` and `knowledge.db`,
  `api/status.py` `<udir>/checkpoints.db`, `storage/__init__.py` `_SUBSYSTEM_PATHS`), which
  the move carried as a center. `rules.ts` ruled only `checkpoints.db`, and only at the root.
- **The legacy rules.** `rules.db` is the "untouched legacy rule source"
  (`storage_accounting.py`), at a center's top (`command_center_layout.py`
  `PLATFORM_DB_NAMES`, ruled there) and in its sessions folder (`agent_activities.py`:
  `.agent-sessions/<universe>/agent-activities.db` "beside rules.db"), where `SESSIONS` named
  none.
- **`outbound.db` at a center's top.** `ConnectionLedger` opens the path its caller gives;
  callers at `dfb596a96` gave `<base>/outbound.db` (`source_connect.py`,
  `discovery_snapshot.py`). Which one gave a center's folder is not pinned; its tables are the
  ledger's either way.
- **What `#` can be.** At a center's top, since `census-ready`'s decision 8, an owner's name is
  carried, so `center/#` is a name not UTF-8 or one made from a platform file's name
  (`census-ready.md` decision 12). At the shared root and in a sessions folder, any name no
  rule gives that is not a platform name. From the code, `shared/#` may hold `wiki`, `.wiki`
  or `daemon_wikis` (kept in place, ruled only at the root as the owner's), or what the move
  left of the old universes' folders, whose names owners chose. None can be told from the repo.
- **Where the operator reads them.** The table on the host named each by its digest alone, so
  the operator had to hash each name in the copy to find it.
- **`pending_work`'s order.** `checklist.md` already orders the window's stop, then "Then every
  box sleeps, its snapshot published, before the backup" (the drain read), then the backup by
  hand, then `census` (`census-ready.md` decision 6; `tasks.md` Step 10). A rehearsal stops
  nothing, so its 1 is the live box's: no fix.

## Decisions

1. **The names whose every file the move regenerated drop whole, at both roots**
   (`rules.ts` `MOVE_REGENERATED`, the move's `regenerated` and `dropped_roots`): the seven
   lock and liveness folders above are rulings of this one shape. `DATA_ROOT_RUNTIME`, the
   image root's runtime list, is it and the data root's other runtime names; at the shared
   root only `MOVE_REGENERATED` fills what `SHARED`'s own entries leave unruled, so a staged
   reset or a ledger there is refused, not dropped.
2. **A folder the move emptied holds no file** (a new rule kind, `hollow`): `.agent-sessions`,
   `.universe-sidecars`, `.executors` and `.platform` at the shared root may hold folders at
   any depth, and each file, link or other entry in them is refused (`unknown_entry`, placed
   on the host), never dropped. `.run-file-custody` there is a folder whose one rule is
   `.blob-root.lock`, dropped; an upload left in it is refused. `.command-center-packages`
   (published blobs, which drop with the commons as each image's `blobs` do) drops.
3. **`.broker/.outbound-proxy` drops** with the ledger's grants it serves.
4. **`.published/.command-center-packages` drops**: the commons' copy of the catalogue, as each
   image's `packages.db` catalogue tables do.
5. **`.published/.runs.db`'s `branch_versions` is archived to each owner, their rows alone, as
   the old stack charged them**: a new rule shape, `owned(table, RowOwner, why)`, a shared
   store whose rows each name an actor (`publisher`). Once every image is read, the survey
   gives each distinct actor out (`attributeOwned`): to the imported owner whose principal it
   is, or whose centers list holds `universe:<id>`'s center (one owner only); the builder
   copies exactly those actors' rows (`tablesCopy`, `WHERE "publisher" IN (...)`), at
   `imported/.records/shared/.published/.runs.db`, listed in the README. The store's
   `archive` count in the report is the sum of those rows, what the bundles copy (the
   exclusion list's owners aside, as for any store of theirs); its `drop` count is the next
   two:
   - the platform's own rows, only `publisher` `platform` on the default selector's
     `branch_def_id`: the selector the old platform published for itself, which nothing now
     runs. Dropped and counted (`shared_rows` `platform`).
   - a withheld owner's rows (an erasure fact names the principal, or its identity is
     withheld): withheld as everything of theirs is. Counted (`withheld`).

   Every other row is refused, never dropped: one `orphan_row` per actor, by its digest, its
   place the store, on the host alone (`host`, `system`, `""`, the platform beyond its
   selector, a principal no identity holds, a center no imported owner or two hold), counted
   in `orphan_rows` `shared_rows` and `shared_rows` `orphan`. Rejected: a named drop for the
   host's and the empty actor's rows. Nothing in the code shows them the platform's own data
   rather than a person's (a host call carries the operator's subject), so they are read on
   the host. Its file size is the archive's upper bound, as for any table archive.
6. **The legacy domain stores are one list** (`LEGACY_DOMAIN`) at `ROOT` and `CENTER`:
   `checkpoints.db` drops (run checkpoints, as `.langgraph_runs.db`); `knowledge.db`,
   `story.db` and the other six are archived (the owner's memory, kept verbatim, Fact 9).
7. **`rules.db` is archived in a sessions folder** as at a center's top (`LEGACY_RULES`, one
   rule for both).
8. **`outbound.db` at a center's top drops**: the same rule as the broker's (`OUTBOUND`,
   credentials; every owner connects again).
9. **The table on the host says where each refused entry is.** Each `unknown_entry` and
   `unknown_center` problem carries its path (`Problem.place`, never in the report); the table
   writes it on a `place <at>` line, from the run's work folder, as JSON text or `hex:` and its
   bytes (`census.ts` `placeIn`). `checklist.md` says how to read them on the import host and
   how each is settled. The `#` entries stay refused by their digest until then.
10. **No owner data is dropped unread here.** Every store with an owner's rows is archived
    (`knowledge.db`, `story.db`, the legacy six, both `rules.db`, `.published/.runs.db`); what
    drops is runtime, credentials, the commons' catalogue, the platform's own selector, a
    withheld owner's rows, or folders the move emptied, each counted.

## Proof

Tests first: the tests below were written or changed and run against the code as it was: 7
failed, each for the missing ruling, archive or `place` row it asserts. Then the code: `npm run
test -w import`, 11 files, 270 tests pass (265 before). The import's TypeScript checks clean.

- `guards/census.test.ts` "drops what the owner-box move left in the shared root...": every
  shared name above, with files below, `ready`.
- "archives the legacy domain stores and the old rules where a center or its sessions kept
  them...": the stores report and each archive's path.
- "archives each owner's own rows of the commons' copy of their published branch versions...":
  two owners' rows counted apart, a third owner none.
- "names where each refused entry and each unknown center is in the copy...": a name not
  UTF-8 (`hex:`), a derived name, an unknown center, a shared `#`, each placed in the table
  and none in the report.
- `guards/bundle.test.ts` "archives each owner's rows of the commons' published versions...":
  the bundle's file holds that owner's rows alone, and the README lists it.
- `guards/rules.test.ts`: a shared store is archived only by its owner column, an image's
  never by one. `guards/old-tables.json` records `.published/.runs.db`'s table.

At the review of `b04e6de69` (merged with main `39382b672` first), tests first again: 4 failed
against that head. Then the code: 11 files, 272 tests pass.

- `census.test.ts` "archives each owner's own rows ... by their principal or a center of
  theirs ... and counts apart the platform's own and an erased owner's": `universe:<center>`
  rows reach the center's owner, a retired center's too; a tombstoned principal's and an
  erased admission's rows are withheld; the selector's row is the platform's; still `ready`.
- "refuses each row of a shared store it can give no imported owner ...": `host`, `system`,
  `""`, an unknown principal, `universe:` of a center no one holds and of one two owners
  hold, and `platform` beyond its selector: 7 `orphan_row` for 8 rows, not ready, each placed
  on the host, no digest in the report.
- "refuses a file in a shared folder the move emptied, an upload left in the shared run-file
  custody, and a data root name the move did not regenerate ...": 7 `unknown_entry`, each
  placed. The leftovers test now holds folders alone there, and the custody's lock.
- `bundle.test.ts` "... as many as the census counts": the bundles' rows, `universe:` rows
  among them, sum to the census's `archive` count.

## Mutations

Each run against `guards/census.test.ts`, `guards/rules.test.ts` and
`guards/bundle.test.ts` (108 tests), then restored (the import's diff checked equal after):

- `tablesCopy` keeping every row of a shared store: 1 fails.
- `archiveOwned` counting every row, not the owner's: 2 fail. No shared store archived to
  owners: 2 fail.
- `SHARED` without the data root's runtime names: 1 fails. `CENTER` without the legacy domain
  stores: 2 fail; without `outbound.db`: 1. `SESSIONS` without `rules.db`: 1.
- `.broker` without `.outbound-proxy`: 1 fails. `SHARED` without `.agent-sessions` and
  `.universe-sidecars`: 1; without the kept package blobs: 1. `.published` without the
  packages' copy: 1.
- No `place` row in the table: 1 fails; the place not cut to the copy: 1; an unknown
  center's place left out: 1.

At the review of `b04e6de69` (110 tests), each caught:

- `tablesCopy` keeping every row: 1 fails. `universe:` not read: 2; a center two owners hold
  given to the first: 1; an owner's archive counting every row: 2; the store's count left
  whole: 3; an erased owner's principal attributed: 1.
- An orphan actor counted but not refused: 1 fails; its place left out: 1. Withheld rows not
  read as withheld: 2. The platform's rows by actor alone: 1; none: 1.
- `hollow` folders dropped: 1 fails; refusing only at their top: 1. `.executors`,
  `.platform` or `.agent-sessions` dropped whole: 1 each. The custody dropped whole: 1;
  without its lock: 2. `SHARED` filled from every data root runtime name: 1.

## Untangle check

- One list, two levels: `MOVE_REGENERATED` is the move's own list, part of `ROOT`'s
  `DATA_ROOT_RUNTIME`, and serves `SHARED`, so a name ruled once is ruled at both. `SHARED`
  takes from it only what its own entries do not rule (`Object.hasOwn`), so no name holds
  two rules.
- One rule kind for every folder the move emptied (`hollow`), not a list of each one's
  expected leftovers; `visitLevel` reads it in one branch (`hollowFiles`).
- One attribution: `attributeOwned` reads the actor as `account_for_actor` did, once every
  image is read, and gives the builder the same actors the census counted, so the two cannot
  disagree. The platform's own rows are data on the rule (`RowOwner` `platform`), not a
  branch in the code.
- One rule each, shared: `LEGACY_DOMAIN` (root and center), `LEGACY_RULES` (center and
  sessions), `OUTBOUND` (broker and center).
- One new shape, not a special case: `owned` is a `StoreRule` with its `owner` column; every
  other store's is null. The survey's one archive list and the builder's one table copy read
  it; the bundle and the README need no branch of their own.
- One place for a problem's path: `Problem.place`, set where the problem is made; the table's
  one function (`placeIn`) prints it. The report reads none of it.
- No shim, fallback or test-only hook added.

## Checked and left

- `.published/.tinyassets.db`, the commons' published definitions, still drops unread
  (`rules.ts`), as `s6-app-serving-2.md` records; the listings it holds are owed on
  `s6-app-serving.md`'s `untangle/s6-listings` line, by author, as decision 5 does for branch
  versions. Not owed again here.
- The shared root's `wiki`, `.wiki` and `daemon_wikis`, if any of the 4 `shared/#` are they,
  are the commons' pages, ruled only at the root as the owner's. Whether any exists, and whose
  each page is, is read on the host first; ruling them blind could carry one owner's page to
  another or drop it.
- At the image root, `.run-file-custody` (where the move put each owner's uploads,
  `blob_targets`) and `.platform` still drop whole as runtime, as before this PR; whether
  either holds what the owner uploaded or set is owed below, not ruled blind here.
- `.broker/.outbound-proxy`'s `audit.jsonl` the move kept as the broker's (`classify`:
  `broker`); it drops here with the grants it audits, as every outbound grant does.
- `pending_work: 1`: the window's order already handles it (Research); only a run whose backup
  is taken with every box asleep reads `ready: true` end to end, which `census-ready.md` owes.

## Owed

- [ ] Re-run `census` on `reh2` once this merges (live: the operator's dispatch): the 23 named
  entries are gone from `unknown_entries`, and its table holds a `place` line for each refused
  entry. The host read of the `#` entries that follows is `census-ready.md`'s owed line.
- [ ] At the image root, `.run-file-custody` and `.platform` drop whole as runtime
  (`DATA_ROOT_RUNTIME`): research whether either holds an owner's upload (`<id>.body`, the
  move's `blob_targets`) or what they set (`.platform/cc-<ulid>/`), and archive or refuse
  what does (`untangle/census-image-custody`).
