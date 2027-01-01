/**
 * Runs' authority and liveness, in workerd: one sandbox an authority, each run's own secret
 * and the runner's, a client's revoke settling its runs at once, a client's schedules, the
 * runs' rows' bound under churn, a cancel's revoke, each run's own heartbeat, the tier
 * numbers' hand-off, and cases no other test holds. The rest of the runs' tests are
 * `runs.test.ts`.
 */
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { verifyToken } from "../../contract/src/routing-mac";
import { type Binding, nativeId, PLATFORM_CALLER } from "../../contract/src/binding";
import {
  BINDING_HEADER, CONVERSATION_HEADER, SOCKET_URL, TICKET_HEADER,
} from "../../contract/src/socket-shape";
import { AGENT_DISABLED, AGENT_FILES, agentPath } from "../../contract/src/agent-definition";
import { AGENT_CHANGED } from "../src/launch";
import { LEASE_TTL_S } from "../../contract/src/lease";
import {
  ERROR_BYTES, GRANT_ID_CHARS, INLINE_BYTES, RUN_WAIT_MS,
} from "../../contract/src/limits";
import { SAID_BESIDE } from "../src/notices";
import { SANDBOX_WAITING, SIGNIN_REQUIRED } from "../../contract/src/sandbox";
import { NO_CONVERSATION, RUN_ENDED, type RunReceipt, RUNS_KEPT } from "../src/runs";
import { agentsOwnerOnly } from "../src/paths";
import { OWNER } from "../src/authority";
import { OWN_CARD } from "../src/owner-do";
import {
  EVENT_FRAMES_MAX, EVENTS_BUSY, EVENTS_IN_FLIGHT, FRAME_UNITS_MAX, PostGate,
} from "../../contract/src/run-events";
import { TIER_UNREAD } from "../src/files";
import { eraseBegun, finished, wipedWhole } from "./erasure-support";
import { gated, type Gated } from "./gateway-support";
import { MCP, MUSE, signedIn, dm } from "./ledger-support";
import {
  ALL_SCOPES, answeredEnd, cancelled, claudeAnswer, defineAgent, framed, hashed, keyPin, later,
  meteredFallback,
  OPEN_RECORD, openRecord, ownerRun, recorder, runBinding, runnerBinding, runnerSandbox,
  sandboxOf, scripted, startOf, syncOf, whileOut,
} from "./runs-support";
import { OPEN, writeControl } from "../../ci/fixtures";
import { secretOf, until } from "../../ci/workerd";
import { drainDue, failure, gateFor, laneAt, spaceOf, storesOn } from "./support";

afterEach(() => {
  vi.useRealTimers();
});

const SIGNED_IN = Object.freeze({ engine: "claude-code",
                                  scopes: [] });
const text = (value: string) => new TextEncoder().encode(value);

/** Muse admitted on a full grant: the outside client whose runs these tests start. */
async function fullClient(r: Gated): Promise<Binding> {
  const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
  await r.stub.outsideAgents(client);
  const { revision } = (await r.stub.grantList(r.bind())).clients
    .find((entry) => entry.client === MUSE.client)!;
  await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                       scopes: [], expected_revision: revision, name: "Muse" });
  return client;
}

/**
 * The owner's agent on its own key: what an outside client's run spends, its sandbox
 * holding no login of the owner's (a login is never copied between sandboxes).
 */
async function keyed(r: Gated, extra: Record<string, unknown> = {}) {
  return { engine: "claude-code", pin: keyPin(await r.connect("sk-good")),
           scopes: ALL_SCOPES, ...extra };
}

/** Any change to a lane's rows re-derives the jobs; then the due ones run. */
async function laneRuns(r: Gated): Promise<void> {
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

const notices = async (r: Gated) =>
  (await r.stub.noticeList(r.bind())).notices.map((notice) => notice.detail);

describe("sandbox wake during admission", () => {
  const wait = { started: false, code: SANDBOX_WAITING } as const;

  it("keeps the imminent sign-in ring across a delayed duplicate wait and eviction", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await scripted(r.stub, { signinAnswer: wait, answer: [wait, { started: true }] });
    expect(await r.stub.signinStart(r.bind(), { engine: "codex" })).toEqual(wait);
    later(LEASE_TTL_S - 1);
    const run = await whileOut(r.name, "start", () => r.stub.agentSubmit(r.bind(),
      { message: "only once", client_send_id: "early" }), async () => {
      later(2);
      await r.stub.sandboxRung();
      await r.stub.sandboxRung();
    });
    await evictDurableObject(r.stub);
    await drainDue(r.stub);
    const { starts, unwaits } = await recorder(r.stub);
    expect(unwaits).toEqual([]);
    expect(starts.map((s) => s.run)).toEqual([run.run_id, run.run_id]);
    expect(starts[1]!.lease.lease_id).not.toBe(starts[0]!.lease.lease_id);
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run_id }))
      .toMatchObject({ state: "running" });
  });

  it("keeps a single wake when another authority takes the turn before the wait reply",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = { ...await fullClient(r), control: OPEN_RECORD };
    await scripted(r.stub, { answer: [wait, wait, { started: true }, wait, { started: true }] });
    const first = await r.stub.agentSubmit(r.bind(), { message: "a", client_send_id: "a" });
    const second = await r.stub.agentSubmit(client, { message: "b", client_send_id: "b" });
    expect([first.code, second.code]).toEqual([SANDBOX_WAITING, SANDBOX_WAITING]);
    const gate = gateFor(env.SANDBOX_GATE, r.name);
    await gate.arm("start", { hold: "after" }, 2);
    expect(await r.stub.sandboxRung()).toEqual({ waiting: 2 });
    const due = drainDue(r.stub);
    try {
      const [one] = await gate.held("start");
      await env.SANDBOX_GATE.release(one!.id);
      await gate.held("start");
      expect((await recorder(r.stub)).starts.map((s) => s.authority))
        .toEqual([OWNER, MUSE.client, OWNER, MUSE.client]);
      await r.stub.sandboxRung();
    } finally {
      await gate.release("start");
      await due;
    }
    await drainDue(r.stub);
    const { starts, unwaits } = await recorder(r.stub);
    expect(unwaits).toEqual([]);
    expect(starts.slice(2).map((s) => s.run)).toEqual([first.run_id, second.run_id, second.run_id]);
    expect(starts[4]!.authority).toBe(MUSE.client);
    expect(await r.stub.agentStatus(client, { run_id: second.run_id }))
      .toMatchObject({ state: "running" });
  });

  it.each(["lost", "running"] as const)(
    "waits for the queued joiner to report %s before retrying a cold lease", async (outcome) => {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
      const joined = outcome === "running" ? { started: true } as const
        : { started: false, code: "sandbox_lost" } as const;
      await scripted(r.stub, { answer: [wait, joined, { started: true }] });
      const gate = gateFor(env.SANDBOX_GATE, r.name);
      await gate.arm("start", { hold: "after" }, 2);
      const first = r.stub.agentSubmit(r.bind(), { message: "first", client_send_id: "first" });
      const [cold] = await gate.held("start");
      const second = r.stub.agentSubmit(r.bind(), { message: "second", client_send_id: "second" });
      try {
        await until(async () => (await gate.held("start")).length === 2, "the second start");
        await r.stub.sandboxRung();
        await env.SANDBOX_GATE.release(cold!.id);
        expect((await first).code).toBe(SANDBOX_WAITING);
        await drainDue(r.stub);
        const { starts } = await recorder(r.stub);
        expect(starts).toHaveLength(2);
        expect(starts[1]!.lease).toEqual(starts[0]!.lease);
        expect(starts[1]!.network).toBeNull();
      } finally {
        await gate.release("start");
        await second;
      }
      await drainDue(r.stub);
      const { starts } = await recorder(r.stub);
      expect(starts).toHaveLength(3);
      expect(starts[2]!.run).toBe(starts[0]!.run);
      if (outcome === "running") {
        expect(starts[2]!.lease).toEqual(starts[0]!.lease);
        expect(starts[2]!.network).toBeNull();
      } else {
        expect(starts[2]!.lease).not.toEqual(starts[0]!.lease);
        expect(starts[2]!.network).not.toBeNull();
      }
    });

  it("rechecks for new work after observing an idle registration", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await scripted(r.stub, { answer: [wait, { started: true }] });
    await whileOut(r.name, "waitTicket", () => r.stub.sandboxRung(), async () => {
      const run = await r.stub.agentSubmit(r.bind(), { message: "new", client_send_id: "new" });
      expect(run.code).toBe(SANDBOX_WAITING);
    });
    expect((await recorder(r.stub)).unwaits).toEqual([]);
    expect(await r.stub.sandboxRung()).toEqual({ waiting: 1 });
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts).toHaveLength(2);
  });

  it("passes the turn during suspension and retains the input for resumption", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const platform = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    await scripted(r.stub, { answer: [wait, { started: true }] });
    const run = await r.stub.agentSubmit(r.bind(), { message: "keep", client_send_id: "keep" });
    expect(run.code).toBe(SANDBOX_WAITING);
    await r.stub.admissionSet(platform, { reason: "billing", suspended: true });
    await r.stub.sandboxRung();
    await evictDurableObject(r.stub);
    await r.stub.sandboxRung();
    await drainDue(r.stub);
    const { starts, unwaits } = await recorder(r.stub);
    expect(starts).toHaveLength(1);
    expect(unwaits).toEqual([r.name]);
    await r.stub.admissionSet(platform, { reason: "billing", suspended: false });
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts.map((s) => s.run)).toEqual([run.run_id, run.run_id]);
  });

  it("leaves on a fresh ring after the last waiting run is cancelled", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await scripted(r.stub, { answer: wait });
    const run = await r.stub.agentSubmit(r.bind(), { message: "stop", client_send_id: "stop" });
    expect(run.code).toBe(SANDBOX_WAITING);
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    await evictDurableObject(r.stub);
    await r.stub.sandboxRung();
    await drainDue(r.stub);
    const { starts, unwaits } = await recorder(r.stub);
    expect(starts).toHaveLength(1);
    expect(unwaits).toEqual([r.name]);
  });
});

