/**
 * A paired device's door, through the doors and the real owner Worker, in workerd: the pairing
 * by a device code the owner approves in the app, the device's key, its socket and presence,
 * and its revoke (`doors/src/device.ts`, `owner/src/devices.ts`).
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { RUNS_CEILING } from "../../contract/src/control";
import {
  DEVICE_CLOSE, DEVICE_REPORT_MAX, helperFingerprint, LINK_PING, LINK_PONG,
  PAIR_STATES,
  REPORT_SIGNATURE_HEADER, reportMessage, USER_CODE_ALPHABET,
} from "../../contract/src/device";
import { sha256Hex } from "../../contract/src/digest";
import { MAX_PAIRINGS } from "../../contract/src/limits";
import { until } from "../../ci/workerd";
import { served } from "../../sources/src/served";
import { ORIGIN } from "../../contract/src/identity";
import { newSecret, presentedKey } from "../../contract/src/api-key";
import {
  appPost, call, claimedDevice, type DeviceKey, deviceKey, OPEN, pairPoll, pollBody,
  serveFirstPartyDocument, setControl,
  signInApp, url,
} from "./support";

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  restore();
  restore = serveFirstPartyDocument();
});

type App = Awaited<ReturnType<typeof signInApp>>;

/**
 * A pairing the desktop app asks for on the owner's token (no session rides it), naming a key
 * it made for it, `held`.
 */
async function pair(app: App, name = "Studio Mac") {
  const held = await deviceKey();
  const response = await appPost("devices/pair", app.access_token, null,
                                 { name, os: "macos", key: held.key });
  expect(response.status).toBe(200);
  return { held, ...await response.json<{ device_code: string; user_code: string;
                                          verification_uri: string;
                                          verification_uri_complete: string;
                                          interval: number }>() };
}

/** The device's poll of the pairing `asked`, with its key's proof. */
function poll(asked: { device_code: string; held: DeviceKey }): Promise<Response> {
  return pairPoll(asked.device_code, asked.held);
}

/** The device's cancel of its pairing by `code`. */
function cancel(code: string): Promise<Response> {
  return call(new Request(url("/device/cancel"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_code: code }) }));
}

async function answer(app: App, userCode: string, approve: boolean): Promise<Response> {
  return appPost("devices/answer", app.access_token, app.session,
                 { user_code: userCode, approve });
}

async function devices(app: App) {
  const response = await appPost("devices", app.access_token, null, {});
  expect(response.status).toBe(200);
  return response.json<{ devices: { device_id: string; name: string; os: string;
                                    present: boolean }[];
                         pairings: { user_code: string; name: string; os: string;
                                     state: string }[] }>();
}

/** A device paired end to end: its key, as its poll was answered once. */
async function paired(app: App, name?: string) {
  const asked = await pair(app, name);
  expect((await answer(app, asked.user_code, true)).status).toBe(200);
  const claimed = await poll(asked);
  expect(claimed.status).toBe(200);
  return claimedDevice(claimed, asked.held);
}

/** The device's socket opened with `key`, from `origin` if any (Chromium's is `null`). */
function open(key: string, origin?: string): Promise<Response> {
  return call(new Request(url("/device"), {
    headers: { Upgrade: "websocket", Authorization: `Bearer ${key}`,
               ...origin === undefined ? {} : { Origin: origin } } }));
}

/** The close a socket the doors closed at once was given. */
async function refused(response: Response): Promise<number> {
  const socket = link(response);
  await until(() => socket.closed() !== null, "the refused socket's close");
  return socket.closed()!;
}

function link(response: Response) {
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const seen: string[] = [];
  let closed: number | null = null;
  ws.accept();
  ws.addEventListener("message", (event) => seen.push(String(event.data)));
  ws.addEventListener("close", (event) => {
    closed = event.code;
  });
  return { ws, seen, closed: () => closed };
}

