# runner-core as built (2026-11-29)

`untangle/runner-core`, PL3 of ADR-040's placement block (`tasks.md` Step 5): the sandbox's
runner split into its core and the sandbox's shell, so the device runner (PL5,
`untangle/device-runner`) runs the same core as the user in a workspace folder. No behavior
change; the recorders equal. It carries #5857's three review nits, in the code it moves.

## Research on main 9fa7462dd: what of the runner is the place's

Each module read with its callers and tests (Fact 14), asking of each piece whether a run on
the user's own computer, as the user, in a workspace folder, would run it unchanged.

- **Invocation** (`engine.ts` `invocation`): pure, from the record, the start and the home and
  system folders it is handed. Four values in it were the sandbox's: the template's engine
  install (`ENGINE_ROOT`, `binPath`), the run folders' parents (`HOMES`, `SYSTEM`, which the
  hooks' dispatcher scans), the loader's install of the hook program by digest
  (`protocol.ts` `hookProgram`, through `decide.ts` too), and the agent's cwd, built from the
  files plane's `/workspace` path as if it were the local folder.
- **Projection** (`project.ts`): already handed its workspace folder; independent.
- **Sync** (`sync.ts`): its `Place` already maps the files plane's `/workspace` names onto
  `place.local`, and its tests run on temp folders as an ordinary user. The root runner's
  helpers in it (`storeSessions`, `stageSessions`, the sessions-seen cache) read three of the
  sandbox's folders: the state folder, the store, the sync agent's. The template move's
  `carryOut` and `carryIn` are only the sandbox's to call, but are sync's own rules
  (`selection`, `differs`, `rowOut`) answering what no sync holds: they stay in sync.
- **Frames** (`frames.ts`), `fsafe.ts`, `pid-lock.ts`, `login.ts`, `hooks.ts`: independent.
  `guards.ts` `definitionRefusal` walked the cwd's ancestors up to `/workspace`, the local
  folder again.
- **The session store** (`session.ts`): the engines' stores, their generations and locks, a
  run's home made from its store and kept back by compare-and-swap, and the one process
  starter (`spawnBounded`), all independent but for their folders. The rest of the module was
  the sandbox's root and users: `withRunUser` takes a pool user, gives the home to it entry by
  entry (`lchown`), makes the run's config files root's (`configOwned`), cleans what the uid
  left in `/tmp`, kills the uid's processes and gives the user back.
- **The shell** (`runner.ts`): `prepare` (the resolvers, `hidepid`, `lockDown`, `lockSudo`),
  the loader's and envd's commands (`adopt`, the runners' bytes, the hook program written by
  digest, the command table), the template move's carry, the renewal and `recover` after a
  reboot, the vendor sign-in's jobs, and each run's sequence (`runCommand`), which composes
  the core with the sandbox's steps between: the pool user, the scratch and the disk's room,
  the renewal channel, the sync agent as its own user. `users.ts`, `scratch.ts`, `sizing.ts`,
  `state-format.ts`, `protocol.ts`, `hook-entry.ts` (the hook program's entry, which named
  `SYSTEM`) and the probes are the sandbox's.

## The split, each part above what it removes

- **`core/`, one folder, one import layer.** The invocation, the projection, the sync, the
  frames and the session store, with what they need (`fsafe`, `pid-lock`, `guards`, `login`,
  `decide`, `hooks`), move to `platform/sandbox/runner/core/` with their tests.
  `ci/kit/layers.ts` gives them a layer of their own, "the runner's core": it may import
  itself, `protocol.ts`, the contract and the sources, never the shell; the shell may import
  the core. `ci/guards/isolation.test.ts` holds both ways (a core module reaching `../users`
  or `../sandbox` is a problem; one reading the wire and `./fsafe` is not), and the kernels'
  layers name the new one.
  - Removes: a module that only works as root among those every place runs, with nothing
    showing which (needless link).
