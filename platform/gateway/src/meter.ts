/**
 * Metering a sandbox's raw model call with pi-ai's own code (Direction 2: no provider code
 * here). Two uses of pi-ai's adapter for the sealed source's API, each with a fetch of ours
 * in place of the network:
 *
 * The credential's own secret is handed to the adapter, as any caller of pi-ai hands it,
 * since pi-ai shapes a call by it (OpenAI's Responses API omits the output cap for a Sign in
 * with ChatGPT token); it never leaves: each fetch here is ours, and reaches no network.
 *
 * - **Learning the call** (`learnMeter`, through a call's `Meters`): the adapter is asked
 *   once a model, with a placeholder model id and a placeholder output cap, and its fetch
 *   records the request it built and answers `400` (no retry). So pi-ai itself says, for
 *   this API at this base URL, which method and path a model call is, where the model id
 *   goes (a path segment, or a body field) and which body field caps the output tokens. A
 *   request on any other path is not a model call this module can meter (`unmetered`).
 * - **Reading the answer** (`meteredUsage`): the provider's answer, teed as it streams to
 *   the sandbox, is handed to the same adapter through its fetch, so pi-ai parses the
 *   stream exactly as it parses any stream it asked for. Its final message's usage, priced
 *   by the catalog's records (`calculateCost`, tiers included) of both the model the request
 *   named and the model the answer says served it, the dearer, is the call's real cost.
 *   A router's call (the reservation's `routed`: its vendor bills each call as the model it
 *   routed it to, `sources/src/routers.ts`) is priced by the served model alone, never at
 *   the router's own listed price (`openrouter/auto`'s is zero).
 *   Anything short of that is `null`, which the owner's object settles `unknown`, keeping the
 *   whole reservation: a stream pi-ai cannot read to a `done` (not its stream format, a cut,
 *   an abort, a non-streaming JSON answer, which pi-ai's adapters do not parse); a `done`
 *   with no usage (zero tokens: a stream sent without its usage report); a served model the
 *   catalog does not price; and a router's call whose answer names no other model, or one
 *   the catalog prices at nothing (a router's own id, or a free model: its reservation, the
 *   dearest route, is kept).
 *
 * Each API's rules (`api-rules.ts`) are held against pi-ai's learned call: the output cap
 * pi-ai sets must be one the rules list, and the usage-report fields the rules set must be
 * in pi-ai's own streaming call, at the same value; otherwise the API is not metered.
 */
import type { Api, AssistantMessageEvent, Context, FetchFunction, Model } from "@earendil-works/pi-ai";
import { calculateCost, createModels } from "@earendil-works/pi-ai/models";

import { apiRules, type ApiRules } from "../../contract/src/api-rules";
import { valueAtPath } from "../../contract/src/checks";

import { type Catalog, NO_AMBIENT, providerFor } from "./catalog";
import type { Meter, Upstream, UpstreamApi } from "../../contract/src/egress-scope";

/** The model id and output cap the learning run asks with: neither is any real value. */
const MODEL_MARK = "ta-meter-model-0e7f";
const TOKENS_MARK = 4_321;

function context(): Context {
  return { messages: [{ role: "user", content: "x", timestamp: 0 }] } as unknown as Context;
}


/** The usage pi-ai read from the answer: tokens, dollars, and the model the answer named. */
export interface Metered {
  readonly tokens: number;
  readonly cost: number;
  /** The served model's id, when the answer named one other than the request's. */
  readonly served?: string;
}

/**
 * What prices a call beside its usage: whether the request listed fallback models
 * (`fallbacks`), and whether the reservation says its model is a router (`routed`).
 */
export interface Pricing {
  readonly fallbacks: boolean;
  readonly routed: boolean;
}

/** A call of one model, named alone, priced as that model. */
export const UNROUTED: Pricing = Object.freeze({ fallbacks: false, routed: false });

/** Every key path in `value` whose leaf is exactly `mark`. */
function pathsOf(value: unknown, mark: unknown, at: readonly string[] = []): string[][] {
  if (value === mark) {
    return [[...at]];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) => pathsOf(inner, mark, [...at, key]));
}

/** The models pi-ai's provider for the source serves on one of its sealed APIs. */
function apiModels(catalog: Catalog, upstream: Upstream, row: UpstreamApi): Model<Api>[] {
  return providerFor(catalog, upstream).getModels()
    .filter((model): model is Model<Api> => model.api === row.api);
}

