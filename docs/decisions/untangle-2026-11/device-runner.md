# device-runner as built (2026-11-29)

`untangle/device-runner`, PL5 of ADR-040's placement block (`tasks.md` Step 5): the device
runner, the second place a run runs at, after the vendor's own agent on the user's plan and
before our sandbox (ADR-040 decision 1). The research came first (Fact 14) and is recorded
here whole, for every part of PL5's line and PL4's moved items. It shows PL5 is three PRs, by
what each part waits on, so this PR builds the first slice only: the research, the core's half
of how a hook finds its run on a device, and #5873's and #5877's review notes. The other two
slices are owed below, each with its branch, and each is designed here, not left to its builder.

## Research (Fact 14), every source read 2026-11-29

### 1. How each engine resumes a session across places

A run resumes from the engine's own session, synced to the owner's files at each run's end
(ADR-034 decision 9; `session_paths`). Across places, both the session's folder and the agent's
working folder differ: the sandbox's agent works in `/workspace/agents/<agent>`, a device's in
`<workspace>/agents/<agent>` under the user's own data folder, since `/workspace` needs root on
macOS and Windows has none.

- **Claude Code** [A1][A2][A3]. Transcripts are `<config>/projects/<project>/<session>.jsonl`,
  "where `<project>` is your working directory path with non-alphanumeric characters replaced
  by `-`". `CLAUDE_CODE_PROJECT_DIR_NAME`, "Set together with `CLAUDE_CONFIG_DIR`", names that
  folder "in place of one derived from the working directory path", and "Claude Code ignores
  this variable when `CLAUDE_CONFIG_DIR` is unset". `--resume <session-id>` "from any
  directory" looks in "The current project directory and its git worktrees", then "Every
  other project on this machine". So the record's pinned project name (`env`
  `CLAUDE_CODE_PROJECT_DIR_NAME` `{agent}`, with `home_env` `CLAUDE_CONFIG_DIR`) makes a
  session's folder the same at every place, and a resume by id finds it whatever the working
  folder. Two runs resuming one session at once "both write to one transcript", which one
  input being one admission rules out (ADR-040 decision 3).
