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
  `.credentials.json`, never the macOS Keychain: every engine home's own keychain preferences
  name the System keychain its default and search list (`device-runner.md` §2,
  `device-signin-macos-store.md`), so a confinement needs no keychain exception for a sign-in.
  What `security` and Claude Code do with that view under a profile denying securityd is each
  `keychain-probe` context's `confined` record, kept for that research (on 5ff6c9edf it was
  taken under a profile whose self-test did not yet hold, so it is not yet a reading). The
  confinement runs the CLI as the same user, under an OS profile.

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
2. **Then the grant** (`untangle/desktop-folders`):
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
   - The agent is told which folders it has, by path, in the run's start; the doors never learn
     them.
   - A run that touches a folder outside the grant fails at the OS's refusal (`EPERM` or
     `EACCES`), which the agent sees as its tool's error.

## 5. Proposed split, for the coordinator

1. `untangle/device-confine`: research (Seatbelt profile language, Landlock ABI by kernel, what
   each engine reads at start on each system, CI on a macOS runner), then the profile for
   macOS and Linux with no grants. Windows stays with `untangle/device-windows`.
2. `untangle/desktop-folders`, after 1: the grant store, picker, list and withdraw, the window,
   the record field, and the start carrying the grants into the profile.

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