/** One run of pi-ai's adapter for `model`, its every request answered by `fetch`. */
async function run(catalog: Catalog, upstream: Upstream, apiKey: string, model: Model<Api>,
                   respond: FetchFunction, maxTokens: number): Promise<AssistantMessageEvent[]> {
  const models = createModels({ authContext: NO_AMBIENT });
  models.setProvider(providerFor(catalog, upstream));
  const events: AssistantMessageEvent[] = [];
  const stream = models.streamSimple(model, context(), {
    apiKey, maxTokens, maxRetries: 0, fetch: respond,
  });
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}

/**
 * What pi-ai's adapter sends as a model call for `model` of the sealed source: learned by
 * one run that reaches no network. Null when the call cannot be read so (no output cap in
 * its body, or no model id where one can be found), which is then never metered. A call
 * learns through its `Meters`, once per model.
 */
export async function learnMeter(catalog: Catalog, upstream: Upstream, row: UpstreamApi,
                                 apiKey: string, model: Model<Api>): Promise<Meter | null> {
  const probe = { ...model, id: MODEL_MARK, baseUrl: row.base_url, maxTokens: TOKENS_MARK };
  const seen: { first: { method: string; url: string; body: string } | null } = { first: null };
  const capture: FetchFunction = async (input, init) => {
    const request = new Request(input, init);
    seen.first ??= { method: request.method, url: request.url, body: await request.text() };
    return new Response("{}", { status: 400, headers: { "content-type": "application/json" } });
  };
  try {
    await run(catalog, upstream, apiKey, probe, capture, TOKENS_MARK);
  } catch {
    // The adapter reports the refusal as its stream's error; a throw is the same.
  }
  const sent = seen.first;
  if (sent === null) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(sent.body);
  } catch {
    return null;
  }
  const url = new URL(sent.url);
  const segments = url.pathname.split(MODEL_MARK);
  // The model is named once: in the path, or in the body.
  const inPath = segments.length - 1;
  const output = pathsOf(body, TOKENS_MARK);
  const named = pathsOf(body, MODEL_MARK);
  if (output.length !== 1 || inPath > 1 || (inPath === 0 && named.length !== 1)) {
    return null;
  }
  const rules = apiRules(row.api);
  const modelField = inPath === 1 ? null : named[0]!;
  if (rules === null || !describes(rules, output[0]!, body, modelField)) {
    return null;
  }
  return Object.freeze({
    method: sent.method,
    path: segments.join("{model}"),
    model_field: segments.length === 2 ? null : Object.freeze(named[0]!),
    output_field: Object.freeze(output[0]!),
  });
}

/**
 * One call's meters for one API its source is sealed for (`row`): pi-ai's call learned
 * (`learnMeter`) at most once for each model of that API in the call, whatever asks for it:
 * the path choice (`any`), the named model's own meter (`of`) and the setup check. Made for
 * each call and never kept: a meter is learned with the call's own credential.
 */
export class Meters {
  readonly #catalog: Catalog;
  readonly #upstream: Upstream;
  readonly #row: UpstreamApi;
  readonly #apiKey: string;
  readonly #learned = new Map<string, Promise<Meter | null>>();

  constructor(catalog: Catalog, upstream: Upstream, row: UpstreamApi, apiKey: string) {
    this.#catalog = catalog;
    this.#upstream = upstream;
    this.#row = row;
    this.#apiKey = apiKey;
  }

