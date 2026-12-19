/**
 * A paired device's doors (ADR-040 decision 8; `docs/decisions/untangle-2026-11/device-door.md`),
 * on the doors' public host, and the owner app's routes that pair and revoke one.
 *
 * - **Pairing** (RFC 8628's shape, but for its `expires_in`: a pairing lives as its row).
 *   The desktop app, signed in as the first-party `desktop` client, asks for a pairing
 *   (`devices/pair`, the owner's `devicePair`), naming the key its device holds: it is answered
 *   a device code, a user code, where the owner answers it (`verification_uri`, and the same
 *   with the code, `verification_uri_complete`) and `interval`. The owner approves or denies it
 *   in the app, in their own session (`devices/answer`), and may withdraw it until it is
 *   claimed. The device polls `DEVICE_TOKEN_PATH` with `{ device_code, secret_hash, proof }`:
 *   the hash of a key secret it made and holds alone, and its key's signature over the code's
 *   hash and that hash (`contract/src/device.ts` `deviceClaim`). The code's MAC is verified
 *   here before any object is reached (a `pair` routing-MAC token), a fresh key id is offered,
 *   and the object's `devicePairClaim` answers RFC 8628's `authorization_pending`,
 *   `slow_down`, `access_denied` or `expired_token` (the pairing gone; each a `400`, as RFC
 *   8628 §3.5 answers them), or the device it now is: then the key's directory entry is
 *   written with the device's secret hash, and the device's id answered, its key that id's
 *   with its own secret. No secret of a device's key crosses the doors, so a poll's body copied
 *   and sent again claims only a key it cannot present. A claim whose answer was lost is
 *   answered again when its device polls again: the same device, its entry written again
 *   with the same hash (`untangle-2026-11/pairing-claim-retry.md`). A code that does not verify
 *   is `invalid_grant` (RFC 6749 §5.2). A device that gives its pairing up POSTs
 *   `{ device_code }` to `DEVICE_CANCEL_PATH`, and the object's `devicePairCancel` ends it:
 *   answered `200` whether or not it stood, as RFC 7009 §2.2 answers a revocation; a device a
 *   claimed one made, which its device never held, is revoked with it, and its key's directory
 *   entry deleted here.
 * - **The link.** `GET DEVICE_PATH`, a WebSocket upgrade whose bearer is the device's key,
 *   checked as an API key is (`verifiedKey`), forwarded by the binder to the object's
 *   `fetch` (`deviceSocketRequest`). A WebSocket client reads no refused handshake's status
 *   (WHATWG's failure is a bare `1006`, Chromium's `net.WebSocket` too), so the two refusals
 *   the device acts on are said in a socket closed at once (`closedSocket`): the object's
 *   `device_revoked` (its row is gone, strongly consistent) as `DEVICE_CLOSE.revoked`, and a
 *   key the directory does not hold as `DEVICE_CLOSE.unknown`, never "revoked": the directory
 *   is KV, a routing hint that lags a claim, so the device retries it until `KEY_SETTLED_S`
 *   past its claim. Any other answer is returned as it is.
 * - **The report** (`DEVICE_REPORT_PATH`), the device's answer to its attach's `signin-check`:
 *   its key the bearer, as the socket's, its body bounded here and held to its parts' bounds
 *   by the object (`deviceReport`). What a device reports goes up over HTTPS, never its link.
 *   A protected install's helper signs it (`REPORT_SIGNATURE_HEADER`): its signature and the
 *   body's SHA-256, taken here over the text as sent, go to the object as `signed`, which
 *   checks it against the helper's key (`device-root-install.md` §12).
 * - **A helper's pairing** names the helper's public key as its key, and the device it
 *   replaces, if any. A claim that replaces a device has its key's directory entry deleted
 *   here, as a revoke's.
 * - **Revoke** (`devices/revoke`): the object first (`deviceRevoke`: the row gone, its runs
 *   settled `unknown`, its socket closed), then the key's directory entry.
 *
 * The device's doors read the maintenance gate as the owner app's socket does.
 */
import {
  DEVICE_CANCEL_PATH, DEVICE_CLOSE, DEVICE_REPORT_MAX, DEVICE_REPORT_PATH, DEVICE_TOKEN_PATH,
  REPORT_SIGNATURE_HEADER,
} from "../../contract/src/device";
import { keyed } from "../../contract/src/checks";
import { HEX16, HEX64, randomHex } from "../../contract/src/ids";
import { sha256Hex } from "../../contract/src/digest";
import { ORIGIN } from "../../contract/src/identity";
import type { JsonBody } from "../../contract/src/owner";
import { Refusal, refusalOf } from "../../contract/src/refusal";
import { SOCKET_FAILED } from "../../contract/src/socket-shape";

