# untangle/device-scratch-disk as built (2026-12-19)

The owed line of `device-scratch-clear.md`: "A device run on a real small disk in CI, so the
device's told event is held by a test: a macOS `hdiutil` image, as `runner/fold.test.ts` makes
one, in a job of `platform-desktop-macos.yml` (`untangle/device-scratch-disk`)". Built from the
research (Fact 14, 2026-12-19, read against `main` at `bbd2e2f68`), summed up below with its
sources. A test, the helpers it shares and a CI job; and one product fix the test found: the
device made room after its first write, not before (design item 6).

## What it answers

#6102 moved the scratch's rule into the core and had the device run it before each run, but no
CI test held what the device does on a low disk: the core's let-go is held on a tmpfs in the
sandbox's root suite, and the device's suite runs unprivileged and mounts no disk, so it held
only that the device runs the rule (stamps). Its mutation "the device pushes nothing it
cleared" failed no CI test (`device-scratch-clear.md`, how it was proved). Run on a real low
disk, the device also failed before it pruned (design item 6).

## The design, as built

1. **The test** (`platform/desktop/runner/scratch-disk.test.ts`): the device's data and cache
   folders on a 32 MiB APFS image, as on a Mac both are on the user's one disk. Four agents'
   scratch, least recently used first: `main` (the run's own agent, live at its own start,
   `device.ts` `#launch` puts it among the live runs before it runs), `locked` (a file its user
   locked, `chflags uchg`), `idle` (half the disk), `recent` (written a MiB at a time, each
   synced, until the rule's own `low(diskOf(...))` reads the disk low, then a MiB more: short
   enough that the run's own writes, its sync-in's SQLite mirror, fail unless the room is made
   first, which is what shows the order, design item 6). The threshold is never written in the
   test. One run of `main` on a fake pi CLI. Held: it ends 0;
   it tells exactly one `ta.scratch_cleared` with `place: "device"`, `evicted: ["idle"]`,
   `uncleared: ["locked"]`, freed bytes above zero and the disk's total; the disk no longer
   low; `idle`'s scratch and stamp gone, the other three kept where they were, the locked file
   in its folder and nothing held aside.
2. **The folder its user cannot clear is a locked file** (Finder's Locked is the user
   immutable flag, `uchg` [EL2][M1][M2]; XNU refuses a delete of it, `EPERM` [X1]). It needs no
   privilege, so the test runs the same on any Mac, a developer's included, and the remover
   never unlocks (it changes modes alone, `fsafe.ts` `removeWithin`, which rethrows any error
   but `EACCES` at once, told as `uncleared`). Not taken: a root-owned folder, which needs
   `sudo` in the test and an image attached `-owners on`, since a disk image mounts with its
   owners ignored [M3], under which root's folder reads as the user's and is removed.
3. **One image helper** (`platform/desktop/runner/test/disk-image.ts` `diskImage(format)`):
   the make, attach and detach moved out of `fold.test.ts`, which keeps its fold probe in a
   `beforeAll` of its own after the attach. One size for both, 32 MiB, which fold's job already
   proves on `macos-15`: APFS goes down to about 1 MB [EL1], but filling 32 MiB takes well under
   a second, the job's time is its install, and a size parameter would be one caller's.
4. **One harness for a device run**: `test/fakes.ts` now holds the hook program the runner
   carries (`PROGRAM`, built in `device.test.ts` and `confined-run.test.ts` alike) and the fake
   CLI (`installFake`, `device.test.ts`'s `install` moved as it was, taking the layout).
   `device.test.ts` and `scratch-disk.test.ts` call both; `confined-run.test.ts`, which runs
   the real CLI, takes `PROGRAM` alone.
5. **The job** (`platform-desktop-macos.yml` `scratch-disk`): the guard setup and `npm run
   test:guards -w desktop -- runner/scratch-disk.test.ts`, a 10-minute watchdog as
   `fold-disk`'s. The test is `describe.skipIf(process.platform !== "darwin")` with
   `runs-in=platform-desktop-macos.yml:scratch-disk`: Linux reports it skipped, never passed,
   and `required-tests` refuses a test that passed in no leg unless the job its `runs-in=` names
   runs it (`ci/coverage.ts`, `ci/guards/legs.test.ts` `guardProblems`). A job of its own, not a
   second file in `fold-disk`'s step: each job proves one thing under its name, and the two run
   side by side. The workflow's triggers gain `core/scratch.ts` (a change to the rule ran no
   macOS job) and the test.
