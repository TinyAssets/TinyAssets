/**
 * A paired device's run on the egress host, in workerd, through the doors, the real owner
 * Worker and the real gateway, against the fake providers' Groq (`device-egress.md`): the
 * device reports at its attach (`/device/report`) and so takes a run; its run's model calls,
 * MCP door and events reach the object by the device's key (`x-ta-device`) beside the run's
 * own secret, each useless alone; a revoke fences both at once.
 */
import { createExecutionContext, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEVICE_HEADER, EGRESS_ORIGIN, RUN_HEADER } from "../../contract/src/egress";
import type { SandboxStart } from "../../contract/src/sandbox";
import { served } from "../../sources/src/served";
import { secretOf, until } from "../../ci/workerd";
import doors from "../src/index";
import { EGRESS_CHUNKS } from "./fake-providers";
import {
  appPost, call, defineMain, doorsEnv, OPEN, ownDoor, rpcBody, serveFirstPartyDocument,
  setControl, signInApp, url,
} from "./support";

const COMPLETIONS = "/openai/v1/chat/completions";

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  restore = serveFirstPartyDocument();
});

afterEach(() => {
  restore();
});

type Frame = { readonly type: string } & Record<string, unknown>;

/**
 * An owner with a Groq key it lets run whenever no plan can, its `main` agent on pi, and a
 * computer paired, attached and reported (no plan signed in on it), so a run of `main` is
 * placed there on the key; that run's start as its launch frame carried it.
 */
async function deviceRun() {
  const owner = `user_${crypto.randomUUID().replace(/-/g, "")}`;
  const app = await signInApp({ owner });
  const connected = await appPost("connections/key", app.access_token, app.session,
                                  { source: "groq", key: `gsk-good-${crypto.randomUUID()}` });
  const { connection, models } = await connected.json<{ connection: string;
                                                        models: string[] }>();
  const { generation, policy } = await ownDoor(owner, "policyRead");
  await doorsEnv.OWNER.getByName(owner).policyWrite(
    { owner, caller: owner, origin: null, session: app.session },
    { expected_generation: generation, policy: { ...policy, places: {
      metered: { fallback: true }, agents: { main: { places: ["device"] } } } } });
  await defineMain(owner, app, { engine: "pi", scopes: [] });
  const asked = await (await appPost("devices/pair", app.access_token, null,
                                     { name: "Desk", os: "linux" }))
    .json<{ device_code: string; user_code: string }>();
  expect((await appPost("devices/answer", app.access_token, app.session,
                        { user_code: asked.user_code, approve: true })).status).toBe(200);
  const claimed = await (await call(new Request(url("/device/token"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_code: asked.device_code }) })))
    .json<{ device_key: string; device_id: string }>();
  const upgraded = await call(new Request(url("/device"), { headers: {
    Upgrade: "websocket", Authorization: `Bearer ${claimed.device_key}` } }));
  const ws = upgraded.webSocket!;
  const frames: Frame[] = [];
  ws.accept();
  ws.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data))));
  await until(() => frames.length >= 2, "the attached and signin-check frames");
  const reported = await call(new Request(url("/device/report"), {
    method: "POST", headers: { Authorization: `Bearer ${claimed.device_key}`,
                               "Content-Type": "application/json" },
    body: JSON.stringify({ epoch: frames[1]!["epoch"], capacity: 2, signins: [], runs: [],
                           installed: [...served().keys()], hooks: true,
                           confined: "held" }) }));
  expect([reported.status, await reported.json()]).toEqual([200, { runs: 0, cancelled: 0 }]);
  const submitted = await (await appPost("agent/submit", app.access_token, null,
                                         { message: "go", client_send_id: "s-1" }))
    .json<{ run_id: string; place: string }>();
  expect(submitted.place).toBe(`device:${claimed.device_id}`);
  await until(() => frames.some((frame) => frame.type === "launch"), "the launch frame");
  const start = frames.find((frame) => frame.type === "launch")!["start"] as SandboxStart;
  return { owner, app, connection, model: models[0]!, key: claimed.device_key,
           device: claimed.device_id, run: submitted.run_id, secret: secretOf(start), start };
}

type Box = Awaited<ReturnType<typeof deviceRun>>;