import { ownEntry, verifiedKey } from "./api-keys";
import { type Bound, bindDevice, deviceSocketRequest, pairCode } from "./binder";
import { APP_PATH } from "./config";
import { ownerRead } from "./control";
import { deleteKey, putKey } from "./directory";
import type { DoorsEnv } from "./env";
import { boundedText, jsonObject, parsedObject } from "./kit";

/** Where the owner answers a pairing: the owner app's devices screen. */
export const DEVICES_PAGE = `${ORIGIN}${APP_PATH}#devices`;

/** The longest poll or cancel body: a device code, its key's proof, and their JSON. */
const POLL_MAX = 4096;

function oauthError(error: string, status = 400): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * The device's doors on the public host: its socket, its report, and its pairing's poll and
 * cancel.
 */
export function serveDevice(request: Request, env: DoorsEnv): Promise<Response> {
  const path = new URL(request.url).pathname;
  return path === DEVICE_TOKEN_PATH ? poll(request, env)
    : path === DEVICE_CANCEL_PATH ? cancel(request, env)
      : path === DEVICE_REPORT_PATH ? report(request, env) : socket(request, env);
}

/**
 * A device's report, its answer to its attach's `signin-check` (`deviceReport`): `POST`, the
 * device's key its bearer as the socket's is, its body at most `DEVICE_REPORT_MAX` bytes of
 * JSON, which the object holds to its bounds. A native client's, never a page's: an `Origin`
 * other than Chromium's `null` is refused. A key the directory does not hold is `401`.
 */
async function report(request: Request, env: DoorsEnv): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ error: "a device's report is a POST" }, { status: 405 });
  }
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "null") {
    return Response.json({ error: "origin not allowed" }, { status: 403 });
  }
  const key = await verifiedKey(env, request);
  if (key === null) {
    return Response.json({ error: "no paired device has this key" }, { status: 401 });
  }
  const text = await boundedText(request, DEVICE_REPORT_MAX);
  const body = parsedObject(text);
  if (body instanceof Response) {
    return body;
  }
  // `signed` is the doors' word alone: a body naming it is refused.
  if (Object.hasOwn(body, "signed")) {
    return Response.json({ error: "a device's report names no signed field" }, { status: 400 });
  }
  const signature = request.headers.get(REPORT_SIGNATURE_HEADER);
  const report = signature === null ? body
    : { ...body, signed: { signature, body_sha256: sha256Hex(text!) } };
  const bound = bindDevice(env, key.keyId, key.entry);
  try {
    await ownerRead(env, bound.binding.owner);
    return Response.json(await bound.stub.deviceReport(bound.binding, report),
                         { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal !== null) {
      return Response.json({ error: refusal.message, code: refusal.code },
                           { status: refusal.status });
    }
    console.error("a device's report failed past the doors");  // no ids, no text
    return Response.json({ error: "server_error" }, { status: 500 });
  }
}

/**
 * A device's own body at its pairing's door, never a page's: a `POST` of no `Origin`, its JSON
 * object at most `POLL_MAX` bytes of exactly `fields`; else its refusal.
 */
async function deviceBody(request: Request, fields: readonly string[]):
    Promise<JsonBody | Response> {
  if (request.method !== "POST") {
    return oauthError("invalid_request", 405);
  }
  if (request.headers.get("Origin") !== null) {
    return oauthError("invalid_request", 403);
  }
  let body: JsonBody | Response;
  try {
    body = await jsonObject(request, POLL_MAX);
  } catch {
    return oauthError("invalid_request");
  }
  return body instanceof Response || !keyed(body, fields) ? oauthError("invalid_request") : body;
}

/**
 * A device's poll of its pairing, with its device code, the hash of the key secret it made,
 * and its key's proof over both (`claimMessage`).
 */
