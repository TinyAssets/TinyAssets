/**
 * The one table of the model APIs the gateway runs, keyed by pi-ai's API id (`APIS`): each
 * row says whether a declared endpoint may speak it, and what a
 * metered sandbox call must look like: no provider is named here and no code branches on
 * one. `meter.ts` holds every rule against pi-ai's own call,
 * learned with no network, so the data cannot drift from what pi-ai sends:
 *
 * - `outputs`: every body field the API reads as the output-token cap. The one pi-ai sets
 *   must be among them (else the call is not metered), and the gateway clamps each one the
 *   request carries, so no alias escapes the reservation.
 * - `counts`: a field that multiplies the output (several choices or candidates); a call
 *   asking for more than one is refused `egress_multiple_choices`.
 * - `usage`: the fields that make a streamed answer report its usage, set when the call
 *   streams (`stream`, the body's own flag; none for an API whose path streams). pi-ai's own
 *   streaming call must carry each, at the same value.
 * - `fallbacks`: where a request lists other models that may serve it (a fallback list),
 *   so its answer's served model is the only word of what it cost.
 * - `tools` and `paid`: what a client-side tool looks like (its list, and its kind field's
 *   allowed values, or the keys a tool entry may hold), and the top-level fields that enable
 *   a server-side tool the provider bills beyond tokens. A call enabling one, which pi-ai's
 *   price does not cover, is refused `egress_unmetered_tool`.
 * - `model`: the top-level body key the call names its model in (pi-ai's own call must name
 *   it there), or null when the path names it. The gateway reads it from its one parse of
 *   the body and asks the owner's object to reserve the call for that model (`reserve`).
 * - `tier`: a top-level option that multiplies the price and that pi-ai prices from the
 *   answer (so the settle is right): the call is reserved at its value's multiplier, the
 *   highest pi-ai can apply for it, and a value not listed is refused. Absent, the provider
 *   applies the account's own default, which may be dear: the call is reserved at `absent`,
 *   the dearest value the API allows (the settle still charges what pi-ai prices).
 * - `unpriced`: options that change the price beyond tokens and that pi-ai does not price
 *   (a premium speed or geography, another tier, a non-text output): refused
 *   `egress_unpriced_option` unless absent or each value among `allowed`. One whose
 *   absence leaves the price to the account's own default, which pi-ai cannot price, has
 *   `default_when_absent`: on the provider whose page says so (keyed as a free call is, so
 *   another source of the API, whose absence is its standard, is sent as asked), the gateway
 *   sets that value (one pi-ai prices) when the call leaves it out, which changes only how
 *   the provider serves the call, never its price.
 * - `served`: where an answer reports the tier it was served at (an SSE event's JSON, at
 *   any of `paths`), and the values pi-ai prices: an answer served at any other settles
 *   `unknown`, keeping its whole charge; one that reports none settles at `absent` times
 *   pi-ai's price, where the account's own default may be dear.
 * - `headers` and `betas`: the request headers a call may carry beyond HTTP's own
 *   (`egress-scope.ts` `BASE_HEADERS`), each name with the values it may take, each one an
 *   engine's or pi-ai's own: `headers` on every call, `betas` (a provider's beta) on a free
 *   call only, since a beta can widen a call past what it was reserved for (a longer
 *   context). Any other header is dropped (`egressHeaders`): a header can change what a call
 *   does or bills, as a query parameter can (Google's `X-Goog-FieldMask`, OpenAI's
 *   `OpenAI-Project`), and engines send dozens of their own that no provider needs.
 * - `free`: calls beyond a read (`GET`, `HEAD`) that a provider does not bill, each keyed
 *   by that provider (pi-ai's id) as well as the API, so a citation covers its own
 *   provider's endpoint and no other source that speaks the same API, each with the
 *   provider's page that says so and the day it was read (a token count): forwarded
 *   unmetered, as a read is, but only on an endpoint the source seals. A call the API's
 *   page does not say is free is never here, so it is refused `unmetered`. Gemini's
 *   `countTokens` is not here: its page (ai.google.dev) could not be read when this list
 *   was made, so no page says it is free.
 * - `query`: the query parameters a call may carry, each name with the values it may take,
 *   each one an engine's or pi-ai's own, cited where it is sent. Any other is refused
 *   `endpoint_refused` (`egress-scope.ts` `egressTarget`): a parameter can change what a
 *   call does past what its endpoint was sealed for. A credential parameter is stripped.
 *
 * Every key the rules read is read under its one spelling, so a body that spells one another
 * way is refused `egress_aliased_key` (`aliased`): ProtoJSON parsers take
 * `generation_config.max_output_tokens` as `generationConfig.maxOutputTokens` ("Parsers
 * accept both the lowerCamelCase name ... and the original proto field name"), and Go's
 * `encoding/json` v1 matches a key case-blind, so an unread spelling the gateway forwards
 * could set a cap it never clamped. Go folds Unicode case as well (U+017F, `ſ`, is `s`), and
 * every provider's schema is ASCII, so a key past ASCII at a level the rules read is refused
 * too; so is a body's `model` where the path names the model. Derived, not invented: the
 * gateway sends its own parse, so an alias is the one way a body could say what the rules did
 * not read.
 */
