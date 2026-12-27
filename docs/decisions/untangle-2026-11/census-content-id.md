# census-content-id as built (2026-12-20)

`untangle/census-content-id`: the census of `reh2` (workflow `import-window.yml`, mode
`census`, Actions run 50584226385) on main `e59a6f55f` (#6160) printed
`{ "stores": 1262, "intact": 1262, "not_intact": 0, "images_unread": 0 }`, then
`refused: a content id names other stored content`, and ended 2. The census on `0b0ae9129`
(#6156) reached its counts with 22 refused entries and no such throw.

## Research

Done first, as its own step (Fact 14), at `e59a6f55f`, before any code changed.

### The census path, end to end

- `window.sh` mode `census`: copies the backup (or reuses the run's copy), mounts the images,
  runs `job - copy stores` (`copy.ts`: each copied store through `integrity_check`; the
  `stores`/`intact` line above, exit 0), then `job … census <work> --tiers … --table …`.
- `cli.ts` `main` → `census.ts` `census`: `survey` (rule 0 over every entry, `rules.ts`), then
  for each owner not withheld, **only when its tree has no problem**
  (`owner.tree.problems.length === 0`), `measure`: `precheck`, then `inMemory` (`sqlite.ts`, one
  owner object's storage in Node's SQLite, rolled back after) → `OwnerObject` (`object.ts`, the
  owner's own `Files`, `Bodies`, `Collections`) → `buildTree` (`build.ts`). A throw anywhere
  reaches `cli.ts`'s `refuse`: `refused: <message>`, exit 2.
- `buildTree` writes the rows, then each carried folder and file. `Store.file` reads a file of
  at most `INLINE_BYTES` into `Buffer.alloc(size)` and hands it as `{ inline }`; a larger one as
  its size and `CHUNK_BYTES` hashes. A collection row's body past `PLACE_BYTES` is placed.
- In the owner's files plane (`owner/src/files.ts`), `#known` has two callers, and each makes
  the id itself from the content it then checks: `#inline` (`inlineId(bytes)`, then `INSERT …
  inline` of `buffer(bytes)`, an `ArrayBuffer` slice) for `writeSmall`; `#fromIntent`
  (`chunkedId(intent.size, intent.chunks)`, then the content row and its chunk rows) for a
  file's commit and a placed body's adoption. Those two `INSERT`s are the files plane's only
  writers of `file_contents` (a restore loads the table too; the census runs none). No id is
  ever handed in, and none comes from the old stack's data.
- `sqlite.ts` binds each `ArrayBuffer` as `new Uint8Array(value)`.

### What #6160 changed in it, and #6156 and #6152 before it

- #6160 (`e59a6f55f`) changed `rules.ts` and `survey.ts` alone: the center's set-aside consents
  store, the four old visible locks and the session resume lock, the shared root's commons wiki
  and `MOVE_LEFT` became drops (`leftByMove` in `visitLevel`). Nothing in `object.ts`,
  `build.ts`, `sqlite.ts` or the files plane. What it changed on the path: an owner whose only
  problems were those entries now has none, so `census` measures it for the first time.
- #6156 (`0b0ae9129`) changed the report's words (`describe.ts`) and the backup step's drain
  read; #6152 (`303d1606f`) rules and the per-owner table. Neither changed the measure.

### Every way to `#known` with an id that is not its content's

Each tried by the new census guard (`guards/census.test.ts`, "measures an owner holding the
same content at many paths"), its fixture shaped like #6160's entries (alice's center holds
the set-aside consents store and two old locks, her sessions folder a resume lock; no real
data), with the workspace's contents varied one at a time, at `e59a6f55f`:

| Way | Variant | Result |
|---|---|---|
| a caller hands an id not its content's | the same small content at two paths | passes: ruled out |
| the same | the same two-chunk content at two paths | passes: ruled out |
| the same bytes inline and chunked under one id | a row's placed body, and its bytes at two paths | passes: ruled out (`ta-inline` and `ta-chunks` are in the hash; a placed body and a chunked file of the same bytes share one id and one row, both through `#fromIntent`) |
| a row stored under its id holding other content | empty content at two paths | **throws** `a content id names other stored content` |
| the same | empty content at one path | passes |
| as before #6160 | empty content at two paths, and a name no rule gives at the center | reaches its counts (`unknown_entry: 1`), no throw: the owner is never measured |

A row of an earlier owner's object left in the shared in-memory store is ruled out by reading:
each object is one `BEGIN … ROLLBACK` (`inMemory`), and such a row would hold the same content
for the same id anyway.

### The root cause

Node's SQLite binds a view of an empty `ArrayBuffer` as NULL: the buffer has no memory, and
`sqlite3_bind_blob` reads a blob at no address as NULL. On the job's exact Node (22.23.5,
`.node-version`, held by `guards/isolation.test.ts`), bound and read back with `typeof`:

| Bound | Stored as |
|---|---|
| `new Uint8Array(new ArrayBuffer(0))` (what `sqlite.ts` binds for `Files`' empty slice) | null |
| `Buffer.alloc(0)` | null |
| `new Uint8Array(0)` | blob |
| a zero-length view into a larger buffer | blob |

The runtime binds the three forms it was probed with as an empty blob: a probe in workerd (an
owner test, not kept) bound `new ArrayBuffer(0)`, an empty slice and `new Uint8Array(0)` (each
`blob`), and wrote two empty files through `fileWrite` and read the second back. So the owner's
live files plane is sound; the census's own storage is not what the runtime is. The first empty
file's content row is stored with `inline` NULL (its `CHECK (inline IS NULL OR length(inline) =
size)` admits that), and the second empty file's `#known` finds that row holding no bytes where
it holds empty bytes: `same` is false, and it throws. The id is right; the row under it was
stored wrong.

The census on `0b0ae9129` measured only owners with no refused entry and reached its counts,
so none of them held two empty files; an owner #6160 let through does (which one, and which
files, only the host's copy says, and the census prints neither). The code holds no other
way to the throw, so `reh2`'s data takes this one, and the census needs no new code to name
the cause.

### The fix

Where it starts: `sqlite.ts` binds empty bytes, an `ArrayBuffer` or any view alike, as a new
empty view, which Node binds as an empty blob, as the runtime does (`bound`, its reason in its
comment: Node's binding is outside the code). Review of #6170 widened it from the empty
`ArrayBuffer` alone: `Buffer.alloc(0)` binds as NULL too (the table above), and nothing kept a
view from reaching the storage. `guards/sqlite.test.ts` binds each form and reads each back a
blob. `#known` and its loud throw stay (Fact 8): any other mismatch is
still a fault that stops the census.

## Untangle check

- Found and fixed: `sqlite.ts` said it answers "as the runtime answers it" while binding an
  empty blob as NULL: a hidden link with nothing to check it, since the owner's import test
  (`owner/test/import.test.ts`) runs `OwnerObject` over workerd's storage, never Node's.
  The census guard now writes every kind of content twice, empty included, through Node's.
- Kept: `bound`'s case for empty bytes, a special case the system needs while
  Node binds some as NULL; its comment names that outside fact.
- Considered and not built: a shared table of values bound in both storages, checked by an
  owner test and an import guard. The importer is deleted at the cutover
  (`import/vitest.config.ts`), and an owner test reaching the import's guards adds a link the
  cutover must cut; `guards/sqlite.test.ts` holds each empty form the census binds apart, and
  the census guard the one the files plane makes.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook,
  optional binding or swallowed error.

## Mutation

Each undo alone in `sqlite.ts`, both new guards run, then the fix restored from git and run
again (the first row at `e34a9d4ae`, by `git apply` of its own diff; the rest at the review's
fix, by `git checkout`):

| Change | Undone | New guard | Restored |
|---|---|---|---|
| `sqlite.ts` `bound`: an empty `ArrayBuffer` bound as a new empty view | binds `new Uint8Array(value)` for every `ArrayBuffer` | the census guard fails: `a content id names other stored content` | passes, the census guard file's 71 tests |
| `bound`: empty bytes in any form, a view too | an empty `ArrayBuffer` alone (`e34a9d4ae`'s), every view passed through | `guards/sqlite.test.ts` fails at `Buffer.alloc(0)`, stored NULL; the census guard passes | both pass, 72 tests |
| the same | no empty case at all (`e59a6f55f`'s) | both fail: the census guard `a content id names other stored content`, the storage guard at each empty form but the view into a larger buffer | both pass, 72 tests |

## Owed

`census-ready.md`'s owed re-run, which waited on `untangle/census-settle`, is closed in place:
it ran as Actions run 50584226385 (main `e59a6f55f`) and ended 2 on this throw. The rest, the
counts it was to read, is owed anew there, waiting on `untangle/census-content-id`.

## Gates

On the branch's head over `e59a6f55f`, from `platform/` after `npm ci`: the import workspace's
tests (11 files, 285 tests), `npm run test -w ci` (26 files, 564 tests, 2 skipped by their own
guards), `tsc --noEmit`, `python3 scripts/commitments.py`, and the 100-column check on every
added line. The diff touches no owner or contract file, so their suites and the sandbox recipe
were not run. Again at the review's fix: the import workspace (12 files, 286 tests), `npm run
test -w ci` (564, 2 skipped), `tsc --noEmit`, `commitments.py` and the 100-column check (again with
review 6170c's nits).
