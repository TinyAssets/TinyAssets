/**
 * Runs at the doors, in workerd, through the real owner Worker with a recording
 * fake behind its `SANDBOX` (`vitest.config.ts`): the run tools on `/mcp` and `/api`, the owner's
 * `/app/api/agent/*` routes, the tier numbers the control record holds, a run's own MCP door
 * and event door on the egress host, the sandbox's sign-in report door, and the owner
 * app's live socket on a conversation
 * (A6's ticket, binder path and sign-out, salvaged: a ticket is single-use, a bearer opens
 * nothing, and a sign-out closes exactly its device's sockets).
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it } from "vitest";

import { Refusal } from "../../contract/src/refusal";
import {
  DECIDE_HEADER, decideDoor, EGRESS_ORIGIN, egressTokenOf, GENERATION_HEADER, RUN_HEADER,
  RUNNER_HEADER, SANDBOX_HEADER,
} from "../../contract/src/egress";
import { SOCKET_VERSION, TICKET_REFUSED } from "../../contract/src/socket-shape";
import { profileNames } from "../../contract/src/doors";
import { EVENT_FRAMES_MAX } from "../../contract/src/run-events";
import { secretOf, until } from "../../ci/workerd";
import {
  answerOf, appPost, call, connect, crossed, defineMain, letKeysRun, OPEN, ownDoor, reached,
  recorded, refuseOnce, registerClient, rpcBody, serveFirstPartyDocument, setControl,
  signInApp, type Tokens, url,
} from "./support";
import type { SandboxStart } from "../../contract/src/sandbox";

/** The run doors' tools: what a run's own MCP door never serves. */
const RUN_TOOLS: readonly string[] = Object.freeze(["converse", "run_start", "run_status",
                                                    "run_cancel"]);

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

const SIGNED_IN = Object.freeze({ engine: "claude-code",
                                  scopes: ["read_files", "read_collections"] });

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  restore();
  restore = serveFirstPartyDocument();
});

/** A signed-in owner whose `main` agent is Claude Code on its own sign-in. */
async function owned(file: Record<string, unknown> = SIGNED_IN) {
  const who = owner();
  const app = await signInApp({ owner: who });
  await defineMain(who, app, file);
  return { who, app };
}

/**
 * A signed-in owner whose `main` agent runs pi on the owner's own key, by the owner's choice
 * that a key runs when no plan can: an outside client's run spends it, its sandbox holding no
 * login (a login is never copied between sandboxes).
 */
async function ownedOnKey() {
  const who = owner();
  const app = await signInApp({ owner: who });
  const connected = await appPost("connections/key", app.access_token, app.session,
                                  { source: "groq", key: `gsk-good-${crypto.randomUUID()}` });
  expect(connected.status).toBe(200);
  await letKeysRun(app);
  await defineMain(who, app, { engine: "pi", scopes: ["read_files", "read_collections"] });
  return { who, app };
}

/** The recorded starts of `who`'s object. */
async function starts(who: string): Promise<SandboxStart[]> {
  return (await recorded(who)).starts;
}

/** Each lease's egress token and runner secret, as the start that opened it got them. */
const TOKENS = new Map<string, { egress: string; runner: string }>();

function tokenOf(start: SandboxStart): string {
  if (start.tokens !== null) {
    TOKENS.set(start.lease.lease_id, { egress: egressTokenOf(start.network!.network)!,
                                       runner: start.tokens.runner_token });
  }
  return TOKENS.get(start.lease.lease_id)!.egress;
}

/** The runner's own secret, as its event and sign-in posts present it. */
function runnerOf(start: SandboxStart): Record<string, string> {
  tokenOf(start);
  return { [RUNNER_HEADER]: TOKENS.get(start.lease.lease_id)!.runner };
}

async function mcpClient(fetcher: typeof fetch, at: string,
                         headers: Record<string, string>): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" },
                            { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(at), {
    fetch: fetcher, requestInit: { headers } }));
  return client;
}

/** An outside client's MCP session on `/mcp`. */
function outside(tokens: Tokens): Promise<Client> {
  return mcpClient((input, init) => call(new Request(input, init)), url("/mcp"),
                   { Authorization: `Bearer ${tokens.access_token}` });
}

