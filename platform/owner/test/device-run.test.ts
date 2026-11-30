/**
 * A paired device as a place (ADR-040 decisions 3 and 7; `untangle-2026-11/device-run.md`),
 * driven as the device's link and report drive the object: a device is a place once present
 * and reported at its attach; its run's lease is its own; the launch and the cancel go down its
 * link; a run whose heartbeat lapsed is away, goes on at its device's report with it, and is
 * settled `unknown` only by a report without it, a revoke, a Stop or the owner's own bound.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { sqlIn, until } from "../../ci/workerd";
import { AGENTS_DIR } from "../../contract/src/paths";
import { served } from "../../sources/src/served";
import { RUNS_CEILING } from "../../contract/src/control";
import { DEVICE_REVOKED, REPORT_STALE } from "../src/devices";
import { AWAY_BOUND, DEVICE_BUSY, DEVICE_LOST } from "../src/runs";
import {
  attach, cancelled, CLAUDE, keyed, lanePass, launched, paired, placedAt, report, status,
  submit,
} from "./device-support";
import { gated, type Gated } from "./gateway-support";
import {
  defineAgent, keyPin, later, meteredFallback, ownerFile, ownerPlaces, pinSource, recorder,
} from "./runs-support";
import { failure } from "./support";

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

  /** A computer's report as the doors before hand it: neither `installed` nor `hooks`. */
  async function oldReport(r: Gated, planned: boolean) {
    const device = await paired(r);
    const link = await attach(r, device);
    expect(await r.stub.deviceReport(keyed(r, device), {
      epoch: link.check, capacity: 4, runs: [],
      signins: [{ engine: "claude-code", signed_in: planned }] }))
      .toEqual({ runs: 0, cancelled: 0 });
    return { device, link };
  }

  it("reads a report of the doors before as carrying no hooks: a hooked run goes on to the " +
     "sandbox, an unhooked one on its plan stays", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "plain", CLAUDE);
    await ownerFile(r.stub, r.bind(), `${AGENTS_DIR}/main/hooks.json`, JSON.stringify({
      hooks: { session_start: [{ run: ["./hooks/note.sh"] }] } }));
    const { device, link } = await oldReport(r, true);
    expect(await submit(r, "main")).toMatchObject({ place: "sandbox" });
    // A CLI signed in there is surely installed there.
    const plain = await submit(r, "plain");
    expect(plain).toMatchObject({ place: `device:${device}`, credential: "vendor_login" });
    expect(launched(link)).toEqual([plain.run_id]);
  });

  it("reads a report of the doors before as installing no key engine: a key run goes on to " +
     "the sandbox", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", scopes: [] });
    const { link } = await oldReport(r, false);
    expect(await submit(r, "main")).toMatchObject({ place: "sandbox", credential: "api_key" });
    expect(launched(link)).toEqual([]);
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
