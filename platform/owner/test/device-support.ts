/**
 * A paired device as the owner's object sees it (`devices.ts`, `runs.ts`): paired, its socket
 * attached through the binder's upgrade, its report, and runs placed and launched at it. The
 * device-run tests' and the device egress tests' one fixture.
 */
import { env } from "cloudflare:workers";
import { expect } from "vitest";

import { until } from "../../ci/workerd";
import {
  claimMessage, DEVICE_SOCKET_URL, type DeviceReport, reportMessage,
} from "../../contract/src/device";
import { sha256Hex } from "../../contract/src/digest";
import { randomHex } from "../../contract/src/ids";
import { verifyToken } from "../../contract/src/routing-mac";
import { BINDING_HEADER } from "../../contract/src/socket-shape";
import { served } from "../../sources/src/served";
import type { Binding, SandboxToken } from "../../contract/src/binding";
import type { SandboxStart } from "../../contract/src/sandbox";
import type { RunReceipt } from "../src/runs";
import type { Gated } from "./gateway-support";
import { signedIn } from "./ledger-support";
import { drainDue } from "./support";

/** An agent on Claude Code, which a plan signed in on the owner's computer runs. */
export const CLAUDE = Object.freeze({ engine: "claude-code", scopes: [] });

/** A frame down a device's socket, as the device reads it. */
export type Frame = { readonly type: string } & Record<string, unknown>;

/** A device's socket, as its link holds it: the frames down it, in order. */
export interface Link {
  readonly ws: WebSocket;
  readonly frames: Frame[];
  /** The lease epoch its attach's `signin-check` named. */
  readonly check: number;
}

/** A protected install's helper as a test holds it: its Ed25519 key, the public half sent. */
export interface Helper {
  readonly key: string;
  sign(message: string): Promise<string>;
}

/** Bytes in base64url, as the helper's keys and signatures are sent. */
function base64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-")
    .replace(/\//g, "_").replace(/=+$/, "");
}

/** A fresh helper: its keypair made here, as the helper makes its own at its first start. */
export async function helper(): Promise<Helper> {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true,
                                               ["sign", "verify"]) as CryptoKeyPair;
  return {
    key: base64url(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer),
    sign: async (message) => base64url(await crypto.subtle.sign(
      { name: "Ed25519" }, pair.privateKey, new TextEncoder().encode(message))),
  };
}

/** The hash of a device key's secret as a claim names it: the object keeps none of it. */
export const SECRET_HASH = sha256Hex("a device key's secret");

/**
 * `held`'s claim of the pairing of code hash `code`: the hash of its key's secret, and its
 * proof over both (`claimMessage`).
 */
export async function claimOf(held: Helper, code: string, secretHash = SECRET_HASH):
    Promise<{ secret_hash: string; proof: string }> {
  return { secret_hash: secretHash, proof: await held.sign(claimMessage(code, secretHash)) };
}

/** Each device's helper, by its id: the key its reports are signed with (`report`). */
const helpers = new Map<string, Helper>();

/**
 * A device paired in the object: asked, approved in the owner's session, claimed with its
 * key's proof. By its own helper, unless `app` (then by a key the app made for it): the
 * helper's key in the pairing, its reports signed. Its id is `key`, a new one unless given.
 */
export async function paired(r: Gated, name = "Desk", app = false,
                             key = randomHex(8)): Promise<string> {
  const held = await helper();
  const asked = await r.stub.devicePair(r.bind(), {
    name, os: "linux", key: held.key, ...app ? {} : { helper: true } });
  const code = verifyToken(env.ROUTING_KEYRING, "pair", asked.device_code)!.hash;
  await r.stub.devicePairAnswer(r.bind({ session: (await r.stub.sessionOpen(
    r.bind({ authenticated_at: signedIn() }))).session }),
                                { user_code: asked.user_code, approve: true });
  expect(await r.stub.devicePairClaim({ code, key_id: key, ...await claimOf(held, code) }))
    .toMatchObject({ state: "paired", device_id: key });
  if (!app) {
    helpers.set(key, held);
  }
  return key;
}

/**
 * `body` as the doors hand the object a device's report: with its helper's signature and the
 * body's digest (`signed`) when its device is helper-held.
 */
export async function signedReport(device: string, body: Record<string, unknown>):
    Promise<Record<string, unknown>> {
  const held = helpers.get(device);
  if (held === undefined) {
    return body;
  }
  const digest = sha256Hex(JSON.stringify(body));
  return { ...body, signed: { body_sha256: digest, signature: await held.sign(
    reportMessage(device, body["epoch"] as number, digest)) } };
}

/** The device's key's binding, as the binder makes it. */
export function keyed(r: Gated, device: string): Binding {
  const { owner } = r.bind();
  return { owner, caller: owner, origin: null, device };
}

