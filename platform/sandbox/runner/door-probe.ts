/**
 * The door probe (`probes.ts`'s `door-probe`, at every pair check): one heartbeat posted by the
 * runner's own send (`core/send.ts`), under the loader's trust, to the real egress door's
 * event door, through E2B's transform on a network whose transform sets a value that is no
 * egress token. E2B re-signs the TLS of a host it transforms, and only of such a host, so
 * without the transform the post would verify the door's public certificate and prove nothing.
 * The door refuses an unknown token at its MAC check, before any owner's object
 * (`doors/src/egress.ts` `sandboxToken`): its 401 `egress_token_unknown` proves Node verified
 * E2B's re-signed certificate, the resolver and the allowlist let the post out, the transform
 * was applied on the door's path, and the real door answered. No key, credential or owner is
 * involved.
 *
 * Its second leg opens the sandbox's forwarder as the runner's `forward` does (`forward.ts`
 * `openForwarder`: its start check, its fixed port), live for the probe's run alone, and calls
 * that run's MCP door through it over plain loopback, as a CLI does. The same refusal proves on
 * E2B's kernel that only root may hold the port, and that the forwarder's own calls verify
 * E2B's re-signed certificate and go out through its transform. Pure but its two calls.
 *
 * `egress_token_unknown` is a refusal of the transform's headers (`TRANSFORM_CODES`), so each
 * leg's send sends it once more on a fresh connection and passes the second refusal on: each
 * leg's round trip holds one more handshake (`egress-held.md`).
 */
import { closedNetwork, egressCodeOf, runUrls, withEgressToken, withGeneration }
  from "../../contract/src/egress";
import type { EgressCode } from "../../contract/src/refusal";
import type { NetworkDocument } from "../../contract/src/sandbox";

import type { Forwarder } from "./core/forwarder";
import { failureOf } from "./core/failure";
import type { Send } from "./core/send";

/**
 * What the probe's transform sets as the egress token: no MAC check admits it, so the door
 * answers it `egress_token_unknown`, and a call through no transform `egress_token_missing`
 * (the egress probe's oracle, `egress-probe.ts`).
 */
export const NOT_A_TOKEN = "not-a-token";
/** A run of the grammar's, never reached: the door refuses before any object. */
const PROBE_RUN = `run_${"0".repeat(32)}`;
/** The probe run's door paths, its secret one of the grammar's. */
export const PROBE_URLS = runUrls(PROBE_RUN, "0".repeat(64));

/**
 * The probe's network: nothing let out but the egress door, its transform setting the
 * probe's non-token and a generation, as an owner's network sets the lease's.
 */
export const DOOR_NETWORK: NetworkDocument =
  withGeneration(withEgressToken(closedNetwork([]), NOT_A_TOKEN), 1);

/** The probe's heartbeat: a batch of no frames. */
export const HEARTBEAT = JSON.stringify({ frames: [] });

/** The door's answer the probe passes on, and only it. */
export const DOOR_ANSWER = Object.freeze({
  status: 401, code: "egress_token_unknown" satisfies EgressCode });

/** One leg's result: whether it passed, why not, and its call's round trip. */
export interface Leg {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly ms: number;
}

/** The probe's result: both legs passed, the first failure's reason, and each round trip. */
export interface DoorProbe extends Leg {
  /** The call through the sandbox's forwarder. */
  readonly forwarded: Leg;
}

/** How the probe opens the sandbox's forwarder: `forward.ts` `openForwarder`. */
export type OpenForwarder = (live: (run: string) => boolean) => Promise<Forwarder>;

/**
 * One heartbeat by `send` to the probe run's event door, then one MCP call to its MCP door
 * through the forwarder `open` opens, each judged: `DOOR_ANSWER` passes.
 */
export async function doorProbe(send: Send, open: OpenForwarder): Promise<DoorProbe> {
  const direct = await judged(() => send(PROBE_URLS.events, {
    method: "POST", headers: { "content-type": "application/json" }, body: HEARTBEAT }));
  const forwarded = await throughForwarder(open);
  return { ok: direct.ok && forwarded.ok, ms: direct.ms, forwarded,
           reason: direct.reason ?? (forwarded.reason === null ? null
             : `through the forwarder, ${forwarded.reason}`) };
}

/** The probe run's MCP door called through the forwarder `open` opens, as a CLI calls it. */
async function throughForwarder(open: OpenForwarder): Promise<Leg> {
  let forwarder: Forwarder;
  try {
    forwarder = await probeForwarder(open);
  } catch (error) {
    return { ok: false, reason: `the forwarder did not open: ${String(error)}`, ms: 0 };
  }
  try {
    return await judged(() => initialize(forwarder));
  } finally {
    await forwarder.close();
  }
}

/** The sandbox's forwarder `open` opens, live for the probe's run alone. */
export function probeForwarder(open: OpenForwarder): Promise<Forwarder> {
  return open((run) => run === PROBE_RUN);
}

/** The probe run's MCP `initialize` through `forwarder`, over plain loopback, as a CLI calls. */
export function initialize(forwarder: Forwarder): Promise<Response> {
  return fetch(`${forwarder.origin}${new URL(PROBE_URLS.mcp).pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json",
               accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
}

/** One call to a door, judged by its answer: `DOOR_ANSWER` passes. */
async function judged(call: () => Promise<Response>): Promise<Leg> {
  const began = Date.now();
  let response: Response;
  try {
    response = await call();
  } catch (error) {
    return { ok: false, reason: `the post reached no door: ${failureOf(error)}`,
             ms: Date.now() - began };
  }
  const code = egressCodeOf(await response.text());
  const ms = Date.now() - began;
  if (response.status === DOOR_ANSWER.status && code === DOOR_ANSWER.code) {
    return { ok: true, reason: null, ms };
  }
  return { ok: false, ms, reason: `the door answered ${response.status} ${code ?? "(no code)"}, ` +
                                  `not ${DOOR_ANSWER.status} ${DOOR_ANSWER.code}` };
}
