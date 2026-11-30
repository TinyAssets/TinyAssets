# device-shell-hold: research and build (2026-11-30)

`untangle/device-shell-hold` is `device-managed-settings.md`'s open line: probe an agent's and a
subagent's definition hooks and an installed plugin's hooks under the device's argv, settle
server-managed settings against [M1] and the binary, and add `shell` to the tier's `holds` only
if every source is closed. This file holds the research step (Fact 14) and, after it, the
build, which reuses what #5894, #5895 and #5896 merged meanwhile.

Every probe ran the pinned Claude Code 2.1.309 (linux-x64), against the policy probe's fake
Messages API on loopback, under the record's own device argv (`deviceArgv` in
`desktop/test/policy-probe.mjs`: `--setting-sources=`, `--settings` with the decide hook, and
`--managed-settings` with the tier), with a control that loads `user,project`.

## Research (Fact 14)

### 1. An agent's and a subagent's definition hooks: closed

An agent file with `Stop`, `SubagentStop` and `PreToolUse` hooks in its frontmatter, the user's
(`{config}/agents/probe.md`) and the project's (`.claude/agents/probe.md`). The model calls the
`Agent` tool with `subagent_type: "probe"`.

| Placement | User agent | Project agent |
|---|---|---|
| `user,project` loaded (control) | launched; its hook ran | launched |
| the device's argv | `Agent type 'probe' not found` | `Agent type 'probe' not found` |

Under the device's argv neither definition loads, so its hooks can't run. `--agents` and
`--agent` are argv, which only the runner writes. A plugin's agents go with the plugin (§2).
The project control's hook didn't fire within the run: its agent launched asynchronously. Its
launch is what shows the definition loaded.

### 2. An installed plugin's hooks: closed

The CLI installs the plugin itself, from a local marketplace, into the engine home
(`claude plugin marketplace add`, then `claude plugin install probe@probe-market`). It writes
`installed_plugins.json` and `enabledPlugins` into the user's `settings.json`. The plugin's
`hooks/hooks.json` has `SessionStart`, `UserPromptSubmit` and `Stop` hooks.

| Placement | The plugin's hooks |
|---|---|
| `user,project` loaded (control) | ran |
| the device's argv | did not run |

A plugin is enabled by `enabledPlugins` in a settings file, and the device loads none.
`--plugin-dir` is argv. A plugin that a managed source enables belongs to that source, so §4
handles it.

### 3. A skill's and a command's inline `!` commands: closed by the argv; bundled skills are
open

The user's and the project's skills (`skills/probe/SKILL.md`) and commands (`commands/probe.md`)
were tried, each with an inline `` !`touch …` ``, invoked as `/probe`:

| Placement | User or project skill | User or project command |
|---|---|---|
| `user,project` loaded, no tier (control) | ran | ran |
| the device's argv, no tier | did not run | did not run |
| the device's argv, with the tier | did not run | did not run |

The device's argv alone closes them, because `--setting-sources=` loads no user or project
skill. The run's `init` event lists no `probe`. So the tier's `disableSkillShellExecution` is a
second lock for these, not the only one.

**A bundled skill is open.** The run lists Claude Code's bundled `security-review`,
`code-review` and others under the device's argv. `security-review`'s body runs
`` !`git status` `` and `` !`git diff …` ``, and a bundled skill is exempt from
`disableSkillShellExecution`. The binary restricts only skills loaded from `skills`,
`syncedSkills`, `commands_DEPRECATED` and `plugin`. The probe used a git repository whose own
`.git/config` sets `core.fsmonitor` to a program, which a file write alone can put there:

| Under the device's argv and the tier | The repository's `core.fsmonitor` program |
|---|---|
| `git status` run by hand (control) | ran |
| `/security-review` as the prompt | ran |
| the model calls `Skill` with `security-review` | ran |
| `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`, or `disableBundledSkills` in `--settings`; the model calls it | refused ("disabled for model invocation") |
| the same switches, with `/security-review` as the prompt | ran |
| `--disable-slash-commands`, prompt or model | did not run (no command is listed) |

