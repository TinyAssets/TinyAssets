/**
 * A paired device as a place (ADR-040 decisions 3 and 7; `untangle-2026-11/device-run.md`),
 * driven as the device's link and report drive the object: a device is a place once present
 * and reported at its attach; its run's lease is its own; the launch and the cancel go down its
 * link; a run whose heartbeat lapsed is away, goes on at its device's report with it, and is
 * settled `unknown` only by a report without it, a revoke, a Stop or the owner's own bound.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OPEN_RECORD } from "../../ci/fixtures";
import { secretOf, sqlIn, until } from "../../ci/workerd";
import { AGENTS_DIR } from "../../contract/src/paths";
import { served } from "../../sources/src/served";
import { RUNS_CEILING } from "../../contract/src/control";
import type { SandboxStart } from "../../contract/src/sandbox";
import {
  AWAY_BOUND, DEVICE_CLOSE, DEVICE_LOST, DEVICE_QUIT, DEVICE_REVOKED,
  helperFingerprint, helperFingerprintFile, reportMessage,
} from "../../contract/src/device";
import { sha256Hex } from "../../contract/src/digest";
import { randomHex } from "../../contract/src/ids";
import { verifyToken } from "../../contract/src/routing-mac";
import {
  NOT_DEVICE, NOT_DEVICES_CLAIM, NOT_HELPERS_REPORT, NOT_PROTECTED, notHelpedOn,
  REPORT_STALE,
} from "../src/devices";
import { DEVICE_BUSY, MODEL_CHOSEN, SOURCE_MOVED, VENDOR_HELD } from "../src/runs";
import { QUIT_FRAME, VENDOR_LIMIT } from "../../contract/src/run-events";
import {
  asRun, attach, cancelled, claimOf, CLAUDE, deviceToken, helper, keyed, lanePass, launched,
  paired, placedAt, report, SECRET_HASH, signedReport, status, submit,
} from "./device-support";
import { restored } from "./generation-support";
import { gated, type Gated } from "./gateway-support";
import {
  defineAgent, keyPin, later, meteredFallback, ownerFile, ownerPlaces, ownerRun, pinSource,
  recorder, runnerBinding, startOf,
} from "./runs-support";
import { signedIn } from "./ledger-support";
import { drainDue, failure } from "./support";

afterEach(() => {
  vi.useRealTimers();
});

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
    // A malformed parent tier is refused whole, never read as naming an engine.
    for (const parent_tier of ["claude-code", [1], ["no-such-engine"],
                               ["claude-code", "claude-code"]]) {
      expect((await failure(() => report(r, device, second, { parent_tier } as never))).message,
             JSON.stringify(parent_tier)).toMatch(/parent_tier|each engine installed there once/);
    }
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
     "order says not to, and tells no move between two of the owner's computers", async () => {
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
    // Each was "your computer" to the owner: no move of main's runs is told.
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === SOURCE_MOVED)).toEqual([]);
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

describe("a plan at its vendor's limit", () => {
  it("moves the agent's unattended run to a plan on the owner's computer, waiting for room " +
     "there before going back to the refused one", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     agents: { desk: { places: ["device"] } } }));
    // Claude's plan in the sandbox refuses main's run, no reset stated.
    const { run, start } = await ownerRun(r.stub, r.bind());
    expect(run).toMatchObject({ engine: "claude-code", place: "sandbox" });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                error: "billing_error" } }], end: { exit_code: 1 } });
    // The computer, its own sign-in to the plan, room for one run, which desk's takes.
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    const busy = await placedAt(r, device, link, "desk");
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                      at: Date.now() / 1000 + 3600 });
    await sqlIn(r.stub, "UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await lanePass(r);
    const [scheduled] = (await r.stub.runList(r.bind(), { limit: 1 })).runs;
    expect(await r.stub.agentStatus(r.bind(), { run_id: scheduled!.run_id }))
      .toMatchObject({ agent: "main", initiator: "schedule", state: "waiting",
                       code: DEVICE_BUSY });
    // Desk's run ends: main's starts on the computer's sign-in.
    await sqlIn(r.stub, "UPDATE runs SET state = 'unknown', settled_at = ? WHERE id = ?",
                Date.now() / 1000, busy.run.run_id);
    await lanePass(r);
    await until(() => launched(link).includes(scheduled!.run_id), "the scheduled run's launch");
    expect(await r.stub.agentStatus(r.bind(), { run_id: scheduled!.run_id }))
      .toMatchObject({ engine: "claude-code", place: `device:${device}` });
    // Its owner's own next run moves there too, the same plan at another place: told.
    await sqlIn(r.stub, "UPDATE runs SET state = 'unknown', settled_at = ? WHERE id = ?",
                Date.now() / 1000, scheduled!.run_id);
    expect(await submit(r, "main")).toMatchObject({ place: `device:${device}` });
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === SOURCE_MOVED).map(({ detail }) => detail))
      .toEqual(["main (attended): its runs now run on your claude-code plan, in your computer."]);
  });
});

describe("a schedule the vendor's limit met", () => {
  it("fires at its own time on a plan on the owner's computer, not at the vendor's reset, the " +
     "owner told of the move", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const fire = () => sqlIn(r.stub, "UPDATE run_schedules SET next_at = ?",
                             Date.now() / 1000 - 1);
    // Its run on Claude's plan in the sandbox, refused to a reset three days off.
    await fire();
    await lanePass(r);
    const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    expect(start).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "seven_day",
        isUsingOverage: false } } },
      { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }],
      end: { exit_code: 1 } });
    // Its next time is its own, before the reset.
    const [{ next_at: due }] = await sqlIn(r.stub, "SELECT next_at FROM run_schedules") as
      [{ next_at: number }];
    expect(due).toBeLessThan(reset);
    // The computer, its own sign-in to the plan: at its time, the schedule's run goes there.
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    await fire();
    await lanePass(r);
    const [scheduled] = (await r.stub.runList(r.bind(), { limit: 1 })).runs;
    expect(scheduled!.run_id).not.toBe(start.run);
    await until(() => launched(link).includes(scheduled!.run_id), "the scheduled run's launch");
    expect(await r.stub.agentStatus(r.bind(), { run_id: scheduled!.run_id }))
      .toMatchObject({ initiator: "schedule", engine: "claude-code",
                       place: `device:${device}` });
    expect(await sqlIn(r.stub, "SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: null }]);
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === SOURCE_MOVED).map(({ detail }) => detail))
      .toEqual(["main (unattended): its runs now run on your claude-code plan, in your " +
                "computer."]);
  });

  it("keeps the sandbox's notice of its limit when a run is served on the same plan at the " +
     "owner's computer, so a fire the limit holds still says why", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const fire = () => sqlIn(r.stub, "UPDATE run_schedules SET next_at = ?",
                             Date.now() / 1000 - 1);
    const holding = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === VENDOR_LIMIT
        && notice.detail.includes("for the vendor's own rate limit"))
      .map(({ detail }) => detail.split(",")[0]);
    // Its run on Claude's plan in the sandbox, refused to a reset three hours off.
    await fire();
    await lanePass(r);
    const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    const reset = Math.floor(Date.now() / 1000) + 3 * 3_600;
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "five_hour",
        isUsingOverage: false } } },
      { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }],
      end: { exit_code: 1 } });
    expect(await holding()).toEqual(["main"]);
    // The owner's own run, on the same sign-in at their computer, is served: that place's
    // plan was never refused, so the sandbox's limit, and its notice, stand.
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    const served = (await placedAt(r, device, link)).start;
    await r.stub.runEvents(asRun(r, deviceToken("device", device, secretOf(served)), served.run),
                           { frames: framed(1, INIT("sess-1")), end: { exit_code: 0 } });
    expect(await holding()).toEqual(["main"]);
    // The agent kept to the sandbox: its next fire is held there, and the notice says why.
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { main: { places: ["sandbox"] } } }));
    const runs = (await r.stub.runList(r.bind(), { limit: 10 })).runs.length;
    await fire();
    await lanePass(r);
    expect((await r.stub.runList(r.bind(), { limit: 10 })).runs).toHaveLength(runs);
    expect(await sqlIn(r.stub, "SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    expect(await holding()).toEqual(["main"]);
  });
});

describe("a scheduled run waiting when the vendor's limit met its plan", () => {
  /** Claude Code's report of the plan's window rejected to `reset`. */
  const window = (reset: number) => [
    { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
      status: "rejected", resetsAt: reset, rateLimitType: "five_hour",
      isUsingOverage: false } } },
    { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }];

  /** Claude Code's report of the plan's usage limit, no reset stated. */
  const billing = [{ seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                             error: "billing_error" } }];

  /** The sandbox's starts the recorder saw, by run. */
  const starts = async (r: Gated) => (await recorder(r.stub)).starts.map((start) => start.run);

  /**
   * Claude's plan in the sandbox refused main's run with `frames`; then main's schedule
   * (`trigger`) fired while the owner's computer, its own sign-in to the plan, was busy with
   * desk's run, so its run was written waiting for room there; then the computer was removed,
   * so at the run's turn only the plan at its limit could take it. The waiting run.
   */
  async function waitingOffLimit(r: Gated, frames: readonly unknown[],
                                 trigger: { cron: string } | { at: number }): Promise<string> {
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
                                                     agents: { desk: { places: ["device"] } } }));
    const { run, start } = await ownerRun(r.stub, r.bind());
    expect(run).toMatchObject({ engine: "claude-code", place: "sandbox" });
    await r.stub.runEvents(runnerBinding(r, start), { frames: frames as never,
                                                      end: { exit_code: 1 } });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "vendor_limit" });
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    await placedAt(r, device, link, "desk");
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", ...trigger });
    await sqlIn(r.stub, "UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await lanePass(r);
    const [scheduled] = (await r.stub.runList(r.bind(), { limit: 1 })).runs;
    expect(scheduled).toMatchObject({ agent: "main", initiator: "schedule", state: "waiting",
                                      code: DEVICE_BUSY });
    await r.stub.deviceRevoke(r.bind(), { device_id: device });
    return scheduled!.run_id;
  }

  /**
   * `run`'s state, what holds it and its code, as its row stands, and whether the sandbox saw
   * its start: read from the rows, as a door the test calls hands its own control record, which
   * rings what waits for a place.
   */
  async function where(r: Gated, run: string) {
    const [row] = await sqlIn(r.stub, "SELECT state, held, code FROM runs WHERE id = ?", run);
    return { ...row, started: (await starts(r)).includes(run) };
  }

  it("keeps it waiting at its turn, never started on the plan before the reset its vendor " +
     "stated, then starts it there at the reset", async () => {
    const r = await gated();
    const reset = Math.floor(Date.now() / 1000) + 3 * 3_600;
    const run = await waitingOffLimit(r, window(reset), { cron: "0 7 * * *" });
    await lanePass(r);
    expect(await where(r, run)).toEqual({ state: "waiting", held: "place",
                                          code: "place_waiting", started: false });
    // Told as its fire would be: its schedule says why, and the plan's notice its reset.
    expect(await sqlIn(r.stub, "SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    expect((await sqlIn(r.stub, "SELECT detail, said FROM owner_notices WHERE type = ?",
                        VENDOR_LIMIT)).map(({ detail, said }) => ({
      holds: String(detail).includes("a waiting run of it starts at it"), said })))
      .toEqual([{ holds: true, said: new Date(reset * 1000).toISOString() }]);
    // The reset passes, and nothing else happens: the lane's own alarm starts it on the plan.
    later(reset - Date.now() / 1000 + 1);
    await drainDue(r.stub);
    expect(await where(r, run)).toMatchObject({ state: "running", started: true });
    expect(await startOf(r.stub, run)).toMatchObject({ engine: "claude-code",
                                                       credential: "vendor_login" });
  });

  it("starts it on the plan at its turn once the reset its vendor stated has passed",
     async () => {
    const r = await gated();
    const reset = Math.floor(Date.now() / 1000) + 3 * 3_600;
    const run = await waitingOffLimit(r, window(reset), { cron: "0 7 * * *" });
    await sqlIn(r.stub, "UPDATE vendor_limits SET reset = ?", Date.now() / 1000 - 1);
    await lanePass(r);
    expect(await where(r, run)).toMatchObject({ state: "running", started: true });
    expect(await startOf(r.stub, run)).toMatchObject({ engine: "claude-code",
                                                       credential: "vendor_login" });
  });

  it("with no reset stated, keeps a repeating schedule's run waiting until a run is served on " +
     "the plan, and starts a one-off's there, as their fires do", async () => {
    const cron = await gated();
    const repeating = await waitingOffLimit(cron, billing, { cron: "0 7 * * *" });
    await lanePass(cron);
    expect(await where(cron, repeating)).toEqual({ state: "waiting", held: "place",
                                                   code: "place_waiting", started: false });
    // The owner's own run is the try: served on the plan, it ends the limit, and the waiting
    // run starts there.
    const { run, start } = await ownerRun(cron.stub, cron.bind());
    expect(run).toMatchObject({ engine: "claude-code", place: "sandbox" });
    await cron.stub.runEvents(runnerBinding(cron, start), { frames: [
      { seq: 1, at: 1, event: { type: "result", is_error: false, result: "done" } }],
                                                            end: { exit_code: 0 } });
    expect(await status(cron, run)).toMatchObject({ state: "succeeded" });
    await drainDue(cron.stub);
    expect(await where(cron, repeating)).toMatchObject({ state: "running", started: true });
    // A one-off cannot wait for a reset none stated: it starts where the rule places it.
    const once = await gated();
    const oneOff = await waitingOffLimit(once, billing, { at: Date.now() / 1000 + 3600 });
    await lanePass(once);
    expect(await where(once, oneOff)).toMatchObject({ state: "running", started: true });
  });
});

