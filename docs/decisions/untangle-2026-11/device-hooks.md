# device-hooks as built (2026-11-29)

`untangle/device-hooks` is the second of the device half's PRs (`device-shell.md` §9.2). It
carries the owner's rules and the agent's own hooks to a run on the owner's computer, so the
device's report can say `hooks: true` and `choose` can send it hooked runs. The research came
first (Fact 14) and is recorded here. The design was chosen from it and checked against the
intent, then built.

## Research (Fact 14), every source read 2026-11-29, code at #5888's merge (f7b91c948)

### 1. What a hook reads, engine by engine

The sandbox writes each engine's decide hook (the owner's rules) and the agent's hooks'
dispatcher into a file the CLI loads, root's where root's files are the only ones the CLI takes
for hooks (`device-runner.md` §3):

- **Claude Code:** `/etc/claude-code/managed-settings.json`, an `http` hook to the decide door
  with the run's credential from its environment, and a `command` hook per event to the
  dispatcher. Managed settings outrank every other source and only an administrator writes
  them.
- **Codex:** `/etc/codex/requirements.toml`, a `command` hook to the decide helper and to the
  dispatcher.
- **pi:** `{system}/decide.mjs` and `{system}/hooks.mjs`, extensions loaded by `-e`, each
  spawning the helper or the dispatcher.

Whatever the engine, the *answers* to the owner's rules come from the decide door
(`owner/src/actions.ts`), on the owner's object: the run's credential only says which run asks.
No file on any computer holds a rule's answer.

### 2. What a CLI reads again during a run [A1][A2]

- Claude Code: "Direct edits to hooks in settings files are normally picked up automatically
  by the file watcher" [A1]. So a hook in a settings file the agent can write is a hook the
  agent can take away mid-run.
- Claude Code's `--settings` takes "a settings JSON file or an inline JSON string"; its values
  "override the same keys in your `settings.json` files for this session" [A2]. An inline
  string is in the CLI's own arguments: no file holds it, and nothing changes it once the CLI
  started.
- Hook entries "merge across settings levels", and "When multiple PreToolUse hooks return
  different decisions, precedence is `deny` > `defer` > `ask` > `allow`" [A1]. So a hook the
  agent adds in a file it can write can never undo the decide hook's deny.
- `disableAllHooks` "reads the value left after settings precedence applies" [A1]. The flag's
  settings outrank the user's, so `"disableAllHooks": false` there holds whatever the agent
  writes in the user settings file.
- `--setting-sources user` (the sandbox's argv already) keeps the project's and the local
  settings out: the agent's folder is the project.
- pi imports its extensions once, at its start: the text in memory is what runs.
- Codex: its hooks by `-c` overrides on 0.166.0 are not probed yet. Until they are, its
  record carries no device placement, and a hooked Codex run never goes to a device (§4).

### 3. One user: what an agent with shell access can and cannot do

On a device every process is the user's (`device-runner.md` §3), so no file is out of the
agent's reach. The design keeps every value the decide hook reads out of any file:

| What the hook reads | Where it comes from on a device | Can the agent change it? |
|---|---|---|
| Claude Code's decide and hooks settings (the matcher, the door's URL, the header) | `--settings <inline JSON>`, in the CLI's arguments | No: no file holds them, and the arguments are fixed at the CLI's start |
| `disableAllHooks` | `false` in the same inline settings, which outrank the user's file | No: precedence holds it |
| Hooks the agent adds in the user or project settings | merged beside ours (project excluded) | They can add a hook, never undo a deny (`deny` wins) |
| pi's decide and hooks extensions | `{system}/*.mjs`, imported at its start | Not for this run: the module in memory runs. The fence below stops the run if the file changes |
| The decide answers | the decide door, on the owner's object | No |
| The run's credential (`TA_DECIDE`) | the CLI's environment | It can read it, and ask the door as its own run; it cannot change a rule's answer |
| The agent's own hooks' lists (`{system}/hooks.<event>.json`, read by the dispatcher at each event) | a file under the run's own folder | It could edit them; the fence below stops the run at the change |
| The hook program and the decide helper (`bin/hooks-<digest>.cjs`) | a file the runner writes and checks by its digest before each start | It could replace it; the fence stops the run at the change, and the next start writes it again |

**The fence** (`desktop/runner/fence.ts`): before the CLI starts, the runner hashes every file
in the run's own folder and the hook program. It then watches both, and at any change it hashes
again; a change stops the run and refuses it (`rules_altered`), which the object repeats and
the app says.