- **Codex** [C1][C2]. Rollouts are `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl`
  (the record's `resume_paths`). `codex exec resume <SESSION_ID>` takes an explicit id; only
  `--last` is limited to "the current working directory" unless `--all`. In 0.166.0's
  source, the resume hands the app server the current config's folder (`thread_resume_params_
  from_config`: `cwd: Some(config.cwd…)`), so a session resumes in the folder the run starts
  in. Same at every place, by the same rollout path.
- **pi** [P1]. Sessions are under `~/.pi/agent/sessions/`, "grouped by working directory"
  (`PI_CODING_AGENT_DIR`, the record's `home_env`, moves the root). "Each session records the
  working directory it was created in and never changes it. Pi runs a session in its working
  directory", and `--session` (the record's `resume_argv`) runs it in "The session's working
  directory, which can differ from the current directory". Where that folder "no longer
  exists … Other modes exit with an error", and JSON mode is such a mode. `--fork`, "or a
  `--session` ID from another directory that you choose to fork", runs in "The current
  directory, in a new session", the original unchanged. So **pi cannot resume a session from
  another place by `--session`**: the sandbox's folder does not exist on a device, nor the
  device's in the sandbox. It resumes by forking into the place's folder, a new session id,
  which the runner already reads from the engine's events (`session_id`), so the
  conversation's next run resumes the fork. Forking copies the session, so it is the resume
  only when the place changed; at the same place `--session` goes on as now.

### 2. Where each engine keeps its sign-in and sessions, by system

- **Claude Code** [A4]: "On macOS, credentials are stored in the encrypted macOS Keychain"
  (falling back to `~/.claude/.credentials.json` mode 0600 when the Keychain refuses the
  write); "On Linux, … `~/.claude/.credentials.json`"; "On Windows, … `%USERPROFILE%\.claude\
  .credentials.json`". With `CLAUDE_CONFIG_DIR` set, "Claude Code keeps the `.credentials.json`
  file under that directory instead, … and keys the macOS Keychain entry to that directory
  too, so a session with a different `CLAUDE_CONFIG_DIR` reads a different entry".
  Sessions are under the same folder (above). On a device its `HOME` is the engine home
  (`engineEnv`), and on macOS every home a device makes is given its own keychain
  preferences, `Library/Preferences/com.apple.security.plist`, naming the System keychain its
  default and whole search list (`homeKeychain`, `device-signin-macos-store.md`): the view the
  helper's runner has anyway. With that `HOME`, `security` finds no item (44) and its add is
  refused at once (195), so Claude Code keeps **no Keychain entry** there and its write lands
  in `.credentials.json` (0600), in the root session (the helper's runner) and the user's own
  (the keychain device's runner) alike, as the `keychain-probe` job runs it on macOS 15, 15
  Intel and 26. Without the view, the user's own session had no default keychain there, its
  add hung, and Claude Code's write landed nowhere (`device-install-helper-signin.md`).
  Nothing of TinyAssets touches a keychain item with `HOME` an engine home; the device writes
  only that home's keychain preferences.
- **Codex** [C3][C4]: everything is under `CODEX_HOME` ("configuration, credentials, logs, and
  sessions"), default `~/.codex`. `cli_auth_credentials_store` is `file` (`auth.json` under
  `CODEX_HOME`), `keyring` (the OS store) or `auto`. In 0.166.0's source the keyring entry is
  the service "Codex Auth" keyed by "a stable, short key string" from the SHA-256 of the
  canonical `CODEX_HOME` (`codex-rs/login/src/auth/storage.rs` `compute_store_key`). The
  record signs in and runs with the file store (`login.argv`, `per_credential.vendor_login`).
- **pi** [P1][P2]: sessions under `PI_CODING_AGENT_DIR`'s `sessions/`, its keys in its
  `auth.json`. The record runs pi on an API key alone, which never reaches a device (ADR-040
  decision 8: the CLI's base URL is the egress door), so pi keeps no sign-in at a device.

What follows: on a device, **an engine signed in by its vendor keeps one home, the engine's
own**, and every run of it uses that home. A per-run config folder, as the sandbox makes,
would be a per-run `.credentials.json` for Claude Code and a per-run `auth.json` for Codex:
no sign-in could follow a run into it, and the runner never copies a credential. The sandbox
copies the store's sign-in into each run's home only because each run there is another user.

### 3. Running as the user, without root

What the sandbox's shell does as root (`runner.ts` `prepare`, `lockDown`, `lockSudo`,
`run-user.ts`, `scratch.ts`), what a device cannot, and what replaces each:

| The sandbox's step | Why there | On a device |
|---|---|---|
| The resolvers and `/proc` hidden (`hidepid=2`) | A run's user sees no other run's processes | All runs are the owner's own authority (ADR-040 decision 3, condition 5), on the owner's machine: nothing to hide from the user. Nothing replaces it |
| `lockDown`: no path but the shared ones writable by a run's user | Root's programs and the rule files stay root's | No root. The user's files are the user's; the agent, as the user, may edit the local rule files (ADR-040 decision 8), and the app says so |
| `lockSudo` | No run's user becomes root | The user may have `sudo`; the runner never uses it and runs every CLI as the user |
| A pool user a run, its home given to it, its config files root's (`configOwned`) | One run cannot read another's secret or rewrite its own MCP door or settings | One user. What a run may do is held at TinyAssets' doors: its MCP grant and the egress door for keys (ADR-040 decision 8). A run's secret is its lease's, refused once the lease ends |
| `killAll` of the run's uid at its end | Nothing of a run outlives it | The CLI's process group, stopped as `spawnBounded` stops it (SIGTERM, then SIGKILL after `KILL_GRACE_MS`). A process that leaves the group outlives the run, as anything the user starts does |
| The scratch's room and the disk's reserve (`scratch.ts`, `sizing.ts`) | The sandbox's disk is the tier's | The device's disk is the user's and is never counted (ADR-040 decision 6). Only what a run syncs counts |
| The sync agent as its own user (`ta-sync`, 0700) | No run's user reads the mirror | The sync runs in the runner's process, as the user |
| A root-owned `{system}` folder, the CLIs' managed settings (`/etc/claude-code/managed-settings.json`, `/etc/codex/requirements.toml`) | The decide hook and the agent's hooks are root's | No path a user may not write. Each engine's hook file is the run's own, under its `{system}` folder, loaded by the CLI's own flag: Claude Code's `--settings`, which "applies above your user, project, and local files and below managed settings" [A5]; pi's `-e` (its file is already under `{system}`); Codex's `-c` overrides, probed first (owed) |
| The template's engine installs, by the record's integrity | The pinned version the record's flags, events and hooks were read against | The device shell installs the record's pinned package into its own folder, checked by the record's `integrity`: the vendor's own unmodified CLI, signed in by the user with that CLI's own login |
| The loader runs the runner by its digest | The Worker ships the runner it speaks | The desktop app fetches the runner's bytes by digest from the doors, checks the SHA-256, and runs it in its utility process |
| envd's commands | The Worker reaches the VM | The commands go down the device's socket (ADR-040 decision 8) |
| The renewal's pause (`renewing`, `renewed`) | E2B pauses the VM | A sleeping device is `away` (ADR-040 decision 7) |

### 4. How a hook finds its run (PL3's owed item)

In the sandbox the dispatcher found its run as the one root-owned folder under the place's run
folders of its process's group (`hooks.ts` `ownRun`), because Claude Code's and Codex's hook
files are system files every run shares, which name no run; each run's user is its own group.
On a device every run is the same user: the group tells no run apart, and there is no system
file a user cannot write. But there the hook file is the run's own (§3, the `{system}` row),
so it can name the run. So **the dispatcher is handed its run's folder at every place**: a
run's own hook file names it (`{dispatcher}`, `{dispatcher_argv}`), and only a file every run
shares finds it, by the shell's group, before it starts the dispatcher. The dispatcher checks
what it was handed: one folder directly under the place's run folders, no link, owned by the
place's rule owner (root in the sandbox; the user on a device). Built here, in the core.

### 5. A link on the path (PL3's owed item)

The core makes its folders by `safeDirs("/", …)`, which refuses a link at any level. On macOS
`/var`, `/tmp` and `/etc` are links into `/private`, and `os.tmpdir()` is under `/var/folders`.
The device's own folders sit under the user's data folder (macOS `~/Library/Application
Support/TinyAssets`, Windows `%LOCALAPPDATA%\TinyAssets`, Linux `$XDG_DATA_HOME/tinyassets` or
`~/.local/share/tinyassets`), which is real on a default install but may be linked by the user.
So the device's layout takes the real path of its root once at start (`realpathSync.native`) and
names every folder under it; `safeDirs` then finds no link on a path it makes, and its refusal
of a link stays the guard it is. That is the device shell's (owed), since only its layout has a
caller there.

### 6. The device run's lease, `away`, the outbox, and the doors (PL4's moved items)

- **The lease.** A device run is admitted at `device:<id>` by `choose` (PL2's rule, #5879), and
  opens a lease of the device's own, one a run (the sandbox's is one an authority), with its
  epoch. Its runner posts under the device's key plus the run's secret; the object resolves the
  run at `device:<id>` under that lease, as `#runAccount` resolves a sandbox's under its lease.
- **`away`.** A device run whose device's socket is gone (no presence, `DeviceLink.present`)
  is not settled lost at the lease's TTL: it becomes `away`, unsettled, its conversation
  busy. The app says "Your computer is asleep: this run is paused", with Stop. It is settled
  `unknown`, never replayed, only when the device attaches without it (its `attached` answer
  lists its live runs and their epochs), is revoked (PL4 built), or the owner presses Stop.
  "Has not happened" is read from those records, never from an elapsed window. An owner's
  bound on `away` is the owner's own setting, off by default (Fact 15).
- **The outbox.** The runner's `Outbox` keeps its frames while its posts fail; on the device a
  failed post while the socket is down never ends the job (the sandbox's poster ends one after a
  TTL with no post taken). When the device reattaches under the same lease epoch, the frames
  flush in `seq` order and the object takes them as any late post.
- **The egress-host doors** (MCP, model calls, events, sync): the device's key in the place of
  E2B's injected header, the run's secret in its path as now. A device has no E2B transform.
- **The commands down the socket**, each with its caller: `launch` (the admission that placed
  the run at the device), `cancel` (`agentCancel` and the app's Stop), `signin-check` (at each
  attach, so the place rule knows the device's sign-ins; the device reports status only, never
  a secret). Each is a link frame `{v, type, …}` beside PL4's `attached`.
- **#5877's question, re-asked for that design.** The egress-host doors are on the egress host,
  which `edge_kill.all` closes with the sandbox's, and which `outside` never covered (a
  sandbox's runs are the owner's too). The commands down `/device` are the owner's object
  running the owner's own runs: a device takes only the owner's authority (ADR-040 decision 3,
  condition 5), never an outside client's. So `/device*` stays in `edge_kill.left`. The slice
  that sends the commands confirms it against what it builds.