describe("the owner's Move to… of one run", () => {
  it("tells no move of the agent's runs for the run the owner moved, nor for the next one the " +
     "rule places where it placed the one before", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, order: { ...places.order, attended: ["device"] },
      agents: { desk: { places: ["device"] } } }));
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { capacity: 1 });
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => (notice.type === SOURCE_MOVED || notice.type === MODEL_CHOSEN)
        && notice.detail.startsWith("main "))
      .map(({ type, detail }) => [type, detail]);
    const ended = (run: string) => sqlIn(
      r.stub, "UPDATE runs SET state = 'unknown', settled_at = ? WHERE id = ?",
      Date.now() / 1000, run);
    // Main's runs go to the computer, as the owner's order says.
    await ended((await placedAt(r, device, link, "main")).run.run_id);
    const before = await told();
    // Desk's run takes the computer's room: main's next waits for it.
    const busy = await placedAt(r, device, link, "desk");
    const waiting = await submit(r, "main");
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: DEVICE_BUSY,
      movable: [{ kind: "sandbox", place: "sandbox", app: null, app_verified: null }] });
    // The owner moves that run to the sandbox, once: placed there, and nothing told.
    expect(await r.stub.runMove({ ...r.session(), control: OPEN_RECORD },
                                { run_id: waiting.run_id, place: "sandbox" }))
      .toMatchObject({ engine: "claude-code", place: "sandbox" });
    expect(await told()).toEqual(before);
    await ended(waiting.run_id);
    await ended(busy.run.run_id);
    // The next is the rule's again, on the computer: no move back is told either.
    expect(await submit(r, "main")).toMatchObject({ place: `device:${device}` });
    expect(await told()).toEqual(before);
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

  it("is settled unknown by its computer's revoke, which takes its sign-ins and its vendors' " +
     "limits too", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run } = await placedAt(r, device, link);
    later();
    await lanePass(r);
    // Its plan at its vendor's limit there, and in the owner's sandbox.
    await sqlIn(r.stub, "INSERT INTO vendor_limits (agent, client, source, credential, place, " +
                "kind, reset, at) VALUES ('main', '', 'claude-code', 'vendor_login', ?, NULL, " +
                "NULL, 1), ('main', '', 'claude-code', 'vendor_login', 'sandbox', NULL, NULL, 1)",
                `device:${device}`);
    expect(await r.stub.deviceRevoke(r.bind(), { device_id: device }))
      .toEqual({ device_id: device, revoked: true, runs: 1 });
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: DEVICE_REVOKED });
    expect(await sqlIn(r.stub, "SELECT COUNT(*) AS n FROM engine_signins")).toEqual([{ n: 0 }]);
    // Its limits go with it; the sandbox's stays.
    expect(await sqlIn(r.stub, "SELECT place FROM vendor_limits")).toEqual([{ place: "sandbox" }]);
  });

  for (const state of ["queued", "running", "away"] as const) {
    it(`${state} at an export, is settled unknown by the restore's fence, which revokes its ` +
       "computer, and its conversation goes on at a computer paired again", async () => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link);
      const { run, epoch, start } = await placedAt(r, device, link);
      // The run as its computer's runner holds it: its own token, under its computer's key.
      const own = (at: Gated) => asRun(at, deviceToken("device", device, secretOf(start)),
                                       start.run);
      if (state === "running") {
        await r.stub.runEvents(own(r), { frames: framed(1, { type: "system" }) });
      } else if (state === "away") {
        later();
        await lanePass(r);
      }
      expect(await status(r, run)).toMatchObject({ state, settled_at: null });
      await restored(r.stub, r.name);
      const again = await gated(r.name);
      expect(await status(again, run)).toMatchObject({ state: "unknown", code: DEVICE_REVOKED });
      // No authority of the export's comes back: its computer is revoked, its report of the
      // run refused, and so is the run's own token; the run holds no grant and no lease.
      expect(await sqlIn(again.stub, "SELECT revoked_at IS NOT NULL AS revoked FROM devices"))
        .toEqual([{ revoked: 1 }]);
      expect((await failure(() => report(again, device, link, {
        runs: [{ run_id: run.run_id, epoch }] }))).message).toBe(NOT_DEVICE);
      expect((await failure(() => again.stub.runEvents(own(again), {
        frames: framed(2, { type: "system" }) }))).message).toBe(NOT_DEVICE);
      expect(await sqlIn(again.stub, "SELECT (SELECT COUNT(*) FROM run_grants) AS grants, " +
                         "(SELECT COUNT(*) FROM sandbox_leases) AS leases"))
        .toEqual([{ grants: 0, leases: 0 }]);
      // Its conversation's next input runs at the computer the owner paired again.
      const desk = await paired(again, "Desk again");
      const relinked = await attach(again, desk);
      await report(again, desk, relinked);
      const { run: next } = await placedAt(again, desk, relinked, "main", run.conversation_id);
      expect(next).toMatchObject({ conversation_id: run.conversation_id });
      await lanePass(again);
      expect(await status(again, next)).toMatchObject({ state: "queued", settled_at: null });
    });
  }
});

