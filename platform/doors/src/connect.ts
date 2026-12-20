/**
 * The connect doors (gateway research §7.2, §7.3): an owner connects a model
 * source by pasting a key or by OAuth, revokes one, and lists them. The only source that
 * reaches `GATEWAY`, and only its `ConnectGateway` entrypoint (`seal`, `exchange`,
 * `verify`, and a doorbell's `sealDoorbell` and `verifyDoorbell`).
 *
 * **No plaintext reaches the owner's object.** A pasted key exists only in this request
 * and in the gateway: it goes to `GATEWAY.seal` alone, never to an object call, a log, an
 * error or a receipt, and every message here is fixed text or the gateway's fixed code.
 * An OAuth code goes to `GATEWAY.exchange` alone. The object stores only the sealed blob,
 * which only the gateway can open, and only for this owner, connection and version.
 *
 * Every connect route is on the owner surface (`app.ts`): the owner's first-party token
 * (an outside credential is refused before any object call), a POST of exactly
 * `application/json` within `EGRESS_BODY_MAX`, the maintenance gate, and the session
 * cookie, which the object checks at every session door (its row's caller). Each body is a
 * closed set of fields, checked with everything else that can be checked here before the
 * object is reached: the owner comes from the token alone, and the connection and its
 * version from the object alone.
 *
 * - `connections/key` `{source, key, display_name?, origin?}`: the key held to the gateway's
 *   own secret grammar, then `connectionPrepare`, `GATEWAY.seal`, `GATEWAY.verify` (the setup
 *   check, which lists the models) and `connectionCommit`. A source no platform record has is
 *   the owner's own, an endpoint it declares (founder call 5): its file
 *   (`/workspace/sources/<source>.json`) read by `ownerSource`, the one read of an owner's
 *   record (its bytes made a record by `ownerRecordBytes`, the record check), and its key
 *   sealed only to the one origin the owner names (`origin`), since the file says where the
 *   key goes and the owner's own agents may write it.
 * - `connections/connector` `{url, key, header, scheme, display_name?}`: a key the owner gives
 *   for one of its agents' MCP servers, by the server's URL, and how the server takes it (its
 *   header and scheme, which differ by server: data, never a vendor's code). The same steps as
 *   a pasted model key: `connectionPrepare`, `GATEWAY.seal` with the service's values
 *   (`serviceSource`: that URL alone; its host a name by the egress table's own rule,
 *   `checkDestination`, so the key is for a host the sandbox's network can name),
 *   `GATEWAY.verify` (which opens it; a service has no models to list) and
 *   `connectionCommit`. A run whose agent's server is at that URL is given the connector, and
 *   reaches the server through the egress door, where the gateway puts the key in.
 * - `connections/oauth` `{source, display_name?}`: `connectionPrepare`, which begins the
 *   flow in the same unit, bound to this session; answers the authorize URL and sets the
 *   flow's browser binding (`session.ts`). Hosted presets (a key-exchange source,
 *   OpenRouter's) take the same flow, with their sealed endpoints from their record.
 * - `GET /oauth/connect/callback/<source>[/<state>]`: the provider's redirect, a top-level
 *   navigation. **Each source has its own redirect URI**, so a code one provider issued
 *   can never be finished as another's (the mix-up attack, RFC 9700 §4.4): an RFC 6749
 *   source's carries its state in the query, a key-exchange source's (which sends none) as
 *   one more path segment, and each takes only its own form, with the issuer (RFC 9207
 *   `iss`) its record declares. The navigation carries neither the owner's token nor its
 *   session (the session cookie is Strict), so it reaches no object: it checks the flow's
 *   browser binding, as the OAuth provider's `finishUpstream` does, and hands the code, the
 *   state and the redirect URI it arrived on to the owner's app page in the URL fragment,
 *   which no server sees.
 * - `connections/oauth/finish` `{state, code, redirect_uri}`: the app's post of them, in
 *   its session: the browser binding again, then `flowFinish` (the flow used up, in the
 *   session that began it), the redirect URI held to the one the flow was begun with, the
 *   source still connectable, `GATEWAY.exchange`, `GATEWAY.verify` and `connectionCommit`.
 * - `connections/revoke` `{connection}`: `connectionRevoke`, in the object first; the
 *   object's lane asks the provider to revoke (RFC 7009) with the blob it keeps for that,
 *   when its source can be asked (`revocable`, from the record, at prepare).
 * - `connections/list` `{}`: `connectionList`, which never holds a blob, each connection
 *   marked a model key or an MCP server's (`model_key`).
 *
 * A connect that fails after `connectionPrepare` leaves nothing live: a pending connection
 * nothing was issued for is revoked at once (so it never holds a slot), and a credential the
 * provider issued whose setup check then failed is committed `failed`, so the object
 * revokes it at the provider or tells the owner to delete it there. Nothing minted is
 * dropped silently.
 */