/** A run's engine's MCP session on its own door, its egress token set as E2B's transform. */
function engine(start: SandboxStart): Promise<Client> {
  return mcpClient((input, init) => call(new Request(input, init)), start.urls.mcp,
                   { [SANDBOX_HEADER]: tokenOf(start), [GENERATION_HEADER]: "1" });
}

/** The runner's report of its run's frames, on its event door. */
function report(start: SandboxStart, body: unknown): Promise<Response> {
  return call(new Request(`${EGRESS_ORIGIN}/r/${start.run}/events`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", [SANDBOX_HEADER]: tokenOf(start),
               [GENERATION_HEADER]: "1", ...runnerOf(start) } }));
}

function structured(result: unknown): Record<string, unknown> {
  return answerOf(result);
}

describe("the run tools", () => {
  it("start, read and cancel a run over MCP, each client held to its own", async () => {
    const { who } = await ownedOnKey();
    const client = await outside(await connect(await registerClient(), { owner: who }));
    const { tools } = await client.listTools();
    expect(RUN_TOOLS.filter((name) => tools.some((tool) => tool.name === name)))
      .toEqual(RUN_TOOLS);
    const run = structured(await client.callTool({ name: "converse", arguments: {
      message: "hello", client_send_id: "c-1" } }));
    expect(run).toMatchObject({ state: "running", initiator: "client", agent: "main" });
    expect((await starts(who)).map((start) => start.prompt)).toEqual(["hello"]);
    expect(structured(await client.callTool({ name: "run_status",
                                              arguments: { run_id: run["run_id"] } })))
      .toMatchObject({ run_id: run["run_id"], state: "running" });
    // Another client of the owner's reads none of this one's runs.
    const other = await outside(await connect(await registerClient("Dot"), { owner: who }));
    const peeked = await other.callTool({ name: "run_status",
                                         arguments: { run_id: run["run_id"] } });
    expect(peeked.isError).toBe(true);
    expect(JSON.stringify(peeked.content)).toContain("no_run");
    const cancelled = structured(await client.callTool({ name: "run_cancel",
                                                         arguments: { run_id: run["run_id"] } }));
    expect(cancelled).toMatchObject({ run_id: run["run_id"] });
    await client.close();
    await other.close();
  });

  it("are refused without the control record's tier numbers, and held to its sandboxes",
     async () => {
    const { who, app } = await owned();
    await setControl({ ...OPEN, tiers: undefined });
    const unread = await appPost("agent/submit", app.access_token, null,
                                 { message: "x", client_send_id: "t-1" });
    expect(unread.status).toBe(403);
    expect(await unread.json()).toEqual({ error: expect.stringMatching(/^tier_unread/) });
    // The founder edits the record: one sandbox at once on the free tier, which every run of
    // the owner's own work joins.
    await setControl({ ...OPEN, tiers: { free: { sandboxes: 1, storage_bytes: 1 },
                                         paid: { sandboxes: 2, storage_bytes: 1 } } });
    for (const send of ["t-2", "t-3"]) {
      const sent = await appPost("agent/submit", app.access_token, null,
                                 { message: "x", client_send_id: send });
      expect([sent.status, await sent.json()])
        .toEqual([200, expect.objectContaining({ state: "running", place: "sandbox" })]);
    }
    expect(await starts(who)).toHaveLength(2);
  });
});

describe("the owner's /app/api/agent/* routes", () => {
  it("submit, read, cancel and schedule runs", async () => {
    const { who, app } = await owned();
    const submitted = await appPost("agent/submit", app.access_token, null,
                                    { message: "hi", client_send_id: "a-1" });
    expect(submitted.status).toBe(200);
    const run = await submitted.json<{ run_id: string; conversation_id: string }>();
    const status = await appPost("agent/status", app.access_token, null, { run_id: run.run_id });
    expect(await status.json()).toMatchObject({ run_id: run.run_id, state: "running" });
    const cancel = await appPost("agent/cancel", app.access_token, null, { run_id: run.run_id });
    expect(cancel.status).toBe(200);
    expect((await recorded(who)).cancels.map((each) => each.run)).toEqual([run.run_id]);
    const scheduled = await appPost("agent/run", app.access_token, null, {
      agent: "main", input: "nightly", cron: "0 3 * * *" });
    expect(await scheduled.json()).toMatchObject({ agent: "main", trigger: "cron" });
  });
});

