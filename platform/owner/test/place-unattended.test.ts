/**
 * The vendors' own agents take runs (ADR-040 decisions 1 and 3; `untangle-2026-11/
 * place-unattended.md`), driven as the owner and its outside agent drive the object: a run
 * handed to the owner's own AI app's agent as mail held until it acks, its reply the run's
 * result; a hand-off still unread at its due withdrawn and the run offered on, and an agent
 * that leaves hand-offs unread skipped until it reads its mail; and a schedule whose run
 * waits for its one place firing no second run.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { TIERS, writeControl } from "../../ci/fixtures";
import { nativeId } from "../../contract/src/binding";
import { handOffId } from "../../contract/src/ids";
import type { Binding } from "../../contract/src/binding";
import { DUE_PASSED, RESERVED_MESSAGE_ID } from "../src/ledger";
import { HANDOFF_MISSES, type RunReceipt } from "../src/runs";
import { generate, replay } from "./generation-support";
import { gated, type Gated } from "./gateway-support";
import { dm, MCP, MUSE, signedIn, subscription } from "./ledger-support";
import {
  ALL_SCOPES, defineAgent, later, OPEN_RECORD, ownerPlaces, ownerRun, runBinding,
} from "./runs-support";
import { LANE_RETRY_S } from "../src/schedule";
import { clockAt, drainDue, failure } from "./support";

/** Claude Code on the owner's plan, which no sandbox here has signed in. */
const MAIN = Object.freeze({ engine: "claude-code", scopes: ALL_SCOPES });

/**
 * The owner's Muse: admitted, its grant full (so it is the owner's `main`, as a grant is until
 * the owner names another), and registered as a pull agent, or by `method`. Its binding, and
 * its agent id.
 */
async function ownMuse(r: Gated, method = "pull"): Promise<{ client: Binding; agent: string }> {
  const admitted = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
  await r.stub.outsideAgents(admitted);
  const { revision } = (await r.stub.grantList(r.bind())).clients
    .find((entry) => entry.client === MUSE.client)!;
  await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                       scopes: [], expected_revision: revision, name: "Muse" });
  const { card_id, digest } = await r.stub.registerPropose(admitted, {
    command_center_id: "alpha", display_name: "Muse", delivery_method: method,
    recipe_id: null });
  const agent = await r.stub.registerAgent(r.session(), { card_id, digest });
  return { client: r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn(),
                            control: OPEN_RECORD }), agent: agent.agent_id };
}

