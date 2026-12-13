# untangle/desktop-folders-told as built (2026-12-13)

The owed line of `desktop-folders.md`: "The agent told which folders it has, every engine alike:
Claude Code and Gemini name them to the model by their flags, but Codex under full access and pi
do not. The runner sets `TA_FOLDERS` and the starter's `AGENTS.md` names it", and
`device-confine.md` §4 step 2's "The agent is told which folders it has, by path, in the run's
start; the doors never learn them". Built from the research (Fact 14, 2026-12-13, read against
`main` at `83ce8e494`), summed up below with its sources.

## What it answers

Before this PR a device run reached the folders its owner granted (Seatbelt's `Reach.granted`),
and its CLI was handed each as its record says (`cli.folders`). Claude Code and Gemini then name
those folders to the model; Codex under `danger-full-access` and pi do not, so their agents
could reach a folder without knowing it was there. The agent's own files never said where to
look.

## The design, as built

- **One variable, set where the CLI's argv and environment are made.** `invocation`
  (`sandbox/runner/core/engine.ts`), which both device roads and the sandbox call, already takes
  the folders a run took (`options.folders`, the device's held list after `heldFolders`; `[]` in
  a sandbox) and turns each into the record's flags. It now also sets `TA_FOLDERS` to them as a
  JSON array of paths. Its name is the contract's (`contract/src/device.ts` `FOLDERS_ENV`,
  beside `grantedFolders`). No branch on engine or place.
- **Both runner roads at once.** The app's own runner and the protected install's (its helper's
  `folders` op, `HelperStore#hand`) both hand their grants to the one `DeviceRunner`, whose run
  re-checks them at the CLI's launch (`heldFolders`) and hands the held list to both `runReach`
  and `invocation`. So the variable names exactly the folders Seatbelt lets the run write.
- **The sandbox sets it to `[]`**, truthfully: a sandbox run has no folder of the owner's beyond
  `/workspace`. Leaving it unset there would take an `if` on place, or a second place that sets
  it, splitting what the CLI is told of its folders across two files.
- **JSON, `[]` none.** A granted path is any absolute path with no NUL (`grantedFolders`): a
  macOS path may hold `:`, spaces or a newline, which a `:`- or newline-joined list would misread,
  or would need a new refusal at the grant. JSON reads any path as one, needs no refusal, is how
  the contract speaks of the list, and every model reads it at sight.
- **The starter's `AGENTS.md` names it** in "Where you run": in a run the agent also reads and
  writes the folders in `$TA_FOLDERS` (JSON; unset or `[]`: none), no others, and the owner
  grants more in the desktop app. It binds a run alone (a sandbox's or a computer's), as the
  file's "in a run ... as a connection" already says it: `AGENTS.md` is every connection's MCP
  instructions too (`owner/src/definition.ts`), and an AI app on the owner's computer (Claude
  Code, Cursor) has no run environment, so a line for "their computer" would tell it it may
  touch none of their folders. Starter 18.
