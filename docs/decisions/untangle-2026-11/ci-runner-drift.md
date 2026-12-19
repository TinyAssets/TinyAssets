# ci-runner-drift as built (2026-12-13)

`untangle/ci-runner-drift`: merge group 49120780847 (#6077) failed `platform-tests (doors)`
with four tests at the doors' 14 s class timeout, and run 49121489777 (#6074) failed
`cutover-dry-run (ci)` with three `gate.test.ts` tests at the 5 s floor, both after #6085 made
every budget scale with the runner's calibrated speed. No line named this branch; the brief was
its one source, so nothing is ticked and no line is added for its own work.

## What failed, and why

Read-only: the Actions API (every Tests run from 13:58Z to 14:31Z, 41 ci and doors leg logs,
738 legs' step times) and local runs.

1. **The calibration read both runners as usual.** Both ran #6085's median-round calibration;
   their timeouts stayed unscaled (14000 ms only at a speed of at most 1.035, 5000 at 1).
2. **Their CPU was at its usual speed; their disk was not.** In the doors leg every guard file
   ran 0.9 to 1.5 times its median over 19 usual doors legs, and so did the workerd files that
   store nothing (`authkit.test.ts` 0.8, mid-slowdown); the files that make owners and write
   their storage ran 6 to 25 times (`runs` 25.4, `operator` 20.0, `import` 12.2, `egress`
   8.9). In the ci leg the guards ran at their usual times and `gate.test.ts` took 41 s
   against 0.5 to 0.9. Each leg's disk-bound steps were slow before its tests: `npm ci` 43 s
   and 33 to 41 s against 8 to 13, the dry run's tree edit 4.0 s against 1.2, Vite's
   transform 56 s against 1. #6076's dry-run doors leg (`ci-timeouts.md` item 1) had the same
   shape. So it is not a runner slowing mid-leg: the disk was slow from the start, and the
   calibration, a V8 workload with no I/O, cannot see a disk.
3. **Every workerd test's storage is on that disk.** Miniflare keeps each Durable Object, KV
   namespace, R2 bucket and cache as SQLite files under `join(os.tmpdir(), "miniflare-...")`
   (its constructor; the workerd's open files during `gate.test.ts` are
   `/tmp/miniflare-<hash>/do/tinyassets-owner-OwnerDO/<id>.sqlite{,-wal,-shm}`). The pool sets
   its persist options itself: `unsafeEphemeralDurableObjects`, `defaultPersistRoot` with each
   `*Persist`, and `resourcePersistencePath` all left them there. `TMPDIR` moves them.
4. **The ci gate failures are the same cause**, not a cost the measurement never saw: the
   auxiliary owner Worker starts with the pool, and the owner describe's first test only makes
   the first owner, as each test there does, a cost the ci/workerd slowest (205 ms, that
   describe's fourth test) measures. Its tests eased from 12 s to 2.5 s as the disk did, and
   the files gate's, which store chunks, were 2 to 10 times too.
5. **Why the record said otherwise.** `budgets-variance.md` read "a measurement taken before
   the tests sees a slow runner" from `npm ci`'s correlation with the test step; `npm ci` is
   the disk. Its CPU evidence was one runner (#5635), so CPU-slow runners exist and the
   calibration covers them. #6085 proved its fix beside CPU hogs.

## Decided

1. **Every platform Vitest process keeps its temp folder in memory, on Linux.** `project()`
   calls `tempFolder()` (`platform/ci/temp.ts`), which sets `TMPDIR` to `/dev/shm`, the tmpfs
   most Linux hosts mount, as a config makes its projects, before any pool or test worker
   starts. Each pool's storage, and the tests' own temp folders, are then in memory; what the
   tests do is CPU and memory, which the calibration reads. macOS and Windows mount no memory
   folder by default, and keep theirs (their runs are the desktop's and the sandbox runner's
   Node tests). The largest a leg writes is the owner sizes shard 3/3's, 1,194 MiB at its peak.
   - **A temp folder the run's caller named is kept** (`TMPDIR`, `TMP` or `TEMP`, the order
     `os.tmpdir()` reads them): theirs, a memory folder or a disk they chose, as it is and
     unchecked, since it was the run's folder before this change chose any and behaves as it
     did. The runner's root tests ask it whether it runs programs, as their boxes need it to
     (below). GitHub's runners name none (its default variables list `RUNNER_TEMP`, not
     `TMPDIR`: docs.github.com `actions/reference/workflows-and-actions/variables`, read
     2026-12-13), so CI is in memory.
   - **A `/dev/shm` a run cannot use is refused at config load** (Fact 8): one missing or
     unreadable (a minimal container or chroot), not a tmpfs, with less free than a run needs
     (`statfs`), or that runs no programs, throws, naming the folder, what is wrong, what a
     run needs and the fix (set `TMPDIR`, or give it room and exec: Docker's
     `--tmpfs /dev/shm:exec,size=2g`, as `--shm-size` keeps it `noexec`). Docker's default
     is 64 MiB, `noexec`; a full one fails miniflare's writes as SQLite's "database or disk is
     full", and a `noexec` one fails each test that writes a tool in the temp folder and runs
     it (`deploy/guards/deploy.test.ts`'s fake tools, `import/guards/host.test.ts`'s
     `python3`, `ci/guards/legs.test.ts`, `sandbox/runner/core/hooks.test.ts`) with EACCES,
     on assertions that name no folder.
     - A run needs 1,433 MiB (`NEED_MIB`): the 1,194 MiB peak and a fifth more, the untangle
       skill's margin from a ceiling, so a run a little past the measured peak is refused with
       the fix rather than filling the folder. One figure for every workspace, from the largest
       measured, as the choice is made before the run knows which files it will run. It is
       checked once, as the run starts, and reserves nothing, so the margin covers one run at a
       time: two started together on one host can each pass and fill it between them (heavy
       runs take the host's run lock, the untangle skill).
     - Whether it runs programs is asked by running one (`runsPrograms`: a 0755 script in a
       folder of its own there, run once and removed), not read from `/proc/self/mountinfo`.
       Running one is what those tests do, so the probe fails exactly where they would, for any
       cause: the `noexec` option (the kernel refuses `execve`, a script's included), a security
       module's policy, which no mount option shows, or a sandbox kernel's own rules. The
       mountinfo read sees mount options alone, needs the mount that holds the folder found by
       longest prefix and its escapes parsed, and under gVisor only its own procfs: gVisor
       keeps `MS_NOEXEC` in its VFS (`pkg/sentry/vfs/mount.go`), but no source read showed its
       mountinfo printing it (research §8). Docker and Podman (runc, crun) show the host
       kernel's options, where either way works. The probe costs one `/bin/sh` per config load.
   - **The guard accepts a caller's folder**: `temp-folder.test.ts` holds a run on Linux to a
     tmpfs or to a folder named; with none named by the caller, the one named is the config's,
     which `tempFolder` found a tmpfs with room that runs programs. Its other tests hold the
     choice itself: kept, set at 1,433 MiB free, and refused at 64 and 1,432 MiB, off a tmpfs,
     with no `/dev/shm` (`statfs` throwing `ENOENT`) and in one that runs no programs; and
     `runsPrograms` itself, which runs one in a folder that allows it, leaves nothing there,
     and fails where there is no folder.
   - **One choice for the runner's root tests too.** `sandbox/root-tests.mjs` runs in its own
     process, which loads no config, so its preflight's box, its boxes' Node and its sweep were
     in `/tmp` while the boxes (`runner/test/harness.ts`, in the vitest it starts) were in
     `/dev/shm`. It now calls the same `tempFolder()` first; vitest inherits the folder and
     keeps it, and the run under `sudo`, which resets the environment, is given it
     (`env TMPDIR=`). The suite's own temp dir, where the boxes' Node is copied, is asked the
     same `runsPrograms` before any box, so a folder that runs no programs, a caller's
     included, is refused there: the preflight's box mounts a tmpfs of its own, whose flags
     are not the folder's, so a folder in common does not by itself test exec there.
2. **What is and is not scaled is said where it is decided**: `classes.ts`'s header and
   `calibrate`'s, `ci-timeouts.md` "What it does" 2 and `budgets-variance.md` item 1, each
   corrected. Not scaled: a disk (taken out of the tests' path instead), and a CPU slowdown
   that starts after the config loads, which no run read here showed: in both legs the CPU
   work stayed at its usual speed while the tests failed.

Weighed:
- **Re-measuring the runner where a timeout fires** (a recalibration on the Node side, in a
  reporter or `onTestFailed`, and a re-run on its timeout): a CPU recalibration reads these
  runners as usual too, so it fixes none of them, and a re-run is Chromium's retry, which
  `budgets-variance.md` item 3 refused (it reruns on the same runner; this disk stayed slow
  about seven minutes).
- **A disk round in the calibration**, the speed the larger of the two ratios: a second
  reference to measure on CI, a Node SQLite round assumed to track workerd's (the doors' files
  ranged 2 to 25 times beside `npm ci`'s 4), still read once at load, and the slow disk kept
  in the tests' path with every budget scaled up for it rather than the cost taken away.
- **The leg's own progress against the measurement**: `budgets.json` holds each project's
  slowest test, not each test's, and a test's timeout is fixed before it runs.
- **`TMPDIR` as the CI jobs' `env`**: three jobs' copies, which `legs.test.ts` refuses (an
  `env` can make a leg a no-op), with #6078 open on both files, and no local run would get it.
- Bazel's sizes, Chromium's launcher and pytest-timeout scale no timeout by a machine's disk;
  PostgreSQL's advice for a database that needs no durability is a memory-backed data folder
  (research: `ta-work/untangle/ci-runner-drift.research.md` §4, each source with its URL).

## Proof

| Mutation | Result |
|---|---|
| `project()` calls no `tempFolder()` (M1) | the guard fails: "/tmp: expected false to be true" |
| `tempFolder` sets `TMPDIR` over a caller's (M2) | "keeps the temp folder ... named" fails |
| `tempFolder` checks no room (M3) | "refuses a memory folder ..." fails: expected to throw |
| `tempFolder` checks no tmpfs (M4) | "refuses a memory folder ..." fails: expected to throw |
| `NEED_MIB` the bare peak, 1194 (M6) | "refuses a memory folder ..." fails: names 1194, not 1433 |
| `statfs`'s error thrown raw (M7) | "refuses a host with no memory folder" fails: got "ENOENT" |
| `tempFolder` accepts a folder that runs no programs (M8) | "... runs no programs" fails |
| `boxNode` asks nothing of its folder (M9) | in a noexec folder, the box tests fail (exit 126) |

M1 runs with no `TMPDIR`, `TMP` or `TEMP` given; with this host's own `TMPDIR=/tmp` the guard
passes, as a caller's folder is theirs. M8's test expected a throw and got none. M9 runs
`box.test.ts` alone with `TMPDIR` a noexec tmpfs: the preflight passes and the boxes cannot run
their Node. With this branch the suite exits 2 before any box ("cannot run from the temp
folder, which runs no programs (... EACCES)"), and a config load in a mount namespace whose
`/dev/shm` is remounted `noexec`, no temp variable given, stops at startup: "the tests' temp
folder, /dev/shm, runs no programs (spawnSync /dev/shm/ta-exec-.../probe EACCES)".

Its guard reads the run's temp folder from a file that makes no project, so what it reads is
what the run's config set. On a disk slowed 6 s after the start, after the config calibrated
(`slowdisk.so` in the run, workerd included: 3 ms a write and 30 ms an fsync to a regular file
not on tmpfs, no CPU taken), no `TMPDIR` given, the same mutation and this branch:

| Run on the slowed disk | Without `tempFolder()` | This branch |
|---|---|---|
| `ci` `gate.test.ts` | 2 of 16 time out at 8000 ms (slowest 14,027) | 16 pass, slowest 227 ms |
| `doors` `runs`/`api-keys`/`import`/`egress` | 7 of 125 time out at 20s | 125 pass, slowest 3.5s |
| A test that never ends (`ci`, removed after), its own run | | fails at 5000 ms |

The gate's and doors' class timeouts read 8 and 20 s, not 5 and 14, since the shared build
host's load (18 to 25 on four cores) read as a slower CPU, which they scaled for; the test that
never ends was a run of its own, later, whose calibration read a speed of 1 (5000 ms, `ci`'s
floor). The doors' failures are CI's own files (`import`, `egress`), and the gate's the owner
describe's.

## Retro-check

- Runs since #6085 that failed on class timeouts alone: 49120780847 (#6077's merge group,
  doors) and 49121489777 (#6074, dry-run ci), both the disk-slow runner, both fixed by this.
  The window's other failure, 49119787737 (#6075, `platform-sizes (doors)`), is an assertion
  in #6075's own change (`answer-reads.test.ts:107`).
- Open PRs: none touches `project.ts`, `classes.ts` or these logs. Eight touch `tasks.md`,
  which this adds one line to, under #6085's block.
- `untangle/budgets-remeasure` measures reports whose storage is in memory once this merges,
  so its figures may fall; its `live:` wait already falls after this.
  `untangle/sandbox-look-clock` (the sandbox's real-time waits) is independent of this.

## Owed

- [x] ~~The memory legs (`owner/memory/leg.mjs`, `gateway/memory/egress.mjs`) and the doors'
  browser test run workerd with its storage in `mkdtemp(tmpdir())` on the runner's disk, and
  are not Vitest runs, so this does not reach them; the memory legs' time bounds scale by the
  CPU alone. Moving their storage changes what the memory legs measure, so it is its own PR
  with its `test:memory` runs (`untangle/legs-storage-memory`).~~ Each makes its storage's
  home where `tempFolder()` is chosen: every leg's folder through `legFolder()`
  (`ci/own-workerd.mjs`), and the doors of both end-to-end tests (the desktop app's too) in
  `startDoors()`; no bound or budget changed, with the figures in
  `untangle-2026-11/legs-storage-memory.md` (`untangle/legs-storage-memory`).
