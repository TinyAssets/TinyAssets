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
   - The sandbox's template is a managed settings file, which outranks every other source
     ([M1]). That wasn't probed here, since writing `/etc/claude-code` on this host was
     refused.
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
4. **Every prompt the runner hands the CLI goes through one place.**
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
- **The policy probe gains four trials and their controls, under the record's argv:**
  - without the kill switch, the model's call runs the program (the control);
  - under the record's template, it doesn't;
  - a raw `/security-review` still runs it (the control);
  - the same prompt as the runner hands it doesn't.

  A CLI bump that changes any of these fails `test:app`.

The agent's own skills stay. Neither change touches skills loaded from `.claude/skills`,
plugins or commands, whose inline commands `disableSkillShellExecution` already stops in the
sandbox. `--disable-slash-commands`, which would also close both routes, is not used: it
turns off every skill, the agent's own included (Direction 3).

## Sources

- [M1] Claude Code, deploy managed settings: https://code.claude.com/docs/en/managed-settings
  (read 2026-11-30)
- The pinned binary: `@anthropic-ai/claude-code-linux-x64@2.1.309`
  (https://www.npmjs.com/package/@anthropic-ai/claude-code-linux-x64/v/2.1.309), read
  2026-11-30 for the `disableBundledSkills` description and the skill check that exempts
  bundled skills from `disableSkillShellExecution`.
