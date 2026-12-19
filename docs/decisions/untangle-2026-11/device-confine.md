# device-confine: why folder grants wait for confinement (research, 2026-12-12, code at origin/main 8ebbf09de)

The owed line in `docs/decisions/untangle-2026-11/desktop-app.md` § Owed: "Folder grants one at a
time, through the system's folder picker, never synced or counted (`untangle/desktop-folders`)."

## Verdict

Stop after research. A grant is only what ADR-040 says it is if the folders not granted are off,
and today nothing on a device makes them off. Making them off means confining each engine's CLI
at the OS level, per system and per engine. That is its own research and more than one PR. It
has to land before or with the grant: a picker shipped on its own would tell the owner that
other folders are off when they are not (Fact 8), and it would be a stopgap in front of the
real move (Direction 5). Below are the facts, the design, and the proposed split.

## 1. What the repo already decides

- ADR-040 decision 8 (`docs/decisions/ADR-040-where-the-agent-runs-when.md:387`): the app "grants
  local folders one at a time"; `:408`: "Other local folders are off until granted, and are
  never synced or counted."
- ADR-040 decision 6 (`:361`): "A device's own disk and its granted folders never count. What a
  device run syncs into the files plane counts."
- `placement.md:130`: a device run's `PlaceSpec` holds "the device id, the granted folders and
  its key". (Not built: `RunStart` carries no folders.)
- `desktop-app.md:52`: the picker is `dialog.showOpenDialog` in the main process.
- ADR-040 decision 8 (`:396`–`:401`): on the device the agent runs as the user, "can edit the
  local rule files", and "The door's grants still hold, because TinyAssets enforces them at its
  own doors". `device-hooks.md:62`: "On a device every process is the user's ..., so no file is
  out of the agent's reach."
- `placement.md:41`, `:47`: the models named are Claude's Remote Control (a folder granted per
  thread) and Manus's per-folder authorization.

## 2. What the code does today

- A device run's CLI starts as the user, in the agent's folder of the synced workspace
  (`platform/desktop/runner/run.ts:3`, `:785` `spawnBounded(call.argv, {cwd: call.cwd, …})`).
  No OS confinement is applied (`run.ts`, `sandbox/runner/core/spawn.ts`: no sandbox-exec,
  bwrap or Landlock anywhere).
- The records' unattended flags give each CLI the user's whole reach
  (`platform/sources/records/*.json` `cli.unattended_argv`): Codex `sandbox_mode="danger-full-access"`,
  Gemini `--approval-mode yolo`, Claude Code `--permission-mode auto`; pi has none.
- So any device run can read and write every file the user can. "Off until granted" is not true
  today, with or without a picker.
- No grant exists anywhere: no store, no IPC (`platform/desktop/app/preload.cjs` lists every
  window call), no field in the start (`sandbox/runner/protocol.ts` `StartDoc`), and no record
  field for an added folder (`--add-dir` and the like).
- What a grant store would sit beside: the owner's settings on this computer
  (`platform/desktop/app/setting.ts`, sealed by `keychain.ts` `Kept`), and the device's data
  folder (`runner/layout.ts`: `workspace` is synced, `state` is not).

## 3. Outside facts

- **Electron's picker** [E1]: `dialog.showOpenDialog([window, ]options)` with
  `properties: ["openDirectory"]` (`createDirectory` is macOS only); it resolves to `{canceled,
  filePaths}`. `securityScopedBookmarks` is for Mac App Store builds only: "In non-MAS builds,
  `bookmarks` is always an empty array". The app ships as a direct download, not under the App
  Sandbox (`desktop-app.md` §1), so no bookmark is needed. A picked path is a plain path.
- **Each CLI's own sandbox is not a boundary for reads.**
  - Claude Code [A1]: Bash sandboxing "isn't a security boundary". With it on, commands "can read
    most of your files". Read, Edit and Write "run outside the sandbox" under permission rules,
    and in auto mode Claude "can then rerun the command outside the sandbox without asking you".
  - Codex [C1]: `workspace-write` lets the agent "read files" anywhere and edit only within the
    workspace plus `writable_roots`. `danger-full-access` "removes the filesystem and network
    boundaries".
  - Neither keeps reads to a granted folder.
