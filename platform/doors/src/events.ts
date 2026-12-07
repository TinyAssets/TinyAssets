/**
 * MCP Events at the MCP door (OpenAI's MCP Events page and the MCP Events design
 * sketch it cites): `events/list`, `events/subscribe` and `events/unsubscribe` on the same
 * authenticated endpoint as the tools, and `events` in the capabilities `initialize` and
 * `server/discover` answer. ChatGPT supports webhook delivery and callback verification
 * only, so that is all that is served: no poll, no stream, no `gap` or `terminated`.
 *
 * - `events/list`: each subscribing wake kind's event (`wake-kinds.json`'s `events`), with
 *   its arguments (the `board` and `rooms` it follows) and its payload (the wake: the agent's
 *   ID, the kinds of change and the cursor to read after), only to a caller whose grant reads
 *   as any agent (the object's `wakeEvents`).
 * - `events/subscribe`: checked before any byte (a principal, the event, its arguments, a
 *   webhook `https` callback, a `whsec_` secret of 24 to 64 bytes); then the callback is
 *   verified by the gateway's signed single-use challenge (a failure is the record's
 *   `verify_error_code` with a `data.reason` category, never the endpoint's body), sealed,
 *   and stored by the object under the id this door derives from the caller, URL, event and
 *   arguments (never taken from the request). `ttlMs` omitted is the record's default
 *   lifetime, a number at most that, `null` no expiry; the grant is `refreshBefore`. A
 *   repeat with the same identity refreshes it.
 * - `events/unsubscribe`: the same identity, from the name, arguments and URL, ended for the
 *   caller that holds it; `{}` either way.
 *
 * A run's MCP door serves none of this: a run is reached by mail, never by a doorbell.
 */
import { type McpServer, ProtocolError, type StandardSchemaV1 } from "@modelcontextprotocol/server";

import {
  callbackSecret, callbackUrl, eventKind, type WakeKind,
} from "../../contract/src/wake-records";
import { Refusal } from "../../contract/src/refusal";
import { follows, subscriptionId } from "../../contract/src/wake-kinds";

import type { Bound } from "./binder";
import type { DoorsEnv } from "./env";
import { DOORBELL_VERSION, verifyDoorbell } from "./connect";
import { answered, asEvent, EVENT_ERRORS } from "./refused";

/** What a subscription may name: the board and rooms it follows. */
function inputSchema() {
  return {
  type: "object",
  properties: {
    board: { type: "boolean", description: "Also wake on a change to the owner's board." },
    rooms: { type: "array", items: { type: "string" },
             description: "Also wake on a change to these rooms (room:<app>:<room>)." },
  },
  additionalProperties: false,
  };
}

/** What each delivered event's `data` is: the wake (`wake-kinds.ts` `WakeContent`). */
function payloadSchema() {
  return {
  type: "object",
  properties: {
    agent_id: { type: "string" },
    changes: { type: "array", items: { type: "string", enum: ["mail", "rooms", "board"] } },
    after: { type: "string" },
    read: { type: "array", items: { type: "string", enum: ["inbox_digest", "board_digest"] } },
  },
  required: ["agent_id", "changes", "after", "read"],
  additionalProperties: false,
  };
}

/** A params schema that passes the request's params through: each handler checks its own. */
const PARAMS: StandardSchemaV1<Record<string, unknown>> = Object.freeze({
  "~standard": Object.freeze({
    version: 1 as const, vendor: "tinyassets",
    validate: (value: unknown) => typeof value === "object" && value !== null
      && !Array.isArray(value) ? { value: value as Record<string, unknown> }
      : { issues: [{ message: "params is an object" }] },
  }),
});

/** The caller's principal, or refused: an outside client's own call, never a run's. */
function principal(bound: Bound): string {
  const binding = bound.binding as { origin?: { client?: unknown } | null; run?: unknown };
  if (binding.run !== undefined || typeof binding.origin?.client !== "string") {
    throw new Refusal("refused", "an agent's own client only");
  }
  return binding.origin.client;
}

/** The subscribing kind named, or NotFound. */
function kindOf(name: unknown): WakeKind & { push: NonNullable<WakeKind["push"]> } {
  const kind = typeof name === "string" ? eventKind(name) : null;
  if (kind === null || kind.push === null || kind.push.events === null) {
    throw new ProtocolError(EVENT_ERRORS.notFound, "NotFound", { kind: "event" });
  }
  return kind as WakeKind & { push: NonNullable<WakeKind["push"]> };
}

/**
 * The most UTF-16 code units a cached command center may name: the old schema's own bound,
 * which went with the field. It goes with `argumentsOf`'s taking of one, by the same owed
 * `live:` line (`ledger-shape.md`).
 */
const CACHED_CENTER_MAX = 512;

/**
 * The arguments, checked against the event's input schema: their canonical object (`args`)
 * and the object the subscription's id is derived over (`keyed`). A client that cached the
 * schema before `untangle/ledger-shape` still names a command center, a non-empty string
 * within that schema's bound: it is taken and left out of what is stored, and kept in the
 * id, so its renewal refreshes the subscription it made rather than making a second one
 * beside it (`ledger-shape.md`'s owed `live:` line drops it once no such client is served).
 */
