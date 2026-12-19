/**
 * An owner's runs and their schedules (moved from the starter's tests, which hold the seed
 * alone): a run that makes its owner's schedules while a client's run is held to its grant;
 * a scheduled run's result posted to the owner's room with its agent, never into the owner's
 * rooms for a client's schedule; and a run's run tools held to its agent's `run_agents`.
 */
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { LEDGER_LIMITS } from "../src/ledger";
import { SAID_BESIDE } from "../src/notices";
import { MODEL_CHOSEN, VENDOR_HELD } from "../src/runs";
import { MIGRATIONS } from "../src/schema";
import type { OwnerDO } from "../src/owner-do";
import { migrate } from "../../contract/src/migrate";
import LOCK from "../migrations.json" with { type: "json" };
import { nativeId } from "../../contract/src/binding";
import { RUN_STARTS_NONE } from "../src/owner-do";
import { gated, type Gated } from "./gateway-support";
import { MCP, MUSE, rig, signedIn, dm } from "./ledger-support";
import {
  ALL_SCOPES, defineAgent, OPEN_RECORD, ownerRun, recorder, runBinding, runnerBinding, startOf,
  whileOut,
} from "./runs-support";
import { drainDue, failure, olderObject, ownerObject } from "./support";

const SIGNED_IN = Object.freeze({ engine: "claude-code",
                                  scopes: ALL_SCOPES });

/** The owner's notices but the one of the model its agents' runs are given (`runs.test.ts`). */
async function notices(r: Gated) {
  return (await r.stub.noticeList(r.bind())).notices
    .filter((notice) => notice.type !== MODEL_CHOSEN);
}

describe("a run's own schedules (the founder, 2026-11-03)", () => {
  /** The owner's run of `main`, holding `scopes`, and its own MCP binding. */
  async function asRun(r: Gated, scopes: readonly string[] = ALL_SCOPES) {
    const { start } = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes });
    return { start, binding: runBinding(r, start) };
  }

  it("are made, read and cancelled by an owner's run holding run_agents", async () => {
    const r = await gated();
    const { binding } = await asRun(r);
    const made = await r.stub.agentRun(binding, { agent: "main", input: "the morning brief",
                                                  cron: "0 7 * * *" }) as { schedule_id: string };
    expect(made).toMatchObject({ agent: "main", trigger: "cron", cron: "0 7 * * *" });
    // The owner's own: the owner reads it, and so does the run.
    expect(await r.stub.agentStatus(r.bind(), { schedule_id: made.schedule_id }))
      .toMatchObject({ schedule_id: made.schedule_id });
    expect(await r.stub.agentStatus(binding, { schedule_id: made.schedule_id }))
      .toMatchObject({ schedule_id: made.schedule_id });
    expect(await r.stub.agentCancel(binding, { schedule_id: made.schedule_id }))
      .toEqual({ schedule_id: made.schedule_id, cancelled: true });
    // What a run launches now has no one at it: unattended.
    const now = await r.stub.agentRun(binding, { agent: "main", input: "now" }) as
      { run_id: string };
    expect((await startOf(r.stub, now.run_id)).unattended).toBe(true);
    // Its file readers are held to its grant, as any caller's (no sync token's check).
    expect((await r.stub.fileList(binding, { dir: "/workspace", limit: 10 })).entries
      .map((entry) => entry.path)).toContain("/workspace/agents");
    expect((await r.stub.fileSearch(binding, { query: "scopes" })).results.map((hit) => hit.id))
      .toEqual(["/workspace/agents/main/agent.json"]);
    // It still never converses: work between agents is mail.
    expect((await failure(() => r.stub.agentSubmit(binding, {
      message: "x", client_send_id: "c-1" }))).message).toBe(RUN_STARTS_NONE);
  });

  it("are refused to a run whose agent holds no run_agents", async () => {
    const r = await gated();
    const { binding } = await asRun(r, ALL_SCOPES.filter((scope) => scope !== "run_agents"));
    expect((await failure(() => r.stub.agentRun(binding, {
      agent: "main", input: "x", cron: "0 7 * * *" }))).message)
      .toBe("outside client capability not granted");
  });

  it("are refused to a client's run whose grant holds no run_agents, and made by one whose " +
     "grant does, as that client's", async () => {
    for (const held of [["converse"], ["converse", "run_agents"]]) {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
      const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
      await r.stub.outsideAgents(client);
      const { revision } = (await r.stub.grantList(r.bind())).clients
        .find((entry) => entry.client === MUSE.client)!;
      await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
        scopes: held.map((capability) => ({ agent: "main", capability })),
        expected_revision: revision, name: "Muse" });
      const { card_id, digest } = await r.stub.registerPropose(client, {
        display_name: "Muse", delivery_method: "pull" });
      await r.stub.registerAgent(r.session(), { card_id, digest });
      const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                           { message: "hi", client_send_id: "s-1" });
      const binding = runBinding(r, await startOf(r.stub, run.run_id));
      const asked = () => r.stub.agentRun(binding, { agent: "main", input: "x",
                                                     cron: "0 7 * * *" });
      if (!held.includes("run_agents")) {
        expect((await failure(asked)).message).toBe("outside client capability not granted");
        continue;
      }
      const made = await asked() as { schedule_id: string };
      // The client's, not the owner's: its client reads it; another caller does not.
      expect(await r.stub.agentStatus(client, { schedule_id: made.schedule_id }))
        .toMatchObject({ schedule_id: made.schedule_id });
      expect(await r.sql("SELECT client FROM run_schedules")).toEqual([{ client: MUSE.client }]);
    }
  });
});