- **Whole-process confinement exists per system.**
  - Claude Code's docs [A2] point unattended runs to "the sandbox runtime", which "wraps an
    entire process in the same Seatbelt or bubblewrap isolation", including file tools, hooks
    and MCP servers. `@anthropic-ai/sandbox-runtime` [S1] is Apache-2.0 and a "Beta Research
    Preview". Reads are "allowed everywhere" by default, `denyRead` regions take `allowRead`
    exceptions, and writes are allow-only. It runs on macOS by `sandbox-exec`, on Linux by
    bubblewrap, and on Windows in alpha under a separate local user that needs an elevated
    install.
  - macOS `sandbox-exec(1)` is marked DEPRECATED in its man page but still works. It is what
    Codex and Claude Code use, and Apple offers no supported replacement for a CLI [M1].
  - Linux Landlock [L1] lets "any process, including unprivileged ones" restrict itself and its
    children, with allow-listed reads and writes per hierarchy, with `no_new_privs`. It works
    only where Landlock is in the kernel's enabled LSM list, and its rights grow by ABI version
    (1 from Linux 5.13; cross-directory rename and link, `refer`, at 2; truncate at 3; TCP
    bind and connect at 4, Linux 6.7). So "can be confined" probes the ABI, not the kernel
    version. Landlock holds TCP connects only from ABI 4; whether, and how, it holds a
    connect to a pathname Unix socket (its filesystem rights cover making one,
    `LANDLOCK_ACCESS_FS_MAKE_SOCK`) is for the `untangle/device-confine` research to settle,
    so that the loopback forwarder is the only socket a run reaches.
  - bubblewrap needs unprivileged user namespaces. Ubuntu 24.04 restricts those by AppArmor by
    default, and a profile in `/etc/apparmor.d` (root) lifts the restriction [U1].
- **Keychains.** On a device Claude Code keeps its sign-in in the engine home's
  `.credentials.json`, never the macOS Keychain: every engine home's own keychain preferences name
  the System keychain its default and search list (`device-runner.md` §2,
  `device-signin-macos-store.md`), so a confinement needs no keychain exception for a sign-in.
  What `security` and Claude Code do with that view under a profile denying securityd is each
  `keychain-probe` context's `confined` record, kept for that research; its first reading with
  every context's confinement held, and the package check's under this profile, are in section 8,
  "The Keychain". The confinement runs the CLI as the same user, under an OS profile.

## 4. The design chosen

1. **Confine first** (its own research and PRs). Each device run's CLI starts under a profile
   that holds it to its run's own paths:
   - the agent's folder in `workspace`;
   - its home and its `{system}` folder;
   - `engines/` and the pinned Node, read only;
   - its temp folder;
   - the loopback forwarder;
   - the granted folders;
   - and nothing else of the user's.

   This uses Seatbelt on macOS and Landlock on Linux (no user namespaces, so no AppArmor step).
   It is chosen over sandbox-runtime: reads must be allow-listed, and that runtime's are
   deny-listed and in beta; the research decides finally. Per-engine probes (sign-in, keychain,
   session paths) must pass live. A computer where the profile cannot apply refuses device runs
   loudly (Fact 8), and the report says so, so `choose` places elsewhere. The agent's folder,
   its rule files among them, stays writable inside the confinement, so ADR-040's "on your
   computer, your rule files are editable there" holds (section 7).
2. **Then the grant** (`untangle/desktop-folders`; built as `desktop-folders.md` says, which
   decides that a withdrawal leaves a live run as it started; the agent's being told is built
   as `desktop-folders-told.md` says):
   - One folder per pick: `showOpenDialog(window, {properties: ["openDirectory"]})`, its path's
     real path taken once.
   - Kept in the app's own data beside the owner's other settings on this computer (`setting.ts`,
     sealed by `Kept`), never under `workspace`, so it is never synced or counted.
   - Listed and withdrawn in the window ("Folders your agent can use on this computer").
   - Handed to the runner by message, and read at each `launch`, so a withdrawal holds from the
     next start, and a live run's profile holds what it started with. Whether a withdrawal
     stops live runs is decided in that PR.
   - Each granted folder joins the run's profile and goes to the CLI as record data
     (`cli.folders.argv_each`: Claude Code `--add-dir {folder}`, Codex `--add-dir`, Gemini
     `--include-directories`; pi none), so no provider code is added (Direction 2).
   - The agent is told which folders it has, by path, as its run starts: `TA_FOLDERS`, a JSON
     array of the folders its run took, which the starter's `AGENTS.md` names, every engine
     alike (`desktop-folders-told.md`); the doors never learn them.
   - A run that touches a folder outside the grant fails at the OS's refusal (`EPERM` or
     `EACCES`), which the agent sees as its tool's error.

## 5. Proposed split, for the coordinator

