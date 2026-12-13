/**
 * The sandbox Worker down (`engines-replan.md` §4.4, Direction 8;
 * `untangle-2026-11/sandbox-down-test.md`), in workerd through the doors and the real owner
 * Worker: every call of the owner's object to its `SANDBOX` throws, as a binding whose Worker
 * does not answer, from the owner's sign-up on, except in the last case, whose sign-in begins
 * with the sandbox up (`ci/fake-sandbox.ts`, `down`). Every door
 * answers: the owner's app doors, the MCP door, `/api` and `/hooks/inbound`, its files and agents.
 * The run doors answer too, each run the sandbox would take settled `unknown` (`start_lost`,
 * never replayed); and a run is still placed on the owner's own AI app's agent, as mail it
 * reads, or on a paired computer, neither of which reaches the sandbox. A hosted sign-in begun
 * while the sandbox was up, then stopped once it is down, is ended and answers its stop.
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { polled, until } from "../../ci/workerd";
import {
  answerOf, api, appPost, call, connect, defineMain, hookEvent, legacyPost, legacyTool,
  letKeysRun, OPEN, ownDoor, recorded, registerAgent, registerClient, reportedDevice, rpcBody,
  serveFirstPartyDocument, setControl, signInApp,
} from "./support";

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl({ ...OPEN, inbound: true });
  restore();
  restore = serveFirstPartyDocument();
});

/**
 * An owner whose sandbox is down from its first request: signed in to its app, a Groq key
 * connected that it lets run whenever no plan can, and its `main` agent on pi, so a run of
 * `main` the sandbox would take is one it can start.
 */
async function downOwner() {
  const who = `user_${crypto.randomUUID().replace(/-/g, "")}`;
  await env.SANDBOX_LOG.script(who, { down: true });
  const app = await signInApp({ owner: who });
  const connected = await appPost("connections/key", app.access_token, app.session,
                                  { source: "groq", key: `gsk-good-${crypto.randomUUID()}` });
  expect(connected.status).toBe(200);
  await letKeysRun(app);
  await defineMain(who, app, { engine: "pi", scopes: [] });
  return { who, app };
}

/** A run submitted in the owner's app: the door's status and receipt. */
async function submit(app: { access_token: string }, id: string) {
  const sent = await appPost("agent/submit", app.access_token, null,
                             { message: "go", client_send_id: id });
  return { status: sent.status, run: await sent.json<Record<string, unknown>>() };
}

