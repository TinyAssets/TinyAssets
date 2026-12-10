/**
 * The owner's paired devices in its object (`devices.ts`): a revoke settles the device's live
 * runs `unknown` (ADR-040 decision 7) and fences its key at once.
 */
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { DEVICE_SOCKET_URL, PAIR_STATES } from "../../contract/src/device";
import { BINDING_HEADER } from "../../contract/src/socket-shape";
import { randomHex } from "../../contract/src/ids";
import { verifyToken } from "../../contract/src/routing-mac";
import { DEVICE_REVOKED, Devices, NOT_DEVICE, settleRevokedDevices } from "../src/devices";
import { Runs, type RunHost } from "../src/runs";
import { countedStorage } from "./sql-counts";
import type { OwnerDO } from "../src/owner-do";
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
 * A run live at the device `device`, as its runner would hold it: under a lease of its own (a
 * device's run's lease is its row's id and an epoch of the one counter, `runs.ts` `admit`),
 * and just heartbeated, so the lane's pass, which makes a device's run whose heartbeat lapsed
 * `away` (`runs.ts` `lost`), leaves it be.
 */
async function liveAt(r: Rig, device: string): Promise<string> {
  const id = `run_${randomHex(16)}`;
  const now = Date.now() / 1000;
  const lease = { lease_id: randomHex(16),
                  epoch: await inFiles(r.stub, (files, unit) => unit(() => files.nextEpoch())) };
  const place = `device:${device}`;
  await r.sql("INSERT INTO runs (id, agent, conversation, source, credential, place, state, " +
                "initiator, unattended, created_at, started_at, lease_id, epoch, beat_at) " +
                "VALUES (?, 'main', ?, 'claude-code', 'vendor_login', ?, 'running', 'owner', 0, " +
                "?, ?, ?, ?, ?)",
              id, `c_${"0".repeat(33)}`, place, now, now, lease.lease_id, lease.epoch, now);
  return id;
}

describe("a device's revoke", () => {
  it("looks up saved devices together when the live receipts belong elsewhere", async () => {
    const r = await rig();
    const other = await paired(r);
    const saved = Array.from({ length: 12 }, () => randomHex(8));
    const liveCount = 24;
    for (let n = 0; n < liveCount; n++) {
      await liveAt(r, other);
    }
    const rows = await runInDurableObject(r.stub, (_instance: OwnerDO, state) => {
      const count = countedStorage(state.storage);
      const runs = new Runs(count.storage, {} as RunHost);
      expect(settleRevokedDevices(runs, saved, Date.now() / 1000)).toEqual([]);
      return count.take();
    });
    expect(rows.written).toBe(0);
    expect(rows.read).toBeLessThan(liveCount * saved.length);
  });

  it("settles each device in receipt order before moving to the next device", async () => {
    const r = await rig();
    const first = await paired(r);
    const second = await paired(r);
    const earlier = await liveAt(r, first);
    const between = await liveAt(r, second);
    const later = await liveAt(r, first);
    const expected = [between, earlier, later];
    const ended = await runInDurableObject(r.stub, (_instance: OwnerDO, state) => {
      const notifications: string[] = [];
      const host = { ended(id: string) { notifications.push(id); } } as RunHost;
      const runs = new Runs(state.storage, host);
      const receipts = state.storage.transactionSync(() =>
        settleRevokedDevices(runs, [second, first], Date.now() / 1000));
      return { receipts, notifications };
    });
    expect(ended).toEqual({ receipts: expected, notifications: expected });
  });

  it("includes already revoked devices in restore settlement and keeps their revocation time", async () => {
    const r = await rig();
    const old = await paired(r);
    const fence = (now: number) => runInDurableObject(r.stub, (_instance: OwnerDO, state) =>
      state.storage.transactionSync(() => new Devices(state.storage).fenced(now)));
    const first = Math.floor(Date.now() / 1000);
    expect(await fence(first)).toEqual([old]);
    const fresh = await paired(r);
    const second = Math.floor(Date.now() / 1000) + 1;
    expect((await fence(second)).sort()).toEqual([old, fresh].sort());
    expect(await r.sql("SELECT key_id, revoked_at FROM devices ORDER BY revoked_at"))
      .toEqual([{ key_id: old, revoked_at: first }, { key_id: fresh, revoked_at: second }]);
  });

  it("settles its live runs unknown, and no other place's, and fences its key", async () => {
    const r = await rig();
    const device = await paired(r);
    const other = await paired(r);
    const here = await liveAt(r, device);
    const there = await liveAt(r, other);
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