describe("a device's run whose TinyAssets quit", () => {
  /** `start`'s frames posted as its device's runner posts them, from `seq`, and its `end`. */
  const posted = (r: Gated, device: string, start: SandboxStart, seq: number,
                  events: unknown[], end: { exit_code: number } | null = null) =>
    r.stub.runEvents(asRun(r, deviceToken("device", device, secretOf(start)), start.run),
                     { frames: framed(seq, ...events), ...end === null ? {} : { end } });

  it("is settled failed for the quit at its end, whatever its CLI's exit; an end with no " +
     "quit is today's exit", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, start } = await placedAt(r, device, link);
    await posted(r, device, start, 1, [{ type: QUIT_FRAME }]);
    await posted(r, device, start, 2, [{ type: "ta.sync_report" }], { exit_code: 143 });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: DEVICE_QUIT });
    // The quit and its end in one post, as a runner offline until its end posts them.
    const both = await placedAt(r, device, link);
    await posted(r, device, both.start, 1, [{ type: QUIT_FRAME }], { exit_code: 1 });
    expect(await status(r, both.run)).toMatchObject({ state: "failed", code: DEVICE_QUIT });
    const plain = await placedAt(r, device, link);
    await posted(r, device, plain.start, 1, [], { exit_code: 143 });
    expect(await status(r, plain.run)).toMatchObject({ state: "failed", code: "exit" });
  });

  it("is settled failed when its engine ended with no answer read, though it exited 0, and for " +
     "the quit if it quit", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const silent = await placedAt(r, device, link);
    await posted(r, device, silent.start, 1, [INIT("sess-d")], { exit_code: 0 });
    expect(await status(r, silent.run)).toMatchObject({ state: "failed", code: "no_answer" });
    const quit = await placedAt(r, device, link);
    await posted(r, device, quit.start, 1, [{ type: QUIT_FRAME }], { exit_code: 0 });
    expect(await status(r, quit.run)).toMatchObject({ state: "failed", code: DEVICE_QUIT });
  });

  it("is settled failed for the quit when its device quit it, though its engine answered first " +
     "and exited 0: what it said before the stop is no answer", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, start } = await placedAt(r, device, link);
    await posted(r, device, start, 1, [INIT("sess-q"), { type: "result", result: "I'll check" },
                                       { type: QUIT_FRAME }], { exit_code: 0 });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: DEVICE_QUIT });
  });

  describe("keeps its quit beside each other fact its batches read, so it fails for it", () => {
    const ANSWER = { type: "result", result: "half done" };
    const LIMIT = { type: "rate_limit_event", rate_limit_info: {
      status: "rejected", isUsingOverage: false,
      resetsAt: Math.floor(Date.now() / 1000) + 3_600 } };
    const DEFERRED = { type: "result", result: "", stop_reason: "tool_deferred" };
    /** A device run's state and code once its `batches` are posted, the last with its end. */
    const ended = async (batches: unknown[][]) => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link);
      const { run, start } = await placedAt(r, device, link);
      let seq = 1;
      for (const [at, events] of batches.entries()) {
        await posted(r, device, start, seq, events,
                     at === batches.length - 1 ? { exit_code: 0 } : null);
        seq += events.length;
      }
      const { state, code } = await status(r, run) as { state: string; code: string | null };
      return { state, code };
    };

    it("a vendor's limit read in the quit's batch, its end in the next", async () => {
      expect(await ended([[ANSWER, LIMIT, { type: QUIT_FRAME }], []]))
        .toEqual({ state: "failed", code: VENDOR_LIMIT });
    });

    it("a vendor's limit read in a batch after the quit's", async () => {
      expect(await ended([[ANSWER, { type: QUIT_FRAME }], [LIMIT], []]))
        .toEqual({ state: "failed", code: VENDOR_LIMIT });
    });

    it("a deferred stop read with the quit", async () => {
      expect(await ended([[{ type: QUIT_FRAME }, DEFERRED], []]))
        .toEqual({ state: "failed", code: DEVICE_QUIT });
    });
  });

  it("is settled unknown for the quit once its heartbeat lapses with no end, never away",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, start } = await placedAt(r, device, link);
    await posted(r, device, start, 1, [{ type: QUIT_FRAME }]);
    expect(await status(r, run)).toMatchObject({ state: "running", settled_at: null });
    later();
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: DEVICE_QUIT });
  });

  it("stopped by its owner is cancelled, quit or not", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const { run, start } = await placedAt(r, device, link);
    await posted(r, device, start, 1, [{ type: QUIT_FRAME }]);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    later();
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: "cancelled" });
  });

  it("from a sandbox's runner is no quit: the frame changes nothing", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const start = await startOf(r.stub, (await submit(r, "main")).run_id);
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed(1, { type: QUIT_FRAME }) });
    expect(await sqlIn(r.stub, "SELECT code FROM runs")).toEqual([{ code: null }]);
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 143 } });
    expect(await sqlIn(r.stub, "SELECT state, code FROM runs"))
      .toEqual([{ state: "failed", code: "exit" }]);
  });
});

