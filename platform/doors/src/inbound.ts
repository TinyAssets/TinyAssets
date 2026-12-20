/**
 * `/hooks/inbound/<token>`: an outside service's event, proved and routed by the binder,
 * accepted by the owner's object (`inboundAccept`, `owner/src/inbound.ts`).
 *
 * Order, before any object is reached:
 * 1. The `inbound` gate of the platform's control record (`CONTROL`, `inboundGate`): `inbound`
 *    off and readable (in a whole record, or beside parts that did not read) or no record, the
 *    door does not exist (`404`); an `inbound` that did not read, an outage, or a text that is
 *    no record, `503`.
 * 2. `POST`, one path segment, and a body within the platform's one request ceiling
 *    (`EGRESS_BODY_MAX`); the `Cookie` header is gone before this sees it (`doors.ts`).
 * 3. The two shapes:
 *    - **a shared app** (`shared-apps.json`, data: Slack's today), when the segment is an
 *      app's endpoint: its signature checked against the platform's signing secret, which
 *      the record names (`inbound-proof.ts`: Slack's `v0` HMAC over the timestamp and the
 *      raw bytes, five minutes' skew, so a replay past it is refused); its URL challenge
 *      answered; a single installation's event routed by the directory's `i:` entry; any
 *      other envelope an authenticated no-op (`200`), so the app's failure budget with its
 *      vendor is never spent on what the owner did not install.
 *    - **a capability URL**: the token's SHA-256 routed by the directory's `h:` entry; the
 *      event's identity from `Idempotency-Key` and `X-Event-Timestamp`.
 * 4. The owner's maintenance gate, then the object, which holds the route's revision
 *    against its own, checks an owner-held proof, dedupes and mails the agent.
 *
 * A route the directory does not hold is `404` (a capability URL) or a no-op (a shared
 * app's install no owner made); the directory's lag can only route a dead entry to the
 * object's own refusal (`binding_withdrawn`). Every refusal, the door's own, a closed gate's
 * (`unavailable`), the object's thrown one and its refused answer alike, is a contract code,
 * answered as its sender's surface answers any refusal (`refused.ts`): a capability URL's
 * sender by its status, `Retry-After` and `{error}`; a shared app's, past its gates, with a
 * `200`, so its failure budget with its vendor is kept, unless it is for the moment only
 * (`mailbox_full`, a full pool's `busy`), when the app is told to send it again.
 */
import { keyed, object, whole } from "../../contract/src/checks";
import { utf8Decoder } from "../../contract/src/text";
import { sha256Hex } from "../../contract/src/digest";
import { EGRESS_BODY_MAX } from "../../contract/src/limits";

import { type Profile, profile as checkedProfile, proves } from "../../contract/src/inbound-proof";
import type { DoorAnswer, JsonBody } from "../../contract/src/owner";
import { Refusal } from "../../contract/src/refusal";
import { INBOUND_APP_CHARS } from "../../contract/src/ids";

import apps from "../shared-apps.json" with { type: "json" };

import { bindInbound, type Bound, withAccount } from "./binder";
import { INBOUND_PATH, namedSecret, now } from "./config";
import { ORIGIN } from "../../contract/src/identity";
import type { DoorsEnv } from "./env";
import { inboundGate, ordinaryClosed } from "../../contract/src/control";
import { controlRead } from "./control";
import { deleteRoute, putRoute, readRoute } from "./directory";
import { answer, boundedBytes, mediaType, randomToken } from "./kit";
import { answered, asInbound, asShared } from "./refused";

/** A route token: one `randomToken` minted (`hooks/create`), or a shared app's endpoint. */
const TOKEN = /^[A-Za-z0-9_-]+$/;
/**
 * An event's time: its digits, a whole number JavaScript holds exactly (`whole`), in whatever
 * unit its sender stamps. An event's time, id, installation and setup challenge have no width
 * of their own (Fact 15): each is inside a request already bounded (`HEADER_VALUE_MAX`, the
 * body's `EGRESS_BODY_MAX`), and is hashed, echoed or carried in mail the ledger bounds.
 */
const STAMP = /^[0-9]+$/;
/** A shared app's id, as its `i:` routes hold it (`contract/src/ids.ts` `INBOUND_ROUTE`). */
const APP_ID = new RegExp(`^(?=.{1,${INBOUND_APP_CHARS}}$)[a-z][a-z0-9_]*$`);
/** The headers an event carries to the object (its owner-held proof may name any). */
const HEADERS_MAX = 64;
const HEADER_VALUE_MAX = 8 * 1024;

