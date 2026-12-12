/**
 * Metering a sandbox's raw model call with pi-ai's own adapters: what pi-ai sends as a model
 * call for each API, learned with no network through the fetch it is handed, and the usage it
 * reads back.
 */
import { describe, expect, it, vi } from "vitest";

import { calculateCost } from "@earendil-works/pi-ai/models";

import {
  apiRules, declaredApi, fallbackModels, freeCall, listingHeld, manyChoices, paidTool,
  tierMultiplier,
} from "../../contract/src/api-rules";
import { builtinCatalog } from "../src/catalog";
import {
  egressTarget, type Endpoint, type Meter, meteredCall, meteredModel, type ModelScope, scopeApi,
  type Upstream,
} from "../../contract/src/egress-scope";
import {
  clamped, describes, learnMeter, meteredRecord, meteredUsage, Meters, sentHeaders, snapshotOf,
} from "../src/meter";
import { ANTHROPIC, GOOGLE, OPENAI } from "./support";

import { bundledRecords } from "../../sources/src/catalog";
import { sourceRecord } from "../../sources/src/check";

const GROQ = Object.freeze({
  provider: "groq",
  apis: [{ api: "openai-completions", base_url: "https://api.groq.com/openai/v1" }],
  auth: { header: "authorization", scheme: "Bearer" } });
const OPENROUTER = Object.freeze({
  provider: "openrouter",
  apis: [{ api: "openai-completions", base_url: "https://openrouter.ai/api/v1" }],
  auth: { header: "authorization", scheme: "Bearer" } });
/** Each one-API source above, with its API: the meter's arguments. */
const ANTHROPIC_API = [ANTHROPIC.upstream, ANTHROPIC.upstream.apis[0]!] as const;
const GOOGLE_API = [GOOGLE.upstream, GOOGLE.upstream.apis[0]!] as const;
const OPENROUTER_API = [OPENROUTER, OPENROUTER.apis[0]!] as const;
const GROQ_API = [GROQ, GROQ.apis[0]!] as const;
/** The bundled OpenRouter record's upstream, and its Messages API. */
const ROUTER = sourceRecord(bundledRecords().find((record) =>
  (record as { id: string }).id === "openrouter")).upstream!;
const ROUTER_MESSAGES = ROUTER.apis.find((row) => row.api === "anthropic-messages")!;
const SSE = new Headers({ "content-type": "text/event-stream" });
/** A call that listed fallback models; a router's call. */
const LISTED = Object.freeze({ fallbacks: true, routed: false });
const ROUTED = Object.freeze({ fallbacks: false, routed: true });

