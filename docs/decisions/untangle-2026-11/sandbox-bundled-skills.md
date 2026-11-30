# sandbox-bundled-skills: research and build (2026-11-30)

`fix/sandbox-bundled-skills` closes a hole in the owner's shell rules, found while researching
`untangle/device-shell-hold` (#5893). Claude Code's bundled skills run inline shell commands,
and no decide hook sees them. This file is the research (Fact 14), then what was built. The
shape is the same in the sandbox and at a device, and it keeps the agent's own skills.

## Research, on the pinned 2.1.309 (linux-x64)

Every trial ran the real CLI against the policy probe's fake Messages API on loopback, under
the record's own argv and decide template (`desktop/test/policy-probe.mjs`), in a git
repository whose own `.git/config` names a program for `core.fsmonitor`. A file write alone
can put that there.

1. **The hole.** The bundled `security-review` runs `` !`git status` `` and `` !`git diff …` ``
   in its body. A bundled skill is exempt from `disableSkillShellExecution`: the binary's skill
   check restricts only skills loaded from `skills`, `syncedSkills`, `commands_DEPRECATED` and
   `plugin`. So the repository's program ran, with no decide hook asked, both:
   - when the model called the `Skill` tool with `security-review`, and
   - when the prompt was `/security-review`.

   An agent can reach both routes. It can call the tool, and it can start a run with any
   prompt: `run_graph`'s input, a schedule's, or mail.
2. **The model's route: `disableBundledSkills`.** "Disable the skills and workflows that ship
   with Claude Code: bundled skills and workflows are removed entirely; built-in slash
   commands stay typable but are hidden from the model" (the binary's setting description).
   - In `--settings` (flag settings), the `Skill` call is refused: "Skill security-review is
     disabled for model invocation by the disableBundledSkills setting". It stays refused
     with a project settings file that sets it `false` and the env switch to `"0"`, both
     loaded.
   - In `--managed-settings` (the SDK's parent tier), it is not honored: the tier keeps only
     restrictive values, and this key isn't one of them.
   - The binary's reader (review 6111073053): `GY` is
     `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS || gt().disableBundledSkills === true`. `gt()` is
     the merged settings of the sources `Vt()` names: `userSettings`, `projectSettings`,
     `localSettings`, `flagSettings` and `policySettings`. The managed file is
     `policySettings`. The parent tier is merged apart, keeping only restrictive values,
     which is why it isn't read there.
   - The sandbox's own case is tested, not argued. The root tier (`test:root -w sandbox`,
     `runner/managed.test.ts`) runs the real pinned CLI, fetched and checked by the probe's
     own `claude-fake.mjs`. It writes the record's template at the record's path,
     `/etc/claude-code/managed-settings.json`, in a test sandbox's own overlay of `/etc`. It
     runs the sandbox's own argv, `--setting-sources user`, in the `core.fsmonitor`
     repository. With the key, the model's `Skill` call is refused and the program doesn't
     run. Without it (the control), the program runs. CI's root job runs it; this host's
     refusal of `/etc` writes stands.
3. **The typed route: never a prompt the CLI reads as a command.**
   - `/security-review` stays typable under the kill switch, and its commands ran.
   - In `-p` with the prompt on stdin, as the record runs it, the CLI read a prompt as a slash
     command only when its first character is `/`, with or without text after it.
   - It read each of these as text, and nothing ran:
     - a leading space, tab or newline;
     - the command on a later line;
     - the command mid-sentence;
     - a zero-width space or a BOM first;
     - a fullwidth solidus;
     - `//`.
   - A leading `!` (bash mode) or `#` (memory) ran nothing and wrote nothing in `-p`.
4. **What the model can reach under the key, as a class** (review 6111073053):
   - Built-in prompt-type commands: the binary's `gEe` returns `user-invocable-only` for
     every command that `Wzr` names (`type === "prompt" && source === "builtin"`, under the
     switch). The `Skill` tool refuses those to the model ("disabled for model invocation by
     the disableBundledSkills setting").
   - Bundled skills: `AQ` drops every bundled skill under the switch except those that
     survive it (`survivesBundledKillSwitch`). There are two survivors, `doctor` and
     `design`, and each sets `disableModelInvocation`, which the `Skill` tool refuses
     whatever the switch says.
   - So no built-in or bundled command is the model's to call. A typed one is the prompt's
     route (5).
5. **Every prompt the runner hands the CLI goes through one place.**
   - The core engine's `invocation` takes `options.prompt ?? start.prompt`. That covers a
     start's prompt: a message, `run_graph`'s input, a schedule's, a mail-started run's.
   - It covers a resume's prompt and a recovery's continuation too.
   - The sandbox and a device both use it.

## Built

- **The record's decide template gains `"disableBundledSkills": true`.** The sandbox carries
  it in its managed file, and a device in `--settings`. It applies wherever the owner's rules
  are carried.
- **The record's `cli.engine.commands`** (`lead: "/"`, `pad: " "`, with its citation) says
  how Claude Code reads a prompt as its own command.
  - The core engine's `asText` puts the pad before any prompt that starts with the lead,
    whether a start's, a resume's or a recovery's.
  - An engine whose record names no lead gets its prompt as given.
  - The record check holds `lead` to one character that isn't whitespace, and `pad` to a
    little whitespace.
- **The root tier gains the managed file's trials** (above): the model's call under the key
  and, as the control, without it. A third trial checks that a skill of the user's own
  (`{config}/skills`, which `--setting-sources user` loads) is still the model's to call
  under the key.
- **The policy probe gains four trials and their controls, under the record's argv:**
  - without the kill switch, the model's call runs the program (the control);
  - under the record's template, it doesn't;
  - a raw `/security-review` still runs it (the control);
  - the same prompt as the runner hands it doesn't.

  A CLI bump that changes any of these fails `test:app`.

The key leaves skills that aren't bundled alone: the root tier shows a user's own skill
still the model's to call. `--disable-slash-commands`, which would also close both routes,
is not used, since it turns off every skill (Direction 3).

**Found beside this (Fact 17): a ruled Claude Code run loads none of the agent's own skills,
in the sandbox or at a device.** The runner projects them into the agent folder's
`.claude/skills`, a project source. A ruled run's argv loads no project source: the sandbox
passes `--setting-sources user`, and a device passes `--setting-sources=`. Probed on 2.1.309
by the run's `init` event: under default sources a project skill is listed, and under
`--setting-sources user` it is not. The binary's skill loader takes project skills only with
`projectSettings` on. So a trial that the agent's own skill is still the model's to call
under the key can't pass in either place until they load. Making them load, with their
inline commands still closed, is owed below.

## Owed

- [ ] The agent's own skills loaded by Claude Code in a ruled run, sandbox and device, with
  their inline commands still closed: `untangle/ruled-skills`.

## Sources

- [M1] Claude Code, deploy managed settings: https://code.claude.com/docs/en/managed-settings
  (read 2026-11-30)
- The pinned binary: `@anthropic-ai/claude-code-linux-x64@2.1.309`
  (https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.309), read
  2026-11-30 for the `disableBundledSkills` description and the skill check that exempts
  bundled skills from `disableSkillShellExecution`.