import { keyed } from "../../contract/src/checks";
import { hand } from "../../contract/src/handed";
import {
  OUTSIDE_HOST_WORDS, secret, SECRET_MAX, SERVICE_PROVIDER, serviceSource,
} from "../../contract/src/egress-scope";
import { navigation } from "../../contract/src/navigation";
import { sourceFile } from "../../contract/src/paths";
import { checkDestination } from "../../contract/src/policy-document";
import { SOURCE_ID, SOURCE_ID_CHARS } from "../../contract/src/text";
import type { Verified } from "../../contract/src/gateway";
import {
  type GatewayCode, isGatewayCode, Refusal, REFUSALS, refusalOf,
} from "../../contract/src/refusal";

import type { Bound } from "./binder";
import { wholeFile } from "./file-bytes";
import {
  CONNECT_CALLBACK, CONNECT_CALLBACK_PATH, CONNECTED_PAGE, now,
} from "./config";
import { ORIGIN } from "../../contract/src/identity";
import type { DoorsEnv } from "./env";
import { Headed, plain, redirect } from "./kit";
import { clearedConnectCookie, connectBound, connectCookie } from "./session";
import {
  ownerOrigin, ownerRecordBytes, ownerRecordFits, SOURCE_RECORD_MAX,
} from "../../sources/src/catalog";
import { sealedSource } from "../../sources/src/check";
import {
  type ConnectMethod, type OAuthSpec, type SourceRecord, SourceRecordError, type Sources,
} from "../../sources/src/schema";

/** What a connect route takes beside the owner's binding. */
interface ConnectContext {
  readonly env: DoorsEnv;
  readonly bound: Bound;
  readonly body: Record<string, unknown>;
  readonly request: Request;
  readonly sources: Sources;
}

const STATE = /^[A-Za-z0-9_-]{43}$/;
/**
 * An authorization code's width at most: the twin of the gateway's own (its oauth module's
 * `CODE`), which it checks only after `flowFinish` has spent the flow, so the doors check it
 * first. #6171 drops the gateway's; whichever of it and #6166 lands second drops this.
 */
export const CODE_CHARS = 2048;
const CODE = new RegExp(`^[\\x21-\\x7e]{1,${CODE_CHARS}}$`);
/** The authorization response's parameters the callback reads, each at most once. */
const RESPONSE_PARAMS: readonly string[] = Object.freeze(["state", "code", "iss", "error"]);
const MIXED_UP = "the authorization came back on another source's callback";

/**
 * Exactly `required`, and any of `optional`: the owner, connection and version are never
 * fields.
 */
function fields(body: Record<string, unknown>, required: readonly string[],
                optional: readonly string[] = []): Record<string, unknown> {
  if (!keyed(body, required, optional)) {
    throw new Refusal("invalid",
                      `the request has exactly ${required.join(", ") || "no fields"}` +
                      (optional.length > 0 ? ` (and optionally ${optional.join(", ")})` : ""));
  }
  return body;
}

/** The record for `source`, served by `method`; refused when it is not. */
function connectable(sources: Sources, source: unknown, method: ConnectMethod): SourceRecord {
  const record = typeof source === "string" ? sources.get(source) : undefined;
  if (record === undefined) {
    throw new Refusal("not_found", "no such model source");
  }
  if (!record.connect.includes(method)) {
    throw new Refusal("invalid", `this model source does not connect by ${method}`);
  }
  return record;
}

function displayName(value: unknown, record: SourceRecord): string {
  if (value === undefined) {
    return record.display_name;
  }
  if (typeof value !== "string") {
    throw new Refusal("invalid", "display_name is text");
  }
  return value;
}

/** The source's own redirect URI: its flows return there, and only its flows. */
function redirectFor(record: SourceRecord): string {
  return `${CONNECT_CALLBACK}/${record.id}`;
}

/** Whether the source's provider can be asked to revoke what its OAuth flow issues. */
function revocable(oauth: OAuthSpec | undefined): boolean {
  return oauth?.protocol === "rfc6749" && oauth.revocation_endpoint !== undefined;
}