function chunk(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

/** A chat-completions stream from `model` (none named when null), with `usage` or none. */
function completion(model: string | null, usage: unknown | null): string {
  const named = model === null ? {} : { model };
  return [
    chunk({ id: "c1", object: "chat.completion.chunk", ...named, choices: [
      { index: 0, delta: { role: "assistant", content: "lots of words" }, finish_reason: null }] }),
    chunk({ id: "c1", object: "chat.completion.chunk", ...named, choices: [
      { index: 0, delta: {}, finish_reason: "stop" }] }),
    ...(usage === null ? [] : [chunk({ id: "c1", object: "chat.completion.chunk", ...named,
                                       choices: [], usage })]),
    "data: [DONE]\n\n",
  ].join("");
}

const BIG = { prompt_tokens: 200_000, completion_tokens: 50_000, total_tokens: 250_000 };

function sse(frames: readonly (readonly [string | null, unknown])[]): string {
  return frames.map(([event, data]) =>
    `${event === null ? "" : `event: ${event}\n`}data: ${JSON.stringify(data)}\n\n`).join("");
}

function streamOf(text: string): ReadableStream<Uint8Array> {
  return new Response(text).body!;
}

/** A source's scope, each API's meter as `meters` has it (none learned, by default). */
function scoped(upstream: Upstream, endpoints: readonly Endpoint[],
                meters: readonly (Meter | null)[] = []): ModelScope {
  return { apis: upstream.apis.map((row, index) => ({ ...row, meter: meters[index] ?? null })),
           endpoints };
}

/** A source's provider and first API, as the clamp takes a call's. */
const spoken = (upstream: Upstream) =>
  ({ provider: upstream.provider, api: upstream.apis[0]!.api });

describe("the engines' own calls against the API rules", () => {
  const records = bundledRecords().map(sourceRecord);
  const scopeOf = (id: string) => {
    const { upstream, endpoints } = records.find((record) => record.id === id)!;
    return scoped(upstream!, endpoints!);
  };

  it("lets Claude Code count tokens unmetered, on the page that says the count is free", () => {
    const rules = apiRules("anthropic-messages")!;
    expect(freeCall(rules, "anthropic", "POST", "/v1/messages/count_tokens")).toBe(true);
    // Claude Code's own count, `?beta=true`, is judged by its target's path.
    const counted = egressTarget(scopeOf("anthropic"), "POST",
                                 "/v1/messages/count_tokens?beta=true")!;
    expect(freeCall(rules, "anthropic", "POST", counted.pathname)).toBe(true);
    expect(freeCall(rules, "anthropic", "POST", "/v1/messages")).toBe(false);
    // A read is free by its method, whatever its path (`READS`).
    expect(freeCall(rules, "anthropic", "GET", "/v1/messages/count_tokens")).toBe(true);
    expect(freeCall(null, "custom", "HEAD", "/v1/models")).toBe(true);
    // Anthropic's page covers Anthropic's endpoint, not another provider on the same API.
    expect(freeCall(rules, "custom", "POST", "/v1/messages/count_tokens")).toBe(false);
    expect(freeCall(rules, "minimax", "POST", "/v1/messages/count_tokens")).toBe(false);
    expect(egressTarget(scopeOf("anthropic"), "POST", "/v1/messages/count_tokens"))
      .not.toBeNull();
    expect(rules.free).toEqual([{
      provider: "anthropic", method: "POST", path: "/v1/messages/count_tokens",
      cite: "https://platform.claude.com/docs/en/build-with-claude/token-counting",
      read: "2026-11-02",
      says: "Token counting is free to use but subject to requests per minute rate limits" }]);
  });

  it("never lets a free call be a source's metered model call", async () => {
    let compared = 0;
    for (const record of records.filter((entry) => entry.upstream !== undefined)) {
      const upstream = record.upstream!;
      const meters = await Promise.all(upstream.apis.map((row) =>
        new Meters(builtinCatalog(), upstream, row, "k").any()));
      for (const row of upstream.apis) {
        const calls = (apiRules(row.api)?.free ?? []).filter((call) =>
          call.provider === upstream.provider);
        for (const call of calls) {
          expect(meteredCall(scoped(upstream, record.endpoints!, meters), call.method, call.path),
                 `${record.id} ${call.path}`).toBe(false);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(0);
  });

  it("refuses Gemini CLI's countTokens: no page read says it is free", async () => {
    const rules = apiRules("google-generative-ai")!;
    expect(rules.free).toEqual([]);
    const path = "/v1beta/models/gemini-x:countTokens";
    expect(freeCall(rules, "google", "POST", path)).toBe(false);
    // Sealed, but neither free nor the model call the gateway meters: egress_unmetered.
    const { upstream } = records.find((record) => record.id === "google_ai_studio")!;
    const meter = await new Meters(builtinCatalog(), upstream!, upstream!.apis[0]!, "k").any();
    expect(meteredCall(scoped(upstream!, scopeOf("google_ai_studio").endpoints, [meter]), "POST",
                       path)).toBe(false);
  });

  it("refuses Codex's web search (a billed server tool) and its Responses WebSocket", () => {
    const rules = apiRules("openai-responses")!;
    for (const type of ["web_search", "web_search_preview"]) {
      expect(paidTool(rules, { model: "m", input: "hi", tools: [{ type }] }), type).toBe(true);
    }
    expect(paidTool(rules, { model: "m", input: "hi", tools: [{ type: "function",
                                                                  name: "f" }] })).toBe(false);
    // A WebSocket upgrade is a GET of the model path: free as a read, but no key seals it.
    expect(egressTarget(scopeOf("openai"), "GET", "/v1/responses")).toBeNull();
    expect(freeCall(rules, "openai", "GET", "/v1/responses")).toBe(true);
  });
});

describe("the meter pi-ai's adapter teaches", () => {
  const keys = bundledRecords().map(sourceRecord)
    .filter((record) => record.connect.includes("api_key"));
  /** Each API of each API-key source, by name. */
  const spokenBy = keys.flatMap((record) => record.upstream!.apis.map((row) =>
    [`${record.id} ${row.api}`, record, row] as const));
  it("has the Anthropic, OpenAI and xAI keys among the API-key sources", () => {
    expect(keys.map((record) => record.id)).toEqual(expect.arrayContaining([
      "anthropic", "openai", "xai"]));
  });

  // On its first API: the header it is sent in on every call and read is the source's one
  // (OpenRouter's Messages API, where pi-ai sends `x-api-key`, takes the bearer key its
  // OpenAPI declares for every path).
  it.each(keys.map((record) => [record.id, record] as const))(
    "seals the %s source's key in the header pi-ai sends it in, by its scheme",
    async (id, { upstream }) => {
      const headers = await sentHeaders(builtinCatalog(), upstream!, upstream!.apis[0]!,
                                        "sk-probe-key");
      expect(headers, id).not.toBeNull();
      const { header, scheme } = upstream!.auth;
      expect(headers!.get(header), id).toBe(scheme === "" ? "sk-probe-key"
        : `${scheme} sk-probe-key`);
    });

  it.each(spokenBy)(
    "meters the %s call, on one of its sealed endpoints, as that API's",
    async (id, { upstream, endpoints }, row) => {
      const meters = await Promise.all(upstream!.apis.map((each) =>
        new Meters(builtinCatalog(), upstream!, each, "sk-x").any()));
      const meter = meters[upstream!.apis.indexOf(row)]!;
      expect(meter, id).not.toBeNull();
      const path = meter.path.replace("{model}", "model-a");
      const scope = scoped(upstream!, endpoints!, meters);
      expect(scopeApi(scope, meter.method, path)?.api, id).toBe(row.api);
      expect(egressTarget(scope, meter.method, path), id).not.toBeNull();
    });

  /**
   * A declared endpoint on each API a declared endpoint may speak: each API with a row is
   * one some source record speaks (`api-rules.ts` `APIS`).
   */
  const declaredOn = [...new Set(keys.flatMap((record) =>
    record.upstream!.apis.map((row) => row.api)))]
    .filter(declaredApi).map((api) => [
      `declared ${api}`, { upstream: {
        provider: "custom", apis: [{ api, base_url: "https://llm.example.com/v1" }],
        auth: { header: "authorization", scheme: "Bearer" },
        models: [{ id: "local-1", name: "Local", reasoning: false, input: ["text"],
                   contextWindow: 32000, maxTokens: 4096,
                   cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } as Upstream },
      { api, base_url: "https://llm.example.com/v1" }] as const);
  it.each([...spokenBy, ...declaredOn])(
    "learns the %s call through the fetch it hands pi-ai, never the global one",
    async (id, { upstream }, row) => {
      const reached: string[] = [];
      vi.stubGlobal("fetch", async (input: RequestInfo | URL): Promise<Response> => {
        reached.push(input instanceof Request ? input.url : String(input));
        throw new Error("the global fetch");
      });
      try {
        expect(await new Meters(builtinCatalog(), upstream!, row, "sk-x").any(), id)
          .not.toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
      expect(reached, id).toEqual([]);
    });


  it.each([
    ["Anthropic Messages", ANTHROPIC.upstream,
     { method: "POST", path: "/v1/messages", model_field: ["model"], output_field: ["max_tokens"] }],
    ["OpenAI Responses", OPENAI.upstream,
     { method: "POST", path: "/v1/responses", model_field: ["model"],
       output_field: ["max_output_tokens"] }],
    ["OpenAI chat completions (Groq)", GROQ,
     { method: "POST", path: "/openai/v1/chat/completions", model_field: ["model"] }],
    ["Google Generative AI", GOOGLE.upstream,
     { method: "POST", model_field: null, output_field: ["generationConfig", "maxOutputTokens"] }],
  ])("for %s", async (_what, upstream, expected) => {
    const meter = await new Meters(builtinCatalog(), upstream, upstream.apis[0]!, "sk-x").any();
    expect(meter).toMatchObject(expected);
    expect(meter!.output_field.length).toBeGreaterThan(0);
  });

  it("learns each model's call once in a call: the path choice's meter is its model's own",
     async () => {
    const catalog = builtinCatalog();
    const meters = new Meters(catalog, ...ANTHROPIC_API, "sk-x");
    const any = await meters.any();
    let chosen: Parameters<Meters["of"]>[0] | undefined;
    for (const record of catalog.provider("anthropic")!.getModels()
      .filter((model) => model.api === "anthropic-messages")) {
      if (await learnMeter(catalog, ...ANTHROPIC_API, "sk-x",
                           record) !== null) {
        chosen = record;
        break;
      }
    }
    expect(any).not.toBeNull();
    expect(await meters.of(chosen!)).toBe(any);
    expect(meters.of(chosen!)).toBe(meters.of(chosen!));
  });

  it("names Google's model in the path, and reads it back", async () => {
    const meter = (await new Meters(builtinCatalog(), ...GOOGLE_API,
                                    "AIza-x").any())!;
    expect(meter.path).toMatch(/^\/v1beta\/models\/\{model\}:streamGenerateContent$/);
    const path = "/v1beta/models/model-a:streamGenerateContent";
    expect(meteredModel(meter, "POST", path, {})).toBe("model-a");
    const scope = scoped(GOOGLE.upstream, GOOGLE.endpoints, [meter]);
    expect(meteredCall(scope, "POST", path)).toBe(true);
    expect(meteredModel(meter, "POST", "/v1beta/models/a/b:streamGenerateContent", {})).toBeNull();
    // The owner's open holds the path to one model segment too, as the gateway reads it.
    for (const other of ["/v1beta/models/a/b:streamGenerateContent",
                         "/v1beta/models/a:b:streamGenerateContent",
                         "/v1beta/models/:streamGenerateContent"]) {
      expect(meteredCall(scope, "POST", other)).toBe(false);
    }
    expect(meteredModel(meter, "GET", path, {})).toBeNull();
  });

  it("reads the model from the body, and clamps the output cap there", async () => {
    const meter = (await new Meters(builtinCatalog(), ...ANTHROPIC_API, "sk-x").any())!;
    expect(meteredModel(meter, "POST", "/v1/messages", { model: "model-x" })).toBe("model-x");
    expect(meteredModel(meter, "POST", "/v1/messages", {})).toBeNull();
    expect(meteredModel(meter, "POST", "/v1/models", { model: "model-x" })).toBeNull();
    const api = ANTHROPIC.upstream;
    const tier = { service_tier: "standard_only" };
    expect(clamped(meter, { model: "m", max_tokens: 50_000 }, 1000, spoken(api)))
      .toEqual({ model: "m", max_tokens: 1000, ...tier });
    expect(clamped(meter, { model: "m", max_tokens: 10 }, 1000, spoken(api)))
      .toEqual({ model: "m", max_tokens: 10, ...tier });
    expect(clamped(meter, { model: "m" }, 1000, spoken(api)))
      .toEqual({ model: "m", max_tokens: 1000, ...tier });
    expect(clamped(meter, { model: "m", max_tokens: "lots" }, 1000, spoken(api)))
      .toEqual({ model: "m", max_tokens: 1000, ...tier });
    const google = (await new Meters(builtinCatalog(), ...GOOGLE_API, "AIza-x").any())!;
    expect(clamped(google, { contents: [] }, 7, spoken(GOOGLE.upstream)))
      .toEqual({ contents: [], generationConfig: { maxOutputTokens: 7 } });
  });

  it("reads an Anthropic stream's usage with pi-ai's parser, priced by the catalog", async () => {
    const catalog = builtinCatalog();
    const [first] = catalog.provider("anthropic")!.getModels()
      .filter((model) => model.api === "anthropic-messages");
    const model = meteredRecord(catalog, ...ANTHROPIC_API, first!.id)!;
    const body = sse([
      ["message_start", { type: "message_start", message: { id: "m1", type: "message",
        role: "assistant", model: first!.id, content: [], stop_reason: null,
        usage: { input_tokens: 1000, output_tokens: 1 } } }],
      ["content_block_start", { type: "content_block_start", index: 0,
                                content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0,
                                delta: { type: "text_delta", text: "hi" } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" },
                          usage: { output_tokens: 500 } }],
      ["message_stop", { type: "message_stop" }],
    ]);
    const usage = await meteredUsage(catalog, ANTHROPIC.upstream, "sk-x", model, 200,
                                     new Headers({ "content-type": "text/event-stream" }),
                                     streamOf(body));
    expect(usage).not.toBeNull();
    expect(usage!.tokens).toBe(1500);
    const expected = (1000 * first!.cost.input + 500 * first!.cost.output) / 1_000_000;
    expect(usage!.cost).toBeCloseTo(expected, 9);
  });

  it("reads nothing from an answer that is not pi-ai's stream, or is cut", async () => {
    const catalog = builtinCatalog();
    const [first] = catalog.provider("anthropic")!.getModels()
      .filter((model) => model.api === "anthropic-messages");
    const model = meteredRecord(catalog, ...ANTHROPIC_API, first!.id)!;
    const json = await meteredUsage(catalog, ANTHROPIC.upstream, "sk-x", model, 200,
                                    new Headers({ "content-type": "application/json" }),
                                    streamOf(JSON.stringify({ usage: { input_tokens: 1 } })));
    expect(json).toBeNull();
    const cut = await meteredUsage(catalog, ANTHROPIC.upstream, "sk-x", model, 200,
                                   new Headers({ "content-type": "text/event-stream" }),
                                   new ReadableStream({ start(c) { c.error(new Error("cut")); } }));
    expect(cut).toBeNull();
    expect(meteredRecord(catalog, ...ANTHROPIC_API, "no-such-model")).toBeNull();
  });
});

describe("what a metered call could escape its reservation by", () => {
  it("settles a stream that reports no usage unknown, and makes a streamed call ask for it",
     async () => {
    const catalog = builtinCatalog();
    const [first] = catalog.provider("groq")!.getModels()
      .filter((model) => model.api === "openai-completions" && model.cost.output > 0);
    const model = meteredRecord(catalog, ...GROQ_API, first!.id)!;
    // What a CLI that did not ask for `stream_options.include_usage` gets back.
    expect(await meteredUsage(catalog, GROQ, "gsk-x", model, 200, SSE,
                              streamOf(completion(first!.id, null)))).toBeNull();
    const zero = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    expect(await meteredUsage(catalog, GROQ, "gsk-x", model, 200, SSE,
                              streamOf(completion(first!.id, zero)))).toBeNull();
    const reported = await meteredUsage(catalog, GROQ, "gsk-x", model, 200, SSE,
                                        streamOf(completion(first!.id, BIG)));
    expect(reported!.tokens).toBe(250_000);
    expect(reported!.cost).toBeGreaterThan(0);
    // The gateway asks for it, as pi-ai's own streaming call does; a call that does not
    // stream is left as it is.
    const meter = (await new Meters(catalog, ...GROQ_API, "gsk-x").any())!;
    expect(clamped(meter, { model: "m", stream: true }, 10, spoken(GROQ)))
      .toMatchObject({ stream: true, stream_options: { include_usage: true } });
    expect(clamped(meter, { model: "m", stream: true, stream_options: { include_usage: false } },
                   10, spoken(GROQ)))
      .toMatchObject({ stream_options: { include_usage: true } });
    expect(clamped(meter, { model: "m" }, 10, spoken(GROQ))["stream_options"])
      .toBeUndefined();
  });

  it("prices a call by the dearer of the model it named and the model that served it",
     async () => {
    const catalog = builtinCatalog();
    const models = catalog.provider("openrouter")!.getModels()
      .filter((model) => model.api === "openai-completions");
    const router = meteredRecord(catalog, ...OPENROUTER_API, "openrouter/auto")!;
    expect(router.cost.input + router.cost.output).toBe(0);
    const paid = models.find((model) => model.cost.output > 0)!;
    const free = models.find((model) => model.id.endsWith(":free"))!;
    // Routed to a paid model: priced as that model, never at the router's nothing.
    const routed = await meteredUsage(catalog, OPENROUTER, "sk-or-x", router, 200, SSE,
                                      streamOf(completion(paid.id, BIG)), ROUTED);
    const usage = { input: 200_000, output: 50_000, cacheRead: 0, cacheWrite: 0,
                    totalTokens: 250_000,
                    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    expect(routed).toMatchObject({ served: paid.id });
    expect(routed!.cost).toBeCloseTo(calculateCost(meteredRecord(catalog, ...OPENROUTER_API,
                                                                 paid.id)!, usage).total, 9);
    expect(routed!.cost).toBeGreaterThan(0);
    // Served by a model the catalog does not price, with no word of what served it, or
    // naming itself, another router or a free model: no price of what it routed to.
    for (const served of ["someone/unlisted", null, router.id, "auto", "openrouter/free",
                          free.id]) {
      expect(await meteredUsage(catalog, OPENROUTER, "sk-or-x", router, 200, SSE,
                                streamOf(completion(served, BIG)), ROUTED), String(served))
        .toBeNull();
    }
    // A free model named alone is priced as itself, whether or not its answer names it.
    for (const served of [free.id, null]) {
      expect(await meteredUsage(catalog, OPENROUTER, "sk-or-x",
                                meteredRecord(catalog, ...OPENROUTER_API, free.id)!, 200, SSE,
                                streamOf(completion(served, BIG))), String(served))
        .toEqual({ tokens: 250_000, cost: 0 });
    }
    // A cheap name that a dearer fallback served is priced as the dearer.
    const [cheap, dear] = [...models].filter((model) => model.cost.output > 0)
      .sort((a, b) => a.cost.output - b.cost.output).filter((_m, i, all) =>
        i === 0 || i === all.length - 1);
    const fallback = await meteredUsage(catalog, OPENROUTER, "sk-or-x",
                                        meteredRecord(catalog, ...OPENROUTER_API, cheap!.id)!,
                                        200, SSE, streamOf(completion(dear!.id, BIG)));
    expect(fallback!.cost).toBeCloseTo(calculateCost(meteredRecord(catalog, ...OPENROUTER_API,
                                                                   dear!.id)!, usage).total, 9);
  });

  it("settles an OpenRouter call at what its answer says OpenRouter billed", async () => {
    const catalog = builtinCatalog();
    const paid = catalog.provider("openrouter")!.getModels()
      .find((model) => model.api === "openai-completions" && model.cost.output > 0)!;
    const model = meteredRecord(catalog, ...OPENROUTER_API, paid.id)!;
    const billed = await meteredUsage(catalog, OPENROUTER, "sk-or-x", model, 200, SSE,
                                      streamOf(completion(paid.id, { ...BIG, cost: 0.42,
                                                                     is_byok: false })));
    expect(billed).toEqual({ tokens: 250_000, cost: 0.42 });
    // On the owner's own provider key, OpenRouter's fee and the upstream's cost.
    const byok = await meteredUsage(catalog, OPENROUTER, "sk-or-x", model, 200, SSE,
                                    streamOf(completion(paid.id, {
                                      ...BIG, cost: 0.01, is_byok: true,
                                      cost_details: { upstream_inference_cost: 0.4 } })));
    expect(byok!.cost).toBeCloseTo(0.41, 9);
    // The bill is for what served it: a cheap name a dear fallback served, a router's route,
    // or a model the catalog does not price, each settles at the bill, never the catalog's.
    const dear = catalog.provider("openrouter")!.getModels()
      .filter((each) => each.api === "openai-completions")
      .reduce((a, b) => (b.cost.output > a.cost.output ? b : a));
    const router = meteredRecord(catalog, ...OPENROUTER_API, "openrouter/auto")!;
    for (const [named, served, pricing] of [[model, dear.id, LISTED], [router, dear.id, ROUTED],
                                            [router, "someone/unlisted", ROUTED]] as const) {
      expect(await meteredUsage(catalog, OPENROUTER, "sk-or-x", named, 200, SSE,
                                streamOf(completion(served, { ...BIG, cost: 0.42,
                                                              is_byok: false })), pricing))
        .toEqual({ tokens: 250_000, cost: 0.42, served });
    }
  });

  it("settles an OpenRouter Messages call at its bill, else at the catalog's price, and one " +
     "that names another id unbilled as unknown", async () => {
    const catalog = builtinCatalog();
    const model = meteredRecord(catalog, ROUTER, ROUTER_MESSAGES, "anthropic/claude-opus-5.5")!;
    const answer = (served: string, cost: object) => streamOf(sse([
      ["message_start", { type: "message_start", message: {
        id: "gen-1", type: "message", role: "assistant", model: served, content: [],
        stop_reason: null, usage: { input_tokens: 1000, output_tokens: 0,
                                    service_tier: "standard" } } }],
      ["content_block_start", { type: "content_block_start", index: 0,
                                content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0,
                                delta: { type: "text_delta", text: "hi" } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" },
                          usage: { input_tokens: 1000, output_tokens: 100, ...cost } }],
      ["message_stop", { type: "message_stop" }]]));
    const settle = (served: string, cost: object) =>
      meteredUsage(catalog, ROUTER, "sk-or-x", model, 200, SSE, answer(served, cost));
    expect(await settle(model.id, { cost: 0.0123, is_byok: false }))
      .toEqual({ tokens: 1100, cost: 0.0123 });
    const usage = { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 1100,
                    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    expect(await settle(model.id, {}))
      .toEqual({ tokens: 1100, cost: calculateCost(model, usage).total });
    // Anthropic's own dated id is neither the catalog's nor its snapshot: billed, the bill.
    expect(await settle("claude-opus-5-5-20261101", {})).toBeNull();
    expect(await settle("claude-opus-5-5-20261101", { cost: 0.0123, is_byok: false }))
      .toEqual({ tokens: 1100, cost: 0.0123, served: "claude-opus-5-5-20261101" });
  });

  it("meters an API only while its rules describe pi-ai's own call", () => {
    const rules = apiRules("openai-completions")!;
    const pi = { model: "m", stream: true, stream_options: { include_usage: true },
                 max_completion_tokens: 4321 };
    expect(describes(rules, ["max_completion_tokens"], pi)).toBe(true);
    expect(describes(rules, ["max_tokens"], pi)).toBe(true);
    // pi-ai stopped asking for usage, or caps the output in a field the rules do not clamp.
    expect(describes(rules, ["max_completion_tokens"], { ...pi, stream_options: {} })).toBe(false);
    expect(describes(rules, ["max_output"], pi)).toBe(false);
  });

  it("prices a dated snapshot the catalog does not list as the concrete model it was asked " +
     "for, and records it; a router's or a fallback list's stays unknown", async () => {
    const catalog = builtinCatalog();
    const usage = { input: 200_000, output: 50_000, cacheRead: 0, cacheWrite: 0,
                    totalTokens: 250_000,
                    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    const [named] = catalog.provider("groq")!.getModels()
      .filter((model) => model.api === "openai-completions" && model.cost.output > 0);
    const record = meteredRecord(catalog, ...GROQ_API, named!.id)!;
    const snapshot = `${named!.id}-2026-01-01`;
    expect(meteredRecord(catalog, ...GROQ_API, snapshot)).toBeNull();
    // A concrete, priced model, answered by its dated snapshot: the named model's price.
    const dated = await meteredUsage(catalog, GROQ, "gsk-x", record, 200, SSE,
                                     streamOf(completion(snapshot, BIG)));
    expect(dated).toEqual({ tokens: 250_000, cost: calculateCost(record, usage).total,
                            served: snapshot });
    // The same answer to a call that listed fallbacks: what served it is not known to cost
    // what the named model costs.
    expect(await meteredUsage(catalog, GROQ, "gsk-x", record, 200, SSE,
                              streamOf(completion(snapshot, BIG)), LISTED)).toBeNull();
    // A router's answer shaped as its own snapshot: a router's price is no model's.
    const router = meteredRecord(catalog, ...OPENROUTER_API, "openrouter/auto")!;
    expect(await meteredUsage(catalog, OPENROUTER, "sk-or-x", router, 200, SSE,
                              streamOf(completion(`${router.id}-2026-01-01`, BIG)), ROUTED))
      .toBeNull();
    // A served model the catalog lists: the dearer of the two, its id recorded.
    const listed = catalog.provider("openrouter")!.getModels()
      .filter((model) => model.api === "openai-completions" && model.cost.output > 0)
      .sort((a, b) => a.cost.output - b.cost.output);
    const [cheap, dear] = [listed[0]!, listed.at(-1)!];
    const priced = await meteredUsage(catalog, OPENROUTER, "sk-or-x",
                                      meteredRecord(catalog, ...OPENROUTER_API, cheap.id)!,
                                      200, SSE, streamOf(completion(dear.id, BIG)), LISTED);
    expect(priced).toMatchObject({ served: dear.id });
    expect(priced!.cost).toBeCloseTo(calculateCost(
      meteredRecord(catalog, ...OPENROUTER_API, dear.id)!, usage).total, 9);
    // The named model answering as itself records nothing.
    expect(await meteredUsage(catalog, GROQ, "gsk-x", record, 200, SSE,
                              streamOf(completion(named!.id, BIG))))
      .toEqual({ tokens: 250_000, cost: calculateCost(record, usage).total });
  });

  it("clamps every output-cap alias the API reads, and refuses several choices", async () => {
    const catalog = builtinCatalog();
    const meter = (await new Meters(catalog, ...GROQ_API, "gsk-x").any())!;
    const field = meter.output_field.join(".");
    const other = field === "max_tokens" ? "max_completion_tokens" : "max_tokens";
    const sent = clamped(meter, { model: "m", [other]: 100_000 }, 1_000, spoken(GROQ));
    expect(sent[field]).toBe(1_000);
    expect(sent[other]).toBe(1_000);
    expect(clamped(meter, { model: "m" }, 1_000, spoken(GROQ))[other]).toBeUndefined();
    const completions = apiRules("openai-completions")!;
    expect(fallbackModels(completions, { models: ["a", "b"] })).toEqual(["a", "b"]);
    expect(fallbackModels(completions, { models: [] })).toEqual([]);
    expect(fallbackModels(completions, { models: null })).toEqual([]);
    expect(fallbackModels(completions, { model: "a" })).toEqual([]);
    // OpenRouter's Messages API lists fallbacks in either; Anthropic's own takes `fallbacks`.
    const messages = apiRules("anthropic-messages")!;
    expect(fallbackModels(messages, { models: ["a"] })).toEqual(["a"]);
    expect(fallbackModels(messages, { fallbacks: [{ model: "a" }] })).toEqual(["a"]);
    expect(fallbackModels(messages, { models: ["a"], fallbacks: [{ model: "b" }] }))
      .toEqual(["a", "b"]);
    expect(fallbackModels(messages, { fallbacks: [] })).toEqual([]);
    // What it cannot read as a list of ids is no list: an entry carrying more than its model
    // (its own output cap) could pass what the call was reserved for.
    for (const fallbacks of ["a", { model: "a" }, [1], [["a"]], [{ id: "a" }], [{ model: 1 }],
                             [{ model: "a", max_tokens: 1_000_000 }]]) {
      expect(fallbackModels(messages, { fallbacks }), JSON.stringify(fallbacks)).toBeNull();
    }
    // The body written to list only the fallbacks held, on every path, in place; a path left
    // with none goes.
    const both = { model: "m", models: ["a", "b"], fallbacks: [{ model: "b" }, { model: "c" }] };
    expect(listingHeld(messages, both, ["b"])).toBe(both);
    expect(both).toEqual({ model: "m", models: ["b"], fallbacks: [{ model: "b" }] });
    expect(listingHeld(messages, both, ["a"])).toEqual({ model: "m" });
    expect(listingHeld(completions, { models: null }, [])).toEqual({ models: null });
    expect(manyChoices(completions, { n: 8 })).toBe(true);
    expect(manyChoices(completions, { n: 1 })).toBe(false);
    expect(manyChoices(completions, {})).toBe(false);
    const google = apiRules("google-generative-ai")!;
    expect(manyChoices(google, { generationConfig: { candidateCount: 2 } })).toBe(true);
    expect(manyChoices(google, { generationConfig: { candidateCount: 1 } })).toBe(false);
  });

  it("reads no usage from a non-streaming JSON answer, which pi-ai's adapters do not parse",
     async () => {
    const catalog = builtinCatalog();
    const [first] = catalog.provider("anthropic")!.getModels()
      .filter((model) => model.api === "anthropic-messages");
    const model = meteredRecord(catalog, ...ANTHROPIC_API, first!.id)!;
    const message = { id: "m1", type: "message", role: "assistant", model: first!.id,
                      content: [{ type: "text", text: "hi" }], stop_reason: "end_turn",
                      usage: { input_tokens: 1000, output_tokens: 500 } };
    expect(await meteredUsage(catalog, ANTHROPIC.upstream, "sk-x", model, 200,
                              new Headers({ "content-type": "application/json" }),
                              streamOf(JSON.stringify(message)))).toBeNull();
  });
});

describe("the price beyond tokens", () => {
  it("takes an uncatalogued served id only as the named model's dated or versioned snapshot",
     async () => {
    for (const [served, named, ok] of [
      ["model-a-2024-08-06", "model-a", true], ["model-a-20250514", "model-a", true],
      ["model-a@001", "model-a", true], ["model-a-v2", "model-a", true],
      ["model-a.1", "model-a", true], ["model-ab", "model-a", false],
      ["model-a-turbo", "model-a", false], ["model-a-", "model-a", false],
      ["other/model-a-2024", "model-a", false], ["model-a-2024-big", "model-a", false]] as const) {
      expect(snapshotOf(served, named)).toBe(ok);
    }
    const catalog = builtinCatalog();
    const models = catalog.provider("openrouter")!.getModels()
      .filter((model) => model.api === "openai-completions" && model.cost.output > 0)
      .sort((a, b) => a.cost.output - b.cost.output);
    const cheap = meteredRecord(catalog, ...OPENROUTER_API, models[0]!.id)!;
    // A cheap model named alone, answered as an unrelated dear id the catalog lacks.
    expect(await meteredUsage(catalog, OPENROUTER, "k", cheap, 200, SSE,
                              streamOf(completion("someone/dear-uncatalogued-9", BIG))))
      .toBeNull();
  });

  it("prices a priority-tier call as pi-ai does, and a dearer served model in proportion",
     async () => {
    const catalog = builtinCatalog();
    const [first] = catalog.provider("openai")!.getModels()
      .filter((model) => model.api === "openai-responses" && model.cost.output > 0);
    const record = meteredRecord(catalog, OPENAI.upstream, OPENAI.upstream.apis[0]!, first!.id)!;
    const usage = { input_tokens: 10_000, output_tokens: 5_000, total_tokens: 15_000,
                    input_tokens_details: { cached_tokens: 0 },
                    output_tokens_details: { reasoning_tokens: 0 } };
    const body = (tier: string) => [
      `event: response.created\ndata: ${JSON.stringify({ type: "response.created",
        response: { id: "r1", status: "in_progress", model: first!.id, output: [] } })}\n\n`,
      `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed",
        response: { id: "r1", status: "completed", model: first!.id, output: [], usage,
                    service_tier: tier } })}\n\n`,
    ].join("");
    const standard = await meteredUsage(catalog, OPENAI.upstream, "sk-x", record, 200, SSE,
                                        streamOf(body("default")));
    const priority = await meteredUsage(catalog, OPENAI.upstream, "sk-x", record, 200, SSE,
                                        streamOf(body("priority")));
    expect(priority!.cost).toBeGreaterThanOrEqual(standard!.cost * 2 - 1e-12);
    // The reservation holds the most pi-ai applies for it.
    const rules = apiRules("openai-responses")!;
    expect(tierMultiplier(rules, "priority")).toBeGreaterThanOrEqual(priority!.cost / standard!.cost);
    // Absent, the account's own default may be dear: reserved at the dearest allowed.
    expect(tierMultiplier(rules, null)).toBe(Math.max(...Object.values(rules.tier!.multipliers)));
    expect(tierMultiplier(rules, "scale")).toBeNull();
    expect(tierMultiplier(apiRules("anthropic-messages")!, "standard_only")).toBe(1);
  });

  it("reads the model where every API's rules say", () => {
    const completions = apiRules("openai-completions")!;
    const pi = { stream_options: { include_usage: true } };
    expect(describes(completions, ["max_tokens"], pi, ["model"])).toBe(true);
    expect(describes(completions, ["max_tokens"], pi, ["engine"])).toBe(false);
    expect(describes(completions, ["max_tokens"], pi, null)).toBe(false);
    const google = apiRules("google-generative-ai")!;
    expect(describes(google, ["generationConfig", "maxOutputTokens"], {}, null)).toBe(true);
    expect(describes(google, ["generationConfig", "maxOutputTokens"], {}, ["model"])).toBe(false);
  });
});

describe("a tier left to the account", () => {
  it("is set to the one pi-ai prices when absent, on the provider whose page says so, and " +
     "kept when named", async () => {
    const meter = (await new Meters(builtinCatalog(), ANTHROPIC.upstream,
                                    ANTHROPIC.upstream.apis[0]!, "sk-x").any())!;
    expect(clamped(meter, { model: "m" }, 10, spoken(ANTHROPIC.upstream)))
      .toMatchObject({ service_tier: "standard_only" });
    expect(clamped(meter, { model: "m", service_tier: "standard_only" }, 10,
                   spoken(ANTHROPIC.upstream))).toMatchObject({ service_tier: "standard_only" });
    // OpenRouter's Messages API serves its standard tier when none is asked: sent as asked.
    const routed = (await new Meters(builtinCatalog(), ROUTER, ROUTER_MESSAGES,
                                     "sk-or-x").any())!;
    expect(clamped(routed, { model: "m" }, 10,
                   { provider: ROUTER.provider, api: ROUTER_MESSAGES.api }))
      .toEqual({ model: "m", max_tokens: 10 });
    // An API whose rules default nothing is left as it is.
    const google = (await new Meters(builtinCatalog(), ...GOOGLE_API, "AIza-x").any())!;
    expect(clamped(google, { contents: [] }, 7, spoken(GOOGLE.upstream))["service_tier"])
      .toBeUndefined();
  });
});
