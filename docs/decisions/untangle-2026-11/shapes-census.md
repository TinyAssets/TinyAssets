# Shapes census as built (2026-12-06)

`shapes.md` row 2, #5548's owed census refusal: the importer's census refuses, before the
cutover window, an owner whose imported tree would pass the owner object's file index ceiling
(`INDEX_BYTES`, `file_index_full`), with no second copy of the object's accounting. Branch
`untangle/shapes-census`, lane I.

## The research (Fact 14)

Read at `origin/main` `4e6d1ac7a`:

- **How the object charges.** `owner/src/manifest.ts` holds each row's charge only as SQL
  builders (`ENTRY_BYTES`, `HISTORY_BYTES`, `CONTENT_BYTES`, `CHUNK_ROW_BYTES`,
  `SCOPE_REF_BYTES`), with `recordBytes` alone in TypeScript; `owner/src/schema.ts` spells
  them as frozen trigger text, "the text is frozen, so this module imports nothing", held
  equal by the frozen-bounds guard. The triggers keep `file_space.manifest_bytes` and each
  scope's counters.
- **Which rows a write makes.** Only `owner/src/files.ts`'s control flow says it: `#parents`
  and `#mkdir` make an entry and a history row a folder, `#inline` a content row with its
  bytes, `begin` the chunk rows and the scope's references, `#commit` the entry, the history
  row and the content's references. `#change` runs each write in one transaction and
  `#bounds` refuses it past `INDEX_BYTES` (the index first, then the tier's storage).
- **How the import writes.** `owner/src/import.ts`: `importFiles` makes folders
  (`mkdir`, parents) and small files (`writeSmall`); a larger file is `begin`, `stored`,
  `commit`; every write the owner's (`OWNER`). `Files` needs only `OwnerStorage` (SQL and
  `transactionSync`, `gate.ts`), a chunk store, its limits and four callbacks.
- **The importer.** `import/build.ts` makes each owner's tree once for the census and the
  bundle builder (`buildTree`, `Store`); `census.ts` `measure` holds it to the limits
  (`fitOf`); `survey.ts` names the problem codes; `bundle.ts` refuses an owner `measure`
  refuses; `stage.ts` only uploads. The contract's `migrate` applies any object's
  migrations to any `MigrationStorage`. The ceilings: `INDEX_BYTES` (512 MiB),
  `contract/src/limits.ts` `INLINE_BYTES` and `CHUNK_BYTES`, `MAX_INTENT_CHUNKS`.
- **What `Files` pulls in.** Bundled for Node, `files.ts` and `schema.ts` reach 19 owner
  modules and no `cloudflare:` module; Node 22's SQLite (3.54) runs all 43 owner migrations.

## The choice: (a), the object's own write path

- **(a) Replay through `Files` over the census's `node:sqlite`, with `MIGRATIONS`.** The
  object is then the only source of its accounting: the triggers charge, `Files` refuses at
  the ceiling, and the census reads the refusal and the object's own counter. It touches
  only `import/` (and the guard kit, below), and no file of the open PRs #5911 to #5917
  but `ci/kit/layers.ts`, whose hunk is #5914's desktop layer, not the importer's.
- **(b) One TypeScript form of each row's charge and of a write's row set, the SQL generated
  from it.** Rejected. The charge is frozen trigger text, so generating it means a migration
  rewriting the triggers, or a guard holding TypeScript equal to the frozen text; and a
  write's row set is `files.ts`'s control flow, so a second TypeScript description of it is
  the copy this was to avoid, which `files.ts` would have to follow. It touches
  `schema.ts`, which rooms changes.
- **(c) Run the census in workerd.** Rejected: the importer is a Node job on the import host,
  which has no workerd; it would carry Miniflare into the window for one measure.
- **(d) Leave it to the window.** The status quo: the object refuses `file_index_full`
  mid-import, after the backup, in the window.

## As built

