/**
 * The vendors' own agents take runs (ADR-040 decisions 1 and 3; `untangle-2026-11/
 * place-unattended.md`), driven as the owner and its outside agent drive the object: a run
 * handed to the owner's own AI app's agent as mail held until it acks, its reply the run's
 * result; a hand-off still unread at its due withdrawn and the run offered on, and an agent
 * that leaves hand-offs unread skipped until it reads its mail; and a schedule whose run
 * waits for its one place firing no second run.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { TIERS, writeControl } from "../../ci/fixtures";
import type { Vendor } from "../../contract/src/apps";
import { nativeId } from "../../contract/src/binding";
import type { Binding } from "../../contract/src/binding";
import { PLACE_BYTES } from "../../contract/src/limits";
import { DUE_PASSED, RESERVED_MESSAGE_ID } from "../src/ledger";
import { HANDOFF_MISSES, MODEL_CHOSEN, type RunReceipt } from "../src/runs";
import { restored } from "./generation-support";
import { gated, type Gated } from "./gateway-support";
import { dm, MCP, MUSE, signedIn, subscription } from "./ledger-support";
import {
  ALL_SCOPES, defineAgent, OPEN_RECORD, ownerPlaces, ownerRun, ownerWaits, runBinding,
} from "./runs-support";
import { drainDue, failure, storesOn } from "./support";

/** Claude Code on the owner's plan, which no sandbox here has signed in. */
const MAIN = Object.freeze({ engine: "claude-code", scopes: ALL_SCOPES });

/**
 * The owner's Muse: admitted, its grant full (so it is the owner's `main`, as a grant is until
 * the owner names another), and registered as a pull agent, or by `method`; its sign-in named
 * `vendor`, or none. Its binding, and its agent id.
 */
async function ownMuse(r: Gated, method = "pull", vendor: Vendor | null = null):
    Promise<{ client: Binding; agent: string }> {
  const admitted = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn(),
                            ...vendor === null ? {} : { vendor } });
  await r.stub.outsideAgents(admitted);
  const { revision } = (await r.stub.grantList(r.bind())).clients
    .find((entry) => entry.client === MUSE.client)!;
  await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                       scopes: [], expected_revision: revision, name: "Muse" });
  const { card_id, digest } = await r.stub.registerPropose(admitted, {
    display_name: "Muse", delivery_method: method });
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