**The limit, stated plainly.** The agent's tools are the user's. One the owner's rules allow
(writing files, a shell) can change anything the user can: the CLI's installed package under
`engines/`, the Node the hooks run on (the desktop app's own binary), or the desktop app
itself. Such a change takes effect at a later start, since a running CLI and the runner keep
what they loaded. Only an administrator's files hold against the user. Claude Code's managed
settings and an install under a root-owned path would hold, and the app could ask for admin
rights once to make them. That is not built: the founder allows rules on the PC, and the app
says so. Within that, a deny of the owner's rules holds for the whole of a run, whatever the
agent writes, and any change to the run's own rule files ends the run.

### 4. Placement, as record data

Each record's decide and hooks spec gains an optional `device` placement: the file a device's
run takes it from, and its arguments. `{inline}` as the file means the file's text goes into
the arguments where `{inline}` stands, never to disk. A spec whose file is already the run's own
(`{system}/…`, pi's) needs none: it is the same at every place. A spec with neither is not
carried at a device.

- Claude Code: `device: { file: "{inline}", argv: ["--setting-sources", "user", "--settings",
  "{inline}"] }`, for both its decide and its hooks spec, which share the one inline settings.
- Codex: none, until its `-c` hooks are probed on 0.166.0 (`untangle/device-codex-hooks`).
- pi: as now.

The object reads the same data: a device takes a run that carries hooks only when its report
says `hooks` and the engine's record places what the run carries (its decide hook, its agent's
hooks) at a device (`runs.ts` `takes`). So a hooked Codex run goes on to the sandbox.

### 5. The Node the hooks run on

The runner runs in Electron's utility process, so `process.execPath` is Electron's binary,
which runs as Node only with `ELECTRON_RUN_AS_NODE=1`. The layout names how a hook starts Node
(`Layout.node`): the sandbox's is Node itself, the device's is Electron's binary with that one
variable. The hook program finds the run's folder from its own path, never from the CLI's
environment, whose `HOME` is the engine's home.

### 6. The one-at-a-time ceiling

Claude Code's MCP file, which carries the run's own MCP door, is the run's own at a device
(`mcp.device_file`, `{system}/mcp.json`); the sandbox keeps it in each run's own home, where a
first draft that moved it for both places broke the sandbox's two-runs-at-once test, so the
placement is by place, as the hooks' are. Its other per-run file
(`{home}/.claude/settings.json`) is the same text for every run. So the engine's runs share its
one home safely, and the ceiling of `device-shell.md` §5 goes (`Serial` keeps only the sync).

### 7. The definition's refusals

The sandbox refuses a run whose env files (home, project, ancestors) set what the run never
takes, or whose folder holds the engine's own layers (`envFiles`, `definitionHeld`). Both move
into the core, and the device runs them before each start, as the sandbox does.

## Decided and built, each fix above what it removes

- **Hook specs placed by place** (`sources/src/schema.ts` `DevicePlacement`, `check.ts`
  `placedAtDevice`; `core/engine.ts` `placed`; `Layout.place`): Claude Code's decide and
  hooks specs at a device are its one inline `--settings`, given once. Its decide and hooks
  templates say `"disableAllHooks": false`, which the flag's settings hold over the user's.
  - Removes: a device run's hooks needing a root-owned file a device cannot have.
- **How a hook starts Node** (`Layout.node`): the sandbox's Node; the device's app binary with
  `ELECTRON_RUN_AS_NODE=1`.
- **The device's hook program** (`desktop/runner/hook-entry.ts`, built into the runner by
  `build/runner.mjs`), written by the runner and checked by its digest before each start; it
  finds the runs' folder from its own path.
- **The fence** (`desktop/runner/fence.ts`), `rules_altered` among `RUN_REFUSALS`, with the
  app's words and the computer's notice words.
- **The start checks and env files in the core** (`core/checks.ts`: `startCheck`,
  `hooksCheck`, `envFiles`, by a `CheckAt` that says as whom), so the device runs them as the
  sandbox does.
  - Removes: those checks in the sandbox's shell alone.
- **The report says `hooks: true`**, and `choose` reads, beside it, whether the engine's record
  places what the run carries at a device (`placesAt`).
  - Removes: the device refusing every hooked run (`device_hooks_owed` stays for the race).
- **The app's words** (`app/page/window.js`): the rules hold here too, but as files on this
  computer that the user, and an agent allowed to edit files or run commands, can change; a run
  whose rule files change is stopped.

## How it was proved

- `desktop/runner/device.test.ts`: a pi run with the agent's hooks runs its dispatcher's start
  check through the hook program, which it rewrote over an agent's change; Claude Code gets its
  rules as one inline `--settings` (the decide hook to the forwarder, `disableAllHooks` false,
  `--setting-sources user`) and its MCP file under its own folder; a run whose hooks' list the
  CLI changes mid-run is stopped and refused `rules_altered`.
- `owner/test/device-run.test.ts`: a run carrying the agent's hooks, or the owner's rules, goes
  to a computer that carries hooks; a Codex run carrying either is kept off it.
- `sources/guards/sources.test.ts`: a device placement that writes a file, one without
  `{inline}`, and a hooks placement other than the decide hook's whose file it shares are each
  refused.
- Mutations, each killed: the placement ignored, `disableAllHooks` dropped, the fence never
  firing, the program not rewritten over a change, the start checks skipped, the MCP file's
  placement ignored, `placesAt` true everywhere, the agent's hooks' and the rules' placement each
  dropped from `takes`, and the shared placement's check. Not killable here: `Layout.node`'s
  `ELECTRON_RUN_AS_NODE`, which only Electron's binary needs; the founder's first device run
  proves it (`live:` below).

## Owed

- [ ] Codex's hooks at a device by `-c`, probed on 0.166.0, then its record's device
  placement: `untangle/device-codex-hooks`.
- [ ] An administrator's install for owners who want the rules held against the user too
  (managed settings, a root-owned engines folder), offered once by the app:
  `untangle/device-install`.
- [ ] A hooked run on the founder's computer, its hooks started by the app's own binary as
  Node: `live:` the founder's first device run.

## Sources

- [A1] Claude Code, hooks reference: https://code.claude.com/docs/en/hooks
- [A2] Claude Code, CLI reference (`--settings`, `--setting-sources`):
  https://code.claude.com/docs/en/cli-reference
