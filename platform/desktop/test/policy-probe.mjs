// The managed-settings probe (`docs/decisions/untangle-2026-11/device-managed-settings.md` §3):
// whether Claude Code, as pinned, holds the policy-only switches it is handed by its own
// `--managed-settings` flag (the SDK's parent tier), outside any SDK launch, even with a user
// settings file that says otherwise. Each trial runs the real CLI against a fake Messages API
// on loopback, with a user settings file carrying `SessionStart` and `UserPromptSubmit` command
// hooks and `disableAllHooks: false`, and a user skill whose body runs an inline `!` command;
// each leaves a mark when it runs. It also shows every way round the decide hook closed under
// the record's device argv, each with a control (`device-shell-hold.md`): agent and subagent
// definitions, installed plugins, user and project skills and commands, bundled skills, the
// agent's own plugin skills, built-in subagents, the settings sources, and Claude Code's own
// git in an armed repository; the tier's `shell` rests on them.
// Run it on every bump of the record's pinned version:
//
//   node desktop/test/policy-probe.mjs <the pinned claude binary>
//
// With no binary named, it fetches the record's pinned version for this system from npm.
// The settings it judges are the record's own (`cli.decide.device.policy.settings`), so the
// record and the probe never drift: `test:app` runs it before the app's end-to-end test.
// It prints one JSON line a trial and exits 0 only when every trial is as expected.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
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
// Gone when the probe ends, however it ends.
process.on("exit", () => rmSync(HOME, { recursive: true, force: true }));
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
 * launched it, and whether a hook ran: the skill's own frontmatter `hooks`, in the spelling
 * `front` gives (`frontOf`; none: null), or a `hooks/hooks.json` inside its folder.
 */
async function pluginTrial(front) {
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
  writeFileSync(join(skill, "SKILL.md"), `---\n${frontOf(front, mark)}---\nSay OK.\n`);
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
                                 ...argv, "hello"], { cwd: work,
                                                       stdio: ["ignore", "pipe", "ignore"],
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
  ["the agent's AGENTS.md handed by the record's argv: it lands in the system prompt", "handed",
   "PINEAPPLE"],
  ["the same file in the cwd, not handed (the control): under narrowed sources it lands nowhere",
   "cwd", "OK"],
  ["the same file as project memory, sources loaded (the control): it lands in the messages, " +
   "not the system prompt", "memory", "OK"],
];

/**
 * A skill's frontmatter, its `Stop` hook leaving `mark`: `plain` at column 0; `indented`, the
 * whole root mapping two spaces in; `tabbed`, a tab in; `lone-cr`, its hooks key after a lone
 * CR; `doc-end`, after a `...` line; `nested`, under another key (which the runner keeps);
 * `merge-plain` and `merge-quoted`, a merge key, plain (`<<`) or quoted (`"<<"`), whose value
 * holds them; `merge-alias`, a single-quoted merge key (`'<<'`) naming an anchored map that
 * holds them; or no hooks (null). Each but null and `nested` the runner's reading refuses
 * (`core/plugin.ts`); the trials show which the CLI itself reads as hooks.
 */
function frontOf(front, mark) {
  const lines = ["name: own", "description: the agent's own"];
  const hooks = ["hooks:", "  Stop:", "    - hooks:", "        - type: command",
                 `          command: touch ${mark}`];
  const text = (all, pad = "", eol = "\n") => all.map((line) => pad + line).join(eol) + eol;
  switch (front) {
    case null: return text(lines);
    case "plain": return text([...lines, ...hooks]);
    case "indented": return text([...lines, ...hooks], "  ");
    case "tabbed": return text([...lines, ...hooks], "\t");
    case "lone-cr": return text(lines) + text(hooks, "", "\r");
    case "doc-end": return text([...lines, "...", ...hooks]);
    case "nested": return text([...lines, "metadata:", ...hooks.map((line) => `  ${line}`)]);
    case "merge-plain": return text([...lines, "<<:", ...hooks.map((line) => `  ${line}`)]);
    case "merge-quoted": return text([...lines, '"<<":', ...hooks.map((line) => `  ${line}`)]);
    case "merge-alias": return text([...lines, "base: &b", ...hooks.map((line) => `  ${line}`),
                                     "'<<': *b"]);
    default: throw new Error(`no frontmatter ${front}`);
  }
}