6. **The room first, before anything the run writes** (`desktop/runner/run.ts` `DeviceRun#run`).
   The test's first macOS runs failed: the run ended 1, `ta.runner_error` "Error: disk I/O
   error" (SQLite's), and the disk still low after it, so nothing was let go; a run on the same
   image before the fill ended 0. The device pruned in `#runCli`, after the sync-in, whose
   mirror is SQLite in WAL mode in the data folder, though `device-scratch-clear.md` item 2's
   reason was that the room comes first. At a real disk's low water (a tenth of it, gigabytes)
   the sync-in succeeds, but one run's scratch can fill the disk from there, and then every
   later run failed at its sync-in, never letting that scratch go. The pruning now runs in
   `DeviceRun#run` after the two refusals that write nothing (`device_unconfined`,
   `engine_not_installed`: an unconfined runner still prunes nothing) and before the hook's
   checks, the sync-in and the CLI; `#runCli` still makes its agent's scratch and marks it
   used. The research was done again first (Fact 14). Weighed and not taken: the data folder
   off the image, or a bigger image, either of which passes the test and hides the order. The
   kubelet does the same under disk pressure: what it keeps as a cache goes before the work is
   touched [K2].

## The research, in brief

- **The code** (cites at `bbd2e2f68`): the rule's `low` is exported, its share is not
  (`core/scratch.ts:34`, `:51-53`); the pruning tells any removal that throws as `uncleared`
  (`:147-156`); the device prunes in `#runCli` and pushes what it returns
  (`desktop/runner/run.ts:808-813`); a run is live before it starts (`device.ts:458-470`); the
  image maker was local to `fold.test.ts` (`:34-79`); the device test's comment said its suite
  cannot mount a small disk (`device.test.ts:867-868`).
- **Market leaders**: Kubernetes' node e2e eviction tests fill a real node's disk 1 MB at a
  time until the kubelet's disk-pressure eviction fires, derive the threshold from the node's
  live free bytes rather than hard-coding it, and hold the eviction by its told events, its
  order and the pod it must never evict [K1]. This test does the same at its scale: fill until
  the rule says low, assert the told event, the order and the live agent kept.

## How it was proved

- macOS CI (`scratch-disk`): the test failed on main's order (design item 6), the run's
  failure in its first assertion; a diagnostic commit, since removed, ran the device on the
  image before the fill (ended 0, 32.8 MB free) to tell SQLite on APFS from a disk short of
  room. With the order fixed, the test passes at `e818d3c5e` (722 ms). `4561e1ade` dropped the
  MiB it writes past low, which held the order: it leaves the disk short enough that the
  sync-in's mirror fails when the pruning comes after it. The margin is back, and the order's
  mutation was pushed again on the restored test (the table). The fill's room holds to the
  pruning only because the layout is fresh: `pruneScratch` sweeps held-aside trees and forgets
  stamps of scratch gone before its first read, and here there are none. Two mutations were
  pushed as their own commits, their jobs read red, and restored; the others were run by hand
  only, to keep CI pushes few.
- By hand on Linux, uncommitted: the same test with a 32 MiB tmpfs for the image and
  `chattr +i` for the lock (this host is root, and an immutable file refuses root's unlink):
  it passes in about a second, on main's order too (SQLite has its room on tmpfs).

Each mutation was applied to `run.ts` with `sed` or a script, run, and restored (`cmp`
against the original):

| Mutation (`run.ts`) | By hand (tmpfs) | macOS CI |
|---|---|---|
| never prunes | fails: no event told | fails: disk I/O error, no room made (`213b87601`) |
| pushes nothing it cleared | fails: no event told | not pushed (by hand only) |
| prunes in `#runCli`, after the sync-in | passes | fails: disk I/O error (above) |
| hands the prune no live agents | fails: own agent evicted | not pushed |

## Untangle check

- Found: the image maker local to `fold.test.ts`, which a second Mac disk test needs. Fixed:
  `test/disk-image.ts`, both calling it; fold's probe stays fold's.
- Found: the hook program built the same way in two test files, and the fake CLI local to
  `device.test.ts`. Fixed: both in `test/fakes.ts`, every caller calling them.
- Found: the macOS workflow ran on no change to the rule itself (`core/scratch.ts`). Fixed: a
  trigger.
- Found: `device.test.ts`'s comment said the device's let-go on a low disk was held only by the
  core. Fixed: it names this test.
- Found (this test, on macOS): the device made room after the sync-in, its first large write,
  so a disk its scratch filled failed every later run before the pruning. Fixed: the pruning
  at the run's start, before anything it writes (design item 6).
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

Nothing: the one line this branch owed is done (`device-scratch-clear.md`).

## Sources (read 2026-12-19)

- [K1] https://raw.githubusercontent.com/kubernetes/kubernetes/master/test/e2e_node/eviction_test.go
- [EL1] https://eclecticlight.co/2019/08/12/hitting-the-limits-of-apfs-is-both-easy-and-confusing/
- [EL2] https://eclecticlight.co/2026/05/30/protect-files-with-the-locked-or-immutable-flag/
- [M1] https://keith.github.io/xcode-man-pages/chflags.1.html
- [M2] https://keith.github.io/xcode-man-pages/chflags.2.html
- [M3] https://keith.github.io/xcode-man-pages/hdiutil.1.html
- [X1] https://github.com/apple-oss-distributions/xnu/blob/main/bsd/vfs/vfs_subr.c
  (`vnode_immutable`, `vnode_authorize_checkimmutable`, `vnode_authorize`)
- [K2] https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/
  ("Reclaiming node level resources")