- **`core/layout.ts` `Layout`: every folder the core uses, handed by the shell.** The
  workspace folder, the state folder, the homes' and the run folders' parents, the sync
  agent's folder, the engine's CLI and the hook program by digest. The core derives the rest
  from it (`storeDir`, `generationsDir`, `locksDir`, `homeOf`, `systemOf`, `sessionsSeen`,
  `sessionsIn`, `sessionsOut`); `invocation` takes it in its options, and the agent's cwd is
  the files plane's path mapped into `layout.workspace`. The sandbox's is
  `runner/sandbox.ts` `SANDBOX`, where `ENGINE_ROOT`, `binPath`, `HOMES`, `SYSTEM` and
  `SYNC_HOME` now live (the image's spec reads them there, so the image's tag is unchanged).
  - Removes: the sandbox's paths named inside modules every place runs (`engine.ts`
    `ENGINE_ROOT`, `HOMES`, `SYSTEM`; `session.ts` and `sync.ts` `STATE_DIR`, `STORE`,
    `SYNC_HOME`; `decide.ts` `hookProgram`; `guards.ts` `WORKSPACE`), a hidden link to
    the template's layout.
  - Removes: a run's sessions' in and out folders spelled in three places (`sync.ts`, and
    `runner.ts` twice), the locks' folder in two (`session.ts`, `runner.ts` `writeShared`),
    and the projection files' prefix twice in `runner.ts`, each a copy of a convention
    (`sessionsIn`, `sessionsOut`, `locksDir`, `PROJECTED`); `lockDown`'s literal
    `/var/lib/ta-sync` is `SYNC_HOME`.
- **`runner/run-user.ts`: a run as a pool user, the shell's.** `withRunUser`, `giveTree`,
  `configOwned`, `cleanScratch` and `loginFiles` leave the session store; `shared()` (the
  `ta` group's id) moves to `users.ts`. The template guard's rule follows: every process is
  started in the core's starter (`core/session.ts`), and only the run session
  (`run-user.ts`) takes a pool user.
  - Removes: the session store importing the pool (`take`, `give`, `killAll`), which made
    the store unusable as the user.
- **What stays the shell's, and why.** The run's sequence (`runCommand`), the sync agent's
  job table (`syncLocked`), the resume's fetch into the store (`storeResume`) and the sync
  report's frames (`reportSync`) compose core pieces with sandbox steps between, and the
  device's sequence differs exactly there: no pool user or scratch, the run `away` while its
  socket is down with the outbox kept (ADR-040 decision 7), and each engine's cross-place
  resume, which PL5 probes first. A shared sequence shaped now would be an extension point
  with one caller; PL5 lifts into the core what both sequences then share, shaped by both.
- **`protocol.ts` stays the sandbox's wire.** The core reads only its documents (`StartDoc`,
  `DocHook`, `DocMcpServer`) and verbs (`COMMAND.decide`, `COMMAND.hooks`, `COMMAND_MS`):
  the start document is what any place's runner is handed. Splitting the module was
  rejected: the Worker, the E2B client, the deploy kit and the frozen protocol records name
  it, and the device's link (PL4) carries its own commands.

## Left, for PL5

- [x] The hooks' dispatcher finds its run as the one folder under `layout.systems` of its
  shell's group (`core/engine.ts` `dispatcherCommand`, `core/hooks.ts` `ownRun`): on a device
  every run is the same user's, so PL5 decides how a hook finds its run there, with the
  owner's rules editable on the device as ADR-040 decision 8 says (`untangle/device-runner`).
  Done: the dispatcher is handed its run's folder, its rule owner the layout's
  (`device-runner.md` §4); the device's hook files and hook program are owed there.
- [x] The core makes its folders by `safeDirs("/", …)`, which refuses a link on the path; a
  device's layout names real paths (macOS's `/var` is a link) (`untangle/device-runner`).
  Decided (`device-runner.md` §5: the device's layout takes its root's real path once at
  start); built with that layout, owed there (`untangle/device-shell`).

## #5857's nits, in the code moved

- `carry-out` sums what it would pack (each carried store file and each workspace entry
  whole, by `lstat`) before packing, and refuses past `CARRY_MAX_BYTES` with the same named
  message (`tooLarge`); the archive's own check stays for its headers. A run user's GiB folder
  is refused at once, by name, where it filled the disk or the budget before.
- `carry-in` checks the entries' owners by name before it makes any folder, so a refusal
  changes nothing, as its comment says.
- The owners test's last assertion could not fail (`existsSync` follows the carried link to a
  file never synced in); it now asserts that no listed folder, no carried link and no
  sign-in is in place.

## How it was proved the same

- The runner's own suite, as root (`npm run test:root -w sandbox`), on this host: main 298
  passed and 21 skipped (the `large` ones), the head 299 and 21, the one more the cap's new
  test; the moved tests are unchanged but their imports and the layout they are handed.
- `test:workerd -w sandbox` (with its guards) and `--root ci guards/` pass; the image's tag is
  the pinned one (`tinyassets-sandbox:sb31f0bce0edffd2a`), since the spec reads the same values.
- The recorders: the body declares no `Recorders-Differ:` line, so CI's recorders job, which
  records base and head, fails on any difference; the runner reaches none of them.
- Each nit's fix was reverted on its own: its test fails (the folder made before the
  refusal; exit 1, the disk full, for the cap).