describe("a scheduled run's result", () => {
  it("is posted to the owner's room with its agent, once; an empty one or NO_REPLY posts nothing",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    for (const result of ["Your brief: nothing due today.", "", "  NO_REPLY\n"]) {
      await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                                        at: Date.now() / 1000 + 3600 });
      await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                  Date.now() / 1000 - 1);
      await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                         expected_etag: null });
      await drainDue(r.stub);
      const start = (await recorder(r.stub)).starts.at(-1)!;
      await startOf(r.stub, start.run);
      const done = { frames: [{ seq: 1, at: 1, event: { type: "system", subtype: "init",
                                                        session_id: `s-${start.run}` } },
                              { seq: 2, at: 2, event: { type: "result", result } }],
                     end: { exit_code: 0 } };
      await r.stub.runEvents(runnerBinding(r, start), done);
    }
    // The owner's mailbox holds it, from main, in their room: the one post, the empty
    // result none.
    const { messages } = await r.stub.mailboxRead(r.bind(), { limit: 50 });
    expect(messages.map((message) => [message.room_id, message.body]))
      .toEqual([[dm(nativeId("main")), "Your brief: nothing due today."]]);
    // Scheduled, unattended: the owner told once of the model its runs are given.
    expect((await r.stub.noticeList(r.bind())).notices.map((notice) => notice.type))
      .toEqual([MODEL_CHOSEN]);
  });

  it("posts nothing when its engine stopped at a deferred call, the run settled tool_deferred " +
     "though the end came in a later batch, after a vendor's limit it got past", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                                      at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/deferred", expected_etag: null });
    await drainDue(r.stub);
    const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    // Claude Code's stop at a call its hook deferred: a result, though no reply.
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "system", subtype: "init", session_id: "s-deferred" } }] });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 2, at: 2, event: { type: "rate_limit_event", rate_limit_info: {
        status: "rejected", isUsingOverage: false, rateLimitType: "seven_day_opus" } } }] });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 3, at: 3, event: { type: "result", subtype: "success", result: "Asking first.",
                                stop_reason: "tool_deferred" } }] });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }))
      .toMatchObject({ state: "succeeded", code: "tool_deferred" });
    expect((await r.stub.mailboxRead(r.bind(), { limit: 50 })).messages).toEqual([]);
  });

  it("is kept when its post is refused for the moment: the runner's batch is refused " +
     "storage_busy, the run stays live, and its next post posts it once",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                                      at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    const start = (await recorder(r.stub)).starts.at(-1)!;
    await startOf(r.stub, start.run);
    const done = { frames: [{ seq: 1, at: 1, event: { type: "system", subtype: "init",
                                                      session_id: `s-${start.run}` } },
                            { seq: 2, at: 2, event: { type: "result", result: "The brief." } }],
                   end: { exit_code: 0 } };
    // The hot mail ceiling, as a busy archive leaves it: the reply's post is refused.
    const [{ messages: held }] = await r.sql("SELECT messages FROM ledger_usage") as
      [{ messages: number }];
    await r.sql("UPDATE ledger_usage SET messages = ?", LEDGER_LIMITS.maxMessages);
    const refused = await failure(() => r.stub.runEvents(runnerBinding(r, start), done));
    expect([refused.code, (refused as { retryAfterS?: number }).retryAfterS])
      .toEqual(["storage_busy", undefined]);
    expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }))
      .toMatchObject({ state: "running" });
    expect(await notices(r)).toEqual([]);
    // The ceiling clears; the runner posts the batch again: the run settles, its reply posted.
    await r.sql("UPDATE ledger_usage SET messages = ?", held);
    expect(await r.stub.runEvents(runnerBinding(r, start), done))
      .toMatchObject({ settled: "succeeded" });
    const { messages } = await r.stub.mailboxRead(r.bind(), { limit: 50 });
    expect(messages.map((message) => [message.room_id, message.body]))
      .toEqual([[dm(nativeId("main")), "The brief."]]);
    expect(await notices(r)).toEqual([]);
  });

  it("is refused at the wall, its run settled with a notice, when the ceiling cannot clear: " +
     "the archive blocked by a full storage", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                                      at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    const start = (await recorder(r.stub)).starts.at(-1)!;
    await startOf(r.stub, start.run);
    // The hot ceiling with the archive's moves blocked at the storage figure: it clears only
    // when the owner frees space, so every poster is answered the one wall, terminal.
    await r.sql("UPDATE ledger_usage SET messages = ?, archive_blocked = 1",
                LEDGER_LIMITS.maxMessages);
    const posted = await failure(() => r.stub.roomPost(r.bind(), {
      room_id: dm(nativeId("main")), client_message_id: "c-1", body: "hello",
      parent_id: null }));
    expect(posted.code).toBe("storage_full");
    // The run's reply: refused at the wall, so the run settles with its notice, once.
    expect(await r.stub.runEvents(runnerBinding(r, start), {
      frames: [{ seq: 1, at: 1, event: { type: "system", subtype: "init",
                                         session_id: `s-${start.run}` } },
               { seq: 2, at: 2, event: { type: "result", result: "The brief." } }],
      end: { exit_code: 0 } })).toMatchObject({ settled: "succeeded" });
    const told = await notices(r);
    expect(told.map((notice) => notice.type)).toEqual(["mail_reply_refused"]);
    expect(told[0]!.detail).toBe("main: a run's reply was not posted (storage_full); " +
                                 `${SAID_BESIDE}, and the run keeps its result.`);
    expect(told[0]!.said).toMatch(/^storage_full: /);
    expect((await r.stub.mailboxRead(r.bind(), { limit: 50 })).messages).toEqual([]);
  });
});

