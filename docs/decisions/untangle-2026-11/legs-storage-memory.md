# legs-storage-memory as built (2026-12-13)

`untangle/legs-storage-memory`: #6088's owed line (`ci-runner-drift.md` "Owed") and its
`tasks.md` item: the memory legs and the doors' browser test run workerd with its storage on
the runner's disk, which #6088's `tempFolder()` did not reach, as they are not Vitest runs.

## Research

Read first, built after (Fact 14). Local runs on the build host (4 cores, shared with other
sessions' runs: a load of 2.4 to 12.7 over the runs here), each run's load recorded.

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