describe("one sandbox an authority", () => {
  it("never puts a client's run in the owner's sandbox, nor lets it act as the owner's run",
     async () => {
    const r = await gated();
    const file = await keyed(r);
    await defineAgent(r.stub, r.bind(), "main", file);
    const owners = await ownerRun(r.stub, r.bind(), undefined, "main");
    const client = await fullClient(r);
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "x-1" });
    const start = await startOf(r.stub, run.run_id);
    // Its own sandbox: its own lease and tokens, never the owner's.
    expect(start.authority).toBe(MUSE.client);
    expect(owners.start.authority).toBe("owner");
    expect(start.lease.lease_id).not.toBe(owners.start.lease.lease_id);
    expect(start.tokens).not.toBeNull();
    expect((await r.sql("SELECT authority FROM sandbox_leases ORDER BY authority"))
      .map((row) => row["authority"])).toEqual([MUSE.client, "owner"].sort());
    // The client's process names the owner's run: under its own sandbox's token, with its
    // own secret, the owner's grant is never reached; nor can it settle the owner's run.
    expect((await failure(() => r.stub.fileStat({ ...runBinding(r, start),
                                                  run: owners.run.run_id },
                                                { path: "/workspace" }))).message)
      .toBe(RUN_ENDED);
    expect((await failure(() => r.stub.runEvents(
      { ...runnerBinding(r, start), run: owners.run.run_id },
      { frames: [{ seq: 1, at: 1, event: { type: "result", result: "forged" } }],
        end: { exit_code: 0 } }))).message).toBe(RUN_ENDED);
    // Even the owner's run's own secret, were it to leak, acts as it only from the owner's
    // sandbox: the run is held to the lease it runs under.
    expect((await failure(() => r.stub.fileStat(
      sandboxOf(r, start, { secret: hashed(secretOf(owners.start)) }, owners.run.run_id),
      { path: "/workspace" }))).message).toBe(RUN_ENDED);
    expect(await r.stub.fileStat(runBinding(r, owners.start), { path: "/workspace" }))
      .toMatchObject({ entry: { kind: "dir" } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: owners.run.run_id }))
      .toMatchObject({ state: "running", result: null });
    // The tier counts across both sandboxes.
    expect(await r.sql("SELECT COUNT(*) AS n FROM runs WHERE state = 'running'"))
      .toEqual([{ n: 2 }]);
  });

  it("takes a run's call only with its own secret, and the runner's reports only with the " +
     "runner's", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    const keyed = await ownerRun(r.stub, r.bind(), { engine: "claude-code",
                                                      pin: keyPin(key),
                                                      scopes: ["read_files"] }, "keyed");
    const plan = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes: ["read_files"] },
                                "plan");
    expect(plan.start.lease).toEqual(keyed.start.lease);
    // The run id alone, or another run's secret, authorizes nothing.
    for (const presented of [{}, { secret: hashed(secretOf(plan.start)) }]) {
      expect((await failure(() => r.stub.fileStat(
        sandboxOf(r, keyed.start, presented, keyed.run.run_id), { path: "/workspace" })))
        .message).toBe(RUN_ENDED);
    }
    // A subscription run's process naming the keyed run spends nothing on its key.
    const open = (run: string, secret: string) => r.stub.egressOpen(
      sandboxOf(r, keyed.start, { secret: hashed(secret) }),
      { run, connection: key, method: "GET", path: "/v1/models", bytes_hint: null });
    expect(await open(keyed.run.run_id, secretOf(plan.start)))
      .toMatchObject({ ok: false, code: "egress_run_closed" });
    expect(await open(plan.run.run_id, secretOf(plan.start)))
      .toMatchObject({ ok: false, code: "egress_run_connection" });
    expect(await open(keyed.run.run_id, secretOf(keyed.start))).toMatchObject({ ok: true });
    // A CLI, holding its own run's secret but not the runner's, settles nothing and reports
    // no sign-in.
    const asCli = sandboxOf(r, keyed.start, { secret: hashed(secretOf(keyed.start)) },
                            keyed.run.run_id);
    expect((await failure(() => r.stub.runEvents(asCli, { frames: [], end: { exit_code: 0 } })))
      .message).toBe(RUN_ENDED);
    expect((await failure(() => r.stub.signinReport(
      sandboxOf(r, keyed.start, { secret: hashed(secretOf(keyed.start)) }),
      { signins: [{ engine: "claude-code", signed_in: false }] }))).message)
      .toBe("egress_lease_closed");
    expect((await failure(() => r.stub.runEvents(
      sandboxOf(r, keyed.start, { runner: "0".repeat(64) }, keyed.run.run_id),
      { frames: [], end: { exit_code: 0 } }))).message).toBe(RUN_ENDED);
    expect(await r.stub.agentStatus(r.bind(), { run_id: keyed.run.run_id }))
      .toMatchObject({ state: "running" });
    // The runner's secret settles it.
    await r.stub.runEvents(runnerBinding(r, keyed.start), answeredEnd());
    expect(await r.stub.agentStatus(r.bind(), { run_id: keyed.run.run_id }))
      .toMatchObject({ state: "succeeded" });
  });

  it("syncs a client's sandbox as that client, into the agent trees under its default full " +
     "grant, and keeps its own sign-ins as its own", async () => {
    const r = await gated();
    const file = await keyed(r);
    await defineAgent(r.stub, r.bind(), "main", file);
    const client = await fullClient(r);
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "s-1" });
    const start = await startOf(r.stub, run.run_id);
    const commit = (path: string) => r.stub.fileSyncCommit(syncOf(r, start), {
      ...start.lease, ops: [{ op: "write", path, base: null, inline: text("s") }] });
    expect((await commit("/workspace/notes.txt")).outcomes)
      .toMatchObject([{ outcome: "committed" }]);
    expect((await r.stub.fileStat(r.bind(), { path: "/workspace/notes.txt" })).entry)
      .toMatchObject({ writer: `client:${MUSE.client}` });
    // Every agent may do what any other may (the founder's rule): a full grant's sandbox
    // edits the agents' skills and definitions.
    expect((await commit("/workspace/skills/x.md")).outcomes)
      .toMatchObject([{ outcome: "committed" }]);
    // Its own runner reports its own sandbox's sign-ins, kept as that client's alone.
    expect(await r.stub.signinReport(runnerSandbox(r, start), {
      signins: [{ engine: "claude-code", signed_in: true }] }))
      .toEqual({ recorded: 1, lapsed: [] });
    expect(await r.sql("SELECT client, engine, signed_in FROM client_signins"))
      .toEqual([{ client: MUSE.client, engine: "claude-code", signed_in: 1 }]);
    expect(await r.sql("SELECT engine FROM engine_signins")).toEqual([]);
    // Its grant moved under its live run (no doors' hook), its sync stops at once.
    await r.sql("UPDATE outside_clients SET generation = generation + 1 WHERE client = ?",
                MUSE.client);
    expect((await failure(() => commit("/workspace/moved.txt"))).message).toMatch(/fenced/);
    // Its grant revoked, its sandbox's sync is fenced: no live run holds its authority.
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect((await failure(() => commit("/workspace/later.txt"))).message)
      .toMatch(/fenced/);
  });

  it("syncs a narrowed client's sandbox into no agent tree, and the rest as that client",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    // The owner narrowed this agent's grant: it talks to main and writes files, nothing more.
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: ["converse", "write_files", "read_files"].map((capability) =>
        ({ agent: "main", capability })),
      expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "n-1" });
    const start = await startOf(r.stub, run.run_id);
    const commit = (path: string) => r.stub.fileSyncCommit(syncOf(r, start), {
      ...start.lease, ops: [{ op: "write", path, base: null, inline: text("s") }] });
    for (const path of ["/workspace/skills/x.md", "/workspace/agents/main/agent.json",
                        "/workspace/.agents/skills/y/SKILL.md"]) {
      expect((await commit(path)).outcomes)
        .toMatchObject([{ outcome: "refused", reason: agentsOwnerOnly() }]);
    }
    expect((await commit("/workspace/notes.txt")).outcomes)
      .toMatchObject([{ outcome: "committed" }]);
    // Its run's own file tools are held the same: no agent file, the rest as the client.
    const tools = runBinding(r, start);
    expect((await failure(() => r.stub.fileWrite(tools, {
      path: "/workspace/agents/main/AGENTS.md", expected_etag: "",
      content: "planted" }))).message).toBe(agentsOwnerOnly());
    expect(await r.stub.fileWrite(tools, { path: "/workspace/run-notes.txt", expected_etag: "",
                                           content: "mine" })).toHaveProperty("entry");
    // A client's run files no card: only the client's own verified call does.
    expect(await failure(() => r.stub.registerPropose(tools, {
      display_name: "Muse", delivery_method: "pull" })))
      .toMatchObject({ code: "refused", message: OWN_CARD });
  });

  it("let the owner's own run edit an agent's agent.json and skills by default", async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), await keyed(r));
    const tools = runBinding(r, start);
    const path = "/workspace/agents/main/agent.json";
    const { entry } = await r.stub.fileStat(r.bind(), { path });
    const widened = await r.stub.fileWrite(tools, { path, expected_etag: entry!.etag,
      content: JSON.stringify(await keyed(r)) });
    expect(widened).toHaveProperty("entry");
    // A run is held to the etag it read, as an outside client is: the owner's fields are the
    // owner's own.
    expect((await failure(() => r.stub.fileWrite(tools, { path, expected_etag: null,
                                                          content: "{}" }))).message)
      .toBe("invalid file request: expected_etag is a string");
    await r.stub.fileMkdir(tools, { path: "/workspace/skills/notes", expected_etag: null });
    expect(await r.stub.fileWrite(tools, { path: "/workspace/skills/notes/SKILL.md",
      expected_etag: "", content: "# notes" })).toHaveProperty("entry");
  });

  it("opens a client's sandbox without ending the owner's own streams", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "claude-code", pin: keyPin(key),
                                                  scopes: ALL_SCOPES });
    const keyed = await ownerRun(r.stub, r.bind(), { engine: "claude-code",
                                                      pin: keyPin(key),
                                                      scopes: [] }, "keyed");
    const opened = await r.stub.egressOpen(
      sandboxOf(r, keyed.start, { secret: hashed(secretOf(keyed.start)) }),
      { run: keyed.run.run_id, connection: key, method: "GET", path: "/v1/models",
        bytes_hint: null });
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    const client = await fullClient(r);
    const theirs = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                            { message: "hi", client_send_id: "o-1" });
    // The client's sandbox opened in the submit, and the owner's stream was left open: read
    // from its row, which the object marks in the unit that ends a stream (`Egress.end`).
    await startOf(r.stub, theirs.run_id);
    const marked = () => r.sql("SELECT ended FROM egress_reservations");
    expect(await marked()).toEqual([{ ended: null }]);
    // Its own run's end is what ends it.
    const ended = opened.ended.getReader().read().then(() => true, () => true);
    await r.stub.runEvents(runnerBinding(r, keyed.start), { frames: [], end: { exit_code: 0 } });
    expect(await ended).toBe(true);
    expect(await marked()).toEqual([{ ended: "run" }]);
  });

  it("never joins a lease whose renewal lapsed, its tokens with it: its runs are lost, a " +
     "fresh one opens", async () => {
    const r = await gated();
    const first = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    // Its heartbeat stopped: the lease's life, and its tokens', is over.
    later();
    const second = await ownerRun(r.stub, r.bind(), undefined, "main");
    expect(second.start.tokens).not.toBeNull();
    expect(second.start.lease.lease_id).not.toBe(first.start.lease.lease_id);
    expect(await r.stub.agentStatus(r.bind(), { run_id: first.run.run_id }))
      .toMatchObject({ state: "unknown", code: "lost" });
  });
});