/** The owner's schedule of `agent` on `input` (`run_start`), fired now: its run. */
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

  it("answered by a blank reply is failed for no answer, and posts nothing", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "the morning brief");
    const [handed] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    await r.stub.roomPost(muse.client, { room_id: handed!.room_id, client_message_id: "blank",
                                         body: " \n", parent_id: handed!.message_id });
    await r.stub.mailboxAck(muse.client, { through: handed!.seq });
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "no_answer" });
    expect((await r.stub.mailboxRead(r.bind(), { limit: 10 })).messages).toEqual([]);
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
    // Replies to its withdrawn hand-offs, a minute after its read, are no misses: it stays a
    // place, and their rows keep no failure's reason.
    const withdrawn = await r.sql("SELECT m.message_id, m.room_id FROM ledger_messages m JOIN " +
      "ledger_recipients r ON r.message_id = m.message_id WHERE r.failed_reason = ?",
                                  DUE_PASSED) as { message_id: string; room_id: string }[];
    expect(withdrawn).toHaveLength(HANDOFF_MISSES);
    await r.sql("UPDATE ledger_recipients SET changed_at = changed_at - 60, " +
                "read_at = read_at - 60");
    for (const [n, mail] of withdrawn.entries()) {
      await r.stub.roomPost(muse.client, { room_id: mail.room_id, client_message_id: `late-${n}`,
                                           body: "late", parent_id: mail.message_id });
    }
    expect(await unattended()).toMatchObject({ place: `main:${muse.agent}` });
    expect(await r.sql("SELECT DISTINCT state, failed_reason FROM ledger_recipients WHERE " +
                       `message_id IN (${withdrawn.map(() => "?").join(", ")})`,
                       ...withdrawn.map((mail) => mail.message_id)))
      .toEqual([{ state: "replied", failed_reason: null }]);
  });

  it("is named by its AI app, its client's vendor, and says whether that agent has read it",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    // Muse's sign-in named it by its own name, which no host verified.
    const muse = await ownMuse(r, "pull", { id: "muse", verified: false });
    const named = { place: `main:${muse.agent}`, app: "Meta Muse", app_verified: false };
    expect((await r.stub.agentModel(r.bind(), { agent_id: "main" })).unattended)
      .toMatchObject(named);
    const run = await scheduled(r, "the morning brief");
    const listed = async () => (await r.stub.runList(r.bind(), {})).runs[0];
    expect(run).toMatchObject({ ...named, handoff_read: false });
    expect(await listed()).toMatchObject({ ...named, handoff_read: false });
    // The owner's notice of where its runs go names the app, never the agent's id.
    const chosen = (await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === MODEL_CHOSEN).map(({ detail }) => detail);
    expect(chosen).toEqual([expect.stringContaining(
      "in your Meta Muse agent (its own name, not verified)")]);
    expect(chosen.join()).not.toContain(muse.agent);
    // Muse reads it at its own pass: read, and not answered yet.
    const [handed] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    expect(await status(r, run)).toMatchObject({ ...named, handoff_read: true });
    expect(await listed()).toMatchObject({ ...named, handoff_read: true });
    // Answered: no hand-off stands from its reply on, before the lane's pass settles the run.
    // The reply's alarm is held in the same turn, so no pass settles it before it is read.
    await r.in(async (instance, state) => {
      await instance.roomPost(muse.client, { room_id: handed!.room_id, body: "Nothing due.",
                                             client_message_id: "done",
                                             parent_id: handed!.message_id });
      await state.storage.deleteAlarm();
    });
    expect(await status(r, run)).toMatchObject({ ...named, state: "running", handoff_read: null });
    expect(await listed()).toMatchObject({ ...named, state: "running", handoff_read: null });
    // The run settles, still on Muse, once the lane's pass runs.
    await r.in((_instance, state) => state.storage.setAlarm(Date.now()));
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ ...named, state: "succeeded",
                                                 handoff_read: null });
  });

  it("is named by its client's sign-in alone, never by the delivery method it registered",
     async () => {
    // A verified Claude sign-in that registered ChatGPT's own delivery method is Claude.
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const claude = await ownMuse(r, "mcp_event", { id: "claude", verified: true });
    expect(await scheduled(r, "brief")).toMatchObject({
      place: `main:${claude.agent}`, app: "Claude", app_verified: true, handoff_read: false });
    // A client whose sign-in named no app, registered with Grok's, is no app.
    const r2 = await gated();
    await defineAgent(r2.stub, r2.bind(), "main", MAIN);
    const custom = await ownMuse(r2, "webhook");
    const run = await scheduled(r2, "brief", "main", { due_s: 600 });
    expect(run).toMatchObject({ place: `main:${custom.agent}`, app: null, app_verified: null,
                                handoff_read: false });
    // Offered on, unread, to the sandbox: a run at any other place names no app.
    await dueNow(r2, run);
    expect(await status(r2, run)).toMatchObject({ place: "sandbox", app: null,
                                                  app_verified: null, handoff_read: null });
  });

  it("is settled at once by the owner's Stop, its unread hand-off withdrawn", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "never mind");
    expect(run.place).toBe(`main:${muse.agent}`);
    const handed = String((await r.sql("SELECT handed FROM run_offers WHERE run = ?",
                                       run.run_id))[0]!["handed"]);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "cancelled" });
    expect((await r.stub.mailboxRead(muse.client, { limit: 10 })).messages).toEqual([]);
    // Withdrawn unread, the hand-off reads as never read, and is withdrawn once only.
    expect(await r.in((_i, state) => {
      const { ledger, gate } = storesOn(state);
      return gate.write(() => [ledger.handoffRead(handed, muse.agent),
                               ledger.withdraw(handed, muse.agent)]);
    })).toEqual([false, false]);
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

  it("live at an export, is settled lost by the restore's fence, which fences its agent's " +
     "grant, and its conversation's next input runs", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const run = await scheduled(r, "the morning brief");
    expect(run).toMatchObject({ place: `main:${muse.agent}`, state: "running" });
    const [handed] = (await r.stub.mailboxRead(muse.client, { limit: 10 })).messages;
    await restored(r.stub, r.name);
    const again = await gated(r.name);
    expect(await status(again, run)).toMatchObject({ state: "unknown", code: "lost" });
    // No authority of the export's comes back: Muse, its grant fenced, neither reads the
    // hand-off again nor answers it, and the run is offered to no one.
    expect((await failure(() => again.stub.mailboxRead(muse.client, { limit: 10 }))).message)
      .toBe("outside client revoked");
    expect((await failure(() => again.stub.roomPost(muse.client, {
      room_id: handed!.room_id, client_message_id: "late", body: "Brief.",
      parent_id: handed!.message_id }))).message).toBe("outside client revoked");
    expect(await again.sql("SELECT run FROM run_offers")).toEqual([]);
    // Its conversation's next input runs, on the owner's plan in the sandbox.
    const next = await again.stub.agentSubmit(again.bind(), {
      message: "and now?", client_send_id: "next-1", agent_id: "main",
      conversation_id: run.conversation_id });
    expect(next).toMatchObject({ conversation_id: run.conversation_id, place: "sandbox",
                                 state: "running" });
    await lanePass(again);
    expect(await status(again, next)).toMatchObject({ state: "running", settled_at: null });
    expect(await status(again, run)).toMatchObject({ state: "unknown", code: "lost" });
    expect(await again.sql("SELECT run FROM run_grants")).toEqual([{ run: next.run_id }]);
  });

  it("held back by its agent's own wake cap is unread: withdrawn at its due, and offered on",
     async () => {
    const r = await gated();
    await writeControl(env.CONTROL, { outside: "on", ordinary: "canary", canary: [r.name],
                                      inbound: false, tiers: TIERS });
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r, "mcp_event");
    await r.stub.wakeSubscribe(muse.client, subscription({ client: MUSE.client }));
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

  it("is previewed only for an input it can take: one past an inline body is previewed at the " +
     "next place, as its admission would place it (the app's steer, place-app-2.md)",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    const preview = async (message?: string) => (await r.stub.agentModel(r.bind(), {
      agent_id: "main", ...message === undefined ? {} : { message } })).unattended;
    expect(await preview()).toMatchObject({ place: `main:${muse.agent}` });
    expect(await preview("a short brief")).toMatchObject({ place: `main:${muse.agent}` });
    const long = "b".repeat(PLACE_BYTES);
    expect(await preview(long)).toMatchObject({ place: "sandbox" });
    expect(await scheduled(r, long)).toMatchObject({ place: "sandbox" });
    expect((await failure(() => r.stub.agentModel(r.bind(), { agent_id: "main",
                                                              message: "" }))).code)
      .toBe("invalid");
  });
});

