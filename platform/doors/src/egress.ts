/**
 * The egress door (gateway research §5.4 step 4):
 * `egress.tinyassets.io/r/<run>/<secret>/c/<connection>/*`, where a run's model clients send
 * their providers' own APIs with placeholder keys (the contract's `sandboxEnv`). The run in
 * the path is what the object holds the call to (that run's own connection), and
 * the run's own secret beside it is what lets a call act as that run: only the run's CLI
 * holds its URLs. The same host serves each run's MCP door (`/r/<run>/<secret>/mcp`), the
 * runs' decide door (`/decide`, a run's CLI's hook's, by its credential), and the runner's
 * own doors, by the runner's secret (`x-ta-runner`), which no CLI holds: a run's event door
 * (`/r/<run>/events`) and the engines' sign-in report (`/signin`), all by the same egress
 * token.
 *
 * 1. **The identity.** E2B's transform sets the sandbox's egress token (`x-ta-sandbox`)
 *    and the egress generation its network was made under (`x-ta-network-generation`)
 *    outside the VM. The token names its owner and carries a MAC under a kid of the routing
 *    keyring (`routing-mac.ts`), verified here before any stub call: a missing, malformed,
 *    forged or altered one is refused before any object is reached, and the placeholder key
 *    is never read. No directory is read: the owner's object checks the secret's hash, its
 *    lease and the lease's expiry, strongly consistent. Then the maintenance gate.
 * 2. **Admission**, at the owner's object (`egressOpen`): the lease, the generations, the
 *    connection, its sealed endpoints, the metered call, its declared length and the rate;
 *    or a refusal's fixed code and receipt. The door reads none of the body.
 * 3. **Forward**: the request, its path after `/c/<connection>` and its body as the stream
 *    it came as, to the gateway's egress entrypoint (`EGRESS.forward`), metered: the gateway
 *    parses a model call's body once and calls back `reserve` (egress shape research, A′),
 *    which the door answers with the object's `egressReserve`, the call's charge for the
 *    model and tier that parse read; the call is then held to the charge's output cap and
 *    the body length it was admitted by, its every inbound
 *    credential (the placeholder with them) stripped and the sealed one injected. A refused
 *    reserve is answered with the object's own code and receipt. The provider's answer
 *    streams back as it comes, but for the gateway's own headers (`x-ta-resealed`, which goes
 *    to the settle; one that does not parse is the gateway's bug, and fails the call).
 * 4. **Settle** (`egressSettle`), once, on every end, after any reserve the door sent, with
 *    the bytes this door streamed and the gateway's metered outcome, from the gateway's
 *    answer whenever it comes (`spendOf`: `unknown` unless the answer completed or was a
 *    refusal, `refusedStatus`, which settles by its status however much of it was read, the
 *    gateway's own to a call stopped before it was sent among them): `complete`,
 *    `aborted` (the client stopped reading, or left before the answer), `failed` (the
 *    gateway failed), `deadline` (`EGRESS_DEADLINE_S`, the gateway's own bound, kept here
 *    too) or `ended` (the object's end signal: a policy write, a suspension, a revoke, the
 *    lease's close or the owner's erasure; a signal that errors is an end as well). The
 *    settle is registered with `waitUntil` the moment the call is admitted, so no end is
 *    dropped, and goes through a fresh stub, with one retry, so an object that reset
 *    mid-stream still settles. Every stop aborts the provider's request too.
 *
 * The door bills CPU only while the bytes flow; the owner's object does no work meanwhile,
 * but stays resident while it holds the stream's end signal. A sandbox token reaches no
 * other door: the other doors serve the public host alone, and the object refuses the
 * sandbox binding at every door but the egress doors.
 */
