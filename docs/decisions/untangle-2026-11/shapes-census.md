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
- **How the import writes.** `owner/src/import.ts`, in the window's order: `importRows`
  writes each collection row through `Bodies.placing`, so a body past `PLACE_BYTES` (2,048)
  is begun as an upload (`Files.begin`), sent, and adopted by the row's write
  (`Files.adopt`, `bodies.ts`), its content, chunks and the scope's references charged in
  the index like a file's; then `importFiles` makes folders (`mkdir`, parents) and small
  files (`writeSmall`); a larger file is `begin`, `stored`, `commit`; every write the
  owner's (`OWNER`). `Files` needs only `OwnerStorage` (SQL and `transactionSync`,
  `gate.ts`), a chunk store, its limits and four callbacks; `Bodies` and `Collections` need
  `Files`, the storage and a unit runner.
- **The importer.** `import/build.ts` makes each owner's tree once for the census and the
  bundle builder (`buildTree`, `Store`); `census.ts` `measure` holds it to the limits
  (`fitOf`); `survey.ts` names the problem codes; `bundle.ts` refuses an owner `measure`
  refuses; `stage.ts` only uploads. The contract's `migrate` applies any object's
  migrations to any `MigrationStorage`. The ceilings: `INDEX_BYTES` (512 MiB),
  `contract/src/limits.ts` `INLINE_BYTES` and `CHUNK_BYTES`, `MAX_INTENT_CHUNKS`.
- **What `Files` pulls in.** Bundled for Node, `files.ts` and `schema.ts` reach 19 owner
  modules and no `cloudflare:` module; Node 22's SQLite (3.54) runs all 43 owner migrations.

## The choice: (a), the object's own write path