/** A model call of the box's run, as its CLI sends it, with `headers` its runner adds. */
function modelCall(box: Box, headers: Record<string, string>, secret = box.secret): Request {
  const body = JSON.stringify({ model: box.model, stream: true, max_completion_tokens: 100,
                                messages: [{ role: "user", content: "hi" }] });
  return new Request(`${EGRESS_ORIGIN}/r/${box.run}/${secret}/c/${box.connection}${COMPLETIONS}`, {
    method: "POST", body,
    headers: { "content-type": "application/json",
               "content-length": String(new TextEncoder().encode(body).byteLength),
               authorization: `Bearer ta_ph_${box.connection}_0123456789abcdef`, ...headers } });
}

function send(request: Request): Promise<Response> {
  return doors.fetch(request, doorsEnv, createExecutionContext());
}

async function codeOf(response: Response): Promise<string> {
  return (await response.json<{ error: { code: string } }>()).error.code;
}

/** A JSON-RPC call on the run's own MCP door, as its CLI makes it, with `headers`. */
async function mcp(box: Box, method: string, headers: Record<string, string>) {
  return rpcBody(await call(new Request(box.start.urls.mcp, {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
    headers: { "Content-Type": "application/json",
               Accept: "application/json, text/event-stream",
               "MCP-Protocol-Version": "2025-11-25", ...headers } })));
}

/** The run's end, posted on its event door by the device's key and the run's own secret. */
function ended(box: Box, headers: Record<string, string>): Promise<Response> {
  return call(new Request(`${EGRESS_ORIGIN}/r/${box.run}/events`, {
    method: "POST", body: JSON.stringify({ frames: [], end: { exit_code: 0 } }),
    headers: { "Content-Type": "application/json", ...headers } }));
}

describe("a paired device's run on the egress host", () => {
  it("reaches its model by the device's key beside the run's secret, with no network " +
     "generation, and ends by them on its event door", async () => {
    const box = await deviceRun();
    const answered = await send(modelCall(box, { [DEVICE_HEADER]: box.key }));
    expect(answered.status).toBe(200);
    expect(await answered.text()).toBe(EGRESS_CHUNKS.join(""));
    // Its MCP door, held to its run's grant (a run lists no MCP events).
    expect((await mcp(box, "events/list", { [DEVICE_HEADER]: box.key }))["result"])
      .toEqual({ events: [] });
    expect((await ended(box, { [DEVICE_HEADER]: box.key, [RUN_HEADER]: box.secret })).status)
      .toBe(200);
    const status = await (await appPost("agent/status", box.app.access_token, null,
                                        { run_id: box.run })).json<{ state: string }>();
    expect(status.state).toBe("succeeded");
  });

  it("reaches nothing by the device's key alone, nor by the run's secret alone, nor by a " +
     "key the directory does not hold", async () => {
    const box = await deviceRun();
    // The secret alone: no sandbox token and no device key.
    expect(await codeOf(await send(modelCall(box, {})))).toBe("egress_token_missing");
    // The key with another secret: no run at the device holds it, so no lease is.
    expect(await codeOf(await send(modelCall(box, { [DEVICE_HEADER]: box.key },
                                             "a".repeat(64))))).toBe("egress_lease_closed");
    // The key with no secret at the event door.
    expect(await codeOf(await ended(box, { [DEVICE_HEADER]: box.key })))
      .toBe("run_secret_missing");
    expect(await codeOf(await send(modelCall(box, {
      [DEVICE_HEADER]: `ta_key_${box.device}_${"a".repeat(43)}` })))).toBe("device_key_unknown");
    // A sandbox's token beside a device's key is no device's call.
    expect(await codeOf(await send(modelCall(box, { [DEVICE_HEADER]: box.key,
                                                    "x-ta-sandbox": "x" }))))
      .toBe("device_key_unknown");
  });

  it("reaches nothing once the device is revoked, even while the directory still holds its " +
     "key", async () => {
    const box = await deviceRun();
    const entry = await env.DIRECTORY.get(`k:${box.device}`);
    expect((await appPost("devices/revoke", box.app.access_token, null,
                          { device_id: box.device })).status).toBe(200);
    expect(await codeOf(await send(modelCall(box, { [DEVICE_HEADER]: box.key }))))
      .toBe("device_key_unknown");
    // The directory's delete not landed yet: the object's row is gone, so it refuses.
    await env.DIRECTORY.put(`k:${box.device}`, entry!);
    const refused = await ended(box, { [DEVICE_HEADER]: box.key, [RUN_HEADER]: box.secret });
    expect(refused.status).toBe(403);
    await env.DIRECTORY.delete(`k:${box.device}`);
  });
});
