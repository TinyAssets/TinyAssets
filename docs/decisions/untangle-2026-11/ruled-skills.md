# The agent's definition reaches Claude Code by argv, never through project sources (2026-11-30)

`untangle/ruled-skills` is owed by `sandbox-bundled-skills.md` and subsumes
`untangle/device-skills` (#5893). A ruled Claude Code run loads none of the agent's
definition, in the sandbox or at a device: neither its skills nor its `AGENTS.md` (§7). The
runner puts both where a project source reads them: the skills in the agent folder's
`.claude/skills`, and `AGENTS.md` in the cwd as project memory. A ruled run loads no project
source: the sandbox passes `--setting-sources user`, and a device passes `--setting-sources=`.

So the definition reaches Claude Code by argv on every run, ruled or not (the coordinator's
call): one path, one set of names, never loaded twice. The skills go by `--plugin-dir`, and
`AGENTS.md` by `--append-system-prompt-file`, with every run's sources narrowed alike. Both are
built (the designs below and after §9).

This file is the research (Fact 14) and the design chosen from it.

Every probe ran the pinned 2.1.309 (linux-x64) against the policy probe's fake Messages API
and decide door, with the record's decide template in `--settings`, under two argvs:
- **device:** the record's device argv and tier;
- **sandbox-like:** `--setting-sources user`. Where noted, it also had the sandbox's managed
  locks in the parent tier.

The skill route was the model's `Skill` call (with `--allowedTools=Skill`, so an unattended
run's permission step didn't stand in the way), or a typed `/<skill>`.

## Research (Fact 14)

### 1. Where a skill can load from under a ruled argv

| Folder | device | sandbox-like |
|---|---|---|
| the agent folder's `.claude/skills` (project) | not loaded ("Unknown skill") | not loaded |
| `--add-dir=<dir>`'s `.claude/skills` | not loaded | not loaded |
| `{config}/skills` (user) | not loaded (no user source) | loaded |
| `--plugin-dir <dir>`'s `skills/` | loaded, as `<plugin>:<skill>` | loaded, as `<plugin>:<skill>` |

A bare `--add-dir <dir>` is variadic. It swallows the prompt, and the CLI exits 1.

`--plugin-dir` is argv, which only the runner writes. It is the one folder that loads in both
places. The bundled-skill kill switch (`disableBundledSkills`) leaves plugin skills alone: a
plain plugin skill still launches under it.

### 2. A plugin skill's frontmatter keys

The trial skill's body asks the model to run `touch` with Bash, and the owner's rule denies
Bash. Each key was tried under both argvs:

| Key | What followed |
|---|---|
| `allowed-tools: Bash(touch:*)` | the decide hook was asked, its deny held, nothing ran |
| `context: fork` | the forked run asked the decide hook too, and its deny held |
| `context: fork`, `agent: general-purpose` | the same |
| `model: claude-haiku-4-5` | the skill launched, the requests stayed on the run's model, and the decide hook was asked |
| `hooks:` | **its hooks ran**, by the model's call and by a typed `/<skill>` |

So `allowed-tools`, `context`, `agent` and `model` neither skip nor outrank the decide hook.
They stay.

`allowed-tools` and `context: fork` do make the `Skill` call itself ask permission. An
unattended run has no one to answer (`--permission-prompts none`), so the call is denied.
That costs function, not safety, and the record's permission mode governs it.

`hooks:` is what matters. Every spelling the CLI's YAML parse reads as the key `hooks` ran:
`hooks:`, `"hooks":`, `'hooks':` and `hooks :`. Case matters: `Hooks:` and `HOOKS:` did
nothing.
- In the real sandbox, the managed `allowManagedHooksOnly` stops them. In the sandbox-like run
  with the managed locks in the parent tier, a typed skill's hook didn't run.
- A device has no such lock, since it would drop our own decide hook
  (`device-managed-settings.md` §8). So at a device these hooks would run commands no rule
  sees.

### 3. What else in a plugin folder loads

These were tried inside a projected skill's own folder (`skills/<name>/…`), and, as the
control, at the plugin's root:
- `hooks/hooks.json`;
- `.mcp.json`;
- `agents/*.md` with frontmatter hooks;
- `commands/*.md` with an inline command;
- a nested `.claude-plugin/plugin.json` naming hooks.