- **(a) Replay through the object's own write path over the census's `node:sqlite`, with
  `MIGRATIONS`**: every write the import makes that the index charges, the rows' placed
  bodies (`Bodies`, `Collections`) as well as the tree (`Files`). The object is then the only
  source of its accounting: the triggers charge, `Files` refuses at the ceiling, and the
  census reads the refusal and the object's own counter. A replay of the tree alone (this
  PR's first head) missed the rows' placed bodies, which the review found. It touches
  `import/`, the guard kit (below) and the import's row history op, moved to the contract's
  `import-message.ts` (`IMPORT_HISTORY_OP`) for both to read, and
  no file of the open PRs #5911 to #5917 but `ci/kit/layers.ts`, whose hunk is #5914's
  desktop layer, not the importer's.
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
  contract's `migrate` (`import/sqlite.ts` since `untangle/census-index-check`, below), and
  `Files`, `Bodies` and `Collections` over it at the tier's
  storage. Its chunk store refuses every call: these writes record chunks as rows and never
  reach one. `row`, `dir` and `file` write as the import doors do (`row` as `importRows`
  through `Bodies.placing`: a placed body begun, its chunks reported stored where the window
  sends them, adopted by `Collections.write` held to the storage, its upload released);
  the policy row and the notice charge nothing in the files plane and are not written. The
  first refusal at one of the object's two walls
  (`file_index_full`, `storage_full`) ends the writes, as it would end the window's, and
  `written()` answers the object's own `manifest_bytes`, how many writes it took of how
  many, and the wall, as the census's problem (`over_file_index`, `over_storage`). Any
  other refusal is thrown: it would be the census's own fault, or a limit the census does
  not yet name (a row past the collections' own bound, `maxRowsCharge`), which stops the
  census loudly rather than pass the owner.
- **Migrated once a process.** The 43 migrations take about a second in Node (their table
  rebuilds), so the database is migrated once and each object runs in a transaction of its
  own that is rolled back after (`sqlite.ts` `inMemory`). One object at a time; a second is
  refused loudly. A small write takes about 0.35 ms, so an owner at the ceiling (about
  500,000 small files) takes about three minutes; the old stack's owners are small
  (`import_research.md` §1).
- **Memory.** The object is in memory, as the real one is on its disk: up to about
  `INDEX_BYTES` (512 MiB) of index, plus the rows the object keeps (bounded by its own
  `maxRowsCharge`, 256 MiB, and their history's), plus SQLite's own pages and the open
  transaction's journal, for the one owner measured at a time; it is given back once measured.
  The import host needs that much free beside the job: about 1 GiB for an owner at the
  ceilings, far less for the old stack's.
- **Written as it is built.** `buildTree` takes the object and writes the rows, then each
  folder and file as it makes them (`Store.file` hands the bytes of a small file, read
  once). The job holds no file's bytes past its write, only what the object keeps of them:
  the small files' bytes inline in the index, within `INDEX_BYTES`. Both the census and the
  bundle builder measure through it, so the bundle step refuses the same owner.
- **Measured twice: the census, then the bundle step.** Each owner is replayed once by
  `census` and again by `bundle` (`bundle.ts`), each its own process on the run's one copy,
  so the replay's time is paid twice, the second time in the window: about three minutes
  more for an owner at the ceiling, a second per run for the migrations. The census's result
  is not carried into the bundle step: the bundle step is the last check on the bytes it
  bundles, and trusting the census's table (a 0600 file the operator may rerun, under other
  tiers or another job's code) would make its refusal depend on a file it does not read
  itself. Carrying it safely means binding each figure to the copy's manifest digest, the
  tiers and the job's own digest, more than the old stack's small owners' few seconds cost.
- **The refusal.** `fitOf` takes `written` and adds its wall to the owner's problems; the
  census's table gets `stored`, `index_bytes` and `index_writes` for each owner with a tier
  (`stored` the object's too since `untangle/census-stored-usage`, below), and its report
  `fit.most_index_bytes` and `refusals`: the operator's words for each limit refusal it
  found (`refusalWords`, which was `limitWords`), naming the measure, the ceiling and the
  owner's fix. The table names the owner. `survey.ts` adds the code `over_file_index`.
- **The guard that it is the object's, not a copy.** The importer's layer
  (`ci/kit/layers.ts`) may take from the owner's `src` only `Files` and `FILE_INDEX_FULL`,
  `Bodies`, `Collections`, `MIGRATIONS`, `INDEX_BYTES`, `OWNER`, `OwnerStorage`
  and `STORAGE_FULL`, each by name;
  `ci/guards/isolation.test.ts` sees an importer taking `recordBytes` (a charge) refused.
  `import/guards/index-ceiling.test.ts` moves the object's ceiling to the fixture's largest
  measured tree: at it the census is ready; a byte under, that owner alone is refused
  `over_file_index`, in the census and in the bundle builder's dry run, its words naming the
  ceiling. A census that counted by its own rule would not move with the object's ceiling.
  Three rows with bodies past `PLACE_BYTES` added to the tree that just fits are refused: the
  rows' placed bodies are charged by the object (without `row`, that test fails).
- **The isolation rule.** The importer's closure now holds the owner's files plane, which
  names `fetch` as members (`Files.fetch`, `Bodies.fetch`, `o.files.fetch`). A banned name
  may now be a runtime's global alone (`BannedName.global`, `ci/kit/imports.ts`): a member's
  declared name, and a read from an object that is not the global object, are not it. A
  read from the global object is, its wrappers taken off (`(globalThis).fetch`,
  `(global as T).fetch`, `self["fetch"]`), and so is the global object (`globalThis`,
  `global`, `self`, `window`) handed on anywhere but as the object read from
  (`const g = globalThis`), since an alias would hide the read; a file's own binding of one
  of those names (a time `window`) is its own. A tripwire, as the kit's other checks: it reads
  no scopes. `owner/src/bodies.ts`'s `rereading` parameter `fetch`, a local that read as the
  global, is `load`.
- **Its gaps (corrected by `untangle/census-stored` and `untangle/import-escapes`).** A
  global object reached by code rather than by name (`Function("return this")().fetch(u)`,
  `(0, eval)("globalThis")`) was not seen; the importer now bans `eval` and `Function` as
  globals, and any `constructor` read, which reaches the Function constructor without its
  name (`(() => 0).constructor`, `[].constructor.constructor`,
  `globalThis.constructor.constructor`, an async function's prototype's), as its own code
  reads none (`import/guards/rules.ts`). Node's modules were held to a list of the ones it
  must not name (child processes and sockets), so `vm`, `worker_threads`, `inspector`,
  `module` (`createRequire`), `dns` and a bare `https` passed the rules (the layer table alone
  refused them, in the importer's own files). Its rules now name the Node modules its closure
  imports (`buffer`, `crypto`, `fs`, `os`, `path`, `sqlite`) and refuse every other, wherever
  a `node:` name is written; the kit holds an import's module, where it is one of Node's, in
  both spellings (`https`, `node:https`), since the bare names are words its data holds
  (`check.https`, `way === "http"`). Packages stay the layer table's, which gives the
  importer's own files none. A module or native library loaded at run time was not seen
  either: it bans `getBuiltinModule`, SQLite's `loadExtension` with its switches
  (`allowExtension`, `enableLoadExtension`), and Node's `process` outside `cli.ts`, whose other
  doors (`binding`, `dlopen`) are on the same object. The method is SQLite's door, banned
  however the options are built (`JSON.parse('{"allowExtension":true}')` passed the option's
  ban alone, `untangle/import-sqlite-door`). Its isolation test sees each form. These bans
  catch the names, not code built from text, so what spells none of them stays a known limit
  with the next: a split spelling (`o["constr" + "uctor"]`), what `cli.ts` does with
  `process` or hands on of it, and SQL's `load_extension()`. The switches' bans catch a
  plain switch, not that: an option built from text names neither, and SQL is text. Node's
  behaviour holds it, not the bans: Node's switches set `SQLITE_DBCONFIG_ENABLE_LOAD_EXTENSION`
  (`src/node_sqlite.cc`), which opens SQLite's C call alone, so the SQL function answers
  `not authorized`, though Node's docs say both open. The isolation test pins that on the
  job's exact Node: `platform/.node-version` is the one version, which setup-node reads in
  `tests.yml`'s platform jobs and the window's runner, the runner ships in the stage beside
  the bundle (`window.sh` runs on a host with no checkout) for `window.sh` to pull as the
  job's image, refusing a version that is not exact, and `host.py` reads for census's first
  egress check; the test holds `process.versions.node` to it whole, so a bump is one line
  CI tests, and a Node that opens it fails CI (`untangle/import-sql-load-pin`,
  `untangle/import-node-pin`). The run still keeps the tag's digest (`image`). The
  other stays, a known limit: a file's own binding of a global object's name is read
  file-wide, not by scope (`declaredNames`), so a file that declares a parameter `global` or
  `self` in one function may write `global.fetch(u)` in another unreported. Why both stay:
  reading by scope means TypeScript's binder and checker over a program per file, which the
  kit does not build, or a second copy of the language's scoping (hoisted `var` and
  functions, blocks, `catch`, parameters) in the kit, and following values past a name is
  the same checker's work; and each passes only deliberate code, never a slip, which is what
  the kit's checks are for.

## `stored` from the object (`untangle/census-stored-usage`, 2026-12-07)

Read at `origin/main` `275100f95`:

- **`fitOf`** (`import/build.ts`) gave each owner a `stored` of its own sum: `Store`'s
  `chunkBytes` and `inlineBytes` (the tree's unique chunks and inline contents) and the
  survey's `rows.body_bytes` (each collection row's body, once). It refused `over_storage`
  past the tier's figure itself, and the object's own wall (`storage_full`, `object.ts`
  `WALLS`) refused the same owner too, the problem pushed once.
- **`Files.usage()`** answers the object's counters as the schema's triggers keep them, at
  any time: its `stored` is `chunk_bytes + inline_bytes + body_bytes` (`files.ts` `STORED`).
  `written()` already read it for `manifest_bytes`.
- **The two are not one figure.** The object charges a row's inline body twice, in the row
  and in its history entry (`collection_history_inline_added`: every `Collections.write`
  appends one, the import's `IMPORT_HISTORY_OP` among them), and a placed body whose content
  a file holds too, once. One object, probed: a 19-byte inline row, a 6-byte file and a
  3,008-byte placed body store 3,052 bytes; the sum said 3,033. So the census reported less
  than the window's object will hold, and its own check was laxer than the object's wall,
  which refused the owner all the same. A test holding the sum to the object would have to
  restate the history rule: the copy this census was built to avoid.
- **After a wall** the object takes no more writes (`#write`), so `usage()` is what it held
  then: under the tier's figure at `storage_full`, part of the tree at `file_index_full`.
  That is how `index_bytes` already reads after the index's wall, `index_writes` (`k of n`)
  saying the writes stopped.
- **With no tier** there is no object (`measure`) and the owner is refused `no_tier`: no
  figure to give, as there is no `index_bytes`.

The choice: the object's figure. `Written` carries `stored` from `Files.usage()`;
`Fit.index` is `Fit.object`, whose `stored` the table prints beside `index_bytes` for an
owner with a tier, and `fit.most_stored` reads; `fitOf`'s own sum and its `over_storage`
check go, the object's wall deciding it as it decides the index's. The `over_storage` words
say the table's `stored` is what the object stored when it refused, after `index_writes` of
the writes. Rejected: the importer's sum held to the object by a test (above), and the
census's object written with no storage wall so that it reports a whole figure past it,
which takes the refusal out of the object again for the census's own comparison. `Store`'s
counters stay: the bundle's header (`bundle.json` `counts`) reads them, as the content the
bundle carries. `census.test.ts` sets Alice's tier to her `stored`, and she fits; a byte
under, her object refuses her (`over_storage`, `index_writes` short of all), which the
importer's sum fails, being under the object's by her rows' history.

## The census's writes held to the doors' (`untangle/census-index-check`, 2026-12-07)

Read at `origin/main` `a64d97bcf`. The owed line names two places for the check; what each
needs, and what it costs:

- **The window's verify.** `importCheck`'s `state` part answers the object's `used_bytes`
  (`usage.stored`) and no index figure; `import/window.ts` `verify` holds the check's pages to
  the bundle through `check.ts` `differences`, and the bundle (`bundle.json` `counts`) carries
  `Store`'s counts, not the bundle step's `Written`. So it needs a field in the contract's
  `CheckState`, one in `BundleIndex.counts` and a comparison in `differences`. It runs only in
  a rehearsal or the window. And it has a special case: an upload left open is charged to the
  index and the stored bytes (probed on the census's object: a 5 MB upload begun took the
  index from 480 to 1,722 bytes and stored from 0 to 5,000,000), and the object reset or
  evicted between `Bodies.placing`'s two units (its begin, and the row's write that adopts
  it) leaves one: a thrown error in either releases it (`send`'s catch, `placing`'s
  `finally`), whatever the importer's delivery does. A retry does not resume it (it begins
  again; only `importFileBegin` resumes, by `openUploads`). Verify cannot
  see one today (`chunksPage` lists the contents' chunks alone), and it lapses only after
  `INTENT_TTL_S` (a day). Held exactly, the index would refuse a clean window after such a
  reset; held net of open uploads, verify would restate their charge.
- **The doors' import test after its import.** Two tests import through the real doors.
  `doors/test/import.test.ts` (the consumer's) takes the bundle the importer built in Node
  (`import-setup.ts`, about 1.3 s, paid already), but its `OWNER` is a gate Worker's, so
  `runInDurableObject` does not reach the object, and no door answers a pending owner's
  index: `fileUsage` is refused (`owner_unadmitted`), and admitting it awaits the starter's
  seed first. Only a new `CheckState` field would carry it there, read by a test alone.
  `owner/test/import.test.ts` (the import doors' own) runs on the real object in workerd,
  where `runInDurableObject` reads its counters; it cannot open `node:sqlite`, which
  `object.ts` opens at its top. Handing it the census's figure from Node means a global setup
  in the owner's workerd project, about 1.3 s on every owner shard and recorder run, for one
  test.
- **What the census's writes need.** `OwnerObject`'s writes (`row`, `dir`, `file`,
  `written`) need only an `OwnerStorage`; `node:sqlite`, the migrations and the one-at-a-time
  transaction are where that storage comes from, a second reason to change in the same file.
  The cutover layer lets what the manifest deletes import itself (`ci/kit/imports.ts`), so
  the doors' test (deleted) may import the importer (deleted).

The choice: **the import doors' test, the census's writes run there on a fresh object of
their own.** `object.ts` keeps the writes over any `OwnerStorage`; `node:sqlite`'s storage,
migrated once a process, one at a time, moves to `import/sqlite.ts`, which `measure` opens and
closes. `owner/test/import.test.ts` writes one tree (a row with a small body and one past
`PLACE_BYTES`, nested folders, inline files, a chunked file) through the doors into one
pending object, and the same tree through `OwnerObject` over a second pending object's own
storage, and holds the first's counters (`file_space`, as `Files.usage` reads them) to the
second's `written()`: its `index_bytes` and its `stored`. It fails in CI, on any PR touching
either side; it costs the window nothing and CI one test, with no field, no setup and no
tolerance. Rejected: the window's verify (above: later, three fields, and the open-upload
case), a `CheckState` field for the consumer's test (a product field a test alone reads), and
the owner's global setup (its cost on every owner run). What it does not hold: the consumer's
own walk of a bundle into the doors (`doors/src/import`), which the consumer's test holds to
the bundle through `differences`, and `buildTree`'s walk of a backup into the census's writes,
which `index-ceiling.test.ts` and `census.test.ts` hold.

As built: `import/sqlite.ts` `inMemory(use)` hands `use` the migrated database's storage in a
transaction of its own and rolls it back after, one at a time; `OwnerObject` takes its
`store` and has no `close`; `measure` runs the object in `inMemory`. The test's doors side
also imports the policy row and the notice, which the census does not write, so it holds that
they charge nothing in the files plane. Mutations, each reverted: the doors writing an inline
file as writer `owner:imported` (index 8,871 against the census's 8,822), `object.ts` making a
folder so (8,822 against 8,896), and `object.ts` writing an inline file a byte short (stored
4,196,504 against 4,196,502) each fail it. `object.ts` not releasing a placed body's upload
after the row's write fails nothing: the write's adoption has taken the upload by then.

## Not done, and why

- **The starter's seed** is not written into the census's object: it is the object's own
  first act after the window, not the import's, and its 16 files are a few hundred KB of
  the 512 MiB. An owner whose tree lands within that of the ceiling is imported, and the
  seed meets the object's own refusal, told by its `starter_failed` notice and retried, so
  it is loud and recoverable.
- **`BannedName.global`** is used by the importer's rules alone, as `ImportRules.job` has one
  job; both stay in the kit when the cutover deletes the importer, as general rules of it.

## Owed

- [x] The census's figure held to the real object's: `object.ts` writes the tree as
  `owner/src/import.ts`'s doors do, and nothing yet compares the two. The window's verify
  (`importCheck`'s state part answering the object's `manifest_bytes`, `import/window.ts`
  holding it to the census's `index_bytes`), or the doors' import test after its import,
  so a change to the doors' writes that the census does not follow fails
  (`untangle/census-index-check`). Done in the doors' import test, as "The census's writes
  held to the doors'" above says: the window's verify would refuse a clean window after a
  killed placement.
- [x] The census's `stored` from the object too, the rows written through the object's
  `Collections` (a body past `PLACE_BYTES` placed), so `Store`'s counters and `fitOf`'s sum
  go: today `fitOf` counts chunk, inline and body bytes by its own rule, which the bundle
  test holds to the bundle's counts but not to the object (`untangle/census-stored`).
  The rows' part done (#5918, `OwnerObject.row`); what is left is the line below, which
  names it alone: `Store`'s counters stay, as the bundle's header reads them.
- [x] `fitOf`'s `stored` from the object: taken from `Files.usage()` (through `written()`)
  in place of its own sum of `Store`'s `chunkBytes` and `inlineBytes` and the rows'
  `body_bytes`, which the bundle test holds to the bundle's counts but not to the object.
  Its research first: after a wall the object's figure is what it held then, and with no
  tier there is no object (`untangle/census-stored-usage`). Done, as "`stored` from the
  object" above says: the sum was under the object's by the rows' history.
