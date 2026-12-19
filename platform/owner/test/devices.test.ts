/**
 * The owner's paired devices in its object (`devices.ts`): a pairing lives as its row, claimed
 * only by its key's proof and ended by an event the owner sees or its device takes
 * (`untangle-2026-11/pairing-life.md`), its claim answered again until its device attaches
 * (`untangle-2026-11/pairing-claim-retry.md`); a revoke settles the device's live runs
 * `unknown` (ADR-040 decision 7) and fences its key at once.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  claimMessage, DEVICE_REVOKED, DEVICE_SOCKET_URL, LINK_PING_S, PAIR_INTERVAL_S, PAIR_STATES,
} from "../../contract/src/device";
import { BINDING_HEADER } from "../../contract/src/socket-shape";
import { randomHex } from "../../contract/src/ids";
import { MAX_PAIRINGS } from "../../contract/src/limits";
import { ROW_LIVED, verifyToken } from "../../contract/src/routing-mac";
import { NOT_DEVICE, NOT_DEVICES_CLAIM, NOT_PAIRING } from "../src/devices";
import { helper, type Helper } from "./device-support";
import { rig, type Rig } from "./ledger-support";
import { clockAt, failure, inFiles } from "./support";

afterEach(() => {
  vi.useRealTimers();
});

/** A pairing asked by the app on the owner's token, naming `held`'s key; its code's hash. */
async function asked(r: Rig, held: Helper, name = "Desk") {
  const answer = await r.stub.devicePair(r.bind(null), { name, os: "linux", key: held.key });
  return { ...answer, code: verifyToken(env.ROUTING_KEYRING, "pair", answer.device_code)!.hash };
}

/** The pairing of `code` polled with `held`'s proof, claiming `key` once approved. */
async function poll(r: Rig, held: Helper, code: string, key = randomHex(8)) {
  return r.stub.devicePairClaim({ code, key_id: key, proof: await held.sign(claimMessage(code)) });
}

/** A device's pairing claimed in the object: asked, approved in the owner's session, claimed. */
async function claimed(r: Rig): Promise<{ device: string; held: Helper; code: string }> {
  const held = await helper();
  const { user_code: user, code } = await asked(r, held);
  const key = randomHex(8);
  expect(await poll(r, held, code, key)).toEqual({ state: PAIR_STATES.pending });
  await r.stub.devicePairAnswer(r.session(null), { user_code: user, approve: true });
  expect(await poll(r, held, code, key))
    .toEqual({ state: "paired", device_id: key, name: "Desk" });
  return { device: key, held, code };
}

/** A device paired in the object: its pairing claimed. */
async function paired(r: Rig): Promise<string> {
  return (await claimed(r)).device;
}

/** Device `device`'s socket attached, as the binder forwards its key's upgrade; then closed. */
async function attach(r: Rig, device: string): Promise<void> {
  const upgrade = await r.stub.fetch(new Request(DEVICE_SOCKET_URL, { headers: {
    Upgrade: "websocket",
    [BINDING_HEADER]: JSON.stringify({ owner: r.owner, caller: r.owner, origin: null,
                                       device }) } }));
  expect(upgrade.status).toBe(101);
  upgrade.webSocket!.accept();
  upgrade.webSocket!.close(1000, "done");
}

/** The owner's devices' ids. */
async function devices(r: Rig): Promise<string[]> {
  return (await r.stub.deviceList(r.bind(null))).devices.map((device) => device.device_id);
}

