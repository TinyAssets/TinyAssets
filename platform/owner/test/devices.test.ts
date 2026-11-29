/**
 * The owner's paired devices in its object (`devices.ts`): a revoke settles the device's live
 * runs `unknown` (ADR-040 decision 7) and fences its key at once.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { DEVICE_SOCKET_URL, PAIR_STATES } from "../../contract/src/device";
import { BINDING_HEADER } from "../../contract/src/socket-shape";
import { randomHex } from "../../contract/src/ids";
import { verifyToken } from "../../contract/src/routing-mac";
import { DEVICE_REVOKED, NOT_DEVICE } from "../src/devices";
import type { Lease } from "../src/files";
import { rig, type Rig } from "./ledger-support";
import { failure, inFiles } from "./support";

/** A device paired in the object: asked, approved in the owner's session, claimed. */
async function paired(r: Rig): Promise<string> {
  const asked = await r.stub.devicePair(r.bind(null), { name: "Desk", os: "linux" });
  const code = verifyToken(env.ROUTING_KEYRING, "pair", asked.device_code)!.hash;
  const key = randomHex(8);
  expect(await r.stub.devicePairClaim({ code, key_id: key }))
    .toEqual({ state: PAIR_STATES.pending });
  await r.stub.devicePairAnswer(r.session(null), { user_code: asked.user_code, approve: true });
  expect(await r.stub.devicePairClaim({ code, key_id: key }))
    .toEqual({ state: "paired", device_id: key, name: "Desk" });
  return key;
}

/**
 * A run live at `place`, as a place's runner would hold it: under `lease`, a live lease the
 * object issued, and just heartbeated, so the lane's pass, which settles `lost` each live run
 * whose lease or heartbeat lapsed (`runs.ts` `lost`), leaves it be.
 */
async function liveAt(r: Rig, place: string, lease: Lease): Promise<string> {
  const id = `run_${randomHex(16)}`;
  const now = Date.now() / 1000;
  await r.sql("INSERT INTO runs (id, agent, conversation, source, credential, place, state, " +
                "initiator, unattended, created_at, started_at, lease_id, epoch, beat_at) " +
                "VALUES (?, 'main', ?, 'claude-code', 'vendor_login', ?, 'running', 'owner', 0, " +
                "?, ?, ?, ?, ?)",
              id, `c_${"0".repeat(33)}`, place, now, now, lease.lease_id, lease.epoch, now);
  return id;
}

/** The owner's sandbox lease, taken in the object (three token hashes, as a lease's). */
const leased = (r: Rig): Promise<Lease> => inFiles(r.stub, (files, unit) => unit(() =>
  files.leaseAcquire("owner", "sandbox-1",
                     { egress: "a".repeat(64), sync: "b".repeat(64), runner: "c".repeat(64) },
                     1)));

describe("a device's revoke", () => {
  it("settles its live runs unknown, and no other place's, and fences its key", async () => {
    const r = await rig();
    const device = await paired(r);
    const other = await paired(r);
    const lease = await leased(r);
    const here = await liveAt(r, `device:${device}`, lease);
    const there = await liveAt(r, `device:${other}`, lease);
    expect(await r.stub.deviceRevoke(r.bind(null), { device_id: device }))
      .toEqual({ device_id: device, revoked: true, runs: 1 });
    expect(await r.sql("SELECT id, state, code FROM runs ORDER BY id IN (?) DESC", here))
      .toEqual([{ id: here, state: "unknown", code: DEVICE_REVOKED },
                { id: there, state: "running", code: null }]);
    // The revoked key's socket is refused at once, before the directory forgets it, by the
    // code the doors say to the device in a close it forgets its key by.
    const upgrade = await r.stub.fetch(new Request(DEVICE_SOCKET_URL, { headers: {
      Upgrade: "websocket",
      [BINDING_HEADER]: JSON.stringify({ owner: r.owner, caller: r.owner, origin: null,
                                         device }) } }));
    expect([upgrade.status, await upgrade.json()])
      .toEqual([403, { error: NOT_DEVICE, code: "device_revoked" }]);
    expect(await r.stub.deviceRevoke(r.bind(null), { device_id: device }))
      .toEqual({ device_id: device, revoked: false, runs: 0 });
  });

  it("is the owner's own act, never an outside client's", async () => {
    const r = await rig();
    const device = await paired(r);
    const client = { client: "a".repeat(64), family: "b".repeat(64) };
    expect((await failure(() => r.stub.deviceRevoke(r.bind(client), { device_id: device })))
      .message).toBe("only the owner may revoke a device");
  });
});
