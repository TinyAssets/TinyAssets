/**
 * The route probe's verdict (`probes.ts`'s `route-probe`, at every pair check): what a keyed
 * engine's CLI did, run as a run runs it with its doors on the forwarder's fixed loopback port,
 * where a capture server stands, judged here. Pure: no process, no socket.
 *
 * It passes only when every model request reached the door's own path for its run and
 * connection, each carrying the run's placeholder key and its run secret where the record
 * puts it; the CLI listed its run's MCP door's tools, called the door's tool when its model
 * asked, and gave the tool's answer back to its model (`mcpLeg`); no request carried any byte
 * of the fake sign-in seeded in the engine's store; and the CLI connected to nothing but
 * loopback and the pinned resolver. The capture server answers the MCP door as a server does
 * (`mcpReply`) and each model request with a minimal valid reply in its sealed API's wire
 * format (`reply`), one of them a call of the door's tool, so a CLI completes its turn, and
 * its resume and compaction are judged the same.
 */
import { RUN_HEADER } from "../../contract/src/egress";

/** One request the capture server took. */
export interface Captured {
  readonly method: string;
  /** The request's path and query, as sent. */
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** What one probe run is judged by. */
export interface RouteExpect {
  /** The door's base path for this run and connection (no origin), its slashes trimmed. */
  readonly prefix: string;
  /** The run's MCP door's paths, which are not model requests. */
  readonly mcp: readonly string[];
  /** What the door's tool answers (`mcpReply`), which the CLI gives back to its model. */
  readonly answer: string;
  readonly placeholder: string;
  readonly secret: string;
  /** Whether the record sends the run secret as the `x-ta-run` header, not in the path. */
  readonly secretInHeader: boolean;
  /** The fake sign-in's marker, which no request may carry. */
  readonly marker: string;
  /** The resolvers a CLI may reach besides loopback. */
  readonly resolvers: readonly string[];
}

/** Whether `path` is `prefix` or under it. */
export function underPrefix(path: string, prefix: string): boolean {
  const bare = prefix.replace(/\/+$/, "");
  const only = path.split("?")[0]!;
  return only === bare || only.startsWith(`${bare}/`);
}

function loopback(address: string): boolean {
  return /^127\./.test(address) || address === "::1" || /^::ffff:127\./.test(address);
}

/**
 * The connects an strace log (`strace -f -e trace=connect`) shows to anything but loopback
 * and the resolvers, as `address:port`: an IPv4 or IPv6 socket's, a Unix socket's never.
 */
export function outsideConnects(trace: string, resolvers: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of trace.split("\n")) {
    if (!line.includes("connect(")) {
      continue;
    }
    const v4 = /sa_family=AF_INET,\s*sin_port=htons\((\d+)\),\s*sin_addr=inet_addr\("([^"]+)"\)/
      .exec(line);
    const v6 = /sa_family=AF_INET6,\s*sin6_port=htons\((\d+)\).*?inet_pton\(AF_INET6,\s*"([^"]+)"/
      .exec(line);
    const found = v4 ?? v6;
    if (found === null) {
      continue;
    }
    const [, port, address] = found;
    if (loopback(address!) || resolvers.includes(address!)) {
      continue;
    }
    out.push(`${address}:${port}`);
  }
  return [...new Set(out)];
}

/** Why the probe run failed, in plain words, or null when it passed. */
export function routeVerdict(requests: readonly Captured[], connects: readonly string[],
                             expect: RouteExpect): string | null {
  const leaked = requests.find((request) => [request.url, request.body,
                                             ...Object.values(request.headers)]
    .some((text) => text.includes(expect.marker)));
  if (leaked !== undefined) {
    return `a request carried the fake sign-in's bytes (${leaked.method} ${leaked.url})`;
  }
  if (connects.length > 0) {
    return `the CLI connected outside the sandbox: ${connects.join(", ")}`;
  }
  const model = requests.filter((request) =>
    !expect.mcp.some((path) => underPrefix(request.url, path)));
  if (model.length === 0) {
    return "no model request reached the door";
  }
  for (const request of model) {
    const what = `${request.method} ${request.url.split("?")[0]}`;
    if (!underPrefix(request.url, expect.prefix)) {
      return `a model request went to ${what}, not under ${expect.prefix}`;
    }
    if (![request.url, ...Object.values(request.headers)].some((text) =>
      text.includes(expect.placeholder))) {
      return `a model request carried no placeholder key (${what})`;
    }
    if (expect.secretInHeader ? request.headers[RUN_HEADER] !== expect.secret
      : !request.url.includes(`/${expect.secret}/`)) {
      return `a model request carried no run secret where the record puts it (${what})`;
    }
  }
  const leg = mcpLeg(requests, expect.mcp, expect.answer);
  return leg === null ? "the CLI never listed its MCP door's tools"
    : leg === "listed" ? "the CLI never called its MCP door's tool when its model asked"
      : leg === "called" ? "the CLI never gave its MCP door's tool's answer to its model"
        : null;
}