describe("what a device takes, as its report says", () => {
  /** A device online that reported no hooks, `installed`, and Claude Code `planned` or not. */
  async function online(r: Gated, installed: readonly string[], planned = true) {
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link, { installed, hooks: false,
                                    signins: [{ engine: "claude-code", signed_in: planned }] });
    return { device, link };
  }

  for (const [why, hook] of [
    ["the agent's own hooks", async (r: Gated) => {
      await ownerFile(r.stub, r.bind(), `${AGENTS_DIR}/main/hooks.json`, JSON.stringify({
        hooks: { session_start: [{ run: ["./hooks/note.sh"] }] } }));
    }],
    ["the owner's rules on its file writes", async (r: Gated) => {
      const { generation, policy } = await r.stub.policyRead(r.bind());
      await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
        ...policy, actions: [{ act: "workspace.files", do: "never" }] } });
    }],
  ] as const) {
    it(`sends a run carrying ${why} to the sandbox, never to a computer that carries none`,
       async () => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      await hook(r);
      const { link } = await online(r, [...served().keys()]);
      const run = await submit(r, "main");
      expect(run).toMatchObject({ place: "sandbox", engine: "claude-code" });
      expect(launched(link)).toEqual([]);
    });

    it(`sends a run carrying ${why} to a computer that carries hooks, where its engine's ` +
       "record places them", async () => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      await hook(r);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link, { installed: [...served().keys()], hooks: true });
      const run = await submit(r, "main");
      expect(run).toMatchObject({ place: `device:${device}`, engine: "claude-code" });
      await until(() => launched(link).includes(run.run_id), "the hooked run's launch");
    });

    it(`sends a run carrying ${why} to the sandbox from a computer that doesn't report its ` +
       "engine's policy tier held there", async () => {
      // An admin source there, or a server-managed policy its sign-in may draw, can turn the
      // run's hook off (`device-managed-settings.md` §9); a report that leaves it out holds none.
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      await defineAgent(r.stub, r.bind(), "plain", CLAUDE);
      await hook(r);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link, { installed: [...served().keys()], hooks: true,
                                      parent_tier: [] });
      expect(await submit(r, "main")).toMatchObject({ place: "sandbox", engine: "claude-code" });
      expect(launched(link)).toEqual([]);
      if (why === "the agent's own hooks") {
        // A run carrying neither keeps its computer.
        const plain = await submit(r, "plain");
        expect(plain).toMatchObject({ place: `device:${device}` });
        await until(() => launched(link).includes(plain.run_id), "the plain run's launch");
      }
    });

    it(`keeps a Codex run carrying ${why} off a computer, whose record places no hook there`,
       async () => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", { engine: "codex", scopes: [] });
      await hook(r);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link, { installed: [...served().keys()], hooks: true,
                                      signins: [{ engine: "codex", signed_in: true }] });
      const run = await submit(r, "main");
      expect(run.place).not.toBe(`device:${device}`);
      expect(launched(link)).toEqual([]);
    });
  }

  it("sends a ruled Claude Code run on a key to the sandbox, though the computer's tier holds " +
     "for its own sign-in: a key draws a policy the tier never covers", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await pinSource(r.stub, r.bind(), "main", keyPin(key));
    const device = await paired(r);
    const link = await attach(r, device);
    // Its own sign-in is not on, so a run there is a key run; its tier is reported held.
    await report(r, device, link, { signins: [{ engine: "claude-code", signed_in: false }],
                                    installed: ["claude-code"], parent_tier: ["claude-code"] });
    const plain = await submit(r, "main");
    expect(plain).toMatchObject({ place: `device:${device}`, engine: "claude-code",
                                  credential: "api_key" });
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, actions: [{ act: "workspace.files", do: "never" }] } });
    expect(await submit(r, "main")).toMatchObject({ place: "sandbox", engine: "claude-code",
                                                     credential: "api_key" });
    expect(launched(link)).toEqual([plain.run_id]);
  });

  it("sends a key run to the sandbox when its engine is not installed on the computer",
     async () => {
    const r = await gated();
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", scopes: [] });
    const { link } = await online(r, [], false);
    const run = await submit(r, "main");
    expect(run).toMatchObject({ place: "sandbox", credential: "api_key" });
    expect(launched(link)).toEqual([]);
  });

  it("takes a key run whose engine it has installed", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", scopes: [] });
    const { device, link } = await online(r, ["pi"], false);
    const run = await submit(r, "main");
    expect(run).toMatchObject({ place: `device:${device}`, engine: "pi" });
    await until(() => launched(link).includes(run.run_id), "the key run's launch");
  });

  /** A computer's report as the doors before hand it: no `installed`, `hooks` or `confined`. */
  async function oldReport(r: Gated, planned: boolean) {
    // A runner of the doors before: the app's own, no helper holding it.
    const device = await paired(r, "Desk", true);
    const link = await attach(r, device);
    expect(await r.stub.deviceReport(keyed(r, device), {
      epoch: link.check, capacity: 4, runs: [],
      signins: [{ engine: "claude-code", signed_in: planned }] }))
      .toEqual({ runs: 0, cancelled: 0 });
    return { device, link };
  }

  it("reads a report of the doors before as keeping no run to its own paths: every run goes " +
     "on to the sandbox, hooked or not, on a plan or a key", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "plain", CLAUDE);
    await defineAgent(r.stub, r.bind(), "keyed", { engine: "pi", scopes: [] });
    await ownerFile(r.stub, r.bind(), `${AGENTS_DIR}/main/hooks.json`, JSON.stringify({
      hooks: { session_start: [{ run: ["./hooks/note.sh"] }] } }));
    const { device, link } = await oldReport(r, true);
    expect(await submit(r, "main")).toMatchObject({ place: "sandbox" });
    expect(await submit(r, "plain")).toMatchObject({ place: "sandbox" });
    expect(await submit(r, "keyed")).toMatchObject({ place: "sandbox", credential: "api_key" });
    expect(launched(link)).toEqual([]);
    expect((await r.stub.deviceList(r.bind())).devices)
      .toMatchObject([{ device_id: device, confined: "runner_outdated" }]);
  });

  it.each(["launcher_missing", "seatbelt_missing", "profile_failed"] as const)(
    "sends every run to the sandbox from a computer that can't keep one to its own paths (%s), " +
    "and lists it saying why", async (confined) => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link, { confined });
      expect(await submit(r, "main")).toMatchObject({ place: "sandbox" });
      expect(launched(link)).toEqual([]);
      expect((await r.stub.deviceList(r.bind())).devices)
        .toMatchObject([{ device_id: device, confined }]);
      // The same computer, its next start proving its confinement, takes the next run.
      const again = await attach(r, device);
      await report(r, device, again, { confined: "held" });
      const run = await submit(r, "main");
      expect(run).toMatchObject({ place: `device:${device}` });
      await until(() => launched(again).includes(run.run_id), "the confined computer's launch");
    });

  it("refuses a report whose confinement is none it may say", async () => {
    const r = await gated();
    const device = await paired(r);
    const link = await attach(r, device);
    for (const confined of ["yes", true, "HELD", ""]) {
      expect((await failure(() => report(r, device, link, { confined } as never))).message,
             JSON.stringify(confined))
        .toMatch(/keeps runs to their own paths|confined is a string/);
    }
  });

  for (const [where, tier, held, install] of [
    ["to the computer, whose policy tier holds there (the tier holds shell: " +
     "`device-shell-hold.md`)", ["claude-code"], true, "proven"],
    ["to the sandbox, off a computer whose own policy source sets the tier aside", [], false,
     "proven"],
    // Its tier reported held, but its protected install not proven: the object holds it to
    // none on its own (`device-root-install.md` §6).
    ["to the sandbox, off a computer with no protected install", ["claude-code"], false,
     "missing"],
    ["to the sandbox, off a computer whose protected install was changed", ["claude-code"],
     false, "tampered"],
    ["to the sandbox, off a computer whose runner other programs could read", ["claude-code"],
     false, "unprotected"],
    ["to the sandbox, off a computer from before the protected install, which names none",
     ["claude-code"], false, undefined],
  ] as const) {
    it(`sends a run whose owner's rules deny shell commands ${where}`, async () => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", CLAUDE);
      const { generation, policy } = await r.stub.policyRead(r.bind());
      await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
        ...policy, actions: [{ act: "workspace.shell", do: "never" }] } });
      const device = await paired(r);
      const link = await attach(r, device);
      await report(r, device, link, { installed: [...served().keys()], hooks: true,
                                      parent_tier: tier,
                                      ...install === undefined ? {} : { install } },
                   install === undefined);
      const run = await submit(r, "main");
      expect(run).toMatchObject({ place: held ? `device:${device}` : "sandbox",
                                  engine: "claude-code" });
      expect(launched(link)).toEqual(held ? [run.run_id] : []);
    });
  }
});

