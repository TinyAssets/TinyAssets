/**
 * A paired device as a place (ADR-040 decisions 3 and 7; `untangle-2026-11/device-run.md`),
 * driven as the device's link and report drive the object: a device is a place once present
 * and reported at its attach; its run's lease is its own; the launch and the cancel go down its
 * link; a run whose heartbeat lapsed is away, goes on at its device's report with it, and is
 * settled `unknown` only by a report without it, a revoke, a Stop or the owner's own bound.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sqlIn, until } from "../../ci/workerd";
import { RUNS_CEILING } from "../../contract/src/control";
import { DEVICE_SOCKET_URL, type DeviceReport } from "../../contract/src/device";
import { randomHex } from "../../contract/src/ids";
import { verifyToken } from "../../contract/src/routing-mac";
import { BINDING_HEADER } from "../../contract/src/socket-shape";
import type { Binding } from "../../contract/src/binding";
import { DEVICE_REVOKED, REPORT_STALE } from "../src/devices";
import { AWAY_BOUND, DEVICE_BUSY, DEVICE_LOST, type RunReceipt } from "../src/runs";
import { gated, type Gated } from "./gateway-support";
import { signedIn } from "./ledger-support";
import { defineAgent, later, ownerPlaces, recorder } from "./runs-support";
import { drainDue, failure } from "./support";

afterEach(() => {
  vi.useRealTimers();
});

/** An agent on Claude Code, which a plan signed in on the owner's computer runs. */
const CLAUDE = Object.freeze({ engine: "claude-code", scopes: [] });

/** A frame down a device's socket, as the device reads it. */
type Frame = { readonly type: string } & Record<string, unknown>;

/** A device's socket, as its link holds it: the frames down it, in order. */
interface Link {
  readonly ws: WebSocket;
  readonly frames: Frame[];
  /** The lease epoch its attach's `signin-check` named. */
  readonly check: number;
}

/** A device paired in the object: asked, approved in the owner's session, claimed. */
async function paired(r: Gated, name = "Desk"): Promise<string> {
  const asked = await r.stub.devicePair(r.bind(), { name, os: "linux" });
  const code = verifyToken(env.ROUTING_KEYRING, "pair", asked.device_code)!.hash;
  const key = randomHex(8);
  await r.stub.devicePairAnswer(r.bind({ session: (await r.stub.sessionOpen(
    r.bind({ authenticated_at: signedIn() }))).session }),
                                { user_code: asked.user_code, approve: true });
  expect(await r.stub.devicePairClaim({ code, key_id: key }))
    .toMatchObject({ state: "paired", device_id: key });
  return key;
}

/** The device's key's binding, as the binder makes it. */
function keyed(r: Gated, device: string): Binding {
  const { owner } = r.bind();
  return { owner, caller: owner, origin: null, device };
}