import {
  type EgressService, type MeterOutcome, outcomeOf, refusedStatus, type Reservation,
  type Reserve, UNKNOWN_OUTCOME,
} from "../../contract/src/gateway";
import { hand } from "../../contract/src/handed";
import {
  DECIDE_HEADER, decideCredential, DEVICE_HEADER, EGRESS_BEAT_S, EGRESS_ORIGIN, egressDoor,
  GENERATION_HEADER, generationIn, type Outcome, RESEALED_HEADER, RUN_HEADER, RUNNER_HEADER,
  SANDBOX_HEADER, SYNC_DOORS, SYNC_HEADER, type SyncDoor,
} from "../../contract/src/egress";
import { HEX64 } from "../../contract/src/ids";
import type { JsonBody, SettleSent } from "../../contract/src/owner";
import { EGRESS_BODY_MAX, EGRESS_DEADLINE_S, SYNC_BODY_MAX } from "../../contract/src/limits";
import { EVENTS_BODY_MAX, eventsBounded } from "../../contract/src/run-events";
import { type EgressCode, faultOf, Refusal, refusalOf } from "../../contract/src/refusal";

import {
  type Bound, bindDeviceCall, bindDeviceRun, bindDeviceSync, bindRun, bindSandbox, bindSync,
  deviceToken, type Presented, rebound,
} from "./binder";
import { verifiedOf } from "./api-keys";
import type { DoorsEnv } from "./env";
import { ownerRead } from "./control";
import { answer, jsonObject } from "./kit";
import { LEASE_LIVED, verifyToken } from "../../contract/src/routing-mac";
import { serveMcp } from "./mcp";
import { answered, asEgress, asEgressFault } from "./refused";

/** The run's own secret: its path's, else its header's, else none (refused by the object). */
function secretOf(request: Request, inPath: string | undefined): string | undefined {
  if (inPath !== undefined) {
    return inPath;
  }
  const header = request.headers.get(RUN_HEADER);
  return header !== null && HEX64.test(header) ? header : undefined;
}

const LENGTH = /^[0-9]{1,15}$/;
const EGRESS_DEADLINE_MS = EGRESS_DEADLINE_S * 1000;
/**
 * How long the gateway's answer and its metered outcome (`spendOf`) are waited for, together,
 * before the spend is `unknown`. The gateway answers a call the door stopped at once (each of
 * its steps before the fetch is raced on the stop, and the fetch takes it too), and writes
 * the outcome as the answer ends (`EgressGateway.forward`), or as a refusal's reset read ends
 * at its caller's cancel; the wait bounds only a gateway that never answers or never writes
 * it, and `unknown` keeps the reservation whole.
 */
export const OUTCOME_WAIT_MS = 10_000;

/**
 * The door's own refusal, by one of its codes (`EGRESS_CODES`), thrown and answered in the
 * gateway's own error shape (`refused.ts`, `asEgress`), its status and any `Retry-After` its
 * code's. The runner waits a `Retry-After` out up to its heartbeat (`HEARTBEAT_MS`, which its
 * posts keep the lease by), so a longer wait is posted again after one heartbeat.
 */
function refused(code: EgressCode): Refusal {
  return new Refusal(code);
}

/** How the door stopped a stream before its answer: its deadline, the client, the object. */
type Stop = "aborted" | "deadline" | "ended";

/** The gateway's answer to a forwarded call: the provider's, or its own, and its outcome. */
type Forwarded = Awaited<ReturnType<EgressService["forward"]>>;

/**
 * The spend of a call that ended `end`, from the gateway's own answer (`sent`), whenever it
 * comes: its metered outcome, read from its one line (`outcomeOf`), for an answer read to its
 * end, or for a refusal however much of it was read (`refusedStatus`), the gateway's own to a
 * call stopped before it was sent among them. A served answer cut early, or one that came
 * after the door stopped its call, may have cost anything up to the reservation, as may a
 * gateway that failed or never answered: `unknown`, which keeps it whole.
 */
function spendOf(sent: Promise<Forwarded>, end: Outcome): Promise<MeterOutcome> {
  const read = sent.then(({ response, outcome }): Promise<MeterOutcome> | MeterOutcome =>
    end === "complete" || refusedStatus(response.status)
      ? new Response(outcome).text().then(outcomeOf)
      : UNKNOWN_OUTCOME);
  const late = new Promise<MeterOutcome>((resolve) =>
    setTimeout(() => resolve(UNKNOWN_OUTCOME), OUTCOME_WAIT_MS));
  return Promise.race([read, late]).catch((): MeterOutcome => UNKNOWN_OUTCOME);
}