async function poll(request: Request, env: DoorsEnv): Promise<Response> {
  const body = await deviceBody(request, ["device_code", "proof", "secret_hash"]);
  if (body instanceof Response) {
    return body;
  }
  const secretHash = body["secret_hash"];
  if (typeof secretHash !== "string" || !HEX64.test(secretHash)) {
    return oauthError("invalid_request");
  }
  const code = pairCode(env, body["device_code"]);
  if (code === null) {
    return oauthError("invalid_grant");
  }
  try {
    await ownerRead(env, code.owner);
    const claimed = await code.claim({ key_id: randomHex(8), secret_hash: secretHash,
                                       proof: body["proof"] });
    if (claimed.state !== "paired") {
      return oauthError(claimed.state);
    }
    // The device's id is the one this poll offered, or, on a retry, the one its first claim
    // made; its key's secret is the device's own, which its proof bound to this hash.
    const device = claimed.device_id!;
    await putKey(env, device, { o: code.owner, h: secretHash,
                                c: Math.floor(Date.now() / 1000) });
    // The device it replaced is revoked at the object: its key opens nothing from here on.
    if (claimed.replaced !== undefined) {
      await deleteKey(env, claimed.replaced);
    }
    return Response.json({ device_id: device, name: claimed.name },
                         { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal !== null) {
      return Response.json({ error: refusal.message }, { status: refusal.status });
    }
    console.error("a device's poll failed past the doors");  // no ids, no text
    return oauthError("server_error", 500);
  }
}

/**
 * A device's cancel of its pairing, with its device code (RFC 7009's shape): `200` whether or
 * not a pairing stood, so the device forgets the code either way; a code that does not verify
 * is `invalid_grant`, which names no pairing either.
 */
async function cancel(request: Request, env: DoorsEnv): Promise<Response> {
  const body = await deviceBody(request, ["device_code"]);
  if (body instanceof Response) {
    return body;
  }
  const code = pairCode(env, body["device_code"]);
  if (code === null) {
    return oauthError("invalid_grant");
  }
  try {
    await ownerRead(env, code.owner);
    const ended = await code.cancel();
    if (ended.revoked !== undefined) {
      await deleteKey(env, ended.revoked);
    }
    return Response.json({}, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal !== null) {
      return Response.json({ error: refusal.message }, { status: refusal.status });
    }
    console.error("a device's cancel failed past the doors");  // no ids, no text
    return oauthError("server_error", 500);
  }
}

/** A device's socket: its key the upgrade's bearer, forwarded to its owner's object. */
async function socket(request: Request, env: DoorsEnv): Promise<Response> {
  if (request.method !== "GET" || new URL(request.url).search !== "") {
    return Response.json({ error: "the device door takes a WebSocket upgrade" }, { status: 405 });
  }
  if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket") {
    return Response.json({ error: "the device door takes a WebSocket upgrade" }, { status: 426 });
  }
  // A native client's own socket, never a page's: Chromium's WebSocket, which the desktop app
  // opens (`net.WebSocket`), always sends an `Origin`, `null` when it is given none, and no
  // page's WebSocket can send the bearer key this door takes.
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "null") {
    return Response.json({ error: "origin not allowed" }, { status: 403 });
  }
  const key = await verifiedKey(env, request);
  if (key === null) {
    return closedSocket(DEVICE_CLOSE.unknown);
  }
  const bound = bindDevice(env, key.keyId, key.entry);
  try {
    await ownerRead(env, bound.binding.owner);
    const answer = await bound.stub.fetch(deviceSocketRequest(bound));
    if (answer.status === 101 || (answer.headers.get("Content-Type") ?? "")
      .split(";")[0] !== "application/json") {
      return answer;
    }
    const said = await answer.clone().json<{ code?: unknown }>();
    return said.code === "device_revoked" ? closedSocket(DEVICE_CLOSE.revoked) : answer;
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal !== null) {
      return Response.json({ error: refusal.message }, { status: refusal.status });
    }
    console.error("a device socket's upgrade failed past the doors");  // no ids, no text
    return Response.json({ error: SOCKET_FAILED }, { status: 500 });
  }
}

/** An upgrade answered by a socket closed at once, with `close`'s code and reason. */
function closedSocket([code, reason]: readonly [number, string]): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

// -- The owner app's routes ---------------------------------------------------------------

/** A pairing asked for by the desktop app, with where the owner answers it. */
export async function pairDevice({ binding, stub }: Bound, request: unknown) {
  const { name, os, key, helper, replaces } = (request ?? {}) as {
    name?: unknown; os?: unknown; key?: unknown; helper?: unknown; replaces?: unknown };
  const asked = await stub.devicePair(binding, {
    name: name as string, os: os as string, key: key as string,
    ...helper === undefined ? {} : { helper: helper as boolean },
    ...replaces === undefined ? {} : { replaces: replaces as string } });
  return { device_code: asked.device_code, user_code: asked.user_code,
           verification_uri: DEVICES_PAGE,
           verification_uri_complete: `${DEVICES_PAGE}/${encodeURIComponent(asked.user_code)}`,
           interval: asked.interval };
}

/**
 * A device revoked: the object first, so its key opens nothing at once, then the key's
 * directory entry, only once the object held the id as one of its devices: an API key's id,
 * which shares the directory's `k:` entries, is not found here, and another owner's key too,
 * nothing of either touched.
 */
export async function revokeDevice(env: DoorsEnv, { binding, stub }: Bound, request: unknown) {
  const id = (request as { device_id?: unknown } | null)?.device_id;
  const entry = typeof id === "string" && HEX16.test(id)
    ? await ownEntry(env, binding.owner, id) : null;
  const done = await stub.deviceRevoke(binding, { device_id: id as string });
  if (!done.revoked) {
    throw new Refusal("not_found", "no paired device has this id");
  }
  if (entry !== null) {
    await deleteKey(env, done.device_id);
  }
  return done;
}
