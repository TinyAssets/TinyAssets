# census-archive-links as built (2026-12-19)

`untangle/census-archive-links`: the rehearsal census on run `reh2` (Actions run 50543007894,
mode `census`, at main `db37ff6`, #6139 `census-ready`) stopped on the real old-stack backup
copy with `refused: no such table: main.universes` and `::error::the census step ended 2`.

## Found

- **The cause, confirmed.** `build.ts` `tablesCopy` writes each archived store's kept tables
  into a new SQLite file: it opens `new DatabaseSync(to)`, attaches the source store, and for
  each kept table runs the source's `CREATE TABLE` sql verbatim, then
  `INSERT INTO main.<t> SELECT * FROM src.<t>`. The census reaches it through `measure` →
  `buildTree`, the bundle builder the same way. node:sqlite's `DatabaseSync` enforces foreign
  keys unless told not to (`enableForeignKeyConstraints`, default `true`; Sources), so an
  insert into a kept table whose definition names a table the archive leaves out is refused
  with SQLite's `no such table: main.<parent>`. Reproduced at Node 22.23.5
  (`platform/.node-version`): `PRAGMA foreign_keys` reads 1 on a default open and 0 with the
  option off, and the same insert fails and passes.
- **The real schema's links from a kept table to a dropped one**, swept from every
  `REFERENCES` in `tinyassets/` (each referencing table and its parent, matched against
  `rules.ts`): exactly one, `universe_rules` → `universes` in the main store
  (`storage/universes_schema.py`: `FOREIGN KEY(universe_id) REFERENCES universes(universe_id)
  ON DELETE CASCADE`); `MAIN_TABLES` archives `universe_rules` and drops `universes`. That is
  the rehearsal's failure. No kept table names a table in another store (SQLite's foreign keys
  name tables of their own schema only).
- **The other links in the swept schema**, none of them refused once the copy does not enforce:
  - Kept to kept, in one store: `agent_turn_rounds` → `agent_turns`, `agent_turn_tools` →
    `agent_turn_rounds`, `conversation_custody_messages` → `conversation_custody_threads`
    (main); `handoff_transition` → `handoff`, `outcome_evidence` → `outcome_event`,
    `outcome_evidence_transition` → `outcome_evidence`, `outcome_artifact_source` →
    `outcome_artifact` and `outcome_evidence` (runs). The copy goes in name order
    (`backup.ts` `tablesOf`), so `agent_turn_rounds` (before `agent_turns`),
    `conversation_custody_messages` (before `..._threads`) and `outcome_artifact_source`
    (before `outcome_evidence`) are copied before their parent exists: with enforcement on,
    each would have been the next `no such table` once `universes` was past. And the old
    stack's Python `sqlite3` connections leave foreign keys off unless a module turns them on,
    so a child row whose parent was deleted can be in any of these, which an enforcing copy
    refuses in any order.
  - Dropped to kept or dropped to dropped (`agent_bindings`, `agent_component_lineage`,
    `commons_bundle_versions` → `agent_definitions`; `canonical_bindings`, `goal_canonicals` →
    `goals`; `branch_tasks_v2`, `request_admissions`, `request_admission_events` →
    `user_requests`; `run_input_admissions` → `branch_versions`; the run, delivery, run-file,
    gate-event, provider-work, background-branch and account tables): a dropped table is never
    copied, so its link never runs.
  - In stores kept or dropped whole: `knowledge_graph.py`'s `edges` → `entities`
    (`knowledge.db`, a byte copy), `auth/provider.py`'s tokens → `oauth_clients`,
    `outbound_connections.py`'s grants (dropped stores), `starter_seeds.py`'s seed tables
    (`.universe-sidecars`, dropped whole).
- **The fixture never met it.** Alice's `.tinyassets.db` (`guards/fixture.ts`) had
  `universes` (dropped) and no kept table naming it.

## Decided