import { valueAtPath } from "./checks.ts";

/** A call the provider does not bill, with the page that says so (`free`). */
export interface FreeCall {
  /** The pi-ai provider whose page says the call is free. */
  readonly provider: string;
  readonly method: string;
  /** The path, from the base URL's origin, exactly. */
  readonly path: string;
  /** The provider's page that says the call is free, and the day it was read. */
  readonly cite: string;
  readonly read: string;
  /** What the page says, quoted. */
  readonly says: string;
}

/**
 * The value an option is set to when a call leaves it out, on the one provider whose page
 * says its absence is the account's own default (`default_when_absent`).
 */
export interface AbsentDefault {
  /** The pi-ai provider whose page says so. */
  readonly provider: string;
  readonly value: string;
  /** The provider's page, the day it was read, and what it says, quoted. */
  readonly cite: string;
  readonly read: string;
  readonly says: string;
}

export interface ApiRules {
  readonly outputs: readonly (readonly string[])[];
  readonly counts: readonly (readonly string[])[];
  readonly stream: readonly string[] | null;
  readonly usage: readonly (readonly [readonly string[], unknown])[];
  readonly tools: {
    readonly list: readonly string[];
    /** The field naming a tool's kind, and the kinds a client runs (null: no kind field). */
    readonly kind?: { readonly field: string; readonly allowed: readonly (string | null)[] };
    /** The only keys a tool entry may hold. */
    readonly keys?: readonly string[];
  };
  readonly paid: readonly (readonly string[])[];
  /** The fields a request lists fallback models in, any one of which may serve it. */
  readonly fallbacks: readonly (readonly string[])[];
  readonly model: string | null;
  readonly tier: { readonly key: string;
                   readonly multipliers: Readonly<Record<string, number>>;
                   readonly absent: number } | null;
  readonly unpriced: readonly { readonly path: readonly string[];
                                readonly allowed: readonly string[];
                                readonly default_when_absent?: AbsentDefault }[];
  readonly served: { readonly paths: readonly (readonly string[])[];
                     readonly priced: readonly string[];
                     /** The multiplier an answer that reports no tier settles at. */
                     readonly absent?: number;
                     /**
                      * The event types (each event's JSON `type`) whose tier is the served
                      * one, as pi-ai reads it; every event when absent.
                      */
                     readonly events?: readonly string[] } | null;
  /** The headers a call may carry, by lower-case name: the values each may take. */
  readonly headers: Readonly<Record<string, RegExp>>;
  /** The beta headers a free call may carry, by lower-case name: the values each may take. */
  readonly betas: Readonly<Record<string, RegExp>>;
  /** Calls the provider does not bill, each on its cited page: forwarded unmetered. */
  readonly free: readonly FreeCall[];
  /** The query parameters a call may carry, by name: the values each may take. */
  readonly query: Readonly<Record<string, RegExp>>;
}

