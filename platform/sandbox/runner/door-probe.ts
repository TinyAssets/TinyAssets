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
 * involved. Pure but its one send.
 */
import { closedNetwork, runUrls, withEgressToken, withGeneration }
  from "../../contract/src/egress";
import type { EgressCode } from "../../contract/src/refusal";
import type { NetworkDocument } from "../../contract/src/sandbox";

import { failureOf, type Send } from "./core/send";

/** What the probe's transform sets as the egress token: no MAC check admits it. */
const NOT_A_TOKEN = "not-a-token";
/** A run of the grammar's, never reached: the door refuses before any object. */
const PROBE_RUN = `run_${"0".repeat(32)}`;

/**
 * The probe's network: nothing let out but the egress door, its transform setting the
 * probe's non-token and a generation, as an owner's network sets the lease's.
 */
export const DOOR_NETWORK: NetworkDocument =
  withGeneration(withEgressToken(closedNetwork([]), NOT_A_TOKEN), 1);

/** The door's answer the probe passes on, and only it. */
export const DOOR_ANSWER = Object.freeze({
  status: 401, code: "egress_token_unknown" satisfies EgressCode });

/** The probe's result: whether it passed, why not, and the post's round trip. */
export interface DoorProbe {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly ms: number;
}

/** The refusal's code in a door's answer (`{error: {code}}`), or null. */
function codeOf(text: string): string | null {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;  // not the door's shape: named by its status alone
  }
}

/** One heartbeat by `send` to the probe run's event door, judged: `DOOR_ANSWER` passes. */
export async function doorProbe(send: Send): Promise<DoorProbe> {
  const began = Date.now();
  let response: Response;
  try {
    response = await send(runUrls(PROBE_RUN, "0".repeat(64)).events, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ frames: [] }) });
  } catch (error) {
    return { ok: false, reason: `the post reached no door: ${failureOf(error)}`,
             ms: Date.now() - began };
  }
  const code = codeOf(await response.text());
  const ms = Date.now() - began;
  if (response.status === DOOR_ANSWER.status && code === DOOR_ANSWER.code) {
    return { ok: true, reason: null, ms };
  }
  return { ok: false, ms, reason: `the door answered ${response.status} ${code ?? "(no code)"}, ` +
                                  `not ${DOOR_ANSWER.status} ${DOOR_ANSWER.code}` };
}