/** Settle through the stub that opened the call, then once more through a fresh one. */
async function settleOnce(env: DoorsEnv, bound: Bound, request: SettleSent):
    Promise<void> {
  const settle = hand("egress_settle", request);
  try {
    await bound.stub.egressSettle(bound.binding, settle);
  } catch (first) {
    if (refusalOf(first) !== null) {
      throw first;  // the object answered, or the runtime refused it overloaded: no retry
    }
    const again = rebound(env, bound);
    await again.stub.egressSettle(again.binding, settle);
  }
}

/**
 * The egress token E2B's transform set, verified: its MAC first, so a forged, altered or
 * sync token reaches no object, not even the gate's; then its expiry, the network's
 * generation and the maintenance gate. Its owner, hash and generation, or the refusal.
 */
async function sandboxToken(request: Request, env: DoorsEnv): Promise<Sandbox> {
  const token = request.headers.get(SANDBOX_HEADER);
  if (token === null || token === "") {
    throw refused("egress_token_missing");
  }
  const parsed = verifyToken(env.ROUTING_KEYRING, "egress", token);
  if (parsed === null) {
    throw refused("egress_token_unknown");
  }
  // A lease's token lives while its lease is renewed, which the object checks; one minted
  // with a time of its own is refused past it, reaching no object.
  if (parsed.expires !== LEASE_LIVED && parsed.expires <= Date.now() / 1000) {
    throw refused("egress_token_expired");
  }
  const generation = generationIn(request.headers.get(GENERATION_HEADER));
  if (generation === null) {
    throw refused("egress_policy_stale");
  }
  await ownerRead(env, parsed.owner);
  return { owner: parsed.owner, hash: parsed.hash, generation };
}

/**
 * Who a call on the egress host comes from: a sandbox, by the egress token E2B's transform
 * set (`sandboxToken`), or a paired device's run, by the device's key its runner adds
 * (`DEVICE_HEADER`, `device-egress.md`), verified against the doors' directory as `/device`
 * verifies it, then the maintenance gate. A call carrying both is no device's: a sandbox's
 * transform sets its token on every call out of it, and a device has none. The object then
 * holds a device's call to the device's row standing and to the run its secret is, at that
 * device (`owner-do.ts` `#deviceLease`).
 */
type Caller =
  | { readonly kind: "sandbox"; readonly sandbox: Sandbox }
  | { readonly kind: "device"; readonly owner: string; readonly device: string;
      readonly hash: string };

async function callerOf(request: Request, env: DoorsEnv): Promise<Caller> {
  return request.headers.get(DEVICE_HEADER) === null
    ? { kind: "sandbox", sandbox: await sandboxToken(request, env) }
    : deviceCallerOf(request, env);
}

/** A paired device's run's call, by the device's key it carries (`DEVICE_HEADER`), or refused. */
async function deviceCallerOf(request: Request, env: DoorsEnv):
    Promise<Extract<Caller, { kind: "device" }>> {
  if (request.headers.get(SANDBOX_HEADER) !== null) {
    throw refused("device_key_unknown");
  }
  const verified = await verifiedOf(env, request.headers.get(DEVICE_HEADER));
  if (verified === null) {
    throw refused("device_key_unknown");
  }
  await ownerRead(env, verified.entry.o);
  return { kind: "device", owner: verified.entry.o, device: verified.keyId,
           hash: verified.entry.h };
}

/** A device's run's own secret, as its call presents it (path, else `RUN_HEADER`), or refused. */
function deviceSecret(request: Request, inPath: string | undefined): string {
  const secret = secretOf(request, inPath);
  if (secret === undefined) {
    throw refused("run_secret_missing");
  }
  return secret;
}