- **`import/object.ts`, the owner's object in the job's memory.** A `node:sqlite` database
  behind `OwnerStorage` (rows by column, a blob as an `ArrayBuffer` as the runtime answers
  it, `transactionSync` nested by savepoints), the owner's `MIGRATIONS` applied by the
  contract's `migrate`, and `Files` over it at the tier's storage. Its chunk store refuses
  every call: these writes record chunks as rows and never reach one. `dir` and `file` write
  as the import doors do; the first refusal at one of the object's two walls
  (`file_index_full`, `storage_full`) ends the writes, as it would end the window's, and
  `written()` answers the object's own `manifest_bytes`, how many writes it took of how
  many, and the wall, as the census's problem (`over_file_index`, `over_storage`). Any
  other refusal is thrown: it would be the census's own fault.
- **Migrated once a process.** The 43 migrations take about a second in Node (their table
  rebuilds), so the database is migrated once and each object runs in a transaction of its
  own that `close` rolls back. One object at a time; a second is refused loudly. A small
  write takes about 0.35 ms, so an owner at the ceiling (about 500,000 small files) takes
  about three minutes; the old stack's owners are small (`import_research.md` §1).
- **Written as it is built.** `buildTree` takes the object and writes each folder and file
  into it as it makes them (`Store.file` hands the bytes of a small file, read once), so no
  tree's bytes are held whole. Both the census and the bundle builder measure through it,
  so the bundle step refuses the same owner.
- **The refusal.** `fitOf` takes `written` and adds its wall to the owner's problems; the
  census's table gets `index_bytes` and `index_writes` for each owner, and its report
  `fit.most_index_bytes` and `refusals`: the operator's words for each limit refusal it
  found (`limitWords`), naming the measure, the ceiling and the owner's fix. The table names
  the owner. `survey.ts` adds the code `over_file_index`.
- **The guard that it is the object's, not a copy.** The importer's layer
  (`ci/kit/layers.ts`) may take from the owner's `src` only `Files` and `FILE_INDEX_FULL`,
  `MIGRATIONS`, `INDEX_BYTES`, `OWNER`, `OwnerStorage` and `STORAGE_FULL`, each by name;
  `ci/guards/isolation.test.ts` sees an importer taking `recordBytes` (a charge) refused.
  `import/guards/index-ceiling.test.ts` moves the object's ceiling to the fixture's largest
  measured tree: at it the census is ready; a byte under, that owner alone is refused
  `over_file_index`, in the census and in the bundle builder's dry run, its words naming the
  ceiling. A census that counted by its own rule would not move with the object's ceiling.
- **The isolation rule.** The importer's closure now holds the owner's files plane, which
  names `fetch` as members (`Files.fetch`, `Bodies.fetch`, `o.files.fetch`). A banned name
  may now be a runtime's global alone (`BannedName.global`, `ci/kit/imports.ts`): a member's
  name is not it, `globalThis.fetch` is. `owner/src/bodies.ts`'s `rereading` parameter
  `fetch`, a local that read as the global, is `load`.

## Not done, and why

- **The starter's seed** is not written into the census's object: it is the object's own
  first act after the window, not the import's, and its 16 files are a few hundred KB of
  the 512 MiB. An owner whose tree lands within that of the ceiling is imported, and the
  seed meets the object's own refusal, told by its `starter_failed` notice and retried, so
  it is loud and recoverable.
- **`BannedName.global`** has one rule, the importer's, as `ImportRules.job` has one job; both
  stay in the kit when the cutover deletes the importer, as general rules of it.

## Owed

- [ ] The census's figure held to the real object's: `object.ts` writes the tree as
  `owner/src/import.ts`'s doors do, and nothing yet compares the two. The window's verify
  (`importCheck`'s state part answering the object's `manifest_bytes`, `import/window.ts`
  holding it to the census's `index_bytes`), or the doors' import test after its import,
  so a change to the doors' writes that the census does not follow fails
  (`untangle/census-index-check`).
- [ ] The census's `stored` from the object too, the rows written through the object's
  `Collections` (a body past `PLACE_BYTES` placed), so `Store`'s counters and `fitOf`'s sum
  go: today `fitOf` counts chunk, inline and body bytes by its own rule, which the bundle
  test holds to the bundle's counts but not to the object (`untangle/census-stored`).