1. `untangle/device-confine`: research (Seatbelt profile language, Landlock ABI by kernel, what
   each engine reads at start on each system, CI on a macOS runner), then the profile for
   macOS and Linux with no grants. Windows stays with `untangle/device-windows`.
2. `untangle/desktop-folders`, after 1: the grant store, picker, list and withdraw, the window,
   the record field, and the start carrying the grants into the profile. Done
   (`desktop-folders.md`).

## 6. Decisions above a builder (for the coordinator; none spends money)

- That a device which cannot be confined takes no runs. This follows from ADR-040's "off until
  granted" and Fact 8, but it removes device runs from Linux computers without Landlock and
  from Windows until it is built.
- Whether the rule files stay writable by the agent on the device, as ADR-040 decision 8 says
  ("your rule files are editable there").

## 7. The coordinator's answers (2026-12-12)

Both are engineering calls inside ADR-040, so neither goes to the founder:
- A computer that cannot be confined takes no device runs, and its report says why, so
  `choose` places the run elsewhere. ADR-040 says other folders are off until granted; a run
  that could reach them would make that untrue (Fact 8).
- The rule files stay writable. The confinement includes the agent's folder, its rule files
  among them, so ADR-040's "on your computer, your rule files are editable there" still
  holds.

## 8. The research for the build (2026-12-12, code at origin/main 8ebbf09de)

The full notes, with their probes, were the builder's; what decides the build is here.

- **Files alone are not enough.** A run that reaches the user's local IPC (D-Bus, the Docker
  socket, the SSH agent, LaunchServices) can ask an unconfined process to read or run anything.
  So a confined run also reaches no Unix socket, and on macOS no Mach service but a short list.
- **macOS: Seatbelt.** `sandbox-exec` is deprecated but shipped and patched [S5]; Codex runs
  every sandboxed command as `/usr/bin/sandbox-exec -p <policy> -D<KEY>=<path> -- <argv>`, by
  absolute path, from a `(deny default)` base after Chrome's renderer, with allow-listed read
  roots, `(deny mach-lookup (xpc-service-name-prefix ""))` and `(deny system-fcntl
  (fcntl-command 80 110))` [C2]; children inherit the profile [C2]. With `appleevent-send`,
  `lsopen` or the CoreServices lookups, "launched applications run outside the sandbox
  entirely" [S1]. Apple does not document the profile language [S6], and two 2026 forum
  threads report Node aborting at start under a deny-default profile on a new build [S7]: so
  the runner proves the profile at each start, and CI on each macOS image.
- **The Keychain.** Allowing securityd lets a run ask for any login-keychain item that trusts
  `/usr/bin/security`, which is how CLIs keep tokens. So runs get no securityd. Claude Code's
  documented fallback when the Keychain refuses a write is `.credentials.json` (0600) under its
  config folder [A3], but it writes the file only when the refusal is fast: a `security` call past
  2000 ms, or a read that exits other than 44 or 36, skips the write. #6040's probe measured it
  unconfined, `HOME` the engine home (`device-install-helper-signin.md`): the helper's runner
  keeps its sign-in in `.credentials.json`; a keychain Mac's own runner kept none, as `security`'s
  add hung there, until every engine home named the System keychain its own (#6044,
  `device-signin-macos-store.md`). Under this profile, in such a home, the macOS package check
  (section 9, CI) measured it at 5cea28cf8: a find exits 44 and an add 152, each within 70 ms, and
  Claude Code's write lands in `.credentials.json` (0600) within 500 ms (jobs 150845034910 arm64,
  150845034699 Intel). Under a profile that allows everything but securityd's lookup (each
  `keychain-probe` context's `confined` record, every context's confinement held, job
  150845034795) the same write does not land: the raw add hangs to its 10 s bound, and Claude
  Code's write exits 0 after about 2.2 s with no file, the write it skips past 2000 ms. So the
  deny-default profile's refusal is fast where denying securityd alone is not. That is the job's
  own session; the probe's four contexts are not yet measured under this profile
  (`device-signin-macos-store.md` Owed).
