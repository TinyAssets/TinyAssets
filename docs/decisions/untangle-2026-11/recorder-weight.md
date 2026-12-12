# recorder-weight as built (2026-12-12)

`untangle/recorder-weight`: where an rv test's time goes, owed by `recorder-hang.md`. W rose
from about 1,150 s a side to about 1,960 s while the tests rose 11 %, from 561 to 625 (1 + 4 x
the doors, 140 to 156). Research came first (Fact 14), read-only: the Actions REST API (56
merge-group runs from 2026-11-21 to 2026-12-12, every recorder job's phase lines), a full
local run of the owner's recorders timed test by test, a profiling copy of `rv.record.ts`
(never committed), and node benchmarks of the code the tests drive, at this base (98841efe6)
and at `recorder-shards.md`'s (a06fc61db).

## Where the time goes

A full local run of the owner's two recorder files, 625 tests, 2,165 s of tests:

| Block | Tests | Sum | Fresh owners a test |
|---|---|---|---|
| each door under each admission state | 156 | 1,082 s | 4 |
| the table's doors | 157 | 584 s | 1 |
| every door, as a live run | 156 | 253 s | 1 |
| every door | 156 | 246 s | 1 |

- **Per test: a fresh owner's first call, about 1 s.** 1,092 fresh owners a side (7 a door).
  Inside one, `gated()` is 930 to 1,560 ms, all but about 70 ms of it the first call on the
  new object, whose constructor replays every migration from zero. That replay, on node's
  SQLite, is 481 to 534 ms for a06fc61db's 28 migrations and 812 to 1,024 ms for today's 50;
  the schema they end at, made from its own text, takes 20 to 28 ms. So about 45 % of a
  side is migrations replayed, and each migration adds about 15 ms to every fresh owner. In
  an admission test the four owners are about 80 % of its time.
- **Per call: the recorder's own reading of the table, about 1.7 ms.** `asked()` called
  `ownerRows()` on every call to learn whether the door takes a stop; `ownerRows()` checks
  the whole table at each read (each step's row found by a scan), 0.82 to 1.39 ms at 140
  doors and 1.52 to 2.30 ms at 156. The calls a door test makes are its callers x its
  request shapes, fixed in the doors, so the owner's own work is no quadratic of doors x
  calls; the recorder's reading is, and it was half of each call's time (the same 528
  calls on one owner, 1,851 to 1,931 ms through `asked()`, 972 to 1,025 ms with the stop
  doors read once). About 97,000 calls a side.
- The CI owner phase, summed over a run's shards: 1,171 s (2026-11-21 to 11-23), 1,609 s
  (11-24 to 12-02), 1,955 s (12-06 to 12-12), while the doors phase moved 53 to 62 s.

## What it does

1. **`asked()` reads the stop doors once** (`owner/test/record/support.ts` `STOPS`), when
   the module loads, from the same `ownerRows()`. Its answer is the same for every call, so
   every recorded line is the same: a full local run before and after records the same
   15,288 `RPC` and 82,334 `RV` lines, byte for byte once sorted as `ci/record.ts` sorts them
   (sha256 `ea32bd27b32222e1` and `e463aa1a380f32b1`, each the same on both). The tests'
   time went from 2,165 to 1,908 s (the table's doors 584 to 453 s), on a shared host whose
   load fell during the second run; the cleaner measure is the A/B above, about 1.7 ms a
   call, about 165 s a side, 8 %.
2. **The count stays nine.** #6029's run at nine took 361 s at its slowest shard, and
   `recorder-hang.md` measured a max of 388 s over 37 shards: both under 7 minutes. This cut
   takes about 8 % off each shard's owner phase.

## Weighed and refused

- **Fewer fresh owners.** The admission states and the doors each have an owner of their
  own because a door's calls change what the next call sees (a grant revoked, a file
  written, the admission itself set): sharing one would make a door's lines depend on what
  ran before it in its shard, and a door added would move them. No runtime copies an
  object, and a test-only way to make one would record an owner production never makes.
- **A test-only path past the migrations.** The same: the recorders record the owner as it is
  born.
- **Raising the count.** The count stays nine while the slowest shard is under 7 minutes;
  `ci-recorders.md` item 9 (raise it once a shard passes 7 minutes) still applies until
  `untangle/fresh-schema` lands.

## Proof

| Mutation | Fails |
|---|---|
| no stop handed to a door that takes one (`STOPS.has(door) && false`) | `rv`: 42 `codeRun` lines differ, refused `codeRun takes its caller's stop` where they answered `code_mode_off` |

## Left

- [x] ~~A fresh owner object made from the schema its migrations end at, not by replaying each
  one: about 45 % of a recorder side, growing about 15 ms a fresh owner with each migration,
  and the same cost in every owner test and in production's first wake of every new owner.
  It changes how every object is born and the migration contract the sandbox Worker's
  objects share (`contract/src/migrate.ts`), its digests and append-only lock, and the
  every-earlier-version test (`budgets-ci-3.md`), so it is researched first: whether
  workerd's SQLite stores the same schema text after an `ALTER` as where the schema is
  generated, the seeded rows and `sqlite_sequence`, trigger order: `untangle/fresh-schema`.
  Process first (every PR pays it): it takes the next free slot ahead of product work; its
  research started on 2026-12-12.~~ Built (`fresh-schema.md`): every new object, of the
  owner's and the sandbox's three classes, is born from its lock's `born`, the schema its
  pinned migrations end at, which `pin` writes; the workerd guard holds a born object equal
  to one replayed from migration 1 (schema in rowid order, rows, `sqlite_sequence`,
  digests), and workerd stores the snapshot as node made it. The recorders' fresh owners are
  born too; their shards' time is read again from this change's own CI run.