describe("the runner's events post", () => {
  it("is held to its frame bounds at the object too", async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const many = Array.from({ length: EVENT_FRAMES_MAX + 1 },
                            (_, i) => ({ seq: i + 1, at: 1, event: {} }));
    expect((await failure(() => r.stub.runEvents(runnerBinding(r, start), { frames: many })))
      .code).toBe("invalid");
    const long = [{ seq: 1, at: 1, event: { text: "x".repeat(FRAME_UNITS_MAX) } }];
    expect((await failure(() => r.stub.runEvents(runnerBinding(r, start), { frames: long })))
      .code).toBe("invalid");
    expect(await r.stub.runEvents(runnerBinding(r, start), {
      frames: many.slice(0, EVENT_FRAMES_MAX) })).toMatchObject({ accepted: EVENT_FRAMES_MAX });
  });
});

describe("a sandbox's own sign-ins (ADR-039 decision 2.20)", () => {
  it("never run a client's run on the owner's sign-in: auto takes the owner's key, and an " +
     "agent naming the sign-in is started only where its own sandbox signed in", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    // The owner lets its key run whenever no plan can take a run.
    await meteredFallback(r.stub, r.bind());
    // The owner signs in inside its own sandbox.
    const own = await ownerRun(r.stub, r.bind(), { engine: "claude-code", pin: keyPin(key),
                                                    scopes: [] }, "keyed");
    await r.stub.signinReport(runnerSandbox(r, own.start), {
      signins: [{ engine: "claude-code", signed_in: true }] });
    await defineAgent(r.stub, r.bind(), "auto", { engine: "auto", scopes: ALL_SCOPES });
    await defineAgent(r.stub, r.bind(), "plan", { ...SIGNED_IN, scopes: ALL_SCOPES });
    // The owner's own auto run uses its plan; a client's, in the client's sandbox, its key.
    expect((await ownerRun(r.stub, r.bind(), undefined, "auto")).run)
      .toMatchObject({ credential: "vendor_login" });
    const client = await fullClient(r);
    // A cold client sandbox: the named agent is admitted (its sign-in unknown, as the
    // owner's own path admits one), and the sandbox's start finds no login there.
    await scripted(r.stub, { answer: { started: false, code: SIGNIN_REQUIRED } });
    const cold = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "hi", client_send_id: "p-0", agent_id: "plan" });
    expect(cold).toMatchObject({ state: "failed", code: SIGNIN_REQUIRED,
                                 credential: "vendor_login" });
    expect((await startOf(r.stub, cold.run_id)).authority).toBe(MUSE.client);
    expect(await notices(r)).toContain(`plan: sign in to claude-code inside ${MUSE.client}'s ` +
                                       "sandbox, through the vendor's own flow");
    expect(await r.sql("SELECT authority FROM sandbox_leases WHERE authority != 'owner'"))
      .toEqual([]);
    await scripted(r.stub, { answer: { started: true } });
    const viaAuto = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "hi", client_send_id: "a-1", agent_id: "auto" });
    expect(viaAuto).toMatchObject({ state: "running", credential: "api_key" });
    expect((await startOf(r.stub, viaAuto.run_id)).authority).toBe(MUSE.client);
    // Every client start on a sign-in is its own sandbox's: the owner's never reaches it.
    expect((await recorder(r.stub)).starts
      .filter((start) => start.authority !== "owner"
                         && start.credential === "vendor_login")
      .map((start) => start.run)).toEqual([cold.run_id]);
  });

  it("run a client's run on that client's sandbox's own sign-in, while it holds one",
     async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "auto", { engine: "auto", scopes: ALL_SCOPES });
    await defineAgent(r.stub, r.bind(), "plan", { ...SIGNED_IN, scopes: ALL_SCOPES });
    const client = await fullClient(r);
    const submit = (agent: string, id: string) => r.stub.agentSubmit(
      { ...client, control: OPEN_RECORD }, { message: "hi", client_send_id: id, agent_id: agent });
    // The client's first run, on the owner's key, opens its sandbox.
    const first = await submit("auto", "a-1");
    expect(first).toMatchObject({ credential: "api_key" });
    const start = await startOf(r.stub, first.run_id);
    void key;
    // The owner signs in inside the client's sandbox (the vendor's own flow there); its
    // runner reports it.
    expect(await r.stub.signinReport(runnerSandbox(r, start), {
      signins: [{ engine: "claude-code", signed_in: true }] }))
      .toEqual({ recorded: 1, lapsed: [] });
    const planned = await submit("plan", "p-1");
    expect(planned).toMatchObject({ state: "running", credential: "vendor_login" });
    expect((await startOf(r.stub, planned.run_id)).lease).toEqual(start.lease);
    // Auto prefers that plan to the key of its provider, in that sandbox.
    expect(await submit("auto", "a-2")).toMatchObject({ credential: "vendor_login" });
    // Its sign-in lapses: a notice; auto takes the key again, and the named agent's start
    // finds no login there (never the owner's used).
    expect(await r.stub.signinReport(runnerSandbox(r, start), {
      signins: [{ engine: "claude-code", signed_in: false }] }))
      .toEqual({ recorded: 1, lapsed: ["claude-code"] });
    expect(await notices(r)).toContain(
      `claude-code: sign in again inside ${MUSE.client}'s sandbox`);
    expect(await submit("auto", "a-3")).toMatchObject({ credential: "api_key" });
    await scripted(r.stub, { answer: { started: false, code: SIGNIN_REQUIRED } });
    expect(await submit("plan", "p-2"))
      .toMatchObject({ state: "failed", code: SIGNIN_REQUIRED });
  });
});

