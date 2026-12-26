/**
 * The Worker as its callers reach it: the RPC methods and `fetch`, over a real service
 * binding to the configured Worker (so only what RPC carries crosses), with the config's
 * keyring.
 */
import { createExecutionContext } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { Refusal } from "../../contract/src/refusal";
import { guarded } from "../src/failure";
import {
  EGRESS_BODY_MAX, METERED_COST_MAX, RESET_LATEST_S,
} from "../../contract/src/limits";
import { GATEWAY_POOL_SLOTS, GATEWAY_WAITERS, gatewaySlots } from "../src/held";
import Gateway, { ConnectGateway, EgressGateway } from "../src/index";
import { doorbellSecret, sealDoorbell } from "../src/doorbell";
import { open, openValue } from "../src/keyring";
import { statedReset } from "../src/forward";
import { until } from "../../ci/workerd";
import {
  ALICE, ANTHROPIC, C1, C2, granting, meterable, OPENAI, OPENROUTER_FIRST, outcome, posted,
  sealed,
} from "./support";
import { steer } from "./fake-upstream";
import type { Metering, Reserve } from "../../contract/src/gateway";
import { serviceSource, type Source, type Upstream } from "../../contract/src/egress-scope";
import { builtinCatalog } from "../src/catalog";
import { bundledSources, fallbacksMost, providerVendor } from "../../sources/src/catalog";
import { sealedValues } from "../../sources/src/check";
import { isModelType } from "@earendil-works/pi-ai/models";

const gateway = (exports as unknown as { default: Service<Gateway> }).default;
/** The doors' connect entrypoint (the doors and owner suites reach it over a real binding). */
const connect = new ConnectGateway(createExecutionContext(), env);

/** OpenRouter's chat completions by key, as its record seals them. */
const OPENROUTER: Source = Object.freeze({
  upstream: { provider: "openrouter",
              apis: [{ api: "openai-completions", base_url: "https://openrouter.ai/api/v1" }],
              auth: { header: "authorization", scheme: "Bearer" } },
  endpoints: [{ origin: "https://openrouter.ai", paths: ["/api/v1/chat/completions"],
                methods: ["POST"] }],
});

/** An OpenAI Responses model whose output cap pi-ai sets, so its calls can be metered. */
const responsesModel = () => meterable(OPENAI, "sk-fwd");
/** An Anthropic Messages model whose output cap pi-ai sets, so its calls can be metered. */
const anthropicModel = () => meterable(ANTHROPIC, "sk-good");

/** Whether the provider's request with the word `id` (`steer`) was cancelled. */
const cut = (id: string) => until(async () => (await (await fetch(
  `https://status.test/cancelled?id=${id}`)).json() as { cancelled: boolean | null })
  .cancelled === true, `the request ${id} cut`);

/** Once the provider has the request with the word `id` (`steer`). */
const arrived = (id: string) => until(async () => (await (await fetch(
  `https://status.test/cancelled?id=${id}`)).json() as { arrived: boolean }).arrived,
  `the request ${id}`);

