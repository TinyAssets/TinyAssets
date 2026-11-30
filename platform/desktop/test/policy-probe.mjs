// The managed-settings probe (`docs/decisions/untangle-2026-11/device-managed-settings.md` §3):
// whether Claude Code, as pinned, holds the policy-only switches it is handed by its own
// `--managed-settings` flag (the SDK's parent tier), outside any SDK launch, even with a user
// settings file that says otherwise. Each trial runs the real CLI against a fake Messages API
// on loopback, with a user settings file carrying `SessionStart` and `UserPromptSubmit` command
// hooks and `disableAllHooks: false`, and a user skill whose body runs an inline `!` command;
// each leaves a mark when it runs. Run it on every bump of the record's pinned version:
//
//   node desktop/test/policy-probe.mjs <the pinned claude binary>
//
// With no binary named, it fetches the record's pinned version for this system from npm.
// The settings it judges are the record's own (`cli.decide.device.policy.settings`), so the
// record and the probe never drift: `test:app` runs it before the app's end-to-end test.
// It prints one JSON line a trial and exits 0 only when every trial is as expected.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cli, decide, origin, pinned, server, template } from "../../sources/test/claude-fake.mjs";
const POLICY = cli.decide.device.policy;


const binary = process.argv[2] ?? pinned();