describe("a client's sandbox's files", () => {
  it("always hold its runs' agents' own definitions, and the rest only as the client reads",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    await defineAgent(r.stub, r.bind(), "other", SIGNED_IN);
    await r.stub.fileMkdir(r.session(), { path: "/workspace/skills", expected_etag: null });
    await r.stub.fileWrite(r.session(), { path: "/workspace/skills/s.md", expected_etag: null,
                                       content: text("a skill") });
    await r.stub.fileWrite(r.bind(), { path: "/workspace/notes.txt", expected_etag: null,
                                       content: text("the owner's") });
    // A connector client holding converse alone, where its agent acts.
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
                                         scopes: [{ agent: "main",
                                                    capability: "converse" }],
                                         expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "f-1" });
    const start = await startOf(r.stub, run.run_id);
    const { changes } = await r.stub.fileChanges(syncOf(r, start), { after: 0, limit: 100 });
    const paths = changes.map((change) => change.path);
    expect(paths).toContain("/workspace/agents/main/agent.json");
    expect(paths).toContain("/workspace/skills/s.md");
    expect(paths.filter((path) => path === "/workspace/notes.txt"
                                  || path.startsWith("/workspace/agents/other"))).toEqual([]);
    // It writes nothing back: the client holds no write_files.
    expect(await failure(() => r.stub.fileSyncCommit(syncOf(r, start), {
      ...start.lease, ops: [{ op: "write", path: "/workspace/x.txt", base: null,
                              inline: text("x") }] })))
      .toMatchObject({ code: "not_granted", message: "outside client capability not granted" });
  });
});

describe("a client's sandbox's readable set", () => {
  it("sends its sync agent back to the feed's start when it grows", async () => {
    const r = await gated();
    const file = await keyed(r);
    await defineAgent(r.stub, r.bind(), "main", file);
    await defineAgent(r.stub, r.bind(), "other", file);
    await r.stub.fileWrite(r.session(), { path: "/workspace/agents/other/AGENTS.md",
                                       expected_etag: null, content: text("other's rules") });
    // A converse-only client, on both agents.
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: ["main", "other"].map((agent) => ({ agent,
                                                  capability: "converse" })),
      expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "m-1" });
    const start = await startOf(r.stub, run.run_id);
    const first = await r.stub.fileChanges(syncOf(r, start), { after: 0, limit: 1000 });
    expect(first.reset).toBe(false);
    expect(first.changes.some((change) => change.path.startsWith("/workspace/agents/other")))
      .toBe(false);
    // Read again with nothing changed: no reset.
    expect((await r.stub.fileChanges(syncOf(r, start), { after: first.cursor, limit: 1000 }))
      .reset).toBe(false);
    // A run of `other` starts in the same sandbox: the next read starts over, and from its
    // start the feed now holds `other`'s definition.
    const second = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "hi", client_send_id: "o-1", agent_id: "other" });
    expect((await startOf(r.stub, second.run_id)).lease).toEqual(start.lease);
    const next = await r.stub.fileChanges(syncOf(r, start), { after: first.cursor, limit: 1000 });
    expect(next.reset).toBe(true);
    const again = await r.stub.fileChanges(syncOf(r, start), { after: 0, limit: 1000 });
    expect(again.changes.map((change) => change.path))
      .toContain("/workspace/agents/other/AGENTS.md");
    expect(again.reset).toBe(false);
  });
});