function argumentsOf(value: unknown):
    { args: { board: boolean; rooms: readonly string[] }; keyed: Record<string, unknown> } {
  try {
    const given = value ?? {};
    const plain = typeof given === "object" && !Array.isArray(given);
    const { command_center_id: center, ...rest } =
      plain ? given as Readonly<Record<string, unknown>> : {};
    if (center !== undefined && (typeof center !== "string" || center.length === 0
                                 || center.length > CACHED_CENTER_MAX)) {
      throw new Error("a cached command center is a non-empty string within its bound");
    }
    const follow = follows(plain ? rest : given);
    const args = { board: follow.board, rooms: follow.rooms };
    return { args, keyed: center === undefined ? args : { command_center_id: center, ...args } };
  } catch {
    throw new Refusal("invalid", "arguments do not match the event's inputSchema");
  }
}

/** The webhook delivery block's URL (and secret, when `withSecret`). */
function deliveryOf(kind: WakeKind & { push: NonNullable<WakeKind["push"]> }, value: unknown,
                    withSecret: boolean): { url: string; secret: string } {
  const delivery = value as Record<string, unknown> | null;
  if (typeof value !== "object" || delivery === null) {
    throw new Refusal("invalid", "delivery is an object");
  }
  if (delivery["mode"] !== undefined && delivery["mode"] !== "webhook") {
    throw new ProtocolError(EVENT_ERRORS.unsupported, "Unsupported", { feature: "delivery.mode" });
  }
  return { url: callbackUrl(kind.push, delivery["url"]),
           secret: withSecret ? callbackSecret(kind.push, delivery["secret"]) : "" };
}

/** The lifetime granted: `ttlMs` at most, the record's default when omitted, none for null. */
function grantedTtl(kind: WakeKind & { push: NonNullable<WakeKind["push"]> },
                    value: unknown): number | null {
  if (value === null) {
    return null;
  }
  if (value === undefined) {
    return kind.push.events!.default_ttl_ms;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0
      || Number.isNaN(new Date(Date.now() + value).getTime())) {
    throw new Refusal("invalid",
                      "ttlMs is a positive whole number of milliseconds a date can reach, or null");
  }
  return value;
}

/** Serve MCP Events on `mcp` for the caller `bound`, its gateway reached through `env`. */
export function serveEvents(mcp: McpServer, bound: Bound, env: DoorsEnv): void {
  mcp.server.registerCapabilities({ events: {} } as never);

  // Each handler answers a refusal, the object's or its own, as `asEvent` says.
  mcp.server.setRequestHandler("events/list", { params: PARAMS }, (params) =>
    answered(asEvent, async () => {
      if (params["cursor"] !== undefined && params["cursor"] !== null) {
        throw new Refusal("invalid", "events/list has one page");
      }
      const listed = await bound.stub.wakeEvents(bound.binding);
      return {
        events: listed.events.map((event) => ({
          name: event.name, description: event.description, delivery: ["webhook"],
          inputSchema: inputSchema(), payloadSchema: payloadSchema(),
        })),
      } as never;
    }));

  mcp.server.setRequestHandler("events/subscribe", { params: PARAMS }, (params) =>
    answered(asEvent, async () => {
      const caller = principal(bound);
      const kind = kindOf(params["name"]);
      const { args, keyed } = argumentsOf(params["arguments"]);
      const { url, secret } = deliveryOf(kind, params["delivery"], true);
      const ttl = grantedTtl(kind, params["ttlMs"]);
      // Authorized before the callback is sent a byte: this caller's subscribing agent.
      const listed = await bound.stub.wakeEvents(bound.binding, true);
      if (!listed.events.some((event) => event.name === kind.push.events!.name)) {
        throw new Refusal("refused", "this agent subscribes another event");
      }
      const id = subscriptionId(caller, url, kind.push.events!.name, keyed);
      const verified = await verifyDoorbell(env, bound.binding.owner, id,
                                            { record: kind.id, url, secret });
      if (!verified.verified) {
        throw new ProtocolError(kind.push.events!.verify_error_code, "CallbackEndpointError",
                                { reason: verified.reason });
      }
      const expiresAt = ttl === null ? null : (Date.now() + ttl) / 1000;
      // Written before anything is stored, so an answer that cannot be written stores nothing.
      const refreshBefore = expiresAt === null ? null : new Date(expiresAt * 1000).toISOString();
      await bound.stub.wakeSubscribe(bound.binding, {
        subscription_id: id, name: kind.push.events!.name,
        arguments: args,
        blob: verified.sealed.blob, kid: verified.sealed.kid, version: DOORBELL_VERSION,
        expires_at: expiresAt,
      });
      return { id, refreshBefore, cursor: null, truncated: false } as never;
    }));

  mcp.server.setRequestHandler("events/unsubscribe", { params: PARAMS }, (params) =>
    answered(asEvent, async () => {
      const caller = principal(bound);
      const kind = kindOf(params["name"]);
      const { keyed } = argumentsOf(params["arguments"]);
      const { url } = deliveryOf(kind, params["delivery"], false);
      await bound.stub.wakeUnsubscribe(bound.binding, {
        subscription_id: subscriptionId(caller, url, kind.push.events!.name, keyed) });
      return {} as never;
    }));
}