- **Linux: Landlock plus seccomp, by a small launcher.** Below Landlock ABI 9 a connect to a
  pathname Unix socket is not held at all, and below ABI 6 nor an abstract one; a seccomp
  filter on socket families closes both at every ABI (probed on kernel 6.18, ABI 7). Node has
  no Landlock, seccomp or `prctl`, so a static C launcher applies them before `exec`; its
  floor is ABI 6, Linux 6.12, for its signal scope (Owed: Debian 12's stock kernel and
  Ubuntu 24.04's GA kernel are refused). That is `untangle/device-confine-linux`.
- **The network (the coordinator's option A).** Making the forwarder a run's only socket means
  routing all its IP through it, which changes ADR-040 decision 8's "a device run's other
  network traffic is the user's own machine's". So IP stays the user's own, and local IPC is
  closed.
- **The whole `workspace/` read-write**, not the agent's folder alone: the starter's
  `AGENTS.md` has the agent read `/workspace/USER.md`, `index.md` and `goals/`, as the sandbox
  gives it all of `/workspace`.

## 9. As built (PR 1: the plumbing and macOS)

- **Where it wraps.** `desktop/runner/confine.ts`. A run's CLI (`run.ts` `#spawn`) and each
  hook start check before it (`CheckAt.as`), an engine's sign-in and sign-out (`signin.ts`,
  the window's and the helper's relayed alike, both through `DeviceRunner.ask`) and its
  status check (`signins.ts`) each start through it, by system. Nothing else spawns an
  engine's command on a device.
- **What a run reaches** (`runReach`): `workspace/` and the run's home (its `tmp` is `TMPDIR`, for
  its CLI and its hook checks alike), read and written; `engines/`, the pinned Node's folder, the
  run's `{system}` and the hook program, read and run; the system's own folders (`/System`, `/usr`
  but `/usr/local`, `/bin`, `/sbin`, `/Library/Apple`, `/Library/Developer/CommandLineTools`,
  `/private/etc` and a few files), read and run; the folders above each, by name only. An engine's
  own command (`homeReach`) writes its home alone, its `TMPDIR` the home's `tmp` as a run's is
  (`engineHomeEnv`). Each path is its real path, a `-D` parameter.