describe("the owner's AI app as a waiting run's move (place-app.md)", () => {
  it("is listed only while its agent may take the run: never past the run's due", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    const muse = await ownMuse(r);
    // Its name may use only a computer, and none is on: the scheduled run waits.
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { main: { places: ["device"] } } }));
    const run = await scheduled(r, "tidy the desk", "main", { due_s: 3600 });
    expect(run).toMatchObject({ state: "waiting", movable: [], key_offer: false });
    // Past its due, its name let use the owner's pull-only Muse: its turn hands it over not,
    // and no move would, so none is listed, and the move is refused.
    await r.sql("UPDATE run_offers SET due = ? WHERE run = ?", Date.now() / 1000 - 1,
                run.run_id);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { main: { places: ["device", "main_pull"] } } }));
    await lanePass(r);
    expect(await status(r, run)).toMatchObject({ state: "waiting", movable: [] });
    const owner = { ...r.session(), control: OPEN_RECORD };
    expect((await failure(() => r.stub.runMove(owner, { run_id: run.run_id,
                                                        place: "main_pull" }))).code)
      .toBe("run_not_movable");
    // Attended work, with no due, that no attended order hands to a pull-only agent: Muse is
    // listed, at the place the move would hand it to, and its sign-in named no app, so none is
    // named; the move hands it over there.
    const attended = await ownerWaits(r.stub, r.bind(), "main");
    expect(await status(r, attended)).toMatchObject({ state: "waiting", movable: [
      { kind: "main_pull", place: `main:${muse.agent}`, app: null, app_verified: null }] });
    expect(await r.stub.runMove(owner, { run_id: attended.run_id, place: "main_pull" }))
      .toMatchObject({ state: "running", place: `main:${muse.agent}`, movable: [] });
  });

  it("names the AI app the move would hand the run to, by its client's vendor, in every answer " +
     "the owner moves runs from", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", MAIN);
    // A verified Claude sign-in that registered Grok's own delivery method is Claude.
    const claude = await ownMuse(r, "webhook", { id: "claude", verified: true });
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { main: { places: ["device", "main_pull"] } } }));
    const attended = await ownerWaits(r.stub, r.bind(), "main");
    const moves = [{ kind: "main_pull", place: `main:${claude.agent}`, app: "Claude",
                     app_verified: true }];
    expect(await status(r, attended)).toMatchObject({ state: "waiting", movable: moves });
    expect((await r.stub.runList(r.bind(), {})).runs.find((run) =>
      run.run_id === attended.run_id)).toMatchObject({ movable: moves });
    // The move hands it to that agent, as the button named it.
    expect(await r.stub.runMove({ ...r.session(), control: OPEN_RECORD },
                                { run_id: attended.run_id, place: "main_pull" }))
      .toMatchObject({ state: "running", place: `main:${claude.agent}`, app: "Claude",
                       movable: [] });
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