/**
 * A run's door's binding for `caller` (its MCP door, its event door, decide): a sandbox's
 * egress token with what the call `presented` (the run's secret, or the runner's), or a
 * device's token with the run's own secret, which a device's runner presents for both.
 */
function runBound(env: DoorsEnv, caller: Caller, run: string, presented: Presented,
                  secret: () => string): Bound {
  return caller.kind === "sandbox"
    ? bindRun(env, caller.sandbox.owner, caller.sandbox.hash, caller.sandbox.generation, run,
              presented)
    : bindDeviceRun(env, caller.owner, deviceToken("device", caller.device, caller.hash,
                                                   secret()), run);
}

/** The runner's secret its call presents, or the refusal: none, or not 64 hex. */
function runnerOf(request: Request): Presented {
  const runner = request.headers.get(RUNNER_HEADER);
  if (runner === null || !HEX64.test(runner)) {
    throw refused("runner_token_missing");
  }
  return { runner };
}

/** What a sandbox's egress token verified: its owner, hash and network generation. */
interface Sandbox {
  readonly owner: string;
  readonly hash: string;
  readonly generation: number;
}

/**
 * The sandbox's JSON doors' one preamble: only the sandbox calls them, so an `Origin` (a
 * browser's) is refused; `POST`; `bound`, the door's own credential checked before the egress
 * token it is bound with; then the JSON body, to `max`. `call`'s answer, as JSON, or the
 * object's refusal with its whole message (as every refusal here), so the runner and its sync
 * agent can say what was refused and why (the used and the total of a full storage among
 * it); a path missing or of the wrong kind, or one the sandbox may not see, is its code
 * (`404`).
 */
async function sandboxDoor(request: Request, max: number, bound: () => Promise<Bound>,
                           call: (bound: Bound, body: JsonBody) => Promise<unknown>):
    Promise<Response> {
  if (request.headers.get("Origin") !== null) {
    throw refused("not_found");
  }
  if (request.method !== "POST") {
    throw refused("method_not_allowed");
  }
  const held = await bound();
  const body = await jsonObject(request, max);
  if (body instanceof Response) {
    return body;
  }
  try {
    return answer(200, await call(held, body));
  } catch (error) {
    const fault = faultOf(error);
    if (fault === null) {
      throw error;
    }
    return asEgressFault(fault);
  }
}

/** A runner's door's binding: the runner's secret, then the egress token, bound by `bind`. */
async function runnerBound(request: Request, env: DoorsEnv,
                           bind: (sandbox: Sandbox, presented: Presented) => Bound):
    Promise<Bound> {
  const presented = runnerOf(request);
  return bind(await sandboxToken(request, env), presented);
}

/** A frames post held to its frames' bounds (`eventsBounded`), or refused. */
function framesOf(body: JsonBody): JsonBody {
  if (!eventsBounded(body)) {
    throw refused("events_too_large");
  }
  return body;
}

/**
 * A run's MCP door (ADR-034 decisions 6 and 10): the table's tools but the run and mailbox
 * tools, every one held by the object to the run's grant (the `run` profile), by the run's
 * own secret. Only the engine in the sandbox calls it, so an `Origin` is refused.
 */
async function serveRunMcp(request: Request, env: DoorsEnv, run: string, secret: string):
    Promise<Response> {
  if (request.headers.get("Origin") !== null) {
    throw refused("not_found");
  }
  const caller = await callerOf(request, env);
  return serveMcp(request, runBound(env, caller, run, { secret }, () => secret), env);
}

/**
 * The runs' decide door (R5 P-hooks; `runDecide`): a run's CLI's pre-tool hook's question of a
 * tool call it saw, or the runner's of the tools that hook matches, the run named by its
 * credential (`DECIDE_HEADER`, `<run>:<secret>`), which binds it as the run's own secret
 * does. Only the sandbox calls it, so an `Origin` is refused. A hook the CLI sends itself
 * (an `http` hook) is answered in the CLI's own words (`hook`, its body as the object made
 * it); a refusal is answered with its message, which the helper hands the CLI.
 */