describe("the protected install's helper, the one word for a device's install (§12)", () => {
  /** A pairing asked by `held`'s helper, `replaces` named, approved; its code and device code. */
  async function helperPairing(r: Gated, held: { key: string }, replaces?: string) {
    const asked = await r.stub.devicePair(r.bind(), {
      name: "Desk", os: "linux", key: held.key, helper: true,
      ...replaces === undefined ? {} : { replaces } });
    const { pairings } = await r.stub.deviceList(r.bind());
    await r.stub.devicePairAnswer(r.bind({ session: (await r.stub.sessionOpen(
      r.bind({ authenticated_at: signedIn() }))).session }),
                                  { user_code: asked.user_code, approve: true });
    return { asked, pairings, code: verifyToken(env.ROUTING_KEYRING, "pair",
                                                asked.device_code)!.hash };
  }

  it("claims a helper's pairing only with its key's proof over the pairing's code, and leaves it " +
     "pending otherwise", async () => {
    const r = await gated();
    const held = await helper();
    const { asked, pairings, code } = await helperPairing(r, held);
    expect(pairings).toMatchObject([{ fingerprint: helperFingerprint(held.key),
                                      fingerprint_file: helperFingerprintFile("linux"),
                                      replaces: null }]);
    expect(asked.device_code).toContain(".");
    const key = randomHex(8);
    const other = await helper();
    for (const claim of [
      { secret_hash: SECRET_HASH },
      await claimOf(other, code),
      // Its own key, over another pairing's code: the proof names the pairing it claims.
      { secret_hash: SECRET_HASH, proof: (await claimOf(held, sha256Hex("another code"))).proof },
      // Its own key's proof, beside another secret's hash: the proof names the secret it keys.
      { ...await claimOf(held, code), secret_hash: sha256Hex("another secret") },
    ]) {
      expect((await failure(() => r.stub.devicePairClaim({ code, key_id: key, ...claim })))
        .message).toBe(NOT_DEVICES_CLAIM);
    }
    expect(await r.stub.devicePairClaim({ code, key_id: key, ...await claimOf(held, code) }))
      .toEqual({ state: "paired", device_id: key, name: "Desk" });
  });

  it("takes a helper's pairing only from a system whose protected copy shows its key in a " +
     "root-owned file, and names that file", async () => {
    const r = await gated();
    const held = await helper();
    const old = await paired(r, "Laptop", true);
    // A system with no protected copy: refused, with a replacement or without.
    for (const replaces of [{}, { replaces: old }]) {
      expect((await failure(() => r.stub.devicePair(r.bind(), {
        name: "windows", os: "windows", key: held.key, helper: true, ...replaces })))
        .message)
        .toBe(notHelpedOn("windows"));
    }
    const mac = await helper();
    await r.stub.devicePair(r.bind(), { name: "linux", os: "linux", key: held.key,
                                        helper: true });
    await r.stub.devicePair(r.bind(), { name: "macos", os: "macos", key: mac.key,
                                        helper: true });
    // The app's own key for its pairing: no helper's, so no fingerprint to match.
    await r.stub.devicePair(r.bind(), { name: "app", os: "macos", key: (await helper()).key });
    const { pairings } = await r.stub.deviceList(r.bind());
    expect(Object.fromEntries(pairings.map((p) => [p.name, [p.fingerprint, p.fingerprint_file]])))
      .toEqual({ linux: [helperFingerprint(held.key), "/var/lib/tinyassets/helper.fingerprint"],
                 macos: [helperFingerprint(mac.key), "/var/db/tinyassets/helper.fingerprint"],
                 app: [null, null] });
  });

  it("revokes the device a helper's claim replaces, at the claim: its row gone, its socket " +
     "closed, and its id handed to the doors for its key", async () => {
    const r = await gated();
    const old = await paired(r, "Laptop", true);
    const link = await attach(r, old);
    const closed = new Promise<number>((resolve) =>
      link.ws.addEventListener("close", (event) => resolve(event.code)));
    // Only a helper's pairing replaces, and only a device of the owner's.
    const held = await helper();
    expect((await failure(() => r.stub.devicePair(r.bind(), {
      name: "Desk", os: "linux", key: held.key, replaces: old }))).message)
      .toBe("only a helper's pairing replaces a device");
    expect((await failure(() => r.stub.devicePair(r.bind(), {
      name: "Desk", os: "linux", key: held.key, helper: true, replaces: randomHex(8) })))
      .message).toBe(NOT_DEVICE);
    const { asked, pairings, code } = await helperPairing(r, held, old);
    expect(pairings).toMatchObject([{ fingerprint: helperFingerprint(held.key),
                                      replaces: "Laptop" }]);
    const key = randomHex(8);
    expect(await r.stub.devicePairClaim({ code, key_id: key, ...await claimOf(held, code) }))
      .toEqual({ state: "paired", device_id: key, name: "Desk", replaced: old });
    expect((await r.stub.deviceList(r.bind())).devices.map((device) => device.device_id))
      .toEqual([key]);
    expect(await closed).toBe(DEVICE_CLOSE.revoked[0]);
  });

  it("takes a helper-held device's report only signed by its helper, for its own check",
     async () => {
    const r = await gated();
    const device = await paired(r);
    const link = await attach(r, device);
    const body = { epoch: link.check, capacity: 4, runs: [],
                   signins: [{ engine: "claude-code", signed_in: true }],
                   installed: [...served().keys()], hooks: true,
                   parent_tier: [...served().keys()], install: "proven" as const };
    const digest = sha256Hex(JSON.stringify(body));
    const other = await helper();
    for (const signed of [
      undefined,
      { body_sha256: digest, signature: await other.sign(reportMessage(device, link.check,
                                                                       digest)) },
      { body_sha256: sha256Hex("another body"), signature: await other.sign(
        reportMessage(device, link.check, sha256Hex("another body"))) },
    ]) {
      expect((await failure(() => r.stub.deviceReport(keyed(r, device),
        signed === undefined ? body : { ...body, signed } as never))).message)
        .toBe(NOT_HELPERS_REPORT);
    }
    // Its own helper's signature, for another check: refused too.
    const later = await signedReport(device, { ...body, epoch: link.check + 1 }) as
      { signed: object };
    expect((await failure(() => r.stub.deviceReport(keyed(r, device),
      { ...body, signed: later.signed } as never))).message).toBe(NOT_HELPERS_REPORT);
    expect(await report(r, device, link)).toEqual({ runs: 0, cancelled: 0 });
    expect((await r.stub.deviceList(r.bind())).devices)
      .toMatchObject([{ device_id: device, install: "proven" }]);
  });

  it("counts an app-held device's report missing whatever it says, and tells the owner until " +
     "a helper holds it", async () => {
    const r = await gated();
    const device = await paired(r, "Laptop", true);
    const link = await attach(r, device);
    expect(await report(r, device, link)).toEqual({ runs: 0, cancelled: 0 });
    expect((await r.stub.deviceList(r.bind())).devices)
      .toMatchObject([{ device_id: device, install: "missing" }]);
    // A hooked run goes to the sandbox: the tier it named is not taken.
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await ownerFile(r.stub, r.bind(), `${AGENTS_DIR}/main/hooks.json`, JSON.stringify({
      hooks: { session_start: [{ run: ["./hooks/note.sh"] }] } }));
    expect(await submit(r, "main")).toMatchObject({ place: "sandbox" });
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === NOT_PROTECTED).map((notice) => notice.detail);
    expect(await told()).toEqual([`Your computer ${device} (Laptop) holds none of ` +
                                  "your rules there: install its protected copy, or approve the " +
                                  "pairing it asks for"]);
    // Its helper's claim replaces it; the helper's signed report lets the notice go.
    const held = await helper();
    const { code } = await helperPairing(r, held, device);
    const key = randomHex(8);
    await r.stub.devicePairClaim({ code, key_id: key, ...await claimOf(held, code) });
    // The device it replaced is gone, and its notice with it.
    expect(await told()).toEqual([]);
    const ownLink = await attach(r, key);
    const body = { epoch: ownLink.check, capacity: 4, runs: [],
                   signins: [{ engine: "claude-code", signed_in: true }],
                   installed: [...served().keys()], hooks: true,
                   parent_tier: [...served().keys()], install: "proven" };
    const digest = sha256Hex(JSON.stringify(body));
    await r.stub.deviceReport(keyed(r, key), { ...body, signed: { body_sha256: digest,
      signature: await held.sign(reportMessage(key, ownLink.check, digest)) } } as never);
    expect(await told()).toEqual([]);
  });

  it("keeps each computer's notice its own, two of one name apart", async () => {
    const r = await gated();
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === NOT_PROTECTED).map((notice) => notice.detail).sort();
    const devices = [await paired(r, "MacBook-Pro", true), await paired(r, "MacBook-Pro", true)];
    for (const device of devices) {
      await report(r, device, await attach(r, device));
    }
    const said = (device: string) => `Your computer ${device} (MacBook-Pro) holds ` +
      "none of your rules there: install its protected copy, or approve the pairing it asks for";
    expect(await told()).toEqual(devices.map(said).sort());
    // Revoking one lets go of its notice alone.
    await r.stub.deviceRevoke(r.bind({ session: (await r.stub.sessionOpen(
      r.bind({ authenticated_at: signedIn() }))).session }), { device_id: devices[0]! });
    expect(await told()).toEqual([said(devices[1]!)]);
  });
});