/** The gateway's refusal `error` is, by its own codes alone; null for anything else. */
function gatewayRefusal(error: unknown): GatewayCode | null {
  const code = refusalOf(error)?.code;
  return isGatewayCode(code) ? code : null;
}

/**
 * A gateway refusal the connect does not answer, a fault here or in the config: thrown
 * loudly, as a bug, never answered as a refusal of the owner's.
 */
function gatewayFault(error: unknown): unknown {
  const code = gatewayRefusal(error);
  return code === null ? error : new Error(`the gateway refused the call: ${code}`);
}

/**
 * A gateway failure the connect answers, as the gateway's own refusal, by its code: a
 * failure of the provider or its token endpoint (`502`), its deadline (`504`) or a malformed
 * request (`400`); anything else is a fault here or in the config, so it is thrown, loudly.
 */
function passedOn(error: unknown): never {
  const code = gatewayRefusal(error);
  if (code !== null && (REFUSALS[code].status === 502 || code === "deadline"
                        || code === "invalid_request")) {
    throw error;
  }
  throw gatewayFault(error);
}

/**
 * The pending connection given up, when nothing was issued for it: revoked at once, so it
 * holds no slot, then the failure answered.
 */
async function abandoned({ bound: { binding, stub } }: ConnectContext, connection: string,
                         error: unknown): Promise<never> {
  await stub.connectionRevoke(binding, hand("connection_revoke", { connection }));
  return passedOn(error);
}

/**
 * The owner's own record of `source` (founder call 5): its file (`sourceFile`) read whole
 * (`wholeFile`, to `SOURCE_RECORD_MAX`, at most two reads of the object) and held by the
 * record check (`ownerRecordFits`, `ownerRecordBytes`). The one read of an owner's record, for
 * the key door and the app's list (`app.ts` `sourceList`) alike: a file not there is no such
 * source (`not_found`), one past that size, never read, or that does not fit is refused
 * saying why (`invalid`).
 */
export async function ownerSource(bound: Bound, source: string): Promise<SourceRecord> {
  let read: Awaited<ReturnType<typeof wholeFile>>;
  try {
    read = await wholeFile(bound, sourceFile(source), SOURCE_RECORD_MAX);
  } catch (error) {
    if (refusalOf(error)?.code === "not_found") {
      throw new Refusal("not_found", "no such model source");
    }
    throw error;
  }
  try {
    ownerRecordFits(source, read.size);
    // Read within `SOURCE_RECORD_MAX`, which the line above holds it to.
    return ownerRecordBytes(source, read.bytes!);
  } catch (error) {
    if (error instanceof SourceRecordError) {
      throw new Refusal("invalid", error.message);
    }
    throw error;
  }
}

/**
 * The record a pasted key for `source` is sealed by: the platform's, or else the owner's own
 * (`ownerSource`), whose one origin the owner names as `origin`.
 */
async function keyRecord(context: ConnectContext, source: unknown,
                         origin: unknown): Promise<SourceRecord> {
  const { sources } = context;
  if (typeof source !== "string" || !SOURCE_ID.test(source) || sources.get(source) !== undefined) {
    if (origin !== undefined) {
      throw new Refusal("invalid", "origin is named for an owner's own record alone");
    }
    return connectable(sources, source, "api_key");
  }
  const record = await ownerSource(context.bound, source);
  const where = ownerOrigin(record);
  if (origin !== where) {
    throw new Refusal("invalid", `the key goes to ${where}, which the request names its ` +
                                  "origin to connect it");
  }
  return record;
}

/** `connections/key`: a pasted key, sealed and checked by the gateway, its blob committed. */
async function connectKey(context: ConnectContext) {
  const { env, bound: { binding, stub } } = context;
  const body = fields(context.body, ["source", "key"], ["display_name", "origin"]);
  const record = await keyRecord(context, body["source"], body["origin"]);
  const key = pastedKey(body["key"]);
  const sealing = sealedSource(record, "api_key");
  const name = displayName(body["display_name"], record);
  const { connection, version } = await stub.connectionPrepare(binding, hand(
    "connection_prepare", { source: record.id, kind: "api_key", display_name: name,
                            provider: record.upstream!.provider, revocable: false }));
  let blob: string;
  let kid: string;
  let verified: Verified;
  try {
    ({ blob, kid } = await env.GATEWAY.seal(binding.owner, connection, version, key, sealing));
    verified = await env.GATEWAY.verify(binding.owner, connection, version, blob);
  } catch (error) {
    // The owner holds the key: nothing was issued here, so the connection is given up.
    return abandoned(context, connection, error);
  }
  return stub.connectionCommit(binding, hand("connection_commit", {
    connection, version, blob, kid, models: [...verified.models], egress: verified.egress }));
}