### 7. Windows

The dispatcher's shared-file command is POSIX shell; Claude Code's record runs its hooks by
`bash`, Codex's by `sh -lc`; a run's own folder is checked by its owner's uid, which Windows
does not give (`stat.uid` is 0). A Windows device needs its own reading of each engine's hook
shell there and an owner check by the file's security descriptor: owed, its own research.

## Checked against the Direction

- **1, 2:** the device runs the user's own unmodified CLI on their own plan; no provider code:
  pi's moved resume and each engine's per-place hook file are record data.
- **3:** no feature editor; the rules on the device are the owner's files, editable there.
- **8:** the device is optional; every hosted surface works with none paired, and a run that
  no place can take waits (ADR-040 decision 3).
- **The founder (2026-11-28): no code mode or "always allow" for basic steps.** The device's
  run takes the record's unattended flags (`unattended_argv`) and its permissions as the
  sandbox's does; nothing asks the user to switch modes. The device shell's slice proves it.

## The split, by what each part waits on

1. **This PR, `untangle/device-runner`:** the research; the dispatcher handed its run's folder
   at every place, the rule owner the place's (`Layout.ruleOwner`); #5873's nits; #5877's
   question answered for the design (§6). It shares no file with open work.
2. **`untangle/device-run`, the owner's and the doors' half, once #5879 (PL2) merges:** it
   rewrites `runs.ts` `choose` and remakes `runs` in its migration, which this half extends.