/** Claude Code's stream-json event naming its session, as its record's matcher reads it. */
const INIT = (session: string) => ({ type: "system", subtype: "init", session_id: session });

/** `events` as one batch's frames, from `seq` on. */
function framed(seq: number, ...events: unknown[]) {
  return events.map((event, i) => ({ seq: seq + i, at: 1_800_000_000 + i, event }));
}

describe("a conversation's session across its places", () => {
  it("tells a run its session moved only when the session was named at another place, and " +
     "keeps a run refused before its engine started from moving it", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const at = (place: "sandbox" | "device") => ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { main: { places: [place] } } }));
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const atDevice = async (conversation: string): Promise<SandboxStart> =>
      (await placedAt(r, device, link, "main", conversation)).start;
    const ended = (start: SandboxStart, ...events: unknown[]) => r.stub.runEvents(
      asRun(r, deviceToken("device", device, secretOf(start)), start.run),
      { frames: framed(1, ...events), end: { exit_code: events.length === 0 ? 0 : 1 } });
    // At the sandbox, its first run names sess-1.
    await at("sandbox");
    const first = await submit(r, "main");
    const conversation = first.conversation_id;
    let start = await startOf(r.stub, first.run_id);
    expect(start).toMatchObject({ session_id: null, session_moved: false });
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed(1, INIT("sess-1")),
                                                      end: { exit_code: 0 } });
    expect(await sqlIn(r.stub, "SELECT session_id, session_place FROM conversations"))
      .toEqual([{ session_id: "sess-1", session_place: "sandbox" }]);
    // At the device: moved. Refused there before its engine started, it names no session.
    await at("device");
    start = await atDevice(conversation);
    expect(start).toMatchObject({ session_id: "sess-1", session_moved: true });
    await ended(start, { type: "ta.refused", code: "agent_missing" });
    // So the sandbox's next run is not moved, though the last run was the device's.
    await at("sandbox");
    start = await startOf(r.stub, (await submit(r, "main", conversation)).run_id);
    expect(start).toMatchObject({ session_id: "sess-1", session_moved: false });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    // At the device again: moved, and its fork names a new session there.
    await at("device");
    start = await atDevice(conversation);
    expect(start).toMatchObject({ session_id: "sess-1", session_moved: true });
    await r.stub.runEvents(asRun(r, deviceToken("device", device, secretOf(start)), start.run),
      { frames: framed(1, INIT("sess-2")), end: { exit_code: 0 } });
    expect(await sqlIn(r.stub, "SELECT session_id, session_place FROM conversations"))
      .toEqual([{ session_id: "sess-2", session_place: `device:${device}` }]);
    start = await atDevice(conversation);
    expect(start).toMatchObject({ session_id: "sess-2", session_moved: false });
    await ended(start);
    // And back at the sandbox, it moved.
    await at("sandbox");
    start = await startOf(r.stub, (await submit(r, "main", conversation)).run_id);
    expect(start).toMatchObject({ session_id: "sess-2", session_moved: true });
  });
});

