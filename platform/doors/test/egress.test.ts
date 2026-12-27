/**
 * The egress door, in workerd, through the real owner Worker and the real
 * gateway Worker (its `EgressGateway` entrypoint, as the config binds it), against the fake
 * providers' Groq.
 *
 * Every test holds the door's rule: a sandbox model call reaches its provider only with a
 * live egress token whose routing MAC the door verified before any object, admitted and
 * charged at the owner's object under the current generations and the owner's spend caps,
 * to a metered, sealed endpoint of the owner's own connection (a read of one is free), with the sealed key in place of every credential it carried and its output cap
 * clamped to its reservation; every refusal is a fixed code that forwards nothing; and every
 * admitted call is settled once, however it ends, at the cost pi-ai read, or kept whole.
 */
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { MAINTENANCE } from "../../contract/src/control";
import { RANKING } from "../../contract/src/paths";
import { EGRESS_BODY_MAX } from "../../contract/src/limits";
import {
  EGRESS_ORIGIN, egressTokenOf, GENERATION_HEADER, generationOf, RUNNER_HEADER,
  SANDBOX_HEADER, TRANSFORM_CODES,
} from "../../contract/src/egress";
import type { DoorsEnv } from "../src/env";
import { OUTCOME_WAIT_MS, serveEgress } from "../src/egress";
import { mintToken, verifyToken } from "../../contract/src/routing-mac";
import { HELD_WAIT_MS, keyring } from "../../ci/fixtures";
import { secretOf, until } from "../../ci/workerd";
import { Refusal } from "../../contract/src/refusal";
import doors from "../src/index";
import { callDoor } from "../src/tools";
import { EGRESS_CHUNKS, EGRESS_USAGE, KEY_PREFIXES, REFUSAL } from "./fake-providers";
import {
  appPost, call, crossed, defineMain, doorsEnv, OPEN, ownDoor, reached, recorded,
  refuseOnce, serveFirstPartyDocument, setControl, signInApp, url,
} from "./support";
import type { NetworkApplied, NetworkPlan } from "../../contract/src/sandbox";
import type {
  EgressRequest, ProbeStateAnswer, ReserveRequest, SettleSent,
} from "../../contract/src/owner";

const COMPLETIONS = "/openai/v1/chat/completions";

interface Sandbox {
  readonly owner: string;
  readonly session: string;
  readonly token: string;
  readonly app: string;
  readonly connection: string;
  readonly model: string;
  readonly bound: Held;
  readonly opened: Opened;
  readonly key: string;
  /** The run the sandbox's calls name: the one the run door admitted. */
  readonly run: string;
  /** Its own secret, which its base URLs carry: only its CLI holds them. */
  readonly secret: string;
}

/** What the run's start handed the sandbox: the lease, its tokens and network, the env. */
interface Opened {
  readonly egress_token: string;
  readonly sync_token: string;
  readonly runner_token: string;
  readonly lease: { readonly lease_id: string; readonly epoch: number };
  readonly network: NetworkPlan;
  readonly env: Readonly<Record<string, string>>;
}

/**
 * One egress call through the doors, its answer handed back at once: the settle it
 * registers with `waitUntil` resolves only once its stream ended, which the test reads.
 */
function send(request: Request, environment: DoorsEnv = doorsEnv): Promise<Response> {
  return doors.fetch(request, environment, createExecutionContext());
}

/** An owner's object as the test reaches it: its own stub, every door of it. */
interface Held {
  readonly binding: Binding;
  readonly stub: ReturnType<typeof doorsEnv.OWNER.getByName>;
}

function ownerBound(owner: string): Held {
  return { binding: { owner, caller: owner, origin: null }, stub: doorsEnv.OWNER.getByName(owner) };
}

function sessionOf(sandbox: Sandbox): Binding {
  return { owner: sandbox.owner, caller: sandbox.owner, origin: null, session: sandbox.session };
}

/**
 * The sandbox's run ended, as its runner reports its CLI's exit on its event door: the run
 * settles, and its lease, with no run left under it, is given back.
 */
async function over(box: Sandbox): Promise<void> {
  const ended = await call(new Request(`${EGRESS_ORIGIN}/r/${box.run}/events`, {
    method: "POST", body: JSON.stringify({ frames: [], end: { exit_code: 0 } }),
    headers: { "Content-Type": "application/json", [SANDBOX_HEADER]: box.token,
               [GENERATION_HEADER]: "1", [RUNNER_HEADER]: box.opened.runner_token } }));
  expect(ended.status).toBe(200);
}

/**
 * A signed-in owner with a key of `source` (Groq's unless said) connected, its sandbox's
 * lease open and its network marked as the start that opened it was dispatched; the owner's
 * caps roomy unless `models` sets them.
 */
async function sandbox(models: Record<string, unknown> = {
  run_requests: 10_000, run_tokens: 1_000_000_000, run_cost: 1_000_000_000_000 },
                       source: keyof typeof KEY_PREFIXES = "groq"): Promise<Sandbox> {
  const owner = `user_${crypto.randomUUID().replace(/-/g, "")}`;
  const app = await signInApp({ owner });
  const key = `${KEY_PREFIXES[source]}${crypto.randomUUID()}`;
  const connected = await appPost("connections/key", app.access_token, app.session,
                                  { source, key });
  expect(connected.status).toBe(200);
  const { connection, models: ids } = await connected.json<{ connection: string;
                                                             models: string[] }>();
  const bound = ownerBound(owner);
  const { generation, policy } = await policyOf(owner);
  // The owner lets its key run whenever no plan can take a run (ADR-040 decision 2).
  await bound.stub.policyWrite({ ...bound.binding, session: app.session }, {
    expected_generation: generation,
    policy: { ...policy, models, places: { metered: { fallback: true } } } });
  // The run door admits pi on the key, which opens the sandbox's lease.
  await defineMain(owner, app, { engine: "pi", scopes: [] });
  const submitted = await appPost("agent/submit", app.access_token, null,
                                  { message: "go", client_send_id: "s-1" });
  expect(submitted.status).toBe(200);
  const { run_id: run } = await submitted.json<{ run_id: string }>();
  const start = (await recorded(owner)).starts.find((each) => each.run === run)!;
  const opened: Opened = { egress_token: egressTokenOf(start.network!.network)!,
                           sync_token: start.tokens!.sync_token,
                           runner_token: start.tokens!.runner_token, lease: start.lease,
                           network: start.network!, env: start.config.env };
  return { owner, session: app.session, token: opened.egress_token, app: app.access_token,
           connection, model: ids[0]!, bound, opened, key, run, secret: secretOf(start) };
}

function bodyOf(box: Pick<Sandbox, "model">, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ model: box.model, stream: true, max_completion_tokens: 900_000_000,
                          messages: [{ role: "user", content: "hi" }], ...extra });
}

function egressRequest(box: Pick<Sandbox, "token" | "connection" | "model" | "run" | "secret">,
                       path: string = COMPLETIONS,
                       init: { method?: string; headers?: Record<string, string>;
                               body?: string | null; generation?: string | null } = {}):
    Request {
  const generation = init.generation === undefined ? "1" : init.generation;
  const body = init.body === undefined ? bodyOf(box) : init.body;
  return new Request(`${EGRESS_ORIGIN}/r/${box.run}/${box.secret}/c/${box.connection}${path}`, {
    method: init.method ?? "POST",
    headers: {
      "content-type": "application/json",
      ...(body === null ? {} : { "content-length": String(new TextEncoder().encode(body)
        .byteLength) }),
      // What a model client in the sandbox sends: a placeholder in every credential place.
      authorization: `Bearer ta_ph_${box.connection}_0123456789abcdef`,
      "x-api-key": "ta_ph_placeholder", cookie: "session=s",
      ...(box.token === "" ? {} : { [SANDBOX_HEADER]: box.token }),
      ...(generation === null ? {} : { [GENERATION_HEADER]: generation }),
      ...init.headers,
    },
    body,
  });
}

/**
 * A gateway that reserves the call for the box's model, as the real one does once its parse
 * read it, then gives `answer`.
 */
function reservingGateway(box: Pick<Sandbox, "model">, answer: () => Answer): DoorsEnv {
  return { ...doorsEnv, EGRESS: {
    forward: async (_owner, _connection, _version, _blob, _request, reserve) => {
      await reserve!({ model: box.model, tier: null, fallbacks: [] });
      return answer();
    } } };
}

/** A gateway's answer to a forwarded call. */
type Answer = Awaited<ReturnType<DoorsEnv["EGRESS"]["forward"]>>;

/** An answer at `status`, its outcome line saying `outcome`. */
function answerOf(status: number, outcome: Record<string, unknown>): Answer {
  return { response: new Response("{}", { status }),
           outcome: new Response(`${JSON.stringify(outcome)}\n`).body! };
}

