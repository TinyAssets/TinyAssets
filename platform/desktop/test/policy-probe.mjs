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
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RECORD = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "sources", "records",
                    "claude-code.json");
const cli = JSON.parse(readFileSync(RECORD, "utf8")).cli;
const POLICY = cli.decide.device.policy;

/** Throws unless `bytes` are the ones the lockfile's `entry` names for `name`. */
function lockfiled(name, entry, bytes) {
  const [algorithm, digest] = String(entry?.integrity ?? "").split("-");
  const actual = createHash(algorithm ?? "sha512").update(bytes).digest("base64");
  if (entry === undefined || actual !== digest) {
    throw new Error(`${name} is not the lockfile's bytes`);
  }
}

/** The record's pinned CLI for this system, fetched from npm into a folder of its own. */
function pinned() {
  const dir = mkdtempSync(join(tmpdir(), "ta-policy-cli-"));
  const name = `${cli.install.package}-${process.platform}-${process.arch}@${cli.install.version}`;
  const packed = spawnSync("npm", ["pack", name, "--silent", "--pack-destination", dir],
                           { encoding: "utf8" });
  if (packed.status !== 0) {
    throw new Error(`npm pack ${name} failed: ${packed.stderr}`);
  }
  const tarball = join(dir, packed.stdout.trim().split("\n").at(-1));
  // The bytes a run installs: the lockfile's integrity for this package, or no probe.
  const lock = JSON.parse(readFileSync(join(dirname(RECORD), "..", "locks", "claude-code",
                                            "package-lock.json"), "utf8"));
  const entry = lock.packages?.[`node_modules/${name.slice(0, name.lastIndexOf("@"))}`];
  const bytes = readFileSync(tarball);
  // The check refuses other bytes: one flipped byte of the same tarball.
  const flipped = Buffer.from(bytes);
  flipped[flipped.length - 1] ^= 1;
  let refused = false;
  try { lockfiled(name, entry, flipped); } catch { refused = true; }
  if (!refused) {
    throw new Error("the lockfile check let other bytes through");
  }
  lockfiled(name, entry, bytes);
  if (spawnSync("tar", ["-xzf", tarball, "-C", dir]).status !== 0) {
    throw new Error(`could not unpack ${tarball}`);
  }
  return join(dir, "package", cli.install.bin);
}

const binary = process.argv[2] ?? pinned();

const sse = (events) => events.map(([name, data]) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
/** The fake decide door's state, a trial's own: whether it denies, and how often it was asked. */
const decide = { deny: false, asked: 0, bash: false };

const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const url = request.url ?? "";
    // The decide door: each ask counted, answered as the trial says (the record's deny, or
    // nothing, which lets the call be).
    if (url.startsWith("/decide")) {
      decide.asked += 1;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(decide.deny ? cli.decide.runs.http.deny.replace("{reason}", "probe") : "{}");
      return;
    }
    if (url.includes("count_tokens")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ input_tokens: 1 }));
      return;
    }
    if (!url.includes("/v1/messages")) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end("{}");
      return;
    }
    let asked = {};
    try {
      asked = JSON.parse(body);
    } catch {
      asked = {};
    }
    const model = asked.model ?? "probe";
    const usage = { input_tokens: 1, output_tokens: 1 };
    const message = { id: "msg_probe", type: "message", role: "assistant", model };
    if (asked.stream !== true) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ...message, content: [{ type: "text", text: "OK" }],
                                    stop_reason: "end_turn", stop_sequence: null, usage }));
      return;
    }
    const answered = JSON.stringify(asked.messages ?? []).includes("tool_result");
    const skillTool = (asked.tools ?? []).some((tool) => tool.name === "Skill");
    if (decide.skill !== undefined && skillTool && !answered) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(sse([
        ["message_start", { type: "message_start", message: { ...message, content: [],
                                                              stop_reason: null,
                                                              stop_sequence: null, usage } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: {
          type: "tool_use", id: "toolu_skill", name: "Skill", input: {} } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: {
          type: "input_json_delta", partial_json: JSON.stringify({ skill: decide.skill }) } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta",
                            delta: { stop_reason: "tool_use", stop_sequence: null },
                            usage: { output_tokens: 1 } }],
        ["message_stop", { type: "message_stop" }]]));
      return;
    }
    if (decide.bash && !answered) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(sse([
        ["message_start", { type: "message_start", message: { ...message, content: [],
                                                              stop_reason: null,
                                                              stop_sequence: null, usage } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: {
          type: "tool_use", id: "toolu_probe", name: decide.tool, input: {} } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: {
          type: "input_json_delta", partial_json: JSON.stringify(decide.tool === "Bash"
            ? { command: `touch ${decide.mark}`, description: "probe" }
            : { file_path: decide.mark, content: "probe" }) } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta",
                            delta: { stop_reason: "tool_use", stop_sequence: null },
                            usage: { output_tokens: 1 } }],
        ["message_stop", { type: "message_stop" }]]));
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(sse([
      ["message_start", { type: "message_start", message: { ...message, content: [],
                                                            stop_reason: null,
                                                            stop_sequence: null, usage } }],
      ["content_block_start", { type: "content_block_start", index: 0,
                                content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0,
                                delta: { type: "text_delta", text: "OK" } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta",
                          delta: { stop_reason: "end_turn", stop_sequence: null },
                          usage: { output_tokens: 1 } }],
      ["message_stop", { type: "message_stop" }]]));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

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
  const settings = JSON.parse(cli.decide.template.replaceAll("{matcher}", `^(?:${tool})$`)
    .replaceAll("{decide_url}", `${origin}/decide`).replaceAll("{decide_header}", "x-ta-decide")
    .replaceAll("{decide_env}", "TA_DECIDE"));
  for (const key of without) {
    delete settings[key];
  }
  return JSON.stringify(settings);
}

/**
 * A device run's own argv, as the runner places it (`core/engine.ts` `placed`): the record's
 * device argv with `{inline}` the decide hook's settings for `tool`, then the policy flag with
 * `managed` (none: null, the controls').
 */
function deviceArgv(tool, managed, without = []) {
  return [...cli.decide.device.argv.map((arg) =>
    arg.replaceAll("{inline}", hookSettings(tool, without))),
          ...managed === null ? [] : [POLICY.flag, JSON.stringify(managed)]];
}

/** `prompt` as the runner hands it (`core/engine.ts` `asText`, the record's `commands`). */
function asText(prompt) {
  const commands = cli.engine.commands;
  return commands !== undefined && prompt.startsWith(commands.lead)
    ? `${commands.pad}${prompt}` : prompt;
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
const BUNDLED = [
  ["the model's Skill call, no kill switch (the control)", "review it",
   deviceArgv("Bash", POLICY.settings, ["disableBundledSkills"]), "security-review", true],
  ["the model's Skill call, under the record's template", "review it",
   deviceArgv("Bash", POLICY.settings), "security-review", false],
  ["a prompt that starts with a slash command, under the record's template (the control)",
   "/security-review", deviceArgv("Bash", POLICY.settings), undefined, true],
  ["that prompt as the runner hands it, under the record's template",
   asText("/security-review"), deviceArgv("Bash", POLICY.settings), undefined, false],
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