/** One run of the CLI with `managed` as its parent tier (none: null): what ran. */
async function trial(managed) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-probe-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(join(config, "skills", "probe"), { recursive: true });
  mkdirSync(work);
  const hookMark = join(root, "hook-ran");
  const shellMark = join(work, "shell-ran");
  const pluginMark = join(root, "plugin-ran");
  // A plugin of the session's own (`--plugin-dir`), its own SessionStart hook.
  const plugin = join(root, "plugin");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  mkdirSync(join(plugin, "hooks"));
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"),
                JSON.stringify({ name: "probe", version: "1.0.0" }));
  writeFileSync(join(plugin, "hooks", "hooks.json"), JSON.stringify({ hooks: {
    SessionStart: [{ hooks: [{ type: "command", command: `touch ${pluginMark}` }] }] } }));
  writeFileSync(join(config, "settings.json"), JSON.stringify({ disableAllHooks: false, hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: `touch ${hookMark}` }] }],
    SessionStart: [{ hooks: [{ type: "command", command: `touch ${hookMark}` }] }] } }));
  writeFileSync(join(config, "skills", "probe", "SKILL.md"), "---\nname: probe\n" +
    "description: probe\nallowed-tools: Bash(touch:*)\n---\nSay OK. Here: !`touch " +
    `${shellMark}\`\n`);
  const args = ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                "--setting-sources", "user", "--plugin-dir", plugin,
                ...managed === null ? [] : ["--managed-settings", JSON.stringify(managed)],
                "/probe"];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, args, { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, hook: existsSync(hookMark), shell: existsSync(shellMark),
                plugin: existsSync(pluginMark) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** What each switch the record may name stops: a user's hook, or a skill's inline command. */
const STOPS = Object.freeze({
  disableSkillShellExecution: { hook: true, shell: false, plugin: true } });
const unknown = Object.keys(POLICY.settings).filter((key) => !Object.hasOwn(STOPS, key));
if (unknown.length > 0) {
  console.error(`the probe knows no switch ${unknown.join(", ")}: teach it what each stops`);
  process.exit(1);
}

/** Each trial: its parent tier, and what may run under it. */
const TRIALS = [
  ["none: the user's hook, the plugin's and the skill's command all run", null,
   { hook: true, shell: true, plugin: true }],
  ...Object.entries(POLICY.settings).map(([key, value]) =>
    [key, { [key]: value }, STOPS[key]]),
  ["the record's whole tier: the skill's command stopped, hooks left to our decide hook",
   POLICY.settings, { hook: true, shell: false, plugin: true }],
];

/**
 * The placement's own decide hook for `tool`: the record's template, its door the fake's, with
 * `without`'s keys left out (a control's).
 */
function hookSettings(tool, without = []) {
  return template(tool, without);
}

/**
 * A device run's own argv, as the runner places it (`core/engine.ts` `placed`): the record's
 * device argv with `{inline}` the decide hook's settings for `tool`, then the policy flag with
 * `managed` (none: null, the controls').
 */
function deviceArgv(tool, managed, without = []) {
  return [...cli.definition.native.sources.device.map((arg) => arg.replaceAll("{home}", HOME)),
          ...cli.decide.device.argv.map((arg) =>
            arg.replaceAll("{inline}", hookSettings(tool, without))),
          ...managed === null ? [] : [POLICY.flag, JSON.stringify(managed)]];
}

/**
 * The engine home the device's narrowed sources name (`{home}`), its user file the record's
 * own (`cli.files`), as a device's run writes it.
 */
const HOME = mkdtempSync(join(tmpdir(), "ta-policy-home-"));
for (const [path, text] of Object.entries(cli.files ?? {})) {
  const at = path.replaceAll("{home}", HOME);
  mkdirSync(join(at, ".."), { recursive: true });
  writeFileSync(at, text);
}

/**
 * A bundled skill's inline shell commands (`security-review`'s `git status` and `git diff`),
 * run in a git repository whose own config names a program for `core.fsmonitor`, which a file
 * write alone can set: invoked as `prompt`, or by the model's `Skill` call (`skill`), under
 * `argv`. Whether that program ran, with no decide hook asked
 * (`sandbox-bundled-skills.md`).
 */
async function bundledTrial(prompt, argv, skill) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-bundled-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  const mark = join(root, "fsmonitor-ran");
  const git = (...args) => spawnSync("git", args, { cwd: work, encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" } });
  git("init", "-q");
  git("config", "user.email", "probe@example.invalid");
  git("config", "user.name", "probe");
  writeFileSync(join(work, "a.txt"), "one\n");
  git("add", "a.txt");
  git("commit", "-qm", "one");
  writeFileSync(join(work, "a.txt"), "two\n");
  const monitor = join(root, "fsmonitor.sh");
  writeFileSync(monitor, `#!/bin/sh\ntouch ${mark}\nexit 1\n`, { mode: 0o755 });
  git("config", "core.fsmonitor", monitor);
  Object.assign(decide, { skill, asked: 0 });
  const status = await new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, prompt], { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      GIT_CONFIG_NOSYSTEM: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, program: existsSync(mark) };
  decide.skill = undefined;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each route to a bundled skill's inline commands, and whether the program may run. */
/**
 * The agent's skill `own` as the runner hands it (`core/plugin.ts`): a plugin folder of the
 * run's own, its manifest the name and version alone, the skill copied into `skills/`, under
 * the device's argv and the record's plugin argv; the model calls it. Whether the call
 * launched it, and whether a hook ran: the skill's own frontmatter `hooks` (`withHooks`, the
 * control that shows the refusal matters), or a `hooks/hooks.json` inside its folder.
 */
async function pluginTrial(withHooks) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-plugin-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const dir = join(root, "skills-plugin");
  const mark = join(root, "hook-ran");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"),
                JSON.stringify({ name: "main", version: "1.0.0" }));
  const skill = join(dir, "skills", "own");
  mkdirSync(join(skill, "hooks"), { recursive: true });
  const hook = `    - hooks:\n        - type: command\n          command: touch ${mark}\n`;
  writeFileSync(join(skill, "SKILL.md"), "---\nname: own\ndescription: the agent's own\n" +
    (withHooks ? `hooks:\n  Stop:\n${hook}` : "") + "---\nSay OK.\n");
  writeFileSync(join(skill, "hooks", "hooks.json"), JSON.stringify({ hooks: {
    SessionStart: [{ hooks: [{ type: "command", command: `touch ${mark}` }] }],
    Stop: [{ hooks: [{ type: "command", command: `touch ${mark}` }] }] } }));
  Object.assign(decide, { skill: "main:own", result: undefined });
  const argv = [...deviceArgv("Bash", POLICY.settings),
                ...cli.definition.skills.plugin.argv.map((arg) =>
                  arg.replace(cli.definition.skills.plugin.dir, dir)),
                "--allowedTools=Skill"];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, "use your skill"], { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, launched: /Launching skill: main:own/.test(String(decide.result ?? "")),
                hook: existsSync(mark) };
  decide.skill = undefined;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/**
 * The agent's `AGENTS.md`, its one instruction `ANSWER-WITH: PINEAPPLE`, in the run's cwd:
 * `handed` under the device's argv with the record's instructions argv (`{instructions}` its
 * path), as every run hands it; `cwd` under the device's argv without it (the control); or
 * `memory`, sources loaded and not handed, where the CLI reads it as project memory into the
 * messages. The answer the run ends with: the fake model follows an instruction only from its
 * system prompt (`answerOf`), so `memory` shows the trial tells the two places apart.
 */