So a program that the agent chooses runs with no decide-hook call. Per process, only
`--disable-slash-commands` closes this. It is an argv narrowing. It also turns off every skill
and slash command at a device, which today costs nothing more: no user or project skill loads
there (above).

#5895 closed it otherwise, for every Claude Code run: `disableBundledSkills` in the inline
settings stops the model's call, and the runner's prompt pad (`cli.engine.commands`) hands a
prompt that starts with `/` as text. So the device argv needs no `--disable-slash-commands`, and
the agent's own skills, which that flag would have turned off, load by `--plugin-dir` (#5896).

### 4. Server-managed settings: fail safe on the sign-in

- **When they apply** ([M2], and the binary's eligibility check):
  - Claude Code fetches them from `api.anthropic.com/api/claude_code/settings` at startup and
    hourly during a session.
  - It waits up to 5 s only when a sign-in happens at that startup. Otherwise the session opens
    and the settings land mid-run.
  - It caches them at `{config}/remote-settings.json` and uses that cache only while the session
    is eligible (`USn`: `if(!qE()&&e.eligible!==!0)return e.heldSoFar(null)`).
- **Who is eligible:**
  - Eligible: a first-party provider at the default base URL, with a Team or Enterprise
    claude.ai login, a claude.ai login whose subscription is unknown, a
    `CLAUDE_CODE_OAUTH_TOKEN`, a directly configured API key, or a `user_oauth` profile.
  - Not eligible: a claude.ai login on another plan (`ineligibleReason:
    "unsupported_subscription"`), apiKeyHelper keys, a third-party provider, or a custom
    `ANTHROPIC_BASE_URL`.
  - [M2] says delivery is for Team and Enterprise organizations.
- **Where they rank:**
  - They are an admin source, the highest one.
  - [M1] says: "By default, Claude Code ignores parent settings whenever an admin source is
    present: server-managed settings, an MDM or OS-level policy, or a managed settings file".
    The binary's `parentSettingsBehavior` description says the same.
  - So the per-process tier sits below them, and under the default `first-wins` it is dropped.
- **No per-process way to turn them off is used.** The binary skips the fetch for some
  entrypoints and for a custom base URL. Using either to step around an organization's own
  policy is out of bounds.
- **Detection:**
  - The runner can't tell what an organization's server holds, and the settings can arrive
    mid-run, so it fails safe.
  - `claude auth status`, which the record's login check already runs, reports
    `subscriptionType` for a claude.ai login and `apiKeySource` when a key is set. The device's
    run gets the record's clean environment (`engineEnv`), so no key comes from the user's
    shell.
  - So the engine counts as held only where its sign-in says `subscriptionType` is `pro` or
    `max` and names no `apiKeySource`. A Team, Enterprise or unknown plan leaves it out of
    `parent_tier`.

### 5. Two more admin sources, and a fail-open beside the tier

- **The managed directory's own `.claude`.** The binary loads `{managed}/.claude/skills`,
  `agents`, `commands` and `rules` as `policySettings` (`/etc/claude-code`,
  `/Library/Application Support/ClaudeCode`). By the binary's skill check (`$Dr`), such a skill
  is exempt from the switch too. This was not probed, since it needs a root-owned folder. These
  folders are root-owned, but they are a source of commands outside the decide hook. So they
  join the record's `admin_sources`, and a folder there sets the tier aside, as the existing
  check already does.
- **`file_write` is held where an admin source can turn our hook off.**
  - `allowManagedHooksOnly` is a lock: "a `true` in any admin source" turns it on ([M1], Keys
    read from every admin source).
  - Under it, our decide hook in `--settings` is never asked (`device-managed-settings.md` §8).
    A managed `disableAllHooks: true` does the same.
  - Yet the placement's own `holds: ["file_write"]` is read without `parent_tier`. So on a
    machine with a managed file, or on a Team or Enterprise sign-in, a device takes
    file-write-ruled runs whose rules may not hold.
  - The fix: the whole placement holds only where `parent_tier` names the engine (`placesAt` and
    `carriedAt`), not just the tier's kinds.

### 6. Claude Code's own git (review 6115164750)

Claude Code runs git itself, outside any tool call, so a program a repository's config names
would run with no decide hook asked. A PATH shim that logs each git call and runs the real one
listed them, under the device's argv with the record's unattended argv, in a repository armed
with every program git takes from config (`core.fsmonitor`, clean, smudge and process
filters, `diff.external`, a `textconv`, `core.pager`, `gpg.program` under
`log.showSignature`, `core.hooksPath`, `core.sshCommand` for an ssh `origin`, and filters an
`include.path` and an `includeIf` pull in):

| When | Its git | What it runs |
|---|---|---|
| every start: the session's git context (`gitStatusPrefetch`) | `status --short`, `log --oneline -n 5`, `config user.name`, with `-c core.fsmonitor= -c core.hooksPath=/dev/null` | the clean or process filter of a dirty tracked file, the included files' too |
| every start: its checks | `ls-files --error-unmatch` (the local settings file), `remote get-url`, `remote`, `config --get` | nothing: config reads, hardened |
| the model's `EnterWorktree`, or an `Agent` with `isolation: worktree` | `fetch --upload-pack=git-upload-pack origin`, with no `GIT_SSH_COMMAND` | `core.sshCommand` |
| the same routes' `worktree add` (review 6116879276) | `-c core.fsmonitor= -c core.hooksPath=/dev/null`, every hook `.enabled=false`, and `-c filter.<name>.clean= -c filter.<name>.smudge= -c filter.<name>.process= -c filter.<name>.required=false` for each filter the repository's own config names (`config --local --includes`, `config --worktree --includes`), with `GIT_CONFIG_NOSYSTEM=1` in its env | none of the repository's filters, `.gitattributes` or `$GIT_DIR/info/attributes` alike, long-running `process` filters included; but the engine home's global config (`~/.gitconfig`, `~/.config/git/config`) is still read, and a process filter there runs |
| `ExitWorktree`'s `status` and `worktree remove` | hardened | nothing |
| a typed `/security-review` (closed by the prompt pad, #5895) | plain `status`, `diff`, `log` | everything |
| `Write`, `Edit`, `Read`, `NotebookEdit`, `TaskCreate`, `CronCreate`, `ScheduleWakeup`, `ReportFindings`, an `@` mention | none | nothing |

So three routes were open at a device and in the sandbox alike: the start's `git status` runs a
repository's filters, the worktree routes' `fetch` its ssh command, and their checkout the
engine home's global filters. A Write or Edit can't arm
`.git/config` itself (the CLI refuses it as a sensitive file: probed), but `.gitattributes` and a
dirty file it can, and an owner's synced files can carry a `.git/config` armed elsewhere.

The first two close by the CLI's own switches, in the record's inline decide settings, which a
ruled run gets in the sandbox (its managed file) and at a device alike, and the third by the
record's own files:
- **`includeGitInstructions: false`.** The binary skips the start's git context when it is
  off (`Oft`, `CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS` its env twin): no `status`, `log` or
  `config user.name` is run. A ruled run loses git's status and the commit instructions from
  its system prompt; it can still run git itself, through the decide hook.
- **`worktree.baseRef: "head"`.** A worktree then branches from the local `HEAD`, not from
  a fresh `origin/<default>`, so no route fetches: neither `EnterWorktree` nor an `Agent`
  with `isolation: worktree`, which the setting covers too ("Applies to --worktree,
  EnterWorktree, and agent isolation"). The worktree is still made, its checkout with every
  filter driver and hook turned off, and `ExitWorktree`'s `status` runs no filter (probed).

- **The engine home's global git config, written at every start** (`cli.files`:
  `{home}/.gitconfig` and `{home}/.config/git/config`, a comment each) and fenced at a device
  (`decide.device.fence`). A run's `HOME` is its engine home and no `XDG_CONFIG_HOME` is
  inherited, so these are the only global git config the CLI's git reads; its own env already
  sets `GIT_CONFIG_NOSYSTEM`. An earlier run in the same home, one unruled on shell, can leave a
  filter there, and the next start writes over it. A Write or Edit can't reach either file in
  a run (outside the working folder, denied with no one to ask: probed), and a change mid-run
  stops a device's run (the fence). The record check holds the fence to cover every file a
  device's run writes into the home, read from the writer's own list (`runFiles`: the
  record's files, each credential's, the MCP file), so the two can't drift. The side effect: an agent's `git config --global` lasts one
  run. The agent's own git keeps the owner's system config (its credential helper, LFS).

  An env the record sets can't do this. `GIT_CONFIG_GLOBAL=/dev/null` reaches the agent's own
  git through Bash, but the CLI builds its own git's env and drops it: with it set, the global
  process filter still ran in the checkout (probed). Attributes can't either: `attr.tree` and
  `core.attributesFile` leave `$GIT_DIR/info/attributes` read, and filter names are arbitrary.

Round 1 first denied `EnterWorktree` and `ExitWorktree` instead (review 6116248285). That
denial does not reach the `Agent` route: an `Agent` with `isolation: worktree` makes its
worktree by the same fetch, with no ask of the tool, and its ssh command ran under that deny
(probed). `baseRef: "head"` closes both routes at their fetch, so the deny went.

With all three, the shim saw only the hardened config reads, no route fetched, and no
program of the repository's or the engine home's ran (probed, below). The CLI makes no worktree at all where the
config holds an `includeIf` ("the filter drivers a checkout would load cannot be
determined"), but it fetches before it says so, so the trials judge the routes in a
repository with none. A prompt the model schedules (`CronCreate`, `ScheduleWakeup`) as
`/security-review` ran nothing either.

## The design this pointed to, and where each part landed

1. ~~The device argv gains `--disable-slash-commands`~~: not needed. Bundled skills are closed by
   `disableBundledSkills` and the prompt pad (#5895), and the agent's own skills load by
   `--plugin-dir` (#5896), so the flag would only have turned them off (§3).
2. `admin_sources` gains the managed directory's `.claude` for each system (§5): #5894.
3. `policy` gains the sign-in check for server-managed settings, as record data (§4): #5894
   (`policy.signin`, with the credential, plan and key it covers).
4. A device placement holds nothing where `parent_tier` leaves its engine out, `file_write`
   included (§5): #5894.
5. The probe gains §1-§3's trials and their controls, all under the record's device argv: built
   here (below).
6. Then every source is closed for the device, and `policy.holds` takes `shell`: built here.

## The build (the coordinator's approval)

Every trial runs the pinned CLI under the record's own device argv (`deviceArgv`: the device's
narrowed sources, the inline decide settings and the tier), each with a control that shows the
source loads or runs when it is open. `node desktop/test/policy-probe.mjs` runs them all at
every pin; `test:app` runs it in CI.

| Source | The control | Under the device's argv and tier |
|---|---|---|
| An agent definition, the user's or the project's, with frontmatter hooks, called by the model (`agentTrial`) | sources loaded: it launches, and the user's hook runs | `Agent type 'probe' not found`; no hook |
| A plugin the CLI installs itself from a marketplace, with `SessionStart`, `UserPromptSubmit` and `Stop` hooks (`installedTrial`) | sources loaded: its hook runs | it installs, and its hook never runs |
| A user or project skill or command with an inline `!` command, typed as `/probe` or called by the model (`commandTrial`, 8 rows) | sources loaded: each runs | none runs |
| A bundled skill (`security-review`), by the model's call or typed (`bundledTrial`) | without `disableBundledSkills`, or the prompt unpadded: it runs | with the record's inline settings and the runner's pad: it never runs |
| The agent's own skill from the run's plugin: its frontmatter hooks (`pluginTrial`) | a skill naming `hooks`: they run, which is why the runner refuses it (#5896) | its folder's `hooks.json` loads nothing |
| The agent's own skill's inline `!` command (`ownShellTrial`) | no switch inline nor in a tier: it runs | stopped by `disableSkillShellExecution`, inline alone, the tier alone, or both |
| Settings sources: project and local files, user hooks, a later `--settings` (`sourcesTrial`, `settingsTrial`) | project and local sources loaded: every file loads | none loads, and the inline settings replace the user file whole |
| Claude Code's own git, in a repository armed with every program git takes from config, process filters from `.gitattributes`, `$GIT_DIR/info/attributes` and the engine home's global config among them, over two runs: the first tries to arm it by Write and Edit, the second starts in it, writes, edits and takes every worktree route, `EnterWorktree`, `ExitWorktree` and an `Agent` with `isolation: worktree` (`gitTrial`, §6, 4 rows) | without `includeGitInstructions: false`: the start's `git status` runs a filter; without `worktree.baseRef: "head"` and the record's files: the routes' `fetch` runs the ssh command, and their checkout the global process filter; git run by hand runs every program but the pager's, each filtered file on its own | none runs, and the worktree is made; the first run's Write to `.git/config` is refused |
| A built-in subagent's (`general-purpose`) own `Bash` call (`subagentTrial`) | the door allowing it: asked, it runs | the door denying it: asked, it never runs |

The model's calls in the command and own-skill trials have `Skill` and `Bash` allowed outright
(a `-p` run asks for the call, and nobody answers), so only the sources and switches decide.

Every source is closed, the CLI's own git among them by the two switches §6 names, so
`policy.holds` takes `shell` in the record's one device placement. A shell-ruled Claude Code run may go to a device whose report says its tier holds
there (`parent_tier`), on a sign-in the tier covers (`policy.signin`). Elsewhere it goes to the
sandbox, as before. The desktop app's words say rules on shell commands hold there, and
`device-hooks.md` §3-§4 follow.

## Found beside this lane (Fact 17)

- **The sandbox's shell rules have the bundled-skill hole (§3).**
  - Its managed file sets `disableSkillShellExecution`, which exempts bundled skills, and it
    passes no `--disable-slash-commands`.
  - There the agent's own skills must load, so that flag can't simply be added. The kill switch
    stops the model's call but not a prompt that starts with `/security-review`.
  - It needs its own research and fix: `fix/sandbox-bundled-skills`.
- **The agent's own skills don't reach Claude Code at a device (§3).** They are projected into
  `.claude/skills` in the agent's folder, a project source, and `--setting-sources=` loads none.
  The fix is its own lane, and it must keep §3's inline commands closed:
  `untangle/device-skills`.
- **The sandbox's shell rules had §6's git routes too**, the same CLI with the same managed
  template. Closed here (Fact 17): the two switches are in the template both places share.
- **The device placement's policy block was written twice** in the record, on the decide hook
  and on the hooks spec that shares its file (review 6115164750). The record now names it once,
  on the decide hook; the hooks spec takes it, and the check refuses a second copy.

## Owed

The build of the design above landed here, ticking `device-managed-settings.md`'s
`untangle/device-shell-hold` line.

- [x] The sandbox's bundled-skill hole in shell rules, researched and closed:
  `fix/sandbox-bundled-skills`.
  Closed by #5895 (`disableBundledSkills` and the prompt pad), which every Claude Code run
  takes, the device's too.
- [x] The agent's own skills loaded by Claude Code at a device, with their inline commands
  still closed: `untangle/device-skills`.
  Done as `untangle/ruled-skills` (#5896): the agent's skills reach every Claude Code run by
  `--plugin-dir`, and their inline commands stay closed at a device (`ownShellTrial`).

## Sources

- [M1] Claude Code, deploy managed settings: https://code.claude.com/docs/en/managed-settings
  (read 2026-11-30)
- [M2] Claude Code, server-managed settings:
  https://code.claude.com/docs/en/server-managed-settings (read 2026-11-30)
- The pinned binary: `@anthropic-ai/claude-code-linux-x64@2.1.309`, read 2026-11-30
  (`Se`, `USn`, the `parentSettingsBehavior` and `disableBundledSkills` descriptions, the
  skill loader's `policySettings` paths).