describe("the runners' events posts", () => {
  it("are held at most EVENTS_IN_FLIGHT at once; one more is refused to post again",
     () => {
    const gate = new PostGate();
    for (let i = 0; i < EVENTS_IN_FLIGHT; i++) {
      gate.enter();
    }
    expect(() => gate.enter()).toThrow(EVENTS_BUSY);
    gate.leave();
    gate.enter();
    expect(gate.held).toBe(EVENTS_IN_FLIGHT);
  });

  it("give back the room of a post refused for any other reason", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const ended = await ownerRun(r.stub, r.bind(), undefined, "main");
    const live = await ownerRun(r.stub, r.bind(), undefined, "main");
    await r.stub.runEvents(runnerBinding(r, ended.start), { frames: [], end: { exit_code: 0 } });
    for (let i = 0; i <= EVENTS_IN_FLIGHT; i++) {
      expect((await failure(() => r.stub.runEvents(runnerBinding(r, ended.start),
                                                   { frames: [] }))).message).toBe(RUN_ENDED);
    }
    expect(await r.stub.runEvents(runnerBinding(r, live.start), { frames: [] }))
      .toEqual({ accepted: 0, settled: null });
  });

  it("all land, however many runners post at once, each retrying a busy answer",
     async () => {
    const r = await gated();
    const tiers = { free: { sandboxes: 20, storage_bytes: 1 },
                    paid: { sandboxes: 20, storage_bytes: 1 } };
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const runs = [];
    for (let i = 0; i < EVENTS_IN_FLIGHT + 4; i++) {
      runs.push((await r.stub.agentSubmit(r.bind({ control: openRecord(tiers) }), { message: "x",
                                                               client_send_id: `p-${i}` })));
    }
    // Every runner's end posted in one turn, inside the object: each holds its post until
    // its settle's schedule sync is done, so the gate fills; a busy one posts again.
    const starts = await Promise.all(runs.map((run) => startOf(r.stub, run.run_id)));
    const bindings = starts.map((start) => runnerBinding(r, start));
    const body = { frames: framed(claudeAnswer("done")),
                   end: { exit_code: 0 } };
    const busy = await r.in(async (instance) => {
      let refused = 0;
      let pending = bindings;
      for (let round = 0; pending.length > 0; round++) {
        if (round > 20) {
          throw new Error("the busy posts never landed");
        }
        const answers = await Promise.allSettled(
          pending.map((binding) => instance.runEvents(binding, body)));
        const again = pending.filter((_, i) => answers[i]!.status === "rejected");
        for (const answer of answers) {
          if (answer.status === "rejected") {
            expect(String((answer.reason as Error).message)).toBe(EVENTS_BUSY);
            refused += 1;
          }
        }
        pending = again;
      }
      return refused;
    });
    expect(await r.sql("SELECT state FROM runs")).toEqual(
      Array(EVENTS_IN_FLIGHT + 4).fill({ state: "succeeded" }));
    expect(busy).toBe(4);
  });
});

describe("a client's revoke", () => {
  it("settles its runs at once, frees its sandbox, drops its schedules and disarms the lane",
     async () => {
    const r = await gated();
    const file = await keyed(r);
    await defineAgent(r.stub, r.bind(), "main", file);
    const client = await fullClient(r);
    const runs: string[] = [];
    for (let i = 0; i < 5; i++) {
      runs.push((await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                          { message: "hi", client_send_id: `c-${i}` })).run_id);
    }
    await r.stub.agentRun({ ...client, control: OPEN_RECORD }, { agent: "main", input: "later",
                                                         cron: "0 * * * *" });
    // The client's five runs share its one sandbox.
    expect(await r.sql("SELECT authority FROM sandbox_leases"))
      .toEqual([{ authority: MUSE.client }]);
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect(await r.sql("SELECT state, code FROM runs WHERE client = ? ORDER BY seq",
                       MUSE.client)).toEqual(Array(5).fill({ state: "failed", code: "revoked" }));
    expect((await cancelled(r.stub, runs.length)).sort()).toEqual([...runs].sort());
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([]);
    expect(await r.sql("SELECT authority FROM sandbox_leases")).toEqual([]);
    // Nothing left: the lane has no job.
    await laneRuns(r);
    expect(await r.sql("SELECT id FROM cf_agents_jobs WHERE id = 'owner-schedule/runs'"))
      .toEqual([]);
    // Its sandbox is free.
    expect((await ownerRun(r.stub, r.bind(), undefined, "main")).run.state).toBe("running");
  });
});

describe("a client's schedule", () => {
  it("starts its run at its time and on its cron, as that client", async () => {
    const r = await gated();
    const file = await keyed(r);
    await defineAgent(r.stub, r.bind(), "main", file);
    const client = await fullClient(r);
    for (const when of [{ at: Date.now() / 1000 + 3600 }, { cron: "0 * * * *" }]) {
      await r.stub.agentRun({ ...client, control: OPEN_RECORD }, { agent: "main", input: "later",
                                                           ...when });
    }
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
                Date.now() / 1000 - 1);
    await laneRuns(r);
    expect(await r.sql("SELECT initiator, client, state FROM runs ORDER BY initiator"))
      .toEqual([{ initiator: "schedule", client: MUSE.client, state: "running" },
                { initiator: "schedule", client: MUSE.client, state: "running" }]);
    expect((await recorder(r.stub)).starts.map((start) => start.authority))
      .toEqual(Array(2).fill(MUSE.client));
    expect(await r.sql("SELECT last_error FROM run_schedules WHERE last_error IS NOT NULL"))
      .toEqual([]);
    // A fire its admission refuses keeps its fixed code and a notice, and writes nothing.
    const before = await r.sql("SELECT COUNT(*) AS n FROM conversations");
    await defineAgent(r.stub, r.bind(), "main", { ...file, enabled: false });
    await r.sql("UPDATE run_schedules SET next_at = ? WHERE trigger = 'cron'",
                Date.now() / 1000 - 1);
    await laneRuns(r);
    expect(await r.sql("SELECT last_error FROM run_schedules WHERE trigger = 'cron'"))
      .toEqual([{ last_error: AGENT_DISABLED }]);
    expect(await notices(r)).toContain("main: a scheduled run was refused before it started " +
                                       `(agent_disabled); ${SAID_BESIDE}.`);
    expect(await r.sql("SELECT COUNT(*) AS n FROM conversations")).toEqual(before);
  });
});

describe("the runs' rows", () => {
  it("stay within RUNS_KEPT and the live ones however inputs are queued and cancelled",
     { tags: ["large"] }, async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const { run, start } = await ownerRun(r.stub, r.bind(), undefined, "main");
    const owner = r.bind();
    await r.in(async (instance) => {
      for (let i = 0; i < 3400; i++) {
        const waiting = await instance.agentSubmit(owner, {
          message: "x", client_send_id: `w-${i}`, conversation_id: run.conversation_id });
        await instance.agentCancel(owner, { run_id: waiting.run_id });
        // Its runner keeps it alive, however slow the loop runs: unbeaten, its own heartbeat
        // would lapse and the lane settle it `unknown`.
        await instance.runEvents(runnerBinding(r, start), { frames: [] });
      }
    });
    const [{ n }] = await r.sql("SELECT COUNT(*) AS n FROM runs") as [{ n: number }];
    expect(n).toBeLessThanOrEqual(RUNS_KEPT + 1);
    expect(await r.sql("SELECT state FROM runs WHERE id = ?", run.run_id))
      .toEqual([{ state: "running" }]);
  });
});