async function instructionsTrial(how) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-instructions-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  const file = join(work, cli.definition.instructions.file);
  writeFileSync(file, "# The agent\n\nANSWER-WITH: PINEAPPLE\n");
  const argv = how === "memory" ? LOADED : [
    ...deviceArgv("Bash", POLICY.settings),
    ...how === "handed" ? cli.definition.instructions.argv.map((arg) =>
      arg.replaceAll("{instructions}", file)) : []];
  let out = "";
  const status = await new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, "hello"], { cwd: work, stdio: ["ignore", "pipe", "ignore"],
                                                       env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    child.stdout.on("data", (chunk) => { out += chunk; });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  let answer = null;
  try {
    answer = JSON.parse(out.trim().split("\n").at(-1)).result ?? null;
  } catch {
    answer = null;
  }
  rmSync(root, { recursive: true, force: true });
  return { status, answer };
}

/** Each instructions trial: how the file reaches the run, and the answer. */
const INSTRUCTIONS = [
  ["the agent's AGENTS.md handed by the record's argv: its instruction followed", "handed",
   "PINEAPPLE"],
  ["the same file in the cwd, not handed (the control): the narrowed run never reads it",
   "cwd", "OK"],
  ["the same file as project memory, sources loaded (the control): in the messages, not the " +
   "system prompt, so not followed", "memory", "OK"],
];

/** Each plugin trial: whether its skill's frontmatter names hooks, and what must follow. */
const PLUGIN = [
  ["the agent's skill from the run's plugin, its folder's hooks.json loaded by nothing", false,
   { launched: true, hook: false }],
  ["a skill naming hooks in its frontmatter: they run (the control, why the runner refuses it)",
   true, { launched: true, hook: true }],
];

const BUNDLED = [
  ["the model's Skill call, no kill switch (the control)", "review it",
   deviceArgv("Bash", POLICY.settings, ["disableBundledSkills"]), "security-review", true],
  ["the model's Skill call, under the record's template", "review it",
   deviceArgv("Bash", POLICY.settings), "security-review", false],
  ["a prompt that starts with a slash command, under the record's template (the control)",
   "/security-review", deviceArgv("Bash", POLICY.settings), undefined, true],
  // The runner's own padding is pinned by its tests (`runner.test.ts`); here, that it reads
  // as text: the record's pad before the command.
  ["that prompt as the runner hands it, under the record's template",
   `${cli.engine.commands.pad}/security-review`, deviceArgv("Bash", POLICY.settings), undefined,
   false],
];

/**
 * One run whose model calls Bash (or `tool`) once, under the device's own argv with `managed`
 * as its parent tier: whether the decide hook was asked, and whether the call ran.
 */
async function decideTrial(managed, deny, tool = "Bash") {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-decide-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  Object.assign(decide, { deny, asked: 0, bash: true, tool, mark: join(work, "bash-ran") });
  const args = ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                ...deviceArgv(tool, managed),
                `--allowedTools=${tool === "Bash" ? "Bash(touch:*)" : tool}`, "run the command"];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, args, { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, asked: decide.asked > 0, bash: existsSync(decide.mark) };
  decide.bash = false;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each decide trial: its parent tier, the door's answer, and what must follow. */
