# untangle/device-scratch as built (2026-12-13)

The owed line of `desktop-folders-told.md`: "A device run's scratch: where it clones, installs and
builds, never synced or counted (the device's disk is the user's, `device-runner.md`), set as
`TA_SCRATCH` as the sandbox's is, so `AGENTS.md`'s "In a run, in a sandbox or on their computer
... only in `$TA_SCRATCH`" holds in a run on their computer". Built from the research (Fact 14,
2026-12-13, read against `main` at `c3fb79099`), summed up below with its sources.

## What it answers

Before this PR only the sandbox named a run's scratch: it added `TMPDIR` and the scratch's
variables at its own spawn, after `invocation` had made the run's environment, and the device
added `TMPDIR` alone. A run on the owner's computer had no `TA_SCRATCH`, and its reach let it
write no folder outside the owner's files and its home, so the starter's "clone, install and
build only in `$TA_SCRATCH`" failed there: an agent cloned into the synced, counted files, or
told the owner scratch was missing.

## The design, as built

- **Where an agent's scratch is, one rule, the place's data.** `Layout.scratch` is the folder
  agents' scratch is made under, and `scratchOf(layout, agent)` (`sandbox/runner/core/layout.ts`)
  its agent's folder, as `homeOf` names a home. The sandbox's is `/scratch` (`SANDBOX.scratch`;
  the `SCRATCH` constant went); the device's is `<cache>/scratch`.
- **One definition of a run's environment.** `invocation` (`core/engine.ts`) now sets `TMPDIR`
  (the home's `tmp`, `core/engine-env.ts` `homeTmp`, beside `homeDirs` that makes it) and the
  scratch's variables (`SCRATCH_ENV`, moved there from `sandbox/runner/scratch.ts`: `TA_SCRATCH`,
  `XDG_CACHE_HOME`, `npm_config_cache`, `PIP_CACHE_DIR`, filled in `invocation` itself), over the
  runner's own. The sandbox's
  spawn, its route probe and the device's run lost their own additions; the device's
  `engineHomeEnv` reads the core's `homeTmp`, and its own copy went. A run's hook checks now see
  its CLI's environment at both places (the device's did; the sandbox's start check now does).
- **A device's scratch is in the user's cache folder for TinyAssets** (`desktop/runner/layout.ts`
  `cacheFolder`, beside `dataFolder` and by the same rule): macOS `~/Library/Caches/TinyAssets`,
  Linux `$XDG_CACHE_HOME/tinyassets` or `~/.cache/tinyassets`, its `scratch` folder under it, so
  the app's other caches never share it. `deviceLayout` takes it, made 0700 and real-pathed once,
  as the data folder is. The folder's name is the data folder's (`FOLDER`), not Apple's
  suggested bundle id: one name for both of TinyAssets' folders, as Chrome's
  `~/Library/Caches/Google/Chrome` is.