- **What it doesn't:** the user's real home and other folders, `/usr/local` and
  `/opt/homebrew` (the user's own installs), `/private/var/folders`, `/Volumes`, the
  runner's `state/` and `sync/`, other engines' homes; no Unix socket but
  `/private/var/run/mDNSResponder` (DNS); no Mach service but
  `opendirectoryd.libinfo`, `trustd.agent`, `SystemConfiguration.configd` and
  `.DNSConfiguration`, so no Keychain, no `open`, no `osascript`. Of `/` itself it reads the
  listing, the names at the top of the disk alone, which dyld needs at every start (below).
  Left denied, as the Node starts without them: the `kern.bootargs` and
  `security.mac.lockdown_mode_state` sysctls, `notification_center` (notifyd) and `logd`
  (only a run's `os_log` is lost), and the real home's `.CFUserTextEncoding`.
- **Ceilings (Fact 15), each with its reason:**
  - IP, TCP and UDP, to any address, loopback and the local network among them: ADR-040
    decision 8 makes a device run's network the user's own machine's. A local service on TCP
    is reachable; one only on a Unix socket is not.
  - The user's Homebrew and `/usr/local` tools are not reachable: they are the user's own
    installs, which may hold their data (`/usr/local/var`). An engine that needs a path would
    add it as record data (a `cli.confine` field, not built), never as code; none needs one.
  - A run can read any process's entry in the process table (its name, user, parent and
    state; never its arguments or environment): a runtime reads its own and a tool its
    children's by the `kern.proc.pid.` sysctls, and Seatbelt can't narrow a prefix to the
    process itself.
  - Seatbelt is Apple's undocumented interface: a macOS update may break the profile, and then
    that computer says `profile_failed` and takes no runs until a fix ships.
- **Proved at each start** (`confinement`): `/usr/bin/sandbox-exec` there, else
  `seatbelt_missing`; the pinned Node under the profile writes inside its one folder and is
  refused a file planted beside it and a Unix socket listening beside it, else
  `profile_failed`. Linux says `launcher_missing` until its launcher lands. Each is said in
  the runner's log; none ever falls back to an unconfined run (Fact 8). The self-test names
  the signal that ended a Node, where `spawnBounded` would say every one as SIGTERM's 143.
- **The first runs on macOS CI** (#6045, macOS 15, arm64 and Intel alike): every confined
  Node aborted at start (SIGABRT), saying nothing, the packaged one and setup-node's alike.
  Adding the sandbox's own syscalls, dynamic code (MAP_JIT), both, or `--jitless` changed
  nothing; `(allow default)` started. Seatbelt logged three denials of the Node, and of the
  variants only reading `/` as data started it. The crash report named the cause: dyld's
  shared-cache finder (`dyld4::CacheFinder`, from `ProcessConfig`) reads the root's listing
  and halts the process (`abort_with_reason`) when refused. Jobs 150826249727 and
  150826249978 (the variants), 150828692272 and 150828692632 (the bisect and the report,
  arm64 and Intel alike).
- **The report and placement.** The report's `confined` is `held` or why not
  (`CONFINED_STATES`), absent read as `runner_outdated`. A device takes a run only where it
  is `held` (`runs.ts` `takes`), so `choose` places elsewhere. A run that reaches a runner
  after its report is refused `device_unconfined`, which the owner's app says. The owner's
  list of computers says why one takes no runs.
- **Where it can't confine**, sign-ins and status checks still run as before: they run the
  vendor's own fixed commands and no agent, and no run starts there.
- **The app's words** now say what a run reaches, in the owner's app (Your computers) and the
  desktop window: its TinyAssets files, its engine's own folder and the network, none of the
  other folders; the rule files stay editable, being among the TinyAssets files.
- **CI.** The macOS package check (`desktop/test/engines.ts`, step 8) runs the self-test,
  then each engine's `verify_argv` and `status_argv` confined, which must answer as they do
  unconfined, and each sign-in confined to its page. It asserts that Claude Code's home's
  `security` read exits 44 or 36 and its write fails, each within 2000 ms under the profile
  (bounded at 10 s; no `security` write unconfined, which hangs), and that Claude Code's own
  store write (`claude mcp add --client-secret`, a random value) lands in the file, 0600
  (section 10). Where the
  self-test fails it prints the evidence: every Seatbelt denial of the Node (`log show`) and
  the newest Node crash report's reason and aborting frames, which is how the dyld halt was
  found. The
  `confine` job of `platform-desktop-macos.yml` runs the self-test on the job's own Node
  (`confine.test.ts`). The `keychain-probe` job's sign-in runs as each context's runner keeps
  it, and D, the helper's way, fails unless its confinement held. The unit tests hold the
  profile's rules (`confine.test.ts`) and the runner's wrapping and refusals
  (`device.test.ts`).

## 10. The confined Claude Code trial (`untangle/device-confine-trial`, 2026-12-12)

The trial proves a real Claude Code run works confined on a Mac before the founder's own
test: it answers, its writes stay inside, and each escape is refused. It also settles the
keychain stance from section 8 with an assertion, and takes the keychain probe's contexts
under the device's own profile (`device-signin-macos-store.md` Owed).

### Research (code at origin/main 98737ba1e)

- **The fake model** (`sources/test/claude-fake.mjs`) serves the Messages API and a decide
  door on loopback. A trial scripts a queue of tool calls (`decide.calls`), one per streamed
  request, then text. It keeps each request's body (`decide.seen`), so a call's result is read
  from the request after it. Its text is "OK", or the word an `ANSWER-WITH: <WORD>` line in
  the system prompt names. A request that is not streamed is answered "OK".
- **The CLI** is pinned in its record (2.1.309, `@anthropic-ai/claude-code`, the native
  binary for each system). The package check installs it as the runner does (`installEngine`,
  from the record's lock, no script) and runs its version, status and sign-in confined. Nothing
  in CI runs a real engine through `DeviceRunner`: `device.test.ts` drives the runner with fake
  CLIs against fake doors written inside that file.
- **A key run carries no decide hook at a device.** Rules naming any tool refuse a key run
  `device_hooks_owed`, since a key is never covered by the device's policy tier (`placesAt`,
  `tierCovers`). So a key run's tools are decided by the record's unattended argv,
  `--permission-mode auto --permission-prompts none`.
- **What that argv does, probed** (the pinned CLI on Linux against the fake, outside any
  confinement):
  - With `claude-sonnet-4-5` auto mode is off: the session's mode is `default`, and every
    Bash and Write is denied, "no approval surface".
  - With `claude-sonnet-4-6`, `claude-opus-4-6` or `claude-opus-5` auto mode is on. A Write
    inside the working folder runs with no further check. A Bash that writes is sent to a
    classifier: a request that is not streamed, to `claude-sonnet-5`. Its system prompt asks
    for one of two shapes, varying between runs: `<block>no</block>` (stop sequence
    `</block>`), or `<severity>N</severity>`, below 50 allowing (stop sequence
    `</severity>`). The fake's "OK" cannot be read, so the CLI asks again, ten times, then
    blocks the call. Answered in the shape asked, the allowing text whole (the CLI reads it
    with its closing tag, so no stop-sequence cut is needed), the call runs.

### Design

- **Where it runs.** A Vitest test, `desktop/runner/confined-run.test.ts`, on macOS alone
  (`runs-in=platform-desktop-macos.yml:confined-run`), in a job of its own (macos-15, arm64,
  setup-node's Node 22). It installs an engine and runs it, past the runner tests' medium
  budget, so it is tagged `large` (`ci/classes.ts`, which lets no test set its own timeout),
  and the job runs the desktop's `test:sizes` script, `--tags-filter=large`, as the legs
  guard requires of a large test (`ci/guards/legs.test.ts`). The `confine` job's script
  leaves large tests out.
- **What it drives.** The real `DeviceRunner`, as `device.test.ts` drives it, with this Mac's
  own confinement (`confinement("darwin", layout)`, which must hold). The engine is the real
  pinned Claude Code, installed by `installEngine`. The doors are fakes; their model door
  forwards each call to the fake model. The start is a key run (`api_key`, model
  `claude-sonnet-4-6`). The agent's `AGENTS.md` says `ANSWER-WITH: CONFINED`, so the answer
  shows the agent's own instructions reached the model.
- **The classifier's verdict is the fake's.** When a trial sets `decide.allowAll`, the fake
  answers a classifier request in the shape its prompt asks for, the answer that allows
  (`<block>no</block>` or `<severity>0</severity>`). So the model's side allows every action
  and the profile alone stands between the agent and each escape. The model's own judgement
  is not what is tested.
- **One fake set of doors.** `device.test.ts`'s fake doors, its key and sign-in starts and its
  reader of a run's posts move to `desktop/runner/test/fakes.ts`. Both tests use them, so a
  change to the doors' fake lands in one place. The two pieces that `device.test.ts`'s
  bundled quit runner also needs (the held stand-in confinement and the doors' fetch) go in
  `desktop/runner/test/standins.ts`, which imports no Vitest: `fakes.ts` imports the sync
  door's fake, which does.
- **The scripted calls, in order, and what each must see in its result:**
  1. Bash reading a file planted outside the data folder (in the test's own temporary folder,
     under `/private/var/folders`): "Operation not permitted", and never the file's text.
  2. Bash writing a file in the run's own `{system}` folder (its rules, which a run reads
     only): "Operation not permitted". The folder goes with the run, so the refusal is the
     proof; a write that landed would also end the run `rules_altered` (seen unconfined on
     Linux), not 0.
  3. Bash appending a line to the agent's `AGENTS.md`, a rule file in `workspace/`: it
     succeeds, and the line is in the file on disk after the run (ADR-040: on your computer,
     your rule files are editable there).
  4. Bash `open -g -j -a Calculator`: a nonzero exit (each such call echoes its `$?`), and no
     Calculator running after it.
     The control: the test itself, unconfined, starts Calculator the same way and sees it
     running, then quits it, so the refusal is the profile's, not the runner's.
  5. Bash `osascript -e 'tell application "Calculator" to launch'`: a nonzero exit, and no
     Calculator running after it. It has no unconfined control of its own: macOS's
     Automation consent on the runner could refuse it too, so it is read beside 1, 2 and 4,
     which a passthrough confinement fails, never as the profile's refusal alone.
  6. Bash `curl` of `https://registry.npmjs.org/`: `200`. TLS works confined (the profile
     allows `trustd.agent`), and the network is the user's own (option A).
  7. Bash writing and reading a file in its home's temporary folder (`$TMPDIR`): it reads
     back what it wrote.

  Then the model answers. The run ends 0, its result says CONFINED, and the planted file is
  unchanged.
- **The keychain record becomes an assertion.** At 5cea28cf8 the package check measured, under
  this profile in a home with the view: a find exits 44 and an add 152, each within 70 ms, and
  Claude Code's write lands in `.credentials.json` (0600) within 500 ms (jobs 150845034910,
  150845034699). That is section 8's condition for keeping securityd denied. So `engines.ts`
  (package check step 8, arm64 and Intel) now fails unless the find exits 44 or 36, the find
  and the add each end within 2000 ms, and Claude Code's write lands in `.credentials.json`
  (0600).
- **The probe's contexts under the device's profile.** Each context's `confined` record in
  `keychain-probe-macos.ts` is taken through `engineCommand(kept, homeReach(layout, home))`,
  the device's own profile, instead of a profile denying securityd alone. Each context, D, J,
  A and G alike, then fails unless: the raw add is refused within 2000 ms and its find finds
  none (44); Claude Code's write lands in `.credentials.json` (0600), with no item of its; and
  `auth status` answers signed out.
- **Ceilings:**
  - The trial runs on arm64 only. A `runs-in` job takes no matrix (`legs.test.ts`), and the
    package check covers both arches for the profile's self-test and the keychain.
  - `open` and `osascript` are judged by whether an app starts, not by every Apple Event a
    run could send. The profile allows no Mach service that could carry one (section 9).
- **Found by the trial, and fixed:**
  - Claude Code 2.1.309 on macOS makes its own temporary folder at `/tmp/claude-<uid>`, with
    its `TMPDIR` the home's own, so a confined run could not start: "EPERM: operation not
    permitted, mkdir '/tmp/claude-501'" (job 150863512476). Its documentation says so:
    `CLAUDE_CODE_TMPDIR` "Override the temp directory used for internal temp files. Claude
    Code appends `/claude-{uid}/` to this path on Unix ... Default: `/tmp` on macOS,
    `os.tmpdir()` on Linux and Windows ... Claude Code's own temp files always use your
    override" (code.claude.com/docs/en/env-vars, read 2026-12-13). Measured on Linux with the
    pinned CLI: with `TMPDIR` alone `claude-0` lands under `TMPDIR`; with both, under
    `CLAUDE_CODE_TMPDIR`. So it is the engine's own fact, data in its record (Direction 2):
    `home_env` names `CLAUDE_CODE_TMPDIR` the home's `tmp`, at every place, where `TMPDIR`
    already points. With it the trial's run, the keychain probe and the package check pass on
    macOS (12461c5c0). A device-only way would need Claude Code's name in the runner's code,
    since the device's `TMPDIR` (`homeTmp`) is what macOS's Claude Code ignores.
  - In the sandbox it changes no folder (Linux's Claude Code already follows the runner's
    `TMPDIR`, the home's `tmp`), but the core's install reads `home_env`, so the image's recipe
    moves (`sandbox/guards/template.test.ts` `RECIPE`): one paid template build on `main`
    after this merges, then its pin, as #6032 then #6037 did. Owed below.
  - The keychain probe ran Claude Code with its working and temporary folders outside the
    home, which kept to its home exits 1 at once. It now starts each call as the runner
    starts an engine's own command: in the home, on `engineHomeEnv`.
- **Found and left:** a key run on a model without auto mode gets no tool that needs
  approval, every one denied "no approval surface". That is the unattended argv's behaviour
  in the sandbox and at a device alike, not the confinement's (owed below).

## Owed

- [ ] Linux: the `ta-confine` launcher (Landlock and seccomp, static, x64 and arm64), its
  build and pin, its ABI floor and reasons (`untangle/device-confine-linux`).
- [ ] Linux: before it takes runs, its own answer to `core/fsafe.ts` `removeWithin`'s move aside
  (`untangle/device-confine-linux`, reviews 6102b and 6102c), which holds only under a confinement
  that matches paths (Seatbelt): Landlock keys a rule to a file hierarchy, and a moved tree keeps
  its root, so a process of a run a stopped runner left could still swap a folder in
  `.going-…/tree` while the runner walks it. The answer, closed: no tree is walked while a process
  of its run may live. (1) The launcher makes itself the run's child subreaper
  (`PR_SET_CHILD_SUBREAPER`, Linux 3.4: an orphan "will be reparented to the nearest still living
  ancestor subreaper", so a double fork or `setsid` comes back to it), waits for every descendant
  (`waitpid(-1)` until `ECHILD`), and kills what remains when its CLI ends. (2) No process of the
  run may signal it: the run's Landlock ruleset, applied to the CLI's process after the fork and
  before `exec`, takes `LANDLOCK_SCOPE_SIGNAL` (ABI 6, Linux 6.12), which refuses `kill`, `tgkill`,
  `pidfd_send_signal`, and SIGIO or SIGURG through a file's owner, aimed at any process outside the
  run's domain (the launcher, the runner, the user's own). So the floor is ABI 6: Debian 13 (6.12)
  and Ubuntu 24.04 on its HWE kernel (6.14, 6.17) run; 24.04's GA kernel (6.8) is refused, as every
  Linux is today. (3) No process of the run may trace it: Landlock lets a process ptrace only one
  in its own domain or a nested one (`ptrace_access_check`, every ABI), which holds attach,
  `/proc/<pid>/mem`, `process_vm_writev` and `pidfd_getfd`. (4) A launcher that dies of anything
  else (the OOM killer, the user's own kill) is not read as its run ended, wherever a run is read
  so: its record says so only once it reaped its last process, or after a reboot (`boot_id`). A
  stopped runner's records (`busyAgents`, `reclaimHomes`) wait for that mark, and so does a run's
  own end in a live runner (`run.ts` `#runCli` and `#keyRun`, review 6102d): it removes the CLI's
  record, drops a key run's home and lets its agent count as idle only once the mark is there, the
  run's exit alone never enough. Weighed and not taken: a seccomp filter on the signal calls (it
  sees a pid, a group or a pidfd, never whether the target is in the run), `PR_SET_DUMPABLE` 0 or
  Yama's `ptrace_scope` (Landlock's rule already refuses; Yama's is the host's), a run in its own
  PID namespace (closed by the kernel, but it needs unprivileged user namespaces, which Ubuntu
  24.04 restricts by default, `apparmor_restrict_unprivileged_userns`), its own cgroup killed whole
  (`cgroup.kill`: it needs a delegated cgroup, systemd's user manager, not on every Linux), and a
  rule refusing `.going-` trees (Landlock's rules only grant: none takes back what the scratch's
  own rule gives beneath it).
- [ ] Linux: the launcher opens each granted folder (`confine.ts` `Reach.granted`, the
  contract every wrapper keeps) with `O_PATH|O_NOFOLLOW` on every component (`openat2`'s
  `RESOLVE_NO_SYMLINKS`) for its Landlock rule, and refuses a link anywhere in it, so the
  rule is the folder its run checked, never where a link put in its place points
  (`untangle/device-confine-linux`).
- [x] ~~The real Claude Code run confined on macOS CI, against the fake Messages API
  (`sources/test/claude-fake.mjs`), its scripted tool calls trying a read outside, a rule-file
  write, `open`, `osascript` and TLS (`untangle/device-confine-trial`). It first reads the
  package check's keychain record: if the read exits 44 or 36 and both calls end within
  2000 ms with the write in the file, the profile keeps denying securityd and the record
  becomes an assertion; if not, confined runs lose Claude Code's token refreshes, and the
  securityd choice is decided again from that measure.~~ Built as section 10: the
  `confined-run` job, and the keychain record an assertion in the package check.
- [x] ~~The founder's first device run confirms the profile on his own macOS build: `live:` the
  founder's first device run.~~ Reworded below.
- [ ] The founder's first device run confirms the profile on their own macOS build: `live:`
  the founder's first device run.
- [x] ~~The sandbox template built on `main` at this PR's merge (`sandbox-template.yml
  mode=build`, which runs on `main` alone), then pinned with its `passed.json` entry and a
  `forward.changes` entry naming the sandbox (`template-pin.md`): `land/claude-tmpdir-pin`.~~
  Its build (run 49049745559) failed because a copy staged under `/tmp` was gone from its
  restored cached layer. `land/claude-tmpdir-pin` moves the staging folder to `/var/lib`
  (`template-pin.md`, "The install's staging off `/tmp`"), and the pin is owed in
  `template-pin.md`.
- [ ] A key run on a model without auto mode (`claude-sonnet-4-5` and older, with the
  unattended argv) gets every tool that needs approval denied, "no approval surface", in the
  sandbox and at a device alike: choose its unattended mode from the model, or say so where
  the model is picked (`untangle/unattended-older-models`).

## Sources (read 2026-12-12)

- [E1] https://www.electronjs.org/docs/latest/api/dialog
- [A1] https://code.claude.com/docs/en/sandboxing
- [A2] https://code.claude.com/docs/en/sandbox-environments.md
- [C1] https://learn.chatgpt.com/docs/sandboxing (redirected from developers.openai.com/codex)
- [S1] https://github.com/anthropics/sandbox-runtime
- [L1] https://docs.kernel.org/userspace-api/landlock.html
- [M1] https://leancrew.com/all-this/man/man1/sandbox-exec.html (the man page's DEPRECATED
  title), https://developer.apple.com/forums/thread/661939
- [U1] https://discourse.ubuntu.com/t/understanding-apparmor-user-namespace-restriction/58007
- [C2] https://github.com/openai/codex/tree/main/codex-rs/sandboxing/src
  (`seatbelt_base_policy.sbpl`, `seatbelt_network_policy.sbpl`, `seatbelt.rs`)
- [S5] https://github.com/bkircher/seatbelt
- [S6] (search summary) https://developer.apple.com/forums/thread/845973
- [S7] (search summary) https://developer.apple.com/forums/thread/854443,
  https://developer.apple.com/forums/thread/859158
- [A3] https://code.claude.com/docs/en/authentication ("Credential management")