const COMPLETIONS: ApiRules = Object.freeze({
  outputs: Object.freeze([Object.freeze(["max_tokens"]), Object.freeze(["max_completion_tokens"])]),
  counts: Object.freeze([Object.freeze(["n"])]),
  stream: Object.freeze(["stream"]),
  usage: Object.freeze([Object.freeze([Object.freeze(["stream_options", "include_usage"]), true] as const)]),
  tools: Object.freeze({ list: Object.freeze(["tools"]),
                         kind: Object.freeze({ field: "type", allowed: Object.freeze(["function"]) }) }),
  // OpenRouter's `deferred_tools` runs a tool loop of several model calls under one
  // reservation's cap (its usage counts "Upstream model calls the run made").
  paid: Object.freeze([Object.freeze(["web_search_options"]), Object.freeze(["plugins"]),
                       Object.freeze(["deferred_tools"])]),
  fallbacks: Object.freeze([Object.freeze(["models"])]),
  model: "model",
  tier: null,
  unpriced: Object.freeze([
    Object.freeze({ path: Object.freeze(["service_tier"]), allowed: Object.freeze([]) }),
    Object.freeze({ path: Object.freeze(["modalities"]), allowed: Object.freeze(["text"]) }),
    Object.freeze({ path: Object.freeze(["audio"]), allowed: Object.freeze([]) }),
  ]),
  // The tier an answer says it served at: `default` (OpenAI's) or `on_demand` (Groq's
  // name for the same standard tier) are what pi-ai prices; any other is unknown.
  served: Object.freeze({ paths: Object.freeze([Object.freeze(["service_tier"])]),
                          priced: Object.freeze(["default", "on_demand"]) }),
  headers: Object.freeze({}),
  betas: Object.freeze({}),
  free: Object.freeze([]),
  query: Object.freeze({}),
});

const RESPONSES: ApiRules = Object.freeze({
  outputs: Object.freeze([Object.freeze(["max_output_tokens"])]),
  counts: Object.freeze([]),
  stream: Object.freeze(["stream"]),
  usage: Object.freeze([]),
  tools: Object.freeze({ list: Object.freeze(["tools"]),
                         kind: Object.freeze({ field: "type",
                                               allowed: Object.freeze(["function", "custom"]) }) }),
  paid: Object.freeze([]),
  fallbacks: Object.freeze([]),
  model: "model",
  // pi-ai prices the answer's tier (twice the standard rate for priority, more for some
  // models): reserved at the most it applies; flex, half price, is reserved at standard.
  tier: Object.freeze({ key: "service_tier",
                        multipliers: Object.freeze({ default: 1, flex: 1, auto: 2.5,
                                                     priority: 2.5 }),
                        absent: 2.5 }),
  unpriced: Object.freeze([]),
  // The tier the answer was served at, which pi-ai prices; an answer naming none was
  // served at the account's own default, which may be priority: settled at the dearest.
  // Read from the terminal event alone, as pi-ai does: `response.created` echoes what was
  // asked (`auto`), not what served.
  served: Object.freeze({ paths: Object.freeze([Object.freeze(["response", "service_tier"])]),
                          priced: Object.freeze(["default", "flex", "priority"]),
                          absent: 2.5,
                          events: Object.freeze(["response.completed",
                                                 "response.incomplete"]) }),
  headers: Object.freeze({}),
  betas: Object.freeze({}),
  free: Object.freeze([]),
  // Codex lists its models as `GET /models?client_version=<major.minor.patch>`
  // (learn.chatgpt.com/codex/model-catalogs, as searched 2026-11-22).
  query: Object.freeze({ client_version: /^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$/ }),
});

const GOOGLE: ApiRules = Object.freeze({
  outputs: Object.freeze([Object.freeze(["generationConfig", "maxOutputTokens"])]),
  counts: Object.freeze([Object.freeze(["generationConfig", "candidateCount"])]),
  stream: null,
  usage: Object.freeze([]),
  tools: Object.freeze({ list: Object.freeze(["tools"]),
                         keys: Object.freeze(["functionDeclarations"]) }),
  paid: Object.freeze([]),
  fallbacks: Object.freeze([]),
  model: null,
  tier: null,
  unpriced: Object.freeze([
    Object.freeze({ path: Object.freeze(["generationConfig", "responseModalities"]),
                    allowed: Object.freeze(["TEXT", "text"]) }),
    Object.freeze({ path: Object.freeze(["generationConfig", "speechConfig"]),
                    allowed: Object.freeze([]) }),
    Object.freeze({ path: Object.freeze(["generationConfig", "imageConfig"]),
                    allowed: Object.freeze([]) }),
  ]),
  served: null,
  headers: Object.freeze({}),
  betas: Object.freeze({}),
  free: Object.freeze([]),
  // `@google/genai`, pi-ai's and Gemini CLI's client, streams as `?alt=sse`.
  query: Object.freeze({ alt: /^sse$/ }),
});