/** The real gateway's answer to a call stopped before it was sent: its own `499`, `failed`. */
function unsent(): Answer {
  return answerOf(499, { state: "failed" });
}

/**
 * A gateway that reserves the call (`reservingGateway`), then holds it until the door stops
 * it, and answers the stop with `answer`, or never.
 */
function stoppedGateway(box: Pick<Sandbox, "model">, answer: (() => Answer) | null): DoorsEnv {
  return { ...doorsEnv, EGRESS: {
    forward: async (_owner, _connection, _version, _blob, _request, reserve, stop) => {
      await reserve!({ model: box.model, tier: null, fallbacks: [] });
      await stop.getReader().read();
      return answer === null ? new Promise<Answer>(() => undefined) : answer();
    } } };
}

/** The call's reserve committed at the owner's object: its charge held. */
async function heldOf(owner: string): Promise<void> {
  await until(async () => (await spends(owner))[0]?.state === "held", "the reserve");
}

/** One egress call its client can leave (`leave`), sent through `environment`. */
function leavable(box: Sandbox, environment: DoorsEnv = doorsEnv,
                  request: Request = egressRequest(box)):
    { pending: Promise<Response>; leave: () => void } {
  const leaving = new AbortController();
  return { pending: send(new Request(request, { signal: leaving.signal }), environment),
           leave: () => leaving.abort() };
}

/** What the fake providers received at Groq's chat completions. */
async function forwarded(): Promise<{ headers: Record<string, string>; url: string;
                                      body: string }[]> {
  const log = await (await env.PROVIDERS.fetch("https://status.test/log")).json<
    { headers: Record<string, string>; url: string; body: string }[]>();
  return log.filter((entry) => new URL(entry.url).pathname === COMPLETIONS);
}

/** The owner's egress receipts, oldest first. */
async function receipts(owner: string) {
  return (await ownDoor(owner, "egressReceipts")).receipts.toReversed();
}

/** Each call's end, as its receipt holds it. */
async function reservations(owner: string) {
  return (await receipts(owner)).map(({ state, code, ended, outcome, status, bytes, path,
                                        method }) =>
    ({ state, code, ended, outcome, status, bytes, path, method }));
}

/** Each call's charge: its state (or the row's, uncharged), its rule, what it held and used. */
async function spends(owner: string) {
  return (await receipts(owner)).map(({ charge, state, rule, tokens, cost, est_cost }) =>
    ({ state: charge ?? state, rule, tokens, cost, est_cost }));
}

/** The owner's policy, as its `policyRead` door answers it. */
function policyOf(owner: string) {
  return ownDoor(owner, "policyRead");
}

/** The answer's refusal code. */
async function codeOf(response: Response): Promise<string> {
  return (await response.json<{ error: { code: string } }>()).error.code;
}

async function upstreamCancelled(id: string): Promise<boolean> {
  return (await (await env.PROVIDERS.fetch(`https://status.test/cancelled?id=${id}`))
    .json<{ cancelled: boolean }>()).cancelled;
}

/** Read until the stream ends: "done", or the message it was errored with. */
async function drained(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  for (;;) {
    try {
      if ((await reader.read()).done) {
        return "done";
      }
    } catch (error) {
      return (error as Error).message;
    }
  }
}

async function settledOf(owner: string): Promise<void> {
  await until(async () => (await reservations(owner))[0]!["state"] === "settled", "the settle");
}

/** The settle the door sent the owner's object, as it crossed the gate, once it settled. */
async function settleOf(owner: string): Promise<Record<string, unknown>> {
  await settledOf(owner);
  return ((await env.OWNER_GATE.seen(owner)).find((call) => call.method === "egressSettle")!
    .args as [Binding, Record<string, unknown>])[1];
}

/**
 * A policy write in the owner's session that changes the egress table, its lease's network
 * re-applied as the write commits, the sandbox answering `reapplied` (`applied` unless said).
 */
async function writeEgress(box: Sandbox,
                           reapplied: NetworkApplied = { state: "applied" }): Promise<void> {
  await env.SANDBOX_LOG.script(box.owner, { networkAnswer: reapplied });
  const { generation, policy } = await policyOf(box.owner);
  await box.bound.stub.policyWrite(sessionOf(box), {
    expected_generation: generation,
    policy: { ...policy, egress: { mode: "allowlist", destinations: [] } } });
}

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  await env.PROVIDERS.fetch("https://status.test/log", { method: "DELETE" });
  restore = serveFirstPartyDocument();
});