describe("with the sandbox down", () => {
  it("every door answers: the app, MCP, /api and /hooks/inbound, files and agents among them",
     async () => {
    const { who, app } = await downOwner();
    const tokens = await connect(await registerClient(), { owner: who });
    const listed = await rpcBody(await legacyPost(tokens.access_token,
                                                  { jsonrpc: "2.0", id: 1, method: "tools/list" }));
    expect((listed["result"] as { tools: { name: string }[] }).tools.map((tool) => tool.name))
      .toEqual(expect.arrayContaining(["file_write", "file_read", "agents_list", "converse",
                                       "run_start"]));
    const wrote = await legacyTool(tokens.access_token, "file_write", {
      path: "/workspace/down.txt", expected_etag: "", content: "still here" });
    expect(wrote.isError).toBeFalsy();
    const { key } = await (await appPost("keys", app.access_token, app.session,
                                         { name: "laptop" })).json<{ key: string }>();
    const read = await api(key, "file_read", { path: "/workspace/down.txt" });
    expect([read.status, await read.json()])
      .toEqual([200, expect.objectContaining({ text: "still here" })]);
    expect((await api(key, "agents_list", {})).status).toBe(200);
    const hook = await (await appPost("hooks/create", app.access_token, app.session,
                                      { agent: "main" })).json<{ url: string }>();
    expect((await call(hookEvent(hook.url, "evt-down"))).status).toBe(202);
  });

  it("the run doors answer, each run the sandbox would take settled unknown, never replayed",
     async () => {
    const { who, app } = await downOwner();
    const submitted = await submit(app, "s-1");
    expect(submitted.status).toBe(200);
    expect(submitted.run).toMatchObject({ state: "unknown", code: "start_lost",
                                          place: "sandbox" });
    // An outside client's run takes only its sandbox: settled the same, as the tool's answer.
    const tokens = await connect(await registerClient(), { owner: who });
    const conversed = answerOf(await legacyTool(tokens.access_token, "converse",
                                                { message: "hello", client_send_id: "c-1" }));
    expect(conversed).toMatchObject({ state: "unknown", code: "start_lost" });
    expect(answerOf(await legacyTool(tokens.access_token, "run_status",
                                     { run_id: conversed["run_id"] })))
      .toMatchObject({ state: "unknown" });
    // Each was asked of the sandbox once, and stopped there in case it launched.
    await until(async () => (await recorded(who)).cancels.length === 2, "the two stops");
    expect((await recorded(who)).starts.map((start) => start.prompt)).toEqual(["go", "hello"]);
  });

  it("a run is still placed on the owner's own AI app's agent", async () => {
    const { who, app } = await downOwner();
    const tokens = await connect(await registerClient("Muse"), { owner: who });
    const agent = await registerAgent(tokens, who, "pull");
    // A schedule's run is unattended work with the owner's authority, which a pull agent alone
    // takes (`placement.json`): handed to Muse as mail it reads at its own pass. Mail to `main`
    // cannot stand in: the owner's own is attended, and an outside client's takes only the
    // sandbox (`runs.ts` `#pick`). A schedule's `at` must still be ahead when the owner reads
    // it (`runs.ts` `schedule`), and the owner Worker is an auxiliary Worker here, out of reach
    // of a fake clock or `runDurableObjectAlarm`, so the case waits for its alarm in real time.
    // The margin is the one door call's hop, which on CI's slowest runners is a fraction of a
    // second: three seconds is an order past it, and the case stays within a third of the
    // doors' budget.
    const scheduled = await appPost("agent/run", app.access_token, null, {
      agent: "main", input: "the morning brief", at: Date.now() / 1000 + 3 });
    expect(scheduled.status).toBe(200);
    const placed = await polled(async () => (await ownDoor(who, "runList", {})).runs[0],
                                (run) => run !== undefined);
    expect(placed).toMatchObject({ place: `main:${agent}`, state: "running", engine: "pull" });
    const handed = answerOf(await legacyTool(tokens.access_token, "mailbox_read",
                                             { limit: 10 })) as { messages: { body: string }[] };
    expect(handed.messages.map((message) => message.body))
      .toEqual([expect.stringContaining((placed as { run_id: string }).run_id)]);
    expect((await recorded(who)).starts).toEqual([]);
  });

  it("a run is still placed on a paired computer, launched down its link", async () => {
    const { who, app } = await downOwner();
    const { device, frames } = await reportedDevice(app);
    const submitted = await submit(app, "d-1");
    expect(submitted.status).toBe(200);
    expect(submitted.run).toMatchObject({ state: "queued", place: `device:${device}` });
    await until(() => frames.some((frame) => frame.type === "launch"), "the launch frame");
    expect((await recorded(who)).starts).toEqual([]);
  });

  it("a hosted sign-in begun before the sandbox went down is stopped, none known stopped",
     async () => {
    const who = `user_${crypto.randomUUID().replace(/-/g, "")}`;
    const app = await signInApp({ owner: who });
    const started = await appPost("signin/start", app.access_token, null,
                                  { engine: "claude-code" });
    expect(started.status).toBe(200);
    const { id } = await started.json<{ id: string }>();
    await env.SANDBOX_LOG.script(who, { down: true });
    const cancelled = await appPost("signin/cancel", app.access_token, null, { id });
    expect([cancelled.status, await cancelled.json()]).toEqual([200, { cancelled: false }]);
    // Its row is ended whatever the sandbox answered, and the stop was asked of it once.
    const listed = await appPost("signin/list", app.access_token, null, {});
    expect((await listed.json<{ signins: unknown[] }>()).signins).toEqual([]);
    expect((await recorded(who)).signinCancels).toEqual([{ authority: "owner", id }]);
  });
});
