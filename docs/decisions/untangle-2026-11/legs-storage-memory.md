# legs-storage-memory as built (2026-12-13)

`untangle/legs-storage-memory`: #6088's owed line (`ci-runner-drift.md` "Owed") and its
`tasks.md` item: the memory legs and the doors' browser test run workerd with its storage on
the runner's disk, which #6088's `tempFolder()` did not reach, as they are not Vitest runs.

## Research

Read first, built after (Fact 14). Local runs on the build host (4 cores, shared with other
sessions' runs: a load of 1 to 12.7 over the runs here), each run's load recorded.

1. **Where each picks its folder.** Each takes `os.tmpdir()`, which Node reads from `TMPDIR`
   (then `TMP`, `TEMP`) at every call, `/tmp` when none is set:
   - `owner/memory/leg.mjs` makes its folder with `mkdtemp(join(tmpdir(), "owner-memory-"))`
     for its bundle, config and `objects/`, the disk service its `LegOwner` object's storage
     is (`durableObjectStorage = (localDisk = "objects")`). Its workerd's open files, sampled
     each second through a run: `objects/owner-memory-leg/<id>.sqlite{,-wal,-shm}` and
     `metadata.sqlite{,-wal,-shm}`, written through every case, and five `etilqs_*` files
     (deleted at open), SQLite's own temp files, which it puts in `TMPDIR` (else `/var/tmp`,
     `/usr/tmp`, `/tmp`), inherited from the leg. Its chunk store is an isolate's memory.
   - `gateway/memory/egress.mjs` makes `egress-memory-` the same way, for its three bundles
     and config, which workerd reads once as it starts. Its `LegOwner` object's storage is
     `inMemory`, and its control record a Worker entrypoint, so its workerd opened no file
     there, nor any other under `/tmp`, in a run sampled each second: nothing it measures
     waits on a disk now.
   - The doors' browser test (`test:app -w doors`: `node --test` runs `app.e2e.mjs` in a
     process of its own) starts the doors with `startDoors()` (`test/e2e-doors.mjs`), a
     `new Miniflare(...)` with no persist option, so every Durable Object, KV namespace, R2
     bucket, cache and mail store is SQLite under `join(tmpdir(), "miniflare-<hash>")`, as in
     the Vitest pools before #6088 (another worktree's run on this host, sampled:
     `/tmp/miniflare-<hash>/do/tinyassets-owner-OwnerDO/<id>.sqlite{,-wal,-shm}`, `kv/`,
     `r2/`, `cache/`, `email-store/`); its Workers' bundles (`ci/workers.ts` `bundle`) are
     there too. Chromium is launched with the process's environment, less its proxies.
   - Found beside them: `desktop/test/app.e2e.mjs`, the desktop app's end to end (CI's
     `platform-checks (desktop app)`, on Linux), calls the same `startDoors()`.
2. **One shape: `ci/temp.ts` `tempFolder()`, called where each starts its workerd.** It is
   the one place that decides a run's temp folder, with its refusals (no `/dev/shm`, not a
   tmpfs, under the room a run needs, runs no programs), and it keeps a folder the caller
   named. It sets `TMPDIR`, so everything that follows takes it: the leg's or Miniflare's
   folder, the bundles, SQLite's temp files in workerd, and Chromium's. A second rule would
   be a copy: a leg's own `/dev/shm` path skips the refusals and a caller's folder; the owner
   leg's storage made `inMemory` (as the gateway's is) leaves SQLite's temp files, the doors
   and the shape production's storage has (WAL files) out; Miniflare's `defaultPersistRoot`
   covers Miniflare alone. Weighed against each entry calling it at its top, as
   `sandbox/root-tests.mjs` does: that is a call order every caller must know (the desktop
   test makes its own folders at load, then starts the doors), so the function that makes
   the storage's home calls it instead, as `project()` does: `startDoors()` first, and the
   legs' one folder maker, `legFolder()` in `ci/own-workerd.mjs` beside their `ownWorkerd`.
   A second call keeps the first's choice (the folder is then named), so a caller that chose
   already is unchanged. Its `NEED_MIB` (1,433) is the Vitest runs' peak and a fifth: a leg
   keeps far less there (below), and is refused, naming the fix, where a Vitest run is.
3. **What it changes in what the legs measure.** (Figures: below, "Measured".)
   - Their memory figures are each isolate's V8 heap (`usedSize + backingStorageSize`, read
     through the inspector); SQLite's pages, the page cache and a tmpfs's pages are outside
     it, so no memory figure moves.
   - The owner leg's time checks (an edit's time a chunk against a request's CPU limit, each
     queue's turnover against `SLOT_WAIT_MS`, the egress ends against a beat) are wall time
     that holds its object's SQLite writes. On a disk, a write's wait is in the figure, which
     the bound's scale (`RUNNER.speed`, CPU alone) never sees; in memory, the figure is CPU
     and memory work, which it does. The bounds are production's own (`CPU_LIMIT_MS`,
     `SLOT_WAIT_MS`, `EGRESS_BEAT_S`), so none changes, and none is near its ceiling.
   - The gateway leg's checks hold nothing on a disk, before or after; its pool check's holds
     (1 s, `SLOT_WAIT_MS` + 1.5 s) are fixed. Its folder moves for the one rule alone.
4. **The browser test's fixed bounds** (30 to 180 s a test, 300 s for its setup, a 10 s
   wait) are liveness bounds; its slowest test took 12.5 s on disk.

## Measured

