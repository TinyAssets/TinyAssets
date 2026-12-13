# device-managed-settings as built (2026-11-30)

`untangle/device-managed-settings` is the device lane the founder moved up on #5890 ("If admin
install is needed then move it up", 2026-11-30, issuecomment-7271528469), carved out of
`untangle/device-install`. It owes `device-hooks.md`'s open line:

- the policy-only switches holding at a device, so the device placement's `holds` takes
  `shell`;
- the engines, the hooks' Node, and the desktop app's own files (the runner among them, which
  writes the hook program and checks its digest) under a root-owned path, so no agent's shell
  changes them for a later start (review 6108431487).

This file starts with the research (Fact 14). The build follows it in this PR. As built, the
tier carries `disableSkillShellExecution` alone (`allowManagedHooksOnly` dropped, §8), its
`policy.holds` takes `shell` since `untangle/device-shell-hold` (every source shown closed,
`device-shell-hold.md`), and the root-owned files are `untangle/device-root-install`'s.

## Research (Fact 14), every source read 2026-11-30

### 1. Where Claude Code reads managed settings [M1]

- macOS: `/Library/Application Support/ClaudeCode/managed-settings.json`, with an optional
  `managed-settings.d/` beside it.
- Linux: `/etc/claude-code/managed-settings.json` and `managed-settings.d/`.
- Windows: `untangle/device-windows`.
- File-based policy is "Read at startup and reloaded when a file changes".
- Claude Code checks no owner. "If the operating system denied the read, for example on a
  root-only file, every session starts without that source's policies"; a file that can't be
  parsed stops every session.
- So a file we install must be root-owned and world-readable, and must always be valid.
- "A developer who is an administrator on the machine can edit the managed source itself" [M1].
  The file holds against the user's agents, not against an admin user's own sudo.

### 2. The machine-wide side effect

A managed file applies to every Claude Code session on the machine, the owner's own outside
TinyAssets included. `allowManagedHooksOnly`, `disableSkillShellExecution` and
`strictPluginOnlyCustomization` there would turn off the owner's own hooks, skill shell
commands and plugin hooks in their own work. That is a product change to the owner's own tool,
which is the founder's to decide, not this lane's.

### 3. The SDK's parent tier, which needs no admin

An embedding host may pass managed settings of its own ("parent settings") [M1]:

- "that host can pass its own managed settings through the SDK `managedSettings` option";
- "Claude Code ignores parent settings whenever an admin source is present", unless that
  source sets `parentSettingsBehavior: "merge"`;
- "Claude Code then keeps only the host's values that restrict what Claude can do".

The pinned 2.1.309 binary carries the transport as a CLI flag, `--managed-settings`. This was
read in the package's own bytes:

- the argv pre-parser has `"--managed-settings":(i)=>{t.managedSettings=i}`, and loads it by
  `loadManagedSettingsFromFlag`;
- the settings reference text says "the SDK parent tier (Options.managedSettings /
  --managed-settings)";
- its restrictive keys include `disableAllHooks` and `disableSkillShellExecution`
  (`{path:["disableSkillShellExecution"],restrictive:!0}`);
- the merge into the policy tier carries `allowManagedHooksOnly` and
  `disableSkillShellExecution` from the parent (`if(f?.allowManagedHooksOnly===!0)…`);
- skill shell execution is refused when `policySettings` sets `disableSkillShellExecution`.

So a device's run could pass these switches inline, in the CLI's own arguments: per process,
nothing machine-wide, no admin prompt, and no file an agent could write. Two things are still
open:

- **Whether the flag is honoured outside an SDK launch**, and whether each switch takes effect
  at 2.1.309 from it. That is a probe against a fake model server, as the sandbox's route
  probes run (owed below, built first in this PR).
- **A machine with an admin source of its own** (an employer's MDM or managed file). There the
  parent tier is ignored, so the device must say it holds no `shell` rules. The runner can tell
  by Claude Code's own `/status` source list, or by the files' presence. A device report field
  already carries what the device holds, as data.

### 4. Root-owned files, one standard prompt

- **macOS:** one administrator prompt by the system's own authorization dialog: the app runs
  an installer step with administrator privileges (Apple's authorization services, as
  `osascript … with administrator privileges` shows it). That step copies the engines, a Node
  and the app's runner into `/Library/Application Support/TinyAssets/` as `root:wheel`, 0755.
  Updates by digest then need a root-owned helper, or the prompt again. A launchd daemon by
  `SMAppService` is the supported helper, and needs the release's signing (`device-shell.md`
  §10).