/** The device's socket attached, through the binder's upgrade, its first two frames read. */
async function attach(r: Gated, device: string): Promise<Link> {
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

/** The device's report of its attach's check: Claude Code signed in, and `runs` it holds. */
function report(r: Gated, device: string, link: Link,
                extra: Partial<DeviceReport> = {}) {
  return r.stub.deviceReport(keyed(r, device), {
    epoch: link.check, capacity: 4, runs: [],
    signins: [{ engine: "claude-code", signed_in: true }], ...extra });
}

/**
 * A message to `agent` from the owner's app, in a new conversation or `conversation`, on the
 * same control record every other call of the test hands (every sign-in switched on), so the
 * record kept never changes and rings nothing of its own.
 */
function submit(r: Gated, agent: string, conversation?: string): Promise<RunReceipt> {
  return r.stub.agentSubmit(r.bind(), {
    message: "do the thing", client_send_id: `send-${randomHex(8)}`, agent_id: agent,
    ...conversation === undefined ? {} : { conversation_id: conversation } });
}

/** `run` as it stands now. */
async function status(r: Gated, run: RunReceipt): Promise<RunReceipt> {
  return await r.stub.agentStatus(r.bind(), { run_id: run.run_id }) as RunReceipt;
}

/** A door that changes the lane's rows, then the lane's due jobs run. */
async function lanePass(r: Gated): Promise<void> {
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

/** The launch frames down `link`, by run. */
function launched(link: Link): string[] {
  return link.frames.filter((frame) => frame.type === "launch")
    .map((frame) => (frame["start"] as { run: string }).run);
}

/** The cancel frames down `link`, by run. */
function cancelled(link: Link): string[] {
  return link.frames.filter((frame) => frame.type === "cancel")
    .map((frame) => frame["run"] as string);
}

/** A run of `agent` placed at `device`, launched down `link`: its receipt and its epoch. */
async function placedAt(r: Gated, device: string, link: Link, agent = "main",
                        conversation?: string): Promise<{ run: RunReceipt; epoch: number }> {
  const run = await submit(r, agent, conversation);
  expect(run).toMatchObject({ place: `device:${device}`, credential: "vendor_login",
                              engine: "claude-code" });
  await until(() => launched(link).includes(run.run_id), "the launch frame");
  const start = link.frames.find((frame) => frame.type === "launch"
    && (frame["start"] as { run: string }).run === run.run_id)!["start"] as
    { lease: { lease_id: string; epoch: number }; authority: string; tokens?: unknown };
  expect(start.authority).toBe("owner");
  expect(start.tokens).toBeUndefined();
  return { run, epoch: start.lease.epoch };
}

describe("a paired device as a place", () => {
  it("takes a run only once it reported at its attach, under a lease of its own, launched down " +
     "its link, with no sandbox", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     agents: { desk: { places: ["device"] } } }));
    const device = await paired(r);
    const link = await attach(r, device);
    // Present but not reported: not a place.
    const waiting = await submit(r, "desk");
    expect(waiting).toMatchObject({ state: "waiting", place: null, code: "place_waiting" });
    expect(launched(link)).toEqual([]);
    expect(await report(r, device, link)).toEqual({ runs: 0, cancelled: 0 });
    // Its arrival rang the run held for a place: the lane's pass places it at the device.
    await lanePass(r);
    await until(() => launched(link).includes(waiting.run_id), "the held run's launch");
    expect(await status(r, waiting)).toMatchObject({ state: "queued",
                                                     place: `device:${device}` });
    const { epoch } = await placedAt(r, device, link, "desk");
    expect(epoch).toBeGreaterThan(link.check);
    expect((await recorder(r.stub)).starts).toEqual([]);
    expect(await sqlIn(r.stub, "SELECT COUNT(*) AS n FROM sandbox_leases"))
      .toEqual([{ n: 0 }]);
    // Its sign-ins are its own place's.
    expect(await sqlIn(r.stub, "SELECT engine, place, signed_in FROM engine_signins"))
      .toEqual([{ engine: "claude-code", place: `device:${device}`, signed_in: 1 }]);
    // Attached again, its sign-ins kept, it is no place until its report answers this check.
    const again = await attach(r, device);
    expect(await submit(r, "desk")).toMatchObject({ state: "waiting", code: "place_waiting" });
    expect(launched(again)).toEqual([]);
  });

  it("refuses a report of a check no socket of it holds, and one past its bounds", async () => {
    const r = await gated();
    const device = await paired(r);
    const first = await attach(r, device);
    const second = await attach(r, device);
    expect((await failure(() => report(r, device, first))).message).toBe(REPORT_STALE);
    expect((await failure(() => report(r, device, second, { capacity: RUNS_CEILING + 1 })))
      .message).toContain(`its capacity, 0 to ${RUNS_CEILING} runs`);
    expect((await failure(() => report(r, device, second, {
      signins: [{ engine: "no-such-engine", signed_in: true }] }))).message)
      .toContain("engines that sign in");
    expect((await failure(() => report(r, device, second, {
      runs: [{ run_id: "run_x", epoch: 1 }] }))).message).toContain("each run once");
    expect(await report(r, device, second)).toEqual({ runs: 0, cancelled: 0 });
    // Each check is answered once: a device posting its report again rings nothing again.
    expect((await failure(() => report(r, device, second))).message).toBe(REPORT_STALE);
  });

  it("launches a run in its admission's unit, under the epoch its row holds, and judges it " +
     "only by a check taken after its launch went down", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, epoch } = await placedAt(r, device, link);
    expect(await sqlIn(r.stub, "SELECT epoch FROM runs WHERE id = ?", run.run_id))
      .toEqual([{ epoch }]);
    // No epoch was taken between its lease's and its launch's: the next check is the next.
    const again = await attach(r, device);
    expect(again.check).toBe(epoch + 1);
    // A run whose launch went down after this check (its epoch past it, as one a device took
    // while this attach was being made) is not judged by this check's report.
    await sqlIn(r.stub, "UPDATE runs SET epoch = ? WHERE id = ?", again.check + 1, run.run_id);
    await report(r, device, again);
    expect((await status(r, run)).state).toBe("queued");
  });

  it("prefers the computer holding the conversation's warm session, unless the owner's " +
     "order says not to", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const a = await paired(r, "A");
    const b = await paired(r, "B");
    await report(r, a, await attach(r, a));
    let toB = await attach(r, b);
    await report(r, b, toB);
    // The latest attached first: B holds the conversation's session.
    const { run } = await placedAt(r, b, toB);
    // B back without it (so the conversation is free), then A attached last.
    toB = await attach(r, b);
    await report(r, b, toB);
    let toA = await attach(r, a);
    await report(r, a, toA);
    const warm = await submit(r, "main", run.conversation_id);
    expect(warm.place).toBe(`device:${b}`);
    toB = await attach(r, b);
    await report(r, b, toB);
    toA = await attach(r, a);
    await report(r, a, toA);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     order: { warm_first: false } }));
    expect((await submit(r, "main", run.conversation_id)).place).toBe(`device:${a}`);
  });

  it("holds a run for room at a full computer, and starts it there once a run there ends",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     agents: { desk: { places: ["device"] } } }));
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    const { run: first, epoch } = await placedAt(r, device, link, "desk");
    const second = await submit(r, "desk");
    expect(second).toMatchObject({ state: "waiting", code: DEVICE_BUSY });
    expect(await sqlIn(r.stub, "SELECT held FROM runs WHERE id = ?", second.run_id))
      .toEqual([{ held: "room" }]);
    await lanePass(r);
    expect(launched(link)).not.toContain(second.run_id);
    // The first ends (the owner stops it while away): its settle rings the second's room. The
    // schema's own ring is read alone first, the settle written straight, since a door's call
    // may keep a newer control record, which rings room as well.
    later();
    await lanePass(r);
    expect((await status(r, first)).state).toBe("away");
    expect(epoch).toBeGreaterThan(link.check);
    await sqlIn(r.stub, "UPDATE runs SET held = 'room' WHERE id = ?", second.run_id);
    await sqlIn(r.stub, "UPDATE runs SET state = 'unknown', settled_at = ? WHERE id = ?",
                Date.now() / 1000, first.run_id);
    expect(await sqlIn(r.stub, "SELECT held FROM runs WHERE id = ?", second.run_id))
      .toEqual([{ held: null }]);
    await lanePass(r);
    await until(() => launched(link).includes(second.run_id), "the second run's launch");
  });
});