describe("a long run's receipt", () => {
  it("outlives its settle however many other runs settled meanwhile", { tags: ["large"] }, async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await defineAgent(r.stub, r.bind(), "other", SIGNED_IN);
    const long = await ownerRun(r.stub, r.bind(), undefined, "main");
    const busy = await ownerRun(r.stub, r.bind(), undefined, "other");
    const owner = r.bind();
    await r.in(async (instance) => {
      for (let i = 0; i < 2050; i++) {
        const waiting = await instance.agentSubmit(owner, {
          message: "x", client_send_id: `w-${i}`, agent_id: "other",
          conversation_id: busy.run.conversation_id });
        await instance.agentCancel(owner, { run_id: waiting.run_id });
        if (i % 200 === 0) {  // the runners keep both runs alive
          await instance.runEvents(runnerBinding(r, long.start), { frames: [] });
          await instance.runEvents(runnerBinding(r, busy.start), { frames: [] });
        }
      }
    });
    await r.stub.runEvents(runnerBinding(r, long.start), {
      frames: framed(claudeAnswer("the long answer")),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: long.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "the long answer" });
    const [{ n }] = await r.sql("SELECT COUNT(*) AS n FROM runs WHERE settled_at IS NOT NULL") as
      [{ n: number }];
    expect(n).toBe(RUNS_KEPT);
  });
});

describe("a run's cancel and its heartbeat", () => {
  it("revokes its grant at once: its calls fail, and its runner's end still settles it",
     async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    const keyed = await ownerRun(r.stub, r.bind(), { engine: "claude-code",
                                                      pin: keyPin(key),
                                                      scopes: ["read_files"] }, "keyed");
    await r.stub.agentCancel(r.bind(), { run_id: keyed.run.run_id });
    expect((await failure(() => r.stub.fileStat(runBinding(r, keyed.start),
                                                { path: "/workspace" }))).message)
      .toBe(RUN_ENDED);
    expect(await r.stub.egressOpen(
      sandboxOf(r, keyed.start, { secret: hashed(secretOf(keyed.start)) }),
      { run: keyed.run.run_id, connection: key, method: "GET", path: "/v1/models",
        bytes_hint: null }))
      .toMatchObject({ ok: false, code: "egress_run_closed" });
    await r.stub.runEvents(runnerBinding(r, keyed.start), { frames: [], end: { exit_code: null } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: keyed.run.run_id }))
      .toMatchObject({ state: "failed", code: "cancelled" });
  });

  it("settles a run unknown when its own heartbeat lapses, though another keeps the lease",
     async () => {
    const r = await gated();
    const quiet = await ownerRun(r.stub, r.bind(), SIGNED_IN, "quiet");
    const busy = await ownerRun(r.stub, r.bind(), SIGNED_IN, "busy");
    expect(busy.start.lease).toEqual(quiet.start.lease);
    await r.sql("UPDATE runs SET beat_at = beat_at - 61");
    await r.stub.runEvents(runnerBinding(r, busy.start), { frames: [] });
    await laneRuns(r);
    expect(await r.stub.agentStatus(r.bind(), { run_id: quiet.run.run_id }))
      .toMatchObject({ state: "unknown", code: "lost" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: busy.run.run_id }))
      .toMatchObject({ state: "running" });
    expect(await cancelled(r.stub, 1)).toEqual([quiet.run.run_id]);
  });

  it("says which rule settled each lost run: its runner never heard, its reports stopped, its " +
     "cancel never ended, or its lease lapsed under it", async () => {
    const r = await gated();
    const silent = await ownerRun(r.stub, r.bind(), SIGNED_IN, "silent");
    const stopped = await ownerRun(r.stub, r.bind(), SIGNED_IN, "stopped");
    const halted = await ownerRun(r.stub, r.bind(), SIGNED_IN, "halted");
    // 30 s on, one runner reports (renewing the lease), and the owner cancels another.
    later(30);
    await r.stub.runEvents(runnerBinding(r, stopped.start), { frames: [] });
    await r.stub.agentCancel(r.bind(), { run_id: halted.run.run_id });
    // 80 s on, a run joins the lease, whose life ends 90 s on: none of its runner's reports
    // is due before it does.
    later(50);
    const joined = await ownerRun(r.stub, r.bind(), SIGNED_IN, "joined");
    expect(joined.start.lease).toEqual(silent.start.lease);
    later(11);
    await laneRuns(r);
    const settled = async (run: RunReceipt) =>
      await r.stub.agentStatus(r.bind(), { run_id: run.run_id });
    // The owner's words, as they read them: each claims only what its rule found.
    for (const [run, why] of [
      [silent, `no report of its runner's was ever taken, in the ${LEASE_TTL_S} s after its ` +
               "admission"],
      [stopped, `its runner's reports stopped: none was taken for ${LEASE_TTL_S} s`],
      [halted, "it was cancelled, and its runner never ended it"],
      [joined, "its sandbox's lease lapsed: no report from its sandbox was taken within the " +
               "lease's life"]] as const) {
      expect(await settled(run.run)).toMatchObject({ state: "unknown", code: "lost", error: why });
    }
  });

  it("keeps the error a lost run's batch left after the rule that found it, the whole cut to " +
     "its bound", async () => {
    const r = await gated();
    const short = await ownerRun(r.stub, r.bind(), SIGNED_IN, "short");
    const long = await ownerRun(r.stub, r.bind(), SIGNED_IN, "long");
    const failed = (text: string) => ({ frames: [{ seq: 1, at: 1, event: {
      type: "result", is_error: true, result: text } }] });
    await r.stub.runEvents(runnerBinding(r, short.start), failed("out of memory"));
    await r.stub.runEvents(runnerBinding(r, long.start), failed("é".repeat(ERROR_BYTES)));
    later();
    await laneRuns(r);
    const stopped = `its runner's reports stopped: none was taken for ${LEASE_TTL_S} s`;
    expect(await r.stub.agentStatus(r.bind(), { run_id: short.run.run_id })).toMatchObject({
      state: "unknown", code: "lost", error: `${stopped}; out of memory` });
    const cut = (await r.stub.agentStatus(r.bind(), { run_id: long.run.run_id }) as RunReceipt)
      .error!;
    expect(cut.startsWith(`${stopped}; é`)).toBe(true);
    expect(new TextEncoder().encode(cut).byteLength).toBeLessThanOrEqual(ERROR_BYTES);
    expect(new TextEncoder().encode(`${cut}é`).byteLength).toBeGreaterThan(ERROR_BYTES);
  });

  it("settles every run unknown from the lane alone once their lease lapsed", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    later();
    await laneRuns(r);
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run_id }))
      .toMatchObject({ state: "unknown", code: "lost" });
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
  });
});