/** The key, held to the gateway's own grammar: what it would refuse is refused here first. */
function pastedKey(key: unknown): string {
  try {
    return secret(key);
  } catch {
    throw new Refusal("invalid", `the key is 1 to ${SECRET_MAX} visible ASCII characters, ` +
                                  "with no space");
  }
}

/**
 * `connections/connector`: a pasted key for the MCP server at `url`, sealed by the gateway to
 * that URL and its header and scheme, its blob committed. Its source is the server's host,
 * which the owner reads it by.
 */
async function connectConnector(context: ConnectContext) {
  const { env, bound: { binding, stub } } = context;
  const body = fields(context.body, ["url", "key", "header", "scheme"], ["display_name"]);
  const key = pastedKey(body["key"]);
  let sealing: ReturnType<typeof serviceSource>;
  try {
    sealing = serviceSource(body["url"], { header: body["header"], scheme: body["scheme"] });
    const url = new URL(sealing.upstream.base_url);
    checkDestination({ host: url.hostname, port: Number(url.port || 443) });
  } catch {
    throw new Refusal("invalid", "the url is an https URL with no query, at " +
                                  `${OUTSIDE_HOST_WORDS}, ` +
                                  "written as a URL parser writes it; the header a lower-case " +
                                  "header name; the scheme a word, or empty");
  }
  const host = new URL(sealing.upstream.base_url).hostname;
  if (!SOURCE_ID.test(host)) {
    throw new Refusal("invalid", `the url's host is at most ${SOURCE_ID_CHARS} characters, as a ` +
                                  "connection's source is");
  }
  const name = body["display_name"] ?? host;
  if (typeof name !== "string") {
    throw new Refusal("invalid", "display_name is text");
  }
  const { connection, version } = await stub.connectionPrepare(binding, hand(
    "connection_prepare", { source: host, kind: "api_key", display_name: name,
                            provider: SERVICE_PROVIDER, revocable: false }));
  let blob: string;
  let kid: string;
  let verified: Verified;
  try {
    ({ blob, kid } = await env.GATEWAY.seal(binding.owner, connection, version, key, sealing));
    verified = await env.GATEWAY.verify(binding.owner, connection, version, blob);
  } catch (error) {
    return abandoned(context, connection, error);
  }
  return stub.connectionCommit(binding, hand("connection_commit", {
    connection, version, blob, kid, models: [...verified.models], egress: verified.egress }));
}

/** The provider's authorize URL for this flow: its record's endpoint and parameters, then ours. */
function authorizeUrl(record: SourceRecord, state: string, challenge: string): string {
  const oauth = record.oauth!;
  const url = new URL(oauth.authorization_endpoint);
  const params = new URLSearchParams(oauth.authorize_params);
  if (oauth.protocol === "pkce_key_exchange") {
    // No `state` in this protocol: the flow's state is the callback's last path segment.
    params.set("callback_url", `${redirectFor(record)}/${state}`);
  } else {
    params.set("response_type", "code");
    params.set("client_id", oauth.client_id);
    params.set("redirect_uri", redirectFor(record));
    params.set("state", state);
    if (oauth.scope !== undefined) {
      params.set("scope", oauth.scope);
    }
    if (oauth.resource !== undefined) {
      params.set("resource", oauth.resource);
    }
  }
  params.set("code_challenge", challenge);
  params.set("code_challenge_method", "S256");
  url.search = params.toString();
  return url.href;
}

/** `connections/oauth`: a pending connection and its flow, in one door, bound to this browser. */
async function beginOAuth(context: ConnectContext) {
  const { bound: { binding, stub }, sources } = context;
  const body = fields(context.body, ["source"], ["display_name"]);
  const record = connectable(sources, body["source"], "oauth");
  const prepared = await stub.connectionPrepare(binding, hand("connection_prepare", {
    source: record.id, kind: "oauth2", display_name: displayName(body["display_name"], record),
    provider: record.upstream!.provider, revocable: revocable(record.oauth),
    redirect_uri: redirectFor(record) }));
  const flow = prepared.flow!;
  // The binding lasts as long as the flow, in whole seconds (the object's are fractional).
  const life = Math.max(0, Math.floor(flow.expires_at - now()));
  return new Headed({ connection: prepared.connection,
                      authorize_url: authorizeUrl(record, flow.state, flow.code_challenge),
                      expires_at: flow.expires_at },
                    { "Set-Cookie": connectCookie(flow.state, life) });
}