describe("a device's sync report", () => {
  /** The owner's notice of a place's files whose names are not UTF-8, in its words. */
  const said = (subject: string, folder: string) => `${subject}: files or folders ${folder} ` +
    "have names that are not UTF-8, which do not sync to your files. The runs that find them " +
    "name them in their events; rename them to sync them.";

  it("keeps the device's notice its own, under its name: told by some, let go only by a none " +
     "started later, and by its revoke", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
      agents: { desk: { places: ["device"] }, main: { places: ["sandbox"] } } }));
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "sync_unnamed").map((notice) => notice.detail).sort();
    const synced = (count: number, at: number) => ({ type: "ta.sync_unnamed",
      paths: count === 0 ? [] : ["/workspace/f\\xffo"], count, synced_at: at });
    // The sandbox's own notice, which the device's never touches.
    const atSandbox = await ownerRun(r.stub, r.bind(), undefined, "main");
    await r.stub.runEvents(runnerBinding(r, atSandbox.start),
                           { frames: framed(1, synced(1, 1_000)) });
    const sandbox = said("Your sandbox", "in it");
    expect(await told()).toEqual([sandbox]);
    const device = await paired(r);
    const link = await attach(r, device);
    await report(r, device, link);
    const posts = new Map<string, number>();
    const post = async (start: SandboxStart, event: unknown) => {
      const seq = (posts.get(start.run) ?? 0) + 1;
      posts.set(start.run, seq);
      await r.stub.runEvents(asRun(r, deviceToken("device", device, secretOf(start)),
                                   start.run), { frames: framed(seq, event) });
    };
    const a = (await placedAt(r, device, link, "desk")).start;
    const b = (await placedAt(r, device, link, "desk")).start;
    const desk = said(`Your computer ${device} (Desk)`, "in its TinyAssets folder");
    // B's sync, started second, finds some; A's, started first, lands after with none.
    await post(b, synced(1, 2_000));
    expect(await told()).toEqual([desk, sandbox].sort());
    await post(a, synced(0, 1_000));
    expect(await told()).toEqual([desk, sandbox].sort());
    // A sync started after B's that finds none lets it go; one that finds some tells it again.
    await post(a, synced(0, 3_000));
    expect(await told()).toEqual([sandbox]);
    await post(b, synced(1, 4_000));
    expect(await told()).toEqual([desk, sandbox].sort());
    // Its revoke lets it go, and its mark with it.
    await r.stub.deviceRevoke(r.bind({ session: (await r.stub.sessionOpen(
      r.bind({ authenticated_at: signedIn() }))).session }), { device_id: device });
    expect(await told()).toEqual([sandbox]);
    expect(await sqlIn(r.stub, "SELECT COUNT(*) AS n FROM device_syncs")).toEqual([{ n: 0 }]);
  });
});

