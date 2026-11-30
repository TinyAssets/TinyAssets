# ruled-skills: research and design (2026-11-30)

`untangle/ruled-skills` is owed by `sandbox-bundled-skills.md` and subsumes
`untangle/device-skills` (#5893). A ruled Claude Code run loads none of the agent's own skills,
in the sandbox or at a device:
- The runner projects them into the agent folder's `.claude/skills`, which is a project source.
- A ruled run loads no project source: the sandbox passes `--setting-sources user`, and a
  device passes `--setting-sources=`.

This file is the research (Fact 14) and the design chosen from it. The build follows.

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

## The design

1. **Record data, no provider name in code.** Claude Code's `definition.skills` gains `plugin`:
   - `dir`: `{system}/skills-plugin`, the run's own folder;
   - `argv`: `["--plugin-dir", "{dir}"]`;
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
   - A key is read unquoted or quoted, with surrounding spaces dropped, matched
     case-sensitively.
   - A frontmatter with a top-level key in `refuses`, or one the parser can't read, refuses the
     run (`skill_refused`, naming the skill). That covers flow mappings at the top, complex
     keys, anchors, aliases, merge keys, tags, and escapes inside a key.

   Loud, never a silent drop (Fact 8). Every other key stays.
4. **The typed route** is #5895's prompt pad, unchanged: a prompt starting `/` reaches the CLI
   as text.
5. **Proof:**
   - The policy probe gains the device's trials: an agent skill from the plugin folder is
     callable; its `hooks:` would run (the control); refusal keeps that skill from the folder;
     and nothing but `skills/` loads.
   - The root tier runs the sandbox's own case, as the layout's run user (`asUser`), not root:
     the plugin folder in a root-owned `{system}`, which the run user can't write, and the
     agent's skill callable under the managed template.
   - `managed.test.ts`'s comment is corrected to the user it runs as.

## Owed

The build of the design above, with a mutation for each part, stays on
`sandbox-bundled-skills.md`'s open line (`untangle/ruled-skills`). Once it lands, it ticks that
line and #5893's `untangle/device-skills` line, which this lane subsumes.

## Sources

- The pinned binary: `@anthropic-ai/claude-code-linux-x64@2.1.309`
  (https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.309), read and
  probed 2026-11-30 (`SG`, the skill loader's sources, `--plugin-dir`).