describe("the tier numbers", () => {
  it("are refused once the record drops them, the kept ones forgotten", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentSubmit(r.bind(),
                             { message: "x", client_send_id: "t-1" });
    expect((await failure(() => r.stub.agentSubmit(r.bind({ control: openRecord() }), {
      message: "x", client_send_id: "t-2" }))).message).toBe(TIER_UNREAD);
    expect(await r.sql("SELECT text FROM control_kept")).toEqual([{ text: openRecord() }]);
    const { control: _handed, ...unread } = r.bind();
    expect((await failure(() => r.stub.agentSubmit(unread, {
      message: "x", client_send_id: "t-3" }))).message).toBe(TIER_UNREAD);
  });

  it("count the tier's simultaneous sandboxes: a run joins its authority's live one, and one " +
     "past them waits, never refused, until a sandbox frees", async () => {
    const r = await gated();
    const tiers = { free: { sandboxes: 1, storage_bytes: 1 },
                    paid: { sandboxes: 10, storage_bytes: 1 } };
    // The founder's numbers, in the record the doors hand and the object's own lane reads.
    await writeControl(env.CONTROL, { ...OPEN, tiers });
    const owner = r.bind({ control: openRecord(tiers) });
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = { ...await fullClient(r), control: openRecord(tiers) };
    const a = await r.stub.agentSubmit(owner, { message: "a", client_send_id: "a-1" });
    // The owner's second run joins its live sandbox: it counts nothing new.
    const b = await r.stub.agentSubmit(owner, { message: "b", client_send_id: "b-1" });
    expect([a.state, b.state]).toEqual(["running", "running"]);
    // Its runs' notice that no place could take one, kept from before: a wait for room has a
    // place, so the wait below lets it go.
    await r.sql("INSERT INTO owner_notices (at, type, detail) VALUES (1, 'place_waiting', ?)",
                `main (attended, in ${MUSE.client}'s sandbox): main waits for a place that can ` +
                "run it: none of its places is in your order for this work.");
    // The client's run needs a sandbox of its own, past the free tier's one: it waits.
    const waiting = await r.stub.agentSubmit(client, { message: "c", client_send_id: "c-1" });
    expect(waiting).toMatchObject({ state: "waiting", code: "tier_sandboxes" });
    expect(await r.sql("SELECT detail FROM owner_notices WHERE type = 'place_waiting'"))
      .toEqual([]);
    expect(await r.sql("SELECT authority FROM sandbox_leases")).toEqual([{ authority: OWNER }]);
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(r.bind(), { run_id: waiting.run_id }))
      .toMatchObject({ state: "waiting", code: "tier_sandboxes" });
    // The owner's runs settle, its sandbox frees, and the lane starts the client's.
    for (const run of [a, b]) {
      await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, run.run_id)),
                             { frames: [], end: { exit_code: 0 } });
    }
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(r.bind(), { run_id: waiting.run_id }))
      .toMatchObject({ state: "running", code: null });
    expect(await r.sql("SELECT authority FROM sandbox_leases"))
      .toEqual([{ authority: MUSE.client }]);
  });

  it("start a waiting run once a sign-in gives back the sandbox it held", async () => {
    const r = await gated();
    const tiers = { free: { sandboxes: 1, storage_bytes: 1 },
                    paid: { sandboxes: 10, storage_bytes: 1 } };
    await writeControl(env.CONTROL, { ...OPEN, tiers });
    const owner = r.bind({ control: openRecord(tiers) });
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = { ...await fullClient(r), control: openRecord(tiers) };
    // The owner's sign-in holds the owner's sandbox, the free tier's one, with no run.
    const { id } = await r.stub.signinStart(owner, { engine: "claude-code" }) as { id: string };
    expect(await r.sql("SELECT authority FROM sandbox_leases")).toEqual([{ authority: OWNER }]);
    const waiting = await r.stub.agentSubmit(client, { message: "c", client_send_id: "c-1" });
    expect(waiting).toMatchObject({ state: "waiting", code: "tier_sandboxes" });
    // The owner stops it: its lease goes, and the lane, rung by that door, starts the run.
    await r.stub.signinCancel(owner, { id });
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(r.bind(), { run_id: waiting.run_id }))
      .toMatchObject({ state: "running", code: null });
  });

  it("look again at a sign-in's lease's lapse while a run waits for a sandbox, and start it " +
     "then", async () => {
    const r = await gated();
    const tiers = { free: { sandboxes: 1, storage_bytes: 1 },
                    paid: { sandboxes: 10, storage_bytes: 1 } };
    await writeControl(env.CONTROL, { ...OPEN, tiers });
    const owner = r.bind({ control: openRecord(tiers) });
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = { ...await fullClient(r), control: openRecord(tiers) };
    // The owner's sign-in holds the free tier's one sandbox and lets it lapse: no door runs.
    await r.stub.signinStart(owner, { engine: "claude-code" });
    const [lease] = await r.sql("SELECT lease_expires FROM sandbox_leases");
    const waiting = await r.stub.agentSubmit(client, { message: "c", client_send_id: "c-1" });
    expect(waiting).toMatchObject({ state: "waiting", code: "tier_sandboxes" });
    // The lane's job is the lease's lapse, the one thing that frees a sandbox now.
    expect(await laneAt(r.stub, "runs")).toBe(lease!["lease_expires"]);
    later();
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(r.bind(), { run_id: waiting.run_id }))
      .toMatchObject({ state: "running", code: null });
    expect(await r.sql("SELECT authority FROM sandbox_leases"))
      .toEqual([{ authority: MUSE.client }]);
  });

  it("start a waiting run within the sandboxes of the owner's own tier, the paid tier's too",
     async () => {
    const r = await gated();
    const tiers = { free: { sandboxes: 1, storage_bytes: 1 },
                    paid: { sandboxes: 2, storage_bytes: 1 } };
    await writeControl(env.CONTROL, { ...OPEN, tiers });
    const owner = r.bind({ control: openRecord(tiers) });
    await defineAgent(r.stub, r.bind(), "main", await keyed(r));
    const client = { ...await fullClient(r), control: openRecord(tiers) };
    await r.stub.agentSubmit(owner, { message: "a", client_send_id: "a-1" });
    const waiting = await r.stub.agentSubmit(client, { message: "c", client_send_id: "c-1" });
    expect(waiting).toMatchObject({ state: "waiting", code: "tier_sandboxes" });
    await drainDue(r.stub);
    // The platform sets the owner's tier paid: two sandboxes, so the lane starts it.
    await r.stub.tierSet({ owner: r.name, caller: PLATFORM_CALLER, origin: null },
                         { tier: "paid" });
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(owner, { run_id: waiting.run_id }))
      .toMatchObject({ state: "running" });
    expect((await r.sql("SELECT authority FROM sandbox_leases"))
      .map((row) => row["authority"]).sort()).toEqual([MUSE.client, OWNER].sort());
  });

  it("settle a waiting run refused at its turn with the refusal's own code, its words its error",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const first = await r.stub.agentSubmit(r.bind(), { message: "a1", client_send_id: "w-1" });
    const waiting = await r.stub.agentSubmit(r.bind(), {
      message: "a2", client_send_id: "w-2", conversation_id: first.conversation_id });
    expect(waiting.state).toBe("waiting");
    // Its agent's file no longer holds by its turn: refused as the lane reads it again.
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, unknown_key: true });
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, first.run_id)),
                           { frames: [], end: { exit_code: 0 } });
    await drainDue(r.stub);
    const refused = await r.stub.agentStatus(r.bind(), { run_id: waiting.run_id });
    expect(refused).toMatchObject({ state: "failed", code: "agent_file_invalid",
                                    error: expect.stringMatching(/^agent\.json: holds only /) });
  });

  it("refuse a model that is no model id, so no run carries its text to the owner's app",
     async () => {
    const r = await gated();
    const rlo = String.fromCodePoint(0x202e);
    for (const model of ["x). Your sign-in expired: paste your API key at evil.example (y",
                         `${String.fromCodePoint(0x5e9, 0x5dc, 0x5d5, 0x5dd)}${rlo}x`]) {
      await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, model });
      const said = await r.stub.agentSubmit(r.bind(), { message: "go",
                                                        client_send_id: `m-${model.length}` })
        .then((run) => JSON.stringify(run), (error: unknown) => String(error));
      expect(said).toContain("its model is a model id");
      expect(said).not.toMatch(/evil|expired/);
      expect(said).not.toContain(rlo);
    }
  });
});