function serveDecide(request: Request, env: DoorsEnv): Promise<Response> {
  const named = decideCredential(request.headers.get(DECIDE_HEADER));
  if (named === null) {
    throw refused("run_secret_missing");
  }
  return sandboxDoor(request, EGRESS_BODY_MAX, async () =>
    runBound(env, await callerOf(request, env), named.run, { secret: named.secret },
             () => named.secret), async ({ binding, stub }, body) => {
    const answer = await stub.runDecide(binding, body);
    return "hook" in answer ? answer.hook : answer;
  });
}

/**
 * A run's event door (ADR-034 decision 10), the runner's `POST` of its frames and its end
 * (`runEvents`), and a sign-in's, the runner's `ta.signin` frames of the
 * vendor's own sign-in it drives (`signinEvents`): each by the runner's secret, each frame
 * and the post bounded (`EVENTS_BODY_MAX`, `EVENT_FRAMES_MAX`, `FRAME_UNITS_MAX`). For a
 * sign-in the object keeps the latest prompt, renews the lease and relays each frame to the
 * owner's app sockets.
 */
function serveEvents(request: Request, env: DoorsEnv,
                     door: { run: string } | { signin: string }): Promise<Response> {
  return sandboxDoor(request, EVENTS_BODY_MAX, async () => {
    const caller = await callerOf(request, env);
    if (caller.kind === "device") {
      // A device's runner posts its run's events by the run's own secret; a sign-in's
      // frames are a sandbox's alone (a device reports its sign-ins, `/device/report`).
      if (!("run" in door)) {
        throw refused("not_found");
      }
      return runBound(env, caller, door.run, {}, () => deviceSecret(request, undefined));
    }
    const { sandbox } = caller;
    const presented = runnerOf(request);
    return "run" in door
      ? bindRun(env, sandbox.owner, sandbox.hash, sandbox.generation, door.run, presented)
      : bindSandbox(env, sandbox.owner, sandbox.hash, sandbox.generation, presented);
  }, async ({ binding, stub }, body) => {
    const frames = framesOf(body);
    return "run" in door ? stub.runEvents(binding, frames)
      : stub.signinEvents(binding, { id: door.signin, frames: frames["frames"],
                                     ...(frames["end"] === undefined ? {}
                                       : { end: frames["end"] }) });
  });
}

/**
 * The runner's report of the engines' sign-ins (`signinReport`): each engine that signs in
 * with the vendor's own login, whether its record's `status_argv` succeeded. Presence only;
 * the runner alone calls it, so an `Origin` is refused.
 */