describe("a run's own doors on the egress host", () => {
  it("serve its own agent's definition, not main's", async () => {
    const { who, app } = await owned();
    for (const [name, text] of [["agent.json", JSON.stringify(SIGNED_IN)],
                                ["AGENTS.md", "# The writer's own instructions"]]) {
      const written = await appPost("files/write", app.access_token, app.session, {
        path: `/workspace/agents/writer/${name}`, expected_etag: "", text });
      expect(written.status).toBe(200);
    }
    await appPost("agent/submit", app.access_token, null,
                  { message: "go", client_send_id: "w-1", agent_id: "writer" });
    const client = await engine((await starts(who))[0]!);
    expect((await client.listResources()).resources.map((resource) => resource.uri))
      .toContain("tinyassets://agent/writer/AGENTS.md");
    expect((await client.readResource({ uri: "tinyassets://agent/writer/AGENTS.md" })).contents)
      .toMatchObject([{ text: "# The writer's own instructions" }]);
    await client.close();
  });

  it("serve its MCP tools but converse, held to its grant's scopes", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "e-1" });
    const [start] = await starts(who);
    const client = await engine(start!);
    const { tools } = await client.listTools();
    // Work between agents is mail: no converse. Its own runs and schedules it makes, reads
    // and cancels (the founder, 2026-11-03).
    expect(tools.filter((tool) => RUN_TOOLS.includes(tool.name)).map((tool) => tool.name))
      .toEqual(["run_start", "run_status", "run_cancel"]);
    // Nor a mailbox tool: the inbox digest's mail part is a mailbox read.
    expect(tools.some((tool) => ["mailbox_read", "mailbox_ack", "inbox_digest"]
      .includes(tool.name))).toBe(false);
    // Exactly the run profile, but code: code mode is off by default.
    expect(tools.map((tool) => tool.name))
      .toEqual(profileNames("run").filter((name) => name !== "code"));
    // The engine reads its agent's AGENTS.md as its own instruction file: the door tells none.
    expect(client.getInstructions()).toBeUndefined();
    expect(structured(await client.callTool({ name: "file_stat",
                                              arguments: { path: "/workspace" } })))
      .toMatchObject({ entry: { kind: "dir" } });
    // Its grant holds no write_files: the door refuses.
    const refused = await client.callTool({ name: "file_mkdir", arguments: {
      path: "/workspace/x", expected_etag: null } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain("capability not granted");
    await client.close();
    // A forged token reaches no object; a browser's call is none of the engine's.
    const forged = await call(new Request(`${EGRESS_ORIGIN}/r/${start!.run}/events`, {
      method: "POST", body: "{}", headers: { [SANDBOX_HEADER]: "x.1.y.z",
                                             [GENERATION_HEADER]: "1" } }));
    expect(forged.status).toBe(401);
    const browser = await call(new Request(start!.urls.mcp, {
      method: "POST", body: "{}", headers: { Origin: url(""), [SANDBOX_HEADER]: tokenOf(start!),
                                             [GENERATION_HEADER]: "1" } }));
    expect(browser.status).toBe(404);
  });

  it("serve a run no MCP Events: it lists none and may subscribe or end none", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "v-1" });
    const [start] = await starts(who);
    const post = async (method: string, params: unknown) => rpcBody(await call(new Request(
      start!.urls.mcp, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method,
                                                                params }),
                         headers: { [SANDBOX_HEADER]: tokenOf(start!), [GENERATION_HEADER]: "1",
                                    "Content-Type": "application/json",
                                    Accept: "application/json, text/event-stream",
                                    "MCP-Protocol-Version": "2025-11-25" } })));
    expect((await post("events/list", {}))["result"]).toEqual({ events: [] });
    const args = { board: true };
    const delivery = { mode: "webhook", url: "https://callback.test/echo/run",
                       secret: "whsec_" + btoa("k".repeat(32)) };
    for (const [method, params] of [
      ["events/subscribe", { name: "tinyassets.changed", arguments: args, delivery }],
      ["events/unsubscribe", { name: "tinyassets.changed", arguments: args, delivery }],
    ] as const) {
      expect((await post(method, params))["error"]).toMatchObject({ code: -32024 });
    }
    expect(await crossed(who, "wakeSubscribe")).toEqual([]);
  });

  it("take a run's own secret as its header, where its CLI sends one", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "h-1" });
    const [start] = await starts(who);
    const sandbox = { [SANDBOX_HEADER]: tokenOf(start!), [GENERATION_HEADER]: "1" };
    const viaHeader = await mcpClient((input, init) => call(new Request(input, init)),
                                      start!.urls.mcp_bare,
                                      { ...sandbox, [RUN_HEADER]: secretOf(start!) });
    expect((await viaHeader.listTools()).tools.length).toBeGreaterThan(0);
    await viaHeader.close();
    const bare = await call(new Request(start!.urls.mcp_bare, {
      method: "POST", body: "{}", headers: { "Content-Type": "application/json", ...sandbox } }));
    expect(bare.status).toBe(401);
    const wrong = await call(new Request(start!.urls.mcp_bare, {
      method: "POST", body: "{}",
      headers: { "Content-Type": "application/json", ...sandbox, [RUN_HEADER]: "0".repeat(64) } }));
    expect(wrong.status).not.toBe(200);
  });

  it("serve the decide door to a run's hook alone, by the run's own credential", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "d-1" });
    const [start] = await starts(who);
    const decide = (at: string, body: unknown, headers: Record<string, string> = {}) =>
      call(new Request(at, { method: "POST", body: JSON.stringify(body), headers: {
        "Content-Type": "application/json", [SANDBOX_HEADER]: tokenOf(start!),
        [GENERATION_HEADER]: "1", ...headers } }));
    const { url: at, credential } = decideDoor(start!.urls.mcp);
    const own = { [DECIDE_HEADER]: credential };
    expect(await (await decide(at, { check: true }, own)).json())
      .toEqual({ tools: [], generation: 1 });
    // Claude Code posts the call itself (an http hook), answered in its own words: {} lets be.
    expect(await (await decide(at, { tool_name: "Bash", tool_input: { command: "ls" } }, own))
      .json()).toEqual({});
    expect((await decide(at, { check: true }, { ...own, Origin: url("") })).status).toBe(404);
    for (const forged of [{}, { [DECIDE_HEADER]: start!.run },
                          { [DECIDE_HEADER]: `${start!.run}:${"0".repeat(64)}` }]) {
      expect((await decide(at, { check: true }, forged)).status).not.toBe(200);
    }
    expect((await decide(`${EGRESS_ORIGIN}/r/${start!.run}/decide`, { check: true }, own))
      .status).toBe(404);
    const refused = await decide(at, { tool_name: "a b" }, own);
    expect([refused.status, (await refused.json<{ error: { message: string } }>()).error.message])
      .toEqual([400, "invalid decide request"]);
  });

  it("answer a post refused for the moment 503, with the object's whole message, for the " +
     "runner to post again no sooner than the refusal asks", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "r-1" });
    const [start] = await starts(who);
    for (const [refusal, retry] of [
      [new Refusal("events_busy", "events_busy: the object holds as many runner posts as it may"),
       "1"],
      [new Refusal("storage_busy", "storage_busy: your storage is catching up"), "30"],
      [new Refusal("storage_busy", "storage_busy: the archive moved this mail",
                   { retryAfterS: 1 }), "1"],
    ] as const) {
      await refuseOnce("runEvents", who, refusal);
      const refused = await report(start!, { frames: [] });
      expect([refused.status, refused.headers.get("Retry-After"), await refused.json()])
        .toEqual([503, retry, { error: { code: refusal.code, message: refusal.message } }]);
    }
    await refuseOnce("runEvents", who,
                     new Refusal("run_ended", "run_ended: the run is no longer live"));
    const ended = await report(start!, { frames: [] });
    expect([ended.status, ended.headers.get("Retry-After")]).toEqual([403, null]);
  });

  it("take a run's events only by the runner's secret, within the post's bounds",
     async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "b-1" });
    const [start] = await starts(who);
    const post = (headers: Record<string, string>, frames: unknown[]) =>
      call(new Request(`${EGRESS_ORIGIN}/r/${start!.run}/events`, {
        method: "POST", body: JSON.stringify({ frames }),
        headers: { "Content-Type": "application/json", [SANDBOX_HEADER]: tokenOf(start!),
                   [GENERATION_HEADER]: "1", ...headers } }));
    const missing = await post({}, []);
    expect([missing.status, await missing.json()])
      .toEqual([401, { error: { code: "runner_token_missing", message: "runner_token_missing" } }]);
    // As at every sandbox JSON door, the method is checked before any credential.
    const got = await call(new Request(`${EGRESS_ORIGIN}/r/${start!.run}/events`, {
      headers: { [SANDBOX_HEADER]: tokenOf(start!), [GENERATION_HEADER]: "1" } }));
    expect(got.status).toBe(405);
    const many = Array.from({ length: EVENT_FRAMES_MAX + 1 },
                            (_, i) => ({ seq: i + 1, at: 1, event: {} }));
    const large = await post(runnerOf(start!), many);
    expect([large.status, ((await large.json()) as { error: { code: string } }).error.code])
      .toEqual([413, "events_too_large"]);
    expect((await post(runnerOf(start!), many.slice(0, 2))).status).toBe(200);
  });

  it("take the runner's sign-in report by the sandbox's egress token, and nothing else",
     async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "go", client_send_id: "s-1" });
    const [start] = await starts(who);
    const signin = (headers: Record<string, string>, method = "POST") =>
      call(new Request(`${EGRESS_ORIGIN}/signin`, {
        method, body: method === "POST"
          ? JSON.stringify({ signins: [{ engine: "claude-code", signed_in: true }] }) : null,
        headers: { "Content-Type": "application/json", ...headers } }));
    const sandbox = { [SANDBOX_HEADER]: tokenOf(start!), [GENERATION_HEADER]: "1",
                      ...runnerOf(start!) };
    const reported = await signin(sandbox);
    expect(reported.status).toBe(200);
    expect(await reported.json()).toEqual({ recorded: 1, lapsed: [] });
    expect(start!.urls.signin).toBe(`${EGRESS_ORIGIN}/signin`);
    expect((await signin({ [SANDBOX_HEADER]: "x.1.y.z", [GENERATION_HEADER]: "1",
                           ...runnerOf(start!) })).status).toBe(401);
    // The egress token alone, without the runner's secret (a CLI's call), is refused.
    expect((await signin({ [SANDBOX_HEADER]: tokenOf(start!), [GENERATION_HEADER]: "1" }))
      .status).toBe(401);
    // A wrong runner secret reaches the object, which refuses it.
    expect((await signin({ ...sandbox, [RUNNER_HEADER]: "0".repeat(64) })).status).toBe(403);
    expect((await signin({})).status).toBe(401);
    expect((await signin({ ...sandbox, Origin: url("") })).status).toBe(404);
    expect((await signin(sandbox, "GET")).status).toBe(405);
    expect((await ownDoor(who, "signinList")).engines)
      .toMatchObject([{ engine: "claude-code", signed_in: true }]);
  });
});