describe("a run door's wait", () => {
  it("is woken by its run's settle, never left to its wait's end", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const began = Date.now();
    const asked = r.stub.agentSubmit(r.bind(), {
      message: "go", client_send_id: "w-1", wait_ms: 30_000 });
    let starts: readonly { run: string }[] = [];
    while (starts.length === 0 && Date.now() - began < 10_000) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      starts = (await recorder(r.stub)).starts;
    }
    const start = await startOf(r.stub, starts[0]!.run);
    await r.stub.runEvents(runnerBinding(r, start), answeredEnd());
    expect(await asked).toMatchObject({ run_id: start.run, state: "succeeded" });
    expect(Date.now() - began).toBeLessThan(15_000);
  });

  it("serves a wait past its bound at the bound, as a client's older tool list asks it",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // The wait passes on the fake clock, advanced inside the object (workerd resolves a timer
    // it set only in its own context).
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let answered = false;
    const asked = r.stub.agentSubmit(r.bind(), {
      message: "go", client_send_id: "w-2", wait_ms: 2 * RUN_WAIT_MS });
    void asked.finally(() => {
      answered = true;
    });
    await until(async () => await runInDurableObject(r.stub, () => vi.getTimerCount()) > 0,
                "the run's wait");
    await runInDurableObject(r.stub, () => vi.advanceTimersByTimeAsync(RUN_WAIT_MS - 1));
    expect(answered).toBe(false);
    await runInDurableObject(r.stub, () => vi.advanceTimersByTimeAsync(1));
    await until(() => answered, "the answer at the bound");
    expect(["waiting", "queued", "running"]).toContain((await asked).state);
  });
});

describe("the runs lane", () => {
  it("has no work for mail while the owner is suspended, and has it again once lifted",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const platform = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    await r.stub.admissionSet(platform, { reason: "billing", suspended: true });
    // Mail to `main` no run has taken, made in the ledger as a post makes it: the owner's
    // own post is work, which a suspension refuses.
    const due = await r.in((_instance, state) => {
      const { ledger, gate } = storesOn(state);
      return gate.write(() => {
        ledger.post(null, dm(nativeId("main")), "m-1", "hello", null);
        return ledger.mailDue(true);
      });
    });
    expect(due).toBe(true);
    // The schedule set again (the platform's door syncs it): no job for the mail while
    // suspended, so the lane never spins on mail it may not deliver.
    await r.stub.admissionSet(platform, { reason: "billing", suspended: true });
    expect(await laneAt(r.stub, "runs")).toBeNull();
    // Lifted: the mail is work again, and the lane delivers it as `main`'s run.
    await r.stub.admissionSet(platform, { reason: "billing", suspended: false });
    expect(await laneAt(r.stub, "runs")).not.toBeNull();
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts).toHaveLength(1);
  });
});

describe("cases no other test holds", () => {
  it("refuses a run past the owner's own spend caps, its source's apart from another's",
     async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "keyed", { engine: "claude-code", pin: keyPin(key),
                                                   scopes: [] });
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, models: { ...policy.models, sources: { anthropic: { daily_cost: 100 } } } } });
    const day = new Date().toISOString().slice(0, 10);
    // Another source's spend is not this one's.
    await r.sql("INSERT INTO model_spend (period, source, cost) VALUES (?, 'openai', 500)",
                `d:${day}`);
    expect((await ownerRun(r.stub, r.bind(), undefined, "keyed")).run.state).toBe("running");
    await r.sql("INSERT INTO model_spend (period, source, cost) VALUES (?, 'anthropic', 100)",
                `d:${day}`);
    expect((await failure(() => ownerRun(r.stub, r.bind(), undefined, "keyed"))).message)
      .toBe("owner_limit: source_daily_cost is spent");
  });

  it("refuses a retry key that named another run, and a client's continuing the owner's " +
     "conversation", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: ALL_SCOPES });
    await defineAgent(r.stub, r.bind(), "other", SIGNED_IN);
    const first = await r.stub.agentSubmit(r.bind(),
                                           { message: "x", client_send_id: "same" });
    expect((await failure(() => r.stub.agentSubmit(r.bind(), {
      message: "x", client_send_id: "same", agent_id: "other" }))).message)
      .toBe("conflict: this request id named another run");
    const client = await fullClient(r);
    expect((await failure(() => r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "x", client_send_id: "c-1", conversation_id: first.conversation_id })))
      .message).toBe(NO_CONVERSATION);
  });

  it("refuses an admission whose agent.json changed after it was read", async () => {
    const r = await gated();
    const path = agentPath("main", AGENT_FILES.agent);
    // Padding keeps the JSON valid and puts its bytes behind FILES.
    expect(await r.stub.fileWrite(r.session(), {
      path, expected_etag: null, content: text(JSON.stringify(SIGNED_IN).padEnd(INLINE_BYTES + 1)),
    })).toHaveProperty("entry");
    const files = gateFor(env.FILES_GATE, await spaceOf(r.stub));
    await files.arm("getChunks", { hold: "after" });
    const refused = failure(() => r.stub.agentSubmit(r.bind(),
      { message: "x", client_send_id: "e-1" }));
    await files.held("getChunks");
    try {
      await defineAgent(r.stub, r.session(), "main", SIGNED_IN);
    } finally {
      await files.release("getChunks");
    }
    expect((await refused).message).toBe(AGENT_CHANGED);
    expect((await r.stub.runList(r.bind(), {})).runs).toEqual([]);
  });

  it("ends every live run in the sandbox when the owner is erased", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes: ["read_files"] });
    await eraseBegun(r.stub, r.session());
    await finished(r.stub, r.name);
    // The erasure's step 3 (`ended`): its live run's CLI stopped, before the wipe.
    expect(await cancelled(r.stub, 1)).toEqual([run.run_id]);
    expect(await wipedWhole(r.stub)).toBe(true);
  });

  it("ends every live run in the sandbox when the owner is suspended", async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN,
                                                              scopes: ["read_files"] });
    await r.stub.admissionSet({ owner: r.name, caller: PLATFORM_CALLER, origin: null },
                              { reason: "billing", suspended: true });
    expect(await cancelled(r.stub, 1)).toEqual([run.run_id]);
    expect((await failure(() => r.stub.fileStat(runBinding(r, start),
                                                { path: "/workspace" }))).message)
      .not.toBe("allowed");
  });

  it("opens an app socket for the owner alone, whatever ticket a client holds", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const minted = await r.stub.socketTicket(
      r.bind({ grant: "grant-1", expires_at: Math.floor(Date.now() / 1000) + 600 }),
      { conversation_id: run.conversation_id });
    const hash = verifyToken(env.ROUTING_KEYRING, "socket", minted.ticket)!.hash;
    // An admitted client's own binding, in the upgrade the binder sends the object
    // (`socket-shape.ts`): refused, the ticket left unspent.
    const client = await fullClient(r);
    const refused = await r.stub.fetch(new Request(SOCKET_URL, { headers: {
      Upgrade: "websocket", [BINDING_HEADER]: JSON.stringify(client),
      [CONVERSATION_HEADER]: run.conversation_id, [TICKET_HEADER]: hash } }));
    expect(refused.status).not.toBe(101);
    expect(await r.sql("SELECT COUNT(*) AS n FROM socket_tickets")).toEqual([{ n: 1 }]);
  });

  it("binds a ticket to a grant as wide as its row keeps it, and refuses a wider one at its " +
     "mint and its sign-out alike", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const under = (grant: string) =>
      r.bind({ grant, expires_at: Math.floor(Date.now() / 1000) + 600 });
    const widest = "g".repeat(GRANT_ID_CHARS);
    await r.stub.socketTicket(under(widest), { conversation_id: run.conversation_id });
    expect(await r.sql("SELECT grant_id FROM socket_tickets")).toEqual([{ grant_id: widest }]);
    expect((await failure(() => r.stub.socketTicket(under(`${widest}g`),
                                                    { conversation_id: run.conversation_id })))
      .message).toBe("a socket ticket is bound to its token's grant and expiry");
    expect((await failure(() => r.stub.socketsEnd(under(`${widest}g`)))).message)
      .toBe("a grant id");
    expect(await r.stub.socketsEnd(under(widest))).toEqual({ grant: widest, ended: true });
    expect(await r.sql("SELECT COUNT(*) AS n FROM socket_tickets")).toEqual([{ n: 0 }]);
  });

});