describe("a device's pairing", () => {
  it("answers RFC 8628's shape but for a life of its own, waits for the owner, and slows a " +
     "poll that comes too soon", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect(Object.keys(asked).sort()).toEqual(["device_code", "held", "interval", "user_code",
                                               "verification_uri", "verification_uri_complete"]);
    expect(asked.user_code).toMatch(new RegExp(`^[${USER_CODE_ALPHABET}]{4}-[${
      USER_CODE_ALPHABET}]{4}$`));
    expect(asked.verification_uri).toMatch(/\/app#devices$/);
    expect(asked.verification_uri_complete).toBe(`${asked.verification_uri}/${asked.user_code}`);
    expect(asked.interval).toBe(5);
    // The owner's app shows what the device named itself beside the code it shows.
    expect((await devices(app)).pairings).toEqual([
      expect.objectContaining({ user_code: asked.user_code, name: "Studio Mac", os: "macos",
                                state: "pending" })]);
    const first = await poll(asked);
    expect([first.status, await first.json()]).toEqual([400, { error: PAIR_STATES.pending }]);
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.slow });
  });

  it("is approved only in the owner's session, and its claim is answered its device's id and " +
     "name alone, a key no API door takes", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    // The desktop app's own token carries no session: it cannot approve its own pairing.
    const unsessioned = await appPost("devices/answer", app.access_token, null,
                                      { user_code: asked.user_code, approve: true });
    expect(unsessioned.status).toBe(403);
    // The code as the owner types it: lower case, its dash left out.
    expect((await answer(app, asked.user_code.replace("-", "").toLowerCase(), true)).status)
      .toBe(200);
    const claimed = await poll(asked);
    expect(claimed.status).toBe(200);
    // No secret in the answer: the device made its key's, and sent only its hash.
    expect(Object.keys(await claimed.clone().json()).sort()).toEqual(["device_id", "name"]);
    const device = await claimedDevice(claimed, asked.held);
    expect(device.device_id).toMatch(/^[0-9a-f]{16}$/);
    expect(device.name).toBe("Studio Mac");
    expect((await devices(app)).devices).toEqual([expect.objectContaining({
      device_id: device.device_id, name: "Studio Mac", os: "macos", present: false })]);
    // A device's key is no API key: `/api` refuses it.
    const api = await call(new Request(url("/api/v1/files/stat"), {
      method: "POST", headers: { Authorization: `Bearer ${device.device_key}`,
                                 "Content-Type": "application/json" },
      body: JSON.stringify({ path: "/workspace" }) }));
    expect(api.status).not.toBe(200);
  });

  it("answers a claim whose answer was lost again, to its key's proof alone: the same device " +
     "and key, until the device attaches", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const lost = await claimedDevice(await poll(asked), asked.held);
    const retried = await poll(asked);
    expect([retried.status, await retried.json()])
      .toEqual([200, { device_id: lost.device_id, name: "Studio Mac" }]);
    expect((await devices(app)).devices.map((one) => one.device_id)).toEqual([lost.device_id]);
    // Another key's proof is no retry.
    expect((await pairPoll(asked.device_code, await deviceKey())).status).toBe(400);
    // The key attaches, and then nothing is left to answer again.
    const socket = link(await open(lost.device_key));
    await until(() => socket.seen.length > 0, "the attached frame");
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.expired });
    const attached = link(await open(lost.device_key));
    await until(() => attached.seen.length > 0, "the attached frame");
  });

  it("gives a poll's body copied and sent again after its claim no key: the device's secret " +
     "stays its own, and the copy with another secret's hash is refused", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const body = await pollBody(asked.device_code, asked.held);
    const device = await claimedDevice(await pairPoll(asked.device_code, null, body),
                                       asked.held);
    const entry = async () => (await env.DIRECTORY.get<{ h: string }>(
      `k:${device.device_id}`, "json"))?.h;
    expect(await entry()).toBe(asked.held.secret.hash);
    // The copy is answered as a retry: the device's id and name, never a secret.
    const copied = await pairPoll(asked.device_code, null, body);
    expect([copied.status, await copied.json()])
      .toEqual([200, { device_id: device.device_id, name: "Studio Mac" }]);
    expect(await entry()).toBe(asked.held.secret.hash);
    // A secret of the copier's own, its hash beside the copied proof: refused, nothing written.
    const own = newSecret();
    const swapped = await pairPoll(asked.device_code, null, JSON.stringify(
      { ...JSON.parse(body) as object, secret_hash: own.hash }));
    expect(swapped.status).toBe(400);
    expect(await entry()).toBe(asked.held.secret.hash);
    expect(await refused(await open(presentedKey(device.device_id, own.secret))))
      .toBe(DEVICE_CLOSE.unknown[0]);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 0, "the attached frame");
  });

  it("revokes, at its device's cancel, the device a claimed pairing made whose answer was " +
     "lost, its key's entry deleted", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const lost = await claimedDevice(await poll(asked), asked.held);
    const cancelled = await cancel(asked.device_code);
    expect([cancelled.status, await cancelled.json()]).toEqual([200, {}]);
    expect((await devices(app)).devices).toEqual([]);
    expect(await env.DIRECTORY.get(`k:${lost.device_id}`)).toBeNull();
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.expired });
  });

  it("is denied by the owner, and refuses a code that is not one", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, false)).status).toBe(200);
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.denied });
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.expired });
    const notOne = await call(new Request(url("/device/token"), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_code: `${asked.device_code}x`, secret_hash: "0".repeat(64),
                             proof: await asked.held.sign("not its code") }) }));
    expect(await notOne.json()).toEqual({ error: "invalid_grant" });
    expect((await answer(app, "BBBB-BBBB", true)).status).toBe(404);
  });

  it("is claimed only with its key's proof, so its code alone claims nothing, approved or not",
     async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    const copy = async () => {
      // No proof is no poll at all; another key's proof is refused by the object.
      expect(await (await pairPoll(asked.device_code, null)).json())
        .toEqual({ error: "invalid_request" });
      const other = await pairPoll(asked.device_code, await deviceKey());
      expect(other.status).toBe(400);
    };
    await copy();
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    await copy();
    expect((await poll(asked)).status).toBe(200);
  });

  it("is withdrawn by the owner once approved, shown until its device claims it", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    expect((await devices(app)).pairings).toEqual([
      expect.objectContaining({ user_code: asked.user_code, state: "approved" })]);
    expect((await answer(app, asked.user_code, false)).status).toBe(200);
    expect((await devices(app)).pairings).toEqual([]);
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.denied });
    expect((await devices(app)).devices).toEqual([]);
  });

  it("is ended by its device's cancel, a device's own POST of its code, answered 200 whether " +
     "it stood or not", async () => {
    const app = await signInApp({ owner: owner() });
    const asked = await pair(app);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const page = await call(new Request(url("/device/cancel"), {
      method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ device_code: asked.device_code }) }));
    expect(page.status).toBe(403);
    for (let n = 0; n < 2; n++) {
      const cancelled = await cancel(asked.device_code);
      expect([cancelled.status, await cancelled.json()]).toEqual([200, {}]);
      expect((await devices(app)).pairings).toEqual([]);
    }
    expect(await (await poll(asked)).json()).toEqual({ error: PAIR_STATES.expired });
    expect(await (await cancel(`${asked.device_code}x`)).json())
      .toEqual({ error: "invalid_grant" });
  });

  it(`past MAX_PAIRINGS (${MAX_PAIRINGS}) takes the oldest pairing's slot, never refusing ` +
     "the new one", async () => {
    const app = await signInApp({ owner: owner() });
    const first = await pair(app, "First");
    for (let n = 0; n < MAX_PAIRINGS; n++) {
      await pair(app, `Desk ${n}`);
    }
    const { pairings } = await devices(app);
    expect(pairings).toHaveLength(MAX_PAIRINGS);
    expect(pairings.map((p) => p.name)).not.toContain("First");
    expect(await (await poll(first)).json()).toEqual({ error: PAIR_STATES.expired });
  });
});