afterEach(() => {
  restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the egress door", () => {
  it("forwards a live token's call with the sealed key in place of every credential, its " +
     "output cap clamped, streams the answer back and settles it at pi-ai's cost", async () => {
    const box = await sandbox();
    const body = bodyOf(box);
    const response = await send(egressRequest(
      box, `${COMPLETIONS}?key=ta_ph&KEY=ta_ph&Access_Token=ta_ph`));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-upstream")).toBe("fake");
    expect(response.headers.get("x-ta-resealed")).toBeNull();
    const text = await response.text();
    expect(text).toBe(EGRESS_CHUNKS.join(""));
    const [sent, ...more] = await forwarded();
    expect(more).toEqual([]);
    expect(sent!.url).toBe(`https://api.groq.com${COMPLETIONS}`);
    expect(sent!.headers["authorization"]).toBe(`Bearer ${box.key}`);
    for (const stripped of ["x-api-key", "cookie", SANDBOX_HEADER, GENERATION_HEADER]) {
      expect(sent!.headers[stripped]).toBeUndefined();
    }
    expect(JSON.stringify(sent)).not.toContain("ta_ph");
    expect(JSON.stringify(sent)).not.toContain(box.token);
    const reserved = (await spends(box.owner))[0]!;
    const forwardedBody = JSON.parse(sent!.body) as Record<string, unknown>;
    // The output cap the reservation leaves, in place of the 900M the client asked.
    expect(forwardedBody["max_completion_tokens"]).toBeLessThan(900_000_000);
    expect(forwardedBody["max_completion_tokens"]).toBeGreaterThan(0);
    // The rest as the client sent it, but for the usage report the gateway asks for.
    expect({ ...forwardedBody, max_completion_tokens: 0 }).toEqual({
      ...JSON.parse(body), max_completion_tokens: 0, stream_options: { include_usage: true } });
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toEqual([{
      state: "settled", code: null, ended: null, outcome: "complete", status: 200,
      bytes: new TextEncoder().encode(text).byteLength,
      // Its receipt keeps the path alone, never the query the sandbox wrote.
      path: COMPLETIONS, method: "POST" }]);
    // The open carried the body's length; the settle, pi-ai's own reading of the stream as
    // the gateway metered it (its price is the gateway's test, `gateway/test/meter.test.ts`).
    const calls = await env.OWNER_GATE.seen(box.owner);
    const asked = (door: string) => (calls.find((call) => call.method === door)!
      .args as [Binding, Record<string, unknown>])[1];
    expect(asked("egressOpen")["bytes_hint"]).toBe(new TextEncoder().encode(body).byteLength);
    const spend = asked("egressSettle")["spend"] as { state: string; tokens: number;
                                                      cost: number };
    expect(spend).toMatchObject({ state: "succeeded", tokens: EGRESS_USAGE.total_tokens });
    expect(spend.cost).toBeGreaterThan(0);
    // Charged at it, in the owner's own unit (the owner's test, `owner/test/egress.test.ts`).
    const [charged] = await spends(box.owner);
    expect(charged).toMatchObject({ state: "succeeded", rule: null,
                                    tokens: EGRESS_USAGE.total_tokens,
                                    est_cost: reserved["est_cost"] });
    expect(charged!.cost).toBeGreaterThan(0);
  });

  it("streams an SSE answer as the provider writes it, unbuffered, its type kept", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-stream" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    // The first event and the pings after it arrive while the provider is still writing.
    while (!seen.includes(": ping")) {
      const { value, done } = await reader.read();
      expect(done).toBe(false);
      seen += decoder.decode(value, { stream: true });
    }
    expect(seen.startsWith(EGRESS_CHUNKS[0]!.slice(0, 20))).toBe(true);
    expect(await upstreamCancelled("stream")).toBe(false);
    await reader.cancel();
    await settledOf(box.owner);
    await until(() => upstreamCancelled("stream"), "the upstream cancel");
  });

  it("forwards a read of a sealed endpoint free: no charge, no metering", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, "/openai/v1/models",
                                              { method: "GET", body: null }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [] });
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ state: "settled", method: "GET",
                                                           outcome: "complete", status: 200 }]);
    expect(await spends(box.owner)).toEqual([{ state: "settled", rule: null, tokens: null,
                                               cost: null, est_cost: null }]);
  });

  it("settles a stream that reported no usage unknown, keeping its whole charge", async () => {
    const box = await sandbox();
    for (let i = 0; i < 3; i++) {
      const response = await send(egressRequest(box, COMPLETIONS, {
        headers: { "user-agent": "nousage" } }));
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("one ");
      await until(async () => (await reservations(box.owner))
        .filter((row) => row["state"] === "settled").length === i + 1, "the settle");
    }
    const charged = await spends(box.owner);
    expect(charged).toHaveLength(3);
    for (const row of charged) {
      expect(row).toMatchObject({ state: "unknown", cost: null, tokens: null });
      expect(row.est_cost).toBeGreaterThan(0);
    }
  });

  it("prices a dated snapshot as the model the call named, and keeps its id", async () => {
    // A call whose reservation held a fallback stays unknown: `gateway/test/entry.test.ts`, on
    // OpenRouter, since Groq, the one source these calls reach, takes no list (below).
    const box = await sandbox();
    const named = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "snapshot" } }));
    await named.text();
    await settledOf(box.owner);
    const [settled] = await receipts(box.owner);
    expect(settled).toMatchObject({ charge: "succeeded", served: `${box.model}-2026-01-01` });
    expect(settled!["cost"] as number).toBeGreaterThan(0);
  });

  it("reserves the model the gateway's parse read through the door's callback, and refuses " +
     "one the connection lacks, or a body too large, before any forward", async () => {
    const box = await sandbox();
    let metered: unknown;
    const watching: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (_owner, _connection, _version, _blob, _request, reserve) => {
        metered = await reserve!({ model: box.model, tier: null, fallbacks: [] });
        return { response: new Response("ok"),
                 outcome: new Response("{\"state\":\"unknown\"}\n").body! };
      } } };
    const response = await send(egressRequest(box), watching);
    expect(await response.text()).toBe("ok");
    expect(metered).toMatchObject({ metering: { model: box.model, tier: null } });
    await settledOf(box.owner);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown" }]);
    const other = await sandbox();
    // The object's own refusal and receipt, though the gateway answered its own code.
    const unknown = await send(egressRequest(other, COMPLETIONS, {
      body: bodyOf(other, { stream: false, model: "no-such-model" }) }), { ...doorsEnv,
      EGRESS: { forward: async (_owner, _connection, _version, _blob, _request, reserve) => {
        await reserve!({ model: "no-such-model", tier: null, fallbacks: [] });
        return { response: Response.json({ error: { code: "egress_reserve_refused" } },
                                         { status: 403 }),
                 outcome: new Response("{\"state\":\"failed\"}\n").body! };
      } } });
    const answer = await unknown.json<{ error: { code: string }; receipt: string }>();
    expect([unknown.status, answer.error.code]).toEqual([404, "egress_unknown_model"]);
    expect((await receipts(other.owner))[0]).toMatchObject(
      { reservation: answer.receipt, state: "refused", code: "egress_unknown_model" });
    const large = await send(egressRequest(other, COMPLETIONS, {
      headers: { "content-length": String(EGRESS_BODY_MAX + 1) } }));
    expect([large.status, await codeOf(large)]).toEqual([413, "egress_too_large"]);
    // However many digits it has (RFC 9110 §8.6 sets no width on a length).
    const wide = await send(egressRequest(other, COMPLETIONS, {
      headers: { "content-length": `1${"0".repeat(20)}` } }));
    expect([wide.status, await codeOf(wide)]).toEqual([413, "egress_too_large"]);
    expect(await forwarded()).toEqual([]);
  });

  it("admits a call with no hint and reserves it with what the real gateway's parse read, " +
     "wherever the body put its model", async () => {
    const box = await sandbox();
    const asked: { open: unknown[]; reserve: unknown[] } = { open: [], reserve: [] };
    const getByName = doorsEnv.OWNER.getByName.bind(doorsEnv.OWNER);
    vi.spyOn(doorsEnv.OWNER, "getByName").mockImplementation((name: string) => {
      const real = getByName(name);
      return { egressOpen: (binding: Binding, request: EgressRequest) => {
                 asked.open.push(request);
                 return real.egressOpen(binding, request);
               },
               egressReserve: (binding: Binding, request: ReserveRequest) => {
                 asked.reserve.push(request);
                 return real.egressReserve(binding, request);
               },
               egressBeat: (binding: Binding, request: { reservation: string }) =>
                 real.egressBeat(binding, request),
               egressSettle: (binding: Binding, request: SettleSent) =>
                 real.egressSettle(binding, request) } as unknown as typeof real;
    });
    // The model the last key, after the messages, as JSON allows anywhere in an object. (The
    // fallbacks a call lists are handed on with it: `gateway/test/entry.test.ts`, on
    // OpenRouter; Groq takes none.)
    const body = `{"messages":[{"role":"user","content":"hi"}],"stream":true,` +
      `"max_completion_tokens":10,"model":${JSON.stringify(box.model)}}`;
    const response = await send(egressRequest(box, COMPLETIONS, { body }));
    expect(response.status).toBe(200);
    await response.text();
    vi.restoreAllMocks();
    expect(asked.open).toEqual([{ run: box.run, connection: box.connection, method: "POST",
                                  path: COMPLETIONS,
                                  bytes_hint: new TextEncoder().encode(body).byteLength }]);
    expect(asked.reserve).toEqual([{ reservation: expect.any(String), model: box.model,
                                     tier: null, fallbacks: [] }]);
    await settledOf(box.owner);
    expect(await spends(box.owner)).toMatchObject([{ state: "succeeded" }]);
  });

  it("answers an admission refusal before any of the body is read", async () => {
    const box = await sandbox();
    let called = false;
    let pulled = 0;
    const watching: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async () => {
        called = true;
        return { response: new Response("ok"), outcome: new ReadableStream() };
      } } };
    await over(box);
    const counted = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
    }, { highWaterMark: 0 });
    const response = await send(new Request(egressRequest(box), {
      body: counted, headers: { ...Object.fromEntries(egressRequest(box).headers),
                                "content-length": String(8 * 1024 * 1024) } }), watching);
    expect([response.status, await codeOf(response)]).toEqual([401, "egress_lease_closed"]);
    expect(called).toBe(false);
    expect(pulled).toBe(0);
  });

  it("streams a 16 MiB body to the gateway byte-exact, unread", async () => {
    const box = await sandbox();
    let received: Uint8Array | null = null;
    let declared: string | null = null;
    const watching: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (_owner, _connection, _version, _blob, request) => {
        declared = request.headers.get("content-length");
        received = new Uint8Array(await request.arrayBuffer());
        return { response: new Response("ok"),
                 outcome: new Response("{\"state\":\"unknown\"}\n").body! };
      } } };
    const bytes = new Uint8Array(EGRESS_BODY_MAX);
    for (let at = 0; at < bytes.length; at += 4096) {
      bytes[at] = (at / 4096) % 251;
    }
    const response = await send(new Request(egressRequest(box), {
      body: new Blob([bytes]).stream(),
      headers: { ...Object.fromEntries(egressRequest(box).headers),
                 "content-length": String(bytes.length) } }), watching);
    expect(await response.text()).toBe("ok");
    expect(declared).toBe(String(bytes.length));
    expect(received!.length).toBe(bytes.length);
    expect(Buffer.compare(Buffer.from(received!), Buffer.from(bytes))).toBe(0);
    await settledOf(box.owner);
  });

  it("refuses what the charge cannot bound before any forward: several choices, a paid " +
     "server-side tool", async () => {
    const box = await sandbox();
    for (const [extra, status, code] of [
      // A fallback list where its vendor takes none: Groq's record names no list.
      [{ models: [box.model] }, 403, "unmetered"],
      [{ n: 3 }, 400, "egress_multiple_choices"],
      [{ web_search_options: {} }, 403, "egress_unmetered_tool"],
      [{ tools: [{ type: "browser_search" }] }, 403, "egress_unmetered_tool"],
      [{ modalities: ["text", "audio"] }, 403, "egress_unpriced_option"],
      [{ service_tier: "flex" }, 403, "egress_unpriced_option"]] as const) {
      const response = await send(egressRequest(box, COMPLETIONS, { body: bodyOf(box, extra) }));
      expect([response.status, await codeOf(response)]).toEqual([status, code]);
    }
    expect(await forwarded()).toEqual([]);
  });

  it("passes the provider's own refusal through, and settles it at no cost", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "busy" } }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("7");
    expect(await response.json()).toEqual({ error: { message: "rate limited" } });
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "complete", status: 429 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "failed", cost: 0 }]);
  });

  it("keeps the gateway's own header from the sandbox, and settles despite a misshapen one",
     async () => {
    const box = await sandbox();
    const resealing = reservingGateway(box, () => ({
      response: new Response("ok", { headers: { "x-ta-resealed": "{\"blob\":1}",
                                                "x-upstream": "fake" } }),
      outcome: new Response("{\"state\":\"unknown\"}\n").body! }));
    const response = await send(egressRequest(box), resealing);
    expect(response.headers.get("x-ta-resealed")).toBeNull();
    expect(response.headers.get("x-upstream")).toBe("fake");
    expect(await response.text()).toBe("ok");
    // The owner, the shape's one parser, logs it (`connections.test.ts` "malformed").
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ state: "settled",
                                                           outcome: "complete", bytes: 2 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null }]);
  });

  it("fails the call on a gateway header that does not parse: the gateway's own bug",
     async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const box = await sandbox();
    const resealing = reservingGateway(box, () => ({
      response: new Response("ok", { headers: { "x-ta-resealed": "{\"blob\"" } }),
      outcome: new Response("{\"state\":\"unknown\"}\n").body! }));
    const response = await send(egressRequest(box), resealing);
    expect([response.status, await codeOf(response)]).toEqual([502, "egress_gateway_failed"]);
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ state: "settled", outcome: "failed",
                                                           status: 200, bytes: 0 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null }]);
    expect(logged).toHaveBeenCalledWith("egress: the gateway's x-ta-resealed header does not parse");
  });

  it("hands the sandbox two tokens, its network and its clients' environment once",
     async () => {
    const box = await sandbox();
    expect(verifyToken(env.ROUTING_KEYRING, "egress", box.opened.egress_token))
      .toMatchObject({ owner: box.owner });
    expect(verifyToken(env.ROUTING_KEYRING, "sync", box.opened.sync_token))
      .toMatchObject({ owner: box.owner });
    const { network } = box.opened;
    expect([egressTokenOf(network.network), generationOf(network.network)])
      .toEqual([box.token, 1]);
    expect(JSON.stringify(network)).not.toContain(box.opened.sync_token);
    expect(network.network.denyOut).toEqual(["0.0.0.0/0"]);
    expect(network.network.allowOut).toEqual(["*", "egress.tinyassets.io"]);
    expect(box.opened.env["GROQ_BASE_URL"])
      .toBe(`https://egress.tinyassets.io/r/${box.run}/${box.secret}/c/${box.connection}/openai/v1`);
    expect(box.opened.env["GROQ_API_KEY"]).toMatch(
      new RegExp(`^ta_ph_${box.connection}_[0-9a-f]{32}$`));
    expect(JSON.stringify(box.opened.env)).not.toContain(box.key);
    // No directory entry is written for either token.
    expect((await env.DIRECTORY.list({ prefix: "l:" })).keys).toEqual([]);
    // A call through the door hands the object the token's hash, never its secret (that the
    // lease keeps the hash alone is the owner's test, `owner/test/egress.test.ts`).
    await env.OWNER_GATE.seen(box.owner);
    await (await send(egressRequest(box))).text();
    const [opened] = await crossed(box.owner, "egressOpen");
    expect(JSON.stringify(opened)).not.toContain(box.token.split(".")[2]);
    expect(JSON.stringify(opened))
      .toContain(verifyToken(env.ROUTING_KEYRING, "egress", box.token)!.hash);
  });
});