  /** The meter of `model`'s call, learned on its first ask. */
  of(model: Model<Api>): Promise<Meter | null> {
    let meter = this.#learned.get(model.id);
    if (meter === undefined) {
      meter = learnMeter(this.#catalog, this.#upstream, this.#row, this.#apiKey, model);
      this.#learned.set(model.id, meter);
    }
    return meter;
  }

  /**
   * The meter of the first model of the API whose compatibility record lets pi-ai cap its
   * output, or null for none: each run is local, so every model of the API may be asked.
   */
  async any(): Promise<Meter | null> {
    for (const candidate of apiModels(this.#catalog, this.#upstream, this.#row)) {
      const meter = await this.of(candidate);
      if (meter !== null) {
        return meter;
      }
    }
    return null;
  }
}

/**
 * The headers pi-ai's adapter sends with the source's model call, learned by one run that
 * reaches no network, as `learnMeter` learns the call: the gateway's meter tests hold each
 * bundled source record's sealed auth header and scheme to them. Null when no model of the
 * source can be asked.
 */
export async function sentHeaders(catalog: Catalog, upstream: Upstream, row: UpstreamApi,
                                  apiKey: string): Promise<Headers | null> {
  const [model] = apiModels(catalog, upstream, row);
  if (model === undefined) {
    return null;
  }
  let sent: Headers | null = null;
  const capture: FetchFunction = async (input, init) => {
    sent ??= new Request(input, init).headers;
    return new Response("{}", { status: 400, headers: { "content-type": "application/json" } });
  };
  try {
    await run(catalog, upstream, apiKey, { ...model, baseUrl: row.base_url }, capture,
              TOKENS_MARK);
  } catch {
    // The adapter reports the refusal as its stream's error; a throw is the same.
  }
  return sent;
}

/**
 * Whether an API's rules describe pi-ai's own call (`output`, the cap it set; `body`, all
 * it sent; `model`, where it named the model, null for the path): its output cap among the
 * aliases, its model where the rules read it, and every usage-report field the gateway
 * sets present in it, at the same value.
 */
export function describes(rules: ApiRules, output: readonly string[], body: unknown,
                          model: readonly string[] | null = rules.model === null ? null
                            : [rules.model]): boolean {
  return rules.outputs.some((path) => path.join("\0") === output.join("\0"))
    && (rules.model === null ? model === null
      : model !== null && model.length === 1 && model[0] === rules.model)
    && rules.usage.every(([path, value]) => valueAtPath(body, path) === value);
}

/** The object at `path` in `body`, made where it is missing or not an object. */
function objectAt(body: Record<string, unknown>, path: readonly string[]): Record<string, unknown> {
  let at = body;
  for (const key of path) {
    const inner = at[key];
    if (typeof inner !== "object" || inner === null || Array.isArray(inner)) {
      at[key] = {};
    }
    at = at[key] as Record<string, unknown>;
  }
  return at;
}

/**
 * `body` with every output-cap alias the API reads at most `cap` (the one pi-ai sets set to
 * `cap` when the request names none); when it streams, the API's usage-report fields set,
 * so its answer reports what it used; and each option the API's rules default when absent on
 * the sealed source's provider (`default_when_absent`) set to that value. In place: `body`
 * itself, changed and returned, so a call's request is held once (egress shape research §2),
 * never copied.
 */
export function clamped(meter: Meter, body: Record<string, unknown>, cap: number,
                        { provider, api }: { readonly provider: string; readonly api: string }):
    Record<string, unknown> {
  const rules = apiRules(api);
  const aliases = [meter.output_field,
                   ...(rules?.outputs ?? []).filter((path) =>
                     path.join("\0") !== meter.output_field.join("\0"))];
  for (const [index, path] of aliases.entries()) {
    const owner = index === 0 ? objectAt(body, path.slice(0, -1))
      : valueAtPath(body, path.slice(0, -1));
    if (typeof owner !== "object" || owner === null || Array.isArray(owner)) {
      continue;
    }
    const at = owner as Record<string, unknown>;
    const last = path.at(-1)!;
    if (index > 0 && !Object.hasOwn(at, last)) {
      continue;
    }
    const asked = at[last];
    at[last] = typeof asked === "number" && Number.isSafeInteger(asked) && asked >= 1
      ? Math.min(asked, cap) : cap;
  }
  if (rules !== null && (rules.stream === null || valueAtPath(body, rules.stream) === true)) {
    for (const [path, value] of rules.usage) {
      objectAt(body, path.slice(0, -1))[path.at(-1)!] = value;
    }
  }
  // An option left to the account's default, which pi-ai cannot price: the priced value.
  for (const { path, default_when_absent: absent } of rules?.unpriced ?? []) {
    if (absent?.provider === provider && valueAtPath(body, path) === undefined) {
      objectAt(body, path.slice(0, -1))[path.at(-1)!] = absent.value;
    }
  }
  return body;
}

/** The catalog's record of the model `id`, on one sealed API at its sealed base, or null. */
export function meteredRecord(catalog: Catalog, upstream: Upstream, row: UpstreamApi,
                              id: string): Model<Api> | null {
  const found = apiModels(catalog, upstream, row).find((model) => model.id === id);
  return found === undefined ? null : { ...found, baseUrl: row.base_url };
}

/**
 * Whether `served` is a snapshot of `named`: the named id, then a separator and a date or a
 * version (`-2024-08-06`, `-20250514`, `@001`, `-v2`, `.1`), by one pattern for every
 * provider.
 */
export function snapshotOf(served: string, named: string): boolean {
  return served.startsWith(named)
    && /^[-_@.:](?:v?\d+(?:[-_.]\d+)*)$/.test(served.slice(named.length));
}

/** Dollars `usage` costs on `model`, by pi-ai's own `calculateCost`. */
function costOn(model: Model<Api>, usage: AssistantUsage): number {
  return calculateCost(model, structuredClone(usage)).total;
}

type AssistantUsage = Extract<AssistantMessageEvent, { type: "done" }>["message"]["usage"];

/**
 * The usage pi-ai reads from a 2xx answer's body (`status` and `headers` as the provider
 * sent them), priced at the dearer of `model` (the one the request named) and the model
 * the answer says served it: tokens and dollars, or null for anything pi-ai cannot read
 * to its end or a `done` with no usage. A served model the catalog does not price (a
 * provider's dated snapshot of the named model, most often) is settled at the named
 * model's price when that one is concrete: named alone, not a `fallbacks` list nor a
 * router; else null. A router's call (`routed`) is priced at the served model alone, and is
 * null unless the answer names another model the catalog prices above nothing. An answer
 * that carries the vendor's own bill (pi-ai's `usage.cost.totalFromProvider`: OpenRouter's
 * reported cost) is settled at that bill alone. The cost is as read: the outcome built from it
 * (`gateway.ts` `succeeded`) is `unknown` for one no call settles at.
 */
export async function meteredUsage(catalog: Catalog, upstream: Upstream, apiKey: string,
                                   model: Model<Api>,
                                   status: number, headers: Headers,
                                   body: ReadableStream<Uint8Array>,
                                   { fallbacks, routed }: Pricing = UNROUTED):
    Promise<Metered | null> {
  let handed = false;
  const replay: FetchFunction = async () => {
    if (handed) {
      throw new Error("the answer is replayed once");
    }
    handed = true;
    return new Response(body, { status, headers });
  };
  let events: AssistantMessageEvent[];
  try {
    events = await run(catalog, upstream, apiKey, model, replay, model.maxTokens);
  } catch {
    return null;
  }
  const last = events.at(-1);
  if (last === undefined || last.type !== "done" || !handed) {
    return null;
  }
  const usage = last.message.usage;
  if (!Number.isSafeInteger(usage.totalTokens) || usage.totalTokens <= 0) {
    return null;  // no usage reported: what it cost is unknown
  }
  const served = last.message.responseModel;
  // The vendor's own bill when pi-ai read one (`totalFromProvider`), else pi-ai's price of
  // the named model, with everything it prices beyond the token rates (a service tier's
  // multiplier among them), by which a dearer served model is scaled the same.
  const named = usage.cost.total;
  const base = costOn(model, usage);
  const ratio = base > 0 ? named / base : 1;
  const other = typeof served === "string" && served !== "" && served !== model.id;
  // The served model on the named one's API (`meteredRecord` gave it that API's base).
  const record = other ? meteredRecord(catalog, upstream,
                                       { api: model.api, base_url: model.baseUrl }, served)
    : null;
  const priced = record === null ? null : costOn(record, usage) * ratio;
  let cost = named;
  if (usage.cost.totalFromProvider === true) {
    // The bill is for whatever served the call, a router's route or a fallback among them:
    // no catalog price is put over it.
  } else if (routed) {
    if (priced === null || !(priced > 0)) {
      return null;  // no word of a priced model it routed to
    }
    cost = priced;
  } else if (priced !== null) {
    cost = Math.max(named, priced);
  } else if (other && (fallbacks || !snapshotOf(served, model.id))) {
    // A fallback list, or an id that is not the named one's dated or versioned snapshot,
    // served something the catalog does not price. Else the named model's own snapshot: the
    // named model's price.
    return null;
  }
  return Object.freeze({ tokens: usage.totalTokens, cost, ...(other ? { served } : {}) });
}