function serveSignin(request: Request, env: DoorsEnv): Promise<Response> {
  return sandboxDoor(request, EGRESS_BODY_MAX, () => runnerBound(request, env,
    (sandbox, presented) => bindSandbox(env, sandbox.owner, sandbox.hash, sandbox.generation,
                                        presented)),
  ({ binding, stub }, body) => stub.signinReport(binding, body));
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

/** Base64 as its bytes, or null for anything else, which the object's own check refuses. */
function bytesOf(text: unknown): Uint8Array | null {
  return typeof text === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(text)
    ? new Uint8Array(Buffer.from(text, "base64")) : null;
}

/** Each item's `field` decoded from base64; anything else as sent (the object checks it). */
function decoded(items: unknown, field: string): unknown {
  if (!Array.isArray(items)) {
    return items;
  }
  return items.map((item: unknown) =>
    typeof item !== "object" || item === null || !(field in item) ? item
      : Object.fromEntries(Object.entries(item).map(([key, value]) =>
        [key, key === field ? bytesOf(value) : value])));
}

/**
 * The sync token, then the egress token of the same owner's sandbox, bound as the syncer; or
 * a device's run's, by the device's key and the run's own secret (`RUN_HEADER`).
 */
async function syncBound(request: Request, env: DoorsEnv): Promise<Bound> {
  if (request.headers.get(DEVICE_HEADER) !== null) {
    const caller = await deviceCallerOf(request, env);
    return bindDeviceSync(env, caller.owner, deviceToken("device_sync", caller.device,
                                                         caller.hash,
                                                         deviceSecret(request, undefined)));
  }
  const token = request.headers.get(SYNC_HEADER);
  if (token === null || token === "") {
    throw refused("sync_token_missing");
  }
  const parsed = verifyToken(env.ROUTING_KEYRING, "sync", token);
  if (parsed === null) {
    throw refused("sync_token_unknown");
  }
  // As the egress token: a lease's lives while its lease is renewed, which the object checks.
  if (parsed.expires !== LEASE_LIVED && parsed.expires <= Date.now() / 1000) {
    throw refused("sync_token_expired");
  }
  // From inside the sandbox: its egress token, verified as the egress doors verify it (its
  // MAC, its expiry, its generation and the gate), naming the same owner.
  const inside = await sandboxToken(request, env);
  if (inside.owner !== parsed.owner) {
    throw refused("sync_token_unknown");
  }
  return bindSync(env, parsed.owner, parsed.hash, inside.hash);
}

/**
 * The in-VM sync agent's doors, on the egress host by its sync token (`x-ta-sync`, the
 * lease's `sync` kind) together with the egress token E2B's transform sets on every HTTPS
 * call out of that sandbox: the sync token alone, taken out of the VM, reaches nothing. The
 * doors: the change feed (`changes`), a listing for a feed reset (`list`), a file's entry and
 * bytes (`read`, `chunks`), the upload of a file past an inline write (`upload_begin`,
 * `upload_chunks`, `upload_abort`: the files plane's own upload) and the fenced commit
 * (`commit`). The object holds each to its live lease and, for an outside client's sandbox,
 * to the readable set the feed is filtered by (`#syncer`), so a content door never shows a
 * path the feed would not. Bytes cross as base64; a body is bounded (`SYNC_BODY_MAX`), so
 * the runner sends more calls, not bigger ones.
 */
function serveSync(request: Request, env: DoorsEnv, door: SyncDoor): Promise<Response> {
  return sandboxDoor(request, SYNC_BODY_MAX, () => syncBound(request, env),
                     async ({ binding, stub }, body) => {
    switch (door) {
      case "changes":
      case "list":
      case "upload_begin":
      case "upload_abort":
        return stub[SYNC_DOORS[door]](binding, body);
      case "read": {
        const read = await stub[SYNC_DOORS[door]](binding, body);
        return { ...read, ...(read.inline === undefined ? {} : { inline: base64(read.inline) }) };
      }
      case "chunks": {
        const read = await stub[SYNC_DOORS[door]](binding, body);
        return { chunks: read.chunks.map(base64) };
      }
      case "commit":
        return stub[SYNC_DOORS[door]](binding, { ...body, ops: decoded(body["ops"], "inline") });
      case "upload_chunks":
        return stub[SYNC_DOORS[door]](binding, {
          ...body, chunks: decoded(body["chunks"], "bytes") });
    }
  });
}

/**
 * Serve one sandbox call; `deadlineMs` is the door's own bound on its stream. Every refusal,
 * the door's own and the object's, is answered in the gateway's own shape (`asEgress`).
 */
export function serveEgress(request: Request, env: DoorsEnv, ctx: ExecutionContext,
                            deadlineMs: number = EGRESS_DEADLINE_MS): Promise<Response> {
  return answered(asEgress, () => egress(request, env, ctx, deadlineMs));
}

async function egress(request: Request, env: DoorsEnv, ctx: ExecutionContext,
                      deadlineMs: number): Promise<Response> {
  const url = new URL(request.url);
  if (url.origin !== EGRESS_ORIGIN) {
    throw refused("not_found");
  }
  const door = egressDoor(url.pathname);
  if (door !== null && door.door !== "model" && url.search !== "") {
    throw refused("not_found");
  }
  switch (door?.door) {
    case "mcp": {
      const secret = secretOf(request, door.secret);
      if (secret === undefined) {
        throw refused("run_secret_missing");
      }
      return serveRunMcp(request, env, door.run, secret);
    }
    case "decide":
      return serveDecide(request, env);
    case "events":
      return serveEvents(request, env, { run: door.run });
    case "signin":
      return serveSignin(request, env);
    case "signin_events":
      return serveEvents(request, env, { signin: door.signin });
    case "sync":
      return serveSync(request, env, door.sync);
    case "model":
      break;
    case undefined:
      throw refused("not_found");
  }
  const caller = await callerOf(request, env);
  const secret = secretOf(request, door.secret);
  const bound = caller.kind === "device"
    ? bindDeviceCall(env, caller.owner, deviceToken("device", caller.device, caller.hash,
                                                    deviceSecret(request, door.secret)))
    : bindSandbox(env, caller.sandbox.owner, caller.sandbox.hash, caller.sandbox.generation,
                  secret === undefined ? {} : { secret });
  const { binding, stub } = bound;
  const { run, connection } = door;
  const path = `${door.path}${url.search}`;
  const length = request.headers.get("content-length");
  const bytesHint = length !== null && LENGTH.test(length) ? Number(length) : null;
  // The door reads none of the body: it streams to the gateway, which parses a model call's
  // once and asks the object to reserve it (`reserve`). Its declared length is what the
  // call is admitted by, within the gateway's own bound.
  const carries = request.method !== "GET" && request.method !== "HEAD";
  if (carries && bytesHint !== null && bytesHint > EGRESS_BODY_MAX) {
    throw refused("egress_too_large");
  }
  const opened = await stub.egressOpen(binding, hand("egress_request", {
    run, connection, method: request.method, path, bytes_hint: bytesHint }));
  if (!opened.ok) {
    return asEgress(new Refusal(opened.code, opened.message), opened.receipt);
  }
  const { reservation, blob, version } = opened;

  // From here every end settles the reservation, once, and the settle outlives the client.
  let settledDone: () => void = () => undefined;
  ctx.waitUntil(new Promise<void>((resolve) => {
    settledDone = resolve;
  }));
  const started = Date.now();
  let status: number | null = null;
  let bytes = 0;
  let resealed: unknown;
  let settled: Promise<void> | null = null;
  let stopped: Stop | null = null;
  let upstream: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const signal = opened.ended.getReader();
  const halt = new IdentityTransformStream();
  const halter = halt.writable.getWriter();
  // The door beats its open reservation while it streams, so the object settles it lost
  // within minutes once the beats stop (a deploy, a restart), never a day on.
  const beat = setInterval(() => {
    bound.stub.egressBeat(bound.binding, { reservation }).catch(() => undefined);
  }, EGRESS_BEAT_S * 1000);

  // A model call's reserve, which the gateway calls back (a stub to this function) once its
  // one parse read the body's model and tier; a refusal is kept, so the door answers the
  // object's own code and receipt, whatever the gateway or the ended stream says.
  let reserving: Promise<unknown> | null = null;
  const kept: { rejected: Response | null } = { rejected: null };
  const reserve: Reserve = (call) => {
    if (stopped !== null) {
      // A call the door stopped is never reserved: nothing will be sent for it.
      return Promise.resolve({ refused: `egress_${stopped}` });
    }
    const asked = bound.stub.egressReserve(binding, hand("egress_reserve", {
      reservation, model: call.model, tier: call.tier, fallbacks: call.fallbacks }))
      .then((reserved): Reservation => {
        if (reserved.ok) {
          return { metering: reserved.metering };
        }
        kept.rejected = asEgress(new Refusal(reserved.code, reserved.message),
                                 reserved.receipt);
        return { refused: reserved.code };
      }, (error: unknown): Reservation => {
        const answer = refusalOf(error);
        if (answer === null) {
          throw error;
        }
        kept.rejected = asEgress(answer);
        return { refused: answer.code };
      });
    reserving = asked.catch(() => undefined);
    return asked;
  };
  const forwarded = new Request(`${EGRESS_ORIGIN}${path}`, {
    method: request.method, headers: request.headers, redirect: "manual",
    body: carries ? request.body : null,
  });
  const sent = env.EGRESS.forward(binding.owner, connection, version, blob, forwarded,
                                  opened.metered ? reserve : null, halt.readable);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (end: Outcome): Promise<void> => {
    if (settled === null) {
      clearTimeout(timer);
      clearInterval(beat);
      signal.cancel().catch(() => undefined);
      halter.close().catch(() => undefined);  // the provider's request ends with the stream
      // The settle follows the reserve this door sent, so it settles the charge that reserve
      // held, whatever order the two calls reach the object in.
      settled = Promise.all([spendOf(sent, end), reserving])
        .then(([spend]) => settleOnce(env, bound, {
          reservation, outcome: end, status, bytes, spend,
          ...(resealed === undefined ? {} : { resealed }) }))
        .then(() => undefined, (error: unknown) => {
          console.error("egress settle failed; the object settles it as lost", error);
        })
        .finally(() => settledDone());
    }
    return settled;
  };
  // The object's end signal, the door's deadline and the client's leaving stop the stream.
  let stop: (end: Stop) => void = () => undefined;
  const halted = new Promise<Stop>((resolve) => {
    stop = (end) => {
      if (stopped === null && settled === null) {
        stopped = end;
        resolve(end);
        upstream?.cancel().catch(() => undefined);
        void finish(end);
      }
    };
  });
  signal.read().then(() => stop("ended"), () => stop("ended"));
  timer = setTimeout(() => stop("deadline"), deadlineMs);
  request.signal?.addEventListener("abort", () => stop("aborted"));
  // A client that left during the awaits above fired its signal before the listener was set.
  if (request.signal?.aborted) {
    stop("aborted");
  }
  let answer: Forwarded | Stop;
  try {
    answer = await Promise.race([sent, halted]);
  } catch {
    await finish("failed");
    throw refused("egress_gateway_failed");
  }
  await reserving;
  if (kept.rejected !== null) {
    // The object refused the reserve: its receipt is the call's, and nothing was sent.
    sent.then((late) => late.response.body?.cancel(), () => undefined);
    await finish(typeof answer === "string" ? answer : "failed");
    return kept.rejected;
  }
  if (typeof answer === "string") {
    sent.then((late) => late.response.body?.cancel(), () => undefined);
    await finish(answer);
    throw refused(`egress_${answer}`);
  }
  const { response } = answer;
  status = response.status;
  const headers = new Headers(response.headers);
  const reseal = headers.get(RESEALED_HEADER);
  headers.delete(RESEALED_HEADER);
  try {
    resealed = reseal === null ? undefined : JSON.parse(reseal);
  } catch {
    // The gateway's own header, malformed: its bug, so the call fails as the gateway did, and
    // the log names the header (never its value) for whoever fixes the gateway.
    console.error(`egress: the gateway's ${RESEALED_HEADER} header does not parse`);
    response.body?.cancel().catch(() => undefined);
    await finish("failed");
    throw refused("egress_gateway_failed");
  }
  if (response.body === null) {
    await finish("complete");
    return new Response(null, { status: response.status, statusText: response.statusText,
                                headers });
  }
  const reader = response.body.getReader();
  upstream = reader;
  if (stopped !== null) {
    reader.cancel().catch(() => undefined);
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        const end = stopped ?? (Date.now() - started >= deadlineMs ? "deadline" : "failed");
        await finish(end);
        controller.error(new Error(`egress_${end}`));
        return;
      }
      if (chunk.done || stopped !== null) {
        await finish(stopped ?? "complete");
        if (stopped === null) {
          controller.close();
        } else {
          controller.error(new Error(`egress_${stopped}`));
        }
        return;
      }
      bytes += chunk.value.byteLength;
      controller.enqueue(chunk.value);
    },
    async cancel() {
      reader.cancel().catch(() => undefined);
      await finish(stopped ?? "aborted");
    },
  }, { highWaterMark: 0 });
  return new Response(body, { status: response.status, statusText: response.statusText,
                              headers });
}