describe("a device's socket", () => {
  it("attaches by the device's key, keeps it present, pongs without a frame of the object's, " +
     "and is replaced by the device's next", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    // A key the directory does not hold is told so in a close a WebSocket client can read,
    // never `revoked`: the directory may only lag.
    expect(await refused(await open("ta_key_0000000000000000_" + "a".repeat(43))))
      .toBe(DEVICE_CLOSE.unknown[0]);
    const first = link(await open(device.device_key));
    await until(() => first.seen.length > 0, "the attached frame");
    expect(JSON.parse(first.seen[0]!)).toEqual({ v: 1, type: "attached",
                                                 device_id: device.device_id,
                                                 name: "Studio Mac", ping: LINK_PING, ping_s: 30 });
    first.ws.send(LINK_PING);
    await until(() => first.seen.includes(LINK_PONG), "the pong");
    expect((await devices(app)).devices[0]!.present).toBe(true);
    // A page's origin is refused; the `null` a native client's Chromium sends is not one.
    expect((await open(device.device_key, ORIGIN)).status).toBe(403);
    const second = link(await open(device.device_key, "null"));
    await until(() => first.closed() !== null, "the older socket's close");
    expect(first.closed()).toBe(DEVICE_CLOSE.replaced[0]);
    // Anything but its ping closes it.
    second.ws.send(JSON.stringify({ v: 1, type: "hello" }));
    await until(() => second.closed() !== null, "the refused frame's close");
    expect(second.closed()).toBe(DEVICE_CLOSE.frame[0]);
  });

  it("is closed unknown, never revoked, while the directory does not hold its key yet, and " +
     "attaches once it does", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    // KV's lag right after the claim, as a location the entry has not reached yet sees it.
    const entry = `k:${device.device_id}`;
    const held = await env.DIRECTORY.get(entry);
    await env.DIRECTORY.delete(entry);
    expect(await refused(await open(device.device_key))).toBe(DEVICE_CLOSE.unknown[0]);
    await env.DIRECTORY.put(entry, held!);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 0, "the attached frame");
    expect(JSON.parse(socket.seen[0]!)).toMatchObject({ type: "attached",
                                                        device_id: device.device_id });
  });

  it("is closed by the device's revoke, after which its key opens nothing", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 0, "the attached frame");
    const held = await env.DIRECTORY.get(`k:${device.device_id}`);
    const revoked = await appPost("devices/revoke", app.access_token, null,
                                  { device_id: device.device_id });
    expect([revoked.status, await revoked.json()])
      .toEqual([200, { device_id: device.device_id, revoked: true, runs: 0 }]);
    await until(() => socket.closed() !== null, "the revoked socket's close");
    expect(socket.closed()).toBe(DEVICE_CLOSE.revoked[0]);
    expect(await refused(await open(device.device_key))).toBe(DEVICE_CLOSE.unknown[0]);
    // The object's own word, while the directory still holds the key (a delete not landed):
    // its row is gone, so the close is `revoked`.
    await env.DIRECTORY.put(`k:${device.device_id}`, held!);
    expect(await refused(await open(device.device_key))).toBe(DEVICE_CLOSE.revoked[0]);
    await env.DIRECTORY.delete(`k:${device.device_id}`);
    expect((await devices(app)).devices).toEqual([]);
    expect((await appPost("devices/revoke", app.access_token, null,
                          { device_id: device.device_id })).status).toBe(404);
  });

  it("and an API key's revoke each take their own kind of key alone, touching nothing of the " +
     "other's", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    const minted = await (await appPost("keys", app.access_token, app.session,
                                        { name: "laptop" }))
      .json<{ key: string; key_id: string }>();
    // A device's revoke of the API key's id, and the API key's routes of the device's id.
    expect((await appPost("devices/revoke", app.access_token, null,
                          { device_id: minted.key_id })).status).toBe(404);
    for (const route of ["keys/revoke", "keys/delete"]) {
      expect((await appPost(route, app.access_token, app.session,
                            { key_id: device.device_id })).status).toBe(404);
    }
    // Both keys still open what they open.
    const keyed = await call(new Request(url("/api/tools/agents_list"), {
      method: "POST", headers: { Authorization: `Bearer ${minted.key}`,
                                 "Content-Type": "application/json" }, body: "{}" }));
    expect(keyed.status).toBe(200);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 0, "the attached frame");
    expect((await devices(app)).devices[0]!.present).toBe(true);
  });

  it("is refused for another owner's key, which revokes nothing there", async () => {
    const mine = await signInApp({ owner: owner() });
    const theirs = await signInApp({ owner: owner() });
    const device = await paired(theirs);
    expect((await appPost("devices/revoke", mine.access_token, null,
                          { device_id: device.device_id })).status).toBe(404);
    expect((await devices(theirs)).devices).toHaveLength(1);
  });
});

