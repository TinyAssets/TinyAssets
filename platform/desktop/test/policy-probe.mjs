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
// It prints one JSON line a trial and exits 0 only when every trial is as expected.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [binary] = process.argv.slice(2);
if (binary === undefined) {
  console.error("policy-probe.mjs <claude binary>");
  process.exit(2);
}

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
  writeFileSync(join(config, "settings.json"), JSON.stringify({ disableAllHooks: false, hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command: `touch ${hookMark}` }] }],
    SessionStart: [{ hooks: [{ type: "command", command: `touch ${hookMark}` }] }] } }));
  writeFileSync(join(config, "skills", "probe", "SKILL.md"), "---\nname: probe\n" +
    "description: probe\nallowed-tools: Bash(touch:*)\n---\nSay OK. Here: !`touch " +
    `${shellMark}\`\n`);
  const args = ["-p", "--output-format", "json", "--model", "claude-sonnet-4-5",
                "--setting-sources", "user",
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
  const ran = { status, hook: existsSync(hookMark), shell: existsSync(shellMark) };
  rmSync(root, { recursive: true, force: true });
  return ran;
}

/** Each trial: its parent tier, and what may run under it. */
const TRIALS = [
  ["none: the user's hook and the skill's command both run", null,
   { hook: true, shell: true }],
  ["allowManagedHooksOnly", { allowManagedHooksOnly: true }, { hook: false, shell: true }],
  ["disableSkillShellExecution", { disableSkillShellExecution: true },
   { hook: true, shell: false }],
  ["strictPluginOnlyCustomization", { strictPluginOnlyCustomization: ["hooks"] },
   { hook: false, shell: true }],
  ["all three, as a device's run passes them",
   { allowManagedHooksOnly: true, disableSkillShellExecution: true,
     strictPluginOnlyCustomization: ["hooks"] }, { hook: false, shell: false }],
];

let held = true;
for (const [name, managed, expected] of TRIALS) {
  const ran = await trial(managed);
  const ok = ran.status === 0 && ran.hook === expected.hook && ran.shell === expected.shell;
  held &&= ok;
  console.log(JSON.stringify({ trial: name, ok, ran, expected }));
}
server.close();
process.exit(held ? 0 : 1);