- **Linux:** the same through `pkexec` (polkit's own dialog), into `/opt/tinyassets/`.
- **No code mode and no "always allow"** (the founder): one OS prompt, which the user approves
  or declines. Nothing in the app asks for blanket permission.

### 5. If the user declines

Nothing changes from `device-hooks.md` as merged:

- the device takes runs whose rules it holds (`file_write` and the agent's own hooks), fenced;
- a run ruled on `shell` goes to the sandbox, unless §3's parent tier holds it (then no admin
  install is needed for it);
- the across-runs limit stays as `device-hooks.md` §3 states it, and the app says so.

### 6. The probe, run 2026-11-30 on the pinned 2.1.309 (linux-x64)

`platform/desktop/test/policy-probe.mjs` runs the real CLI, outside any SDK launch, against a
fake Messages API on loopback. Each trial has a user settings file with `disableAllHooks:
false` and `SessionStart` and `UserPromptSubmit` command hooks, a user skill whose body runs
an inline `!` command, and `--setting-sources user`, so the user's file does load. Each hook
and command leaves a mark.

| `--managed-settings` | The user's hooks | The skill's inline command |
|---|---|---|
| none | ran | ran |
| `allowManagedHooksOnly: true` | did not run | ran |
| `disableSkillShellExecution: true` | ran | did not run |
| `strictPluginOnlyCustomization: ["hooks"]` | did not run | ran |
| all three | did not run | did not run |

So the parent tier holds each switch with no admin install, even against a user settings file
that says otherwise. The probe is a script with an exit code, to run on every bump of the
record's pinned version (owed: wired into the template's checks, below).

Not probed here: a machine with an admin source of its own. Writing
`/etc/claude-code/managed-settings.json` on this host would change the host's own Claude Code,
and the session's guard refused it. The docs say the parent tier is ignored there unless that
source sets `parentSettingsBehavior: "merge"`. So the device's check treats any admin source as
holding no `shell` rules, which fails safe either way.

### 7. Built

- **The placement's policy tier is record data** (`DevicePlacement.policy`): Claude Code's
  `--managed-settings` with `disableSkillShellExecution`; each system's admin sources by path;
  the key by which a source merges; and its source. Its `policy.holds` takes `shell` since
  `untangle/device-shell-hold` (`device-shell-hold.md`). The runner adds the flag
  with its settings to the placement's argv (`core/engine.ts` `placed`), so no device run of
  it starts without them.
- **`allowManagedHooksOnly` and `strictPluginOnlyCustomization` are left out.** Under the first
  our own decide hook is never asked (§8). The second is not needed, since the device's argv
  already loads no settings file, and whether it keeps our own hook is not probed.
- **The probe judges the record's own settings and argv.** A skill's command tells
  `disableSkillShellExecution` apart, and dropping it from the record fails the probe. Its
  decide and frontmatter trials run under the record's device argv, `{inline}` filled and the
  policy flag added as `placed` does, so a change to that argv is what the probe proves.
- **The report's `parent_tier`** names the engines whose tier holds on the machine
  (`desktop/runner/signins.ts` `policyTier`). An admin source there, unless it says merge, or
  one that can't be read, leaves an engine out. Absent, none: older doors, or a device that
  can't tell, hold no `shell` rules. `takes` reads it beside `holds` (`placesAt`'s
  `policyTier`).

### 8. Our own decide hook under the tier (review 6108976614), and what the tier holds

The probe now passes the placement's own decide hook (the record's template, its door the
fake's) in `--settings`, as a device's run does, and has the model call Bash or Write:

- under `allowManagedHooksOnly` the hook is never asked, and a denied call runs, also when
  the hook is put in `--managed-settings` itself (the parent tier keeps only restrictive
  values). So that switch is left out (the coordinator's choice (a)): it would leave every
  device run of Claude Code with no rules;
- under `disableSkillShellExecution` alone the hook is asked, its allow lets Bash and Write
  run, and its deny stops each;
- a user skill's and a project skill's own frontmatter hooks run with the setting sources
  loaded, and not under the device's `--setting-sources=`.

Shown closed for a shell rule at a device: a skill's inline commands (the tier), the user's
and project's settings hooks and both skills' frontmatter hooks (`--setting-sources=`), the
engine home's hook-bearing files (the fence), an MCP server added mid-run
(`--strict-mcp-config`), and a second `claude` the agent starts (a Bash call, which the decide
hook sees). **Not yet shown closed:** an agent's or subagent's own definition hooks, and an
installed plugin's hooks. So the tier holds no kind yet (`policy.holds` is empty), shell-ruled
runs stay on the sandbox, and the tier's switch stays as a narrowing.
`untangle/device-shell-hold` has since shown both closed, with every other source, under the
device's argv (`device-shell-hold.md`), and the tier's `holds` takes `shell`.

Server-managed settings (review 6108976614, Important 2) are not settled. With the tier
holding no kind they can open nothing: on such a machine the tier's narrowing may be set
aside, but no rule is claimed by it. They are owed with the tier's `shell`.

### 9. The placement's own hook fails open beside the tier (`fix/device-parent-tier`)

§8's last paragraph missed a case. An admin source can turn our decide hook off, not just set
the tier aside: `allowManagedHooksOnly` is a lock that "a `true` in any admin source" turns
on ([M1], Keys read from every admin source), and under it our hook in `--settings` is never
asked (§8). A managed `disableAllHooks: true` does the same. Yet the placement's own
`holds: ["file_write"]` was read without `parent_tier`. So on a machine with an admin source,
or on a sign-in that draws a server-managed policy, a device took file-write-ruled and hooked
runs whose rules might not hold.

Server-managed settings are such a source: "By default, Claude Code ignores parent settings
whenever an admin source is present: server-managed settings, an MDM or OS-level policy, or a
managed settings file" ([M1], Let an embedding host add policy). They are fetched at startup
and hourly, so they can land mid-run, and only for an eligible sign-in ([M2], Platform
availability): a Team or Enterprise claude.ai login, a `CLAUDE_CODE_OAUTH_TOKEN`, a directly
configured API key, or a `user_oauth` profile. In 2.1.309's binary, a claude.ai login on
another plan is `ineligibleReason: "unsupported_subscription"` (`Se`), and the cache
(`{config}/remote-settings.json`) is read only while eligible (`USn`). A device can't tell
what an organization's server holds, so it fails safe on what its sign-in says.

Fixed:

- `policyTier` names an engine only where no admin source of the machine's own sets its tier
  aside **and** its sign-in, by the record's own status check (`claude auth status`), is one
  no server-managed policy reaches: the record's `policy.signin`. The status must match the
  record's `status_equals` (`authMethod: "claude.ai"`), name `subscriptionType` `pro` or
  `max`, and name no `apiKeySource`. A Team, Enterprise or unknown plan, another auth method,
  a key, a failed or throwing check, or a malformed answer leaves it out. Each report runs
  the check once, for the sign-in and the tier alike.
- The tier covers only a run on the sign-ins `policy.signin.credentials` names
  (`vendor_login`), since a key run signs in with the key, which [M2] lists as eligible and
  the device's own status check never sees (review 6110019295). A key run with rules or the
  agent's own hooks goes on to the sandbox. Both the owner (`carriedAt`, `tierCovers`) and
  the runner's start check it.
- `admin_sources` gains the managed directory's own `.claude` (`/etc/claude-code/.claude`,
  `/Library/Application Support/ClaudeCode/.claude`). The binary loads its skills, agents and
  commands as policy, outside the decide hook.
- A placement with a tier holds nothing, `file_write` and the agent's own hooks included,
  where its device doesn't report the tier held (`placesAt`). A hooked run goes on to the
  sandbox. An unhooked one keeps its device. The runner reads its tier again at a run's start
  and refuses a hooked run where it doesn't hold (`device_hooks_owed`).
- The owner reads an absent `parent_tier` as none, and refuses a malformed one whole.

**A run already going when the tier stops holding** (review 6110019295) is stopped:

- **Server-managed settings can't land mid-run while the run stays on a covered sign-in.** A
  covered run is on a `claude.ai` Pro or Max login, which is never eligible. The fetch, at
  startup and at the hourly poll ([M2], Fetch and caching behavior), happens only for an
  eligible session (`Se`). The cache is read only while eligible (`USn`).