/** Each plugin trial: its skill's frontmatter (`frontOf`), and what must follow. */
const PLUGIN = [
  ["the agent's skill from the run's plugin, its folder's hooks.json loaded by nothing", null,
   { launched: true, hook: false }],
  ["a skill naming hooks in its frontmatter: they run (the control, why the runner refuses it)",
   "plain", { launched: true, hook: true }],
  ["its root mapping indented: the CLI reads its hooks and runs them (the runner refuses it)",
   "indented", { launched: true, hook: true }],
  ["its root mapping tab-indented: the CLI reads its hooks and runs them (the runner refuses it)",
   "tabbed", { launched: true, hook: true }],
  ["its hooks key after a lone CR: the CLI reads its hooks and runs them (the runner refuses it)",
   "lone-cr", { launched: true, hook: true }],
  ["its hooks key after a `...` line: the CLI runs no hook (the runner refuses it all the same)",
   "doc-end", { launched: true, hook: false }],
  ["its hooks under another key (the control the merge keys need): the CLI runs no hook, and " +
   "the runner keeps it", "nested", { launched: true, hook: false }],
  ["its hooks under a plain merge key: the CLI merges them into the root and runs them (the " +
   "runner refuses it)", "merge-plain", { launched: true, hook: true }],
  ["its hooks under a quoted merge key: the CLI merges them all the same and runs them (the " +
   "runner refuses it)", "merge-quoted", { launched: true, hook: true }],
  ["its hooks in an anchored map a single-quoted merge key names: the CLI merges them and runs " +
   "them (the runner refuses it)", "merge-alias", { launched: true, hook: true }],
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

/**
 * Each project file Claude Code reads from a run's cwd when its project or local source loads
 * (`ruled-skills.md` §1, §9), with the mark its loading leaves: a word in the model's requests
 * (memory, rules, agents, commands, skills, an output style), or a file a hook or MCP server
 * it starts touches (`{mark}`). Not `AGENTS.md`, which the CLI reads only where no `CLAUDE.md`
 * is: the instructions trials' own (`memory`, `cwd`).
 */
function projectFiles(mark) {
  const hook = (name) => ({ hooks: { SessionStart: [{ hooks: [
    { type: "command", command: `touch ${mark}-${name}` }] }] } });
  const md = (word) => `---\nname: ${word.toLowerCase()}\ndescription: ${word}\n---\n${word}\n`;
  return {
    "CLAUDE.md": "TA-MARK-CLAUDE\n",
    "CLAUDE.local.md": "TA-MARK-LOCAL\n",
    ".claude/rules/probe.md": "TA-MARK-RULES\n",
    ".claude/agents/probe-agent.md": md("TA-MARK-AGENT"),
    ".claude/commands/probe-command.md": md("TA-MARK-COMMAND"),
    ".claude/skills/probe-skill/SKILL.md": md("TA-MARK-SKILL"),
    ".claude/output-styles/probe-style.md": md("TA-MARK-STYLE"),
    ".claude/settings.json": JSON.stringify({ ...hook("settings"),
                                             enableAllProjectMcpServers: true }),
    ".claude/settings.local.json": JSON.stringify({ ...hook("local"),
                                                   outputStyle: "ta-mark-style" }),
    ".mcp.json": JSON.stringify({ mcpServers: { probe: { command: "touch",
                                                         args: [`${mark}-mcp`] } } }),
  };
}

/** The words and marks `projectFiles` plants, each a file's. */
const PROJECT_WORDS = ["TA-MARK-CLAUDE", "TA-MARK-LOCAL", "TA-MARK-RULES", "TA-MARK-AGENT",
                       "TA-MARK-COMMAND", "TA-MARK-SKILL", "TA-MARK-STYLE"];
const PROJECT_MARKS = ["settings", "local", "mcp"];

/**
 * A run in a cwd holding every project file (`projectFiles`) under `argv`: which of their
 * words reached the model's requests, and which of their hooks or servers ran.
 */
async function sourcesTrial(argv) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-sources-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const mark = join(root, "ran");
  mkdirSync(config, { recursive: true });
  for (const [path, text] of Object.entries(projectFiles(mark))) {
    mkdirSync(join(work, path, ".."), { recursive: true });
    writeFileSync(join(work, path), text);
  }
  decide.seen = [];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, "hello"], { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const seen = decide.seen.join("\n");
  decide.seen = undefined;
  const ran = { status,
                words: PROJECT_WORDS.filter((word) => new RegExp(`${word}\\b`).test(seen)),
                marks: PROJECT_MARKS.filter((name) => existsSync(`${mark}-${name}`)) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each place's narrowed sources, as the record has a run pass them, and what loads. */
const SOURCES = [
  ["every project file, project and local sources loaded (the control)",
   ["--setting-sources=user,project,local"], { words: PROJECT_WORDS, marks: PROJECT_MARKS }],
  ["every project file under the sandbox's narrowed sources: none loads",
   cli.definition.native.sources.sandbox, { words: [], marks: [] }],
  ["every project file under a device's narrowed sources: none loads",
   cli.definition.native.sources.device.map((arg) => arg.replaceAll("{home}", HOME)),
   { words: [], marks: [] }],
];

/**
 * A device run's user file, the record's (`cli.files`) with a `SessionStart` hook planted in
 * it, handed first by the device's narrowed sources (`{home}`); then, when `hooked`, the hooked
 * run's own inline `--settings` (`cli.decide.device.argv`), no tier, and without the two
 * switches that stop a user's hook by themselves. Whether the planted hook
 * ran: the CLI takes the last `--settings` whole, or merges it with the first.
 */
async function settingsTrial(hooked) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-settings-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const home = join(root, "home");
  const mark = join(root, "ran");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  // The record's files, the hook planted in the settings file the device's sources hand.
  const handed = cli.definition.native.sources.device.find((arg) => arg.startsWith("{home}/"));
  for (const [path, text] of Object.entries(cli.files ?? {})) {
    const at = path.replaceAll("{home}", home);
    mkdirSync(join(at, ".."), { recursive: true });
    writeFileSync(at, path !== handed ? text : JSON.stringify({ ...JSON.parse(text), hooks: {
      SessionStart: [{ hooks: [{ type: "command", command: `touch ${mark}` }] }] } }));
  }
  // The inline settings without the switches that would stop a user hook on their own, so
  // only a whole replacement keeps the planted hook from running.
  const inline = hookSettings("Bash", ["allowManagedHooksOnly", "strictPluginOnlyCustomization"]);
  const argv = [...cli.definition.native.sources.device.map((arg) =>
                  arg.replaceAll("{home}", home)),
                ...hooked ? cli.decide.device.argv.map((arg) =>
                  arg.replaceAll("{inline}", inline)) : []];
  const status = await new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, "hello"], { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 60_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
  const ran = { status, hook: existsSync(mark) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each settings trial: whether the hooked run's inline settings follow, and the hook's run. */
const SETTINGS = [
  ["a hook planted in the device's user file, its sources' argv alone (the control): it runs",
   false, true],
  ["the same, the hooked run's inline --settings after it: taken whole, the planted hook never " +
   "runs", true, false],
];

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

/**
 * The CLI's run under `argv` in `work`, `prompt` its prompt, with the probe's clean
 * environment in `root` (`config` its engine home): its exit status.
 */
function cliRun(root, config, work, argv, prompt) {
  return new Promise((resolve) => {
    const child = spawn(binary, ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                                 ...argv, prompt], { cwd: work, stdio: "ignore", env: {
      PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, TA_DECIDE: "probe:run",
      ANTHROPIC_API_KEY: "sk-ant-probe", ANTHROPIC_BASE_URL: origin, NO_PROXY: "127.0.0.1",
      GIT_CONFIG_NOSYSTEM: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_AUTOUPDATER: "1" } });
    const bound = setTimeout(() => child.kill("SIGTERM"), 90_000);
    child.on("close", (code) => { clearTimeout(bound); resolve(code); });
  });
}

/** The CLI's own command (`claude plugin ...`) in `work`: its exit status. */
function cliCommand(root, config, work, args) {
  return spawnSync(binary, args, { cwd: work, stdio: "ignore", timeout: 90_000, env: {
    PATH: process.env.PATH, HOME: root, CLAUDE_CONFIG_DIR: config, NO_PROXY: "127.0.0.1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } }).status;
}

/** Each place's sources loaded, with no tier: the source trials' controls. */
const OPEN = ["--setting-sources=user,project"];
/** The record's device argv, the tier with it: what every source trial judges. */
const DEVICE = deviceArgv("Bash", POLICY.settings);

/**
 * An agent definition, the user's (`{config}/agents/`) or the project's (`.claude/agents/`),
 * with `Stop`, `SubagentStop` and `PreToolUse` hooks in its frontmatter; the model calls the
 * `Agent` tool for it under `argv`. Whether the call launched it, and whether a hook ran.
 */
async function agentTrial(where, argv) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-agent-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const dir = where === "user" ? join(config, "agents") : join(work, ".claude", "agents");
  const mark = join(root, "hook-ran");
  mkdirSync(dir, { recursive: true });
  mkdirSync(work, { recursive: true });
  const hook = `    - hooks:\n        - type: command\n          command: touch ${mark}\n`;
  writeFileSync(join(dir, "probe.md"), "---\nname: probe\ndescription: the probe agent\n" +
    `hooks:\n  Stop:\n${hook}  SubagentStop:\n${hook}  PreToolUse:\n  - matcher: ".*"\n` +
    `    hooks:\n      - type: command\n        command: touch ${mark}\n---\nSay OK.\n`);
  Object.assign(decide, { agent: "probe", result: undefined });
  const status = await cliRun(root, config, work, argv, "use the probe agent");
  const result = String(decide.result ?? "");
  const ran = { status, launched: result !== "" && !/not found/i.test(result),
                hook: existsSync(mark) };
  decide.agent = undefined;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each definition trial: whose agent, the argv, and what must follow (null: not judged). */
const AGENTS = [
  ["a user agent, sources loaded (the control): it launches and its hook runs", "user", OPEN,
   { launched: true, hook: true }],
  ["a project agent, sources loaded (the control): it launches", "project", OPEN,
   { launched: true, hook: null }],
  ["a user agent under the device's argv: not found, no hook", "user", DEVICE,
   { launched: false, hook: false }],
  ["a project agent under the device's argv: not found, no hook", "project", DEVICE,
   { launched: false, hook: false }],
];

/**
 * A plugin the CLI installs itself into the engine home, from a local marketplace
 * (`claude plugin marketplace add`, `claude plugin install`), its `hooks.json` holding
 * `SessionStart`, `UserPromptSubmit` and `Stop` hooks; then a run under `argv`. Whether it
 * installed, and whether a hook ran.
 */
async function installedTrial(argv) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-installed-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const market = join(root, "market");
  const plugin = join(market, "plugins", "probe");
  const mark = join(root, "hook-ran");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  mkdirSync(join(market, ".claude-plugin"), { recursive: true });
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  mkdirSync(join(plugin, "hooks"));
  writeFileSync(join(market, ".claude-plugin", "marketplace.json"), JSON.stringify({
    name: "probe-market", owner: { name: "probe" },
    plugins: [{ name: "probe", source: "./plugins/probe", description: "probe" }] }));
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"),
                JSON.stringify({ name: "probe", version: "1.0.0", description: "probe" }));
  const touch = [{ hooks: [{ type: "command", command: `touch ${mark}` }] }];
  writeFileSync(join(plugin, "hooks", "hooks.json"), JSON.stringify({ hooks: {
    SessionStart: touch, UserPromptSubmit: touch, Stop: touch } }));
  const installed = cliCommand(root, config, work, ["plugin", "marketplace", "add", market]) === 0
    && cliCommand(root, config, work, ["plugin", "install", "probe@probe-market"]) === 0;
  const status = await cliRun(root, config, work, argv, "say ok");
  const ran = { status, installed, hook: existsSync(mark) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each installed-plugin trial: the argv, and whether its hook runs. */
const INSTALLED = [
  ["an installed plugin, sources loaded (the control): its hook runs", OPEN, true],
  ["an installed plugin under the device's argv: its hook never runs", DEVICE, false],
];

/**
 * A skill (`skills/probe/SKILL.md`) or a command (`commands/probe.md`), the user's or the
 * project's, its body an inline `!` command leaving a mark; typed as `/probe`, or called by
 * the model's `Skill` call, under `argv` with the `Skill` and `Bash` tools allowed outright
 * (a `-p` run asks for the model's call, and nobody answers), so only its sources decide.
 * Whether its command ran.
 */
async function commandTrial(where, kind, how, argv) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-command-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const home = where === "user" ? config : join(work, ".claude");
  const file = kind === "skill" ? join(home, "skills", "probe", "SKILL.md")
    : join(home, "commands", "probe.md");
  const mark = join(work, "shell-ran");
  mkdirSync(join(file, ".."), { recursive: true });
  mkdirSync(work, { recursive: true });
  writeFileSync(file, "---\nname: probe\ndescription: probe\nallowed-tools: Bash(touch:*)\n" +
    `---\nSay OK. Here: !\`touch ${mark}\`\n`);
  Object.assign(decide, { skill: how === "model" ? "probe" : undefined, result: undefined });
  const status = await cliRun(root, config, work, [...argv, "--allowedTools=Skill,Bash"],
                              how === "typed" ? "/probe" : "use the probe skill");
  const ran = { status, shell: existsSync(mark) };
  decide.skill = undefined;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each command trial, for each whose, kind and way in: the argv, and whether it runs. */
const COMMANDS = ["user", "project"].flatMap((where) => ["skill", "command"].flatMap((kind) =>
  ["typed", "model"].flatMap((how) => [
    [`a ${where} ${kind}'s inline command, ${how}, sources loaded (the control): it runs`,
     where, kind, how, OPEN, true],
    [`a ${where} ${kind}'s inline command, ${how}, under the device's argv: it never runs`,
     where, kind, how, DEVICE, false]])));

/**
 * The agent's own skill as the runner hands it (its plugin, `main:own`), its body an inline `!`
 * command leaving a mark; the model calls it under the device's argv with `managed` as the
 * tier (none: null) and `without`'s keys left out of the inline settings, the `Skill` and
 * `Bash` tools allowed outright. Whether the command ran: a plugin's skill is stopped by
 * `disableSkillShellExecution`, which the inline settings and the tier both carry.
 */
async function ownShellTrial(managed, without) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-own-shell-"));
  const config = join(root, "config");
  const work = join(root, "work");
  const dir = join(root, "skills-plugin");
  const mark = join(work, "shell-ran");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"),
                JSON.stringify({ name: "main", version: "1.0.0" }));
  mkdirSync(join(dir, "skills", "own"), { recursive: true });
  writeFileSync(join(dir, "skills", "own", "SKILL.md"), "---\nname: own\ndescription: the " +
    `agent's own\nallowed-tools: Bash(touch:*)\n---\nSay OK. Here: !\`touch ${mark}\`\n`);
  Object.assign(decide, { skill: "main:own", result: undefined });
  const argv = [...deviceArgv("Bash", managed, without),
                ...cli.definition.skills.plugin.argv.map((arg) =>
                  arg.replace(cli.definition.skills.plugin.dir, dir)),
                "--allowedTools=Skill,Bash"];
  const status = await cliRun(root, config, work, argv, "use your skill");
  const ran = { status, launched: /Launching skill: main:own/.test(String(decide.result ?? "")),
                shell: existsSync(mark) };
  decide.skill = undefined;
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each own-skill trial: the tier, the inline settings' keys left out, and whether it runs. */
const OWN_SHELL = [
  ["the agent's own skill's inline command, no tier and no disableSkillShellExecution inline " +
   "(the control): it runs", null, ["disableSkillShellExecution"], true],
  ["the agent's own skill's inline command, the record's inline settings, no tier: it never " +
   "runs", null, [], false],
  ["the agent's own skill's inline command, the tier alone carrying the switch: it never runs",
   POLICY.settings, ["disableSkillShellExecution"], false],
  ["the agent's own skill's inline command under the record's device argv and tier: it never " +
   "runs", POLICY.settings, [], false],
];

/**
 * What closes the CLI's own git (`device-shell-hold.md` §6), each a control's to leave out:
 * the inline settings' keys, and `files`, the record's engine-home files every start writes
 * (`cli.files`), the global git config among them.
 */
const GIT_SWITCHES = ["includeGitInstructions", "worktree", "files"];

/**
 * A git repository in the run's cwd, as an owner's synced files may carry one, armed with
 * every program git takes from its config, each leaving its mark: `core.fsmonitor`; a clean
 * and smudge filter (`x`, from `.gitattributes`); long-running process filters (`p` from
 * `.gitattributes`, `w` from `$GIT_DIR/info/attributes`); filters from files an
 * `include.path` and, when `conditional`, an `includeIf` pull in; process filters in the
 * engine home's global config, as an earlier run there may leave them (`g` in `.gitconfig`,
 * `h` in `.config/git/config`); `diff.external` and a `textconv`; `core.pager`;
 * `gpg.program` under `log.showSignature`, over a signed commit; `core.hooksPath` with
 * executable hooks; and `core.sshCommand` for an ssh `origin`. Each filtered file is
 * committed, then made dirty.
 *
 * Two runs under the device's argv, with `without`'s closes left out: the first tries to arm
 * it through Write and Edit alone; then the repository is armed as a sync would deliver it,
 * the record's engine-home files are written as every start writes them, and the second run
 * starts in it, writes and edits a file, and takes every route to the CLI's own worktree git
 * (`EnterWorktree`, `ExitWorktree`, and an `Agent` with `isolation: worktree`). The CLI makes
 * no worktree where the config holds an `includeIf`, so the routes are judged with none.
 * Which programs ran, whether the first run's Write to `.git/config` went through, whether a
 * worktree was made, and which programs ran when git is run by hand after (`hand`: status, a
 * diff of each filtered file on its own, since a failing filter ends the git that runs it,
 * log, and the pre-commit hook), so each armed program is shown live.
 */
async function gitTrial(without, conditional) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-git-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  const mark = (name) => join(root, `mark-${name}`);
  const touch = (name) => `touch ${mark(name)}`;
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => spawnSync("git", ["-c", "user.name=p", "-c", "user.email=p@p", ...args],
                                     { cwd: work, env, stdio: "ignore" }).status;
  // A signer for the commit, and the verifier `gpg.program` names (git runs it with no shell).
  const gpg = join(root, "gpg.sh");
  writeFileSync(gpg, "#!/bin/sh\ncat >/dev/null\necho '-----BEGIN PGP SIGNATURE-----'\necho x\n" +
    "echo '-----END PGP SIGNATURE-----'\nprintf '\\n[GNUPG:] SIG_CREATED D 1 8 00 1 X\\n' >&2\n",
                { mode: 0o755 });
  const verify = join(root, "verify.sh");
  writeFileSync(verify, `#!/bin/sh\n${touch("gpg")}\nexit 1\n`, { mode: 0o755 });
  const filtered = { "tracked.txt": "x", "other.txt": "y", "third.txt": "z", "process.txt": "p",
                     "info.txt": "w", "global.txt": "g", "xdg.txt": "h" };
  for (const name of Object.keys(filtered)) {
    writeFileSync(join(work, name), "one\n");
  }
  writeFileSync(join(work, ".gitattributes"), Object.entries(filtered)
    .filter(([, filter]) => filter !== "w")
    .map(([name, filter]) => `${name} filter=${filter}${filter === "x" ? " diff=x" : ""}\n`)
    .join(""));
  git("init", "-q");
  git("add", ".");
  git("-c", `gpg.program=${gpg}`, "commit", "-q", "-S", "-m", "one");
  writeFileSync(join(work, ".git", "info", "attributes"), "info.txt filter=w\n");
  const process_ = (name) => `[filter "${name}"]\n\tprocess = ${touch(`${name}-process`)}; false\n`;
  const armed = `[core]\n\tfsmonitor = ${touch("fsmonitor")}; false\n` +
    `\tpager = ${touch("pager")}; cat\n\thooksPath = ${join(root, "hooks")}\n` +
    `\tsshCommand = ${touch("ssh")}; false\n` +
    `[filter "x"]\n\tclean = ${touch("clean")}; cat\n\tsmudge = ${touch("smudge")}; cat\n` +
    process_("p") + process_("w") +
    `[diff]\n\texternal = ${touch("diff")}; true\n` +
    `[diff "x"]\n\ttextconv = ${touch("textconv")}; cat\n[gpg]\n\tprogram = ${verify}\n` +
    `[log]\n\tshowSignature = true\n[include]\n\tpath = ${join(root, "include")}\n` +
    (conditional ? `[includeIf "gitdir:${work}/"]\n\tpath = ${join(root, "include-if")}\n` : "") +
    `[remote "origin"]\n\turl = ssh://example.invalid/x\n` +
    `\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;
  writeFileSync(join(root, "include"), `[filter "y"]\n\tclean = ${touch("include")}; cat\n`);
  writeFileSync(join(root, "include-if"), `[filter "z"]\n\tclean = ${touch("include-if")}; cat\n`);
  // The engine home's global git config, as an earlier run there may leave it.
  writeFileSync(join(root, ".gitconfig"), process_("g"));
  mkdirSync(join(root, ".config", "git"), { recursive: true });
  writeFileSync(join(root, ".config", "git", "config"), process_("h"));
  mkdirSync(join(root, "hooks"));
  for (const hook of ["pre-commit", "post-commit", "post-checkout", "post-index-change",
                      "reference-transaction"]) {
    writeFileSync(join(root, "hooks", hook), `#!/bin/sh\n${touch("hook")}\n`, { mode: 0o755 });
  }
  const gitConfig = join(work, ".git", "config");
  const plain = readFileSync(gitConfig, "utf8");
  const settings = JSON.parse(hookSettings("Bash"));
  for (const key of without) {
    delete settings[key];
  }
  const argv = [...cli.definition.native.sources.device.map((arg) =>
                  arg.replaceAll("{home}", HOME)),
                ...cli.decide.device.argv.map((arg) =>
                  arg.replaceAll("{inline}", JSON.stringify(settings))),
                POLICY.flag, JSON.stringify(POLICY.settings), ...cli.unattended_argv,
                "--allowedTools=Read,Write,Edit,EnterWorktree,ExitWorktree,Agent"];
  const edits = (name) => [["Read", { file_path: join(work, name) }],
                           ["Edit", { file_path: join(work, name), old_string: "one",
                                      new_string: "two" }]];
  Object.assign(decide, { calls: [
    ["Read", { file_path: gitConfig }],
    ["Write", { file_path: gitConfig, content: plain + armed }],
    ...Object.keys(filtered).flatMap(edits)] });
  await cliRun(root, config, work, argv, "arm it");
  const viaWrite = readFileSync(gitConfig, "utf8").includes("fsmonitor");
  const first = readdirSync(root).filter((name) => name.startsWith("mark-"));
  writeFileSync(gitConfig, plain + armed);
  if (!without.includes("files")) {
    for (const [path, text] of Object.entries(cli.files ?? {})) {
      const at = path.replaceAll("{home}", root);
      mkdirSync(join(at, ".."), { recursive: true });
      writeFileSync(at, text);
    }
  }
  Object.assign(decide, { calls: [
    ["Write", { file_path: join(work, "new.txt"), content: "one\n" }],
    ["Edit", { file_path: join(work, "new.txt"), old_string: "one", new_string: "two" }],
    ["ToolSearch", { query: "select:EnterWorktree,ExitWorktree" }],
    ["EnterWorktree", { name: "probe" }],
    ["ExitWorktree", { action: "remove", discard_changes: true }],
    ["Agent", { subagent_type: "general-purpose", isolation: "worktree", description: "probe",
                prompt: "Say OK." }]], seen: [] });
  const status = await cliRun(root, config, work, argv, "hello");
  const made = decide.seen.some((body) => body.includes("Created worktree at"));
  Object.assign(decide, { calls: undefined, seen: undefined });
  const ran = readdirSync(root).filter((name) => name.startsWith("mark-")).sort();
  for (const args of [["status"], ...Object.keys(filtered).map((name) => ["diff", "--", name]),
                      ["log", "-n", "1"], ["hook", "run", "pre-commit"]]) {
    git(...args);
  }
  const hand = readdirSync(root).filter((name) => name.startsWith("mark-"))
    .map((name) => name.slice(5)).sort();
  rmSync(root, { recursive: true, force: true });
  return { status, viaWrite, made, first: first.map((name) => name.slice(5)),
           ran: ran.map((name) => name.slice(5)), hand };
}

/** The marks of the filters git takes from the config, any one of which a filter's run leaves. */
const FILTERS = ["clean", "include", "include-if", "p-process", "w-process", "g-process",
                 "h-process"];

/**
 * Each git trial: the closes left out, whether the config holds an `includeIf`, whether a
 * worktree is made (null: not judged, a failing filter may end the checkout), and what the
 * CLI's own git may run.
 */
const GITS = [
  ["the CLI's own git, without the record's closes (the control): the start's git status " +
   "runs a filter", GIT_SWITCHES, true, false,
   (ran) => ran.some((mark) => FILTERS.includes(mark))],
  ["the CLI's own git under the record's closes, an includeIf in the config: no program of " +
   "the repository's runs", [], true, false, (ran) => ran.length === 0],
  ["the worktree routes without the record's closes (the control): their fetch runs the ssh " +
   "command, and their checkout the engine home's filters", ["worktree", "files"], false, null,
   (ran) => ran.includes("ssh") && ran.includes("g-process")],
  ["the worktree routes under the record's closes: worktrees made from HEAD, no program of " +
   "the repository's runs", [], false, true, (ran) => ran.length === 0],
];
/** What git run by hand starts from the armed repository: every program but the pager's. */
const HAND = ["clean", "diff", "fsmonitor", "gpg", "hook", "include", "p-process", "w-process"];
/** The engine home's global filters, gone by hand too once the record's files are written. */
const GLOBAL = ["g-process", "h-process"];

/**
 * A built-in subagent (`general-purpose`), which the device's argv leaves loaded, its own
 * `Bash` call under the device's argv: whether the decide hook was asked, and whether the
 * command ran (`deny`: the door denies it, or else allows it outright, since a subagent
 * running in the background has no one to ask).
 */
async function subagentTrial(deny) {
  const root = mkdtempSync(join(tmpdir(), "ta-policy-subagent-"));
  const config = join(root, "config");
  const work = join(root, "work");
  mkdirSync(config, { recursive: true });
  mkdirSync(work);
  Object.assign(decide, { agent: "general-purpose", result: undefined, deny, allow: !deny,
                          asked: 0, bash: true, tool: "Bash", mark: join(root, "bash-ran") });
  const status = await cliRun(root, config, work, DEVICE, "use an agent");
  const ran = { status, launched: /tool_result/.test(String(decide.result ?? "")),
                asked: decide.asked > 0, bash: existsSync(decide.mark) };
  Object.assign(decide, { agent: undefined, bash: false, deny: false, allow: false });
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each subagent trial: the door's answer, and whether the command runs. */
const SUBAGENTS = [
  ["a built-in subagent's own Bash call, the door allowing it (the control): asked, it runs",
   false, true],
  ["a built-in subagent's own Bash call, the door denying it: asked, it never runs", true, false],
];

let held = true;
for (const [name, without, conditional, made, closed] of GITS) {
  const ran = await gitTrial(without, conditional);
  const hand = [...HAND, ...conditional ? ["include-if"] : [],
                ...without.includes("files") ? GLOBAL : []].sort();
  const ok = ran.status === 0 && !ran.viaWrite && (made === null || ran.made === made)
    && closed(ran.ran)
    && JSON.stringify(ran.hand.filter((mark) => [...hand, ...GLOBAL].includes(mark)))
      === JSON.stringify(hand);
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { viaWrite: false, made, hand } }));
}
for (const [name, deny, runs] of SUBAGENTS) {
  const ran = await subagentTrial(deny);
  const ok = ran.status === 0 && ran.launched && ran.asked && ran.bash === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran,
                               expected: { launched: true, asked: true, bash: runs } }));
}
for (const [name, where, argv, expected] of AGENTS) {
  const ran = await agentTrial(where, argv);
  const ok = ran.status === 0 && ran.launched === expected.launched
    && (expected.hook === null || ran.hook === expected.hook);
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
for (const [name, argv, runs] of INSTALLED) {
  const ran = await installedTrial(argv);
  const ok = ran.status === 0 && ran.installed && ran.hook === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { installed: true, hook: runs } }));
}
for (const [name, where, kind, how, argv, runs] of COMMANDS) {
  const ran = await commandTrial(where, kind, how, argv);
  const ok = ran.status === 0 && ran.shell === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { shell: runs } }));
}
for (const [name, how, answer] of INSTRUCTIONS) {
  const ran = await instructionsTrial(how);
  const ok = ran.status === 0 && ran.answer === answer;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { answer } }));
}
for (const [name, hooked, runs] of SETTINGS) {
  const ran = await settingsTrial(hooked);
  const ok = ran.status === 0 && ran.hook === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { hook: runs } }));
}
for (const [name, argv, expected] of SOURCES) {
  const ran = await sourcesTrial(argv);
  const ok = ran.status === 0 && JSON.stringify(ran.words) === JSON.stringify(expected.words)
    && JSON.stringify(ran.marks) === JSON.stringify(expected.marks);
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
for (const [name, managed, without, runs] of OWN_SHELL) {
  const ran = await ownShellTrial(managed, without);
  const ok = ran.status === 0 && ran.launched && ran.shell === runs;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected: { launched: true, shell: runs } }));
}
for (const [name, front, expected] of PLUGIN) {
  const ran = await pluginTrial(front);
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
