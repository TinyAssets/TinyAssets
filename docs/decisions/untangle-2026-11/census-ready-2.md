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
- **The move's own copies of what was published.** `_build_databases` and
  `_database_target` wrote the rows its census placed `published` into `.published/<store>`:
  the public rows of `.runs.db`'s `branch_versions` into `.published/.runs.db`, and
  `packages.db`'s `blobs` and `package_versions` into
  `.published/.command-center-packages/packages.db`. The first is the only copy of each
  owner's public branch versions from before the move (their image's `.runs.db` holds what
  they published since); the second is the commons' catalogue.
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

1. **One list of the data root's runtime names** (`rules.ts` `DATA_ROOT_RUNTIME`), `drop`, at
   `ROOT` and at `SHARED`, where it fills only names `SHARED`'s own entries leave unruled. The
   10 runtime folders are rulings of this one shape, not 10 rules.
2. **The move's emptied folders drop** at the shared root: `.agent-sessions` and
   `.universe-sidecars` (each center's was taken into its image), and `.command-center-packages`
   (published blobs, which drop with the commons as each image's `blobs` do).
3. **`.broker/.outbound-proxy` drops** with the ledger's grants it serves.
4. **`.published/.command-center-packages` drops**: the commons' copy of the catalogue, as each
   image's `packages.db` catalogue tables do.
5. **`.published/.runs.db`'s `branch_versions` is archived to each owner, their rows alone**: a
   new rule shape, `owned(table, column, why)`, a shared store whose rows each name their
   owner (`publisher`). The survey counts each owner's rows (`archiveOwned`) and the builder
   copies only those (`tablesCopy`, `WHERE "publisher" = ?`), at
   `imported/.records/shared/.published/.runs.db`, listed in the README. Its file size is the
   archive's upper bound, as for any table archive. A shared store was never archived to an
   owner before; the rule names the column, so no other shared store can be.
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
    drops is runtime, credentials, the commons' catalogue, or empty folders.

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

## Untangle check

- One list, two levels: `DATA_ROOT_RUNTIME` replaces `ROOT`'s own runtime string and serves
  `SHARED`, so a data root name ruled once is ruled at both. `SHARED` takes from it only what
  its own entries do not rule (`Object.hasOwn`), so no name holds two rules.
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
- `.run-file-custody` drops as runtime at both roots: copies of run inputs, as runs drop.
- `pending_work: 1`: the window's order already handles it (Research); only a run whose backup
  is taken with every box asleep reads `ready: true` end to end, which `census-ready.md` owes.

## Owed

- [ ] Re-run `census` on `reh2` once this merges (live: the operator's dispatch): the 23 named
  entries are gone from `unknown_entries`, and its table holds a `place` line for each refused
  entry. The host read of the `#` entries that follows is `census-ready.md`'s owed line.