| Where | What loaded |
|---|---|
| inside a skill's folder | nothing: no hook ran, no MCP server, agent or command was listed |
| at the plugin's root (control) | the hooks ran, the MCP server started, the command was listed |

So a plugin folder the runner writes, holding only its own `plugin.json` (no `hooks`, `mcp`
or other component) and `skills/`, loads nothing but those skills.

### 4. Mid-run changes

A skill added to the plugin folder mid-run, and an existing skill given frontmatter hooks
mid-run, didn't take effect. Neither hook ran, and the existing skill launched as it stood at
the start. So the CLI doesn't read the folder again mid-run.

The folder can't be changed by the agent anyway:
- In the sandbox, a run's `{system}` folder is `/etc/ta/runs/<run>`: root's, `0750`, group the
  run user's, with files `0640`. The run user can read it and can't write it.
- At a device, `{system}` is fenced: a change stops the run.

### 5. An admin's `disableSideloadFlags`

The binary reads it from the policy tier alone: `SG()` is
`pe("policySettings")?.disableSideloadFlags === true`. It rejects `--plugin-dir`, and
`--mcp-config` too, at startup. So it comes only from an admin source:
- **At a device**, an admin source already sets the tier aside (`device-managed-settings.md`
  §9). A run there fails at its start: today already, on `--mcp-config`. That is loud, not
  open.
- **In the sandbox**, the admin source is our own managed file, which doesn't set it.

### 6. Other engines

- **Codex** (`.agents/skills`) and **Gemini** (`.agents/skills`) read their skills from the
  agent folder, and their ruled runs narrow no setting source: codex's decide placement
  carries no argv. So they keep their own loading.
- **pi** takes each skill by argv (`--skill`).

Only Claude Code's record needs the plugin.

## The design: the skills (built)

0. **One path for every run, ruled or not.** The plugin is every Claude Code run's path to the
   agent's skills, so the model sees one set of names (`<agent>:<skill>`; a bare `<skill>` also
   resolves, probed, so the starter's wording, "follow the `onboarding` skill", stands) and no
   run loads a skill twice. Nothing a project source loads is something an unruled run needs
   (§9).
1. **Record data, no provider name in code.** Claude Code's `definition.skills` gains `plugin`:
   - `dir`: `{system}/skills-plugin`, the run's own folder;
   - `argv`: `["--plugin-dir", "{system}/skills-plugin"]`;
   - `name`: `{agent}`, the plugin's name and so the skills' namespace;
   - `refuses`: `["hooks"]`, the top-level frontmatter keys a projected skill may not hold;
   - with its citation.

   Its `paths` empties, so `.claude/skills` is no longer projected. Engines without `plugin`
   keep `paths` or `argv_each`.
2. **One projection path** in the shared core, used by the sandbox and the device runner alike.
   It runs at each start (a resume's and a recovery's too), as the runner's user, into
   `{system}`:
   - each of the agent's skills (`skillsOf`) is copied, never linked, into `skills/<name>/`:
     regular files and folders only, with no link or special file followed;
   - the runner writes `.claude-plugin/plugin.json` itself, with `name` and `version` alone;
   - nothing else is written there;
   - the copy is a snapshot, so a change to the agent's folder mid-run never reaches it (§4).
