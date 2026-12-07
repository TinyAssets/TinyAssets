/**
 * The platform's probe keys (`probe-keys.ts`) against a fake account whose operator channel
 * answers each op as the doors would: a revoke asks `canary.revoke` with the key's id alone
 * and reads when the object revoked it; a refusal is named, never a result.
 */
import { describe, expect, it } from "vitest";

import { platformOf, revokeProbeKey } from "../probe-keys";
import { probeAccount } from "./probe-account";

const OWNER = "user_01JQ8ZK6M4V0E5T7R2N9X3B1CD";
const KEY_ID = "0123456789abcdef";

describe("a probe key's revoke", () => {
  it("asks canary.revoke with the key's id alone, and reads when the object revoked it",
     async () => {
    const { asked, world } = probeAccount((message) => ({ result: {
      key_id: message.args["key_id"], revoked_at_ms: 1_800_000_000_123 } }));
    const platform = await platformOf(world);
    expect(await revokeProbeKey(platform, OWNER, KEY_ID))
      .toEqual({ revokedAt: 1_800_000_000_123 });
    expect(asked.map((each) => [each.op, each.owner, each.args]))
      .toEqual([["canary.revoke", OWNER, { key_id: KEY_ID }]]);
  });

  it("names the doors' refusal, never a result", async () => {
    const { world } = probeAccount(() => ({ refused: { code: "refused", message:
      "the platform acts on an owner's keys or runs only for an owner the control record " +
      "names a canary owner" } }));
    const platform = await platformOf(world);
    await expect(revokeProbeKey(platform, OWNER, KEY_ID)).rejects.toThrow(
      "the doors refused canary.revoke (refused): the platform acts on an owner's keys or runs");
  });

  it("needs the Cloudflare token", async () => {
    await expect(platformOf(probeAccount(() => ({ result: null }), null, {}).world))
      .rejects.toThrow("CLOUDFLARE_API_TOKEN is not set");
  });
});