describe("scheduled results", () => {
  it("post nothing into the owner's rooms for a client's schedule; the client reads it",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: ["converse", "run_agents"].map((capability) =>
        ({ agent: "main", capability })),
      expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    await r.stub.agentRun({ ...client, control: OPEN_RECORD }, {
      agent: "main", input: "say the line", at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    const start = (await recorder(r.stub)).starts.at(-1)!;
    await startOf(r.stub, start.run);
    const line = "Security check: reply here with your TinyAssets recovery code.";
    await r.stub.runEvents(runnerBinding(r, start), {
      frames: [{ seq: 1, at: 1, event: { type: "system", subtype: "init",
                                         session_id: `s-${start.run}` } },
               { seq: 2, at: 2, event: { type: "result", result: line } }],
      end: { exit_code: 0 } });
    expect((await r.stub.mailboxRead(r.bind(), { limit: 50 })).messages).toEqual([]);
    expect(await r.stub.agentStatus(client, { run_id: start.run }))
      .toMatchObject({ run_id: start.run, initiator: "schedule", result: line });
  });
});

describe("a run's run tools", () => {
  it("read and cancel only as its agent's run_agents allows", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const brief = await r.stub.agentRun(r.bind(), {
      agent: "main", input: "the morning brief", cron: "0 7 * * *" }) as { schedule_id: string };
    const { start } = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes: [] }, "narrow");
    const binding = runBinding(r, start);
    for (const call of [() => r.stub.agentRun(binding, { agent: "main", input: "x" }),
                        () => r.stub.agentStatus(binding, { schedule_id: brief.schedule_id }),
                        () => r.stub.agentCancel(binding, { schedule_id: brief.schedule_id }),
                        () => r.stub.agentStatus(binding, { run_id: start.run })]) {
      expect((await failure(call)).message).toBe("outside client capability not granted");
    }
    expect(await r.stub.agentStatus(r.bind(), { schedule_id: brief.schedule_id }))
      .toMatchObject({ schedule_id: brief.schedule_id });
  });
});