describe("a device's pairing", () => {
  it("names a key its device holds, and is claimed only by that key's proof, whatever its " +
     "state, so a copy of its code claims nothing", async () => {
    const r = await rig();
    expect((await failure(() => r.stub.devicePair(r.bind(null), { name: "Desk", os: "linux" })))
      .message).toMatch(/^a pairing's key is/);
    expect((await failure(() => r.stub.devicePair(r.bind(null), { name: "Desk", os: "linux",
                                                                  key: "not-a-key" }))).message)
      .toMatch(/^a pairing's key is/);
    const held = await helper();
    const { user_code: user, code } = await asked(r, held);
    const other = await helper();
    const copies = async () => {
      for (const proof of [undefined, await other.sign(claimMessage(code))]) {
        expect((await failure(() => r.stub.devicePairClaim({
          code, key_id: randomHex(8), ...proof === undefined ? {} : { proof } }))).message)
          .toBe(NOT_DEVICES_CLAIM);
      }
    };
    await copies();
    await r.stub.devicePairAnswer(r.session(null), { user_code: user, approve: true });
    await copies();
    const key = randomHex(8);
    expect(await poll(r, held, code, key)).toEqual({ state: "paired", device_id: key,
                                                     name: "Desk" });
  });

  it("lives as its row: its code minted with no expiry, answered a year on, and gone with " +
     "its row", async () => {
    const r = await rig();
    const held = await helper();
    const { device_code: deviceCode, code } = await asked(r, held);
    expect(verifyToken(env.ROUTING_KEYRING, "pair", deviceCode)!.expires).toBe(ROW_LIVED);
    clockAt(Date.now() / 1000 + 365 * 86_400);
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.pending });
    expect(await r.stub.devicePairCancel({ code })).toEqual({ cancelled: true });
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.expired });
    expect(await r.stub.devicePairCancel({ code })).toEqual({ cancelled: false });
  });

  it("is shown to the owner until it is claimed, pending or approved, and the owner " +
     "withdraws either", async () => {
    const r = await rig();
    const [first, second] = [await helper(), await helper()];
    const one = await asked(r, first, "One");
    const two = await asked(r, second, "Two");
    await r.stub.devicePairAnswer(r.session(null), { user_code: two.user_code, approve: true });
    expect((await r.stub.deviceList(r.bind(null))).pairings.map((p) => [p.name, p.state]))
      .toEqual([["One", "pending"], ["Two", "approved"]]);
    // An approved pairing is answered once: only its withdrawal reaches it again.
    expect((await failure(() => r.stub.devicePairAnswer(r.session(null), {
      user_code: two.user_code, approve: true }))).message).toBe(NOT_PAIRING);
    for (const { user_code: user } of [one, two]) {
      await r.stub.devicePairAnswer(r.session(null), { user_code: user, approve: false });
    }
    expect((await r.stub.deviceList(r.bind(null))).pairings).toEqual([]);
    expect(await poll(r, second, two.code)).toEqual({ state: PAIR_STATES.denied });
    expect(await poll(r, second, two.code)).toEqual({ state: PAIR_STATES.expired });
  });

  it(`past MAX_PAIRINGS (${MAX_PAIRINGS}) gives the oldest one's slot to the new one, never ` +
     "refusing it", async () => {
    const r = await rig();
    const start = Math.floor(Date.now() / 1000);
    const held = await helper();
    const codes: string[] = [];
    for (let n = 0; n <= MAX_PAIRINGS; n++) {
      clockAt(start + n);
      codes.push((await asked(r, held, `Desk ${n}`)).code);
    }
    const names = (await r.stub.deviceList(r.bind(null))).pairings.map((p) => p.name);
    expect(names).toEqual(Array.from({ length: MAX_PAIRINGS }, (_, n) => `Desk ${n + 1}`));
    expect(await poll(r, held, codes[0]!)).toEqual({ state: PAIR_STATES.expired });
    expect(await poll(r, held, codes[1]!)).toEqual({ state: PAIR_STATES.pending });
  });

  it("answers a claim whose answer was lost again, by its key's proof alone, as the same " +
     "device, with no second one, until that device attaches", async () => {
    const r = await rig();
    const { device, held, code } = await claimed(r);
    // The answer lost, the device polls again: the doors make a new key, which the device's
    // own id replaces.
    expect(await poll(r, held, code)).toEqual({ state: "paired", device_id: device,
                                                name: "Desk" });
    expect(await poll(r, held, code)).toEqual({ state: "paired", device_id: device,
                                                name: "Desk" });
    expect(await devices(r)).toEqual([device]);
    // Another key's proof is no retry: it claims nothing.
    const proof = await (await helper()).sign(claimMessage(code));
    expect((await failure(() => r.stub.devicePairClaim({ code, key_id: randomHex(8), proof })))
      .message).toBe(NOT_DEVICES_CLAIM);
    // The claimed pairing is shown to the owner no more, and takes no slot of a pairing in
    // flight.
    expect((await r.stub.deviceList(r.bind(null))).pairings).toEqual([]);
    for (let n = 0; n < MAX_PAIRINGS; n++) {
      await asked(r, held, `Desk ${n}`);
    }
    expect((await r.stub.deviceList(r.bind(null))).pairings).toHaveLength(MAX_PAIRINGS);
    expect(await poll(r, held, code)).toEqual({ state: "paired", device_id: device,
                                                name: "Desk" });
    // Attached, its key is in its hands: nothing is left to answer again.
    await attach(r, device);
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.expired });
    expect(await devices(r)).toEqual([device]);
  });

  it("ends a claimed pairing with its device's removal or a restore's fence, so its retry is " +
     "gone", async () => {
    const r = await rig();
    const { device, held, code } = await claimed(r);
    await r.stub.deviceRevoke(r.bind(null), { device_id: device });
    expect(await r.sql("SELECT code FROM device_pairings")).toEqual([]);
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.expired });
    // A restore's fence revokes every device, keeping its row: its retry is gone too.
    const fenced = await claimed(r);
    await r.sql("UPDATE devices SET revoked_at = 1");
    expect(await poll(r, fenced.held, fenced.code)).toEqual({ state: PAIR_STATES.expired });
    expect(await r.sql("SELECT code FROM device_pairings")).toEqual([]);
  });

  it("revokes the device a claimed pairing made at its device's cancel, given up without its " +
     "key, and not one that attached", async () => {
    const r = await rig();
    const lost = await claimed(r);
    const kept = await claimed(r);
    const here = await liveAt(r, lost.device);
    await attach(r, kept.device);
    expect(await r.stub.devicePairCancel({ code: lost.code }))
      .toEqual({ cancelled: true, revoked: lost.device });
    expect(await r.stub.devicePairCancel({ code: kept.code })).toEqual({ cancelled: false });
    expect(await devices(r)).toEqual([kept.device]);
    expect(await r.sql("SELECT state, code FROM runs WHERE id = ?", here))
      .toEqual([{ state: "unknown", code: DEVICE_REVOKED }]);
    expect(await poll(r, lost.held, lost.code)).toEqual({ state: PAIR_STATES.expired });
  });

  it("slows a poll sooner than its interval, which grows by 5 s to LINK_PING_S at most, " +
     "so a device polling at that cadence is never slowed", async () => {
    const r = await rig();
    const held = await helper();
    const { code } = await asked(r, held);
    const at = Math.floor(Date.now() / 1000);
    clockAt(at);
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.pending });
    const slowed = (LINK_PING_S - PAIR_INTERVAL_S) / 5 + 2;
    for (let n = 0; n < slowed; n++) {
      expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.slow });
    }
    expect(await r.sql("SELECT interval FROM device_pairings")).toEqual([
      { interval: LINK_PING_S }]);
    clockAt(at + LINK_PING_S);
    expect(await poll(r, held, code)).toEqual({ state: PAIR_STATES.pending });
  });
});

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