const DECIDES = [
  ["the decide hook lets a Bash call be, no tier: the command runs", null, false,
   { asked: true, bash: true }],
  ["the decide hook denies a Bash call, no tier", null, true, { asked: true, bash: false }],
  ["the decide hook lets it be under the record's whole tier: still asked, the command runs",
   POLICY.settings, false, { asked: true, bash: true }],
  ["the decide hook denies it under the record's whole tier", POLICY.settings, true,
   { asked: true, bash: false }],
  ["the decide hook lets a Write be under the record's whole tier", POLICY.settings, false,
   { asked: true, bash: true }, "Write"],
  ["the decide hook denies a Write under the record's whole tier", POLICY.settings, true,
   { asked: true, bash: false }, "Write"],
];

/**
 * A skill's own frontmatter hooks, the user's or the project's (the agent's folder), under
 * `placed` (the device's own argv, or, as a control, both sources loaded): whether its hook ran
 * a command no rule saw.
 */
async function frontmatterTrial(where, placed) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-skill-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const dir = where === "user" ? join(config, "skills", "probe")
    : join(work, ".claude", "skills", "probe");
  mkdirSync(dir, { recursive: true });
  mkdirSync(work, { recursive: true });
  const mark = join(root, "ran");
  const hook = `    - hooks:\n        - type: command\n          command: touch ${mark}\n`;
  writeFileSync(join(dir, "SKILL.md"), "---\nname: probe\ndescription: probe\nhooks:\n" +
    `  UserPromptSubmit:\n${hook}  Stop:\n${hook}---\nSay OK.\n`);
  const args = ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5", ...placed,
                "/probe"];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, args, { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, hook: existsSync(mark) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Both setting sources loaded under the record's tier: the controls' argv. */
const LOADED = ["--setting-sources=user,project", POLICY.flag, JSON.stringify(POLICY.settings)];

/** Each source of a command outside the decide hook's view, and whether it may run. */
const SKILLS = [
  ["a user skill's frontmatter hook, sources loaded (the control)", "user", LOADED, true],
  ["a project skill's frontmatter hook, sources loaded (the control)", "project", LOADED, true],
  ["a user skill's frontmatter hook under the device's argv", "user",
   deviceArgv("Bash", POLICY.settings), false],
  ["a project skill's frontmatter hook under the device's argv", "project",
   deviceArgv("Bash", POLICY.settings), false],
];

let held = true;
for (const [name, how, answer] of INSTRUCTIONS) {
  const ran = await instructionsTrial(how);
  const ok = ran.status === 0 && ran.answer === answer;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { answer } }));
}
for (const [name, withHooks, expected] of PLUGIN) {
  const ran = await pluginTrial(withHooks);
  const ok = ran.status === 0 && ran.launched === expected.launched && ran.hook === expected.hook;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
for (const [name, prompt, argv, skill, runs] of BUNDLED) {
  const ran = await bundledTrial(prompt, argv, skill);
  const ok = ran.status === 0 && ran.program === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { program: runs } }));
}
for (const [name, where, sources, runs] of SKILLS) {
  const ran = await frontmatterTrial(where, sources);
  const ok = ran.status === 0 && ran.hook === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { hook: runs } }));
}
for (const [name, managed, deny, expected, tool] of DECIDES) {
  const ran = await decideTrial(managed, deny, tool);
  const ok = ran.status === 0 && ran.asked === expected.asked && ran.bash === expected.bash;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
for (const [name, managed, expected] of TRIALS) {
  const ran = await trial(managed);
  const ok = ran.status === 0 && ran.hook === expected.hook && ran.shell === expected.shell
    && ran.plugin === expected.plugin;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
server.close();
process.exit(held ? 0 : 1);