describe("a device's notices", () => {
  /** The owner's notices of `type`, their details sorted. */
  const notices = async (r: Gated, type: string) => (await r.stub.noticeList(r.bind())).notices
    .filter((notice) => notice.type === type).map((notice) => notice.detail).sort();
  const unnamed = (named: string, folder: string) => `${named}: files or folders ${folder} ` +
    "have names that are not UTF-8, which do not sync to your files. The runs that find them " +
    "name them in their events; rename them to sync them.";
  const unprotected = (named: string) => `${named} holds none of your rules there: install ` +
    "its protected copy, or approve the pairing it asks for";
  const synced = (count: number, at: number) => ({ type: "ta.sync_unnamed",
    paths: count === 0 ? [] : ["/workspace/f\\xffo"], count, synced_at: at });

  /** A run of `desk` placed at a new device named `name`, reported, and its run's poster. */
  async function deskRun(r: Gated, name = "Desk", app = false, key?: string) {
    const device = await paired(r, name, app, key);
    const link = await attach(r, device);
    await report(r, device, link);
    const { start } = await placedAt(r, device, link, "desk");
    let seq = 0;
    const post = (event: unknown, sent?: number) => r.stub.runEvents(
      asRun(r, deviceToken("device", device, secretOf(start)), start.run),
      { frames: framed(++seq, event), ...sent === undefined ? {} : { sent_at: sent } });
    return { device, post };
  }

  async function deskAgent(r: Gated) {
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places,
      agents: { desk: { places: ["device"] }, main: { places: ["sandbox"] } } }));
  }

  it("orders a device's sync reports on the object's clock by the clock each post carries, " +
     "a computer's clock minutes ahead or behind", async () => {
    const r = await gated();
    await deskAgent(r);
    for (const skew of [120_000, -120_000]) {
      const { device, post } = await deskRun(r);
      const named = `Your computer ${device} (Desk)`;
      const clock = () => Date.now() + skew;
      // Its sync started a second before its post, both on its own clock.
      await post(synced(1, clock() - 1_000), clock());
      expect(await notices(r, "sync_unnamed"), `${skew}`)
        .toEqual([unnamed(named, "in its TinyAssets folder")]);
      await post(synced(0, clock()), clock());
      expect(await notices(r, "sync_unnamed"), `${skew}`).toEqual([]);
    }
  });

  it("keeps a device's notices apart from a sandbox's and another device's, whatever its " +
     "name", async () => {
    const r = await gated();
    await deskAgent(r);
    // A computer named as the sandbox's subject: the sandbox's none and some leave its own.
    const { device, post } = await deskRun(r, "Your sandbox:");
    await post(synced(1, 1_000));
    const named = unnamed(`Your computer ${device} (Your sandbox:)`,
                          "in its TinyAssets folder");
    const atSandbox = await ownerRun(r.stub, r.bind(), undefined, "main");
    const sandbox = (count: number, seq: number, at: number) => r.stub.runEvents(
      runnerBinding(r, atSandbox.start), { frames: framed(seq, synced(count, at)) });
    await sandbox(0, 1, 2_000);
    expect(await notices(r, "sync_unnamed")).toEqual([named]);
    await sandbox(1, 2, 3_000);
    expect(await notices(r, "sync_unnamed"))
      .toEqual([named, unnamed("Your sandbox", "in it")].sort());
    // A computer named as another's notices name it: revoking that other leaves its own.
    const desk = await paired(r, "Desk", true);
    const twin = await paired(r, `Desk (${desk.slice(0, 6)})`, true);
    for (const each of [desk, twin]) {
      await report(r, each, await attach(r, each));
    }
    await r.stub.deviceRevoke(r.bind(), { device_id: desk });
    expect(await notices(r, NOT_PROTECTED)).toEqual([
      unprotected(`Your computer ${twin} (Desk (${desk.slice(0, 6)}))`)]);
  });

  it("keeps apart the notices of two devices whose key ids share their first six", async () => {
    const r = await gated();
    await deskAgent(r);
    const tail = randomHex(4);
    const [one, two] = [await deskRun(r, "Desk", true, `abcdef01${tail}`),
                        await deskRun(r, "Desk", true, `abcdef99${tail}`)];
    const of = (device: string) => `Your computer ${device} (Desk)`;
    await one.post(synced(1, 1_000));
    await two.post(synced(1, 1_000));
    expect(await notices(r, "sync_unnamed")).toHaveLength(2);
    // One's none leaves the other's some.
    await one.post(synced(0, 2_000));
    expect(await notices(r, "sync_unnamed"))
      .toEqual([unnamed(of(two.device), "in its TinyAssets folder")]);
    await one.post(synced(1, 3_000));
    // Revoking one leaves the other's notices.
    await r.stub.deviceRevoke(r.bind(), { device_id: one.device });
    expect(await notices(r, NOT_PROTECTED)).toEqual([unprotected(of(two.device))]);
    expect(await notices(r, "sync_unnamed"))
      .toEqual([unnamed(of(two.device), "in its TinyAssets folder")]);
  });

  it("lets go of a device's notices at its revoke after a restore's fence revoked it",
     async () => {
    const r = await gated();
    await deskAgent(r);
    const { device, post } = await deskRun(r, "Desk", true);
    await post(synced(1, 1_000));
    expect(await notices(r, NOT_PROTECTED)).toHaveLength(1);
    expect(await notices(r, "sync_unnamed")).toHaveLength(1);
    // The fence, as a restore's (`Devices.fenced`): its row kept, revoked.
    await sqlIn(r.stub, "UPDATE devices SET revoked_at = ? WHERE revoked_at IS NULL",
                Math.floor(Date.now() / 1000));
    await r.stub.deviceRevoke(r.bind(), { device_id: device });
    expect(await notices(r, NOT_PROTECTED)).toEqual([]);
    expect(await notices(r, "sync_unnamed")).toEqual([]);
  });
});