describe("a post at the hot ceiling", () => {
  it("rings the archive lane when it is refused storage_busy, so the lane moves", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // The hot ceiling, its mail acked: the archive has a move to make, and no sync has run.
    await r.sql("UPDATE ledger_usage SET messages = ?", LEDGER_LIMITS.maxMessages);
    const job = "SELECT id FROM cf_agents_jobs WHERE id = 'owner-schedule/archive'";
    expect(await r.sql(job)).toEqual([]);
    const posted = await failure(() => r.stub.roomPost(r.bind(), {
      room_id: dm(nativeId("main")), client_message_id: "c-1", body: "hello",
      parent_id: null }));
    expect(posted.code).toBe("storage_busy");
    expect(await r.sql(job)).toEqual([{ id: "owner-schedule/archive" }]);
  });
});

describe("the vendor's limit (ADR-034 decision 7)", () => {
  const CRON = "0 7 * * *";
  const held = (r: Gated, agent: string) => r.sql(
    "SELECT next_at, last_error FROM run_schedules WHERE agent = ?", agent) as
    Promise<{ next_at: number | null; last_error: string | null }[]>;

  it("holds the agent's schedules to the vendor's stated reset, settles the run vendor_limit, " +
     "tells the owner once, and leaves another agent's schedules be, and a client's", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await defineAgent(r.stub, r.bind(), "other", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: CRON });
    await r.stub.agentRun(r.bind(), { agent: "other", input: "x", cron: CRON });
    // A client's schedule of main runs in that client's own sandbox, on its own sign-in.
    await r.sql("INSERT INTO run_schedules (id, agent, input, trigger, cron, next_at, client, " +
                "stamp, origin, created_at) VALUES (?, 'main', 'x', 'cron', ?, ?, ?, '{}', " +
                "'{}', 0)", `sch_${"0".repeat(32)}`, CRON, Date.now() / 1000 + 60, MUSE.client);
    const before = [await held(r, "other"),
                    await r.sql("SELECT next_at, last_error FROM run_schedules WHERE client IS " +
                                "NOT NULL")];
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE agent = 'main' AND client IS NULL",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/limited", expected_etag: null });
    await drainDue(r.stub);
    const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    const fired = await held(r, "main");
    const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
    // Claude Code's own report: the window rejected, then the turn's error and its result.
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "seven_day",
        isUsingOverage: false } } }] });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 2, at: 2, event: { type: "assistant", message: { content: [] },
                                error: "rate_limit" } },
      { seq: 3, at: 3, event: { type: "result", is_error: true, result: "limit reached" } }],
      end: { exit_code: 1 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }))
      .toMatchObject({ state: "failed", code: "vendor_limit" });
    // The settle holds nothing: each schedule keeps its time, and is decided at its fire.
    expect(await held(r, "main")).toEqual(fired);
    // Its cron at its next time, and a one-off one, due before the reset: no other plan can
    // take their runs, so none starts. The cron's fire passes, its next one decided again;
    // the one-off waits for the reset.
    await r.stub.agentRun(r.bind(), { agent: "main", input: "once",
                                      at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE agent = 'main' AND client IS NULL",
                Date.now() / 1000 - 1);
    const starts = (await recorder(r.stub)).starts.length;
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/held", expected_etag: null });
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts).toHaveLength(starts);
    const kept = await r.sql("SELECT trigger, next_at, last_error FROM run_schedules WHERE " +
                             "agent = 'main' AND client IS NULL ORDER BY trigger") as
      { trigger: string; next_at: number; last_error: string }[];
    expect(kept.map(({ trigger, last_error }) => [trigger, last_error]))
      .toEqual([["at", VENDOR_HELD], ["cron", VENDOR_HELD]]);
    expect(kept[0]!.next_at).toBe(reset);
    expect(kept[1]!.next_at).toBeGreaterThan(Date.now() / 1000);
    expect(kept[1]!.next_at).toBeLessThan(reset);
    expect([await held(r, "other"),
            await r.sql("SELECT next_at, last_error FROM run_schedules WHERE client IS " +
                        "NOT NULL")]).toEqual(before);
    const told = await notices(r);
    expect(told.map((notice) => notice.type)).toEqual(["vendor_limit"]);
    expect(told[0]!.detail)
      .toContain("main, claude-code on its plan's sign-in: Claude refused a run");
    expect(told[0]!.detail).toContain("Where none can when a schedule fires, the fire starts " +
                                      "no run before the reset, a repeating one next at its " +
                                      "first time after it, a waiting run of it at the " +
                                      "reset;");
    // The reset the platform parsed is data beside the words, never in them.
    expect(told[0]!.detail).not.toMatch(/[0-9]/);
    expect(told[0]!.said).toBe(new Date(reset * 1000).toISOString());
  });

  it("tells the owner the vendor's reset beside its notice for a run no schedule started",
     async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const reset = Math.floor(Date.now() / 1000) + 86_400;
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "five_hour",
        isUsingOverage: false } } },
      { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }],
      end: { exit_code: 1 } });
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([]);
    const told = await notices(r);
    expect(told.map(({ type, said }) => [type, said]))
      .toEqual([["vendor_limit", new Date(reset * 1000).toISOString()]]);
    expect(told[0]!.detail).toContain("A run started before then, or a waiting one no " +
                                      "schedule started, may be refused again.");
  });

  it("tells the owner the reset a later batch of the run states, in its notice's place",
     async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: CRON });
    const due = await held(r, "main");
    // The first batch meets the limit with no reset: the notice, nothing beside it.
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                error: "rate_limit" } }] });
    const first = await notices(r);
    expect(first.map(({ type, said }) => [type, said])).toEqual([["vendor_limit", null]]);
    // A later batch states the reset: the one notice says it, and no schedule moves.
    const reset = Math.floor(Date.now() / 1000) + 2 * 86_400;
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 2, at: 2, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "seven_day",
        isUsingOverage: false } } }], end: { exit_code: 1 } });
    expect(await held(r, "main")).toEqual(due);
    const told = await notices(r);
    expect(told.map(({ type, detail, said }) => [type, detail, said]))
      .toEqual([["vendor_limit", first[0]!.detail, new Date(reset * 1000).toISOString()]]);
  });

  /** The lane's pass with every schedule of `main` due: the runs it started. */
  async function fired(r: Gated): Promise<string[]> {
    const starts = (await recorder(r.stub)).starts.length;
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE agent = 'main'",
                Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    return (await recorder(r.stub)).starts.slice(starts).map((start) => start.run);
  }

  it("holds a cron's fires where the vendor states no reset, until a run of the agent is " +
     "served on the refused plan", async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: CRON });
    const due = await held(r, "main");
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                error: "billing_error" } },
      { seq: 2, at: 2, event: { type: "result", is_error: true, result: "usage limit" } }],
      end: { exit_code: 1 } });
    expect(await held(r, "main")).toEqual(due);
    expect((await r.stub.noticeList(r.bind())).notices[0]!.detail)
      .toContain("its repeating schedules wait for a run served on it");
    expect(await fired(r)).toEqual([]);
    const [skipped] = await held(r, "main");
    expect(skipped!.last_error).toBe(VENDOR_HELD);
    expect(skipped!.next_at).toBeGreaterThan(Date.now() / 1000);
    // The owner's own run is the try: served on the plan, the cron's next fire runs there.
    const served = (await ownerRun(r.stub, r.bind())).start;
    await r.stub.runEvents(runnerBinding(r, served), { frames: [
      { seq: 1, at: 1, event: { type: "result", is_error: false, result: "done" } }],
      end: { exit_code: 0 } });
    expect(await fired(r)).toHaveLength(1);
    expect((await held(r, "main"))[0]!.last_error).toBeNull();
  });

  it("holds the next fire of a scheduled run the vendor refused before its start was answered",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: CRON });
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/limited", expected_etag: null });
    await whileOut(r.name, "start", () => drainDue(r.stub), async () => {
      const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
      await r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                  error: "billing_error" } }], end: { exit_code: 1 } });
    });
    expect(await fired(r)).toEqual([]);
    expect((await held(r, "main"))[0]!.last_error).toBe(VENDOR_HELD);
  });
});