describe("a device's report", () => {
  /** The device's report posted with `key`, from `origin` if any. */
  function post(key: string, body: unknown, origin?: string): Promise<Response> {
    return call(new Request(url("/device/report"), {
      method: "POST", body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
                 ...origin === undefined ? {} : { Origin: origin } } }));
  }

  it("answers its attach's signin-check by the device's key, never a page's, and is refused " +
     "for a key the directory does not hold or a check gone", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 1, "the signin-check frame");
    const check = JSON.parse(socket.seen[1]!) as { type: string; epoch: number };
    expect(check.type).toBe("signin-check");
    const body = { epoch: check.epoch, capacity: 2, runs: [],
                   signins: [{ engine: "claude-code", signed_in: true }],
                   installed: ["claude-code"], hooks: false };
    expect((await post(device.device_key, body, ORIGIN)).status).toBe(403);
    expect((await post("ta_key_0000000000000000_" + "a".repeat(43), body)).status).toBe(401);
    const answered = await post(device.device_key, body, "null");
    expect([answered.status, await answered.json()])
      .toEqual([200, { runs: 0, cancelled: 0 }]);
    const stale = await post(device.device_key, { ...body, epoch: check.epoch - 1 });
    expect([stale.status, (await stale.json<{ code: string }>()).code]).toEqual([403, "conflict"]);
    expect((await post(device.device_key, { ...body, capacity: -1 })).status).toBe(400);
  });

  it("takes a report at every bound's ceiling through the doors' cap, and one byte past the " +
     "cap is too large", async () => {
    const app = await signInApp({ owner: owner() });
    const device = await paired(app);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 1, "the signin-check frame");
    const check = JSON.parse(socket.seen[1]!) as { epoch: number };
    // Every run at its widest, none the object holds, so each is answered its cancel.
    const runs = Array.from({ length: RUNS_CEILING }, (_, n) =>
      ({ run_id: `run_${n.toString(16).padStart(32, "0")}`, epoch: Number.MAX_SAFE_INTEGER }));
    const body = { epoch: check.epoch, capacity: RUNS_CEILING, runs,
                   signins: [{ engine: "claude-code", signed_in: true }],
                   installed: [...served().keys()], hooks: true, confined: "launcher_missing" };
    expect(new TextEncoder().encode(JSON.stringify(body)).byteLength)
      .toBeLessThanOrEqual(DEVICE_REPORT_MAX);
    const answered = await post(device.device_key, body);
    expect([answered.status, await answered.json()])
      .toEqual([200, { runs: 0, cancelled: RUNS_CEILING }]);
    const past = await call(new Request(url("/device/report"), {
      method: "POST", body: " ".repeat(DEVICE_REPORT_MAX + 1),
      headers: { Authorization: `Bearer ${device.device_key}`,
                 "Content-Type": "application/json" } }));
    expect(past.status).toBe(413);
  });
});