function page(status: number, message: string): Response {
  return plain(status, message, { "Referrer-Policy": "no-referrer" });
}

/**
 * The flow's state, in the one form its source's protocol returns it: an RFC 6749
 * source's in the query on `/<source>`, a key-exchange source's as `/<source>/<state>`
 * with no `state` in the query. Null for any other shape.
 */
function returned(sources: Sources, url: URL): { record: SourceRecord; state: string } | null {
  const segments = url.pathname.slice(CONNECT_CALLBACK_PATH.length + 1).split("/");
  const record = sources.get(segments[0] ?? "");
  if (record?.oauth === undefined) {
    return null;
  }
  const query = url.searchParams.get("state");
  const state = record.oauth.protocol === "rfc6749"
    ? (segments.length === 1 ? query : null)
    : (segments.length === 2 && query === null ? segments[1]! : null);
  return state !== null && STATE.test(state) ? { record, state } : null;
}

/**
 * Whether the authorization response names the record's issuer as RFC 9207 asks: when the
 * record declares its issuer supports `iss`, it must be there; when present, it must match.
 */
function issued(record: SourceRecord, url: URL): boolean {
  const oauth = record.oauth;
  const iss = url.searchParams.get("iss");
  if (oauth?.protocol !== "rfc6749" || oauth.issuer === undefined) {
    return true;
  }
  return iss === null ? oauth.authorization_response_iss_parameter_supported !== true
                      : iss === oauth.issuer;
}

/**
 * `GET /oauth/connect/callback/<source>[/<state>]`: the provider's redirect. A top-level
 * navigation only, on a source's own callback in its own form, with the flow's browser
 * binding and the record's issuer, or it is refused; then the code (or the provider's
 * refusal) and the redirect URI it arrived on go to the owner's app page in the fragment.
 * No object is reached.
 */
export async function connectCallback(request: Request, sources: Sources): Promise<Response> {
  if (request.method !== "GET") {
    return page(405, "method not allowed");
  }
  if (!navigation(request)) {
    return page(403, "Open this page in your browser to finish connecting.");
  }
  const url = new URL(request.url);
  // RFC 6749 §3.1: a response parameter is sent once. A repeated one is refused, never
  // read as its first (or last) value, so no copy can stand in for the provider's.
  if (RESPONSE_PARAMS.some((name) => url.searchParams.getAll(name).length > 1)) {
    return page(400, "This is not a connection's callback.");
  }
  const flow = returned(sources, url);
  if (flow === null) {
    return page(400, "This is not a connection's callback.");
  }
  if (!connectBound(request, flow.state)) {
    return page(403, "This connection was not started in this browser; start again.");
  }
  if (!issued(flow.record, url)) {
    return page(400, "This authorization did not come from this source's issuer.");
  }
  const code = url.searchParams.get("code");
  const redirectUri = `${ORIGIN}${url.pathname}`;
  const handed = code !== null && CODE.test(code) && !url.searchParams.has("error")
    ? { state: flow.state, code, redirect_uri: redirectUri }
    : { state: flow.state, error: "access_denied", redirect_uri: redirectUri };
  return redirect(`${CONNECTED_PAGE}#${new URLSearchParams(handed)}`,
                  { "Referrer-Policy": "no-referrer" });
}

/**
 * `connections/oauth/finish`: the flow used up in its session, its code exchanged and
 * committed.
 */