3. **`untangle/device-shell`, the device's half, once `untangle/device-run` and
   `untangle/desktop-pairing` land:** its runs need the doors' half, and the desktop app hosts
   it through the link module that branch exposes.

## Built here, each fix above what it removes

- **The dispatcher is handed its run's folder** (`core/engine.ts` `ownDispatcher`,
  `dispatcherCommand`; `core/hooks.ts` `runDir`, `hooksCommand`): `hooks <run> <event>` and
  `hooks <run> check`. A run's own hook file names it; a file every run shares finds it by the
  shell's group, as before, and hands what it found. The dispatcher refuses anything but one
  real folder directly under the place's run folders, its rule owner's; and where the rule
  owner is another user than the dispatcher's (the sandbox's root, each run's user its own
  group), of the dispatcher's own group, so a run's user handed another run's folder is
  refused whatever that folder's mode (review 6102670130). On a device the rule owner is the
  dispatcher's own user, every run is the user's, and the group is not asked.
  - Removes: the dispatcher discovering its run by the process's group (`ownRun`,
    `process.getgid()`), which only the sandbox's users make true, so a device's runs, all one
    user's, could not find theirs; and `eventHooks`'s root literal, a hidden link to the
    sandbox (`Layout.ruleOwner`, root in `SANDBOX`).
  - Gemini's and pi's hook files are under `{system}` already: their dispatcher now names
    their run rather than scanning for it. Claude Code's and Codex's shared files are unchanged
    but for handing the folder they found.