- **Per agent, kept as a cache.** The device makes the run's agent's scratch (0700, the user's)
  before its CLI, and its reach writes that folder and no other new one (`runReach` takes it).
  It outlives the run, as the sandbox's does.
- **The sandbox makes its scratch in one place** (`scratch.ts`): `scratchArea` makes the area
  (root's, 0755), and `madeScratch` an agent's in it (root's and group `ta`'s, 2775). Its run
  (`scratchFor`, which needs the area before it prunes) and its route probe call them: the
  probe's turn is a run's, its environment now naming the probe agent's scratch, so the probe
  makes it and removes it at its end.
- **The agent's words.** The `scratch` skill (`scratch@2`) says where scratch is at both places
  and that a sandbox's clearing is told; the starter's manifest says the skill is about a run's
  own scratch folder, which an AI app has none of (still `plugin: false`); starter version 19.

## The research, in brief

- **The code** (cites at `c3fb79099`): `invocation` built the environment
  (`core/engine.ts:421-438`); the sandbox added `TMPDIR` and `scratchEnv` at its spawn
  (`runner.ts:1782-1784`), the device `TMPDIR` alone (`desktop/runner/run.ts:773`); `TMPDIR`'s
  rule was written four times (`runner.ts:1783`, `probes.ts:460`, `signins.ts:50-52`,
  `engine-env.ts:49`). The sync walks the place's `workspace` alone (`core/sync.ts:61-62`), and
  storage is the owner's synced files (Fact 15), so a folder outside `workspace` is never synced
  nor counted.
- **Market leaders** name the run's working folder apart from the durable source, and keep
  dependency trees and clones as a cache: GitHub Actions' `RUNNER_TEMP` beside
  `GITHUB_WORKSPACE`, emptied each job [GH1]; Codex cloud caches container state up to 12 hours
  [CX1]; Claude Code on the web runs each session in an isolated VM that clones the repository
  [CC1]; Dev Containers put `node_modules` in a named volume instead of the bind-mounted source,
  kept across rebuilds [DC1].
- **The systems' cache folders**: Apple's Caches hold "cached data that can be regenerated as
  needed" [AP1]; XDG's `$XDG_CACHE_HOME` holds "user-specific non-essential data files",
  `$HOME/.cache` when unset or empty, a relative path ignored [XDG1].

## How it was proved

- `desktop/runner/device.test.ts`: a run's CLI writes a clone in `$TA_SCRATCH` and a note in its
  agent folder; `TA_SCRATCH` and `XDG_CACHE_HOME` name the agent's folder under the cache
  folder, its reach writes it, it is the user's alone (0700), the clone is there after the run,
  the note is synced out and no sync call names the clone or the scratch. The reach tests (a key
  run's, a granted folder's) write the agent's scratch. `cacheFolder` by system, the XDG
  variable unset, empty or relative; the layout's scratch under the cache folder's real path.
- `desktop/runner/confine.test.ts`: `runReach` writes the scratch it is given.
- `desktop/runner/confined-run.test.ts` (macOS CI, real Seatbelt and Claude Code): the run
  writes a clone in `$TA_SCRATCH`, kept after it, and is refused a write beside it.
- `sandbox/runner/runner.test.ts`: every record's invocation, at the sandbox and at a device's
  layout, carries `TMPDIR` in its home and the scratch's variables at `scratchOf`, over the
  runner's own; the sandbox's end-to-end run, as before; its scratch-area test now pins the
  area (root's, 0755) beside the agent's folder; and the route probe's test (`large`) pins each
  turn's `TA_SCRATCH`, the area it made, and its scratch gone at its end.

Each mutation was applied with `sed`, run against its tests, and restored with `sed`:

| Mutation | Failed |
|---|---|
| `invocation` sets no scratch variables (`engine.ts`) | the invocation's scratch test; the device's scratch test; the sandbox's run and scratch-area tests |
| `invocation` sets no `TMPDIR` (`engine.ts`) | the invocation's scratch test; the device's temporary-folder test |
| `runReach` writes no scratch (`confine.ts`) | `runReach`'s test; the device's scratch test and both reach tests |
| the device makes no scratch (`run.ts`) | the device's scratch test |
| `cacheFolder` reads `XDG_DATA_HOME` (`layout.ts`) | `cacheFolder`'s test |
| the device's scratch under its data folder (`layout.ts`) | the device's scratch test; the layout's real-path test |
| the sandbox's agent scratch made 0755 (`scratch.ts`) | the sandbox's scratch-area test |
| the scratch area made 0750 (`scratch.ts` `scratchArea`) | the sandbox's scratch-area test (the run's path); the route probe's test (the probe's path) |
| the route probe makes no scratch (`probes.ts`) | the route probe's test |

## Untangle check

- Found: a run's environment was finished outside its one definition, per place: the sandbox
  added `TMPDIR` and scratch at its spawn and its probe's, the device `TMPDIR` alone, so the
  device lacked scratch and the sandbox's hook checks lacked both. Fixed: `invocation` sets both
  from the place's layout; every copy went.
- Found: `TMPDIR`'s rule (`join(home, "tmp")`) written four times, one of them a device-only
  `homeTmp`. Fixed: one `homeTmp` in the core, which `invocation` and the device's
  `engineHomeEnv` use. Left: `homeDirs`, which makes that folder, still spells it out. It is in
  the image's install bundle (`template/image.ts` `staged`), and routing it through `homeTmp`
  changes the image's recipe (`sandbox/guards/template.test.ts` "is the recipe the next build
  will produce"), which is a paid image build and a pin PR, not this PR's lane. Owed below.
- Found: where an agent's scratch is was a sandbox constant (`SCRATCH`) and a string built in
  `scratchFor`. Fixed: `Layout.scratch` and `scratchOf`, the place's data, as homes are.
- Found: the sandbox made an agent's scratch in `scratchFor` alone, which its route probe needs
  too now. Fixed: `madeScratch`, called by both, and the area made in one place
  (`scratchArea`, review 6099), which `madeScratch` and `scratchFor` call, so its mode is
  written once.
- Found (review 6099): `scratchEnv` was exported for `invocation` alone. Fixed: folded into
  `invocation`.
- Left (review 6099): `pruneScratch` spells an agent's folder `join(scratch, agent)`, a second
  spelling of `scratchOf`; it takes the area's path, not a layout, so it moves with the core's
  pruning, owed below to `untangle/device-scratch-clear`.
- Left: the starter guard pins `$TA_SCRATCH` in the skill as text (`owner/guards/starter.test.ts`),
  beside its `/scratch/` check: the owner's guards import no runner code, and the invocation's
  test pins the variable by `SCRATCH_ENV`.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.
- Stated ceiling: a device's scratch is bounded by the user's own disk (theirs, not a TinyAssets
  limit, Fact 15) until its clearing lands (owed below).

## Owed

- [x] A device's scratch cleared when its disk is low, by the sandbox's rule: `pruneScratch`,
  its index and `scratchCleared` moved into the core, run by the device before each run (least
  recently used first, never a live run's agent, `DeviceRunner#runs`), the owner and agent told
  as `ta.scratch_cleared`; pruning takes the place's `Layout` and names each agent's folder by
  `scratchOf`, never `join(scratch, agent)`; then the `scratch` skill says it is told at both
  places (`untangle/device-scratch-clear`). Done: `core/scratch.ts`, `scratchCleared` folded
  into `pruneScratch`, the event naming its place (`device-scratch-clear.md`), its CI-held
  low-disk device test done in `untangle/device-scratch-disk` (`scratch-disk.test.ts`).
- [x] ~~`homeDirs` makes the home's `tmp` by `homeTmp`, so the folder's path is written once,
  landing with the image build it needs: a new recipe, the build and the pin
  (`untangle/home-tmp-image`).~~ `homeDirs` makes it by `homeTmp`, and `engineEnv` tells it
  to every engine's own command at both places; the new recipe landed with it
  (`home-tmp-image.md`). The build runs on `main` alone, so the build and the pin are owed
  there (`land/template-pin-home-tmp`).

## Sources (read 2026-12-13)

- [GH1] https://docs.github.com/en/actions/reference/workflows-and-actions/variables
  (`RUNNER_TEMP`, `GITHUB_WORKSPACE`)
- [CX1] https://learn.chatgpt.com/docs/environments/cloud-environment (caching)
- [CC1] https://code.claude.com/docs/en/claude-code-on-the-web (security and isolation)
- [DC1] https://code.visualstudio.com/remote/advancedcontainers/improve-performance
- [AP1] https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/MacOSXDirectories/MacOSXDirectories.html
- [XDG1] https://specifications.freedesktop.org/basedir/latest/