/** A socket ticket for `conversation`, from the owner's token. */
async function ticketFor(token: string, conversation: string): Promise<string> {
  const minted = await appPost("agent/socket-ticket", token, null,
                               { conversation_id: conversation });
  expect(minted.status).toBe(200);
  const body = await minted.json<{ ticket: string; conversation_id: string }>();
  expect(body.conversation_id).toBe(conversation);
  return body.ticket;
}

/** The app's upgrade on the doors, as a browser's `WebSocket` sends it. */
function socket(ticket: string | null, conversation: string | null,
                headers: Record<string, string> = {}): Promise<Response> {
  const query = new URLSearchParams();
  if (conversation !== null) {
    query.set("conversation_id", conversation);
  }
  if (ticket !== null) {
    query.set("ticket", ticket);
  }
  return call(new Request(url(`/app/api/agent/socket?${query}`), {
    headers: { Upgrade: "websocket", Origin: url(""), ...headers } }));
}

type Frame = { v: number; run: string; seq: number; kind: string; event: unknown };

function frames(response: Response) {
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const seen: Frame[] = [];
  let closed: number | null = null;
  ws.accept();
  ws.addEventListener("message", (event) => seen.push(JSON.parse(String(event.data)) as Frame));
  ws.addEventListener("close", (event) => {
    closed = event.code;
  });
  return { frames: seen, ws, closed: () => closed };
}