describe("a refused call", () => {
  it.each([
    ["no token", "", 401, "egress_token_missing"],
    ["a malformed token", "not-a-token", 401, "egress_token_unknown"],
    ["a token naming no owner", `${"!".repeat(4)}.2000000000.${"A".repeat(43)}.${"A".repeat(43)}`, 401,
     "egress_token_unknown"],
    ["the old two-part form", `${btoa("user_x")}.${"A".repeat(43)}`, 401, "egress_token_unknown"],
    ["the round-1 three-part form", `${btoa("user_x")}.${"A".repeat(43)}.${"A".repeat(43)}`, 401,
     "egress_token_unknown"],
  ])("with %s is refused before any object, and forwards nothing", async (_what, token, status,
                                                                         code) => {
    const box = await sandbox();
    const spy = vi.spyOn(doorsEnv.OWNER, "getByName");
    const response = await send(egressRequest({ ...box, token }));
    expect([response.status, await codeOf(response)]).toEqual([status, code]);
    expect(spy).not.toHaveBeenCalled();
    expect(await forwarded()).toEqual([]);
  });

  it("with an empty token header is a missing token", async () => {
    const box = await sandbox();
    const response = await send(egressRequest({ ...box, token: "" }, COMPLETIONS, {
      headers: { [SANDBOX_HEADER]: "" } }));
    expect([response.status, await codeOf(response)]).toEqual([401, "egress_token_missing"]);
  });

  it("with a forged or altered token, or the sync token, never reaches the object", async () => {
    const box = await sandbox();
    const victim = `user_${crypto.randomUUID().replace(/-/g, "")}`;
    const otherKey = keyring("k2", ["k1", "k2"]);
    const [routing, expires, secret, kid, mac] = box.token.split(".") as
      [string, string, string, string, string];
    const flip = (part: string) => `${part.slice(0, 5)}${part[5] === "A" ? "B" : "A"}${
      part.slice(6)}`;
    const victimRouting = btoa(victim).replace(/=+$/, "");
    const later = String(Number(expires) + 86_400);
    const spy = vi.spyOn(doorsEnv.OWNER, "getByName");
    for (const token of [
      mintToken(otherKey, "egress", victim, Number(expires)).token,  // another key's MAC
      mintToken(keyring("k3"), "egress", victim, Number(expires)).token,  // a kid not held
      `${victimRouting}.${expires}.${secret}.${kid}.${mac}`,  // a MAC moved to another owner
      `${routing}.${later}.${secret}.${kid}.${mac}`,          // the expiry pushed out
      `${routing}.${expires}.${flip(secret)}.${kid}.${mac}`,  // the secret altered
      `${routing}.${expires}.${secret}.${kid}.${flip(mac)}`,  // the MAC altered
      `${routing}.${expires}.${secret}.${kid === "k1" ? "k2" : "k1"}.${mac}`,  // the kid moved
      box.opened.sync_token,                              // the other kind's MAC
      mintToken(env.ROUTING_KEYRING, "sync", victim, Number(expires)).token]) {
      const response = await send(egressRequest({ ...box, token }));
      expect([response.status, await codeOf(response)]).toEqual([401, "egress_token_unknown"]);
    }
    expect(spy).not.toHaveBeenCalled();
    expect(await reached(victim)).toBe(false);
    expect(await forwarded()).toEqual([]);
  });

  it("with a token past its run's deadline is refused at the door, no object reached",
     async () => {
    const box = await sandbox();
    const spy = vi.spyOn(doorsEnv.OWNER, "getByName");
    const dead = mintToken(env.ROUTING_KEYRING, "egress", box.owner,
                           Math.floor(Date.now() / 1000) - 1).token;
    const response = await send(egressRequest({ ...box, token: dead }));
    expect([response.status, await codeOf(response)]).toEqual([401, "egress_token_expired"]);
    expect(spy).not.toHaveBeenCalled();
    expect(await reservations(box.owner)).toEqual([]);
  });

  // A lease that lapsed is refused so by the owner's test, on its clock
  // (`owner/test/egress.test.ts`).
  it("with an unknown secret under a true MAC, or a lease that closed, is refused by the " +
     "owner's object, and by a never-seen owner's", async () => {
    const box = await sandbox();
    const deadline = Math.floor(Date.now() / 1000) + 3600;
    const unknown = mintToken(env.ROUTING_KEYRING, "egress", box.owner, deadline).token;
    const response = await send(egressRequest({ ...box, token: unknown }));
    expect([response.status, await codeOf(response)]).toEqual([401, "egress_lease_closed"]);
    const stranger = `user_${crypto.randomUUID().replace(/-/g, "")}`;
    const theirs = await send(egressRequest({ ...box,
      token: mintToken(env.ROUTING_KEYRING, "egress", stranger, deadline).token }));
    expect(theirs.status).toBe(403);
    // Its object asked once (that it keeps no row of the call is the owner's test).
    expect(await crossed(stranger, "egressOpen")).toHaveLength(1);
    const other = await sandbox();
    await over(other);
    const closed = await send(egressRequest(other));
    expect([closed.status, await codeOf(closed)]).toEqual([401, "egress_lease_closed"]);
    expect(await forwarded()).toEqual([]);
  });

  it("names a connection that is not its run's, an endpoint not sealed (a write of a read), " +
     "or no body length", async () => {
    const box = await sandbox();
    const other = await sandbox();
    for (const [request, status, code] of [
      [egressRequest({ ...box, connection: other.connection }), 403, "egress_run_connection"],
      [egressRequest({ ...box, connection: `c${"0".repeat(24)}` }), 403,
       "egress_run_connection"],
      [egressRequest(box, "/openai/v1/files"), 403, "egress_endpoint_refused"],
      [egressRequest(box, "/openai/v1/chat/completions%2F..%2Fadmin"), 403,
       "egress_endpoint_refused"],
      [egressRequest(box, "/openai/v1/models", { body: "{}" }), 403, "egress_endpoint_refused"],
      // A query parameter the API's rules do not allow (chat completions allow none).
      [egressRequest(box, `${COMPLETIONS}?stream=true`), 403, "egress_endpoint_refused"],
      [egressRequest(box, COMPLETIONS, { headers: { "content-length": "" } }), 411,
       "egress_length_required"],
    ] as const) {
      const response = await call(request);
      expect([response.status, await codeOf(response)]).toEqual([status, code]);
    }
    expect(await forwarded()).toEqual([]);
    // The refused query's receipt keeps its path alone.
    expect((await receipts(box.owner)).filter(({ code }) => code === "egress_endpoint_refused")
      .map(({ path }) => path)).toEqual(["/openai/v1/files",
                                         "/openai/v1/chat/completions%2F..%2Fadmin",
                                         "/openai/v1/models", COMPLETIONS]);
    // Its answer names the call as the door received it, a query value hidden beside its
    // name, and what the connection is sealed for, as a provider SDK shows the message.
    const sealed = "\\(POST /openai/v1/chat/completions; GET /openai/v1/models\\)$";
    for (const [path, shown] of [
      ["/openai/v1/files", "POST /openai/v1/files"],
      [`${COMPLETIONS}?stream=true&n=2`, `POST ${COMPLETIONS}\\?stream=…&n=…`],
    ] as const) {
      const response = await call(egressRequest(box, path));
      const { error } = await response.json<{ error: { code: string; message: string } }>();
      expect(error.code).toBe("egress_endpoint_refused");
      expect(error.message)
        .toMatch(new RegExp(`^${shown} is not a call this connection is sealed for ${sealed}`));
    }
  });

  it("past the owner's spend caps is refused before any forward, its receipt kept",
     async () => {
    const box = await sandbox({ run_cost: 1 });
    const response = await send(egressRequest(box));
    expect([response.status, await codeOf(response)]).toEqual([402, "egress_spend_refused"]);
    expect(await spends(box.owner)).toMatchObject([{ state: "refused", rule: "run_cost" }]);
    expect(await forwarded()).toEqual([]);
  });

  it("of a suspended owner (billing refuses work) or an erased one is refused", async () => {
    const box = await sandbox();
    await box.bound.stub.admissionSet({ owner: box.owner, caller: PLATFORM_CALLER, origin: null },
                                      { reason: "billing", suspended: true });
    const suspended = await send(egressRequest(box));
    expect([suspended.status, await codeOf(suspended)]).toEqual([403, "owner_suspended"]);
    // An erased owner's tombstone refuses every door (the owner's test, on its clock).
    await refuseOnce("egressOpen", box.owner,
                     new Refusal("owner_erased", "owner_erased: the owner's account was erased"));
    const erased = await send(egressRequest(box));
    expect([erased.status, await codeOf(erased)]).toEqual([403, "owner_erased"]);
    expect(await forwarded()).toEqual([]);
  });

  it("under a stale egress generation, or a network older than the policy's", async () => {
    const box = await sandbox();
    for (const generation of [null, "0", "2", "x"]) {
      const stale = await send(egressRequest(box, COMPLETIONS, { generation }));
      expect([stale.status, await codeOf(stale)]).toEqual([409, "egress_policy_stale"]);
    }
    // An egress write since the start, whose re-apply finds no sandbox: the network it
    // applied is generation 1's still.
    await writeEgress(box, { state: "lost" });
    const unapplied = await send(egressRequest(box, COMPLETIONS, { generation: "2" }));
    expect([unapplied.status, await codeOf(unapplied)]).toEqual([409, "egress_network_stale"]);
    expect(await forwarded()).toEqual([]);
  });

  it("for the headers E2B's transform set reaches no gateway, so the sandbox may send it " +
     "once more on a fresh connection (`TRANSFORM_CODES`)", async () => {
    let called = false;
    const watching: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async () => {
        called = true;
        return { response: new Response("ok"), outcome: new ReadableStream() };
      } } };
    const box = await sandbox();
    const closed = await sandbox();
    await over(closed);
    const past = mintToken(env.ROUTING_KEYRING, "egress", box.owner,
                           Math.floor(Date.now() / 1000) - 1).token;
    const requests: Record<string, Request> = {
      egress_token_missing: egressRequest({ ...box, token: "" }),
      egress_token_unknown: egressRequest({ ...box, token: "not-a-token" }),
      egress_token_expired: egressRequest({ ...box, token: past }),
      egress_lease_closed: egressRequest(closed),
      egress_policy_stale: egressRequest(box, COMPLETIONS, { generation: null }),
    };
    expect(Object.keys(requests).sort()).toEqual([...TRANSFORM_CODES].sort());
    for (const [code, request] of Object.entries(requests)) {
      const response = await send(request, watching);
      expect(await codeOf(response), code).toBe(code);
    }
    expect(called).toBe(false);
  });

  it("is refused in maintenance before any object, in the gateway's own shape", async () => {
    const box = await sandbox();
    await setControl({ outside: "on", ordinary: "canary", canary: [], inbound: false });
    const response = await send(egressRequest(box));
    expect([response.status, response.headers.get("Retry-After"), await response.json()])
      .toEqual([503, "60", { error: { code: "unavailable", message: MAINTENANCE } }]);
    expect(await reservations(box.owner)).toEqual([]);
  });

  it("answers an overloaded owner object in the gateway's own shape, 429 and a second",
     async () => {
    const box = await sandbox();
    const busy = Object.assign(new Error("Durable Object is overloaded"), { overloaded: true });
    vi.spyOn(doorsEnv.OWNER, "getByName").mockImplementation(() => ({
      egressOpen: () => Promise.reject(busy) }) as never);
    const response = await send(egressRequest(box));
    expect([response.status, response.headers.get("Retry-After"), await response.json()])
      .toEqual([429, "1", { error: { code: "object_overloaded",
                                     message: "this account is busy" } }]);
    expect(await forwarded()).toEqual([]);
  });

  it("settles an overloaded object once, never through a fresh stub: the object settles " +
     "it lost", async () => {
    const box = await sandbox();
    const busy = Object.assign(new Error("Durable Object is overloaded"), { overloaded: true });
    const settle = vi.fn(() => Promise.reject(busy));
    const getByName = doorsEnv.OWNER.getByName.bind(doorsEnv.OWNER);
    vi.spyOn(doorsEnv.OWNER, "getByName").mockImplementation((name: string) => {
      const real = getByName(name);
      return { egressOpen: (binding: Binding, request: EgressRequest) =>
                 real.egressOpen(binding, request),
               egressReserve: (binding: Binding, request: ReserveRequest) =>
                 real.egressReserve(binding, request),
               egressBeat: () => Promise.resolve(true),
               egressSettle: settle } as unknown as typeof real;
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ctx = createExecutionContext();
    await (await doors.fetch(egressRequest(box), doorsEnv, ctx)).text();
    await waitOnExecutionContext(ctx);
    vi.restoreAllMocks();
    expect(settle).toHaveBeenCalledTimes(1);
    expect(await reservations(box.owner)).toMatchObject([{ state: "open" }]);
  });
});