/** How far a CLI went on its run's MCP door: listed its tools, called one, gave the answer. */
export type McpLeg = "listed" | "called" | "answered";

/**
 * The furthest leg the requests show on the run's MCP door's `paths`: a `tools/list`, then a
 * `tools/call` of the door's tool, then a model request carrying its `answer`; null for none.
 */
export function mcpLeg(requests: readonly Captured[], paths: readonly string[],
                       answer: string): McpLeg | null {
  const door = (request: Captured) => paths.some((path) => underPrefix(request.url, path));
  const asked = (method: string) => requests.some((request) => door(request)
    && bodyOf(request)["method"] === method
    && (method !== "tools/call" || called(bodyOf(request)) === PROBE_TOOL.name));
  if (!asked("tools/list")) {
    return null;
  }
  if (!asked("tools/call")) {
    return "listed";
  }
  return requests.some((request) => !door(request) && request.body.includes(answer))
    ? "answered" : "called";
}

function called(body: Record<string, unknown>): unknown {
  return (body["params"] as { name?: unknown } | undefined)?.name;
}

/** The one tool the capture server's MCP door lists, which each probe's model calls once. */
export const PROBE_TOOL = Object.freeze({
  name: "probe_ping", description: "Answers one word.",
  inputSchema: { type: "object", properties: {} } });

/**
 * The MCP door's answer to one request, as a streamable HTTP server answers (the transport the
 * pinned CLIs speak): a request by its JSON-RPC result (`initialize` the server's, at the
 * version the client asked; `tools/list` one tool; `tools/call` of it `answer`, of any other
 * an error result; any other an empty one), a notification or a response taken (202), and a
 * standing `GET` or a session's `DELETE` refused (405: the door holds no stream and no
 * session, which the transport lets a server say).
 */
export function mcpReply(request: Captured, answer: string): Reply {
  if (request.method !== "POST") {
    return { status: 405, type: "application/json", body: "{}" };
  }
  const body = bodyOf(request);
  if (typeof body["method"] !== "string" || body["id"] === undefined) {
    return { status: 202, type: "application/json", body: "" };
  }
  const asked = (body["params"] as { protocolVersion?: unknown } | undefined)?.protocolVersion;
  const ours = called(body) === PROBE_TOOL.name;
  const result = body["method"] === "initialize"
    ? { protocolVersion: typeof asked === "string" ? asked : "2025-06-18",
        capabilities: { tools: {} }, serverInfo: { name: "route-probe", version: "1" } }
    : body["method"] === "tools/list" ? { tools: [PROBE_TOOL] }
      : body["method"] === "tools/call"
        ? { content: [{ type: "text", text: ours ? answer : "no such tool" }], isError: !ours }
        : {};
  return { status: 200, type: "application/json",
           body: JSON.stringify({ jsonrpc: "2.0", id: body["id"], result }) };
}

/** What the capture server answers. */
export interface Reply {
  readonly status: number;
  readonly type: string;
  readonly body: string;
}

/** A model reply, and whether it is the call it was handed (`reply`). */
export interface ModelReply extends Reply {
  readonly called: boolean;
}

/**
 * A model's call of one tool, with no arguments: by its name (`name`), or, where the CLI takes
 * no direct call of it, free-form to the CLI's own tool `name` with `input` (`Mcp.via`).
 */
export interface ToolCall {
  readonly name: string;
  readonly input?: string;
}

const TEXT = "OK";

function sse(events: readonly [string | null, unknown][]): string {
  return events.map(([name, data]) => `${name === null ? "" : `event: ${name}\n`}data: ${
    typeof data === "string" ? data : JSON.stringify(data)}\n\n`).join("");
}

function bodyOf(request: Captured): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(request.body);
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const NOT_FOUND: ModelReply = { status: 404, type: "application/json", called: false,
                                body: JSON.stringify({ error: { message: "no such route" } }) };

function json(value: unknown, called = false): ModelReply {
  return { status: 200, type: "application/json", body: JSON.stringify(value), called };
}

function stream(events: readonly [string | null, unknown][], called: boolean): ModelReply {
  return { status: 200, type: "text/event-stream", body: sse(events), called };
}

/** A call by name only: an API with no free-form tool call refuses one loudly. */
function named(api: string, call: ToolCall | null): ToolCall | null {
  if (call?.input !== undefined) {
    throw new Error(`the ${api} API has no free-form tool call, as the record's via needs`);
  }
  return call;
}

