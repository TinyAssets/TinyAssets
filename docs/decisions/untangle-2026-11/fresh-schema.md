# fresh-schema as built (2026-12-12)

`untangle/fresh-schema`: a new object is born from the schema its migrations end at, not by
replaying each one. Owed by `recorder-weight.md` "Left": each fresh owner replayed all 50
migrations, about 1 s on node and about 45 % of a recorder side, growing about 15 ms a fresh
owner with each migration, in every owner test, the restore wipe and production's first wake
of every new owner, toward `blockConcurrencyWhile`'s 30 s reset. Research came first (Fact
14), with node probes of the replay and the born schema; the build followed its design.

## The research, condensed

- **What a replay leaves.** The owner's 50 migrations are 970 statements (450,273 chars):
  tables, 297 triggers, 47 indexes, 13 seeded rows in 12 tables (one WITHOUT ROWID,
  `file_shares`), and `sqlite_sequence` (`change_log`, 0). Several migrations write data
  (seeds, `owner_policy` rewrites, hand-set sequences, table copies through rebuilds); on a
  fresh object all of it lands on the seeds or on empty tables. The sandbox's two classes
  are 8 and 2 migrations: nothing to gain, but the contract is theirs too.
- **Born equals replayed, exactly.** Each `sqlite_schema` entry's stored text in rowid order,
  each table's rows (rowids kept) right after its own `CREATE`, where no trigger on it exists
  yet to fire, then `sqlite_sequence`: made again on an empty database it gives the same
  schema text and order, the same rows and rowids, the same sequence. SQLite stores a
  `CREATE` from its name on and keeps `ALTER`'s rewrites, and that text runs again to
  itself, so no normalisation is needed.
- **Trigger order is behaviour.** SQLite fires a table's triggers for one event newest first;
  65 owner events have two or more. The every-earlier-version test compared `ORDER BY type,
  name`, which cannot see a swap: the guard compares rowid order.
- **Engines.** The generator runs in node (SQLite 3.54.1); workerd 1.20261023.1 builds
  3.53.4. The design held the guard in workerd and moved the generator into workerd if the
  text differed there. It does not: the guard passes in workerd as built.
- **Cloudflare.** `sql.exec` refuses `BEGIN` (`transactionSync` instead) and caps a statement
  at 100 KB: each born statement is its own `exec` (the longest is 17,475 chars).
- **Where born lives.** The lock already pins each migration's digest, the deploy kit refuses
  a lock that does not pin exactly the code's, and `pin` runs in the change that adds a
  migration: `born` belongs in the lock, written by the same `pin`. A test-only path past
  the migrations was refused (`recorder-weight.md`: the recorders record the owner as it is
  born; REVIEW.md: no binding only a test uses).

## What it does