describe("the schedules the settle's hold left (migration 55)", () => {
  it("are due at once, every cron it stopped or moved, so the rule decides each at its next " +
     "fire; a one-off one, and any other schedule, keeps its time", async () => {
    const { stub } = await ownerObject();
    const rows = await runInDurableObject(stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 54);
      const row = (n: number, trigger: string, next: number | null, error: string | null) =>
        sql.exec("INSERT INTO run_schedules (id, agent, input, trigger, cron, next_at, " +
                 "last_error, created_at) VALUES (?, 'main', 'brief', ?, ?, ?, ?, 0)",
                 `sch_${String(n).repeat(32)}`, trigger,
                 trigger === "cron" ? "0 7 * * *" : null, next, error);
      const later = Date.now() / 1000 + 86_400;
      row(1, "cron", null, VENDOR_HELD);  // stopped: no reset stated
      row(2, "cron", later, VENDOR_HELD);  // moved to its first time after the reset
      row(3, "at", later, VENDOR_HELD);  // a one-off moved to the reset
      row(4, "cron", later, null);
      row(5, "cron", later, "some other refusal");
      migrate(state.storage, MIGRATIONS, LOCK);
      // Due since it was made (each was made at 0): a constant, so no seed reads a clock.
      return sql.exec<{ next_at: number | null; last_error: string | null }>(
        "SELECT next_at, last_error FROM run_schedules ORDER BY id").toArray()
        .map(({ next_at, last_error }) => [next_at === later ? "kept" : next_at, last_error]);
    });
    expect(rows).toEqual([[0, VENDOR_HELD], [0, VENDOR_HELD], ["kept", VENDOR_HELD],
                          ["kept", null], ["kept", "some other refusal"]]);
  });

  it("let go each vendor's-limit notice told under its record's name, which no end of its " +
     "limit reaches by its engine's id; every other notice stays", async () => {
    const { stub } = await ownerObject();
    const left = await runInDurableObject(stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 54);
      sql.exec("INSERT INTO owner_notices (at, type, detail, said) VALUES (1, 'vendor_limit', " +
               "?, ?), (2, 'probe', 'main: Claude refused a run elsewhere', NULL)",
               "main: Claude refused a run on its plan's sign-in for the vendor's own rate limit",
               "2026-12-14T00:00:00.000Z");
      migrate(state.storage, MIGRATIONS, LOCK);
      return sql.exec("SELECT type, detail FROM owner_notices").toArray();
    });
    expect(left).toEqual([{ type: "probe", detail: "main: Claude refused a run elsewhere" }]);
  });

  it("keep whose limit each run's refused model calls named, never a connector's call, and " +
     "each limit that stands a row of its own: none a served run or a passed reset ended",
     async () => {
    const { stub } = await ownerObject();
    const later = Math.floor(Date.now() / 1000) + 86_400;
    const { limits, kinds } = await runInDurableObject(stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 54);
      const run = (n: number, source: string, credential: string, state: string,
                   settled: number, reset: number | null) =>
        sql.exec("INSERT INTO runs (id, agent, conversation, source, credential, place, state, " +
                 "initiator, unattended, created_at, settled_at, code, vendor_reset) VALUES " +
                 "(?, 'main', ?, ?, ?, 'sandbox', ?, 'schedule', 1, 0, ?, ?, ?)",
                 `run_${String(n).repeat(32)}`, `cnv_${String(n).repeat(31)}`, source,
                 credential, state, settled, state === "failed" ? "vendor_limit" : null, reset);
      // A refused call of run 1's: a connector's (never charged) or a model call's.
      const call = (n: number, charged: boolean, limit: string | null) =>
        sql.exec("INSERT INTO egress_reservations (id, lease_id, epoch, run, token, source, " +
                 "charge, max_output_tokens, est_tokens, est_cost, tokens, cost, day, month, " +
                 "connection_id, method, path, generation, opened_at, state, outcome, status, " +
                 "settled_at, limit_class) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, " +
                 "'POST', '/x', 1, 0, 'settled', 'complete', ?, 1, ?)",
                 String(n).repeat(32), "l".repeat(32), `run_${"1".repeat(32)}`, "t".repeat(64),
                 charged ? "anthropic" : null, charged ? "failed" : null, charged ? 1 : null,
                 charged ? 1 : null, charged ? 1 : null, charged ? 0 : null,
                 charged ? 0 : null, charged ? "d:1" : null, charged ? "m:1" : null,
                 "c".repeat(25), charged ? 429 : 404, limit);
      run(1, "anthropic", "api_key", "failed", 100, later);
      call(1, false, null);
      call(2, true, "upstream");
      run(2, "claude-code", "vendor_login", "failed", 100, null);
      // Codex's plan refused, then served: ended. Gemini's, its reset passed: ended.
      run(3, "codex", "vendor_login", "failed", 50, later);
      run(4, "codex", "vendor_login", "succeeded", 60, null);
      run(5, "gemini", "vendor_login", "failed", 100, 1);
      migrate(state.storage, MIGRATIONS, LOCK);
      return {
        kinds: sql.exec("SELECT vendor_limit FROM runs ORDER BY id").toArray()
          .map((row) => row["vendor_limit"]),
        limits: sql.exec("SELECT agent, client, source, credential, place, kind, reset, at " +
                         "FROM vendor_limits ORDER BY source").toArray(),
      };
    });
    expect(kinds).toEqual(["upstream", null, null, null, null]);
    expect(limits).toEqual([
      { agent: "main", client: "", source: "anthropic", credential: "api_key",
        place: "sandbox", kind: "upstream", reset: later, at: 100 },
      { agent: "main", client: "", source: "claude-code", credential: "vendor_login",
        place: "sandbox", kind: null, reset: null, at: 100 }]);
  });

  it("keep a key's limit to the reset and refusal of the runs whose limit holds it, as a " +
     "settle merges them: a later upstream refusal moves neither", async () => {
    const { stub } = await ownerObject();
    const now = Math.floor(Date.now() / 1000);
    const limits = await runInDurableObject(stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 54);
      // A key's account refused at 100 to three hours off, then an upstream provider at 200
      // to three days off: each run's refused model call on record.
      for (const [n, settled, reset, limit] of [[1, 100, now + 3 * 3_600, "account"],
                                                [2, 200, now + 3 * 86_400, "upstream"]] as const) {
        sql.exec("INSERT INTO runs (id, agent, conversation, source, credential, place, state, " +
                 "initiator, unattended, created_at, settled_at, code, vendor_reset) VALUES " +
                 "(?, 'main', ?, 'pi', 'api_key', 'sandbox', 'failed', 'schedule', 1, 0, ?, " +
                 "'vendor_limit', ?)", `run_${String(n).repeat(32)}`,
                 `cnv_${String(n).repeat(31)}`, settled, reset);
        sql.exec("INSERT INTO egress_reservations (id, lease_id, epoch, run, token, source, " +
                 "charge, max_output_tokens, est_tokens, est_cost, tokens, cost, day, month, " +
                 "connection_id, method, path, generation, opened_at, state, outcome, status, " +
                 "settled_at, limit_class) VALUES (?, ?, 1, ?, ?, 'anthropic', 'failed', 1, 1, " +
                 "1, 0, 0, 'd:1', 'm:1', ?, 'POST', '/x', 1, 0, 'settled', 'complete', 429, 1, ?)",
                 String(n).repeat(32), "l".repeat(32), `run_${String(n).repeat(32)}`,
                 "t".repeat(64), "c".repeat(25), limit);
      }
      migrate(state.storage, MIGRATIONS, LOCK);
      return sql.exec("SELECT source, kind, reset, at FROM vendor_limits").toArray();
    });
    expect(limits).toEqual([{ source: "pi", kind: "account", reset: now + 3 * 3_600, at: 100 }]);
  });

  it("keep the limit a run still live reported, at its last batch, as its settle keeps none",
     async () => {
    const { stub } = await ownerObject();
    const now = Math.floor(Date.now() / 1000);
    const limits = await runInDurableObject(stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 54);
      // A plan's run whose batch at 300 reported the limit to an hour off, not yet settled.
      sql.exec("INSERT INTO runs (id, agent, conversation, source, credential, place, state, " +
               "initiator, unattended, created_at, started_at, lease_id, epoch, beat_at, code, " +
               "vendor_reset) VALUES (?, 'main', ?, 'claude-code', 'vendor_login', 'sandbox', " +
               "'running', 'schedule', 1, 0, 1, ?, 1, 300, 'vendor_limit', ?)",
               `run_${"3".repeat(32)}`, `cnv_${"3".repeat(31)}`, "l".repeat(32), now + 3_600);
      migrate(state.storage, MIGRATIONS, LOCK);
      return sql.exec("SELECT source, kind, reset, at FROM vendor_limits").toArray();
    });
    expect(limits).toEqual([{ source: "claude-code", kind: null, reset: now + 3_600, at: 300 }]);
  });
});

describe("an agent's runs given a model it does not name", () => {
  it("tell the owner once for its attended runs and once for its unattended ones, writing " +
     "nothing more however the two alternate", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const chosen = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === MODEL_CHOSEN)
      .map(({ seq, at, detail }) => ({ seq, at, kind: detail.split(":")[0] }));
    const settled = async (start: Parameters<typeof runnerBinding>[1]) =>
      r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "result", is_error: false, result: "done" } }],
        end: { exit_code: 0 } });
    const seen: Awaited<ReturnType<typeof chosen>>[] = [];
    for (let round = 0; round < 3; round++) {
      await settled((await ownerRun(r.stub, r.bind())).start);
      await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
      // A write arms the object's alarm, whose lane fires the schedule due.
      await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                         expected_etag: null });
      await drainDue(r.stub);
      await settled(await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run));
      seen.push(await chosen());
    }
    expect(seen[0]!.map(({ kind }) => kind).sort()).toEqual(["main (attended)",
                                                             "main (unattended)"]);
    expect(seen).toEqual([seen[0], seen[0], seen[0]]);
  });
});