describe("a sandbox token", () => {
  it("reaches no other door: /api, /mcp and /app refuse it, and the egress origin serves " +
     "nothing else", async () => {
    const box = await sandbox();
    for (const token of [box.token, box.opened.sync_token]) {
      const headers = { [SANDBOX_HEADER]: token, [GENERATION_HEADER]: "1",
                        Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
      for (const path of ["/api/tools/read_collections", "/mcp", "/app/api/agent/status"]) {
        const response = await call(new Request(url(path), { method: "POST", headers,
                                                             body: "{}" }));
        expect(response.status).toBe(401);
      }
      for (const path of ["/api/tools/read_collections", "/mcp", "/app/api/agent/status", "/c",
                          `/c/${box.connection}`]) {
        const response = await call(new Request(`${EGRESS_ORIGIN}${path}`, {
          method: "POST", headers, body: "{}" }));
        expect(response.status).toBe(404);
      }
    }
    expect(await forwarded()).toEqual([]);
  });
});

describe("a policy write mid-stream", () => {
  it("ends the stream and settles it; a write that changed egress re-applies the network, " +
     "and the next call through it is answered", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-policy" } }));
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    // The gateway holds back a secret's length less one, in case a secret spans chunks.
    const first = (await reader.read()).value!.byteLength;
    expect(first).toBeGreaterThan(0);
    await writeEgress(box);
    await settledOf(box.owner);
    expect(await drained(reader)).toBe("egress_ended");
    expect(await reservations(box.owner)).toMatchObject([{
      state: "settled", ended: "policy", outcome: "ended", status: 200, bytes: first }]);
    // A cut stream's usage cannot be read: its whole reservation is kept.
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null }]);
    await until(() => upstreamCancelled("policy"), "the upstream cancel");
    const old = await send(egressRequest(box));
    expect([old.status, await codeOf(old)]).toEqual([409, "egress_policy_stale"]);
    // The `runs` lane the write woke re-applied the lease's network under generation 2 (the
    // sandbox Worker's `network`), on the object's own alarm, so a call through it is answered.
    await until(async () => (await recorded(box.owner)).networks.length > 0, "the re-apply");
    const asked = (await recorded(box.owner)).networks;
    expect(asked).toMatchObject([{ lease: box.opened.lease }]);
    expect(asked.map((each) => generationOf(each.network.network))).toEqual([2]);
    const applied = await send(egressRequest(box, COMPLETIONS, { generation: "2" }));
    expect(applied.status).toBe(200);
    expect(await applied.text()).toBe(EGRESS_CHUNKS.join(""));
  });
});

