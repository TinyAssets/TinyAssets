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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RECORD = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "sources", "records",
                    "claude-code.json");
const cli = JSON.parse(readFileSync(RECORD, "utf8")).cli;
const POLICY = cli.decide.device.policy;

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
  if (spawnSync("tar", ["-xzf", tarball, "-C", dir]).status !== 0) {
    throw new Error(`could not unpack ${tarball}`);
  }
  return join(dir, "package", cli.install.bin);
}

const binary = process.argv[2] ?? pinned();

const sse = (events) => events.map(([name, data]) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const url = request.url ?? "";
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
  allowManagedHooksOnly: { hook: false, shell: true, plugin: false },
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
  ["the record's whole tier, as a device's run passes it", POLICY.settings,
   { hook: false, shell: false, plugin: false }],
];

let held = true;
for (const [name, managed, expected] of TRIALS) {
  const ran = await trial(managed);
  const ok = ran.status === 0 && ran.hook === expected.hook && ran.shell === expected.shell
    && ran.plugin === expected.plugin;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
server.close();
process.exit(held ? 0 : 1);