const ANTHROPIC: ApiRules = Object.freeze({
  outputs: Object.freeze([Object.freeze(["max_tokens"])]),
  counts: Object.freeze([]),
  stream: Object.freeze(["stream"]),
  usage: Object.freeze([]),
  tools: Object.freeze({ list: Object.freeze(["tools"]),
                         kind: Object.freeze({ field: "type",
                                               allowed: Object.freeze([null, "custom"]) }) }),
  // OpenRouter's Messages API takes its `plugins` (web search and others, billed beyond
  // tokens), its `deferred_tools` (a tool loop of several model calls) and its fallback lists
  // (`models`, `fallbacks`), beside Anthropic's own server-side refusal `fallbacks`
  // (openrouter.ai/docs/api/api-reference/anthropic-messages/create-a-message, read
  // 2026-11-23).
  paid: Object.freeze([Object.freeze(["mcp_servers"]), Object.freeze(["plugins"]),
                       Object.freeze(["deferred_tools"])]),
  fallbacks: Object.freeze([Object.freeze(["models"]), Object.freeze(["fallbacks"])]),
  model: "model",
  tier: null,
  unpriced: Object.freeze([
    Object.freeze({ path: Object.freeze(["speed"]), allowed: Object.freeze(["standard"]) }),
    Object.freeze({ path: Object.freeze(["inference_geo"]), allowed: Object.freeze(["global"]) }),
    // OpenRouter serves "the standard tier unless you ask for another one"
    // (openrouter.ai/docs/guides/features/service-tiers, read 2026-11-23), and does not list
    // `standard_only` among its values: it is sent as asked.
    Object.freeze({ path: Object.freeze(["service_tier"]),
                    allowed: Object.freeze(["standard_only"]),
                    default_when_absent: Object.freeze({
                      provider: "anthropic", value: "standard_only",
                      cite: "https://platform.claude.com/docs/en/api/service-tiers",
                      read: "2026-11-23",
                      says: "\"auto\" (default) - Uses the Priority Tier capacity if available, " +
                            "falling back to your other capacity if not",
                    }) }),
  ]),
  served: Object.freeze({ paths: Object.freeze([Object.freeze(["usage", "service_tier"]),
                                                Object.freeze(["message", "usage",
                                                               "service_tier"])]),
                          priced: Object.freeze(["standard"]) }),
  // The one version the SDK sends (`@anthropic-ai/sdk` 0.129.0 `client.js` `buildHeaders`),
  // the API these rules and the meter read; Claude Code's token count sends its betas.
  headers: Object.freeze({ "anthropic-version": /^2023-06-01$/ }),
  betas: Object.freeze({ "anthropic-beta": /^[A-Za-z0-9._-]+(?: *, *[A-Za-z0-9._-]+)*$/ }),
  // Claude Code counts tokens before it sends; Anthropic does not bill the count.
  free: Object.freeze([Object.freeze({
    provider: "anthropic", method: "POST", path: "/v1/messages/count_tokens",
    cite: "https://platform.claude.com/docs/en/build-with-claude/token-counting",
    read: "2026-11-02",
    says: "Token counting is free to use but subject to requests per minute rate limits",
  })]),
  // The SDK's beta client (pi-ai's, Claude Code's) sends `?beta=true`; Claude Code lists its
  // models as `GET /v1/models?limit=1000` (code.claude.com/docs/en/llm-gateway-protocol,
  // read 2026-11-22).
  query: Object.freeze({ beta: /^true$/, limit: /^[0-9]{1,4}$/ }),
});

/**
 * Mistral's chat completions: as OpenAI's, but its stream reports its usage unasked, and its
 * answer names no tier.
 */
const MISTRAL: ApiRules = Object.freeze({ ...COMPLETIONS, usage: Object.freeze([]), served: null });