/** A shared app, as `shared-apps.json` declares it. */
interface SharedApp {
  readonly id: string;
  readonly endpoint: string;
  readonly secret: string;
  readonly profile: Profile;
  readonly envelope: {
    readonly setup_type: string;
    readonly challenge: string;
    readonly event_type: string;
    readonly require_false: readonly string[];
    readonly event_id: string;
    readonly event_time: string;
    readonly installations: string;
    readonly enterprise_flag: string;
    readonly enterprise_id: string;
    readonly workspace_id: string;
  };
}

/** `shared-apps.json`'s apps, each checked whole: a broken record fails loudly here. */
export function sharedApps(): readonly SharedApp[] {
  const list = (apps as { apps?: unknown } | null)?.apps;
  if (!Array.isArray(list)) {
    throw new Error("shared-apps.json holds an apps list");
  }
  return list.map((app: Record<string, unknown>) => {
    const { id, endpoint, secret, profile, envelope } = app;
    const fields = envelope as Record<string, unknown> | null;
    if (!keyed(app, ["endpoint", "envelope", "id", "profile", "secret"])
        || typeof id !== "string" || !APP_ID.test(id)
        || typeof endpoint !== "string" || !/^[a-z][a-z0-9_-]*$/.test(endpoint)
        || typeof secret !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(secret)
        || typeof fields !== "object" || fields === null
        || !Array.isArray(fields["require_false"])
        || ["setup_type", "challenge", "event_type", "event_id", "event_time", "installations",
            "enterprise_flag", "enterprise_id", "workspace_id"]
          .some((key) => typeof fields[key] !== "string")) {
      throw new Error(`shared app ${JSON.stringify(id)} is malformed`);
    }
    return Object.freeze({ id, endpoint, secret, profile: checkedProfile(profile),
                           envelope: fields as unknown as SharedApp["envelope"] });
  });
}

/** The request's headers for the object: lowercase names, bounded (its `Cookie` is gone). */
function headersOf(request: Request): Record<string, string> | null {
  const out: Record<string, string> = {};
  let count = 0;
  for (const [name, value] of request.headers) {
    if (++count > HEADERS_MAX || value.length > HEADER_VALUE_MAX) {
      return null;
    }
    out[name] = value;
  }
  return out;
}

/** A JSON object from an uncompressed UTF-8 JSON body, or null. */
function envelopeOf(request: Request, body: Uint8Array): Record<string, unknown> | null {
  const encoding = (request.headers.get("Content-Encoding") ?? "identity").toLowerCase();
  if (mediaType(request) !== "application/json" || encoding !== "identity") {
    return null;
  }
  try {
    const value: unknown = JSON.parse(utf8Decoder("strip")
      .decode(body));
    return object(value) ? value : null;
  } catch {
    return null;
  }
}

type Routed =
  | { readonly kind: "answer"; readonly response: Response }
  | { readonly kind: "event"; readonly route: string; readonly shared: boolean;
      readonly eventId: string; readonly eventAt: number };

/** A shared app's request: proved, then its envelope's one installation read. */
function sharedEvent(app: SharedApp, request: Request, body: Uint8Array,
                     headers: Record<string, string>, env: DoorsEnv): Routed {
  const secret = namedSecret(env, app.secret);
  if (secret === null) {
    console.error(`the shared app ${app.id} has no signing secret (${app.secret})`);
    throw new Refusal("inbound_app_unconfigured");
  }
  if (!proves(app.profile, headers, body, secret, now())) {
    throw new Refusal("inbound_proof_invalid");
  }
  const shape = app.envelope;
  const envelope = envelopeOf(request, body);
  const noOp = { kind: "answer", response: answer(200, { state: "no_op" }) } as const;
  if (envelope === null) {
    return noOp;
  }
  if (envelope["type"] === shape.setup_type) {
    const challenge = envelope[shape.challenge];
    return typeof challenge === "string" && challenge !== ""
      ? { kind: "answer", response: answer(200, { challenge }) } : noOp;
  }
  if (envelope["type"] !== shape.event_type
      || shape.require_false.some((field) => envelope[field] !== false)) {
    return noOp;
  }
  const installs = envelope[shape.installations];
  if (!Array.isArray(installs) || installs.length !== 1 || typeof installs[0] !== "object"
      || installs[0] === null) {
    return noOp;
  }
  const install = installs[0] as Record<string, unknown>;
  const enterprise = install[shape.enterprise_flag];
  if (typeof enterprise !== "boolean") {
    return noOp;
  }
  const identity = install[enterprise ? shape.enterprise_id : shape.workspace_id];
  if (typeof identity !== "string" || identity === "") {
    return noOp;
  }
  const eventId = envelope[shape.event_id];
  const eventAt = envelope[shape.event_time];
  if (typeof eventId !== "string" || !eventId.trim() || !whole(eventAt, 0)) {
    // An authenticated event the platform cannot key is a no-op, never a 400 that spends
    // the app's failure budget on an event its vendor retries.
    return { kind: "answer", response: asShared(new Refusal("event_identity_required")) };
  }
  return { kind: "event", shared: true, eventId, eventAt,
           route: `i:${app.id}:${enterprise ? "enterprise" : "workspace"}:${sha256Hex(identity)}` };
}