/**
 * The frames `socket` was sent before a ping's pong: the object answers a ping on the
 * socket's own line, after whatever it sent it first, so what has not come by then was
 * never sent.
 */
async function sentBefore(socket: ReturnType<typeof frames>): Promise<Frame[]> {
  const pongs = () => socket.frames.filter((frame) => "type" in frame && frame.type === "pong");
  const asked = pongs().length;
  socket.ws.send(JSON.stringify({ v: SOCKET_VERSION, type: "ping" }));
  await until(() => pongs().length > asked, "the pong");
  return socket.frames.filter((frame) => !("type" in frame && frame.type === "pong"));
}

describe("a run's live events", () => {
  it("reach a socket on the run's conversation, a late joiner its tail, never committed",
     async () => {
    const { who, app } = await owned();
    const run = await (await appPost("agent/submit", app.access_token, null, {
      message: "go", client_send_id: "l-1" })).json<{ conversation_id: string }>();
    const [start] = await starts(who);
    const early = frames(await socket(await ticketFor(app.access_token, run.conversation_id),
                                      run.conversation_id));
    // Claude Code 2.1.309's events: its answer its main thread's assistant text, its turn's end
    // its `result` (`untangle-2026-11/claude-cap-continuation.md`).
    const said = { type: "assistant", parent_tool_use_id: null,
                   message: { content: [{ type: "text", text: "done" }] } };
    const sent = await report(start!, { frames: [
      { seq: 1, at: 1, event: { type: "system", subtype: "init", session_id: "s-1" } },
      { seq: 2, at: 2, event: said }] });
    expect(await sent.json()).toEqual({ accepted: 2, settled: null });
    await until(() => early.frames.length === 2, "the frames");
    expect(early.frames.map((frame) => [frame.v, frame.run, frame.seq, frame.kind]))
      .toEqual([[1, start!.run, 1, "init"], [1, start!.run, 2, "result"]]);
    // A late joiner gets the live run's tail first.
    const late = frames(await socket(await ticketFor(app.access_token, run.conversation_id),
                                     run.conversation_id));
    await until(() => late.frames.length === 2, "the tail");
    // A retried batch's frames are not relayed twice; the end settles the run.
    await report(start!, { frames: [
      { seq: 2, at: 2, event: said },
      { seq: 3, at: 3, event: { type: "result", result: "done", usage: { output_tokens: 3 } } }],
                           end: { exit_code: 0 } });
    await until(() => early.frames.length === 3, "the turn's end");
    expect(early.frames[2]).toMatchObject({ seq: 3, kind: "usage" });
    // What is durable is the run and its result (that no frame is a row is the owner's test,
    // `owner/test/runs.test.ts`).
    expect(await (await appPost("agent/status", app.access_token, null,
                                { run_id: start!.run })).json()).toMatchObject({
      state: "succeeded", result: "done" });
    // Its tail went with its settle: a joiner now sees none of its frames.
    const after = frames(await socket(await ticketFor(app.access_token, run.conversation_id),
                                      run.conversation_id));
    expect(await sentBefore(after)).toEqual([]);
    after.ws.close(1000, "done");
    early.ws.close(1000, "done");
    late.ws.close(1000, "done");
  });

  it("relay a frame whose session id is outside its shape, and answer the run's refusal of the " +
     "id as the object holds it", async () => {
    const { who, app } = await owned();
    const run = await (await appPost("agent/submit", app.access_token, null, {
      message: "go", client_send_id: "bad-sid" })).json<{ run_id: string;
                                                          conversation_id: string }>();
    const [start] = await starts(who);
    const sent = await report(start!, { frames: [
      { seq: 1, at: 1, event: { type: "system", subtype: "init", session_id: "has a space" } },
      { seq: 2, at: 2, event: { type: "result", result: "done" } }], end: { exit_code: 0 } });
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ accepted: 2 });
    // The app reads the object's own status, which names the refusal: its code is the owner's
    // test (`owner/test/runs.test.ts`).
    const status = await (await appPost("agent/status", app.access_token, null,
                                        { run_id: run.run_id })).json<Record<string, unknown>>();
    expect(status).toEqual(await ownDoor(who, "agentStatus", { run_id: run.run_id }));
    expect(status["error"]).toEqual(expect.any(String));
  });

  it("keep a settled run's tail no longer: the live runs' tails have its room", async () => {
    const { who, app } = await owned();
    await appPost("agent/submit", app.access_token, null, { message: "a", client_send_id: "t-a" });
    const b = await (await appPost("agent/submit", app.access_token, null, {
      message: "b", client_send_id: "t-b" })).json<{ conversation_id: string }>();
    const [first, second] = await starts(who);
    // Frames of 30,000 units, two a post (within the post's own bounds).
    const big = (seq: number) => ({ seq, at: seq,
                                    event: { type: "assistant", text: "x".repeat(30_000) } });
    const post = async (start: SandboxStart, frames: number) => {
      for (let seq = 1; seq <= frames; seq += 2) {
        await report(start, { frames: [big(seq), big(seq + 1)] });
      }
    };
    await post(first!, 34);
    await report(first!, { frames: [], end: { exit_code: 0 } });
    // The live run's tail, near the bound: the settled run's took no room of it.
    await post(second!, 118);
    const late = frames(await socket(await ticketFor(app.access_token, b.conversation_id),
                                     b.conversation_id));
    await until(() => late.frames.length === 118, "the live run's whole tail");
    expect(late.frames.map((frame) => frame.seq))
      .toEqual(Array.from({ length: 118 }, (_, i) => i + 1));
    late.ws.close(1000, "done");
  });

  it("reach only the sockets on the run's own conversation", async () => {
    const { who, app } = await owned();
    const first = await (await appPost("agent/submit", app.access_token, null, {
      message: "a", client_send_id: "o-1" })).json<{ conversation_id: string }>();
    const second = await (await appPost("agent/submit", app.access_token, null, {
      message: "b", client_send_id: "o-2" })).json<{ conversation_id: string }>();
    const [start] = await starts(who);
    const mine = frames(await socket(await ticketFor(app.access_token, first.conversation_id),
                                     first.conversation_id));
    const theirs = frames(await socket(await ticketFor(app.access_token,
                                                       second.conversation_id),
                                       second.conversation_id));
    await report(start!, { frames: [{ seq: 1, at: 1, event: { type: "result", result: "x" } }] });
    await until(() => mine.frames.length === 1, "the frame");
    expect(await sentBefore(theirs)).toEqual([]);
    mine.ws.close(1000, "done");
    theirs.ws.close(1000, "done");
  });

  it("take no forged ticket: the doors refuse it before any object", async () => {
    const forged = `user_${crypto.randomUUID().replace(/-/g, "")}`;
    const answer = await socket(forged, `cv_${"0".repeat(32)}`);
    expect([answer.status, await answer.json()]).toEqual([403, { error: TICKET_REFUSED }]);
    expect(await reached(forged)).toBe(false);
  });

  it("take no bearer: a ticket opens one socket, once, for its own conversation, and a " +
     "sign-out closes it", async () => {
    const { who, app } = await owned();
    const first = await (await appPost("agent/submit", app.access_token, null, {
      message: "a", client_send_id: "k-1" })).json<{ conversation_id: string }>();
    const second = await (await appPost("agent/submit", app.access_token, null, {
      message: "b", client_send_id: "k-2" })).json<{ conversation_id: string }>();
    // The token as a bearer, with no ticket, opens nothing; nor does a token as a ticket.
    expect((await socket(null, first.conversation_id,
                         { Authorization: `Bearer ${app.access_token}` })).status).toBe(400);
    expect((await socket(app.access_token, first.conversation_id)).status).toBe(403);
    const ticket = await ticketFor(app.access_token, first.conversation_id);
    const elsewhere = await socket(ticket, second.conversation_id);
    expect([elsewhere.status, await elsewhere.json()]).toEqual([403, { error: TICKET_REFUSED }]);
    expect((await socket(ticket, first.conversation_id)).status).toBe(403);  // spent
    const fresh = await ticketFor(app.access_token, first.conversation_id);
    const open = frames(await socket(fresh, first.conversation_id));
    expect((await socket(fresh, first.conversation_id)).status).toBe(403);  // replayed
    // Another device of the owner's, on its own grant, with its own socket.
    const other = await signInApp({ owner: who });
    const kept = frames(await socket(await ticketFor(other.access_token, first.conversation_id),
                                     first.conversation_id));
    // The sign-out of the device's grant closes its socket, cookie or not; not the other's.
    const out = await appPost("session/close", app.access_token, null, {});
    expect(out.status).toBe(200);
    await until(() => open.closed() !== null, "the close");
    expect(open.closed()).toBe(4440);
    // The other's still answers on its own line, after anything the sign-out sent it.
    expect(await sentBefore(kept)).toEqual([]);
    expect(kept.closed()).toBeNull();
    kept.ws.close(1000, "done");
    void who;
  });
});