/** A door that changes the lane's rows, then the lane's due jobs run. */
async function lanePass(r: Gated): Promise<void> {
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

/** The owner's schedule of `agent` on `input` (`run_graph`), fired now: its run. */
async function scheduled(r: Gated, input: string, agent = "main",
                         extra: { cron?: string; due_s?: number } = {}): Promise<RunReceipt> {
  const made = await r.stub.agentRun(r.bind(), {
    agent, input, ...extra.cron === undefined ? { at: Date.now() / 1000 + 3600 } : {},
    ...extra }) as { schedule_id: string };
  await fire(r, made.schedule_id);
  const [newest] = (await r.stub.runList(r.bind(), { limit: 1 })).runs;
  return r.stub.agentStatus(r.bind(), { run_id: newest!.run_id }) as Promise<RunReceipt>;
}

/** The schedule `id` due `ago` seconds since, and the lane's pass. */
async function fire(r: Gated, id: string, ago = 1): Promise<void> {
  await r.sql("UPDATE run_schedules SET next_at = ? WHERE id = ?", Date.now() / 1000 - ago, id);
  await lanePass(r);
}

/** `run` as it stands now. */
function status(r: Gated, run: RunReceipt): Promise<RunReceipt> {
  return r.stub.agentStatus(r.bind(), { run_id: run.run_id }) as Promise<RunReceipt>;
}

/** The hand-off of `run` due now, and the lane's pass. */
async function dueNow(r: Gated, run: RunReceipt): Promise<void> {
  await r.sql("UPDATE run_offers SET due = ? WHERE run = ?", Date.now() / 1000 - 1, run.run_id);
  await lanePass(r);
}

describe("a run handed to the owner's own AI app's agent", () => {
  it("is mail held until that agent acks it, and its reply is the run's result", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "the morning brief");
    expect(run).toMatchObject({ place: `main:${muse.agent}`, engine: "pull",
                                credential: "vendor_login", state: "running" });
    // Its input is the agent's mail to Muse, which Muse reads at its own pass.
    const [handed] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    expect(handed).toMatchObject({ sender_id: nativeId("main"), parent_id: null });
    expect(handed!.body).toContain(run.run_id);
    expect(handed!.body).toContain("the morning brief");
    // Held until Muse acks it.
    expect(await r.sql("SELECT unacked FROM ledger_recipients WHERE message_id = ?",
                       handed!.message_id)).toEqual([{ unacked: 1 }]);
    await r.stub.roomPost(muse.client, { room_id: handed!.room_id, client_message_id: "done-1",
                                         body: "Brief: nothing due today.",
                                         parent_id: handed!.message_id });
    await r.stub.mailboxAck(muse.client, { through: handed!.seq });
    expect(await r.sql("SELECT unacked FROM ledger_recipients WHERE message_id = ?",
                       handed!.message_id)).toEqual([{ unacked: 0 }]);
    await lanePass(r);
    // The reply is the run's result, posted as a scheduled run's is, and starts no run.
    expect(await status(r, run)).toMatchObject({ state: "succeeded",
                                                 result: "Brief: nothing due today." });
    expect((await r.stub.mailboxRead(r.bind(), { limit: 10 })).messages
      .map((message) => [message.room_id, message.body]))
      .toEqual([[dm(nativeId("main")), "Brief: nothing due today."]]);
    expect((await r.stub.runList(r.bind(), {})).runs).toHaveLength(1);
    // A second reply to the same hand-off is taken, and neither runs nor changes the run.
    await r.stub.roomPost(muse.client, { room_id: handed!.room_id, client_message_id: "done-2",
                                         body: "Brief, again.", parent_id: handed!.message_id });
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "succeeded",
                                                 result: "Brief: nothing due today." });
    expect((await r.stub.runList(r.bind(), {})).runs).toHaveLength(1);
  });

  it("is withdrawn still unread at its due and offered on; an agent that leaves hand-offs " +
     "unread is skipped until it reads its mail", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    for (let missed = 0; missed < HANDOFF_MISSES; missed++) {
      const run = await scheduled(r, `brief ${missed}`, "main", { due_s: 600 });
      expect(run.place).toBe(`main:${muse.agent}`);
      await dueNow(r, run);
      // Offered on to its next place, the sandbox (the engine its agent names is tried there),
      // its hand-off failed and gone from Muse's mailbox.
      expect((await status(r, run)).place).toBe("sandbox");
      expect(await r.sql("SELECT r.state, r.failed_reason FROM ledger_recipients r JOIN " +
                         "ledger_messages m ON m.message_id = r.message_id WHERE " +
                         "m.client_message_id = ?", `hand-off:${run.run_id}`))
        .toEqual([{ state: "failed", failed_reason: DUE_PASSED }]);
    }
    expect((await r.stub.mailboxRead(muse.client, { limit: 10 })).messages).toEqual([]);
    // Past its misses, Muse is handed nothing more.
    const unattended = async () =>
      (await r.stub.agentModel(r.bind(), { agent_id: "main" })).unattended;
    expect(await unattended()).toMatchObject({ place: "sandbox" });
    expect(await scheduled(r, "brief skipped")).toMatchObject({ place: "sandbox" });
    // Muse reads its mail again (the owner's own post to it): it is a place again.
    await r.stub.roomPost(r.bind({ control: OPEN_RECORD }), {
      room_id: dm(muse.agent), client_message_id: "hello", body: "still there?",
      parent_id: null });
    const [hello] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    expect(hello!.body).toBe("still there?");
    expect(await unattended()).toMatchObject({ place: `main:${muse.agent}` });
    // Replies to its withdrawn hand-offs are no misses: it stays a place.
    const withdrawn = await r.sql("SELECT m.message_id, m.room_id FROM ledger_messages m JOIN " +
      "ledger_recipients r ON r.message_id = m.message_id WHERE r.failed_reason = ?",
                                  DUE_PASSED) as { message_id: string; room_id: string }[];
    expect(withdrawn).toHaveLength(HANDOFF_MISSES);
    for (const [n, mail] of withdrawn.entries()) {
      await r.stub.roomPost(muse.client, { room_id: mail.room_id, client_message_id: `late-${n}`,
                                           body: "late", parent_id: mail.message_id });
    }
    expect(await unattended()).toMatchObject({ place: `main:${muse.agent}` });
  });

  it("is settled at once by the owner's Stop, its unread hand-off withdrawn", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "never mind");
    expect(run.place).toBe(`main:${muse.agent}`);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "cancelled" });
    expect((await r.stub.mailboxRead(muse.client, { limit: 10 })).messages).toEqual([]);
  });

  it("read, then stopped, is settled unknown, and a reply after the Stop runs nothing",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "never mind");
    const [handed] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    expect(await status(r, run)).toMatchObject({ state: "unknown", code: "cancelled" });
    await r.stub.roomPost(muse.client, { room_id: handed!.room_id, client_message_id: "late",
                                         body: "Done anyway.", parent_id: handed!.message_id });
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "unknown", result: null });
    expect((await r.stub.runList(r.bind(), {})).runs).toHaveLength(1);
  });

  it("held back by its agent's own wake cap is unread: withdrawn at its due, and offered on",
     async () => {
    const r = await gated();
    await writeControl(env.CONTROL, { outside: "on", ordinary: "canary", canary: [r.name],
                                      inbound: false, tiers: TIERS });
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r, "mcp_event");
    await r.stub.wakeSubscribe(muse.client, subscription("alpha", { client: MUSE.client }));
    const { generation } = await r.stub.policyRead(r.bind());
    await r.stub.policyWakeLimits(r.session(), { agent_id: muse.agent, max_wakes_per_hour: 1,
                                                 batch_window_s: 0,
                                                 expected_generation: generation });
    const first = await scheduled(r, "first");
    expect(first.place).toBe(`main:${muse.agent}`);
    await drainDue(r.stub);  // its wake spends the hour's one
    const second = await scheduled(r, "second");
    expect(second.place).toBe(`main:${muse.agent}`);
    await drainDue(r.stub);
    const handOff = (run: RunReceipt) => r.sql(
      "SELECT r.state, r.failed_reason FROM ledger_recipients r JOIN ledger_messages m ON " +
        "m.message_id = r.message_id WHERE m.client_message_id = ?", `hand-off:${run.run_id}`);
    expect(await handOff(second)).toEqual([{ state: "held_cap", failed_reason: null }]);
    await dueNow(r, second);
    expect(await handOff(second)).toEqual([{ state: "failed", failed_reason: DUE_PASSED }]);
    expect((await status(r, second)).place).toBe("sandbox");
  });

  it("is the only post under a hand-off's client message id: a run's own is refused",
     async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), MAIN, "main");
    expect((await failure(() => r.stub.roomPost(runBinding(r, start), {
      room_id: dm(nativeId("main")), client_message_id: "hand-off:x", body: "a fake hand-off",
      parent_id: null }))).message).toBe(RESERVED_MESSAGE_ID);
  });

  it("is never made for attended work by a pull-only agent", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    await ownMuse(r);
    const run = await r.stub.agentSubmit(r.bind({ control: OPEN_RECORD }), {
      message: "now, please", client_send_id: "now-1" });
    expect(run.place).toBe("sandbox");
  });
});