async function finishOAuth(context: ConnectContext) {
  const { env, bound: { binding, stub }, sources, request } = context;
  const body = fields(context.body, ["state", "code", "redirect_uri"]);
  const { state, code, redirect_uri: arrived } = body;
  if (typeof state !== "string" || !STATE.test(state) || typeof code !== "string"
      || !CODE.test(code) || typeof arrived !== "string") {
    throw new Refusal("invalid", "the state, code and redirect URI are the callback's");
  }
  if (!connectBound(request, state)) {
    throw new Refusal("refused", "this connection was not started in this browser");
  }
  const flow = await stub.flowFinish(binding, hand("flow_finish", { state }));
  const { connection, version } = flow;
  let record: SourceRecord;
  try {
    record = connectable(sources, flow.source, "oauth");
    // The code must have come back where this flow's source sends its own, and nowhere
    // else: a code another provider issued never reaches this source's token endpoint.
    const expected = record.oauth!.protocol === "pkce_key_exchange"
      ? `${flow.redirect_uri}/${state}` : flow.redirect_uri;
    if (flow.redirect_uri !== redirectFor(record) || arrived !== expected) {
      throw new Refusal("refused", MIXED_UP);
    }
  } catch (error) {
    await stub.connectionRevoke(binding, hand("connection_revoke", { connection }));
    throw error;
  }
  let exchanged: Awaited<ReturnType<DoorsEnv["GATEWAY"]["exchange"]>>;
  try {
    exchanged = await env.GATEWAY.exchange(
      binding.owner, connection, version,
      hand("authorization_grant",
           { code, verifier: flow.verifier, redirect_uri: flow.redirect_uri }),
      sealedSource(record, "oauth"));
  } catch (error) {
    return abandoned(context, connection, error);
  }
  const { blob, kid, expires_at } = exchanged;
  let verified: Verified;
  try {
    verified = await env.GATEWAY.verify(binding.owner, connection, version, blob);
  } catch (error) {
    // The provider issued a credential: it is committed failed, never dropped, so the
    // object revokes it at the provider or tells the owner to delete it there.
    await stub.connectionCommit(binding, hand("connection_commit", {
      connection, version, blob, kid, models: [], expires_at,
      failed: gatewayRefusal(error) ?? "internal" }));
    return passedOn(error);
  }
  const view = await stub.connectionCommit(binding, hand("connection_commit", {
    connection, version, blob, kid, models: [...verified.models], expires_at,
    egress: verified.egress }));
  return new Headed(view, { "Set-Cookie": clearedConnectCookie(state) });
}

/** `connections/revoke`: in the object first; its lane asks the provider. */
async function revoke({ bound: { binding, stub }, body }: ConnectContext) {
  const { connection } = fields(body, ["connection"]);
  return stub.connectionRevoke(binding,
                               hand("connection_revoke", { connection: connection as string }));
}

/**
 * `connections/list`: every connection, never its blob, each saying whether it is a model key
 * (`model_key`): every one but an MCP server's key, whose provider is a service's
 * (`SERVICE_PROVIDER`) and which serves no model. A key to the owner's own record is one
 * whether its file is there or not, as the owner's object runs it.
 */
async function list({ bound: { binding, stub }, body }: ConnectContext) {
  fields(body, []);
  const { connections } = await stub.connectionList(binding);
  return { connections: (connections as { provider: string }[]).map((connection) => ({
    ...connection, model_key: connection.provider !== SERVICE_PROVIDER })) };
}

/**
 * A wake's secret, handed straight to the gateway, as a pasted model key is: the owner's
 * pasted `/fire` or routine token sealed (`sealDoorbell`), or an MCP Events callback
 * verified by its signed challenge and sealed (`verifyDoorbell`). The doors keep neither; the
 * owner's object stores only the blob, under `DOORBELL_VERSION`, which the gateway opens it
 * by.
 */
export const DOORBELL_VERSION = 1;

export async function sealDoorbell(env: DoorsEnv, owner: string, subscription: string,
                                   input: { record: string; url: string; secret: string }) {
  try {
    return await env.GATEWAY.sealDoorbell(owner, subscription, DOORBELL_VERSION,
                                          hand("doorbell_input", input));
  } catch (error) {
    throw gatewayFault(error);
  }
}

export async function verifyDoorbell(env: DoorsEnv, owner: string, subscription: string,
                                     input: { record: string; url: string; secret: string }) {
  try {
    return await env.GATEWAY.verifyDoorbell(owner, subscription, DOORBELL_VERSION,
                                            hand("doorbell_input", input));
  } catch (error) {
    throw gatewayFault(error);
  }
}

/**
 * The connect routes, by their path under the owner surface: each answers its value as JSON,
 * or a response of its own (`app.ts` `Route`).
 */
export const CONNECT_ROUTES = Object.freeze({
  "connections/key": connectKey,
  "connections/connector": connectConnector,
  "connections/oauth": beginOAuth,
  "connections/oauth/finish": finishOAuth,
  "connections/revoke": revoke,
  "connections/list": list,
}) satisfies Readonly<Record<string, (context: ConnectContext) => Promise<unknown>>>;