describe("settlement", () => {
  it("records a client's abort, the provider's request cancelled", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-abort" } }));
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "aborted", ended: null,
                                                           status: 200 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown" }]);
    await until(() => upstreamCancelled("abort"), "the upstream cancel");
  });

  it("trusts the meter only for an answer that completed: a cut one keeps its whole charge",
     async () => {
    const box = await sandbox();
    const claiming = reservingGateway(box, () => ({
      response: new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("data: one\n\n"));
        },
      })),
      // A meter that claims a cost however the stream ended.
      outcome: new Response("{\"state\":\"succeeded\",\"tokens\":1,\"cost\":0.000001}\n")
        .body! }));
    const response = await send(egressRequest(box), claiming);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "aborted" }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null }]);
  });

  it("hands the owner a refused call's outcome and reset however its client's read ended",
     async () => {
    const reset = 1796774400;
    const refusal = "{\"error\":{\"code\":429}}";
    const refusing = (box: Sandbox, ends: boolean) => reservingGateway(box, () => ({
      response: new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(refusal));
          if (ends) {
            controller.close();
          }
        },
      }), { status: 429 }),
      outcome: new Response(`${JSON.stringify({ state: "failed", reset })}\n`).body! }));
    // Each settles at no cost, its reservation released.
    const settles = async (owner: string, outcome: string) => {
      expect(await settleOf(owner), outcome).toMatchObject({
        outcome, status: 429, spend: { state: "failed", reset } });
      expect(await spends(owner), outcome).toMatchObject([{ state: "failed", cost: 0 }]);
    };
    const whole = await sandbox();
    const answer = await send(egressRequest(whole), refusing(whole, true));
    expect([answer.status, await answer.text()]).toEqual([429, refusal]);
    await settles(whole.owner, "complete");
    const left = await sandbox();
    const cut = (await send(egressRequest(left), refusing(left, false))).body!.getReader();
    await cut.read();
    await cut.cancel();
    await settles(left.owner, "aborted");
    const ended = await sandbox();
    const held = (await send(egressRequest(ended), refusing(ended, false))).body!.getReader();
    await held.read();
    await over(ended);
    expect(await drained(held)).toBe("egress_ended");
    await settles(ended.owner, "ended");
  });

  it("settles a refusal its client left mid-answer through the real gateway: failed at no " +
     "cost, the reset its vendor stated its run's", async () => {
    // The model the fake's listing of an OpenRouter key names (`fake-providers.ts`).
    const box = { ...await sandbox(undefined, "openrouter"), model: "openrouter/auto" };
    const response = await send(egressRequest(box, "/api/v1/chat/completions", {
      headers: { "user-agent": "slow-refusal" } }));
    expect(response.status).toBe(429);
    const reader = response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "aborted", status: 429 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "failed", cost: 0 }]);
    // The platform's probe (`probeState`) reads the run's refused calls, its reset and its
    // limit: `unknown` while the gateway hands none (`vendor-limit-reset.md` part 7).
    const probed = await callDoor({ stub: doorsEnv.OWNER.getByName(box.owner), binding: {
                                    owner: box.owner, caller: PLATFORM_CALLER, origin: null } },
                                  "probeState", { run_id: box.run }, new AbortController().signal);
    expect((probed as ProbeStateAnswer).run)
      .toEqual({ refused: [{ status: 429, count: 1 }], reset: REFUSAL.reset, limit: "unknown" });
    await until(() => upstreamCancelled("refusal"), "the upstream cancel");
  });

  it("keeps the whole charge of the gateway's own refusal its client left: it may have " +
     "reached the provider", async () => {
    const box = await sandbox();
    const unreached = reservingGateway(box, () => ({
      response: new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{\"error\":{\"code\":"));
        },
      }), { status: 502 }),
      outcome: new Response("{\"state\":\"unknown\"}\n").body! }));
    const reader = (await send(egressRequest(box), unreached)).body!.getReader();
    await reader.read();
    await reader.cancel();
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "aborted", status: 502 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null }]);
  });

  it("is registered with waitUntil at open, so a client that leaves before the answer " +
     "still settles", async () => {
    const box = await sandbox();
    let release: (answer: { response: Response; outcome: ReadableStream<Uint8Array> }) => void =
      () => undefined;
    const slow: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: () => new Promise((resolve) => { release = resolve; }) } };
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (promise: Promise<unknown>) => { waits.push(promise); },
                  passThroughOnException: () => undefined, props: {} } as unknown as
      ExecutionContext;
    const pending = serveEgress(egressRequest(box), slow, ctx);
    await until(async () => (await reservations(box.owner)).length === 1, "the open");
    expect(waits.length).toBe(1);
    expect((await reservations(box.owner))[0]!["state"]).toBe("open");
    release({ response: new Response("ok"),
              outcome: new Response("{\"state\":\"failed\"}\n").body! });
    const response = await pending;
    expect(await response.text()).toBe("ok");
    await Promise.all(waits);
    expect((await reservations(box.owner))[0]!["outcome"]).toBe("complete");
  });

  it("settles through a fresh stub when the first settle's answer was lost", async () => {
    const box = await sandbox();
    const response = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-reset" } }));
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    await reader.read();
    // The settle's first call is lost on its way (as to an object that reset), never sent.
    await env.OWNER_GATE.arm({ method: "egressSettle", name: box.owner, hold: "before" });
    await writeEgress(box);
    const ending = drained(reader);
    const [held] = await env.OWNER_GATE.held(HELD_WAIT_MS);
    await env.OWNER_GATE.lose(held!.id);
    expect(await ending).toBe("egress_ended");
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ state: "settled",
                                                           outcome: "ended" }]);
  });

  it("closes the gateway's stop stream when the stream ends before any answer", async () => {
    const box = await sandbox();
    let stopped = false;
    const holding: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (_owner, _connection, _version, _blob, _request, _metering, stop) => {
        await stop.getReader().read();
        stopped = true;
        return unsent();
      } } };
    const pending = send(egressRequest(box), holding);
    await until(async () => (await reservations(box.owner)).length === 1, "the open");
    expect(stopped).toBe(false);
    await over(box);
    const response = await pending;
    expect([response.status, await codeOf(response)]).toEqual([503, "egress_ended"]);
    await until(async () => stopped, "the stop");
    await settledOf(box.owner);
    // The gateway never asked for the reserve: nothing was held, so nothing is charged.
    expect(await spends(box.owner)).toMatchObject([{ state: "settled", est_cost: null }]);
  });

  it("never reserves a call it stopped: the gateway's late reserve is refused at the door",
     async () => {
    const box = await sandbox();
    let late: unknown = null;
    const holding: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (_owner, _connection, _version, _blob, _request, reserve, stop) => {
        // The gateway's parse ends after the door stopped the call, then asks to reserve it.
        await stop.getReader().read();
        late = await reserve!({ model: box.model, tier: null, fallbacks: [] });
        return unsent();
      } } };
    const pending = send(egressRequest(box), holding);
    await until(async () => (await reservations(box.owner)).length === 1, "the open");
    await over(box);
    const response = await pending;
    expect([response.status, await codeOf(response)]).toEqual([503, "egress_ended"]);
    await until(async () => late !== null, "the late reserve");
    expect(late).toEqual({ refused: "egress_ended" });
    await settledOf(box.owner);
    expect(await spends(box.owner)).toMatchObject([{ state: "settled", est_cost: null }]);
  });

  it("settles a call whose client left before any answer (its request's signal)",
     async () => {
    const box = await sandbox();
    let stopped = false;
    const holding: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (_owner, _connection, _version, _blob, _request, _metering, stop) => {
        await stop.getReader().read();
        stopped = true;
        return unsent();
      } } };
    const { pending, leave } = leavable(box, holding);
    await until(async () => (await reservations(box.owner)).length === 1, "the open");
    leave();
    const response = await pending;
    expect([response.status, await codeOf(response)]).toEqual([503, "egress_aborted"]);
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "aborted" }]);
    expect(stopped).toBe(true);
  });

  it("stops a call whose client left while the door opened it: never sent, failed at no cost",
     async () => {
    const box = await sandbox();
    await env.OWNER_GATE.arm({ method: "egressOpen", name: box.owner, hold: "before" });
    const { pending, leave } = leavable(box);
    const [open] = await env.OWNER_GATE.held(HELD_WAIT_MS);
    leave();
    await env.OWNER_GATE.release(open!.id);
    const response = await pending;
    expect([response.status, await codeOf(response)]).toEqual([503, "egress_aborted"]);
    expect(await settleOf(box.owner)).toMatchObject({ outcome: "aborted", status: null,
                                                      spend: { state: "failed" } });
    expect(await spends(box.owner)).toMatchObject([{ state: "settled", est_cost: null }]);
    expect(await forwarded()).toEqual([]);
  });

  it("settles a call stopped before its answer by the gateway's word: never sent, failed at " +
     "no cost", async () => {
    for (const end of ["aborted", "ended"] as const) {
      const box = await sandbox();
      const { pending, leave } = leavable(box, stoppedGateway(box, unsent));
      await heldOf(box.owner);
      if (end === "aborted") {
        leave();
      } else {
        await over(box);
      }
      const response = await pending;
      expect([response.status, await codeOf(response)], end).toEqual([503, `egress_${end}`]);
      expect(await settleOf(box.owner), end).toMatchObject({ outcome: end, status: null,
                                                            spend: { state: "failed" } });
      expect(await spends(box.owner), end).toMatchObject([{ state: "failed", cost: 0 }]);
    }
  });

  it("settles a call stopped while the owner's object held its reserve through the real " +
     "gateway: never sent, failed at no cost", async () => {
    const box = await sandbox();
    let answered: number | null = null;
    // The real gateway, its answer watched: it answers the stop while the reserve is held.
    const watched: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: async (...args) => {
        const answer = await doorsEnv.EGRESS.forward(...args);
        answered = answer.response.status;
        return answer;
      } } };
    await env.OWNER_GATE.arm({ method: "egressReserve", name: box.owner, hold: "before" });
    const { pending, leave } = leavable(box, watched);
    const [reserve] = await env.OWNER_GATE.held(HELD_WAIT_MS);
    leave();
    await until(async () => answered !== null, "the gateway's answer");
    expect(answered).toBe(499);
    // The reserve commits after the gateway's answer: the charge it holds is settled.
    await env.OWNER_GATE.release(reserve!.id);
    expect(await codeOf(await pending)).toBe("egress_aborted");
    expect(await settleOf(box.owner)).toMatchObject({ outcome: "aborted", status: null,
                                                      spend: { state: "failed" } });
    expect(await spends(box.owner)).toMatchObject([{ state: "failed", cost: 0 }]);
    expect(await forwarded()).toEqual([]);
  });

  it("keeps the whole charge of a stopped call the gateway may have sent", async () => {
    const box = await sandbox();
    const { pending, leave } = leavable(box, stoppedGateway(box, () =>
      answerOf(502, { state: "unknown" })));
    await heldOf(box.owner);
    leave();
    expect(await codeOf(await pending)).toBe("egress_aborted");
    expect(await settleOf(box.owner)).toMatchObject({ outcome: "aborted", status: null,
                                                      spend: { state: "unknown" } });
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null,
                                                     est_cost: expect.any(Number) }]);
  });

  it("keeps the whole charge of a stopped call whose late answer was served", async () => {
    const box = await sandbox();
    // A meter that claims a cost for an answer no client read.
    const { pending, leave } = leavable(box, stoppedGateway(box, () =>
      answerOf(200, { state: "succeeded", tokens: 1, cost: 0.000001 })));
    await heldOf(box.owner);
    leave();
    expect(await codeOf(await pending)).toBe("egress_aborted");
    expect(await settleOf(box.owner)).toMatchObject({ outcome: "aborted", status: null,
                                                      spend: { state: "unknown" } });
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null,
                                                     est_cost: expect.any(Number) }]);
  });

  it("settles unknown when the gateway never answers the stop", async () => {
    const box = await sandbox();
    const { pending, leave } = leavable(box, stoppedGateway(box, null));
    await heldOf(box.owner);
    // The doors' clock is faked: the door's wait for the gateway's answer passes with none.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldClearNativeTimers: true });
    leave();
    vi.advanceTimersByTime(OUTCOME_WAIT_MS);
    vi.useRealTimers();
    expect(await codeOf(await pending)).toBe("egress_aborted");
    expect(await settleOf(box.owner)).toMatchObject({ outcome: "aborted",
                                                      spend: { state: "unknown" } });
    expect(await spends(box.owner)).toMatchObject([{ state: "unknown", cost: null,
                                                     est_cost: expect.any(Number) }]);
  });

  it("records the gateway's failure", async () => {
    const box = await sandbox();
    const failing: DoorsEnv = { ...doorsEnv, EGRESS: {
      forward: () => Promise.reject(new Error("the gateway is gone")) } };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await send(egressRequest(box), failing);
    expect([response.status, await codeOf(response)]).toEqual([502, "egress_gateway_failed"]);
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ state: "settled", outcome: "failed",
                                                           status: null, bytes: 0 }]);
    expect(await spends(box.owner)).toMatchObject([{ state: "settled", est_cost: null }]);
  });

  it("records the door's deadline", async () => {
    const box = await sandbox();
    const ctx = createExecutionContext();
    const response = await serveEgress(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-deadline" } }), doorsEnv, ctx, 300);
    const reader = response.body!.getReader();
    expect(await drained(reader)).toBe("egress_deadline");
    await settledOf(box.owner);
    expect(await reservations(box.owner)).toMatchObject([{ outcome: "deadline", status: 200 }]);
    await until(() => upstreamCancelled("deadline"), "the upstream cancel");
  });

  it("ends a stream when its run ends, or its connection is revoked", async () => {
    const box = await sandbox();
    const first = await send(egressRequest(box, COMPLETIONS, {
      headers: { "user-agent": "slow-close" } }));
    const reader = first.body!.getReader();
    await reader.read();
    await over(box);
    await settledOf(box.owner);
    expect(await drained(reader)).toBe("egress_ended");
    expect(await reservations(box.owner)).toMatchObject([{ ended: "run", outcome: "ended" }]);

    const again = await sandbox();
    const second = await send(egressRequest(again, COMPLETIONS, {
      headers: { "user-agent": "slow-revoke" } }));
    const held = second.body!.getReader();
    await held.read();
    const revoked = await appPost("connections/revoke", again.app, again.session,
                                  { connection: again.connection });
    expect(revoked.status).toBe(200);
    await settledOf(again.owner);
    expect(await drained(held)).toBe("egress_ended");
    expect(await reservations(again.owner)).toMatchObject([{ ended: "connection",
                                                             outcome: "ended" }]);
    const after = await send(egressRequest(again));
    expect([after.status, await codeOf(after)]).toEqual([403, "egress_connection_refused"]);
  });
});

