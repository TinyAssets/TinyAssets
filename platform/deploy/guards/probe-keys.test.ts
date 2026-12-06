/**
 * The platform's probe keys (`probe-keys.ts`) against a fake account whose operator channel
 * answers each op as the doors would: a revoke asks `canary.revoke` with the key's id alone
 * and reads when the object revoked it; a refusal is named, never a result.
 */
import { describe, expect, it } from "vitest";

import { keyring } from "../../ci/fixtures";
import { ZONE } from "../../contract/src/identity";
import {
  answerKey, answerOf, type OperatorMessage, operatorMessage, type Refused,
} from "../../contract/src/operator-message";
import { QUEUES } from "../../contract/src/queue-names";
import { OPERATOR_NAMES } from "../facts";
import { platformOf, revokeProbeKey } from "../probe-keys";

const CF_API = "https://api.cloudflare.com/client/v4";
const ACCOUNT = "a".repeat(32);
const OWNER = "user_01JQ8ZK6M4V0E5T7R2N9X3B1CD";
const KEY_ID = "0123456789abcdef";

/** The fake account: each message asked, and the doors' answer to each, `answer`'s. */
function account(answer: (message: OperatorMessage) =>
                   { result: unknown } | { refused: Refused }) {
  const asked: OperatorMessage[] = [];
  const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = url.slice(CF_API.length);
    if (path === `/zones?name=${ZONE}`) {
      return ok([{ id: "z1", account: { id: ACCOUNT } }]);
    }
    if (path === `/accounts/${ACCOUNT}/queues`) {
      return ok([{ queue_id: "q-operator", queue_name: QUEUES.OPERATOR }]);
    }
    if (path === `/accounts/${ACCOUNT}/queues/q-operator/messages`) {
      asked.push(operatorMessage((JSON.parse(String(init!.body)) as { body: unknown }).body));
      return ok(null);
    }
    const message = asked.find((each) => path ===
      `/accounts/${ACCOUNT}/r2/buckets/${OPERATOR_NAMES.bucket}/objects/${answerKey(each.ask)}`);
    if (message !== undefined) {
      return Response.json(answerOf(message, 1, answer(message)));
    }
    throw new Error(`the fake account has no ${path}`);
  };
  return { asked, fetcher };
}

/** The probe's world over `fetcher`, with the kit's token and ring. */
const world = (fetcher: (url: string, init?: RequestInit) => Promise<Response>,
               env: Record<string, string> = {
                 CLOUDFLARE_API_TOKEN: "cf-token", OPERATOR_KEYRING: keyring("k1", ["k1"]) }) =>
  ({ env, fetch: fetcher, now: () => new Date(), sleep: async () => undefined });

describe("a probe key's revoke", () => {
  it("asks canary.revoke with the key's id alone, and reads when the object revoked it",
     async () => {
    const { asked, fetcher } = account((message) => ({ result: {
      key_id: message.args["key_id"], revoked_at: 1_800_000_000 } }));
    const platform = await platformOf(world(fetcher));
    expect(await revokeProbeKey(platform, OWNER, KEY_ID))
      .toEqual({ revokedAt: 1_800_000_000 });
    expect(asked.map((each) => [each.op, each.owner, each.args]))
      .toEqual([["canary.revoke", OWNER, { key_id: KEY_ID }]]);
  });

  it("names the doors' refusal, never a result", async () => {
    const { fetcher } = account(() => ({ refused: { code: "refused", message:
      "the platform mints or revokes a key only for an owner the control record names a " +
      "canary owner" } }));
    const platform = await platformOf(world(fetcher));
    await expect(revokeProbeKey(platform, OWNER, KEY_ID)).rejects.toThrow(
      "the doors refused canary.revoke (refused): the platform mints or revokes a key only");
  });

  it("needs the Cloudflare token", async () => {
    await expect(platformOf(world(async () => new Response(), {}))).rejects.toThrow(
      "CLOUDFLARE_API_TOKEN is not set");
  });
});
