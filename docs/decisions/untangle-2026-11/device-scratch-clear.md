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
   root's (the sandbox's runner) does not. (Corrected by `device-scratch-disk.md`: `#runCli`
   came after the sync-in, whose SQLite mirror failed on a low disk before the room was made;
   the pruning now runs in `DeviceRun#run`, before anything the run writes.)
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
7. **The agent's words**: the `scratch` skill (`scratch@3`) says its scratch goes only when its
   disk is short of room, the least recently used first, and that it is told when it was
   cleared, or could not be, in a sandbox or on the owner's computer; starter 20. Its old "unused
   for a while" went (review 6102a): no place lets scratch go by age (`limits-audit.md`).
8. **The review 6099a nit**: `core/sync.ts`'s doc cites `Layout.scratch` and `scratchOf`, true at
   both places since the sync walks the place's `workspace` alone.
9. **One remover, which frees what its user owns** (review 6102, Important): on the device the
   runner is the user, and Go's module cache makes its folders 0555, so `rmSync` was refused an
   entry (`EACCES`), the run failed, and the agent, forgotten only after the removal, stayed
   first in line. The pruning now removes by `fsafe.ts` `removeWithin`, which, refused so,
   gives each directory its user owns its owner's read, write and search, as
   `go clean -modcache` does, then removes again. Root, the sandbox's runner, is never
   refused, so nothing changes there. Its one other caller is a home's removal (`session.ts`
   `dropHome`). Every other removal is `remove`, main's plain `rmSync`, refused loudly: the
   sync's in the workspace (`sync.ts`), a home before it is made and a staging file
   (`session.ts`), a run's own folders and records (`desktop/runner/run.ts`, `run-user.ts`)
   (item 15).

   **The tree is moved out of reach before any mode changes** (review 6102a, Important). The walk
   (`writable`) names each directory by its path: Node has no `openat`, and `O_NOFOLLOW` refuses a
   link only as a path's last part. So a process still writing in the tree (a CLI a stopped runner
   left, escaped from its group) could swap a folder on the walk's path for a link to the user's
   own folders, and the runner, unconfined, would make them writable. Now `removeWithin`, refused,
   first moves the tree into a folder it makes in the folder holding it (`.going-<random>`, 0700)
   and walks it only there; one it still cannot remove is moved back, where its owner finds it, and
   its error thrown. That folder (`layout.scratch` or `layout.homes`, typed `RunnerOnly`, item 15)
   is in no run's reach, which holds its home and its agent's scratch, never the folders above
   them, nor any grant (item 13), and the device's Seatbelt matches each access's resolved path
   (`confine.ts` `Reach`), so once moved nothing a run started can change the tree, through a
   folder it holds open included. That premise holds only under a confinement that matches paths.
   Landlock, Linux's decided launcher, keys a rule to a file hierarchy, and the moved tree keeps
   its root, so under it a CLI a stopped runner left could still swap a folder in `.going-…/tree`
   (review 6102b) [LL1]. Linux takes no runs today (`confine.ts` `confinement`: `launcher_missing`,
   and `DeviceRun` refuses each run, `device_unconfined`, before it prunes), so no confined process
   there can write a tree; the only processes there are an engine's own sign-in commands,
   unconfined, which already have the user's whole reach. Its own answer is owed to
   `untangle/device-confine-linux`'s research (`device-confine.md`, Owed), which names the
   questions and no answer: how a run is known to have ended when its launcher dies before it reaps
   or no record names it, signals and ptrace from a run's process, and a writer that outlives its
   launcher. This PR claims only what it builds; a design for a launcher not built yet is
   research's to choose (Fact 14), which four reviews of a design written here showed (6102b to
   6102e). Nothing this PR builds on Linux rests on one: every run there is refused before it
   spawns or prunes (`device_unconfined`), so no key home is made for `reclaimHomes` to drop and no
   scratch is pruned, and `removeWithin`, wherever it runs, throws whatever it cannot remove (its
   error, or where it left the tree), as `dropHome` does with it, and the pruning tells it
   (`uncleared`). On macOS, a process of a run that outlives its CLI (a `setsid` writer) is held by
   the same path rule, so a tree moved out of the paths its profile names is out of its reach,
   whenever its run is read as ended. The move stays in that folder, so on its filesystem: a
   holding folder in the place's state would not be (the sandbox's `/scratch` and `/var/lib/ta`, or
   XDG's cache and data homes, may be different disks). An agent's name never starts with a dot
   (`AGENT_ID`), so a holding folder is never an agent's. Weighed and not taken: a walk by
   descriptors alone, which Node cannot do without `openat` or `fdopendir` (and its `Dirent`
   carries no inode to check against), and `chmod -R -P`, whose last step follows a link swapped in
   where glibc cannot chmod without following (`AT_SYMLINK_NOFOLLOW` on Linux before 6.6 without
   `/proc`; GNU bug 11108's race, still being patched in November 2026) [GNU1].
10. **A removal that still fails is told, and moves the agent back** (Fact 8): the agents
    whose scratch holds what its user may not remove (another's files in it) are named in the
    told event (`uncleared`, review 6102a), which is told whenever one went or one could not;
    the app says the disk stays low until those files are removed (`view.js` `scratchWords`),
    and an event without `uncleared` gets no words, its facts shown. The error goes to the
    runner's log (`<agent>'s scratch could not be cleared: <error>`), the agent is marked used
    now, and the next agent's scratch goes. The run is not failed for it, and the agent is not
    first in line at the next run.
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

13. **TinyAssets' own folders are one list, and the cache folder is in it** (review 6102b): a grant
    was judged against `[layout.root, ...engineReads]` at a run and against `appOwnPaths(data,
    node)` in the window, neither of which held the cache folder, so a grant of `~/Library/Caches`
    was taken and a granted run could reach `.going-…`. Now `runnerOwn(layout)`
    (`desktop/runner/folders.ts`) is a runner's own: its data folder (its homes and state), its
    cache folder (every agent's scratch, and so each folder `removeWithin` moves a tree aside in)
    and what its engines read (`engineReads`, moved to `layout.ts`, a function of the layout
    alone). Each run judges its grants by it; the window by it, at the app's runner's layout
    (`deviceLayout`, as the runner makes it), and the app's own files and the protected install.
    The app layer may now name `cacheFolder`, `deviceLayout`, `DeviceLayout` and `runnerOwn`
    (`ci/kit/layers.ts`).
14. **A tree left aside is swept, and never read as an agent's or a run's** (review 6102b): a
    crash between the move and the removal, or a move back refused, left `.going-…`, which the
    pruning listed as an agent (told by the wrong name) and nothing removed. Now
    `sweepAside(dir)` (`fsafe.ts`) removes each one in a folder as `removeWithin` would,
    saying loudly any it cannot; `removeWithin`, refused, sweeps its folder first, the pruning
    sweeps the scratch area and the runner's start (`reclaimHomes`) the homes. The pruning and
    the homes' readers list by `listed(dir)`, which leaves out every dot name, as no agent's,
    run's or home's name starts with one: one rule, in `fsafe.ts` beside the name it keeps out.
    `removeWithin` sweeps only when refused, the one path that makes a folder aside, and
    `sweepAside` takes only a `RunnerOnly` folder: a run could plant a `.going-…` folder
    anywhere it writes, and the owner's own folder may have that name.
15. **Only the scratch area and the homes walk** (review 6102c, Important): `remove` had become
    the walking remover for every caller, so the sync's removals in the workspace, which every
    run writes (`confine.ts` `runReach`), moved a tree aside within the workspace and walked it
    there, where a run's process could still swap a folder of it for a link (the 6102a race
    again), and swept `.going-…` folders a run could plant. Now `remove` is main's plain
    `rmSync` again: no walk, no move, no sweep, so a tree in the workspace its user may not
    empty fails the sync loudly, as it did before this change, and no mode changes. The walker
    is `removeWithin(folder: RunnerOnly, tree)`: `tree` an entry directly in `folder`, its name
    no dot name, or it throws; `RunnerOnly` a branded string made only by `layout.ts`
    `runnerOnly(layout, "scratch" | "homes")`, so a workspace path is no `RunnerOnly` without a
    cast (a test holds it with `@ts-expect-error`); its holding folder and its sweep are in
    `folder`. Its callers are the pruning and `dropHome`, the two the move's premise holds for.
    Weighed and not taken: one remover whose holding folder is a runner-owned folder on the
    tree's filesystem (every caller would still walk, and the workspace may share no
    filesystem with the scratch or homes), and a comment naming the allowed callers.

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
  The one it could not free is told (`uncleared`), left where it was, no holding folder left;
  told when none went. A folder of a 0555 tree swapped for a link to 4000 of the user's
  read-only folders the moment its mode changes (a second uid-65534 process watching it) leaves
  every one of their modes as it was. A tree left aside is swept at the prune, freeing the
  disk; one it cannot remove (root's folder in it) is said and never read as an agent's;
  `removeWithin`, refused, sweeps its folder's first, though that one's folders are 0555; a
  home whose CLI's cache is 0555 is dropped (`dropHome`); `remove` is refused a 0555 tree
  loudly, every mode as it was; `removeWithin` takes only an entry of its folder, and a plain
  path is no `RunnerOnly` (`@ts-expect-error`, held by the typecheck).
- `sandbox/runner/core/sync.test.ts` (root suite, as uid 65534): a folder gone from the owner's
  files, not synced, holding a 0555 folder of 4000 folders, fails sync-in with `EACCES`, every
  mode as it was, while a second uid-65534 process (a run) swaps a folder of it for a link to
  4000 of the user's read-only folders the moment a mode in it changes, where it was or in any
  `.going-…` folder in the workspace.
- `desktop/runner/device.test.ts`: the device runs the rule before each run at its layout: a
  run live at another's start has its agent marked in use, the starting run's agent marked,
  scratch it never saw marked, a stamp of scratch gone forgotten, the index in its state; a
  run's CLI record names its agent; an agent whose CLI, left by a stopped runner, is alive (a
  real detached process, its record's start unread) marked in use at the next run; the
  next runner's start sweeps a home left aside.
- `desktop/runner/folders.test.ts`: the cache folder, its scratch area, an agent's scratch, a
  folder aside in it, and the folder holding the cache folder, each refused at a run (left
  out of it) and in the window.
- `doors/guards/app-words.test.ts`: the words name the sandbox's disk or this computer's, and an
  unknown place gets none; what could not be cleared is said, alone or after what went; an
  event without `uncleared`, or with neither list naming an agent, gets none.
- Once, by hand, on a 256 MiB tmpfs (this host is root; not in CI): a device run with an idle
  agent's 40 MiB scratch and the disk at 5% free let it go and posted
  `ta.scratch_cleared` with `place: "device"` and `evicted: ["idle"]`.

Each mutation was applied with `sed`, run against its tests, and restored with `sed` (the
mutation, then the tests that failed):

- the device never prunes (`run.ts`): the device's rule test.
- the device hands no live agents (`run.ts`): the device's rule test.
- the runner hands the run the newest live run alone (`device.ts`): the device's rule test.
- most recently used first (`core/scratch.ts`): the core's let-go test.
- a live run's agent let go (`core/scratch.ts`): the core's live-kept test.
- a live run's agent not marked used (`core/scratch.ts`): the core's marked-now test; the device's
  rule test.
- the event names the sandbox wherever it went (`core/scratch.ts`): the core's let-go test.
- the words name the sandbox's disk wherever (`view.js`): the words' scratch test.
- `join(layout.scratch, agent)` for `scratchOf` (`core/scratch.ts`): none: the same string, so no
  behaviour tells them apart; one spelling is held by there being one.
- the device pushes nothing it cleared (`run.ts`): none in CI here (no low disk in the
  unprivileged suite); the hand run above failed. Held since by `scratch-disk.test.ts` on macOS
  CI (`device-scratch-disk.md`).
- `removeWithin` never makes the tree writable (`fsafe.ts`): the core's 0555, sweep-first, home and
  swapped-link tests.
- `writable` adds read and search, not write (`fsafe.ts`): the core's 0555 test.
- a removal that fails is thrown (`core/scratch.ts`): the core's said-loudly test.
- a removal that fails leaves the agent's stamp old (`core/scratch.ts`): the core's said-loudly
  test.
- the busy agents ignore the CLI records (`run.ts`): the device's stopped-runner test.
- the tree walked where it is, not moved aside (`fsafe.ts`): the core's swapped-link test: all 4000
  outside folders made writable.
- the tree walked where it is, then moved (`fsafe.ts` `removeWithin`): the core's swapped-link test.
- a tree that cannot be removed is not moved back (`fsafe.ts`): the core's could-not-free test.
- the agents not cleared never named (`core/scratch.ts`): the core's could-not-free and none-went
  tests.
- nothing told unless something went (`core/scratch.ts`): the core's none-went test.
- the words never say what could not be cleared (`view.js`): the words' scratch test.
- a runner's own folders leave out the cache folder (`folders.ts` `runnerOwn`): the folders' cache
  test.
- the window's own paths leave out a runner's but its data folder (`app/folders.ts`): the folders'
  cache test; the packaged Mac app's test.
- every name listed, dot names too (`fsafe.ts` `listed`): the core's held-aside-not-an-agent test.
- the pruning sweeps nothing (`core/scratch.ts`): the core's swept-at-prune and
  held-aside-not-an-agent tests.
- the runner's start sweeps no home (`run.ts` `reclaimHomes`): the device's reclaim test.
- `removeWithin`, refused, sweeps nothing (`fsafe.ts`): the core's sweep-first test.
- the sync's gone folder removed by the walker, its folder the workspace (`sync.ts`): the sync's
  swapped-link test: all 4000 outside folders made writable, 3 runs of 3.
- `remove` walks again, in the tree's parent (`fsafe.ts`): the core's refused-loudly test; the
  sync's swapped-link and entry-at-a-time tests.
- `removeWithin` takes any path, not only an entry of its folder (`fsafe.ts`): the core's entry-only
  test.
- a home dropped by `remove`, not `removeWithin` (`session.ts`): the core's home test.
- the pruning removes by `remove`, not `removeWithin` (`core/scratch.ts`): the core's 0555 and
  swapped-link tests.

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
  `remove`, and neither freed a tree its non-root user owns but may not write. Fixed: the
  pruning and a home's removal by `removeWithin`, which does (item 15); `remove` stays plain.
- Found (review 6102): the agents in use were this runner's runs alone, while `reclaimHomes`
  also keeps a stopped runner's CLIs' homes. Fixed: the CLI record names its agent, and both
  read the same records by `groupLeft`.
- Found (review 6102a): `remove`'s walk resolved paths a process in the tree could change.
  Fixed: the tree moved out of every run's reach first.
- Found (review 6102c): that fix gave the walk to every caller of `remove`, a hidden link from
  the scratch's need to the sync's workspace removals, where its premise is false. Fixed: two
  removers, `remove` plain and `removeWithin` typed to a `RunnerOnly` folder, so the premise
  is in the type, not a comment.
- Found (review 6102c): the scratch test's run-as-the-user helper and its racer's spawn were
  its own; the sync's test needed both. Fixed: `runner/test/as-user.ts` (`asUser`,
  `racing`), which both use.
- Found: the brand's maker would have made `fsafe.ts`, the stable module, import the layout.
  Fixed: `runnerOnly` is `layout.ts`'s, beside the folders it names; `fsafe.ts` keeps the type.
- Found (review 6102a): a scratch that could not be cleared reached only the runner's log.
  Fixed: the told event names it, and the app says so.
- Found (review 6102b): TinyAssets' own folders were two lists (a run's, the window's), and
  neither held the cache folder. Fixed: one, `runnerOwn`, which the window extends.
- Found (review 6102b): `engineReads`, a function of the layout alone, sat in `confine.ts`, so
  the window could not reach it. Fixed: moved to `layout.ts`.
- Found (review 6102b): three readers listed a folder by `existsSync ? readdirSync : []`, each
  taking whatever names it held. Fixed: one `listed`, leaving dot names out.
- Found: `fsafe.ts`'s import list reaches the image's recipe through the engines' bundle, a
  hidden link a new `node:fs` name trips. Left as it is: the recipe guard says so at once
  (`template.test.ts`), and this change keeps to the names already there.
- One special case added: `pruneScratch` returns at once with nothing to let go, so it reads no
  disk under an area not made yet (a device's first run). It replaces the precondition that
  the area be made before pruning, which a caller had to know.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Owed

- [x] A device run on a real small disk in CI, so the device's told event is held by a test:
  a macOS `hdiutil` image, as `runner/fold.test.ts` makes one, in a job of
  `platform-desktop-macos.yml` (`untangle/device-scratch-disk`). Done:
  `desktop/runner/scratch-disk.test.ts` in the `scratch-disk` job, the image helper shared
  (`device-scratch-disk.md`).
- [x] A sync-in removal in the workspace that is refused (a run made a folder 0555 and the owner
  deleted its folder) throws, so every later run fails at its sync-in until the user fixes the
  modes by hand (`core/sync.ts` `theirs` and `goneFolder`, each `remove`; main's behaviour, review
  6102d). Its fix: the sync tells the owner which folder it could not remove, leaves it, and
  carries on, so the run goes on (`untangle/sync-unremovable`). Done, sync-out's removals with
  it: `sync-unremovable.md`.

## Sources (read 2026-12-13; [GNU1], [LL1] 2026-12-19)

- [N1] https://raw.githubusercontent.com/nodejs/node/v22.23.0/doc/api/fs.md (`fs.statfsSync`,
  `fs.StatFs`)
- [E1] https://releases.electronjs.org/releases.json (45.3.2: node 24.22.2)
- [EL1] https://eclecticlight.co/2026/09/02/caches-and-purging-in-macos-tahoe/
- [B1] https://bazel.build/remote/caching (Disk cache, Garbage collection)
- [GH2] https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/run-scripts
- [X1] https://developer.apple.com/forums/thread/812408
- [GNU1] https://debbugs.gnu.org/db/11/11108.html (chmod -R's symlink race), and
  https://sources.debian.org/src/coreutils/9.7-3/lib/fchmodat.c (gnulib's fallback)
- [LL1] https://docs.kernel.org/userspace-api/landlock.html ("The rule key is a file
  hierarchy"; a move "implies propagation of the hierarchy constraints"; rules only grant)