/** A capability URL's request: its token's route and the event's identity headers. */
function capabilityEvent(token: string, request: Request): Routed {
  const eventId = request.headers.get("Idempotency-Key") ?? "";
  const stamp = request.headers.get("X-Event-Timestamp") ?? "";
  if (!eventId.trim() || !STAMP.test(stamp) || !whole(Number(stamp), 0)) {
    throw new Refusal("event_identity_required");
  }
  return { kind: "event", shared: false, eventId, eventAt: Number(stamp),
           route: `h:${sha256Hex(token)}` };
}

/** The object's answer as the sender gets it; a refused one is thrown, for its surface. */
function delivered(accepted: DoorAnswer<"inboundAccept">): Response {
  if (accepted.state === "refused") {
    throw new Refusal(accepted.error);
  }
  return answer(accepted.state === "admitted" ? 202 : 200, accepted);
}

/** `POST /hooks/inbound/<token>`. */
export function serveInbound(request: Request, env: DoorsEnv): Promise<Response> {
  return answered(asInbound, () => inbound(request, env));
}

async function inbound(request: Request, env: DoorsEnv): Promise<Response> {
  const read = await controlRead(env);
  const gate = inboundGate(read);
  if (gate === "unavailable") {
    throw new Refusal("unavailable");
  }
  const token = new URL(request.url).pathname.slice(INBOUND_PATH.length);
  if (gate === "off" || !TOKEN.test(token)) {
    throw new Refusal("not_found");
  }
  if (request.method !== "POST") {
    throw new Refusal("method_not_allowed");
  }
  const body = await boundedBytes(request, EGRESS_BODY_MAX);
  if (body === null) {
    throw new Refusal("too_large");
  }
  const headers = headersOf(request);
  if (headers === null) {
    throw new Refusal("too_many_headers");
  }
  const app = sharedApps().find((shared) => shared.endpoint === token);
  const routed = app !== undefined ? sharedEvent(app, request, body, headers, env)
    : capabilityEvent(token, request);
  if (routed.kind === "answer") {
    return routed.response;
  }
  const entry = await readRoute(env, routed.route);
  if (entry === null) {
    if (!routed.shared) {
      throw new Refusal("not_found");
    }
    return answer(200, { state: "no_op" });
  }
  return answered(routed.shared ? asShared : asInbound, async () => {
    const closed = ordinaryClosed(gate, entry.o);
    if (closed !== null) {
      throw new Refusal("unavailable", closed);
    }
    // The run an event starts is held to the record's tiers and sign-ins as a door's is.
    const { binding, stub } = withAccount(env, bindInbound(env, entry), read);
    return delivered(await stub.inboundAccept(binding, {
      event_id: routed.eventId, event_at: routed.eventAt, body, headers }));
  });
}

/**
 * The owner surface's inbound routes (`app.ts`), each the object's door and then the
 * directory's entry for the binding at its new revision:
 * - `hooks/create`: a capability URL, its token minted here (256 random bits) and shown
 *   once; its SHA-256 alone routes it (`h:`), and the object keeps only that route.
 * - `hooks/set`: the owner's change, which moves the revision the entry must carry.
 * - `hooks/revoke`: the binding and its entry gone.
 * - `hooks/list`: the owner's bindings, never a secret or a token.
 */
export const HOOK_ROUTES: Readonly<Record<string, (env: DoorsEnv, bound: Bound,
                                                   request: JsonBody) =>
                                                   Promise<unknown>>> = Object.freeze({
  "hooks/create": async (env, { binding, stub }, request) => {
    const token = randomToken(32);
    const route = `h:${sha256Hex(token)}`;
    const made = await stub.inboundCreate(binding, { ...request, kind: "capability",
                                                     route });
    await putRoute(env, made.route, { o: binding.owner, b: made.binding_id, r: made.revision });
    return { ...made, url: `${ORIGIN}${INBOUND_PATH}${token}` };
  },
  "hooks/set": async (env, { binding, stub }, request) => {
    const set = await stub.inboundSet(binding, request);
    await putRoute(env, set.route, { o: binding.owner, b: set.binding_id, r: set.revision });
    return set;
  },
  "hooks/revoke": async (env, { binding, stub }, request) => {
    const gone = await stub.inboundRevoke(binding, request);
    if (gone.route !== null) {
      await deleteRoute(env, gone.route);
    }
    return gone;
  },
  "hooks/list": async (_env, { binding, stub }) => stub.inboundList(binding),
});