- **The archive's copy does not enforce foreign keys**: `new DatabaseSync(to,
  { enableForeignKeyConstraints: false })`. The archive keeps rows and table definitions
  verbatim (Fact 9) and leaves the dropped tables out by design, so a kept table naming a
  dropped one is expected, and the copy no longer depends on table order or on the old
  stack's referential state. Rejected: rewriting the `CREATE` sql or cutting its
  `REFERENCES` (the definition would no longer be the owner's as it was), and copying tables
  parents first (it fixes order alone, not a parent left out or a child row without one).
- **The fixture holds the shape once**: a kept `universe_rules` naming the dropped
  `universes`, with its old definition's foreign key and a row, and `bundle.test.ts` reads
  the archived `.tinyassets.db` back with `universe_rules 1` beside `branch_definitions 1`,
  its definition still naming `universes(universe_id)`. The kept-to-kept order case is the
  same mechanism (a parent absent at the insert), so it has no row of its own.

## Every other `DatabaseSync` in `platform/import`, checked

- `backup.ts` `openStore`: every read of a backup store (survey, census, erasure, deletions,
  copy, build's read at line 98) opens it `readOnly`; enforcement governs writes only.
- `sqlite.ts` `inMemory`: the census's in-memory owner object, built by the platform's own
  migrations (every table its keys name is made), not a copied schema: unaffected.
- `guards/*`: tests and the fixture's `makeStore`, which builds each store whole (a parent
  made and filled before its child, as `universes` before `universe_rules`).
- No other site in `platform/import` writes rows: `erasure.ts`, `deletions.ts`, `copy.ts` and
  `survey.ts` only read through `openStore`; `stage.ts` and `bundle.ts` handle bytes.

**Reads of the archive later.** `PRAGMA foreign_keys` is a connection's setting, never stored
in the file: whoever opens an archived store (the owner's agent with `sqlite3`, Python, or
node:sqlite enforcing) reads it unaffected, since enforcement checks writes only. A write
into an archived store from an enforcing connection could be refused; the README says the
copies are kept as they came, not written to.

## Mutation

- The fix reverted (`new DatabaseSync(to)`), with the fixture's `universe_rules`: `npm run
  test -w import` 104 of 261 fail, each on `no such table: main.universes` at `tablesCopy`
  (census 49, window 23, bundle 18, stage 6, CLI 3, index-ceiling 3, runner 2: every suite
  that builds Alice's tree). With it: 261 pass.

## Untangle check

- One place: the copy's open in `tablesCopy`; no shim, alias, test-only hook or special case
  added, and no definition rewritten.
- A comment kept: why the copy does not enforce, a fact of the old schema outside the code.
- The old fixture's `universes (id ...)` column renamed to the real `universe_id`; nothing in
  `platform/import` reads that table.

## Sources

- Node.js v22 documentation, `node:sqlite`, `new DatabaseSync(path[, options])`,
  `enableForeignKeyConstraints`: "If `true`, foreign key constraints are enabled. This is
  recommended but can be disabled for compatibility with legacy database schemas. ...
  **Default:** `true`." (nodejs.org/docs/latest-v22.x/api/sqlite.html, read 2026-12-19; its
  history lists "Add new SQLite database options" at v22.18.0, before our 22.23.5).
- SQLite, foreign key support (sqlite.org/foreignkeys.html, read 2026-12-19): constraints
  "must be enabled separately for each database connection"; a definition naming a missing
  parent is not checked when the table is created, and the DML error is "no such table" when
  the parent table does not exist, reported when content is changed (its §3). It states
  enforcement for inserts, updates and deletes only; that a read is unaffected is read from
  that, and seen here (the archived store read back in `bundle.test.ts` by an enforcing
  connection).
- Old stack (read only, at `db37ff6`): `tinyassets/storage/universes_schema.py`, and every
  other `REFERENCES` under `tinyassets/` listed above.

## Owed

- None of its own. The census re-run on `reh2` is `census-ready.md`'s one open owed line
  ("Re-run `census` on `reh2` once this merges"), kept word for word as the scope guard
  holds an open item. Its first run, 50543007894 on `db37ff6`, was refused at `tablesCopy`
  ("no such table: main.universes"); that line waits on this PR.