/** What the gateway holds of one pi-ai API it runs. */
interface ApiRow {
  /**
   * Whether a declared endpoint (`custom`, with its own models) may speak it: the gateway
   * holds pi-ai's lazy adapter for each such API (`gateway/src/catalog.ts` `DECLARED`, keyed
   * by `DeclaredApi`, so the two cannot differ).
   */
  readonly declared: boolean;
  readonly rules: ApiRules;
}

/**
 * The pi-ai APIs the gateway runs, by API id: those a sandbox call can be metered on,
 * since egress is the one model path and an API with no rules could be sealed but never
 * used. Each is one some source record speaks, and a credential is sealed only for an API
 * with a row (`egress-scope.ts` `upstream`). Each adapter sends every request through the
 * `fetch` it is handed (the gateway's meter test learns each API-key source's call with the
 * global `fetch` refusing), and an API gets a row only once its adapter does. Every other
 * API is refused as `invalid_source`: Bedrock signs with a Node HTTP handler outside
 * `fetch`, and `openai-codex-responses` is the legacy ChatGPT backend (Sign in with ChatGPT
 * reaches only `POST /v1/responses`, through `openai-responses`), with a WebSocket transport
 * and per-session caches kept in module state.
 */
const APIS = Object.freeze({
  "anthropic-messages": Object.freeze({ declared: true, rules: ANTHROPIC }),
  "openai-completions": Object.freeze({ declared: true, rules: COMPLETIONS }),
  "mistral-conversations": Object.freeze({ declared: false, rules: MISTRAL }),
  "openai-responses": Object.freeze({ declared: true, rules: RESPONSES }),
  "google-generative-ai": Object.freeze({ declared: true, rules: GOOGLE }),
}) satisfies Readonly<Record<string, ApiRow>>;

/** An API a declared endpoint may speak (`ApiRow.declared`). */
export type DeclaredApi = {
  [Api in keyof typeof APIS]: (typeof APIS)[Api]["declared"] extends true ? Api : never;
}[keyof typeof APIS];

/** Every API the gateway runs: the ids the table is keyed by. */
export function supportedApis(): readonly string[] {
  return Object.keys(APIS);
}

/** The API's row, or null: the gateway does not run it, and no credential is sealed for it. */
function row(api: string): ApiRow | null {
  return Object.hasOwn(APIS, api) ? APIS[api as keyof typeof APIS] : null;
}

/** The API's rules, or null: the gateway does not run it, so a call on it is never metered. */
export function apiRules(api: string): ApiRules | null {
  return row(api)?.rules ?? null;
}

/** Whether a declared endpoint may speak `api` (`ApiRow.declared`). */
export function declaredApi(api: string): api is DeclaredApi {
  return row(api)?.declared === true;
}

/** The methods that read and carry no body: a sealed endpoint's reads (a model list). */
export const READS: readonly string[] = Object.freeze(["GET", "HEAD"]);

/**
 * Whether a call is one its provider does not bill (`free`), the one rule the owner's
 * object admits by and the gateway forwards by: a read (`READS`), which carries no model
 * use, or a call whose `provider`, `method` and `path` (its target's, `egressTarget`) are
 * exactly a listed call's (a token count).
 */
export function freeCall(rules: ApiRules | null, provider: string, method: string,
                         path: string): boolean {
  if (READS.includes(method)) {
    return true;
  }
  return rules !== null && rules.free.some((call) => call.provider === provider
    && call.method === method && call.path === path);
}

/** Whether the request asks for more than one choice. */
export function manyChoices(rules: ApiRules, body: unknown): boolean {
  return rules.counts.some((path) => {
    const count = valueAtPath(body, path);
    return count !== undefined && count !== null && count !== 1;
  });
}

/** Whether the request enables a server-side tool the provider bills beyond tokens. */
export function paidTool(rules: ApiRules, body: unknown): boolean {
  if (rules.paid.some((path) => valueAtPath(body, path) !== undefined)) {
    return true;
  }
  const tools = valueAtPath(body, rules.tools.list);
  if (tools === undefined || tools === null) {
    return false;
  }
  if (!Array.isArray(tools)) {
    return true;
  }
  return tools.some((tool) => {
    if (typeof tool !== "object" || tool === null || Array.isArray(tool)) {
      return true;
    }
    const { kind, keys } = rules.tools;
    if (keys !== undefined && Object.keys(tool).some((key) => !keys.includes(key))) {
      return true;
    }
    if (kind !== undefined) {
      const value = (tool as Record<string, unknown>)[kind.field];
      return !kind.allowed.includes(value === undefined ? null : value as string);
    }
    return false;
  });
}