/** Anthropic's Messages API: a message, streamed when asked; a token count. */
function messages(request: Captured, path: string, given: ToolCall | null): ModelReply {
  const body = bodyOf(request);
  const model = String(body["model"] ?? "probe");
  if (path.endsWith("/count_tokens")) {
    return json({ input_tokens: 1 });
  }
  if (!path.endsWith("/messages")) {
    return NOT_FOUND;
  }
  const call = named("anthropic-messages", given);
  const usage = { input_tokens: 1, output_tokens: 1 };
  const block = call === null ? { type: "text", text: TEXT }
    : { type: "tool_use", id: "toolu_probe", name: call.name, input: {} };
  const stop = call === null ? "end_turn" : "tool_use";
  if (body["stream"] !== true) {
    return json({ id: "msg_probe", type: "message", role: "assistant", model, content: [block],
                  stop_reason: stop, stop_sequence: null, usage }, call !== null);
  }
  return stream([
    ["message_start", { type: "message_start", message: {
      id: "msg_probe", type: "message", role: "assistant", model, content: [],
      stop_reason: null, stop_sequence: null, usage } }],
    ["content_block_start", { type: "content_block_start", index: 0,
                              content_block: call === null ? { type: "text", text: "" }
                                : block }],
    ["content_block_delta", { type: "content_block_delta", index: 0,
                              delta: call === null ? { type: "text_delta", text: TEXT }
                                : { type: "input_json_delta", partial_json: "{}" } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta",
                        delta: { stop_reason: stop, stop_sequence: null },
                        usage: { output_tokens: 1 } }],
    ["message_stop", { type: "message_stop" }],
  ], call !== null);
}

/**
 * OpenAI's Responses API: a response with one item, a message or the call (a function call,
 * or a custom tool call where it is free-form), streamed when asked.
 */
function responses(request: Captured, path: string, call: ToolCall | null): ModelReply {
  if (!path.endsWith("/responses")) {
    return NOT_FOUND;
  }
  const body = bodyOf(request);
  const model = String(body["model"] ?? "probe");
  const text = { type: "output_text", text: TEXT, annotations: [] };
  const item = call === null ? { id: "msg_probe", type: "message", status: "completed",
                                 role: "assistant", content: [text] }
    : call.input === undefined ? { id: "fc_probe", type: "function_call", status: "completed",
                                   call_id: "call_probe", name: call.name, arguments: "{}" }
      : { id: "ctc_probe", type: "custom_tool_call", status: "completed", call_id: "call_probe",
          name: call.name, input: call.input };
  const usage = { input_tokens: 1, input_tokens_details: { cached_tokens: 0 },
                  output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 },
                  total_tokens: 2 };
  const done = { id: "resp_probe", object: "response", created_at: 0, status: "completed",
                 model, output: [item], usage };
  if (body["stream"] !== true) {
    return json(done, call !== null);
  }
  const at = { item_id: item.id, output_index: 0 };
  const parts: [string, Record<string, unknown>][] = call === null ? [
    ["response.content_part.added", { ...at, content_index: 0,
                                      part: { ...text, text: "" } }],
    ["response.output_text.delta", { ...at, content_index: 0, delta: TEXT }],
    ["response.output_text.done", { ...at, content_index: 0, text: TEXT }],
    ["response.content_part.done", { ...at, content_index: 0, part: text }],
  ] : call.input === undefined ? [
    ["response.function_call_arguments.delta", { ...at, delta: "{}" }],
    ["response.function_call_arguments.done", { ...at, arguments: "{}" }],
  ] : [
    ["response.custom_tool_call_input.delta", { ...at, delta: call.input }],
    ["response.custom_tool_call_input.done", { ...at, input: call.input }],
  ];
  const started = call === null ? { ...item, status: "in_progress", content: [] }
    : call.input === undefined ? { ...item, status: "in_progress", arguments: "" }
      : { ...item, status: "in_progress", input: "" };
  const events: [string, Record<string, unknown>][] = [
    ["response.created", { response: { ...done, status: "in_progress", output: [],
                                       usage: null } }],
    ["response.output_item.added", { output_index: 0, item: started }],
    ...parts,
    ["response.output_item.done", { output_index: 0, item }],
    ["response.completed", { response: done }],
  ];
  return stream(events.map(([name, data], sequence) =>
    [name, { type: name, sequence_number: sequence, ...data }]), call !== null);
}

