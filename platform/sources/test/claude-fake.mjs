// The pinned Claude Code a probe runs, and the fake Messages API and decide door it runs
// against, on loopback: shared by the policy probe (`policy-probe.mjs`, the device's argv) and
// the sandbox's root tier (`sandbox/runner/managed.test.ts`, its managed file), both of whose
// layers may import the source records' tests, so the bytes
// they judge are fetched and checked one way (the lockfile's integrity) and the model behaves
// one way. `decide` is the fake's state, a trial's own: whether the door denies, how often it
// was asked, and whether the model calls Bash (or `tool`), the `Agent` tool (`agent`, the
// subagent type), `skill`, or a queue of calls (`calls`); and whether its auto-mode classifier
// allows every action (`allowAll`).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { temporaryFolder } from "./temporary.mjs";

export const RECORD = join(dirname(fileURLToPath(import.meta.url)), "..", "records",
                           "claude-code.json");
export const cli = JSON.parse(readFileSync(RECORD, "utf8")).cli;

/** Throws unless `bytes` are the ones the lockfile's `entry` names for `name`. */
function lockfiled(name, entry, bytes) {
  const [algorithm, digest] = String(entry?.integrity ?? "").split("-");
  const actual = createHash(algorithm ?? "sha512").update(bytes).digest("base64");
  if (entry === undefined || actual !== digest) {
    throw new Error(`${name} is not the lockfile's bytes`);
  }
}

/**
 * The record's pinned CLI for this system, fetched from npm into a folder of its own, removed
 * when the process ends (`temporaryFolder`).
 */
export function pinned() {
  const dir = temporaryFolder("ta-policy-cli-");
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


/** The auto-mode classifier's shapes (2.1.309): what its prompt names, and what allows. */
const ALLOWS = [{ asked: "<block>no</block>", said: "<block>no</block>" },
                { asked: "<severity>N</severity>", said: "<severity>0</severity>" }];

const sse = (events) => events.map(([name, data]) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
/** The fake decide door's state, a trial's own: whether it denies, and how often it was asked. */
export const decide = { deny: false, asked: 0, bash: false };

export const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const url = request.url ?? "";
    // The decide door: each ask counted, answered as the trial says (the record's deny; its
    // shape saying allow, `allow`, which no permission prompt follows; or nothing, which
    // leaves the call to the session's own permissions).
    if (url.startsWith("/decide")) {
      decide.asked += 1;
      const deny = cli.decide.runs.http.deny.replace("{reason}", "probe");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(decide.deny ? deny
        : decide.allow ? deny.replace('"permissionDecision": "deny"', '"permissionDecision": "allow"')
          : "{}");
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
    decide.seen?.push(body);  // a trial's own record of what the model was asked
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
      // The auto-mode classifier's request names the answer that allows the action, in one of
      // the shapes 2.1.309 asks for; a trial that allows every action gives it.
      const system = JSON.stringify(asked.system ?? "");
      const allows = decide.allowAll === true
        ? ALLOWS.find((answer) => system.includes(answer.asked))?.said : undefined;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ...message, content: [{ type: "text", text: allows ?? "OK" }],
                                    stop_reason: "end_turn", stop_sequence: null, usage }));
      return;
    }
    const answered = JSON.stringify(asked.messages ?? []).includes("tool_result");
    const offered = (name) => (asked.tools ?? []).some((tool) => tool.name === name);
    /** The model's one call of `name` with `input`, streamed. */
    const call = (id, name, input) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(sse([
        ["message_start", { type: "message_start", message: { ...message, content: [],
                                                              stop_reason: null,
                                                              stop_sequence: null, usage } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: {
          type: "tool_use", id, name, input: {} } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: {
          type: "input_json_delta", partial_json: JSON.stringify(input) } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta",
                            delta: { stop_reason: "tool_use", stop_sequence: null },
                            usage: { output_tokens: 1 } }],
        ["message_stop", { type: "message_stop" }]]));
    };
    if (decide.skill !== undefined && offered("Skill") && !answered) {
      call("toolu_skill", "Skill", { skill: decide.skill });
      return;
    }
    // A subagent's own requests are offered no agent tool, so only the main loop calls it.
    const agentTool = ["Agent", "Task"].find(offered);
    if (decide.agent !== undefined && agentTool !== undefined && !answered) {
      call("toolu_agent", agentTool, { description: "probe", prompt: "Say OK.",
                                       subagent_type: decide.agent });
      return;
    }
    if ((decide.skill !== undefined || decide.agent !== undefined) && answered) {
      decide.result = JSON.stringify(asked.messages).match(/tool_result.{0,400}/)?.[0];
    }
    // A trial's queue of calls (`[name, input]`), one a request, in order, then text.
    if (decide.calls !== undefined && decide.calls.length > 0) {
      const [name, input] = decide.calls.shift();
      call(`toolu_${decide.calls.length}`, name, input);
      return;
    }
    if (decide.bash && !answered) {
      call("toolu_probe", decide.tool, decide.tool === "Bash"
        ? { command: `touch ${decide.mark}`, description: "probe" }
        : { file_path: decide.mark, content: "probe" });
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
                                delta: { type: "text_delta", text: answerOf(asked) } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta",
                          delta: { stop_reason: "end_turn", stop_sequence: null },
                          usage: { output_tokens: 1 } }],
      ["message_stop", { type: "message_stop" }]]));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
export const origin = `http://127.0.0.1:${server.address().port}`;

/**
 * The record's decide template filled as a run's (`{matcher}` for `tool`, its door the
 * fake's), with `without`'s keys left out (a control's): the device's inline `--settings`, or
 * the sandbox's managed file.
 */
export function template(tool, without = []) {
  const settings = JSON.parse(cli.decide.template.replaceAll("{matcher}", `^(?:${tool})$`)
    .replaceAll("{decide_url}", `${origin}/decide`).replaceAll("{decide_header}", "x-ta-decide")
    .replaceAll("{decide_env}", "TA_DECIDE"));
  for (const key of without) {
    delete settings[key];
  }
  return JSON.stringify(settings);
}

/**
 * The fake model's answer: "OK", or, as a model would follow an instruction its system prompt
 * gives it, the word an `ANSWER-WITH: <WORD>` line there names. Only the system prompt counts,
 * never the messages (where project memory lands), so a trial tells the two apart.
 */
export function answerOf(asked) {
  const system = JSON.stringify(asked.system ?? "");
  return /ANSWER-WITH: ([A-Z]+)/.exec(system)?.[1] ?? "OK";
}