describe("a device's run stopped", () => {
  it("is settled unknown once its heartbeat lapses, never away", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run } = await placedAt(r, device, link);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    await until(() => cancelled(link).includes(run.run_id), "the cancel frame");
    later();
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: "cancelled" });
  });

  it("is never renewed by a report that still holds it, which is answered its cancel again",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, epoch } = await placedAt(r, device, link);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    later(40);
    const back = await attach(r, device);
    expect(await report(r, device, back, { runs: [{ run_id: run.run_id, epoch }] }))
      .toEqual({ runs: 0, cancelled: 1 });
    await until(() => cancelled(back).includes(run.run_id), "the cancel told again");
    expect((await status(r, run)).state).toBe("queued");
    // Past its own heartbeat's lapse (not the report's): settled.
    later(30);
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: "cancelled" });
  });
});

describe("a device's run away", () => {
  it("goes away when its heartbeat lapses, its conversation busy, goes on at its computer's " +
     "report with it, and is settled unknown at one without it", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, epoch } = await placedAt(r, device, link);
    later();
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "away", settled_at: null });
    // Its conversation is busy: the next input waits behind it.
    expect((await submit(r, "main", run.conversation_id)).state).toBe("waiting");
    // Its computer back with it, under its epoch: it goes on.
    const back = await attach(r, device);
    expect(await report(r, device, back, { runs: [{ run_id: run.run_id, epoch }] }))
      .toEqual({ runs: 1, cancelled: 0 });
    expect(await status(r, run)).toMatchObject({ state: "running" });
    later();
    await lanePass(r);
    expect((await status(r, run)).state).toBe("away");
    // Back without it: unknown, never replayed.
    const without = await attach(r, device);
    await report(r, device, without);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: DEVICE_LOST });
  });

  it("is settled unknown at once by a Stop, a live one cancelled down its link, and its " +
     "computer told at its next report", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run: live } = await placedAt(r, device, link);
    await r.stub.agentCancel(r.bind(), { run_id: live.run_id });
    await until(() => cancelled(link).includes(live.run_id), "the cancel frame");
    const { run: away, epoch } = await placedAt(r, device, link);
    later();
    await lanePass(r);
    expect((await status(r, away)).state).toBe("away");
    expect(await r.stub.agentCancel(r.bind(), { run_id: away.run_id }))
      .toMatchObject({ state: "unknown", code: "cancelled" });
    const back = await attach(r, device);
    expect(await report(r, device, back, { runs: [{ run_id: away.run_id, epoch }] }))
      .toEqual({ runs: 0, cancelled: 1 });
    await until(() => cancelled(back).includes(away.run_id), "the late cancel frame");
  });

  it("waits for its computer however long, unless the owner bounds it", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run } = await placedAt(r, device, link);
    later(30 * 86_400);
    await lanePass(r);
    expect((await status(r, run)).state).toBe("away");
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places, away_s: 3600 }));
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: AWAY_BOUND });
  });

  it("is settled unknown by its computer's revoke, which takes its sign-ins too", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run } = await placedAt(r, device, link);
    later();
    await lanePass(r);
    expect(await r.stub.deviceRevoke(r.bind(), { device_id: device }))
      .toEqual({ device_id: device, revoked: true, runs: 1 });
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: DEVICE_REVOKED });
    expect(await sqlIn(r.stub, "SELECT COUNT(*) AS n FROM engine_signins")).toEqual([{ n: 0 }]);
  });
});