1. **`migrate(store, migrations, lock)`** (`contract/src/migrate.ts`), `lock` the object's
   `MigrationLock`, `{ deployed, born }`, required for all three classes. At version 0 it
   refuses a lock pinning more migrations than the code holds, and a pin the code reads
   differently (`MIGRATION_CHANGED`), before anything is written; then, in one transaction,
   each `born` statement in its own `exec`, `schema_version` = the pins' count and
   `schema_digests` rows from `deployed`; then the loop applies any migration past the pins.
   Nothing pinned (`deployed` empty, before a lock's first deploy) replays, as before.
   `remigrate` (the restore wipe) takes the lock and is born the same way.
2. **The lock gains `born`** (`ci/kit/locks.ts`, one module): `lockOf` requires it, `pin`
   writes it with node's SQLite (`bornOf`), and `bornProblems` fails a `born` that is not the
   pinned migrations' end, "pin again". It is held wherever the pins are: the migrations
   guard (`holdLocks`) and the deploy kit's `digests` verb (`deployProblems`) both take
   `heldProblems`, the pins first, then, when they hold, `born`. A first cut held `born` in
   the guard only and kept the kit free of SQLite in a module of its own; review 6315604157
   found a lock with the right pins and a stale `born` would deploy, and no reason held the
   rule (node's SQLite only prints an experimental warning on stderr, which `lockCounts`
   reads only to explain a refusal), so the rule and the second module went. The three locks
   were pinned again: only `born` added (owner 448 statements, 271,318 chars; SandboxControl
   7; SandboxSlots 4).
3. **Callers pass their lock**, imported as JSON: `owner-do.ts`, `restore.ts`,
   `import/sqlite.ts`, `sandbox/src/control.ts` (both calls), `slots.ts`. The layer table
   lets the sandbox's source import `sandbox/migrations/*.json` and the importer
   `owner/migrations.json`.
4. **The guard, in workerd, on the normal leg** (`owner/test/owner.test.ts`, and
   `sandbox/test/sandbox.test.ts` for both classes): in one object, one born at the lock and
   one made of migration 1 then migrated to the end hold the same `madeOf` (`ci/workerd.ts`):
   every `sqlite_schema` entry but `_cf_*` in rowid order, every row of every table with its
   rowid (`schema_version` and `schema_digests` among them), `sqlite_sequence` by name. One
   object, so nothing its start writes tells them apart. The every-earlier-version test
   (`large`) compares versions 2 on the same way, in place of `ORDER BY type, name`.
5. **A seed is a constant** (`contract/src/migrate.ts`, `owner/src/schema.ts`): a new
   object's rows are the ones its lock was pinned with; time is set by code at start. The
   guard's row comparison fails a seed that is not.
6. **The owner's resting baseline** moves from 11 to 11.5 MiB by its measure (Measured).
7. **One way to make an older object in tests.** Thirteen copies of "drop the owner's tables,
   replay the first k migrations" became `olderObject(state, k)` (`owner/test/support.ts`),
   over `migratedAfresh` and `MADE_TABLES` in `ci/workerd.ts`, which the guards and
   `generation-support.ts` share.
8. **The restore wipe's rollback test** planted a table with a migration's intermediate name
   (`owner_restore_next`), which only a replay meets: a born wipe never makes it, so it no
   longer throws. The test now moves one of the born schema's indexes onto a table the
   export's lists missed, which the birth meets.

Rollback is safe: a born object's storage is a replayed one's, and the Worker version before
reads it; existing objects (version > 0) take the loop as before. No `platform.json`
`forward` entry: storage shape is unchanged.

## Measured

- **Owner tests, born against replay** (one host, run back to back, the constructor's and the
  wipe's lock emptied for the replay leg, uncommitted): 12 owner test files and the owner's
  guards, 786 tests (756 passed, 30 skipped, alike in both), 280.7 s replayed, 120.7 s born,
  57 % less wall time. The `large` every-earlier-version test runs in about 87 s in one
  object, a request a version.
- **The recorders** were not run locally (about 2,165 s a side). By `recorder-weight.md`'s
  measure, about 45 % of a side is fresh owners' replays, about 880 s a run over nine shards
  (95 to 100 s a shard); this change's own CI run reads it.
- **Birth itself**: the snapshot is 448 statements made from the lock; on node a replay is
  0.8 to 1 s and a birth about 22 ms (research), and a new migration no longer adds to it.
- **Memory**: the lock's `born` rides in the owner bundle beside `MIGRATIONS`. The memory
  leg's resting isolate: 8.57 MiB with the lock taken out of the bundle, 9.13 MiB with it
  (+0.56 MiB, the strings and their source text), past a fifth below `OWNER_BASELINE_BYTES`'
  11 MiB. The figure moves to 11.5 MiB (`owner/src/holds.ts`), keeping a fifth free as
  `place-rule.md` item 11 did; the counted terms stay within 128 MB (`memory-counts`).
  All 65 of the leg's checks pass.

## Proof

| Mutation | Fails |
|---|---|
| a seed value edited in `owner/migrations.json` `born` (`owner_admission` `'pending'` to `'admitted'`) | the workerd guard (`owner.test.ts` "is born at its lock ..."): `madeOf` differs |
| two triggers of one table swapped in `born` (`collection_seqs_added`, `collection_seqs_logged_insert`, both `AFTER INSERT ON collection_seqs`) | the workerd guard: the schema in rowid order differs |
| a migration appended to `SLOTS_MIGRATIONS` without `pin` | the lock check (`holdLocks`): "the code holds 3 migrations and 2 are pinned" |
| `deployed[3]` edited in `owner/migrations.json` | a fresh owner's start: `MIGRATION_CHANGED (migration 4)`, its input gate broken |
| `born` removed from `SandboxSlots.json` | `lockOf`: "is out of shape", in the guard and in `node ci/kit/locks.ts digests sandbox` |
| the born check dropped from `deployProblems` (`lockProblems` for `heldProblems`) | `ci/guards/locks.test.ts` "lets a Worker deploy only when each lock ... is born at its pins' end": a lock whose `born` is `born.slice(1)` deploys |

## Left

Nothing owed. The census import (`import/sqlite.ts`) still makes its schema once a process
and rolls each object back: birth is about 20 ms on node, still more than a rollback, so the
reuse keeps its reason.
