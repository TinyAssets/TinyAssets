# probe-mcp-leg as built (2026-12-13)

`untangle/probe-mcp-leg`, owed by `tasks.md` ("The pair check's capture server answers the
run's MCP door, so every pin proves its record's MCP leg") for founder answer 6, "Engines are
proven only in pieces" (`founder-answers.md`). Research first (Fact 14), then the build.

## 1. What the route probe proved before this lane (the research, as found)

- **The capture server already answers the MCP door.** #5950 (`sandbox-door-forwarder.md`)
  made it so: `probeRoute` (`sandbox/runner/probes.ts:324`) binds the forwarder's fixed port
  (`SANDBOX.doorsPort`, :353) and answers a path ending `/mcp` by `mcpReply` (:345), every
  other path by `reply(api, ...)`. `mcpReply` (`route.ts:135`) answers `initialize` and
  `tools/list` (one tool, `PROBE_TOOL`, :124, "the route probe never calls it"), takes a
  notification (202) and refuses a standing `GET` (405). `routeVerdict` (:81) requires the
  CLI's `tools/list` (`mcpListed`, :118), on the run's door's two paths (`urls.mcp` and
  `urls.mcp_bare`, probes.ts:561).
- **Every pin since shows it.** Run 47937474384 and the tag `sf3784618f138a34a`'s first pair
  (run 49052680945) record all 12 routes with `mcp: true`.
- **What no pin proved, before this lane, is a call.** The scripted model only ever answered
  text, so no CLI ever called the door's tool, and no pin showed a model's tool call reaching
  the door's `tools/call`, or the tool's answer reaching the model. That is the MCP leg the
  founder asked for, and pair run 49073124450 now shows it on all 12 routes (Owed, below).