/** The device's socket attached, through the binder's upgrade, its first two frames read. */
export async function attach(r: Gated, device: string): Promise<Link> {
  const response = await r.stub.fetch(new Request(DEVICE_SOCKET_URL, { headers: {
    Upgrade: "websocket", [BINDING_HEADER]: JSON.stringify(keyed(r, device)) } }));
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const frames: Frame[] = [];
  ws.accept();
  ws.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data))));
  await until(() => frames.length >= 2, "the attached and signin-check frames");
  expect(frames.map((frame) => frame.type)).toEqual(["attached", "signin-check"]);
  return { ws, frames, check: frames[1]!["epoch"] as number };
}

/**
 * The device's report of its attach's check: Claude Code signed in, every engine installed
 * and hooks carried, from a proven protected install that keeps each run to its own paths (a
 * device that takes any run), and
 * `runs` it holds.
 */
export async function report(r: Gated, device: string, link: Link,
                             extra: Partial<DeviceReport> = {}, before = false) {
  const body = {
    epoch: link.check, capacity: 4, runs: [],
    signins: [{ engine: "claude-code", signed_in: true }],
    installed: [...served().keys()], hooks: true, parent_tier: [...served().keys()],
    install: "proven" as const, confined: "held" as const, ...extra };
  // A runner from before the protected install names none.
  const { install: _, ...bare } = body;
  const sent = await signedReport(device, before ? bare : body);
  return r.stub.deviceReport(keyed(r, device), sent as unknown as DeviceReport);
}

/**
 * A message to `agent` from the owner's app, in a new conversation or `conversation`, on the
 * same control record every other call of the test hands (every sign-in switched on), so the
 * record kept never changes and rings nothing of its own.
 */
export function submit(r: Gated, agent: string, conversation?: string): Promise<RunReceipt> {
  return r.stub.agentSubmit(r.bind(), {
    message: "do the thing", client_send_id: `send-${randomHex(8)}`, agent_id: agent,
    ...conversation === undefined ? {} : { conversation_id: conversation } });
}

/** `run` as it stands now. */
export async function status(r: Gated, run: RunReceipt): Promise<RunReceipt> {
  return await r.stub.agentStatus(r.bind(), { run_id: run.run_id }) as RunReceipt;
}

/** A door that changes the lane's rows, then the lane's due jobs run. */
export async function lanePass(r: Gated): Promise<void> {
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

/** The launch frames down `link`, by run. */
export function launched(link: Link): string[] {
  return link.frames.filter((frame) => frame.type === "launch")
    .map((frame) => (frame["start"] as { run: string }).run);
}

/** The cancel frames down `link`, by run. */
export function cancelled(link: Link): string[] {
  return link.frames.filter((frame) => frame.type === "cancel")
    .map((frame) => frame["run"] as string);
}

/**
 * A run of `agent` placed at `device`, launched down `link`: its receipt, its epoch and its
 * start as its launch carried it.
 */
export async function placedAt(r: Gated, device: string, link: Link, agent = "main",
                               conversation?: string):
    Promise<{ run: RunReceipt; epoch: number; start: SandboxStart }> {
  const run = await submit(r, agent, conversation);
  expect(run).toMatchObject({ place: `device:${device}`, credential: "vendor_login",
                              engine: "claude-code" });
  await until(() => launched(link).includes(run.run_id), "the launch frame");
  const start = link.frames.find((frame) => frame.type === "launch"
    && (frame["start"] as { run: string }).run === run.run_id)!["start"] as SandboxStart;
  expect(start.authority).toBe("owner");
  expect((start as Partial<SandboxStart>).tokens).toBeUndefined();
  return { run, epoch: start.lease.epoch, start };
}

/** What the doors' directory holds of the device's key: its secret's SHA-256, any 64 hex. */
export const KEY_HASH = "b".repeat(64);

/** A device's run's token of `kind`, as the doors make it from its key and its secret. */
export function deviceToken(kind: "device" | "device_sync", device: string,
                            secret: string): SandboxToken {
  return { kind, device, token: KEY_HASH, secret: sha256Hex(secret) } as SandboxToken;
}

/** The owner's own binding's parts, which a device's run's calls carry. */
export function owned(r: Gated): Pick<Binding, "owner" | "caller" | "origin"> {
  const { owner } = r.bind();
  return { owner, caller: owner, origin: null };
}

/** A run's call at its own doors (MCP, events, decide) by `sandbox`. */
export function asRun(r: Gated, sandbox: SandboxToken, run: string): Binding {
  return { ...owned(r), sandbox, run } as Binding;
}

/** A call at the sync doors, or the egress doors, by `sandbox`. */
export function asToken(r: Gated, sandbox: SandboxToken): Binding {
  return { ...owned(r), sandbox } as Binding;
}