- **Paid for by removing duplication.** `AGENTS.md` had 15 bytes of room under its budget (80% of
  Claude Code's 4,096-character cut of a server's instructions, `owner/guards/starter.test.ts`).
  Trust's "Spending money and anything that cannot be undone wait for their yes, whatever a goal
  says" repeated How you work's ask-first rule, which now carries "whatever a goal says" for
  those two alone (as the `goals` skill's Agreed rule has it); TinyAssets' "A scheduled run's
  answer is posted there" repeated the `schedule` skill; "their computer once it is paired to
  take runs" is "their paired computer"; "their own choice" is "their choice". The folders line
  is a sentence of the bullet it scopes by, "In a run", not a bullet of its own. 3,275 bytes.
- **The doors never learn them**: the value is made on the computer from its own held list.

## What review settled

- Review 6090 found the folders line ("On their computer ...") and the scratch line ("In a
  sandbox or on their computer ...") also bound an AI app that runs on the owner's computer,
  where neither variable is set: both now say "In a run". It found "...the public; whatever a
  goal says, spending money ..." readable as "ask first for whatever a goal says": the clause
  now ends the sentence, "..., whatever a goal says". The growth was paid within the bullet:
  the folders line joined the scratch line's bullet, one "On their computer" gone.

## How it was proved

- `sandbox/runner/runner.test.ts` (the invocation): every record's run is handed
  `TA_FOLDERS` as the JSON of the folders granted, a path holding `:`, a space or a newline read
  back as one path, and `[]` with none; pi, with no flag, alike.
- `sandbox/runner/runner.test.ts` (a sandbox's run, end to end): the CLI's environment holds
  `TA_FOLDERS`, `[]`, beside the allow-list.
- `desktop/runner/device.test.ts`: a Claude Code run granted a project, a link, a gone folder,
  the workspace, a folder holding the data folder and the pinned Node's folder is told only the
  project; a withdrawal before a run tells it `[]`, and a grant after tells the next run.
- `owner/guards/starter.test.ts`: main's `AGENTS.md` names `$TA_FOLDERS` by the contract's name.

Each mutation was applied, run against its test, and restored:

| Mutation | Failed |
|---|---|
| `TA_FOLDERS` a `:`-joined list, not JSON (`engine.ts`) | the invocation's folder test (not JSON); the device's two folder tests |
| `TA_FOLDERS` never set (`engine.ts`) | the sandbox's end-to-end run test (the environment's names) |
| `AGENTS.md` names `$TA_FOLDER` | the starter guard's "tells the agent where the runner names the folders" |

## Untangle check

- Found: what a run's CLI is told of its folders had two halves, the argv (made in
  `invocation`) and the agent's knowing (made nowhere, so engine-dependent). Fixed: both from
  `invocation`'s one `folders`, so a change to which folders a run takes moves both.
- Found: `AGENTS.md` said two rules twice (the ask-first rule in How you work and in Trust; a
  scheduled run's answer in TinyAssets and in the `schedule` skill). Fixed: each said once.
- Found (review 6090): `AGENTS.md`'s "In a sandbox or on their computer ... clone, install and
  build only in `$TA_SCRATCH`" also bound an AI app on the owner's computer (Claude Code,
  Cursor), where `TA_SCRATCH` is never set. Fixed: it says "In a run, in a sandbox or on their
  computer", as the folders line does.
- Found and left: no device run sets `TA_SCRATCH` (only the sandbox's `scratchEnv`), so in a run
  on their computer the `scratch` skill says to tell the owner that scratch was missing. Where a
  device's scratch lives is its own design question: owed below.
- The diff adds no shim, alias, copy of a value (the starter guard reads the contract's name),
  one-caller parameter, test-only hook, optional binding or special case.
- Stated ceiling: the system's argument-and-environment size limit bounds how many folders one
  run takes, as for the argv already; the variable about doubles a grant's bytes there. Not a
  TinyAssets limit (Fact 15).

## Owed

- [x] A device run's scratch: where it clones, installs and builds, never synced or counted
  (the device's disk is the user's, `device-runner.md`), set as `TA_SCRATCH` as the sandbox's
  is, so `AGENTS.md`'s "In a run, in a sandbox or on their computer ... only in `$TA_SCRATCH`"
  holds in a run on their computer
  (`untangle/device-scratch`). Done: in the user's cache folder, set by `invocation` at both
  places (`device-scratch.md`), its clearing on a low disk owed there to
  `untangle/device-scratch-clear`.

## The research, in brief

- **The roads** (`runner/device.ts`, `run.ts`, `helped.ts`, `relay.ts`, `app/store.ts`): both
  meet in `DeviceRunner#launch`; `DeviceRun#runCli` takes `heldFolders`, then `runReach` and
  `invocation`, which builds the whole environment (`config.inherit`, `config.env`,
  `DECIDE_ENV`); `run.ts` adds `TMPDIR`. The sandbox calls `invocation` with `folders: []`.
- **Each engine's shell sees the CLI's environment**: Claude Code's Bash tool runs "in your
  environment" [CC1]; Codex's `shell_environment_policy` defaults to `inherit = All` with the
  default excludes off, and they would drop only `*KEY*`, `*SECRET*`, `*TOKEN*` [CX1]; Gemini CLI
  passes the environment whole unless redaction is enabled or `GITHUB_SHA` is set, and its
  redaction would drop only secret-shaped names [GM1]; pi's bash tool spawns with
  `{...process.env}` [PI1]. No engine shows the environment to the model unasked: the
  instructions name it.

## Sources (read 2026-12-13)

- [CC1] https://code.claude.com/docs/en/tools-reference ("What persists between commands")
- [CX1] https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/protocol/src/config_types.rs
  (`impl Default for ShellEnvironmentPolicy`) and `shell_environment.rs`
- [GM1] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/packages/core/src/services/environmentSanitization.ts
- [PI1] https://unpkg.com/@earendil-works/pi-coding-agent@1.6.0/dist/core/tools/bash.js and
  `dist/utils/shell.js`
