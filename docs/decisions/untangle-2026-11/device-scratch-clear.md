# untangle/device-scratch-clear as built (2026-12-13)

The owed line of `device-scratch.md`: "A device's scratch cleared when its disk is low, by the
sandbox's rule: `pruneScratch`, its index and `scratchCleared` moved into the core, run by the
device before each run (least recently used first, never a live run's agent,
`DeviceRunner#runs`), the owner and agent told as `ta.scratch_cleared`; pruning takes the
place's `Layout` and names each agent's folder by `scratchOf`, never `join(scratch, agent)`;
then the `scratch` skill says it is told at both places". Built from the research (Fact 14,
2026-12-13, read against `main` at `a3d5259b9`), summed up below with its sources.

## What it answers

Before this PR only the sandbox let scratch go. A run on the owner's computer made its agent's
scratch in the user's cache folder and nothing ever cleared it, so clones, installs and builds
grew until the user's disk was full. Neither macOS nor Linux clears an app's cache folder for
it: Apple's `deleted` purges only the system's listed caching services [EL1], and XDG's cache
home has no cleaner.

## The design, as built

1. **One rule, in the core** (`sandbox/runner/core/scratch.ts`): the disk's measure (`diskOf`,
   `statfs`'s room a user may take), the low water (`low`, a tenth of the disk the scratch is
   on), the index of last uses (`readIndex(layout)`, one stamp an agent under
   `<state>/scratch-used`, and `markUsed`), and `pruneScratch(layout, index, now, live)`, which
   removes each agent's folder by `scratchOf` and returns what is told
   (`ScratchCleared | null`). `Pruned` and `scratchCleared` folded into it: `Pruned` had no
   reader but `scratchCleared`. The sandbox's `scratch.ts` keeps only the sandbox's own parts:
   its area's modes (`madeScratch`, the area now made there alone, so `scratchArea` went), the
   reserve, and the stores' copies (`letGoSessions`, `diskLow`), reading `diskOf` and `low`
   from the core.
2. **The device runs it before each run**, in `DeviceRun#runCli` (which an engine run and a
   key run both reach): the index read, old scratch let go while the disk is low, never a live
   run's agent, then its agent's folder made (0700) and marked used, and what went pushed as
   `ta.scratch_cleared`. The room comes first because a user's write fails on a full disk where
   root's (the sandbox's runner) does not.
3. **A run is handed the starts of the runs live in its runner** (`RunPlace.live`, from
   `DeviceRunner#runs`), as the sandbox's `liveStarts`: `reclaimHomes` reads their ids, the
   pruning their agents. It replaces `live: (run) => boolean`. Handing the map of runs itself
   would hand each run the others' network (`ci/guards/model-calls.test.ts`).
4. **A live run's agent is in use now**: the pruning stamps each live agent that has scratch at
   `now`, as it stamps an agent the index never saw. The stamp means last use, and a run still
   going is using its agent's scratch; stamped only at its start, a long run's agent reads as
   old the moment it ends. This is the one change at the sandbox. It also lets the device's
   tests, which run unprivileged and cannot mount a small disk, see that the device hands its
   live runs on.
5. **The event names its place** (`place: layout.place`), and the app says the disk:
   "The sandbox's working disk" or "This computer's disk" (`doors/app/view.js`
   `SCRATCH_DISK`); an event without a place it knows gets no words, its facts shown.
6. **The threshold is the sandbox's**, a tenth of the disk, by the one `low`: no new limit
   (Fact 15). `limits-audit.md` keeps it under "Not listed" (it refuses nothing), naming the
   core and both places.
7. **The agent's words**: the `scratch` skill (`scratch@3`) says it is told when its scratch
   was cleared to free the disk, in a sandbox or on the owner's computer; starter 20.
8. **The review 6099a nit**: `core/sync.ts`'s doc cites `Layout.scratch` and `scratchOf`, true at
   both places since the sync walks the place's `workspace` alone.
9. **One remover, which frees what its user owns** (review 6102, Important): on the device the
   runner is the user, and Go's module cache makes its folders 0555, so `rmSync` was refused an
   entry (`EACCES`), the run failed, and the agent, forgotten only after the removal, stayed
   first in line. The pruning now removes by `fsafe.ts` `remove`, the core's one way to remove
   a tree, and `remove`, refused so, gives each directory its user owns its owner's read,
   write and search, as `go clean -modcache` does, then removes again (`writable`: each mode
   set on a descriptor opened `O_DIRECTORY | O_NOFOLLOW`, no link followed). Root, the
   sandbox's runner, is never refused, so nothing changes there; every other removal by
   `remove` on the device (its homes) gains it.