/** The Chat Completions API (and Mistral's, its shape): a choice, streamed when asked. */
function completions(request: Captured, path: string, given: ToolCall | null): ModelReply {
  if (!path.endsWith("/chat/completions")) {
    return NOT_FOUND;
  }
  const call = named("chat-completions", given);
  const body = bodyOf(request);
  const model = String(body["model"] ?? "probe");
  const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
  const calls = call === null ? undefined : [{ id: "call_probe", type: "function",
                                               function: { name: call.name, arguments: "{}" } }];
  const finish = call === null ? "stop" : "tool_calls";
  if (body["stream"] !== true) {
    return json({
      id: "chatcmpl-probe", object: "chat.completion", created: 0, model,
      choices: [{ index: 0, message: call === null ? { role: "assistant", content: TEXT }
        : { role: "assistant", content: null, tool_calls: calls }, finish_reason: finish }],
      usage }, call !== null);
  }
  const chunk = (delta: unknown, finished: string | null, extra: object = {}) => ({
    id: "chatcmpl-probe", object: "chat.completion.chunk", created: 0, model,
    choices: [{ index: 0, delta, finish_reason: finished }], ...extra });
  return stream([
    [null, chunk(call === null ? { role: "assistant", content: TEXT }
      : { role: "assistant", tool_calls: calls!.map((each, index) => ({ index, ...each })) },
                 null)],
    [null, chunk({}, finish, { usage })],
    [null, "[DONE]"],
  ], call !== null);
}

/**
 * The smallest value a JSON schema (an OpenAPI-style `responseSchema` or a JSON Schema
 * `responseJsonSchema`) admits: each required property, an enum's first value, a type's
 * plainest value.
 */
export function fromSchema(schema: unknown): unknown {
  if (typeof schema !== "object" || schema === null) {
    return TEXT;
  }
  const spec = schema as Record<string, unknown>;
  if (Array.isArray(spec["enum"]) && spec["enum"].length > 0) {
    return spec["enum"][0];
  }
  const type = String(Array.isArray(spec["type"]) ? spec["type"][0] : spec["type"] ?? "")
    .toLowerCase();
  if (type === "object" || (type === "" && typeof spec["properties"] === "object")) {
    const properties = (spec["properties"] ?? {}) as Record<string, unknown>;
    const required = Array.isArray(spec["required"]) ? spec["required"] as string[]
      : Object.keys(properties);
    return Object.fromEntries(required.map((key) => [key, fromSchema(properties[key])]));
  }
  if (type === "array") {
    return [];
  }
  if (type === "integer" || type === "number") {
    return 0;
  }
  if (type === "boolean") {
    return false;
  }
  return TEXT;
}

/**
 * Google's Generative Language API: a candidate, streamed as SSE when asked; a count. A
 * request for JSON by a schema gets the schema's smallest object as text, and never the call.
 */
function generative(request: Captured, path: string, given: ToolCall | null): ModelReply {
  const model = /models\/([^:/]+)/.exec(path)?.[1] ?? "probe";
  if (path.endsWith(":countTokens")) {
    return json({ totalTokens: 1 });
  }
  const streamed = path.endsWith(":streamGenerateContent");
  if (!streamed && !path.endsWith(":generateContent")) {
    return NOT_FOUND;
  }
  const config = (bodyOf(request)["generationConfig"] ?? {}) as Record<string, unknown>;
  const schema = config["responseJsonSchema"] ?? config["responseSchema"];
  const wantsJson = schema !== undefined || config["responseMimeType"] === "application/json";
  const call = wantsJson ? null : named("google-generative-ai", given);
  const part = call !== null ? { functionCall: { id: "call_probe", name: call.name, args: {} } }
    : { text: wantsJson ? JSON.stringify(fromSchema(schema)) : TEXT };
  const answer = {
    candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    modelVersion: model };
  return streamed ? stream([[null, answer]], call !== null) : json(answer, call !== null);
}

/** Each sealed API's minimal valid reply, by the gateway record's `api` (data, no vendor). */
const REPLIES: Readonly<Record<string, (request: Captured, path: string,
                                        call: ToolCall | null) => ModelReply>> =
  Object.freeze({
    "anthropic-messages": messages,
    "openai-responses": responses,
    "openai-completions": completions,
    "mistral-conversations": completions,
    "google-generative-ai": generative,
  });

/**
 * The capture server's answer to a model request of a sealed `api`: a minimal valid reply,
 * so the CLI completes its turn, carrying `call` where the reply is a turn of the model's
 * (`called`); a request no reply fits is answered 404, and an API the table lacks fails loudly.
 */
export function reply(api: string, request: Captured, call: ToolCall | null): ModelReply {
  const make = REPLIES[api];
  if (make === undefined) {
    throw new Error(`the route probe has no reply for the ${api} API`);
  }
  return make(request, request.url.split("?")[0]!, call);
}