/**
 * The models the request lists as fallbacks, any of which may serve it, in the order listed
 * (none: `[]`); or null for a list it cannot read. Each fallback path holds a list or null
 * (none), and each entry is a model's id, or an object holding only `model`, its id
 * (OpenRouter's Messages API, whose entries take no per-attempt overrides): an entry with
 * other keys could carry what the reservation does not bound, such as its own output cap.
 */
export function fallbackModels(rules: ApiRules, body: unknown): readonly string[] | null {
  const models: string[] = [];
  for (const path of rules.fallbacks) {
    const listed = valueAtPath(body, path);
    if (listed === undefined || listed === null) {
      continue;
    }
    if (!Array.isArray(listed)) {
      return null;
    }
    for (const entry of listed) {
      const id = entryModel(entry);
      if (typeof id !== "string") {
        return null;
      }
      models.push(id);
    }
  }
  return models;
}

/** A fallback entry's model id: the entry itself, or an object's only key, `model`. */
function entryModel(entry: unknown): unknown {
  return typeof entry === "object" && entry !== null && !Array.isArray(entry)
    && Object.keys(entry).length === 1 ? (entry as { model?: unknown }).model : entry;
}

/**
 * `body`, whose fallbacks `fallbackModels` read, listing only those `held` names, in place:
 * each fallback path's entries the others dropped, and a path left with none removed, so the
 * body is then one that lists none there.
 */
export function listingHeld(rules: ApiRules, body: Record<string, unknown>,
                            held: readonly string[]): Record<string, unknown> {
  for (const path of rules.fallbacks) {
    const listed = valueAtPath(body, path);
    if (!Array.isArray(listed)) {
      continue;
    }
    const kept = listed.filter((entry) => held.includes(entryModel(entry) as string));
    const at = valueAtPath(body, path.slice(0, -1)) as Record<string, unknown>;
    if (kept.length === 0) {
      delete at[path.at(-1)!];
    } else {
      at[path.at(-1)!] = kept;
    }
  }
  return body;
}

/**
 * Whether the request sets an option the provider prices beyond tokens that pi-ai does not
 * price: a value, or an element of a list, outside the option's `allowed`.
 */
export function unpricedOption(rules: ApiRules, body: unknown): boolean {
  return rules.unpriced.some(({ path, allowed }) => {
    const value = valueAtPath(body, path);
    if (value === undefined) {
      return false;
    }
    const values = Array.isArray(value) ? value : [value];
    return values.some((item) => typeof item !== "string" || !allowed.includes(item));
  });
}

/** A key with any character past ASCII. */
const NOT_ASCII = /[^\x00-\x7f]/;

/** A key as a spelling-blind parser matches it: ASCII case and snake/camel folded together. */
function folded(key: string): string {
  return key.replace(/_/g, "").toLowerCase();
}

/** Every body path the rules read, the call's own (`model`, `tier`) among them. */
function readPaths(rules: ApiRules): (readonly string[])[] {
  return [...rules.outputs, ...rules.counts, ...(rules.stream === null ? [] : [rules.stream]),
          ...rules.usage.map(([path]) => path), rules.tools.list, ...rules.paid,
          ...rules.fallbacks, ...(rules.model === null ? [] : [[rules.model]]),
          ...(rules.tier === null ? [] : [[rules.tier.key]]),
          ...rules.unpriced.map(({ path }) => path)];
}

/**
 * Whether the body spells a key the rules read another way (see the header): at each level a
 * read path passes through, and in each tool entry, a key that is not a read key but folds
 * to one (`folded`), or any key that is not ASCII (every provider's schema is ASCII, and a
 * parser that folds Unicode case reads `max_tokenſ`, U+017F, as `max_tokens`); and, for an
 * API whose path names the model, a body key that names one, in any spelling (a transcoder
 * that binds the path's field may read the body's).
 */