describe("a protected install's helper, through the doors (device-root-install.md §12)", () => {
  function reported(key: string, text: string, signature?: string): Promise<Response> {
    return call(new Request(url("/device/report"), {
      method: "POST", body: text,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
                 ...signature === undefined ? {} : { [REPORT_SIGNATURE_HEADER]: signature } } }));
  }

  it("spells a helper's key by its fingerprint: four groups of four, base32 of its SHA-256",
     () => {
    // Bytes 0 to 31 as the key; the fingerprint worked out apart from `helperFingerprint`, by
    // Python's `base64.b32encode(hashlib.sha256(key).digest()[:10])`.
    expect(helperFingerprint("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"))
      .toBe("MMG4-2KLG-YQZW-NEIS");
    expect(helperFingerprint("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwd")).toBeNull();
    expect(helperFingerprint("not a key")).toBeNull();
  });

  it("claims a helper's pairing by its proof, and takes its report only signed over the " +
     "bytes sent", async () => {
    const app = await signInApp({ owner: owner() });
    const held = await deviceKey();
    const asked = await (await appPost("devices/pair", app.access_token, null,
      { name: "Studio", os: "linux", key: held.key, helper: true })).json<{
        device_code: string; user_code: string }>();
    expect((await devices(app)).pairings)
      .toEqual([expect.objectContaining({ fingerprint: helperFingerprint(held.key) })]);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const claimed = await pairPoll(asked.device_code, held);
    expect(claimed.status).toBe(200);
    const device = await claimedDevice(claimed, held);
    const socket = link(await open(device.device_key));
    await until(() => socket.seen.length > 1, "the signin-check frame");
    const epoch = (JSON.parse(socket.seen[1]!) as { epoch: number }).epoch;
    // Laid out as no re-serializing would: the signature is over the bytes sent.
    const text = JSON.stringify({ epoch, capacity: 2, runs: [],
                                  signins: [{ engine: "claude-code", signed_in: true }],
                                  installed: ["claude-code"], hooks: true,
                                  parent_tier: ["claude-code"], install: "proven" }, null, 1);
    const signature = await held.sign(reportMessage(device.device_id, epoch, sha256Hex(text)));
    // Unsigned, signed over other bytes, or naming `signed` itself: refused.
    expect((await reported(device.device_key, text)).status).toBe(400);
    expect((await reported(device.device_key, text.replace('"capacity": 2', '"capacity": 3'),
                           signature)).status).toBe(400);
    expect((await reported(device.device_key, JSON.stringify(
      { ...JSON.parse(text), signed: { signature, body_sha256: sha256Hex(text) } }))).status)
      .toBe(400);
    const taken = await reported(device.device_key, text, signature);
    expect([taken.status, await taken.json()]).toEqual([200, { runs: 0, cancelled: 0 }]);
  });

  it("deletes the key of the device a helper's claim replaces, which then opens nothing",
     async () => {
    const app = await signInApp({ owner: owner() });
    const old = await paired(app, "Laptop");
    const held = await deviceKey();
    const asked = await (await appPost("devices/pair", app.access_token, null,
      { name: "Laptop", os: "linux", key: held.key, helper: true, replaces: old.device_id }))
      .json<{
        device_code: string; user_code: string }>();
    expect((await devices(app)).pairings)
      .toEqual([expect.objectContaining({ fingerprint: helperFingerprint(held.key),
                                          replaces: "Laptop" })]);
    expect((await answer(app, asked.user_code, true)).status).toBe(200);
    const claimed = await pairPoll(asked.device_code, held);
    expect(claimed.status).toBe(200);
    expect((await devices(app)).devices.map((device) => device.device_id))
      .toEqual([(await claimed.json<{ device_id: string }>()).device_id]);
    expect(await refused(await open(old.device_key))).toBe(DEVICE_CLOSE.unknown[0]);
  });
});
