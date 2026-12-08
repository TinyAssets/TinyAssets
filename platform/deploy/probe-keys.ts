/**
 * The platform's own probe keys (`canary-key.md`, `h2-keys.md`): what the canary (`canary.ts`)
 * and H2's probes (`h2-probes.ts`) run as, minted each run and never stored. A probe makes the
 * key (`newKey`) and asks the doors `canary.key` through the operator channel (`operator.ts`,
 * with the deploy kit's Cloudflare token and `OPERATOR_KEYRING`) with only its id and its
 * secret's hash; the doors mint it for an owner the control record names a canary owner, and
 * retire that owner's probe keys an hour old (`contract/src/limits.ts` `PROBE_KEY_S`). The
 * secret lives in the probe's memory alone. `canary.revoke` revokes one now, by its id;
 * `canary.move` moves a canary owner's run that waits for its key onto it, once, as the owner's
 * "This run" would (`canary-key-choice.md`); and `canary.state` reads its owner's state, for a
 * failed full run (`bring-forward-live.md`, `canary-codes-only.md`).
 */
import { newKey } from "../contract/src/api-key.ts";
import { type Control, CONTROL_KEY, servedOf } from "../contract/src/control.ts";
import { ZONE } from "../contract/src/identity.ts";
import { type OperatorArgs, OPERATOR_KEYRING } from "../contract/src/operator-message.ts";
import { Cloudflare } from "./cloudflare.ts";
import { CLOUDFLARE_TOKEN, controlNamespace, keyring } from "./deploy.ts";
import { askOperator, type Waiting } from "./operator.ts";

/** What a probe reaches the platform with: its environment, its fetch, its clock. */
export interface ProbeWorld extends Waiting {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
}

/** The platform's Cloudflare account, which holds the control record and the operator queue. */
export interface Platform {
  readonly world: ProbeWorld;
  readonly cloudflare: Cloudflare;
  readonly account: string;
}

/** The platform's account, reached with the deploy kit's Cloudflare token. */
export async function platformOf(world: ProbeWorld): Promise<Platform> {
  const token = world.env[CLOUDFLARE_TOKEN];
  if (token === undefined || token === "") {
    throw new Error(`${CLOUDFLARE_TOKEN} is not set: the platform's probes read the control ` +
                    "record and mint their keys with it");
  }
  const cloudflare = new Cloudflare(token, world.fetch);
  return { world, cloudflare, account: (await cloudflare.zone(ZONE)).account };
}

/**
 * The control record as every reader serves it (`servedOf`), and the namespace that holds it; or
 * null: no namespace, or a text that is no record, or none, holds no gate to read (each reader
 * serves its own copy) and names no canary owner.
 */
export async function controlOf({ cloudflare, account }: Platform):
    Promise<{ namespace: string; control: Control } | null> {
  const namespace = await controlNamespace(cloudflare, account);
  if (namespace === undefined) {
    return null;
  }
  const held = await cloudflare.text(account, namespace, CONTROL_KEY);
  const control = held === undefined ? null : servedOf(held, null)?.control ?? null;
  return control === null ? null : { namespace, control };
}

/** The doors' refusal of an operator ask: its code, and its message. */
export class Refused extends Error {
  readonly code: string;
  constructor(op: string, code: string, message: string) {
    super(`the doors refused ${op} (${code}): ${message}`);
    this.code = code;
  }
}

/** `op` asked of the doors for `owner`: its result, or their refusal (`Refused`). */
async function asked({ world, cloudflare, account }: Platform, op: string, owner: string,
                     args: OperatorArgs): Promise<Record<string, unknown>> {
  const answer = await askOperator(cloudflare, account,
                                   keyring(world.env[OPERATOR_KEYRING], OPERATOR_KEYRING), op,
                                   owner, args, world);
  if ("refused" in answer) {
    throw new Refused(op, answer.refused.code, answer.refused.message);
  }
  return answer.result as Record<string, unknown>;
}

/** A probe key of `owner`'s, minted now: its secret here alone, the doors given its hash. */
export async function mintProbeKey(platform: Platform, owner: string):
    Promise<{ key: string; keyId: string; retired: number }> {
  const minted = newKey();
  const result = await asked(platform, "canary.key", owner,
                             { key_id: minted.keyId, hash: minted.hash });
  return { key: minted.key, keyId: minted.keyId, retired: Number(result["retired"]) };
}

/** The probe key `keyId` of `owner`'s revoked now: when the owner's object revoked it, in ms. */
export async function revokeProbeKey(platform: Platform, owner: string, keyId: string):
    Promise<{ revokedAt: number }> {
  const result = await asked(platform, "canary.revoke", owner, { key_id: keyId });
  return { revokedAt: Number(result["revoked_at_ms"]) };
}

/**
 * `owner`'s state as the platform's probe reads it (`probeState`): its notices' types, its
 * active connections' and its run `runId`'s refused calls and reset, as codes, counts and times
 * (`contract/src/owner.ts` `ProbeStateAnswer`).
 */
export async function probeState(platform: Platform, owner: string, runId: string):
    Promise<Record<string, unknown>> {
  return await asked(platform, "canary.state", owner, { run_id: runId });
}

/**
 * `owner`'s run `runId`, which waits for the key it offered, moved onto it now: where the move
 * left it, its state and its place (`probeRunMove`).
 */
export async function moveProbeRun(platform: Platform, owner: string, runId: string):
    Promise<{ state: string; place: string | null }> {
  const result = await asked(platform, "canary.move", owner, { run_id: runId });
  return { state: String(result["state"]),
           place: typeof result["place"] === "string" ? result["place"] : null };
}