- **But a running CLI reads its sign-in again mid-run** (review 6110481695). 2.1.309 subscribes
  to credential changes (`ensureCredentialWatch`, `onCredentialMayHaveChanged`), checks the
  principal again (`checkPrincipal`), and on a change resets its eligibility (`L3o` clears
  `eligibilityMemo`) and fetches again ("Remote settings: Refreshed after auth change"). So a
  sign-in switched to Team mid-run can arm a Team organization's settings in the run, even if
  it is switched back later.
- **What a hooked run fences, and what is judged:**
  - Each `admin_sources` path, the managed `.claude` among them, is fenced (`fencedPaths`).
    A path whose folder isn't there yet is watched from the nearest folder above it, as a
    missing fenced file already was from its own folder. Each change watches again, so a
    folder made since is watched in turn. A watch whose folder is removed or renamed over is
    let go and watched afresh (a folder made again may reuse its inode number, so a watch's
    own folder's removal event lets it go too). A watch that can't be added stops the run.
  - The sign-in's files (the record's `secret_paths`) are fenced. At every change seen to
    them, who is signed in (the record's `policy.signin.who`, the account's and organization's
    ids in `.claude.json`) is read at once, with no process run. If it differs from who was
    at the start, even for one change later undone, the run stops at that change.
  - A change under the same account, such as a token's refresh, is judged by the same tier
    check (`Recheck`: one `policyTier` reading, its status check run once). The run stops
    when the tier no longer covers it, as for another plan, another auth method or a key.
  - At a run's start, the order is (review 6110755885): the fence first, then the judgement.
    The fence's baseline is who is signed in, the files' digests and their watches. Then the
    tier is judged once (`#hookOf`'s earlier check is only the fast refusal), so a switch
    during the sync-in is read by that judgement. Then the fence is read at once
    (`Fence.now`), so a change during the judgement counts even before its event arrives.
    Then the CLI is spawned, with no await in between.
  - What is not judged: a switch away and back that both land before the runner handles one
    change event. The CLI can't arm settings in that time. Its fetch is a network request, and
    a principal change during it discards the result ("Remote settings: Cache was reset
    (login/logout) during this fetch; discarding its result").
### 10. The admin sources under test (`untangle/device-policy-there`), read 2026-12-13

Today `policyTier` (`desktop/runner/signins.ts:172`) takes `there`, which reads what stands at
a path, and defaults it to `sourceAt` (`:222`, a stat and a read). Its two callers
(`run.ts:725`, `device.ts:479`) never pass it. Only `device.test.ts:2276` and `:2307` do, with
a table keyed by the record's paths. So the test never runs `sourceAt`: its folder case, its
missing case and its read failure are untested. Its `layout` parameter (`:173`) is read
nowhere. The same record paths are fenced by `fencedPaths` (`run.ts:908`). The paths live
under `/etc` and `/Library`, which a test can't write.

Three ways a test can reach the sources:

1. **A machine root the record's paths resolve under**, a `DeviceLayout` field set once in
   `deviceLayout` (`layout.ts:73`) and read by `policyTier` and `fencedPaths`. Production
   would always pass `/`, so only tests would vary it. That is config for a thing that never
   varies, the same test hook under a layout name, and every caller of `deviceLayout` would
   carry it. Rejected.
2. **A fake filesystem**: a `vi.mock("node:fs")` that answers the record's paths. Production
   stays unchanged, but the fake replaces exactly the calls under test (`statSync` with
   `throwIfNoEntry`, `isDirectory`, `readFileSync`). That copies Node's behaviour and leaves
   `sourceAt` untested, as now. Rejected.
3. **The record, with a base the test sets**: the test serves the real records with Claude
   Code's `admin_sources` re-rooted under its own temp folder. It does this with a `vi.mock` of
   `served.ts` that passes everything else through, as `signins.test.ts` already does for
   `layout.ts`'s `deviceSystem`. The seam is `served()`, the one read every reader of the
   record makes, production included. The paths stay the record's own: the test maps each
   path of each system, so a path added to the record is covered. The real `sourceAt` reads
   real files, folders and a source that can't be read. **Chosen.**

Built: `there` and the unused `layout` parameter go. The tier's tests move to `signins.test.ts`
(the module's own) so that `device.test.ts` keeps the record's real paths for its fence tests.
The real reads found a bug the stub hid. `sourceAt` called `statSync` outside its `try`, so a
source it can't stat threw out of `policyTier`. That happens with a root-only
`/etc/claude-code` read by the user (EACCES) or a link loop (ELOOP), and the device's report
and the run's tier check then failed. The docstring and §7 say such a source sets the tier
aside. Now it does: the stat is inside the `try`. A link loop tests this on any host, root
included.

## The design this points to, and the founder's choice if it comes to that

1. **Probe the parent tier first.** If `--managed-settings` holds the three switches at 2.1.309,
   the policy-only switches need no admin install and change nothing outside TinyAssets. The
   device placement takes them inline, and `holds` takes `shell` wherever no admin source of
   the machine's own overrides the parent tier. (As built, §8: the tier held no kind until
   every source was shown closed; `untangle/device-shell-hold` showed it, and it holds
   `shell`.)
2. **The admin install then covers only the root-owned files:** the engines, the hooks' Node,
   and the app's own files with the runner, so §3's across-runs limit closes.
3. **Only if the probe fails** is there a founder choice:
   - (a) a machine-wide managed file, which changes the owner's own Claude Code outside
     TinyAssets;
   - (b) shell rules stay sandbox-only on a device.

   That would be brought to the coordinator with these options, not decided here.

## Owed

- [x] The `--managed-settings` probe on 2.1.309 (each switch, outside an SDK launch), then the
  device placement's parent tier and `holds` with `shell`: `untangle/device-managed-settings`.
  The probe is done and holds (§6); the placement follows on the next line.
- [x] An agent's and a subagent's definition hooks and an installed plugin's hooks probed under
  the device's argv, each with the fence entry it needs (`agents`, `plugins`); server-managed
  settings settled against [M1] and the binary (detected, or failing safe); and `shell` added
  to the tier's `holds` only if every source is closed. It comes before
  `untangle/device-root-install`: `untangle/device-shell-hold`.
  Every source is shown closed under the device's argv, each with a control
  (`device-shell-hold.md`, the build); server-managed settings fail safe on the sign-in
  (#5894, `policy.signin`); and the tier's `holds` takes `shell`.
- [x] The device placement's parent tier as record data (`--managed-settings` with the
  switches, citing §6), `shell` held by it, and the device's admin-source check in its report
  (any managed file, drop-in or MDM profile, unless it says `parentSettingsBehavior: "merge"`,
  means no `shell` held there): `untangle/device-managed-settings`. Built here (§7) with
  `disableSkillShellExecution` alone, `allowManagedHooksOnly` dropped, and the tier's
  `policy.holds` empty until `untangle/device-shell-hold` lands (§8).
- [x] The policy probe wired into the template's checks, so every bump of the record's pinned
  version proves it again: `untangle/device-managed-settings`. Wired into `test:app -w
  desktop` instead, which CI runs: it fetches the record's pinned CLI and judges the record's
  own settings (§7).
- [x] The root-owned install of the engines, the hooks' Node and the app's own files (the
  runner among them), by one OS prompt, and what the app says when it is declined:
  `untangle/device-managed-settings`. Split out, and owed on the next line.
- The root-owned install is owed once, in `device-hooks.md` (`untangle/device-root-install`).
- [x] ~~`policyTier`'s `there` parameter (`desktop/runner/signins.ts`) is set only by its tests,
  which stub the admin sources through it (found in #6045's review). The tests reach the
  sources another way (the paths are the record's, under `/etc` and `/Library`, which a test
  can't write), chosen by its research, and the parameter goes
  (`untangle/device-policy-there`).~~ The parameter goes, with the unused `layout` one. The
  tests serve the record with its admin sources rooted under their own folder and read real
  files there (§10). Those reads found that a source the runner can't stat threw out of
  `policyTier`; it now sets the tier aside.

## Sources

- [M1] Claude Code, deploy managed settings: https://code.claude.com/docs/en/managed-settings
- [M2] Claude Code, server-managed settings:
  https://code.claude.com/docs/en/server-managed-settings (read 2026-11-30)
- The pinned package's binary, `@anthropic-ai/claude-code-linux-x64@2.1.309`
  (https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.309), read for its
  `--managed-settings` and policy-tier handling.