export function aliased(rules: ApiRules, body: unknown): boolean {
  if (rules.model === null && typeof body === "object" && body !== null && !Array.isArray(body)
      && Object.keys(body).some((key) => NOT_ASCII.test(key) || folded(key) === "model")) {
    return true;
  }
  const levels = new Map<string, { at: readonly string[]; names: Set<string> }>();
  for (const path of readPaths(rules)) {
    for (let depth = 0; depth < path.length; depth++) {
      const at = path.slice(0, depth);
      const level = levels.get(at.join("\0")) ?? { at, names: new Set<string>() };
      level.names.add(path[depth]!);
      levels.set(at.join("\0"), level);
    }
  }
  const spelledOtherwise = (value: unknown, names: ReadonlySet<string>) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return false;
    }
    const read = new Set([...names].map(folded));
    return Object.keys(value).some((key) => NOT_ASCII.test(key)
      || (!names.has(key) && read.has(folded(key))));
  };
  if ([...levels.values()].some(({ at, names }) =>
    spelledOtherwise(valueAtPath(body, at), names))) {
    return true;
  }
  const kind = rules.tools.kind;
  const tools = valueAtPath(body, rules.tools.list);
  return kind !== undefined && Array.isArray(tools)
    && tools.some((tool) => spelledOtherwise(tool, new Set([kind.field])));
}

/**
 * The multiplier the call's tier (`value`, its tier option's value; null when absent)
 * is reserved at: the tier's `absent` (the dearest the API allows) when absent, 1 when the
 * API has no priced tier (its `unpriced` rules hold the key), null for a value not listed
 * (refused).
 */
export function tierMultiplier(rules: ApiRules, value: string | null): number | null {
  if (rules.tier === null) {
    return 1;
  }
  if (value === null) {
    return rules.tier.absent;
  }
  return Object.hasOwn(rules.tier.multipliers, value) ? rules.tier.multipliers[value]! : null;
}

/**
 * What the answer's stream reports of the tier it was served at, read from each SSE
 * event's data (its `data:` lines joined, as the SSE specification decodes them: lines
 * ended by CR, LF or CRLF, one leading space after the colon dropped, an event dispatched
 * at a blank line) at the rules' `served` paths: `priced`, whether every tier reported is
 * one pi-ai prices, and `seen`, whether any was. An API with no such rule: priced, seen.
 */
export async function servedPriced(rules: ApiRules, body: ReadableStream<Uint8Array>):
    Promise<{ readonly priced: boolean; readonly seen: boolean }> {
  const served = rules.served;
  if (served === null) {
    await body.cancel();
    return { priced: true, seen: true };
  }
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let pending = "";
  let data: string[] = [];
  let priced = true;
  let seen = false;
  const dispatch = () => {
    if (data.length === 0) {
      return;
    }
    const text = data.join("\n");
    data = [];
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      return;  // not JSON (`[DONE]`): no tier in it
    }
    if (served.events !== undefined
        && !served.events.includes(valueAtPath(event, ["type"]) as string)) {
      return;  // not an event the served tier is read from
    }
    for (const path of served.paths) {
      const tier = valueAtPath(event, path);
      if (tier !== undefined) {
        seen = true;
        if (typeof tier !== "string" || !served.priced.includes(tier)) {
          priced = false;
        }
      }
    }
  };
  const line = (text: string) => {
    if (text === "") {
      dispatch();
      return;
    }
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    if (field === "data") {
      const value = colon === -1 ? "" : text.slice(colon + 1);
      data.push(value.startsWith(" ") ? value.slice(1) : value);
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
    // A line ends at CRLF, LF or CR; a CR at the chunk's end may be a CRLF's first half.
    const lines = pending.split(/\r\n|\n|\r(?!$)/);
    pending = done ? "" : lines.pop()!;
    if (done && lines.at(-1)?.endsWith("\r")) {
      lines[lines.length - 1] = lines.at(-1)!.slice(0, -1);
    }
    for (const text of lines) {
      line(text);
    }
    if (done) {
      dispatch();  // an event the stream ended without its blank line: read, to fail closed
      return { priced, seen };
    }
  }
}