describe("a run on the owner's own endpoint", () => {
  const ORIGIN_OWN = "https://llm.example.com";
  const OWN_COMPLETIONS = "/v1/chat/completions";
  const MODEL = Object.freeze({
    id: "m1", name: "M1", reasoning: false, input: ["text"], contextWindow: 128000,
    maxTokens: 8192, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } });
  /** The owner's record of their endpoint, as its file holds it: pi named its engine. */
  const OWN = Object.freeze({
    id: "my-llm", display_name: "My LLM", connect: ["api_key"], curated: false,
    provider: "custom", apis: [{ api: "openai-completions", base_url: `${ORIGIN_OWN}/v1` }],
    auth: { header: "authorization", scheme: "Bearer" }, verify_url: `${ORIGIN_OWN}/v1/models`,
    endpoints: [{ origin: ORIGIN_OWN, paths: [OWN_COMPLETIONS], methods: ["POST"] },
                { origin: ORIGIN_OWN, paths: ["/v1/models"], methods: ["GET"] }],
    engines: ["pi"], models: [MODEL] });
  const FILE = "/workspace/sources/my-llm.json";

  /** The owner's record file (or `path`), written in its app's session over what is there. */
  async function own(app: { access_token: string; session: string },
                     record: unknown, path = FILE): Promise<void> {
    const read = await appPost("files/read", app.access_token, app.session, { path });
    const { entry } = await read.json<{ entry: { etag: string } | null }>();
    const written = await appPost("files/write", app.access_token, app.session, {
      path, expected_etag: entry?.etag ?? null, text: JSON.stringify(record) });
    expect(written.status, await written.clone().text()).toBe(200);
  }

  /**
   * A signed-in owner with its own record written and a key to it connected, the key let run
   * whenever no plan can (ADR-040 decision 2), and main's agent.json naming no engine.
   */
  async function declared(record: unknown = OWN) {
    const owner = `user_${crypto.randomUUID().replace(/-/g, "")}`;
    const app = await signInApp({ owner });
    await own(app, record);
    const key = `own-good-${crypto.randomUUID()}`;
    const connected = await appPost("connections/key", app.access_token, app.session,
                                    { source: "my-llm", key, origin: ORIGIN_OWN });
    expect(connected.status, await connected.clone().text()).toBe(200);
    const { connection } = await connected.json<{ connection: string }>();
    const bound = ownerBound(owner);
    const { generation, policy } = await policyOf(owner);
    await bound.stub.policyWrite({ ...bound.binding, session: app.session }, {
      expected_generation: generation,
      policy: { ...policy, models: { run_requests: 10_000, run_tokens: 1_000_000_000,
                                     run_cost: 1_000_000_000_000 },
                places: { metered: { fallback: true } } } });
    await defineMain(owner, app, { engine: "auto", scopes: [] });
    return { owner, app, key, connection };
  }

  /** The owner's key let run whenever no plan can (`on`), or never, as its policy says. */
  async function fallback(owner: string, app: { session: string }, on: boolean): Promise<void> {
    const bound = ownerBound(owner);
    const { generation, policy } = await policyOf(owner);
    await bound.stub.policyWrite({ ...bound.binding, session: app.session }, {
      expected_generation: generation,
      policy: { ...policy, places: on ? { metered: { fallback: true } } : {} } });
  }

  /** `main`'s next run, submitted in the owner's app: its answer's status and body. */
  async function submitted(app: { access_token: string }, send: string) {
    const answer = await appPost("agent/submit", app.access_token, null,
                                 { message: "go", client_send_id: send });
    return { status: answer.status, body: await answer.json<Record<string, unknown>>() };
  }

  it("runs on pi by its record's engines, handed its model's record, its calls sent only to " +
     "the one sealed origin with the owner's key, the answer streamed back and settled at its " +
     "declared price", async () => {
    const { owner, app, key, connection } = await declared();
    const sent = await submitted(app, "own-1");
    expect(sent, JSON.stringify(sent.body)).toMatchObject({
      status: 200, body: { state: "running", place: "sandbox" } });
    const run = sent.body["run_id"] as string;
    const start = (await recorded(owner)).starts.find((each) => each.run === run)!;
    expect(start).toMatchObject({ engine: "pi", credential: "api_key", model: "m1",
                                  fallbacks: [] });
    const secret = secretOf(start);
    const made = start.config.env;
    expect(made["CUSTOM_BASE_URL"])
      .toBe(`${EGRESS_ORIGIN}/r/${run}/${secret}/c/${connection}/v1`);
    expect(made["CUSTOM_API_KEY"]).toMatch(new RegExp(`^ta_ph_${connection}_[0-9a-f]{32}$`));
    // pi ships no catalog of it: its model's record, with the API it speaks, as the gateway
    // serves the endpoint by it.
    expect(JSON.parse(atob(made["TA_DECLARED_MODEL"]!)))
      .toEqual({ ...MODEL, api: "openai-completions" });
    expect(JSON.stringify(start)).not.toContain(key);
    const box = { token: egressTokenOf(start.network!.network)!, connection, model: "m1", run,
                  secret };
    const response = await send(egressRequest(box, OWN_COMPLETIONS));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(EGRESS_CHUNKS.join(""));
    // A path its record does not seal is refused at the door, forwarded nowhere.
    const unsealed = await send(egressRequest(box, "/v1/embeddings"));
    expect(unsealed.status).toBe(403);
    const log = await (await env.PROVIDERS.fetch("https://status.test/log"))
      .json<{ method: string; url: string; headers: Record<string, string> }[]>();
    expect(log.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
      `GET ${ORIGIN_OWN}/v1/models`, `POST ${ORIGIN_OWN}${OWN_COMPLETIONS}`]);
    expect(log[1]!.headers["authorization"]).toBe(`Bearer ${key}`);
    await settledOf(owner);
    const [charged] = await spends(owner);
    expect(charged).toMatchObject({ state: "succeeded", tokens: EGRESS_USAGE.total_tokens });
    expect(charged!.cost).toBeGreaterThan(0);
  });

  it("is given no fallbacks, and its record carries none: a field only the platform's " +
     "records carry is refused at connect", async () => {
    const app = await signInApp({ owner: `user_${crypto.randomUUID().replace(/-/g, "")}` });
    await own(app, { ...OWN, fallbacks: { path: ["models"], most: 2, said: "it takes two",
                                          cite: `${ORIGIN_OWN}/v1/models`, read: "2026-12-19" } });
    const refused = await appPost("connections/key", app.access_token, app.session,
                                 { source: "my-llm", key: "own-good-x", origin: ORIGIN_OWN });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("an owner's record carries no fallbacks, which " +
                                          "only the platform's records carry");
    const { owner, app: two } = await declared({
      ...OWN, models: [MODEL, { ...MODEL, id: "m2", name: "M2" }] });
    const sent = await submitted(two, "own-2");
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const start = (await recorded(owner)).starts.find((each) => each.run === sent.body["run_id"]);
    expect(start).toMatchObject({ engine: "pi", fallbacks: [] });
  });

  it("waits while its record names no engine, and a record that no longer fits refuses the " +
     "run that would take its key, in the check's words", async () => {
    const idle = await declared({ ...OWN, engines: [] });
    const waits = await submitted(idle.app, "own-3");
    expect(waits, JSON.stringify(waits.body)).toMatchObject({
      status: 200, body: { state: "waiting" } });
    expect((await recorded(idle.owner)).starts).toEqual([]);
    // Connected while it fitted; changed since, to an engine that runs no declared key.
    const { owner, app } = await declared();
    await own(app, { ...OWN, engines: ["codex"] });
    const refused = await submitted(app, "own-4");
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("engine \\\"codex\\\" is a CLI record that " +
                                                   "runs on an API key of provider \\\"custom\\\"");
    expect((await recorded(owner)).starts).toEqual([]);
  });

  it("refuses, for a record that no longer fits, only the run its key is the best offer for: " +
     "a key the owner's ranking puts above it runs", async () => {
    const { owner, app } = await declared();
    const groq = `${KEY_PREFIXES.groq}${crypto.randomUUID()}`;
    const beside = await appPost("connections/key", app.access_token, app.session,
                                 { source: "groq", key: groq });
    expect(beside.status, await beside.clone().text()).toBe(200);
    const { connection } = await beside.json<{ connection: string }>();
    await own(app, { ...OWN, engines: ["codex"] });
    const ranks = (first: string, then: string) => ({ version: 2, tiers: [
      [{ provider: first, model: "*" }], [{ provider: then, model: "*" }]] });
    // Its key the best offer: refused, in the check's words, and nothing started.
    await own(app, ranks("custom", "groq"), RANKING);
    const refused = await submitted(app, "own-5");
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("engine \\\"codex\\\" is a CLI record");
    expect((await recorded(owner)).starts).toEqual([]);
    // Groq's key above it: that key runs the run, as it would beside no declared key at all.
    await own(app, ranks("groq", "custom"), RANKING);
    const runs = await submitted(app, "own-6");
    expect(runs, JSON.stringify(runs.body)).toMatchObject({
      status: 200, body: { state: "running", place: "sandbox" } });
    const start = (await recorded(owner)).starts.find((each) => each.run === runs.body["run_id"])!;
    expect(start).toMatchObject({ engine: "pi", credential: "api_key" });
    expect(JSON.stringify(start.config.env)).toContain(`ta_ph_${connection}_`);
  });

  it("gives a misfit record's refusal in a read as that mode's or place's answer, and names it " +
     "where its key would be offered", async () => {
    const { owner, app } = await declared();
    await own(app, { ...OWN, engines: ["codex"] });
    const misfit = "engine \"codex\" is a CLI record that runs on an API key of provider " +
      "\"custom\"";
    const preview = async () => {
      const answer = await appPost("agent/model", app.access_token, null, { agent_id: "main" });
      expect(answer.status, await answer.clone().text()).toBe(200);
      return await answer.json<Record<string, { waits?: string; refused?: string;
                                                code?: string }>>();
    };
    // Its key the one a run would be placed on: each mode's answer is the refusal its run
    // meets, never a wait, as the app's agent page draws it (`modelLine`).
    for (const mode of Object.values(await preview())) {
      expect(mode).toEqual({ refused: expect.stringContaining(misfit), code: "invalid" });
    }
    // No key let run: its key is not offered, and the wait says why.
    await fallback(owner, app, false);
    const { attended } = await preview();
    expect(attended).toEqual({ waits: expect.stringContaining(misfit), code: "place_waiting" });
    const waits = await submitted(app, "own-7");
    expect(waits, JSON.stringify(waits.body)).toMatchObject({
      status: 200, body: { state: "waiting" } });
    // Its key let run again: the waiting run's choices leave out the place it would refuse at,
    // and the read answers.
    await fallback(owner, app, true);
    const listed = await appPost("runs", app.access_token, null, {});
    expect(listed.status, await listed.clone().text()).toBe(200);
    const { runs } = await listed.json<{ runs: Record<string, unknown>[] }>();
    expect(runs.find((run) => run["run_id"] === waits.body["run_id"]))
      .toMatchObject({ state: "waiting", movable: [] });
  });
});