async function rejected(run: () => Promise<unknown>): Promise<string> {
  const error = await run().then(() => undefined, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(Error);
  return (error as Error).message;
}

describe("guarded", () => {
  it("lets only a fixed code out of an RPC method, never a raw error's text", async () => {
    const error = await guarded(async () => {
      throw new TypeError("provider prose quoting sk-raw-0123");
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Refusal);
    expect((error as Error).message).toBe("internal");
    const refused = await guarded(async () => {
      throw new Refusal("endpoint_refused");
    }).catch((caught: unknown) => caught);
    expect((refused as Error).message).toBe("endpoint_refused");
  });
});

describe("the gateway Worker", () => {
  it("seals a pasted key over RPC, bound to the owner, connection and version", async () => {
    const { blob, kid } = await connect.seal("alice", C1, 1, "sk-rpc", ANTHROPIC);
    expect(kid).toBe("k2");
    const opened = await open(env, ALICE, blob);
    expect(opened.credential.kind === "api_key" && opened.credential.secret).toBe("sk-rpc");
    expect(await rejected(() => open(env, { ...ALICE, owner: "bob" }, blob))).toBe("credential_refused");
  });

  it("refuses a malformed binding, key or source with only a fixed code", async () => {
    expect(await rejected(() => connect.seal("", C1, 1, "sk", ANTHROPIC))).toBe("invalid_binding");
    expect(await rejected(() => connect.seal("alice", C1, 0, "sk", ANTHROPIC))).toBe("invalid_binding");
    expect(await rejected(() => connect.seal("alice", C1, 1, "sk\r\nx-evil: 1", ANTHROPIC)))
      .toBe("invalid_source");
    expect(await rejected(() => connect.seal("alice", C1, 1, "sk",
      { ...ANTHROPIC, upstream: { ...ANTHROPIC.upstream, base_url: "https://api.openai.com" } })))
      .toBe("invalid_source");
  });

  it("reseals a blob under an older kid at the next version", async () => {
    const old = JSON.parse(env.GATEWAY_KEYRING) as { keys: Record<string, string> };
    const k1 = { GATEWAY_KEYRING: JSON.stringify({ active: "k1", keys: old.keys }) };
    const blob = await sealed(k1, ALICE, "sk-old", ANTHROPIC);
    const resealed = await gateway.reseal("alice", C1, 1, blob);
    expect(resealed).toMatchObject({ kid: "k2", version: 2 });
    const opened = await open(env, { ...ALICE, version: 2 }, resealed.blob);
    expect(opened.credential.kind === "api_key" && opened.credential.secret).toBe("sk-old");
  });

  it("reseals a doorbell's blob under an older kid at the next version, for the sweep",
     async () => {
    const old = JSON.parse(env.GATEWAY_KEYRING) as { keys: Record<string, string> };
    const k1 = { GATEWAY_KEYRING: JSON.stringify({ active: "k1", keys: old.keys }) };
    const subscription = "sub_" + "a".repeat(32);
    const bell = { record: "claude_routine_fire", secret: "sk-ant-oat01-" + "x".repeat(40),
                   url: "https://api.anthropic.com/v1/claude_code/routines/trig_01ABC/fire" };
    const { blob, kid } = await sealDoorbell(k1, "alice", subscription, 1, bell);
    expect(kid).toBe("k1");
    const resealed = await gateway.resealDoorbell("alice", subscription, 1, blob);
    expect(resealed).toMatchObject({ kid: "k2", version: 2 });
    const at = (version: number) => ({ owner: "alice", connection: `wake.${subscription}`,
                                       version });
    expect((await openValue(env, at(2), resealed.blob, doorbellSecret)).value)
      .toEqual((await openValue(env, at(1), blob, doorbellSecret)).value);
    // A blob presented at a version it was not sealed for, or another subscription's.
    expect(await rejected(() => gateway.resealDoorbell("alice", subscription, 2, blob)))
      .toBe("credential_refused");
    expect(await rejected(() => gateway.resealDoorbell("alice", "sub_" + "b".repeat(32), 1,
                                                       blob))).toBe("credential_refused");
  });

  it("verifies, refreshes and revokes over RPC with fixed codes", async () => {
    const blob = (await connect.seal("alice", C1, 1, "sk-good", ANTHROPIC)).blob;
    expect((await connect.verify("alice", C1, 1, blob)).models.length).toBeGreaterThan(0);
    expect(await rejected(() => gateway.refresh("alice", C1, 1, blob))).toBe("not_refreshable");
    expect(await gateway.revokeAtProvider("alice", C1, 1, blob)).toEqual({ revoked: false });
    expect(await rejected(() => connect.verify("bob", C1, 1, blob))).toBe("credential_refused");
  });

  it("exchanges an OAuth code over RPC", async () => {
    const exchanged = await connect.exchange("alice", C1, 1, {
      code: "good-code", verifier: "v".repeat(43), redirect_uri: "https://tinyassets.io/cb",
    }, { ...OPENAI, oauth: { client_id: "client-1", client_auth: { method: "none" },
                             token_endpoint: "https://auth.test/token" } });
    expect(exchanged.kid).toBe("k2");
    expect(await rejected(() => connect.exchange("alice", C1, 1, {
      code: "bad", verifier: "v".repeat(43), redirect_uri: "https://tinyassets.io/cb",
    }, { ...OPENAI, oauth: { client_id: "client-1", client_auth: { method: "none" },
                             token_endpoint: "https://auth.test/token" } })))
      .toBe("oauth_invalid_grant");
  });

  it("forwards a cited free call unmetered, as a read, and no other unmetered call", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const counted = { ...ANTHROPIC, endpoints: [...ANTHROPIC.endpoints, {
      origin: "https://api.anthropic.com", paths: ["/v1/messages/count_tokens"],
      methods: ["POST"] }] };
    const blob = (await connect.seal("alice", C1, 1, "sk-count", counted)).blob;
    // Claude Code's token count, which Anthropic does not bill: sent with the sealed key.
    const count = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/messages/count_tokens", { method: "POST", body: "{}",
                                                   headers: steer({ mode: "hdr" }) }),
      null, new ReadableStream());
    expect(count.response.status).toBe(200);
    // The sealed key reached the provider (the gateway redacts it from the answer).
    expect(count.response.headers.get("x-echo-key")).toBe("[redacted]");
    await count.response.body?.cancel();
    // A model call is never free, nor is a token count on a source that does not seal it.
    const message = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/messages", { method: "POST", body: "{}",
                                      headers: steer({ mode: "hdr" }) }),
      null, new ReadableStream());
    expect(await message.response.json()).toMatchObject({ error: { code: "unmetered" } });
    const unsealed = (await connect.seal("alice", C1, 1, "sk-count", ANTHROPIC)).blob;
    const elsewhere = await egress.forward("alice", C1, 1, unsealed, new Request(
      "https://egress/v1/messages/count_tokens", { method: "POST", body: "{}" }),
      null, new ReadableStream());
    expect(await elsewhere.response.json()).toMatchObject({ error: { code: "endpoint_refused" } });
    // Another provider on the same API, sealing the same path: Anthropic's page is not its.
    const other = (await connect.seal("alice", C1, 1, "sk-count", {
      upstream: { provider: "vercel-ai-gateway",
                  apis: [{ api: "anthropic-messages", base_url: "https://ai-gateway.vercel.sh" }],
                  auth: { header: "x-api-key", scheme: "" } },
      endpoints: [{ origin: "https://ai-gateway.vercel.sh",
                    paths: ["/v1/messages", "/v1/messages/count_tokens"], methods: ["POST"] }] })).blob;
    const theirs = await egress.forward("alice", C1, 1, other, new Request(
      "https://egress/v1/messages/count_tokens", { method: "POST", body: "{}",
                                                   headers: steer({ mode: "hdr" }) }),
      null, new ReadableStream());
    expect(await theirs.response.json()).toMatchObject({ error: { code: "unmetered" } });
  });

  it("forwards a sandbox request on the egress entrypoint alone, a Request in and a Response out",
     async () => {
    // The doors' egress door reaches it over their real `EGRESS` binding; here, its surface.
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-fwd", OPENAI)).blob;
    // A sealed endpoint that is not pi-ai's model call is never metered, so never sent.
    const listing = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/models", { headers: steer({ mode: "echo" }) }), granting(),
      new ReadableStream());
    expect(listing.response.status).toBe(403);
    expect(await outcome(listing)).toEqual({ state: "failed" });
    // With no reserve, a read of a sealed endpoint goes, and nothing else does.
    const read = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/models", { headers: steer({ mode: "echo" }) }), null,
      new ReadableStream());
    expect(read.response.status).toBe(200);
    await read.response.body?.cancel();
    const unmetered = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/responses", { method: "POST", body: "{}" }), null, new ReadableStream());
    expect(unmetered.response.status).toBe(403);
    expect(await unmetered.response.json()).toMatchObject({ error: { code: "unmetered" } });
    // The caller's stop aborts a provider request that has not answered yet.
    const started = Date.now();
    const stop = new IdentityTransformStream();
    const held = egress.forward("alice", C1, 1, blob, new Request("https://egress/v1/models", {
      headers: steer({ mode: "hang" }) }), null, stop.readable);
    await stop.writable.getWriter().close();
    const stopped = await held;
    expect(await stopped.response.json()).toMatchObject({ error: { code: "upstream_unreachable" } });
    expect(Date.now() - started).toBeLessThan(5000);
    // A metered call cut before any answer may have reached the provider: never free.
    const model = await responsesModel();
    const cutStop = new IdentityTransformStream();
    const hung = egress.forward("alice", C1, 1, blob, posted("/v1/responses", JSON.stringify({
      model: model.id, input: "hi", stream: true }),
      steer({ mode: "hang", id: "cut-metered" })), granting(), cutStop.readable);
    await arrived("cut-metered");
    await cutStop.writable.getWriter().close();
    expect(await outcome(await hung)).toEqual({ state: "unknown" });
    // A priority call is priced as pi-ai prices it, above the standard call's price.
    const sent = (fields: Record<string, unknown>) => egress.forward("alice", C1, 1, blob,
      posted("/v1/responses", JSON.stringify({ model: model.id, input: "hi", stream: true,
                                                ...fields })), granting(),
      new ReadableStream());
    const settledAt = async (answer: Awaited<ReturnType<typeof sent>>) => {
      await answer.response.text();
      return JSON.parse(await new Response(answer.outcome).text()) as
        { state: string; cost: number };
    };
    const standard = await settledAt(await sent({ service_tier: "default" }));
    const priority = await settledAt(await sent({ service_tier: "priority" }));
    expect(standard.state).toBe("succeeded");
    expect(priority.state).toBe("succeeded");
    expect(priority.cost).toBeGreaterThanOrEqual(standard.cost * 2 - 1e-12);
    // An answer naming no tier was served at the account's default, maybe priority: it
    // settles at the dearest the API allows.
    const unnamed = await settledAt(await sent({}));
    expect(unnamed.state).toBe("succeeded");
    expect(unnamed.cost).toBeCloseTo(standard.cost * 2.5, 12);
    // The first event's echoed `auto` is not the served tier: `default` at the end is ×1.
    const auto = await settledAt(await sent({ service_tier: "auto" }));
    expect(auto.state).toBe("succeeded");
    expect(auto.cost).toBeCloseTo(standard.cost, 12);
    const anthropic = (await connect.seal("alice", C2, 1, "sk-good", ANTHROPIC)).blob;
    const named = await anthropicModel();
    // A provider's beta, which can widen a call past its reservation, is not sent on a metered
    // call, though its API's rules take it on a free one; its own headers are.
    const beta = await egress.forward("alice", C2, 1, anthropic, posted("/v1/messages",
      JSON.stringify({ model: named.id, max_tokens: 50,
                       messages: [{ role: "user", content: "hi" }] }), {
        ...steer({ mode: "echo" }), "anthropic-beta": "context-1m",
        "anthropic-version": "2023-06-01", "content-type": "application/json" }), granting(),
      new ReadableStream());
    const echoed = await beta.response.json() as { headers: Record<string, string> };
    expect(echoed.headers["anthropic-beta"]).toBeUndefined();
    expect(echoed.headers).toMatchObject({ "anthropic-version": "2023-06-01",
                                           "content-type": "application/json" });
    // Anthropic: a call naming no tier is sent at the one pi-ai prices, and an answer served
    // at another is unknown.
    const message = async (served: string | null) => {
      const answer = await egress.forward("alice", C2, 1, anthropic, posted("/v1/messages",
        JSON.stringify({ model: named.id, max_tokens: 50, stream: true,
                         messages: [{ role: "user", content: "cmd:echo" }] }),
        served === null ? {} : steer({ tier: served })), granting(),
        new ReadableStream());
      const streamed = await answer.response.text();
      return { streamed, outcome: JSON.parse(await new Response(answer.outcome).text()) as
        { state: string } };
    };
    const plain = await message(null);
    expect(plain.streamed).toContain("standard_only");
    expect(plain.outcome.state).toBe("succeeded");
    expect((await message("standard")).outcome.state).toBe("succeeded");
    expect((await message("priority")).outcome).toEqual({ state: "unknown" });
    const refused = await egress.forward("", C1, 1, blob, new Request("https://egress/v1/models"),
                                         granting(), new ReadableStream());
    expect(refused.response.status).toBe(400);
  });

  it("reserves a model call for the model and tier its one parse read, wherever the keys lie",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const asked: unknown[] = [];
    const refusing: Reserve = async (call) => {
      asked.push(call);
      return { refused: "egress_spend_refused" };
    };
    const call = async (text: string, reserve: Reserve = refusing) => egress.forward(
      "alice", C1, 1, blob, posted("/v1/responses", text, steer({ mode: "echo" })),
      reserve, new ReadableStream());
    // A tier the body names, or none (null); the last of duplicate keys, as JSON.parse reads
    // them and as the provider receives the gateway's own parse; a model after a field of
    // almost the whole bound.
    const large = "x".repeat(EGRESS_BODY_MAX - 200);
    for (const [text, expected] of [
      [JSON.stringify({ model: model.id, input: "hi" }),
       { model: model.id, tier: null, fallbacks: [] }],
      [JSON.stringify({ model: model.id, input: "hi", service_tier: "priority" }),
       { model: model.id, tier: "priority", fallbacks: [] }],
      [`{"model":"another-model","service_tier":"priority","input":"hi","model":${
        JSON.stringify(model.id)},"service_tier":"flex"}`,
       { model: model.id, tier: "flex", fallbacks: [] }],
      [`{"input":"${large}","service_tier":"default","model":${JSON.stringify(model.id)}}`,
       { model: model.id, tier: "default", fallbacks: [] }]] as const) {
      asked.length = 0;
      const answer = await call(text);
      // The object's refusal reaches the caller, and nothing is sent.
      expect([answer.response.status, await answer.response.json()]).toEqual(
        [403, { error: { code: "egress_reserve_refused", message: "egress_reserve_refused" } }]);
      expect(asked).toEqual([expected]);
    }
    // What the reservation cannot bound, or what is not the call, is refused before any
    // reserve: none is asked for, so none is charged.
    asked.length = 0;
    for (const [text, code] of [
      ["not json", "invalid_request"],
      [JSON.stringify({ model: "no-such-model", input: "hi" }), "unknown_model"],
      [JSON.stringify({ model: model.id, input: "hi", tools: [{ type: "web_search" }] }),
       "egress_unmetered_tool"],
      [JSON.stringify({ model: model.id, input: "hi", service_tier: 2 }),
       "egress_unpriced_option"],
      [JSON.stringify({ model: model.id, input: "hi", service_tier: "scale" }),
       "egress_unpriced_option"],
      [JSON.stringify({ model: model.id, input: "hi", MAX_OUTPUT_TOKENS: 999_999 }),
       "egress_aliased_key"],
      [JSON.stringify({ model: model.id, input: "hi", maxOutputTokens: 999_999 }),
       "egress_aliased_key"]] as const) {
      expect(await (await call(text)).response.json()).toMatchObject({ error: { code } });
    }
    expect(asked).toEqual([]);
    // A body past its declared length, or one with none, or one past the bound, is refused
    // as it is read; so is one past the length the object reserved it at.
    const text = JSON.stringify({ model: model.id, input: "hi" });
    const declared = (length: string | null, body: string = text) => egress.forward(
      "alice", C1, 1, blob, new Request("https://egress/v1/responses", {
        method: "POST", body: new Blob([body]).stream(),
        headers: length === null ? {} : { "content-length": length } }),
      granting(asked), new ReadableStream());
    for (const length of [String(text.length - 1), null, String(EGRESS_BODY_MAX + 1), "-1"]) {
      expect(await (await declared(length)).response.json())
        .toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(asked).toEqual([]);
    // The length as RFC 9110 writes it, any run of digits: leading zeros reach the reserve.
    const padded = await egress.forward("alice", C1, 1, blob, new Request(
      "https://egress/v1/responses", { method: "POST", body: new Blob([text]).stream(),
                                       headers: { "content-length": `${"0".repeat(16)}${
                                         text.length}` } }), refusing, new ReadableStream());
    expect(await padded.response.json())
      .toMatchObject({ error: { code: "egress_reserve_refused" } });
    expect(asked.splice(0)).toHaveLength(1);
    // A coded body is not what the parse reads: refused before it is read.
    const coded = await egress.forward("alice", C1, 1, blob, posted("/v1/responses", text, {
      "content-encoding": "gzip", ...steer({ mode: "echo" }) }), granting(asked),
      new ReadableStream());
    expect([coded.response.status, await coded.response.json()]).toEqual(
      [415, { error: { code: "egress_body_encoded", message: "egress_body_encoded" } }]);
    expect(asked).toEqual([]);
    expect(await (await call(text, granting([], { input_bytes: text.length - 1 }))).response
      .json()).toMatchObject({ error: { code: "invalid_request" } });
    // An object that reserved another call than it was asked is the platform's bug: loud.
    const other: Reserve = async (asking) => ({ metering: {
      max_output_tokens: 10, input_bytes: EGRESS_BODY_MAX, model: "another-model",
      tier: asking.tier, routed: false, fallbacks: [] } });
    const wrong = await call(text, other);
    expect([wrong.response.status, await wrong.response.json()])
      .toEqual([500, { error: { code: "internal", message: "internal" } }]);
  });

  it("reserves a call for every model it lists as a fallback, and refuses a list the " +
     "reservation cannot bound, or longer than its vendor takes, before any reserve",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const paid = builtinCatalog().provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const asked: unknown[] = [];
    const refusing: Reserve = async (call) => {
      asked.push(call);
      return { refused: "egress_spend_refused" };
    };
    const call = async (fields: Record<string, unknown>) => (await egress.forward(
      "alice", C1, 1, blob, posted("/api/v1/chat/completions", JSON.stringify({
        model: paid.id, stream: true, messages: [{ role: "user", content: "hi" }], ...fields })),
      refusing, new ReadableStream())).response.json();
    // As many as OpenRouter takes in a request (its record's `most`), and no more.
    const most = fallbacksMost(providerVendor(bundledSources(), "openrouter"));
    const full = Array.from({ length: most }, (_, at) => `a/m-${at}`);
    const listed: [Record<string, unknown>, string[]][] = [
      [{}, []], [{ models: null }, []], [{ models: ["a/b", { model: "c/d" }] }, ["a/b", "c/d"]],
      [{ models: full }, full]];
    for (const [fields, fallbacks] of listed) {
      asked.length = 0;
      expect(await call(fields)).toMatchObject({ error: { code: "egress_reserve_refused" } });
      expect(asked).toEqual([{ model: paid.id, tier: null, fallbacks }]);
    }
    asked.length = 0;
    for (const [fields, code] of [
      [{ models: "a/b" }, "unmetered"],
      [{ models: [{ model: "a/b", max_tokens: 999_999 }] }, "unmetered"],
      [{ models: [...full, "a/b"] }, "unmetered"],
      [{ models: ["a b"] }, "unknown_model"]] as const) {
      expect(await call(fields), JSON.stringify(fields)).toMatchObject({ error: { code } });
    }
    expect(asked).toEqual([]);
  });

  it("sends only the fallbacks its reservation held, and an owner's version before every one",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const paid = builtinCatalog().provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const listed = ["a/wide", { model: "c/narrow" }, "a/wide"];
    // The fallback list the provider received, read back from its echo (`cmd:echo`).
    const sent = async (reserve: Reserve) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted(
        "/api/v1/chat/completions", JSON.stringify({
          model: paid.id, stream: true, models: listed,
          messages: [{ role: "user", content: "cmd:echo" }] })), reserve, new ReadableStream());
      const text = (await answer.response.text()).split("\n")
        .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
        .map((line) => (JSON.parse(line.slice(6)) as {
          choices: { delta: { content?: string } }[] }).choices[0]?.delta.content ?? "")
        .join("");
      await outcome(answer);
      return (JSON.parse(text) as { models: unknown }).models;
    };
    const holding = (fallbacks: string[]) => granting([], { fallbacks });
    expect(await sent(holding(["c/narrow"]))).toEqual([{ model: "c/narrow" }]);
    expect(await sent(holding(["a/wide", "c/narrow"]))).toEqual(listed);
    // None held: the body lists none, as one that named no fallback.
    expect(await sent(holding([]))).toBeNull();
    // An owner's version before hands none, and held every one listed.
    const before: Reserve = async (call) => {
      const { fallbacks: _held, ...metering } = { ...call, max_output_tokens: 100,
                                                  input_bytes: EGRESS_BODY_MAX, routed: false };
      return { metering: metering as unknown as Metering };
    };
    expect(await sent(before)).toEqual(listed);
    // A fallback the call did not list is another call than it asked for: loud.
    const other = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
      JSON.stringify({ model: paid.id, stream: true, models: listed,
                       messages: [{ role: "user", content: "hi" }] })),
      granting([], { fallbacks: ["e/unlisted"] }), new ReadableStream());
    expect([other.response.status, await other.response.json()])
      .toEqual([500, { error: { code: "internal", message: "internal" } }]);
  });

  it("prices an answer by a dated snapshot of its model as that model only when its " +
     "reservation held no fallback, whatever the call listed", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const paid = builtinCatalog().provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const snapshot = `${paid.id}-2026-01-01`;
    const settled = async (listed: string[] | null, held: string[]) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
        JSON.stringify({ model: paid.id, stream: true, messages: [{ role: "user", content: "hi" }],
                         ...listed === null ? {} : { models: listed } }),
        steer({ served: snapshot })), granting([], { fallbacks: held }), new ReadableStream());
      await answer.response.text();
      return outcome(answer);
    };
    // Named alone, the snapshot is the named model's, at its price.
    expect(await settled(null, [])).toMatchObject({ state: "succeeded", served: snapshot });
    // A fallback held may have served it: the snapshot could be the fallback's, so unknown.
    expect(await settled(["a/b"], ["a/b"])).toEqual({ state: "unknown" });
    // Listed but none held: the body sent lists none, so it is the named model's again.
    expect(await settled(["a/b"], [])).toMatchObject({ state: "succeeded", served: snapshot });
  });

  it("settles a router's call at the model its answer says served it, as its reservation says",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const paid = builtinCatalog().provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const settled = async (routed: boolean, served?: string) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
        JSON.stringify({ model: "openrouter/auto", stream: true,
                         messages: [{ role: "user", content: "hi" }] }),
        served === undefined ? {} : steer({ served })), granting([], { routed }),
        new ReadableStream());
      await answer.response.text();
      return JSON.parse(await new Response(answer.outcome).text()) as
        { state: string; cost?: number; served?: string };
    };
    const routed = await settled(true, paid.id);
    expect(routed).toMatchObject({ state: "succeeded", served: paid.id });
    expect(routed.cost).toBeGreaterThan(0);
    // An answer naming the router itself says nothing of what it routed to: the call keeps
    // its reservation. Reserved as no router, it is priced as the model it named.
    expect(await settled(true)).toEqual({ state: "unknown" });
    expect(await settled(false)).toMatchObject({ state: "succeeded", cost: 0 });
  });

  it("settles a call its vendor refused with the reset the header its source's record names " +
     "states, in whole seconds, and none where it states none", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const settled = async (status: number, value?: string) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
        JSON.stringify({ model: "openrouter/auto", stream: true,
                         messages: [{ role: "user", content: "hi" }] }),
        steer({ mode: "say", status: String(status),
                ...value === undefined ? {} : { header: "x-ratelimit-reset", value } })),
        granting(), new ReadableStream());
      expect(answer.response.status).toBe(status);
      await answer.response.text();
      return outcome(answer);
    };
    // OpenRouter's record: `x-ratelimit-reset`, milliseconds since the epoch, rounded up.
    expect(await settled(429, "1765195260123")).toEqual({ state: "failed", reset: 1765195261 });
    expect(await settled(429, "1765195260000")).toEqual({ state: "failed", reset: 1765195260 });
    expect(await settled(503, "1765195260000")).toEqual({ state: "failed", reset: 1765195260 });
    expect(await settled(429, String(RESET_LATEST_S * 1000)))
      .toEqual({ state: "failed", reset: RESET_LATEST_S });
    // No header, or one that is no number, or past the latest reset a settle carries: none.
    for (const value of [undefined, "", "soon", "-1000", "1e15", "1,2", "0x10",
                         String(RESET_LATEST_S * 1000 + 1000), "9".repeat(400)]) {
      expect(await settled(429, value), String(value)).toEqual({ state: "failed" });
    }
    // A call its vendor served is no refusal, whatever it states.
    expect(await settled(200, "1765195260000")).toEqual({ state: "unknown" });
    // A source whose record names no header (OpenAI's) states none.
    const openai = (await connect.seal("alice", C2, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const refused = await egress.forward("alice", C2, 1, openai, posted("/v1/responses",
      JSON.stringify({ model: model.id, input: "hi" }),
      steer({ mode: "say", status: "429", header: "x-ratelimit-reset", value: "1765195260" })),
      granting(), new ReadableStream());
    await refused.response.text();
    expect(await outcome(refused)).toEqual({ state: "failed" });
    // A record in seconds since the epoch reads the number as is, rounded up.
    const seconds = { header: "x-reset-at", unit: "s", cite: "https://vendor.test" } as const;
    const stating = (value: string) => new Headers({ "x-reset-at": value });
    expect(statedReset(seconds, stating("1765195260"))).toBe(1765195260);
    expect(statedReset(seconds, stating("1765195260.2"))).toBe(1765195261);
    expect(statedReset(seconds, stating(String(RESET_LATEST_S + 1)))).toBeUndefined();
    expect(statedReset(seconds, new Headers())).toBeUndefined();
    expect(statedReset(undefined, stating("1765195260"))).toBeUndefined();
  });

  it("settles a refused call with the reset its record's body path states, where no header " +
     "states one, the caller's answer unchanged", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const forwarded = (words: Record<string, string>) => egress.forward("alice", C1, 1, blob,
      posted("/api/v1/chat/completions", JSON.stringify({
        model: "openrouter/auto", stream: true, messages: [{ role: "user", content: "hi" }] }),
      steer(words)), granting(), new ReadableStream());
    const settled = async (body: string, words: Record<string, string> = {}) => {
      const answer = await forwarded({ mode: "say", status: "429", say: body, ...words });
      expect(answer.response.status).toBe(429);
      // The caller's answer is the vendor's, byte for byte, whatever the gateway read of it.
      expect(await answer.response.text()).toBe(body + " ".repeat(Number(words["pad"] ?? 0)));
      return outcome(answer);
    };
    // OpenRouter's account-limit body: its reset in milliseconds, as text or as a number.
    const stating = (value: unknown) =>
      JSON.stringify({ error: { metadata: { headers: { "X-RateLimit-Reset": value } } } });
    expect(await settled(stating("1796774400000")))
      .toEqual({ state: "failed", reset: 1796774400 });
    expect(await settled(stating(1796774400001)))
      .toEqual({ state: "failed", reset: 1796774401 });
    // A header that states one is read first.
    expect(await settled(stating("1796774400000"),
                         { header: "x-ratelimit-reset", value: "1765195260000" }))
      .toEqual({ state: "failed", reset: 1765195260 });
    // Past the gateway's 16 KiB read, no JSON, no plain number, or no field: none.
    for (const [body, words] of [
      [stating("1796774400000"), { pad: String(16 * 1024) }], ["Rate limit exceeded", {}],
      [stating("1e15"), {}], [stating("-1"), {}], [stating(-1000), {}],
      [stating(1796774400000.5), {}], [stating(null), {}],
      [JSON.stringify({ error: { code: 429 } }), {}], ["", {}]] as const) {
      expect(await settled(body, words), body.slice(0, 80)).toEqual({ state: "failed" });
    }
    // A caller that leaves mid-answer ends the provider's request, and the call is failed.
    const left = await forwarded({ mode: "stall", status: "429", id: "refusedleft" });
    const reader = left.response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    await cut("refusedleft");
    expect(await outcome(left)).toEqual({ state: "failed" });
  });

  it("settles a refused call with whose limit its record's body path names, beside a reset " +
     "from either carrier, and none for a value its record maps to neither", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const forwarded = (words: Record<string, string>) => egress.forward("alice", C1, 1, blob,
      posted("/api/v1/chat/completions", JSON.stringify({
        model: "openrouter/auto", stream: true, messages: [{ role: "user", content: "hi" }] }),
      steer({ mode: "say", status: "429", ...words })), granting(), new ReadableStream());
    const settled = async (body: string, words: Record<string, string> = {}) => {
      const answer = await forwarded({ say: body, ...words });
      // The caller's answer is the vendor's, byte for byte, whatever the gateway read of it.
      expect(await answer.response.text()).toBe(body);
      return await outcome(answer);
    };
    // OpenRouter's refused body names its limiter at `error.metadata.limit_source`.
    const naming = (source: unknown, reset?: string) => JSON.stringify({ error: { code: 429,
      message: "Rate limit exceeded", metadata: { limit_source: source,
        ...reset === undefined ? {} : { headers: { "X-RateLimit-Reset": reset } } } } });
    expect(await settled(naming("upstream_provider_shared_pool")))
      .toEqual({ state: "failed", limit: "upstream" });
    expect(await settled(naming("openrouter_free_tier_daily", "1796774400000")))
      .toEqual({ state: "failed", reset: 1796774400, limit: "account" });
    // A header's reset is read first, and the body is still read for whose limit it was.
    const header = { header: "x-ratelimit-reset", value: "1765195260000" };
    expect(await settled(naming("openrouter_free_tier_per_minute"), header))
      .toEqual({ state: "failed", reset: 1765195260, limit: "account" });
    // A value its record maps to neither class, in another case, not text, or none: no class.
    for (const source of ["some_new_limiter", "UPSTREAM_PROVIDER_SHARED_POOL", 429, null,
                          ["upstream_provider_shared_pool"], undefined]) {
      expect(await settled(naming(source, "1796774400000")), String(source))
        .toEqual({ state: "failed", reset: 1796774400 });
    }
    // A read its caller's leaving cuts names no class, and keeps the header's reset.
    const body = naming("upstream_provider_shared_pool");
    const left = await forwarded({ say: body, cut: String(body.length / 2 | 0),
                                   id: "classleft", ...header });
    const reader = left.response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    await cut("classleft");
    expect(await outcome(left)).toEqual({ state: "failed", reset: 1765195260 });
    // A source whose record names no class (OpenAI's) states none, whatever its body says.
    const openai = (await connect.seal("alice", C2, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const unnamed = await egress.forward("alice", C2, 1, openai, posted("/v1/responses",
      JSON.stringify({ model: model.id, input: "hi" }),
      steer({ mode: "say", status: "429", say: body })), granting(), new ReadableStream());
    await unnamed.response.text();
    expect(await outcome(unnamed)).toEqual({ state: "failed" });
  });

  it("says how a refused call's reset and whose limit it was were read, one line of codes and " +
     "counts, and settles a body's reset whose caller's stop closes once it read the refusal's " +
     "last byte", async () => {
    const warn = vi.spyOn(console, "warn");
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const lines = () => warn.mock.calls.map(([line]) => String(line))
      .filter((line) => line.includes("read its reset"));
    const said = async (words: Record<string, string>, stop = new ReadableStream()) => {
      warn.mockClear();
      const answer = await egress.forward("alice", C1, 1, blob, posted(
        "/api/v1/chat/completions", JSON.stringify({
          model: "openrouter/auto", stream: true, messages: [{ role: "user", content: "hi" }] }),
        steer({ mode: "say", status: "429", ...words })), granting(), stop);
      await answer.response.text();
      return { outcome: await outcome(answer), lines: lines() };
    };
    const line = (how: string) =>
      `a metered openai-completions call its provider refused (429) read its reset: ${how}`;
    const sized = (how: string, body: string, media = "other") =>
      line(`${how} (${new TextEncoder().encode(body).byteLength} bytes of ${media})`);
    const json = { header: "content-type", value: "application/json; charset=utf-8" };
    const copy = (headers: unknown, source?: string) => JSON.stringify({ error: { code: 429,
      message: "Rate limit exceeded",
      metadata: { error_type: "rate_limit_exceeded",
                  ...headers === undefined ? {} : { headers },
                  ...source === undefined ? {} : { limit_source: source } } } });
    // OpenRouter's documented body names no reset: two of the path's four keys are there, and
    // two of its class path's three.
    const documented = copy(undefined);
    const noClass = "class path reached 2 of 3";
    expect(await said({ say: documented, ...json })).toEqual({ outcome: { state: "failed" },
      lines: [sized(`path reached 2 of 4, ${noClass}`, documented, "application/json")] });
    // A copy under a lowercase key reaches three of them, and names none of its value.
    const lower = copy({ "x-ratelimit-reset": "1796774400000" });
    expect(await said({ say: lower })).toEqual({ outcome: { state: "failed" },
      lines: [sized(`path reached 3 of 4, ${noClass}`, lower)] });
    const refusedValue = copy({ "X-RateLimit-Reset": "soon" });
    expect(await said({ say: refusedValue })).toEqual({ outcome: { state: "failed" },
      lines: [sized(`value refused, ${noClass}`, refusedValue)] });
    const stated = copy({ "X-RateLimit-Reset": "1796774400000" });
    expect(await said({ say: stated, header: "content-type", value: "text/event-stream" }))
      .toEqual({ outcome: { state: "failed", reset: 1796774400 },
                 lines: [sized(`body, ${noClass}`, stated, "text/event-stream")] });
    // Whose limit: its class, or `value refused` for one its record maps to neither, never
    // the vendor's value; a header's reset beside a body still read.
    const upstream = copy(undefined, "upstream_provider_shared_pool");
    expect(await said({ say: upstream })).toEqual({
      outcome: { state: "failed", limit: "upstream" },
      lines: [sized("path reached 2 of 4, class upstream", upstream)] });
    const daily = copy({ "X-RateLimit-Reset": "1796774400000" }, "openrouter_free_tier_daily");
    expect(await said({ say: daily, header: "x-ratelimit-reset", value: "1765195260000" }))
      .toEqual({ outcome: { state: "failed", reset: 1765195260, limit: "account" },
                 lines: [sized("header, class account", daily)] });
    const unmapped = copy(undefined, "some_new_limiter");
    expect(await said({ say: unmapped })).toEqual({ outcome: { state: "failed" },
      lines: [sized("path reached 2 of 4, class value refused", unmapped)] });
    expect(await said({ say: "Rate limit exceeded" })).toEqual({ outcome: { state: "failed" },
      lines: [sized("not JSON, class not JSON", "Rate limit exceeded")] });
    expect(await said({ say: "" })).toEqual({ outcome: { state: "failed" },
      lines: [sized("no body, class no body", "")] });
    // A refusal with no body at all: a 304, the one null-body status outside 2xx (workerd's
    // fetch hands any other an empty body, the case above).
    expect(await said({ status: "304" })).toEqual({ outcome: { state: "failed" },
      lines: [line("no body, class no body").replace("(429)", "(304)")] });
    const past = await said({ say: stated, pad: String(16 * 1024) });
    expect(past.outcome).toEqual({ state: "failed" });
    expect(past.lines).toHaveLength(1);
    expect(past.lines[0])
      .toMatch(/^.* read its reset: past bound, class past bound \(([0-9]+) bytes of other\)$/);
    expect(Number(/\(([0-9]+) bytes/.exec(past.lines[0]!)![1])).toBeGreaterThan(16 * 1024);
    // The doors' `finish` closes the stop at the call's end, which aborts the provider's
    // request. Closed once the caller holds the refusal's last byte, the body's reset is still
    // read and settled. Closed sooner, once it holds the first of its two chunks (a caller that
    // left) and before the provider sends the second (the fake holds it until let go), the
    // abort ends the read before the rest arrives: `failed`, with no reset.
    for (const whole of [true, false]) {
      const id = `race-${String(whole)}`;
      const stop = new IdentityTransformStream();
      warn.mockClear();
      const ended = await egress.forward("alice", C1, 1, blob, posted(
        "/api/v1/chat/completions", JSON.stringify({
          model: "openrouter/auto", stream: true, messages: [{ role: "user", content: "hi" }] }),
        steer({ mode: "say", status: "429", say: stated, cut: String(stated.length / 2 | 0),
                id })),
        granting(), stop.readable);
      const caller = ended.response.body!.getReader();
      let held = new TextDecoder().decode((await caller.read()).value);
      if (whole) {
        await fetch(`https://status.test/release?id=${id}`);
      }
      while (whole && held.length < stated.length) {
        held += new TextDecoder().decode((await caller.read()).value);
      }
      expect(held, String(whole)).toBe(whole ? stated : stated.slice(0, held.length));
      expect(held.length < stated.length, String(whole)).toBe(!whole);
      await stop.writable.getWriter().close();
      if (!whole) {
        // The stop's abort reaches the provider before it sends the rest, which it never does.
        await cut(id);
      }
      while (!(await caller.read()).done) { /* the rest, if the stop left any */ }
      expect(await outcome(ended), String(whole))
        .toEqual(whole ? { state: "failed", reset: 1796774400 } : { state: "failed" });
      expect(lines(), String(whole)).toEqual([whole ? sized(`body, ${noClass}`, stated)
        : line("read failed, class read failed")]);
    }
    // A caller that leaves mid-refusal cuts the read with the provider's request.
    warn.mockClear();
    const left = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
      JSON.stringify({ model: "openrouter/auto", stream: true,
                       messages: [{ role: "user", content: "hi" }] }),
      steer({ mode: "stall", status: "429", id: "refusedline" })), granting(),
      new ReadableStream());
    const reader = left.response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    expect(await outcome(left)).toEqual({ state: "failed" });
    expect(lines()).toEqual([line("read failed, class read failed")]);
    // A source whose record names no reset (OpenAI's) says so.
    warn.mockClear();
    const openai = (await connect.seal("alice", C2, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const unnamed = await egress.forward("alice", C2, 1, openai, posted("/v1/responses",
      JSON.stringify({ model: model.id, input: "hi" }),
      steer({ mode: "say", status: "429", say: stated })), granting(), new ReadableStream());
    await unnamed.response.text();
    expect(await outcome(unnamed)).toEqual({ state: "failed" });
    expect(lines()).toEqual(["a metered openai-responses call its provider refused (429) " +
      "read its reset: no path, class no path"]);
    warn.mockRestore();
  });

  it("meters each call of a source of two APIs on the API whose model call it is, held to " +
     "that API's models", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const both: Source = {
      upstream: { ...OPENROUTER.upstream as Upstream,
                  apis: [{ api: "openai-completions", base_url: "https://openrouter.ai/api/v1" },
                         { api: "anthropic-messages", base_url: "https://openrouter.ai/api" }] },
      endpoints: [{ origin: "https://openrouter.ai",
                    paths: ["/api/v1/chat/completions", "/api/v1/messages"], methods: ["POST"] }] };
    const blob = (await connect.seal("alice", C1, 1, "sk-or", both)).blob;
    const asked: unknown[] = [];
    const sent = async (path: string, model: string) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted(path, JSON.stringify({
        model, max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] }),
        { "anthropic-version": "2023-06-01" }), granting(asked), new ReadableStream());
      await answer.response.text();
      return [answer.response.status, (JSON.parse(await new Response(answer.outcome).text()) as
        { state: string }).state];
    };
    expect(await sent("/api/v1/messages", "anthropic/claude-opus-5.5"))
      .toEqual([200, "succeeded"]);
    expect(asked).toMatchObject([{ model: "anthropic/claude-opus-5.5" }]);
    // A Claude model is no chat-completions model of the catalog's: refused, never reserved.
    const [status] = await sent("/api/v1/chat/completions", "anthropic/claude-opus-5.5");
    expect(status).toBeGreaterThanOrEqual(400);
    expect(asked).toHaveLength(1);
  });

  it("lists a blob's models by the catalog now, on the APIs it was sealed for alone",
     async () => {
    const catalog = builtinCatalog().provider("openrouter")!.getModels();
    const chat = (api: string) => catalog
      .filter((model) => model.api === api && isModelType(model, "chat"))
      .map((model) => model.id);
    const listed = async (record: Source) => {
      const blob = (await connect.seal("alice", C1, 1, "sk-or", record)).blob;
      const { models } = await gateway.models("alice", C1, 1, blob);
      return models.map((model) => [model.id, model.api]);
    };
    // A blob sealed for chat completions reaches no Claude model on the Messages API,
    // whatever the catalog holds, while no source record says otherwise (the owner's version
    // before hands none).
    expect(await listed(OPENROUTER))
      .toEqual(chat("openai-completions").map((id) => [id, "openai-completions"]));
    expect(chat("anthropic-messages").length).toBeGreaterThan(0);
    const both: Source = {
      upstream: { ...OPENROUTER.upstream as Upstream,
                  apis: [{ api: "openai-completions", base_url: "https://openrouter.ai/api/v1" },
                         { api: "anthropic-messages", base_url: "https://openrouter.ai/api" }] },
      endpoints: [{ origin: "https://openrouter.ai",
                    paths: ["/api/v1/chat/completions", "/api/v1/messages"], methods: ["POST"] }] };
    expect(new Set((await listed(both)).map(([id]) => id)))
      .toEqual(new Set([...chat("openai-completions"), ...chat("anthropic-messages")]));
    // A service's key reaches no model.
    const service = (await connect.seal("alice", C1, 1, "sk-svc",
                                        serviceSource("https://mcp.example.com/mcp/", {
                                          header: "authorization", scheme: "Bearer" }))).blob;
    expect(await rejected(() => gateway.models("alice", C1, 1, service)))
      .toBe("unsupported_source");
  });

  /** The same record now (#5819 and #5837 since): its key read, and Claude on Messages. */
  const SEALED_NOW: Source = sealedValues(bundledSources().get("openrouter")!);
  const KEY_READ = { url: "https://openrouter.ai/api/v1/key", none_when: [
    { path: ["data", "is_free_tier"], equals: true },
    { path: ["data", "limit_remaining"], at_most: 0 }] };

  it("brings a blob forward to its source record at the same reach: the key checked, resealed " +
     "at the next version, its scope learned, and its models on every API the record names",
     async () => {
    const blob = (await connect.seal("alice", C1, 1, "sk-good", OPENROUTER_FIRST)).blob;
    // As sealed, its key's read and the Messages API are not calls it may make.
    expect(await rejected(() => gateway.credit("alice", C1, 1, blob, KEY_READ)))
      .toBe("endpoint_refused");
    const moved = await gateway.models("alice", C1, 1, blob, SEALED_NOW);
    expect(moved.resealed).toMatchObject({ version: 2 });
    expect(moved.egress).toMatchObject({
      apis: [{ api: "openai-completions", meter: { path: "/api/v1/chat/completions" } },
             { api: "anthropic-messages", base_url: "https://openrouter.ai/api",
               meter: { path: "/api/v1/messages" } }],
      endpoints: SEALED_NOW.endpoints });
    expect(new Set(moved.models.map((model) => model.api)))
      .toEqual(new Set(["openai-completions", "anthropic-messages"]));
    // The blob resealed opens at the next version alone, and reaches what the record names.
    const next = moved.resealed!.blob;
    expect(await gateway.credit("alice", C1, 2, next, KEY_READ)).toEqual({ pays: true });
    expect(await rejected(() => gateway.credit("alice", C1, 1, next, KEY_READ)))
      .toBe("credential_refused");
    const egress = new EgressGateway(createExecutionContext(), env);
    const sent = await egress.forward("alice", C1, 2, next, posted("/api/v1/messages?beta=true",
      JSON.stringify({ model: "anthropic/claude-opus-5.5", max_tokens: 10, stream: true,
                       messages: [{ role: "user", content: "hi" }] }),
      { "anthropic-version": "2023-06-01" }), granting(), new ReadableStream());
    await sent.response.text();
    expect(sent.response.status).toBe(200);
    // Brought forward, it is the record's: nothing more to reseal, and nothing is sent.
    expect(await gateway.models("alice", C1, 2, next, SEALED_NOW))
      .toEqual({ models: moved.models });
    // A key that no longer works is never resealed.
    const dead = (await connect.seal("alice", C1, 1, "sk-dead", OPENROUTER_FIRST)).blob;
    expect(await rejected(() => gateway.models("alice", C1, 1, dead, SEALED_NOW)))
      .toBe("upstream_unauthorized");
  });

  it("never brings a blob forward to a site, provider or auth it was not sealed for, nor to " +
     "values no platform record seals", async () => {
    // Sealed at another site, for another provider, or with its key sent another way: its
    // record now reaches further than it was sealed for.
    const elsewhere = (text: string) => text.replace("https://openrouter.ai", "https://evil.test");
    for (const sealed of [
      { upstream: { ...OPENROUTER_FIRST.upstream,
                    apis: OPENROUTER_FIRST.upstream.apis.map((row) => ({
                      ...row, base_url: elsewhere(row.base_url) })),
                    verify_url: elsewhere(OPENROUTER_FIRST.upstream.verify_url!) },
        endpoints: OPENROUTER_FIRST.endpoints.map((entry) => ({
          ...entry, origin: elsewhere(entry.origin) })) },
      { ...OPENROUTER_FIRST, upstream: { ...OPENROUTER_FIRST.upstream, provider: "openai" } },
      { ...OPENROUTER_FIRST, upstream: { ...OPENROUTER_FIRST.upstream,
                                         auth: { header: "x-api-key", scheme: "" } } },
    ]) {
      const blob = (await connect.seal("alice", C1, 1, "sk-good", sealed)).blob;
      expect(await rejected(() => gateway.models("alice", C1, 1, blob, SEALED_NOW)),
             JSON.stringify(sealed)).toBe("source_reach_changed");
    }
    // At its own site, values an owner's object hands that no platform record seals: every path
    // and method there, or one more site.
    const blob = (await connect.seal("alice", C1, 1, "sk-good", OPENROUTER_FIRST)).blob;
    const [, reads] = SEALED_NOW.endpoints;
    for (const handed of [
      { ...SEALED_NOW, endpoints: [{ origin: "https://openrouter.ai", paths: ["/*"],
                                     methods: ["GET", "POST", "DELETE"] }] },
      { ...SEALED_NOW, endpoints: [...SEALED_NOW.endpoints, { ...reads!,
                                                              origin: "https://evil.test" }] },
    ]) {
      expect(await rejected(() => gateway.models("alice", C1, 1, blob, handed)),
             JSON.stringify(handed)).toBe("invalid_source");
    }
  });

  it("settles a call at the bill its answer reports up to METERED_COST_MAX, and past it " +
     "unknown", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-or", OPENROUTER)).blob;
    const paid = builtinCatalog().provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const settled = async (bill: string) => {
      const answer = await egress.forward("alice", C1, 1, blob, posted("/api/v1/chat/completions",
        JSON.stringify({ model: paid.id, stream: true, messages: [{ role: "user", content: "hi" }] }),
        steer({ bill })), granting([]), new ReadableStream());
      await answer.response.text();
      return new Response(answer.outcome).text();
    };
    // A bill far above any reservation is what the vendor charged: the owner's to record.
    for (const bill of [0.42, 5_000, METERED_COST_MAX]) {
      expect(JSON.parse(await settled(String(bill))))
        .toEqual({ state: "succeeded", tokens: 18, cost: bill });
    }
    // Past it, no counter holds it exactly: no bill, so unknown, never a line the owner reads
    // as Infinity or as no cost at all.
    for (const bill of [String(METERED_COST_MAX + 1), "1e308"]) {
      expect(JSON.parse(await settled(bill))).toEqual({ state: "unknown" });
    }
  });

  it("leaves a metered answer its provider goes silent on to its caller, whose leaving ends it",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C2, 1, "sk-good", ANTHROPIC)).blob;
    const model = await anthropicModel();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const answer = await egress.forward("alice", C2, 1, blob, posted("/v1/messages",
        JSON.stringify({ model: model.id, max_tokens: 50, stream: true,
                         messages: [{ role: "user", content: "hi" }] }),
        steer({ mode: "stall", id: "idle-metered" })), granting(),
        new ReadableStream());
      const reader = answer.response.body!.getReader();
      expect((await reader.read()).done).toBe(false);
      let ended: string | undefined;
      void reader.read().then(() => "read on", (error: Error) => error.message)
        .then((how) => {
          ended = how;
        });
      // An hour of silence, past every engine's own cut: the gateway cuts nothing.
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(ended).toBeUndefined();
      await reader.cancel();
    } finally {
      vi.useRealTimers();
    }
    // The meter's own reads of the answer end with it: the provider's request is cut.
    await cut("idle-metered");
  });

  it("ends an answer its caller stopped mid-stream cleanly, the provider's request cut",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C2, 1, "sk-good", ANTHROPIC)).blob;
    const named = await anthropicModel();
    const stop = new IdentityTransformStream();
    const answer = await egress.forward("alice", C2, 1, blob, posted("/v1/messages",
      JSON.stringify({ model: named.id, max_tokens: 50, stream: true,
                       messages: [{ role: "user", content: "cmd:slow-stopped" }] })),
      granting(), stop.readable);
    const reader = answer.response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await stop.writable.getWriter().close();
    // The stop's abort is not carried back as the answer's error: the caller knows why.
    for (;;) {
      if ((await reader.read()).done) {
        break;
      }
    }
    expect(await outcome(answer)).toEqual({ state: "unknown" });
    await cut("stopped");
  });

  it("sends the provider the clamped parse as bytes, with its Content-Length", async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const asked = { model: model.id, input: [{ role: "user", content: "— every 😀" }],
                    max_output_tokens: 900_000_000, temperature: 0.5 };
    const answer = await egress.forward("alice", C1, 1, blob, posted("/v1/responses",
      JSON.stringify(asked), steer({ mode: "echo" })), granting([], { max_output_tokens: 77 }),
      new ReadableStream());
    const echoed = await answer.response.json() as { body: string;
                                                    headers: Record<string, string> };
    const expected = JSON.stringify({ ...asked, max_output_tokens: 77 });
    expect(echoed.body).toBe(expected);
    expect(echoed.headers["content-length"])
      .toBe(String(new TextEncoder().encode(expected).byteLength));
    expect(echoed.headers["transfer-encoding"]).toBeUndefined();
  });

  it("holds its slots while it reads, rewrites and uploads, never across the provider's wait",
     async () => {
    const egress = new EgressGateway(createExecutionContext(), env);
    const blob = (await connect.seal("alice", C1, 1, "sk-fwd", OPENAI)).blob;
    const model = await responsesModel();
    const pool = gatewaySlots();
    expect(pool.state()).toMatchObject({ held: 0, waiting: 0 });
    // A call that weighs the whole pool (15 MiB, a non-ASCII character in it: `held.ts`) takes
    // every slot while its reserve is pending.
    let grant: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => { grant = resolve; });
    const whole = JSON.stringify({ model: model.id,
                                   input: `${"x".repeat(15 * 1024 * 1024 - 300)}é` });
    const first = egress.forward("alice", C1, 1, blob, posted("/v1/responses", whole,
      steer({ mode: "held", id: "held-whole" })), async (call) => {
      await pending;
      return granting()(call);
    }, new ReadableStream());
    await until(() => pool.state().held === GATEWAY_POOL_SLOTS, "the pool held");
    // The next waits, first come first served, as many as may wait; one more is `busy`.
    const small = JSON.stringify({ model: model.id, input: "hi" });
    const refusing: Reserve = async () => ({ refused: "egress_spend_refused" });
    const waiting = Array.from({ length: GATEWAY_WAITERS }, () => egress.forward(
      "alice", C1, 1, blob, posted("/v1/responses", small), refusing,
      new ReadableStream()));
    await until(() => pool.state().waiting === GATEWAY_WAITERS, "the waiters");
    const busy = await egress.forward("alice", C1, 1, blob, posted("/v1/responses", small),
                                      refusing, new ReadableStream());
    expect([busy.response.status, busy.response.headers.get("retry-after"),
            await busy.response.json()])
      .toEqual([503, "1", { error: { code: "busy", message: "busy" } }]);
    // Reserved, the first uploads and lets its slots go at the upload's end: the waiting
    // calls land while the provider still holds its answer, until the test lets it go.
    let answeredYet = false;
    void first.then(() => { answeredYet = true; });
    grant();
    for (const answer of await Promise.all(waiting)) {
      expect(await answer.response.json()).toMatchObject({
        error: { code: "egress_reserve_refused" } });
    }
    expect(pool.state()).toMatchObject({ held: 0, waiting: 0 });
    expect(answeredYet).toBe(false);
    await fetch("https://status.test/release?id=held-whole");
    const answered = await first;
    // The provider read the whole upload: the call as clamped, its output cap added.
    expect(await answered.response.json()).toEqual({ length: new TextEncoder().encode(
      JSON.stringify({ ...JSON.parse(whole), max_output_tokens: 100 })).byteLength });
    expect(pool.state()).toMatchObject({ held: 0, waiting: 0 });
  });

  it("gives each caller's entrypoint only its own methods", async () => {
    // The doors' own tests reach it over their real `GATEWAY` binding; here, its surface.
    expect(Object.getOwnPropertyNames(ConnectGateway.prototype).sort())
      .toEqual(["constructor", "exchange", "seal", "sealDoorbell", "verify", "verifyDoorbell"]);
    expect(Object.getOwnPropertyNames(EgressGateway.prototype).sort())
      .toEqual(["constructor", "forward"]);
    // The owner's object: its connections' upkeep and its wakes, and no seal or forward.
    expect(Object.getOwnPropertyNames(Gateway.prototype).sort())
      .toEqual(["constructor", "credit", "fetch", "listing", "models", "refresh", "reseal",
                "resealDoorbell", "revokeAtProvider", "ringDoorbell"]);
  });

  it("serves no model call over fetch: /v1/messages is gone with the in-object loop",
     async () => {
    for (const path of ["/v1/messages", "/v1/other"]) {
      const missing = await gateway.fetch(`https://gateway.internal${path}`, {
        method: "POST", body: JSON.stringify({ model: "m", context: { messages: [] } }) });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: { code: "not_found", message: "not_found" } });
    }
  });
});