How each record gives a run its door (`core/engine.ts:242`, `runServers`: the door as
`RUN_DOOR_SERVER`, `tinyassets`, at `urls.mcp`, or `urls.mcp_bare` where the record's template
sends the run secret as `x-ta-run`; the door's path is `/r/<run>/<secret>/mcp`, `runUrls`), and
how it names a server's tool (`decide.mcp`):

| Record | The door's entry | Tool name |
|---|---|---|
| claude-code | `{home}/run/mcp.json`, `--mcp-config ... --strict-mcp-config`, the secret as a header | `mcp__tinyassets__<tool>` |
| codex | `-c mcp_servers.tinyassets.url=...` | `mcp__tinyassets__<tool>` |
| gemini | the system settings' `mcpServers`, both allow-lists | `mcp_tinyassets_<tool>` |
| pi | `{home}/.pi/agent/mcp.json`, `exposure: direct` | `mcp__tinyassets__<tool>` |

## 2. Does each CLI call the door's tool when its model asks? Measured

The CLIs pinned in the records (from their locks), run on Linux outside any sandbox, on an
API key with the base URL and the door on loopback, as the record's invocation runs them. A
capture server stood in like the probe's: it answers MCP, `tools/call` included. It scripts
each API's model reply as a call to the tool by the name `decide.mcp` gives, then "OK". Each
CLI ran attended (the probe's start, `unattended: false`) and unattended (`unattended_argv`).
The model was the probe's for that route (`passed.json`).

| CLI | The tool in the model request | Attended | Unattended |
|---|---|---|---|
| Claude Code 2.1.309, `claude-fable-5-2` | not declared: deferred behind `ToolSearch`; a direct call by its name is taken | **denied** | **denied** |
| Codex 0.166.0, `gpt-6.1-sol` | not declared: code mode, reached only from `exec`'s JavaScript | **denied** | calls |
| Gemini 0.66.0, `gemini-4-neon` | `mcp_tinyassets_probe_ping` | calls | calls |
| pi 1.6.0, `claude-fable-5-2` and `qwen-3.8-27b` | `mcp__tinyassets__probe_ping` | calls | calls |

- **Claude Code, attended**: "Claude requested permissions to use mcp__tinyassets__probe_ping,
  but you haven't granted it yet" (`permission_denials`).
- **Claude Code, unattended**: auto mode is on for this model. Before the call it sends ten
  classifier requests, which the capture server cannot answer, then blocks the call. On
  `claude-sonnet-4-5`, auto mode is off (`permissionMode: default`) and the call is denied
  "no approval surface", as `device-confine.md` measured for Bash.
- **Claude Code with `--allowedTools=mcp__tinyassets`**: the door's `tools/call` arrives in
  both modes, with no classifier request. A PreToolUse deny (a `--settings` hook on
  `^mcp__tinyassets__.*$`) still holds over the allow rule: the call is in
  `permission_denials` ("owner rule says no") and no `tools/call` reaches the door. Two
  `--allowedTools=` flags add up.
- **Codex**: the request carries no `tools` key. Its tools are an `additional_tools` input
  item: `exec`, a free-form JavaScript tool, and built-in namespaces. `exec`'s own description
  says nested tools are on `tools`, "for example `await tools.mcp__ologs__get_profile(...)`".
  A direct `function_call` of `mcp__tinyassets__probe_ping` is "unsupported call".
- **Codex through `exec`, attended**: "MCP tool call requires approval, but approval policy is
  never". Unattended (`danger-full-access`), the call arrives.
- **Codex with the server entry's `default_tools_approval_mode = "approve"`**: the call
  arrives in both modes, for an `http` server and a `stdio` one. It is a per-server key
  (`mcp_servers.<name>.default_tools_approval_mode`), so it can be given to one server alone.
- **Codex's PreToolUse hook sees the call nested in `exec`**: with a hook in
  `/etc/codex/requirements.toml` on `^mcp__tinyassets__.*$` that refuses (exit 2), and approve
  on the door alone, an attended run's hook was handed the call and no `tools/call` reached
  the door. That hook was one the agent could not reach. A run's own hook is not like that
  (§3a).
- **Gemini and pi**: both called it in both modes. Gemini did so with or without the tool's
  annotations.

So two records' `mcp.trust` claims ("why the engine runs them with no prompt") were false.
Claude Code and Codex runs could list the door's tools but not call one: Claude Code never,
and Codex only when unattended. Every pin passed them anyway, because the probe stopped at
`tools/list`. That is answer 6, found.

## 3. The design chosen

- **The bar is the call, for all four.** Each CLI can call the tool once its record is right.
  So reaching `tools/list` is not the honest bar for any of them. Every route probe makes its
  CLI call the door's tool once. Its verdict requires the `tools/call` and the tool's answer
  in a later model request.
- **The model's call is data.** Its name comes from `decide.mcp`, through `toolName`
  (`contract/src/acts.ts`), which the hook's patterns now share. Where the CLI takes no direct
  call, the record's new `mcp.via` says what to call instead. For Codex that is `exec`, with
  JavaScript input carrying `{tool}`. The reply takes each API's wire form, in the existing
  table keyed by `api`: Anthropic `tool_use`, Responses `function_call` (or `custom_tool_call`
  for a `via`), Chat Completions `tool_calls`, and Google `functionCall`. An API with no
  free-form call refuses a `via` loudly. The probe code holds no engine branch.
- **One call per probe.** The capture server's `tools/call` answers a word made for each
  probe. The first model reply that can carry the call carries it, and no later one does. So a
  CLI that refuses the call still finishes its turn and fails the verdict, and never loops.
- **What the result says.** `mcp` names the deepest leg reached: `"listed"`, `"called"`,
  `"answered"`, or null. These are codes only: the result goes to a public Actions log.
- **The records are fixed here** (Fact 17), in data only:
  - Claude Code's `mcp.argv_each` adds `--allowedTools=mcp__{name}`, for every server of a
    run: the door, and the agent's own as its admission kept them, as Gemini and pi already
    run them. Its decide hook holds an owner's rule over each (§3a).
  - Codex's new `mcp.door` adds `default_tools_approval_mode = "approve"` to the run's own
    door alone. `door` is fixed text under keys that neither the `http` entry nor the
    `template`'s door entry sets (a template's value would win the merge). `entryOf`
    (`core/engine.ts`) adds it only to the server named `RUN_DOOR_SERVER`, the one
    `runServers` adds itself. The agent's own servers keep Codex's default: asked, so
    denied under `never` in an attended run, as before.
  - Each `trust` says why.
  - `check.ts`'s `NAME_ARG` takes fixed text before `{name}`.
- **Rejected:**
  - Finding the tool among a request's declared tools: Claude Code defers it and Codex nests
    it, so this means parsing each CLI's request.
  - An engine branch in the probe (Direction 2).
  - Turning off Claude Code's tool search or Codex's code mode for the probe: that changes
    what runs do.
  - Stopping at `tools/list` for Claude Code and Codex: that would hide the bug this found.
  - Approve on every Codex server, as first built: review found it let an attended run's
    agent servers run with nothing holding an owner's rule (§3a).
  - The door's keys in Codex's `template`: only a record that writes a file has one, and
    Codex gives its servers by `-c`.

## 3a. What holds an owner's rule over a server's tool

`ruleNotes` (`owner/src/actions.ts`) is main's honest note. It names an engine under
`not_enforced` when its decide hook is `alterable`, and adds `<engine>.fails_open` when the
hook lets a failed call through.

- **Codex: nothing.** Its `decide` record is `alterable`: the hook runs through the run
  user's login shell, which reads `~/.profile` and `$CODEX_HOME/.env`, files the agent writes.
  It also `fails: open`. So `ruleNotes` lists `codex` under `not_enforced` for every rule. The
  §2 measurement shows only that the hook sees a call nested in `exec`, not that an agent
  cannot change it. Approve therefore goes to the run's own door alone. The owner's own doors
  already govern its tools, server-side, whatever the engine.
- **Claude Code: its decide hook.** It is in `/etc/claude-code/managed-settings.json`, a root-owned
  file of the sandbox image (`decide.file`), with `allowManagedHooksOnly`. On a device the
  `--settings` decide hook holds `file_write`, and a reported `--managed-settings` policy tier adds
  `shell` (`decide.device`). A run whose owner's rules name tools, which count as every kind
  (`Actions.ruledKinds`, `device-hooks.md`), is taken at a device only where its reported tier
  covers the sign-in (`runs.ts` `carriedAt`, `served.ts` `placesAt`); there the `--settings` decide
  hook holds the deny, the tier closing the ways round it. Anywhere else it runs in the sandbox,
  where the managed hook holds. That one is an `http` hook with `onFailure: "block"`, and the record
  says `fails: closed` with no `alterable`. So `ruleNotes` holds a rule at `claude-code` with no
  `fails_open`. §2 measured that a PreToolUse deny wins over `--allowedTools=mcp__<server>`, from a
  `--settings` command hook; the managed `http` hook's deny was not measured against it. Both answer
  with the same PreToolUse decision, which is why the deny is taken to hold there too. So allowing
  every server's tools there takes no rule away, and it stays per server.

## 4. The pair run after the merge, and the pin

The image's tag hashes `image.py`, the E2B SDK's lock, the spec and every staged file, the engines'
install bundle and the locks among them (`template/image.ts` `tag`). None of them changes: the
install bundle does take `sources/src/schema.ts` (through `core/engine-env.ts` and
`sources/src/run-env.ts`), but what this PR changes there is an interface's two fields and their doc
comment, which esbuild erases (it keeps no comment but its file-path markers, and `build/bundle.mjs`
sets `legalComments: "none"`), so its bytes stay, and the tag does not move. The runner bundle
carries the records, and the probes bundle carries the probe, so both digests move. So the merged
pair took a pair check, run 49073124450, and #6066 records it in `passed.json`; the pin stays, as
the deploy's pair is `pairTag`'s from the tree (`template-pin.md`; Owed, below).

## Found while building

- An attended Claude Code run denies every approval-gated built-in tool, with no one to answer
  it: a writing Bash (`touch`) was denied, a read-only `echo` ran. That is not the MCP leg.
  It is owed below.

## Owed

- [x] ~~live: after merge, a `sandbox-template.yml` pair check on main (the coordinator
  dispatches it): the tag stays `sf3784618f138a34a`, every route probe passes (12/12) with
  `mcp: "answered"`, and each record's MCP leg is proven. Then the pin PR moves
  `passed.json` and the runner's pin to that run.~~ Run 49073124450 on main d0697b72f passed
  with the tag unchanged, 12 of 12 route probes `mcp: "answered"`, and `passed.json` is its
  artifact (`template-pin.md`, "The pair for the MCP leg"). There is no runner's pin to move:
  the deploy makes the pair from the tree (`pairTag`).
- [ ] untangle/attended-permissions: an attended run of Claude Code (default mode) denies the
  approval-gated built-in tools a run needs, such as a writing Bash (measured above). Codex
  with no full access is expected to do the same, unmeasured; and an attended Codex run also
  denies the tools of the agent's own MCP servers, which `codex.json`'s `mcp` keeps at
  Codex's default on purpose, though `trust` reads as why the engine runs them with no
  prompt. Research first: what an attended run's permission mode is for each engine, and how
  the decide hook holds the owner's rules there.