Each leg run alternately on the disk (`TMPDIR=/tmp`, a folder the caller names, kept as it is,
which is where `main` keeps it) and in memory (no temp folder named), so the host's load,
which moved from 1 to 12.6 through them, fell on both; and before the change, on `main`.

| Owner leg (`test:memory -w owner`) | On the disk (6 runs) | In memory (5 runs) |
|---|---|---|
| An edit's time a chunk, at 96 MiB | 15.6 to 24.2 ms | 19.2 to 23.1 ms |
| `EDIT_BYTES_MAX`'s time, against 30 s times the speed | 7.8 to 12.1 s | 9.6 to 11.6 s |
| A full queue's turnover, against 10 s | 28 to 44 ms | 35 to 42 ms |
| A one-unit queue's turnover, against 10 s | 81 to 258 ms | 99 to 139 ms |
| The egress ends, against a 60 s beat | 1.18 to 2.00 s | 1.15 to 1.65 s |
| Its wall time | 180 to 261 s | 177 to 277 s |
| Every memory figure (72 rows) | | their medians the same, within 0.01 MiB |

The gateway leg, 5 runs on the disk and 4 in memory: every one of its 19 memory figures the
same within 0.03 MiB, every check passed, 21 to 24 s each. The doors' browser test, 2 runs
each: 50 tests pass (49 before this test), 57 to 70 s; its slowest test 11.1 to 12.5 s
either way (the first test carries the setup's, 7.8 to 9.9 s), and its workerd's open files
in a run in memory all under `/dev/shm/miniflare-<hash>/`.

On this host's disk, which is not slow, the time figures are the same within the load's noise.
On a slow disk they are not: with #6088's `slowdisk.so` in the leg and its workerd (3 ms a
write and 30 ms an fsync to a regular file not on a tmpfs, no CPU taken), the leg on the disk
stopped at its egress case, whose one request waits on its 16,000 opens' writes (`fetch
failed`, 551 s in), and in memory it passed in 181 s with its usual figures (20.8 ms a chunk,
the ends 1.24 s). A leg's folder at its peak in memory: the owner leg's 262 MiB, the doors'
Miniflare folder 7 MiB, under the 1,433 MiB `tempFolder()` asks.

## Decided

1. **Each makes its storage's home where `tempFolder()` is chosen** (research 2): every leg's
   folder through `legFolder(prefix)` in `ci/own-workerd.mjs` (the owner leg's, the gateway
   leg's and `owner/memory/baselines.mjs`'s, the floors run by hand), and the doors in
   `startDoors()`, first, before its bundles and its Miniflare, which serves the doors'
   browser test and the desktop app's end to end alike. The desktop test's own folders, made
   as its file loads, and its Electron, given the environment it read then, stay where the
   caller's temp folder is: the app's own files on a disk, as a user's are; only its doors
   move.
2. **No bound or budget changes** (research 3, "Measured"): the memory figures do not move;
   the owner leg's time figures hold its object's writes, which on a disk wait on it and which
   its CPU-scaled bounds never covered, and in memory are CPU and memory work, which they do;
   each is at most 40% of its bound here (`EDIT_BYTES_MAX`'s 12.1 s of 30 s, on the disk under
   a load of 10, as on `main`). The browser test's liveness bounds hold, its slowest test a
   tenth of its 120 s. `platform-checks`' and `platform-app`'s watchdogs (26 and 15 minutes)
   are unchanged.
3. **Each is held by a test**: the own-workerd guard runs a stand-in leg with no temp folder
   named (its folder under `/dev/shm`, and the workerd it starts given `/dev/shm`) and with one
   named (both the caller's), and holds every `memory/*.mjs` leg to `legFolder()`, none making
   its own folder in the temp folder; the browser test holds the doors' storage in memory on
   Linux unless the test's caller named a temp folder, read before `startDoors()` chooses one.
4. `temp.ts`'s header names its new callers, and that a second call keeps the first's choice.

## Proof

| Mutation | Result |
|---|---|
| `legFolder` chooses no temp folder (M1) | own-workerd "makes a leg's folder ...": `[false, '/tmp']` |
| `legFolder` makes its own `/dev/shm` folder, a copy of the rule (M2) | same test: `[true, '/tmp']`: the workerd is not given it |
| `legFolder` chooses after it makes the folder (M3) | same test: `[false, '/dev/shm']` |
| the owner leg makes its folder in `tmpdir()` itself (M4) | "has every leg make its folder with legFolder": `[..., false, true]` |
| `startDoors` chooses no temp folder (M5) | the browser test's "keeps the doors' storage in memory ...": not ok |

Each was run with no `TMPDIR`, `TMP` or `TEMP` given, as on CI; M5 with this host's own
`TMPDIR=/tmp` passes, as a caller's folder is theirs.

## Retro-check

- #6086 (`untangle/app-e2e-restore`), merged while this was built, added hooks around each of
  the browser test's tests; merged in, the test passes whole (50, with no temp folder named and
  with this host's `TMPDIR=/tmp`), its hooks passing over this test, which runs before any
  sign-in. Open PRs #6093, #6078 and #6069 touch `tasks.md`, which this changes in its own
  item alone. None touches the legs, `own-workerd.mjs`, `e2e-doors.mjs` or `temp.ts`.
- `untangle/budgets-remeasure` measures Vitest reports, which no leg here writes.

## Owed

Nothing: the desktop app's own folders and its Electron stay on the caller's folder by the
decision above, not as work left.