3. **Refusal at projection, only for what the probe showed matters.** A skill's `SKILL.md`
   frontmatter is read by a strict, minimal parser:
   - The parser takes top-level `key: value` lines and their indented blocks.
   - A key is read only plain (unquoted), with the spaces before its colon dropped, matched
     case-sensitively. A quoted top-level key, which a skill's frontmatter has no need for, is
     refused, not read (review round 2): the CLI merges a quoted `<<` as it does a plain one
     (probed), so a quoted key's spelling is never a reading to chase.
   - A frontmatter with a top-level key in `refuses`, or one the parser can't read, refuses the
     run (`skill_refused`, naming the skill's `SKILL.md`). That covers quoted keys, merge keys
     (`<<`, plain or quoted), flow mappings at the top, complex keys, anchors, aliases and tags.
   - It fails closed on structure (review round 1). The CLI splits frontmatter with
     `^---\s*\n([\s\S]*?)---`, closing at the first `---` anywhere, so its block is never
     longer than the reader's, and parses it with `Bun.YAML.parse`, retrying with leading tabs
     made spaces if that fails. Each YAML feature that could put a key at the root, and how the
     reader takes it:

     | Feature | The CLI (2.1.309) | The reader |
     |---|---|---|
     | the root mapping indented, by spaces or a tab | reads its `hooks` and runs them (probed) | refused: an indented line before the first key |
     | a key after a lone CR | reads it as a key and runs its hooks (probed) | breaks the line there, reads the key |
     | a key after a NEL, LS or PS (YAML 1.1 breaks) | not probed | refused |
     | a `...` document end, a key after it | runs no hook (probed) | refused |
     | `---` with text after it, opening or inside | opening: no frontmatter; inside: closes there | refused |
     | a `%YAML` or `%TAG` directive | closes at the `---` a directive needs | refused |
     | an explicit `? ` key, a flow mapping or sequence at the root | YAML reads it at the root | refused |
     | CRLF, a byte-order mark | the CLI strips the mark; YAML reads CRLF as a break | read |
     | a merge key whose value holds `hooks`: plain `<<`, quoted `"<<"`, or `'<<'` naming an anchored map | merges it into the root and runs its hooks, every spelling (probed) | refused |
     | a quoted key (`"hooks"`, `'hooks'`, `"name"`) | reads it as the plain key | refused |
     | `hooks` under another key (`metadata:`), the merge rows' control | runs no hook (probed) | kept |

     The probe's hooks controls show the CLI's own reading of the rows marked probed
     (`pluginTrial`), and `plugin.test.ts` the reader's of every row.

   Loud, never a silent drop (Fact 8). Every other key stays. The owner is told through the
   run-refused notice which skill and why. The skill is named only when the owner's own files
   hold that `SKILL.md` in a folder the agent's skill union reads, so the notice never repeats
   a sandbox's text. The app says the code in words.
4. **The typed route** is #5895's prompt pad, unchanged: a prompt starting `/` reaches the CLI
   as text.
5. **Proof:**
   - The policy probe gains the device's trials: an agent skill from the plugin folder is
     callable; its `hooks:` would run (the control); refusal keeps that skill from the folder;
     and nothing but `skills/` loads.
   - The root tier runs the sandbox's own case, as the layout's run user (`asUser`), not root:
     the plugin folder in a root-owned `{system}`, which the run user can't write, and the
     agent's skill callable under the managed template. `managed.test.ts` runs as that user
     now, and its comment says so.

## Research, the instructions (Fact 14)

### 7. `AGENTS.md` doesn't load under a ruled argv

A marker in the cwd's `AGENTS.md` reached the model's requests under default sources. It did
not under the device's argv, nor under `--setting-sources user`. Claude Code reads
`AGENTS.md` as project memory. This answers `agent-definition.md`'s live line B1: it doesn't
load.

### 8. `--append-system-prompt-file`

| What | Default sources (project memory) | `--append-system-prompt-file` |
|---|---|---|
| where the text lands | the messages, as context | the system prompt |
| 60 KB, 600 KB, 3 MB, a marker at each end | whole | whole |
| an `@extra.md` import inside it | resolved: the imported text loads | not resolved: the line stays literal |
| a nested `sub/AGENTS.md` | not loaded | not loaded |
| a nested `sub/CLAUDE.md`, once a file in `sub/` is read | loaded | not loaded |

- **Weight.** The system prompt is where a run's own instructions sit. The fake API can't show
  a real model following them, so the weight is argued, not measured. The probe shows the text
  arrives whole, in the system prompt.
- **Size.** The CLI caps nothing: 3 MB went whole (the table above). The binding limit is the
  model's context window, so the design caps the record's `max_bytes` at 1 MiB, cited (the
  instructions' design, below).
- **`@` imports.** No shipped agent file uses one. The argv path leaves them literal, which is
  the safer reading: an import is a file read the definition doesn't name.
- **Nested files.** A nested `CLAUDE.md` is already refused by the shadowing check, in the cwd
  or an ancestor. One deeper in the tree loads only with project memory, which narrowing ends.

### 9. What each argv loads from the project, and what an unruled run would lose

The probe planted markers in the project's own files:
- `CLAUDE.md`, `CLAUDE.local.md` and `.claude/rules/probe.md`;
- `.claude/agents/`, `.claude/commands/`, `.claude/skills/` and `.claude/output-styles/`;
- `.claude/settings.json` and `.claude/settings.local.json`, each with a `SessionStart` hook
  (the local one also selecting the output style);
- `.mcp.json`, with a server.

| Argv | What loaded |
|---|---|
| project and local sources | all of them: both hooks ran, the MCP server started, and every marker reached the model |
| a device's narrowed sources | none |
| the sandbox's narrowed sources | none |

The policy probe re-proves this table at every pin (`sourcesTrial`), with each place's sources
taken from the record. `AGENTS.md` is not in it: the CLI reads it only where no `CLAUDE.md` is,
so the instructions trials carry it (`memory`, `cwd`).

Every one of these is either refused already at a run's start (`definition.native.refuses`,
`instructions.shadowed_by`) or passed by argv: `--settings`, `--mcp-config`, the agent's hooks,
and now the plugin and the instructions. So an unruled run narrowed the same way loses nothing
the definition carries.

### The design: the instructions (built, the coordinator's approval)

- **Every Claude Code run narrows its sources the way its place does**, ruled or not, as record
  data (`definition.native.sources`): `--setting-sources user` in the sandbox, whose user file
  is root's, and `--setting-sources=` at a device. A device's narrowing also hands the user
  file's one pin (`cleanupPeriodDays`) by `--settings {home}/.claude/settings.json`. A hooked
  run's inline settings come later in its argv, and the CLI takes the last `--settings` whole,
  so the hooked run's own settings stand. Probed: a `SessionStart` hook planted in the user
  file runs under the sources' argv alone (the control), and not once the hooked run's inline
  settings follow, even without the switches that stop a user's hook by themselves. The device placements no longer carry the
  narrowing, and the sandbox's decide hook no argv.
- **`AGENTS.md` goes by `--append-system-prompt-file`** (`definition.instructions.argv`,
  `{instructions}` its path in the agent's folder), verbatim, never with an import resolved.
  An agent with no such file is handed none. Its shadowing check stays as it is.
- **Where it lands**, probed: the policy probe's fake model answers with a word only when its
  system prompt names it (`answerOf`), so the trials show where the CLI puts the text, not how
  a real model weighs it (that stays argued, §8). Handed by the record's argv, the agent's
  `AGENTS.md` lands in the system prompt. The same file in the cwd but not handed (the
  control) lands nowhere under narrowed sources. With sources loaded (the second control), the
  CLI reads it as project memory, and it lands in the messages, not the system prompt.
- **Size:**
  - The CLI caps nothing: 3 MB went whole.
  - The binding limit is the model's context window: 1M tokens on every current Claude
    model, "roughly ... 2.5M Unicode characters" (models overview). The Messages API's own
    request cap, 128 MB, is far above it.
  - So `max_bytes` drops from 4 MiB to 1 MiB, cited in the record's `instructions.limit`: a
    byte a character at most, under the window with room for the run's own turns.
  - Above it, a run is refused loudly (`instructions_too_large`), and the app's words name
    the limit as the record's, under the engine's or its model's own.
- **Owners are told plainly.** The starter's `index.md` says a run reads the agent's
  `AGENTS.md` only, as written, with no `@` import followed and no other `AGENTS.md` or
  `CLAUDE.md` read. No shipped agent file uses an import or relies on a nested file: the one
  `@` in the starter is a SQL parameter in a reference.
- **B1:** `agent-definition.md`'s B1 line is ticked with this answer, with a sentence after it.

## Owed

Both parts are built here. They tick `sandbox-bundled-skills.md`'s `untangle/ruled-skills` line
and `agent-definition.md`'s B1. #5893's `untangle/device-skills` line, which this lane
subsumes, is ticked when #5893 rebases on it: that line isn't on main yet.

## Sources

- The pinned binary: `@anthropic-ai/claude-code-linux-x64@2.1.309`
  (https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.309), read and
  probed 2026-11-30 (`SG`, the skill loader's sources, `--plugin-dir`).