- **The core's names from the wire, held** (#5873's nit, `ci/kit/layers.ts`): a layer may list
  the only names it takes of a module (`Layer.names`, `imports.ts` `nameViolations`), and the
  core takes `COMMAND`, `COMMAND_MS` and the start document's types from `protocol.ts`, never
  its root-only paths; a default, namespace or computed import of it takes all and is refused.
  - Removes: the core layer allowing all of `protocol.ts`, so a core module naming
    `STATE_DIR` again passed the guard (the review's input). Moving the paths was rejected:
    the Worker, the template, the E2B client and the frozen protocol record read them there.
- **The rewraps** (#5873's other nit): `ci/kit/kernels.ts`'s SHA-256 line, `runner.ts`'s run
  command's and resume's comments and its protocol import, and the carry's list.

## Owed

- [x] A device as a place `choose` enumerates, its sign-ins its own (reported at each attach
  by `signin-check`), its arrival ringing the held runs, and `warm_first` read once a kind
  holds more than one place (#5879's owed lines): `untangle/device-run`. Done in
  `device-run.md`.
- [x] A device run's lease and epoch, `away` (a run state, its migration the next after
  main's), settled `unknown` only on an attach without it, a revoke or Stop, and the owner's
  bound on it off by default: `untangle/device-run`. Done in `device-run.md`.
- [x] The egress-host doors (MCP, model calls, events, sync) admitting the device's key plus
  the run's secret, the object resolving the run at `device:<id>` under its lease:
  `untangle/device-run`. Moved by `device-run.md`'s split, and owed there
  (`untangle/device-egress`).
- [x] The commands down the link, each with its caller (`launch` from the admission, `cancel`
  from `agentCancel` and Stop, `signin-check` at attach), and `/device*` confirmed in
  `edge_kill.left` against them (§6): `untangle/device-run`. Done in `device-run.md`.
- [x] The device's layout (§5: the user's data folder by system, its real path once at start),
  one home per vendor-signed-in engine (§2), a run's own home for a key-only one, and a run's
  own config files under its `{system}` folder where the home is shared (Claude Code's MCP file,
  now `{home}/run/mcp.json`): `untangle/device-shell`. Done in `device-shell.md`, but for the
  run's own config files, moved by its split and owed there (`untangle/device-hooks`).
- [x] Each record's hook and decide files by place (Claude Code `{system}/settings.json` by
  `--settings` at a device; Codex by `-c`, probed first on 0.166.0; pi as now) and the device's
  hook program at its layout: `untangle/device-shell`. Moved by `device-shell.md`'s split, and
  owed there (`untangle/device-hooks`).
- [x] pi's resume from another place by `--fork` (§1), as record data beside `resume_argv`,
  taken when the conversation's last run was at another place: `untangle/device-shell`. Moved
  by `device-shell.md`'s split, and owed there (`untangle/device-sync`), which takes it when
  the session was written at another place instead (`device-sync.md`).
- [x] A run's sessions staged out by its session id (`resume_paths`) where its home is the
  engine's, since that home holds every run's: `untangle/device-shell`. Moved by
  `device-shell.md`'s split, and owed there (`untangle/device-sync`).
- [x] The device's run sequence over the core: as the user, in the workspace folder, the
  outbox kept while away and flushed at reattach, the job never ended by a failed post while
  the socket is down; sign-in status reported (status only); the runner's bytes fetched by
  digest; each engine installed by the record's integrity; hosted in the desktop app's utility
  process; the app's words that the rule files are editable on this computer; basic steps with
  neither code mode nor "always allow": `untangle/device-shell`. Done in `device-shell.md`, but
  for the bytes by digest and the installs, since done in `device-install.md` (the installs;
  the bytes by digest closed for the protected install, a stated ceiling for the keychain
  runner), and the app's words (owed there, `untangle/device-hooks`).
- [ ] Each engine's cross-place resume proved live, sandbox to device and back, with the
  founder's own sign-ins: `live:` the founder's first device run.
- [ ] A Windows device (§7): `untangle/device-windows`.

## How it was proved

- `core/hooks.test.ts` "the dispatcher's run": the dispatcher reads the hooks of the folder it
  is handed (with or without a trailing slash, as a shell's glob hands it), at a layout whose
  rule owner is the test's own user, and refuses none, `/`, a folder elsewhere, a missing one,
  a link to the run's, and the run's own under another rule owner. Each of `runDir`'s owner
  and parent checks, removed alone, fails it.
- `runner.test.ts` (as root, `npm run test:root -w sandbox`): the shared files' command hands
  `"$run"`, Gemini's own file names `/s`, pi's argv ends in its folder, and a user with no
  run's folder is refused by the handed check, and a pool user handed another run's folder,
  its mode widened so every user may read it, is refused by the group check alone (removed,
  the other run's hook runs and the test fails).
- `ci/guards/isolation.test.ts`: a planted core module importing `STATE_DIR`, re-exporting
  `INBOX`, importing all of `protocol.ts` and typing by `import("../protocol")` is refused,
  each named; with the core's `names` removed, the planted case fails.

## Sources

- [A1] Claude Code, Manage sessions: https://code.claude.com/docs/en/sessions
- [A2] Claude Code, Environment variables (`CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_PROJECT_DIR_NAME`):
  https://code.claude.com/docs/en/env-vars
- [A3] Claude Code, Explore the .claude directory: https://code.claude.com/docs/en/claude-directory
- [A4] Claude Code, Authentication, Credential management:
  https://code.claude.com/docs/en/authentication
- [A5] Claude Code, Settings files and precedence: https://code.claude.com/docs/en/settings
- [C1] Codex CLI reference (`codex exec resume`): https://learn.chatgpt.com/docs/cli/reference
- [C2] Codex 0.166.0, `codex-rs/exec/src/lib.rs` (`thread_resume_params_from_config`):
  https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/exec/src/lib.rs
- [C3] OpenAI authentication (`cli_auth_credentials_store`): https://learn.chatgpt.com/docs/auth
- [C4] Codex 0.166.0, `codex-rs/login/src/auth/storage.rs` (`compute_store_key`):
  https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/login/src/auth/storage.rs
- [P1] pi 1.6.0, Sessions and Context:
  https://unpkg.com/@earendil-works/pi-coding-agent@1.6.0/docs/sessions.md
- [P2] The pi record: `platform/sources/records/pi.json` (`home_env`, `secret_paths`,
  `credential`)
- ADR-040 decisions 1, 3, 6, 7 and 8; `runner-core.md` (PL3), `device-door.md` (PL4),
  `place-rule.md` (PL2, #5879), `desktop-app.md` (PL6)