describe("a schedule whose run waits for its one place", () => {
  it("fires no second run: the waiting run is the one catch-up, due by the newest fire",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "desk", MAIN);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { ...places.agents, desk: { places: ["device"] } } }));
    const made = await r.stub.agentRun(r.bind(), { agent: "desk", input: "tidy the desk",
                                                   cron: "0 7 * * *", due_s: 3600 }) as
      { schedule_id: string };
    await fire(r, made.schedule_id, 600);
    const first = await r.sql("SELECT id, state FROM runs") as { id: string; state: string }[];
    expect(first).toEqual([{ id: first[0]!.id, state: "waiting" }]);
    const due = async () => (await r.sql("SELECT due FROM run_offers WHERE run = ?",
                                         first[0]!.id) as { due: number }[])[0]!.due;
    const before = await due();
    await fire(r, made.schedule_id);
    expect(await r.sql("SELECT id, state FROM runs")).toEqual(first);
    expect(await due()).toBeGreaterThan(before);
  });
});

describe("the scheduled run and its hand-off are admitted together", () => {
  it.each([999, 1000])("delivers only admitted work with %i runs already live",
                       { tags: ["large"] }, async (live) => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const made = await r.stub.agentRun(r.bind(), {
      agent: "main", input: "boundary brief", at: Date.now() / 1000 + 3600,
    }) as { schedule_id: string };
    // Away receipts stay live while their device is absent. The schedule, its admission,
    // the hand-off, and the receiving agent's read use the ordinary doors.
    const now = Date.now() / 1000;
    await r.sql("WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seed " +
      "WHERE i < ?) INSERT INTO runs (id, agent, conversation, source, credential, place, " +
      "state, initiator, unattended, created_at, lease_id, epoch, beat_at) SELECT " +
      "printf('run_%032x', i), 'seed', printf('cv_%032x', i), 'claude-code', 'vendor_login', " +
      "'device:seed', 'away', 'owner', 0, ?, printf('%032x', i), i, ? FROM seed", live, now, now);
    await fire(r, made.schedule_id);
    const { messages } = await r.stub.mailboxRead(muse.client, { limit: 10 });
    const admitted = await r.sql("SELECT id FROM runs WHERE agent = 'main'") as { id: string }[];
    expect(admitted).toHaveLength(live === 1000 ? 0 : 1);
    expect(messages).toHaveLength(admitted.length);
    for (const run of admitted) expect(messages[0]!.body).toContain(run.id);
    expect(await r.sql("SELECT last_run FROM run_schedules WHERE id = ?", made.schedule_id))
      .toEqual(live === 1000 ? [{ last_run: null }] : []);
  });

  it("records the one-time schedule before its due and the completed handoff after it", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const at = Math.floor(Date.now() / 1000) + 120;
    const { schedule_id } = await r.stub.agentRun(r.bind(), {
      agent: "main", input: "morning brief", at,
    }) as { schedule_id: string };
    const before = replay((await generate(r.stub)).lines);
    const scheduleKey = JSON.stringify([schedule_id]);
    expect(JSON.parse(before.run_schedules![scheduleKey]!)).toMatchObject({
      id: schedule_id, next_at: at, last_run: null,
    });
    expect(Object.keys(before.runs!)).toHaveLength(0);

    onTestFinished(() => { vi.useRealTimers(); });
    clockAt(at + 1);
    await lanePass(r);
    const [run] = (await r.stub.runList(r.bind(), {})).runs;
    const [mail] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    expect(mail!.body).toContain(run!.run_id);
    await r.stub.roomPost(muse.client, { room_id: mail!.room_id, client_message_id: "finished",
      body: "The brief is ready.", parent_id: mail!.message_id });
    await r.stub.mailboxAck(muse.client, { through: mail!.seq });
    await lanePass(r);
    const after = replay((await generate(r.stub)).lines);
    expect(after.run_schedules![scheduleKey]).toBeUndefined();
    expect(JSON.parse(after.runs![JSON.stringify([run!.seq])]!)).toMatchObject({
      id: run!.run_id, state: "succeeded", result: "The brief is ready.",
    });
    const recipientKey = JSON.stringify([mail!.message_id, muse.agent]);
    expect(JSON.parse(after.ledger_recipients![recipientKey]!)).toMatchObject({ unacked: 0 });
  });

  it("backs up a refused waiting promotion and the later acknowledged handoff", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    await ownerPlaces(r.stub, r.bind(), places => ({ ...places, agents: { main: { places: ["device"] } } }));
    const input = "brief after the computer returns";
    const run = await scheduled(r, input);
    expect(run.state).toBe("waiting");
    await r.sql("CREATE TRIGGER interrupt_promotion BEFORE UPDATE OF state ON runs " +
                "WHEN OLD.state = 'waiting' AND NEW.state = 'queued' BEGIN " +
                "SELECT RAISE(ABORT, 'interrupted promotion'); END");
    await ownerPlaces(r.stub, r.bind(), () => ({}));
    await lanePass(r);
    const pending = replay((await generate(r.stub)).lines);
    const [listed] = (await r.stub.runList(r.bind(), { limit: 1 })).runs;
    expect(listed?.run_id).toBe(run.run_id);
    const receipt = JSON.stringify([listed!.seq]);
    const request = JSON.stringify([run.run_id]);
    expect(JSON.parse(pending.runs![receipt]!)).toMatchObject({ id: run.run_id, state: "waiting" });
    expect(JSON.parse(pending.run_inputs![request]!)).toMatchObject({ prompt: input });
    const mailIds = Object.values(pending.ledger_messages!).map(line => JSON.parse(line).client_message_id);
    expect(mailIds).not.toContain(handOffId(run.run_id));
    expect((await r.stub.mailboxRead(muse.client, { limit: 10 })).messages).toEqual([]);

    await r.sql("DROP TRIGGER interrupt_promotion");
    onTestFinished(() => { vi.useRealTimers(); });
    later(LANE_RETRY_S + 1);
    await lanePass(r);
    const { messages } = await r.stub.mailboxRead(muse.client, { limit: 10 });
    expect(messages).toHaveLength(1);
    const mail = messages[0]!;
    expect(mail.body).toContain(run.run_id);
    expect(mail.body).toContain(input);
    await r.stub.roomPost(muse.client, { room_id: mail.room_id, client_message_id: "brief-done",
                                        body: "Brief finished.", parent_id: mail.message_id });
    await r.stub.mailboxAck(muse.client, { through: mail.seq });
    await lanePass(r);
    const done = replay((await generate(r.stub)).lines);
    expect(JSON.parse(done.runs![receipt]!)).toMatchObject({
      id: run.run_id, state: "succeeded", result: "Brief finished.",
    });
    expect(done.run_inputs![request]).toBeUndefined();
    expect(JSON.parse(done.ledger_recipients![JSON.stringify([mail.message_id, muse.agent])]!))
      .toMatchObject({ unacked: 0 });
  });

  it("retains the due input without a run or delivery if claiming the schedule fails", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const made = await r.stub.agentRun(r.bind(), {
      agent: "main", input: "morning brief", at: Date.now() / 1000 + 3600,
    }) as { schedule_id: string };
    await r.sql("CREATE TRIGGER fail_schedule_claim BEFORE DELETE ON run_schedules " +
                "BEGIN SELECT RAISE(ABORT, 'interrupted claim'); END");
    await fire(r, made.schedule_id);
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([{ id: made.schedule_id }]);
    expect((await r.stub.mailboxRead(muse.client, { limit: 10 })).messages).toEqual([]);
    expect(await r.sql("SELECT id FROM runs")).toEqual([]);
    await r.sql("DROP TRIGGER fail_schedule_claim");
    onTestFinished(() => { vi.useRealTimers(); });
    later(LANE_RETRY_S + 1);
    await lanePass(r);
    const [run] = await r.sql("SELECT id FROM runs") as { id: string }[];
    expect(run).toBeDefined();
    const delivered = async () => (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    const mail = await delivered();
    expect(mail).toHaveLength(1);
    expect(mail[0]!.body).toContain(run!.id);
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([]);
    await lanePass(r);
    expect(await r.sql("SELECT id FROM runs")).toEqual([run]);
    expect((await delivered()).map(({ message_id }) => message_id)).toEqual([mail[0]!.message_id]);
  });
});