10. **A removal that still fails is said, and moves the agent back** (Fact 8): what its user
    may not remove (another's files in it) is written to the runner's log
    (`<agent>'s scratch could not be cleared: <error>`), the agent marked used now, and the
    next agent's scratch goes. The run is not failed for it, and the agent is not first in line
    at the next run; the told event names only what went.
11. **A stopped runner's CLI keeps its agent's scratch** (review 6102, nit): `reclaimHomes`
    keeps the home of a run whose CLI, left by a runner that stopped, may still be going, but
    the pruning knew only this runner's runs. A CLI's record (`<state>/clis/<run>`) now names
    its agent on its second line, and the pruning's busy agents are the live runs' and each
    record's whose process group is not shown gone (`busyAgents`, by the same `groupLeft`).
12. **The image stays as it is**: `fsafe.ts`'s imports reach the engines' install bundle, which
    the image's recipe hashes; esbuild keeps an external module's named imports though it
    drops the code that used them. `writable` uses only what `fsafe.ts` already imported, so
    the bundle is byte-for-byte main's and the recipe (`template.test.ts` `RECIPE`) holds: no
    paid build for a change root never reaches.

## The research, in brief

- **The code** (cites at `a3d5259b9`): the rule and the sandbox's own parts shared
  `sandbox/runner/scratch.ts`; `pruneScratch` took the area's path and removed
  `join(scratch, agent)` (`:154`); the sandbox's `scratchFor` ran it (`runner.ts:1550-1558`);
  the device made the agent's scratch and nothing more (`desktop/runner/run.ts:767-769`); its
  live runs were `DeviceRunner#runs` (`device.ts:152`), reaching a run only as a boolean of an
  id (`device.ts:463`); the app said every clearing was the sandbox's (`view.js:234-241`).
- **The measure**: Node's `fs.statfsSync`, "Synchronous statfs(2)", `bavail` "Free blocks
  available to unprivileged users", since v18.15.0 [N1]; the device runner runs on Electron
  45.3.2's Node 24.22.2 [E1] or the release's pinned Node v22.23.5 (`install/runtime.ts`).
- **Market leaders**: Bazel's disk cache is collected by size or age, opt-in, while idle
  between builds [B1]; GitHub's self-hosted runner leaves cleaning to the operator's
  job-started script [GH2]; Xcode never prunes DerivedData, and developers delete it by hand
  [X1]. A tool that owns its cache clears it by a rule before the work that needs room; one
  that does not fills the disk.

## How it was proved

- `sandbox/runner/core/scratch.test.ts` (root suite, a real 8 MiB tmpfs a test): scratch of any
  age kept while the disk has room; on a low disk the least recently used go first, never a
  live run's agent, their stamps with them, told with the place, freed and free bytes; a live
  run's agent kept while the disk stays low after every other went; an agent never seen and a
  live run's agent marked used now; a stamp of scratch gone forgotten, and no disk read with
  nothing to let go; the stamps one file an agent in the place's state. Run as an unprivileged
  user (`setpriv --reuid=65534`, in a child process running `scratch.ts` bundled into a folder
  of its own it may read, so a checkout under a home only its owner may enter, as a CI
  runner's, is never read): a scratch whose folders are 0555 let go; one holding root's folder
  kept, said on stderr, its agent marked used now, and the next agent's let go.
- `desktop/runner/device.test.ts`: the device runs the rule before each run at its layout: a
  run live at another's start has its agent marked in use, the starting run's agent marked,
  scratch it never saw marked, a stamp of scratch gone forgotten, the index in its state; a
  run's CLI record names its agent; an agent whose CLI, left by a stopped runner, is alive (a
  real detached process, its record's start unread) marked in use at the next run.
- `doors/guards/app-words.test.ts`: the words name the sandbox's disk or this computer's, and an
  unknown place gets none.
- Once, by hand, on a 256 MiB tmpfs (this host is root; not in CI): a device run with an idle
  agent's 40 MiB scratch and the disk at 5% free let it go and posted
  `ta.scratch_cleared` with `place: "device"` and `evicted: ["idle"]`.

Each mutation was applied with `sed`, run against its tests, and restored with `sed`:

| Mutation | Failed |
|---|---|
| the device never prunes (`run.ts`) | the device's rule test |
| the device hands no live agents (`run.ts`) | the device's rule test |
| the runner hands the run the newest live run alone (`device.ts`) | the device's rule test |
| most recently used first (`core/scratch.ts`) | the core's let-go test |
| a live run's agent let go (`core/scratch.ts`) | the core's live-kept test |
| a live run's agent not marked used (`core/scratch.ts`) | the core's marked-now test; the device's rule test |
| the event names the sandbox wherever it went (`core/scratch.ts`) | the core's let-go test |
| the words name the sandbox's disk wherever (`view.js`) | the words' scratch test |
| `join(layout.scratch, agent)` for `scratchOf` (`core/scratch.ts`) | none: the same string, so no behaviour tells them apart; one spelling is held by there being one |
| the device pushes nothing it cleared (`run.ts`) | none in CI (no low disk in the unprivileged suite); the hand run above failed. Owed below |
| the pruning removes by `rmSync`, not `remove` (`core/scratch.ts`) | the core's 0555 test |
| `remove` never makes the tree writable (`fsafe.ts`) | the core's 0555 test |
| `writable` adds read and search, not write (`fsafe.ts`) | the core's 0555 test |
| a removal that fails is thrown (`core/scratch.ts`) | the core's said-loudly test |
| a removal that fails leaves the agent's stamp old (`core/scratch.ts`) | the core's said-loudly test |
| the busy agents ignore the CLI records (`run.ts`) | the device's stopped-runner test |

## Untangle check

- Found: the clearing rule lived in the sandbox's module, so the device, which needed it, had
  none. Fixed: the rule in the core, both places calling it with their layout.
- Found: `pruneScratch` spelled an agent's folder `join(scratch, agent)`, a second `scratchOf`,
  and took a path, not a layout. Fixed: it takes the layout and names it by `scratchOf`.
- Found: the index's folder named by the sandbox alone (`SCRATCH_INDEX`). Fixed: `readIndex`
  names it under the place's state.
- Found: `Pruned` read only by `scratchCleared`, a shallow pair. Fixed: one `pruneScratch`.
- Found: `scratchArea` called by `madeScratch` alone once the core prunes. Fixed: folded in.
- Found: the app said every clearing was the sandbox's. Fixed: the event names its place.
- Found: a run reached its runner's live runs as a boolean of an id, too little for the pruning.
  Fixed: the live runs' starts, which `reclaimHomes` and the pruning both read.
- Left: the device's own stores under disk pressure (the sandbox's `letGoSessions` and
  `diskLow`). Not owed: on a device the user's own disk is the ceiling (`device-runner.md`),
  and the engine stores there are the user's sessions' cache, which no line asks to clear.
- Found (review 6102): the pruning removed by `rmSync`, a second remover beside `fsafe.ts`
  `remove`, and neither freed a tree its non-root user owns but may not write. Fixed: one
  `remove`, which does.
- Found (review 6102): the agents in use were this runner's runs alone, while `reclaimHomes`
  also keeps a stopped runner's CLIs' homes. Fixed: the CLI record names its agent, and both
  read the same records by `groupLeft`.
- Found: `fsafe.ts`'s import list reaches the image's recipe through the engines' bundle, a
  hidden link a new `node:fs` name trips. Left as it is: the recipe guard says so at once
  (`template.test.ts`), and this change keeps to the names already there.
- One special case added: `pruneScratch` returns at once with nothing to let go, so it reads no
  disk under an area not made yet (a device's first run). It replaces the precondition that
  the area be made before pruning, which a caller had to know.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Owed

- [ ] A device run on a real small disk in CI, so the device's told event is held by a test:
  a macOS `hdiutil` image, as `runner/fold.test.ts` makes one, in a job of
  `platform-desktop-macos.yml` (`untangle/device-scratch-disk`).

## Sources (read 2026-12-13)

- [N1] https://raw.githubusercontent.com/nodejs/node/v22.23.0/doc/api/fs.md (`fs.statfsSync`,
  `fs.StatFs`)
- [E1] https://releases.electronjs.org/releases.json (45.3.2: node 24.22.2)
- [EL1] https://eclecticlight.co/2026/09/02/caches-and-purging-in-macos-tahoe/
- [B1] https://bazel.build/remote/caching (Disk cache, Garbage collection)
- [GH2] https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts
- [X1] https://developer.apple.com/forums/thread/812408
