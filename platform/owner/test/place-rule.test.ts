/**
 * The place rule (ADR-040 decisions 2 and 3; `untangle-2026-11/place-rule.md`), driven as the
 * owner and its agents drive the object: every subscription before any metered source, a key
 * only by the owner's own policy (a fallback when no plan can, or a pin), what `agent.json`
 * names a preference and never a grant, the owner's places and orders, and a run no place
 * can take now waiting, never refused, the owner told why.
 */
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { writeControl } from "../../ci/fixtures";
import { CONTROL_KEY } from "../../contract/src/control";
import { INLINE_BYTES, NOTICE_DETAIL } from "../../contract/src/limits";
import { AGENTS_DIR } from "../../contract/src/paths";
import { KEY_OFFERED, SANDBOX_NOT_LAST } from "../../contract/src/placement";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { CREDENTIAL_KINDS, SANDBOX_WAITING, type SandboxStart } from "../../contract/src/sandbox";
import { AGENT_ID, SOURCE_ID } from "../../contract/src/text";
import { VENDOR_LIMITS } from "../../contract/src/gateway";
import { HEX64 } from "../../contract/src/ids";
import {
  PLACE_WAITING, PREFERENCE_UNMET, type RunHost, type RunReceipt, Runs, RUNS_KEPT,
  SOURCE_MOVED, VENDOR_HELD, VENDOR_LIMITS_FULL, VENDOR_LIMITS_KEPT, VENDOR_WINDOW_S,
  vendorNotice,
} from "../src/runs";
import { GRANT_LIMITS } from "../src/grants";
import type { OwnerDO } from "../src/owner-do";
import { served, servedRecord, signsIn } from "../../sources/src/served";
import { ANTHROPIC, catalog, gated, type Gated } from "./gateway-support";
import { verifyToken } from "../../contract/src/routing-mac";
import { egressTokenOf } from "../../contract/src/egress";
import { secretOf } from "../../ci/workerd";
import { restored } from "./generation-support";
import { dm, MCP, MUSE, signedIn } from "./ledger-support";
import {
  ALL_SCOPES, defineAgent, hashed, inboundEvent, keyPin, meteredFallback, ownerFile, ownerPlaces,
  ownerRun, ownerWaits, recorder, runBinding, runnerBinding, runnerSandbox, startOf,
} from "./runs-support";
import { drainDue, failure, gateFor, signinRecord, spaceOf } from "./support";
import { OPEN_RECORD, scripted } from "./runs-support";

afterEach(() => {
  vi.useRealTimers();
});

/** The model Claude Code's record says a run on its plan is given (`cli.login.model`). */
const PLAN_MODEL = "claude-opus-5-5";

/** An agent on Claude Code, which the owner's plan runs. */
const CLAUDE = Object.freeze({ engine: "claude-code", scopes: [] });

/** Every capability a run can hold: its agent writes its own files. */
const WRITER = Object.freeze({ engine: "claude-code",
                               scopes: ["read_files", "write_files"] });

/** The runner's report of Claude Code's sign-in in the owner's sandbox, under `start`'s lease. */
function claudeSignin(r: Gated, start: SandboxStart, signedIn: boolean) {
  return r.stub.signinReport(runnerSandbox(r, start), {
    signins: [{ engine: "claude-code", signed_in: signedIn }] });
}

/** The owner's Claude plan signed in, as the runner of its first Claude Code run reports it. */
async function claudePlan(r: Gated): Promise<SandboxStart> {
  const { start } = await ownerRun(r.stub, r.bind(), CLAUDE, "claude");
  await claudeSignin(r, start, true);
  return start;
}

/**
 * A call of `start`'s run on key `connection` that its vendor refused, as its egress door
 * settles one: a limit of the key's own on record, so the key's limit holds (`limitHolds`).
 */
async function refusedCall(r: Gated, start: SandboxStart, connection: string): Promise<void> {
  const [model] = await catalog(ANTHROPIC);
  const egress = r.bind({ sandbox: {
    kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
      env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
  const { reservation } = await r.stub.egressOpen(egress, {
    run: start.run, connection, method: "POST", path: "/v1/messages", bytes_hint: 120 }) as
    { reservation: string };
  expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                              fallbacks: [] })).toMatchObject({ ok: true });
  expect(await r.stub.egressSettle(egress, {
    reservation, outcome: "complete", status: 429, bytes: 0,
    spend: { state: "failed", limit: "account" } })).toEqual({ settled: true });
}

/** The owner's notices of `type`, oldest first. */
async function told(r: Gated, type: string): Promise<string[]> {
  return (await r.stub.noticeList(r.bind())).notices.filter((notice) => notice.type === type)
    .map((notice) => notice.detail).reverse();
}

/** A door that changes the lane's rows, then the lane's due jobs run. */
async function lanePass(r: Gated): Promise<void> {
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

/** Muse admitted on a full grant: an outside client of the owner's, its sandbox its own. */
async function fullClient(r: Gated): Promise<Binding> {
  const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
  await r.stub.outsideAgents(client);
  const { revision } = (await r.stub.grantList(r.bind())).clients
    .find((entry) => entry.client === MUSE.client)!;
  await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                       scopes: [], expected_revision: revision, name: "Muse" });
  return client;
}

/** A run of the owner's `main` asked by the outside client `client`. */
function clientRun(r: Gated, client: Binding, id: string): Promise<RunReceipt> {
  return r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                            { message: "hi", client_send_id: id });
}

/** `run` as it stands now. */
function status(r: Gated, run: RunReceipt) {
  return r.stub.agentStatus(r.bind(), { run_id: run.run_id });
}

describe("every subscription before any metered source", () => {
  it("runs an agent whose agent.json names pi on a connected Claude plan, the owner's " +
     "fallback on, and on a key only once no plan can take it", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    const plan = await claudePlan(r);
    const { run } = await ownerRun(r.stub, r.bind(), { engine: "pi", scopes: [] }, "piper");
    expect(run).toMatchObject({ engine: "claude-code", credential: "vendor_login",
                                model: PLAN_MODEL, place: "sandbox" });
    expect(await told(r, PREFERENCE_UNMET)).toEqual([
      "piper (attended): its agent.json names engine pi, which no source your policy allows " +
      `can run now, so it runs claude-code (${PLAN_MODEL}) on claude-code's sign-in, in your ` +
      "sandbox"]);
    // The plan lapses: now no plan can, so the owner's fallback lets the key take it.
    await claudeSignin(r, plan, false);
    expect((await ownerRun(r.stub, r.bind(), undefined, "piper")).run)
      .toMatchObject({ engine: "pi", credential: "api_key", place: "sandbox" });
  });

  it("runs a key's model an agent names on a connected plan with no policy, and with no plan " +
     "waits with the offer", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "keyish", { engine: "pi", model: "claude-sonnet-4-5",
                                                    scopes: [] });
    // No plan: the key is never run unchosen; the run waits, unplaced, the owner offered it.
    const waiting = await ownerWaits(r.stub, r.bind(), "keyish");
    expect(waiting).toMatchObject({ engine: "auto", place: null, code: KEY_OFFERED });
    expect(await told(r, PLACE_WAITING)).toEqual([
      "keyish (attended): keyish waits for a place that can run it: no main agent of yours " +
      "is keyish (connect your AI app as it); no computer of yours is on to take it; no plan you " +
      "connected runs it " +
      "in the sandbox (a sign-in check under Model sources finds one signed in there). " +
      `Your Key (${key}) key could run it: let it whenever no plan can ` +
      "(places.metered.fallback_agents), or pin it to this agent (places.sources)."]);
    // The owner's plan signed in rings it: the lane's next pass runs it on the plan.
    await claudePlan(r);
    await lanePass(r);
    expect(await status(r, waiting)).toMatchObject({ engine: "claude-code", state: "running" });
    expect((await startOf(r.stub, waiting.run_id)))
      .toMatchObject({ credential: "vendor_login", model: PLAN_MODEL });
  });

  it("never lets a run's own write of its agent.json make a key run", async () => {
    const r = await gated();
    await r.connect("sk-good");
    const plan = await claudePlan(r);
    // The run rewrites its own agent.json to name a key's engine and model: its next run is on
    // the plan still, and once the plan lapses it waits, the key never run unchosen.
    const { start } = await ownerRun(r.stub, r.bind(), WRITER, "self");
    const path = `${AGENTS_DIR}/self/agent.json`;
    const { entry } = await r.stub.fileStat(r.bind(), { path });
    await r.stub.fileWrite(runBinding(r, start), {
      path, expected_etag: entry!.etag,
      content: JSON.stringify({ engine: "pi", model: "claude-sonnet-4-5",
                                scopes: ["read_files", "write_files"] }) });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect((await ownerRun(r.stub, r.bind(), undefined, "self")).run)
      .toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    await claudeSignin(r, plan, false);
    await ownerWaits(r.stub, r.bind(), "self");
    expect((await recorder(r.stub)).starts.filter((one) => one.credential === "api_key"))
      .toEqual([]);
  });
});

describe("the owner's metered choices", () => {
  it("moves a fallback agent to a newly connected subscription with its notice, and keeps a " +
     "pinned one on its key", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "fallback", { engine: "auto", scopes: [] });
    await defineAgent(r.stub, r.bind(), "pinned", { engine: "auto", scopes: [],
                                                    pin: keyPin(key) });
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, metered: { fallback_agents: ["fallback"] } }));
    const settle = async (agent: string) => {
      const { run, start } = await ownerRun(r.stub, r.bind(), undefined, agent);
      await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
      return run;
    };
    expect(await settle("fallback")).toMatchObject({ credential: "api_key" });
    expect(await settle("pinned")).toMatchObject({ credential: "api_key" });
    await claudePlan(r);
    // Its unattended runs are a kind of their own (`#pick` decides each apart): their first,
    // on the plan, moved from no run of theirs, so it tells nothing.
    await r.stub.agentRun(r.bind(), { agent: "fallback", input: "brief", cron: "0 7 * * *" });
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    const scheduled = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    expect(scheduled).toMatchObject({ agent: "fallback", engine: "claude-code" });
    await r.stub.runEvents(runnerBinding(r, scheduled), { frames: [], end: { exit_code: 0 } });
    expect(await told(r, SOURCE_MOVED)).toEqual([]);
    expect(await settle("fallback")).toMatchObject({ engine: "claude-code",
                                                     credential: "vendor_login" });
    expect(await settle("pinned")).toMatchObject({ credential: "api_key" });
    expect(await told(r, SOURCE_MOVED)).toEqual([
      "fallback (attended): its runs now run on your claude-code plan, in your sandbox."]);
    // Told once while kept, not at every run.
    await settle("fallback");
    expect(await told(r, SOURCE_MOVED)).toHaveLength(1);
  });

  it("holds a run waiting when the kill switch fails its plan closed with no fallback, and " +
     "lets a key take it with one", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "worker", { engine: "auto", scopes: [] });
    // Claude Code's sign-in switched off for an incident, in the record the binder hands and
    // the one the lane reads: no plan can take the run, and it waits.
    const off = r.bind({ control: signinRecord([]) });
    const kept = await env.CONTROL.get(CONTROL_KEY);
    await writeControl(env.CONTROL, signinRecord([]));
    try {
      const waiting = await ownerWaits(r.stub, off, "worker");
      await r.stub.fileMkdir(off, { path: "/workspace/poke", expected_etag: null });
      await drainDue(r.stub);
      expect(await status(r, waiting)).toMatchObject({ state: "waiting", engine: "auto" });
      // The owner's fallback rings it: the lane's next pass takes the key.
      await meteredFallback(r.stub, off);
      await r.stub.fileMkdir(off, { path: "/workspace/poke-again", expected_etag: null });
      await drainDue(r.stub);
      expect(await status(r, waiting)).toMatchObject({ credential: "api_key" });
    } finally {
      await writeControl(env.CONTROL, kept);
    }
  });

  it("starts a run its switched-off plan held once a door hands the record that turns it on, " +
     "nothing else changed", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "worker", CLAUDE);
    const kept = await env.CONTROL.get(CONTROL_KEY);
    await writeControl(env.CONTROL, signinRecord([]));
    try {
      const waiting = await ownerWaits(r.stub, r.bind({ control: signinRecord([]) }), "worker");
      // A read hands the record with the switch on: the kept copy rings the run, and the lane
      // is due, with no write of the owner's.
      await writeControl(env.CONTROL, signinRecord());
      await r.stub.noticeList(r.bind({ control: signinRecord() }));
      await drainDue(r.stub);
      expect(await status(r, waiting)).toMatchObject({ engine: "claude-code", state: "running" });
    } finally {
      await writeControl(env.CONTROL, kept);
    }
  });

  it("forgets a deleted agent's key pin and fallback for the agent recreated under its name, " +
     "the owner told, and a rename away clears its pin as a delete does", async () => {
    const r = await gated();
    const key = await r.connect("sk-good");
    for (const name of ["gone", "moved"]) {
      await defineAgent(r.stub, r.bind(), name, { engine: "auto", scopes: [], pin: keyPin(key) });
    }
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, metered: { fallback_agents: ["gone"] } }));
    expect((await ownerRun(r.stub, r.bind(), undefined, "gone")).run)
      .toMatchObject({ credential: "api_key" });
    const session = await r.session();
    await r.stub.fileRemove(session, { path: `${AGENTS_DIR}/gone/agent.json`,
                                       expected_etag: null, recursive: false });
    const moved = await r.stub.fileStat(session, { path: `${AGENTS_DIR}/moved` });
    await r.stub.fileRename(session, { from: `${AGENTS_DIR}/moved`, to: `${AGENTS_DIR}/kept`,
                                       expected_etag: moved.entry!.etag, replace: false });
    expect(await told(r, "agent_gone")).toEqual([
      "Your gone agent is gone (deleted or renamed away): its pin to your Anthropic API key " +
      "and its use of a key whenever no plan can take its run went with it.",
      "Your moved agent is gone (deleted or renamed away): its pin to your Anthropic API key " +
      "went with it."]);
    // Recreated under the names, neither holds a grant: each run waits for a plan.
    for (const name of ["gone", "moved"]) {
      await defineAgent(r.stub, r.bind(), name, { engine: "auto", scopes: [] });
      await ownerWaits(r.stub, r.bind(), name);
    }
  });
});

describe("a run held waiting", () => {
  it("settles held for a place or for the line when the owner cancels it, or when its " +
     "client's grant is revoked", async () => {
    const r = await gated();
    await r.connect("sk-good");
    // The plan signed in, its run ended: no sandbox is live.
    const plan = await claudePlan(r);
    await r.stub.runEvents(runnerBinding(r, plan), { frames: [], end: { exit_code: 0 } });
    const held = async (run: RunReceipt) =>
      (await r.sql("SELECT held FROM runs WHERE id = ?", run.run_id))[0]!["held"];
    // Held for a place: work that needs the owner's own files.
    await defineAgent(r.stub, r.bind(), "desk", { ...CLAUDE, needs: ["tinyassets", "local"] });
    await defineAgent(r.stub, r.bind(), "queued", CLAUDE);
    const place = await ownerWaits(r.stub, r.bind(), "desk");
    expect(await held(place)).toBe("place");
    // Held for the line: E2B had no room for its sandbox.
    await scripted(r.stub, { answer: { started: false, code: SANDBOX_WAITING } });
    const line = await r.stub.agentSubmit(r.bind(), { message: "x", client_send_id: "line-1",
                                                      agent_id: "queued" });
    expect(line).toMatchObject({ state: "waiting", code: SANDBOX_WAITING });
    expect(await held(line)).toBe("line");
    await scripted(r.stub, { answer: { started: true } });
    for (const run of [place, line]) {
      expect(await r.stub.agentCancel(r.bind(), { run_id: run.run_id }))
        .toMatchObject({ state: "failed", code: "cancelled" });
      expect(await held(run)).toBeNull();
    }
    // A client's run held for the line (on the owner's key, by its fallback) and one held for
    // a place (its own sandbox's sign-ins not known, no key let): the revoke settles both.
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const client = await fullClient(r);
    await meteredFallback(r.stub, r.bind());
    await scripted(r.stub, { answer: { started: false, code: SANDBOX_WAITING } });
    const clientLine = await clientRun(r, client, "c-line");
    expect(await held(clientLine)).toBe("line");
    await scripted(r.stub, { answer: { started: true } });
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places, metered: {} }));
    const clientPlace = await clientRun(r, client, "c-place");
    expect(await held(clientPlace)).toBe("place");
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect(await r.sql("SELECT state, code, held FROM runs WHERE client = ? ORDER BY seq",
                       MUSE.client)).toEqual(Array(2).fill({ state: "failed", code: "revoked",
                                                             held: null }));
  });

  it("runs an outside client's auto run on the sign-in its own sandbox reported, past that " +
     "sandbox's lease, and says so when none is known there", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const client = await fullClient(r);
    // No sign-in of its sandbox known, and no key let: it waits, the owner told why and how a
    // run can try one there.
    const unknown = await clientRun(r, client, "c-0");
    expect(unknown).toMatchObject({ state: "waiting", code: PLACE_WAITING });
    expect((await told(r, PLACE_WAITING)).at(-1)).toBe(
      `main (attended, in ${MUSE.client}'s sandbox): main waits for a place that can run ` +
      `it: no plan is known signed in inside ${
        MUSE.client}'s sandbox (its runner reports them only while a run is there; an engine ` +
      "its agent.json names is tried there, and its start checks it).");
    await r.stub.agentCancel(r.bind(), { run_id: unknown.run_id });
    // A run on the owner's key, by its fallback, opens the client's sandbox, whose runner
    // reports the Claude login inside it; the run ends and the lease with it.
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    const keyed = await clientRun(r, client, "c-1");
    expect(keyed).toMatchObject({ credential: "api_key" });
    const start = await startOf(r.stub, keyed.run_id);
    await r.stub.signinReport(runnerSandbox(r, start), {
      signins: [{ engine: "claude-code", signed_in: true }] });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect(await r.sql("SELECT authority FROM sandbox_leases WHERE authority != 'owner'"))
      .toEqual([]);
    // With no key let and no lease live, its next run takes the sign-in its sandbox keeps.
    await ownerPlaces(r.stub, r.bind(), (places) => ({ ...places, metered: {} }));
    const planned = await clientRun(r, client, "c-2");
    expect(planned).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    expect((await startOf(r.stub, planned.run_id)).authority).toBe(MUSE.client);
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, planned.run_id)),
                           { frames: [], end: { exit_code: 0 } });
    // A change of its grant that is no revoke (here the agent it is) ends its runs, never what
    // its sandbox reported: the client and its sandbox's logins remain.
    await defineAgent(r.stub, r.bind(), "other", { engine: "auto", scopes: [] });
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                         scopes: [], expected_revision: revision, name: "Muse",
                                         agent: "other" });
    expect(await r.sql("SELECT client, engine FROM client_signins"))
      .toEqual([{ client: MUSE.client, engine: "claude-code" }]);
    expect(await clientRun(r, client, "c-3"))
      .toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    // Gone with its revoke.
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect(await r.sql("SELECT client FROM client_signins")).toEqual([]);
  });

  it("lets go, as the object starts, every sign-in kept of an engine whose record no longer " +
     "signs in, the owner's and each client's", async () => {
    const r = await gated();
    await claudePlan(r);
    // An engine a deploy no longer runs on a sign-in, as pi has none.
    await r.sql("INSERT INTO engine_signins (engine, place, signed_in, checked_at, changed_at) " +
                "VALUES ('pi', 'sandbox', 1, 1, 1)");
    await r.sql("INSERT INTO client_signins (client, engine, signed_in, checked_at, " +
                "changed_at) VALUES (?, 'pi', 1, 1, 1), (?, 'claude-code', 1, 1, 1)",
                MUSE.client, MUSE.client);
    await evictDurableObject(r.stub);
    await r.stub.noticeList(r.bind());
    expect(await r.sql("SELECT engine FROM engine_signins")).toEqual([{ engine: "claude-code" }]);
    expect(await r.sql("SELECT engine FROM client_signins")).toEqual([{ engine: "claude-code" }]);
    // The owner is told once of its own, and again of nothing at the next start, even when that
    // start lets go of the same engine's sign-in again.
    const unchecked = ["pi: this version of TinyAssets no longer runs it on a sign-in, so its " +
      "sign-in is no longer counted; check your sign-ins under Model sources"];
    expect(await told(r, "signin_unchecked")).toEqual(unchecked);
    await r.sql("INSERT INTO engine_signins (engine, place, signed_in, checked_at, changed_at) " +
                "VALUES ('pi', 'sandbox', 1, 1, 1)");
    await evictDurableObject(r.stub);
    await r.stub.noticeList(r.bind());
    expect(await r.sql("SELECT engine FROM engine_signins")).toEqual([{ engine: "claude-code" }]);
    expect(await told(r, "signin_unchecked")).toEqual(unchecked);
  });

  it("takes every sign-in report the owner's clients can make: each client it may set a grant " +
     "for, each engine whose record signs in", { tags: ["large"] }, async () => {
    const r = await gated();
    const engines = [...served().values()].filter((record) => signsIn(record))
      .map((record) => record.id);
    const clients = Array.from({ length: GRANT_LIMITS.maxOwnerClients },
                               (_, n) => n.toString(16).padStart(64, "0"));
    // The object's own runs over its storage: a report is one `reportClientSignin` each.
    await r.in((_instance, state) => {
      const runs = new Runs(state.storage, {} as RunHost);
      for (const client of clients) {
        for (const engine of engines) {
          runs.reportClientSignin(client, engine, true, 1);
        }
      }
    });
    expect((await r.sql("SELECT COUNT(*) AS n FROM client_signins"))[0]!["n"])
      .toBe(GRANT_LIMITS.maxOwnerClients * engines.length);
  });
});

describe("the owner's places", () => {
  it("refuses an order with the sandbox anywhere but last, takes one without it, and then " +
     "holds the run waiting rather than open a sandbox", async () => {
    const r = await gated();
    await claudePlan(r);
    expect((await failure(() => ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, order: { attended: ["sandbox", "device"] } })))).message)
      .toBe(SANDBOX_NOT_LAST);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, order: { attended: ["main_push", "device"] } }));
    await defineAgent(r.stub, r.bind(), "local", CLAUDE);
    await ownerWaits(r.stub, r.bind(), "local");
    expect(await told(r, PLACE_WAITING)).toEqual([
      "local (attended): local waits for a place that can run it: no main agent of yours " +
      "is local (connect your AI app as it); no computer of yours is on to take it."]);
    // Its own places the owner names stand the same way, and the preview says it waits.
    expect(await r.stub.agentModel(r.bind(), { agent_id: "local" })).toMatchObject({
      attended: { waits: expect.stringContaining("no computer of yours is on") } });
  });

  it("keeps a device-only agent device-only, never in the sandbox, when a run renames it " +
     "away and recreates its name, or deletes and recreates it", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "local", WRITER);
    // Its runner: an agent of the owner's that may write the agents' files.
    const { start } = await ownerRun(r.stub, r.bind(), WRITER, "runner");
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { local: { places: ["device"] } } }));
    const run = runBinding(r, start);
    const dir = `${AGENTS_DIR}/local`;
    const file = JSON.stringify({ engine: "claude-code", scopes: [] });
    // Renamed away, and its name made again by the run.
    const stat = await r.stub.fileStat(run, { path: dir });
    await r.stub.fileRename(run, { from: dir, to: `${AGENTS_DIR}/elsewhere`,
                                   expected_etag: stat.entry!.etag, replace: false });
    await r.stub.fileMkdir(run, { path: dir, expected_etag: null });
    await r.stub.fileWrite(run, { path: `${dir}/agent.json`, expected_etag: "",
                                  content: file });
    await ownerWaits(r.stub, r.bind(), "local");
    // Deleted, and made again by the run.
    const written = await r.stub.fileStat(run, { path: `${dir}/agent.json` });
    await r.stub.fileRemove(run, { path: `${dir}/agent.json`,
                                   expected_etag: written.entry!.etag, recursive: false });
    await r.stub.fileWrite(run, { path: `${dir}/agent.json`, expected_etag: "",
                                  content: file });
    await ownerWaits(r.stub, r.bind(), "local");
    expect((await recorder(r.stub)).starts.filter((one) => one.agent === "local")).toEqual([]);
    expect(await told(r, PLACE_WAITING)).toEqual([
      "local (attended): local waits for a place that can run it: no computer of yours is on " +
      "to take it."]);
  });

  it("holds work that needs the owner's own files for their computer, never the sandbox",
     async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "desk", { ...CLAUDE, needs: ["tinyassets", "local"] });
    await ownerWaits(r.stub, r.bind(), "desk");
    expect(await told(r, PLACE_WAITING)).toEqual([
      "desk (attended): desk waits for a place that can run it: no main agent of yours is " +
      "desk (connect your AI app as it); no computer of yours is on to take it; the sandbox " +
      "cannot do all its work needs " +
      "(tinyassets, local)."]);
    // Its needs written back: the file's change rings it, and the lane places it now.
    await defineAgent(r.stub, r.bind(), "desk", CLAUDE);
    await lanePass(r);
    expect((await recorder(r.stub)).starts.filter((one) => one.agent === "desk"))
      .toHaveLength(1);
  });
});

describe("a vendor's limit", () => {
  it("is told whole, never cut, for the widest subject its grammars allow, on every served " +
     "engine and on one no record serves", () => {
    // Each part at its widest, derived from what bounds it, never a guessed worst case: the
    // agent's id and an engine's at their grammars' widest, an outside client's id, every
    // served record (its id and its own name) on each credential, and an engine no record
    // serves, named by its id twice. A record or grammar that breaks the fit fails here.
    const widest = (grammar: RegExp) => {
      let n = 1;
      while (grammar.test("a".repeat(n + 1))) { n++; }
      return n;
    };
    const unserved = "a".repeat(widest(SOURCE_ID));
    expect(servedRecord(unserved)).toBeUndefined();
    const subjects = [...served().keys(), unserved].flatMap((source) =>
      CREDENTIAL_KINDS.map((credential) => ({
        agent: "a".repeat(widest(AGENT_ID)), client: "f".repeat(64), source, credential })));
    expect(subjects.every(({ client }) => HEX64.test(client))).toBe(true);
    const notices = subjects.flatMap((subject) =>
      [null, ...VENDOR_LIMITS, "unknown" as const].map((limit) => vendorNotice(subject, limit)));
    expect(Math.max(...notices.map((notice) => [...notice].length)))
      .toBeLessThanOrEqual(NOTICE_DETAIL);
    expect(notices.some((notice) => notice.includes(`${unserved} refused a run`))).toBe(true);
  });

  it("tells an outside client's sandbox's apart from the owner's own, as each is held",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const client = await fullClient(r);
    const key = await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    // Claude Code's own report of the vendor's rate limit (`sources.test.ts`), no reset, after
    // a call of the key its vendor refused, on record: the key's limit holds (`limitHolds`).
    const limited = { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                              error: "rate_limit" } };
    const theirs = await clientRun(r, client, "c-1");
    expect(theirs).toMatchObject({ engine: "claude-code", credential: "api_key" });
    const theirStart = await startOf(r.stub, theirs.run_id);
    await refusedCall(r, theirStart, key);
    await r.stub.runEvents(runnerBinding(r, theirStart),
                           { frames: [limited], end: { exit_code: 1 } });
    const { start } = await ownerRun(r.stub, r.bind());
    await refusedCall(r, start, key);
    await r.stub.runEvents(runnerBinding(r, start), { frames: [limited], end: { exit_code: 1 } });
    expect((await told(r, "vendor_limit")).map((detail) => detail.split(", ")[0]).sort())
      .toEqual(["main", `main (in ${MUSE.client}'s sandbox)`]);
    // Each tells where the runs someone waits on go, the client's as the owner's: none says
    // "you start" or "directly", which a person's mail and a run's own launch would belie.
    for (const detail of await told(r, "vendor_limit")) {
      expect(detail).toContain("With none stated, a repeating schedule waits for a run " +
                               "served on it; only a one-off's run and a run someone waits on " +
                               "go to it, the latter also a week after the refusal whatever " +
                               "the reset. Runs started before then, or waiting ones no " +
                               "schedule started, may be refused again.");
      expect(detail).not.toMatch(/you start|run it yourself|directly/);
    }
    // The client revoked: its limits go with it, the owner's own stays.
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect(await r.sql("SELECT client, source FROM vendor_limits"))
      .toEqual([{ client: "", source: "claude-code" }]);
    expect((await told(r, "vendor_limit")).map((detail) => detail.split(", ")[0]))
      .toEqual(["main"]);
  });

  /** A run of `main` on Claude's plan, which its vendor refuses with `frames`. */
  async function refusedOnPlan(r: Gated, frames: readonly unknown[]): Promise<RunReceipt> {
    const { run, start } = await ownerRun(r.stub, r.bind());
    expect(run).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    await r.stub.runEvents(runnerBinding(r, start), { frames: frames as never,
                                                      end: { exit_code: 1 } });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "vendor_limit" });
    return run;
  }

  /** Claude Code's own report of the plan's window rejected to `reset` (`sources.test.ts`). */
  const window = (reset: number) => [
    { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
      status: "rejected", resetsAt: reset, rateLimitType: "five_hour",
      isUsingOverage: false } } },
    { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }];

  /** Claude Code's own report of the plan's usage limit, no reset stated. */
  const billing = [{ seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                             error: "billing_error" } }];

  it("tells beside a plan's notice the latest reset its standing limits stated, which its " +
     "fires wait for, not the last run's", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    const now = Math.floor(Date.now() / 1000);
    // A seven-day window to three days off, then a five-hour one to three hours off.
    await refusedOnPlan(r, window(now + 3 * 86_400));
    await refusedOnPlan(r, window(now + 3 * 3_600));
    expect((await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit").map(({ said }) => said))
      .toEqual([new Date((now + 3 * 86_400) * 1000).toISOString()]);
  });

  it("holds a plan's fires until the reset its vendor stated, however many of the owner's " +
     "other runs settle after its refused run and prune it, its notice unchanged", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const reset = Math.floor(Date.now() / 1000) + 7 * 86_400;
    const limited = await refusedOnPlan(r, window(reset));
    const notice = async () => (await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit").map(({ detail, said }) => ({ detail, said }));
    const before = await notice();
    expect(before).toEqual([{ detail: expect.stringMatching(/fire starts no run before /),
                              said: new Date(reset * 1000).toISOString() }]);
    // `RUNS_KEPT` runs of another agent settled after it, as a five-minute cron's settle in a
    // week, then one more of it admitted and served: the prune takes the refused run's row.
    const kept = (await r.sql(
      "SELECT name FROM pragma_table_info('runs') WHERE name NOT IN ('seq', 'id', 'agent', " +
        "'state', 'code', 'settled_at', 'request', 'vendor_reset', 'vendor_limit')"))
      .map(({ name }) => String(name)).join(", ");
    await r.sql(
      `INSERT INTO runs (id, agent, state, settled_at, ${kept}) SELECT printf('%s-%04d', ` +
        `substr(id, 1, 31), i), 'other', 'succeeded', ?, ${kept} FROM runs, (WITH RECURSIVE ` +
        "n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) SELECT i FROM n) " +
        "WHERE id = ?", Date.now() / 1000 + 1, RUNS_KEPT, limited.run_id);
    const other = await ownerRun(r.stub, r.bind(), CLAUDE, "other");
    await r.stub.runEvents(runnerBinding(r, other.start), { frames: [], end: { exit_code: 0 } });
    expect(await r.sql("SELECT COUNT(*) AS n FROM runs WHERE id = ?", limited.run_id))
      .toEqual([{ n: 0 }]);
    // The next fire, before the reset, starts no run; the notice and its reset are as told.
    const starts = (await recorder(r.stub)).starts.length;
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await lanePass(r);
    expect((await recorder(r.stub)).starts.slice(starts)).toEqual([]);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    expect(await notice()).toEqual(before);
  });

  it("keeps at most VENDOR_LIMITS_KEPT limits standing at once: past it the oldest refusal's " +
     "goes with its notice, the owner told once, and the newest is kept", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "gone", CLAUDE);
    const reset = Math.floor(Date.now() / 1000) + 86_400;
    // Another agent's plan refused first, told; then another's at its limit on as many more
    // of the owner's computers as are kept, each refused a second apart.
    const { start } = await ownerRun(r.stub, r.bind(), undefined, "gone");
    await r.stub.runEvents(runnerBinding(r, start), { frames: window(reset) as never,
                                                      end: { exit_code: 1 } });
    await r.sql("UPDATE vendor_limits SET at = 0 WHERE agent = 'gone'");
    expect((await told(r, "vendor_limit")).map((detail) => detail.split(",")[0]))
      .toEqual(["gone"]);
    await r.sql(
      "INSERT INTO vendor_limits (agent, client, source, credential, place, kind, reset, at) " +
        "SELECT 'other', '', 'claude-code', 'vendor_login', printf('device:%04d', i), NULL, ?, " +
        "i FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
        "SELECT i FROM n)", reset, VENDOR_LIMITS_KEPT - 1);
    await refusedOnPlan(r, window(reset));
    // The oldest, gone's, went, and its notice with it: no fire of its is held now.
    expect(await r.sql("SELECT agent, COUNT(*) AS n FROM vendor_limits GROUP BY agent"))
      .toEqual([{ agent: "main", n: 1 }, { agent: "other", n: VENDOR_LIMITS_KEPT - 1 }]);
    expect((await told(r, "vendor_limit")).map((detail) => detail.split(",")[0]))
      .toEqual(["main"]);
    expect(await r.sql("SELECT place, reset FROM vendor_limits WHERE agent = 'main'"))
      .toEqual([{ place: "sandbox", reset }]);
    await refusedOnPlan(r, window(reset));
    expect(await told(r, VENDOR_LIMITS_FULL)).toEqual([
      `More than ${VENDOR_LIMITS_KEPT} of your agents' sources are at their vendor's limit at ` +
        "once, the most kept: the oldest refusal's was let go, so a run may go to its source " +
        "and be refused there again, which keeps it again."]);
    // Their resets passed: the next settle lets them go, so none counts toward the ceiling.
    await r.sql("UPDATE vendor_limits SET reset = 1 WHERE agent = 'other'");
    await refusedOnPlan(r, window(reset));
    expect(await r.sql("SELECT agent, COUNT(*) AS n FROM vendor_limits GROUP BY agent"))
      .toEqual([{ agent: "main", n: 1 }]);
  });

  /** The plan's notices, each its words and the reset beside them. */
  const noticed = async (stub: DurableObjectStub<OwnerDO>, r: Gated) =>
    (await stub.noticeList(r.bind())).notices.filter(({ type }) => type === "vendor_limit")
      .map(({ detail, said }) => ({ detail, said }));

  /** The schedules' fire now, and what came of it: the runs it started, its last error. */
  const fired = async (stub: DurableObjectStub<OwnerDO>, r: Gated) => {
    const sql = (text: string, ...args: SqlStorageValue[]) => runInDurableObject(stub,
      (_instance: OwnerDO, state) => state.storage.sql.exec(text, ...args).toArray());
    const before = (await recorder(stub)).starts.length;
    await sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
    await drainDue(stub);
    return { starts: (await recorder(stub)).starts.slice(before),
             errors: await sql("SELECT last_error FROM run_schedules") };
  };

  it("sweeps a passed limit of an engine no record serves any more, with the notice told " +
     "while a record named it, and the owner's runs still settle", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await defineAgent(r.stub, r.bind(), "other", CLAUDE);
    const now = Math.floor(Date.now() / 1000);
    await refusedOnPlan(r, window(now + 3600));
    expect(await told(r, "vendor_limit"))
      .toEqual([expect.stringContaining("Claude refused a run")]);
    // Its engine's record gone since (a deploy dropped it, or a restore brought back its row):
    // its row and its notice as they stood, told under the record's name, its reset passed.
    await r.sql("UPDATE vendor_limits SET source = 'retired-engine', reset = ?", now - 1);
    await r.sql("UPDATE owner_notices SET detail = replace(detail, 'claude-code', " +
                "'retired-engine') WHERE type = 'vendor_limit'");
    // Another agent's run settles, so only the sweep can let main's notice go.
    const { run, start } = await ownerRun(r.stub, r.bind(), undefined, "other");
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect(await status(r, run)).toMatchObject({ state: "succeeded" });
    expect(await r.sql("SELECT source FROM vendor_limits")).toEqual([]);
    expect(await told(r, "vendor_limit")).toEqual([]);
  });

  it("tells a limit's notice again at each fire it holds, once something let the notice go " +
     "while the limit stood, and writes nothing more at the next", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const reset = Math.floor(Date.now() / 1000) + 7 * 86_400;
    await refusedOnPlan(r, window(reset));
    const holding = await noticed(r.stub, r);
    expect(holding).toEqual([{ detail: expect.stringMatching(/fire starts no run before /),
                            said: new Date(reset * 1000).toISOString() }]);
    // Let go while its limit stands: by the notices' bound, or migration 55's change of key.
    await r.sql("DELETE FROM owner_notices WHERE type = 'vendor_limit'");
    expect(await fired(r.stub, r)).toEqual({ starts: [], errors: [{ last_error: VENDOR_HELD }] });
    expect(await noticed(r.stub, r)).toEqual(holding);
    const [kept] = await r.sql("SELECT seq, at FROM owner_notices WHERE type = 'vendor_limit'");
    expect(await fired(r.stub, r)).toEqual({ starts: [], errors: [{ last_error: VENDOR_HELD }] });
    expect(await r.sql("SELECT seq, at FROM owner_notices WHERE type = 'vendor_limit'"))
      .toEqual([kept]);
  });

  it("keeps a plan's limit at the batch that reports it, however its run then ends: a run " +
     "the owner stopped holds the next fire until the reset, as its notice says", async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
    // The plan's limit reported in a batch; the run, stalled, stopped before its end.
    const { run, start } = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, start), { frames: window(reset) as never });
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 1 } });
    expect(await status(r, run)).toMatchObject({ state: "failed", code: "cancelled" });
    expect(await r.sql("SELECT place, reset FROM vendor_limits"))
      .toEqual([{ place: "sandbox", reset }]);
    expect(await noticed(r.stub, r)).toEqual([{
      detail: expect.stringMatching(/fire starts no run before /),
      said: new Date(reset * 1000).toISOString() }]);
    expect(await fired(r.stub, r)).toEqual({ starts: [], errors: [{ last_error: VENDOR_HELD }] });
  });

  it("holds a plan's fires until the reset its vendor stated across an export and restore, " +
     "the fenced clients' and computers' limits let go with the reset beside the notice",
     async () => {
    const r = await gated();
    await claudePlan(r);
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const now = Math.floor(Date.now() / 1000);
    const reset = now + 7 * 86_400;
    // The plan at its limit on a computer of the owner's too, to a later reset, and in a
    // client's sandbox: each fenced by a restore.
    await r.sql("INSERT INTO vendor_limits (agent, client, source, credential, place, kind, " +
                "reset, at) VALUES ('main', '', 'claude-code', 'vendor_login', ?, NULL, ?, ?), " +
                "('main', ?, 'claude-code', 'vendor_login', 'sandbox', NULL, ?, ?)",
                "device:0123456789abcdef", reset + 86_400, now, "c".repeat(64), reset, now);
    await refusedOnPlan(r, window(reset));
    expect((await noticed(r.stub, r)).map(({ said }) => said))
      .toEqual([new Date((reset + 86_400) * 1000).toISOString()]);
    // The object lost, then restored from a generation of it.
    const stub = await restored(r.stub, r.name);
    expect(await runInDurableObject(stub, (_instance: OwnerDO, state) => state.storage.sql
      .exec("SELECT client, place, reset FROM vendor_limits").toArray()))
      .toEqual([{ client: "", place: "sandbox", reset }]);
    expect(await noticed(stub, r)).toEqual([{
      detail: expect.stringMatching(/fire starts no run before /),
      said: new Date(reset * 1000).toISOString() }]);
    expect(await fired(stub, r)).toEqual({ starts: [], errors: [{ last_error: VENDOR_HELD }] });
  });

  it("lets a key's limits go with the key: its revoke ends each and its notice", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const key = await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    const { run, start } = await ownerRun(r.stub, r.bind());
    expect(run).toMatchObject({ engine: "claude-code", credential: "api_key" });
    await refusedCall(r, start, key);
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                error: "rate_limit" } }], end: { exit_code: 1 } });
    expect(await r.sql("SELECT source, credential, kind FROM vendor_limits"))
      .toEqual([{ source: "claude-code", credential: "api_key", kind: "account" }]);
    expect(await told(r, "vendor_limit")).toHaveLength(1);
    await r.stub.connectionRevoke(r.session(), { connection: key });
    expect(await r.sql("SELECT source FROM vendor_limits")).toEqual([]);
    expect(await told(r, "vendor_limit")).toEqual([]);
  });

  it("moves the agent's next run off a plan at its limit to another plan of the owner's until " +
     "the reset its vendor stated; with none stated, the owner's own run tries it again",
     async () => {
    const r = await gated();
    const plan = await claudePlan(r);
    await r.stub.signinReport(runnerSandbox(r, plan), { signins: [
      { engine: "claude-code", signed_in: true }, { engine: "codex", signed_in: true }] });
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    await refusedOnPlan(r, window(Math.floor(Date.now() / 1000) + 3600));
    // Placed again by the one rule with Claude's plan at its limit: Codex's plan takes it.
    const moved = await ownerRun(r.stub, r.bind());
    expect(moved.run).toMatchObject({ engine: "codex", credential: "vendor_login",
                                      place: "sandbox" });
    await r.stub.runEvents(runnerBinding(r, moved.start), { frames: [], end: { exit_code: 0 } });
    expect(await told(r, SOURCE_MOVED)).toEqual([
      "main (attended): its runs now run on your codex plan, in your sandbox."]);
    // Its reset passed: the agent's own plan again.
    await r.sql("UPDATE vendor_limits SET reset = ?", Date.now() / 1000 - 1);
    await refusedOnPlan(r, billing);
    // No reset stated: the owner's own run is the try that tells whether it is cleared.
    expect((await ownerRun(r.stub, r.bind())).run)
      .toMatchObject({ engine: "claude-code", credential: "vendor_login" });
  });

  it("holds the owner's own runs off a plan whose stated reset is past the longest window a " +
     "vendor states only for that window, then tries the plan again", async () => {
    const r = await gated();
    const plan = await claudePlan(r);
    await r.stub.signinReport(runnerSandbox(r, plan), { signins: [
      { engine: "claude-code", signed_in: true }, { engine: "codex", signed_in: true }] });
    await defineAgent(r.stub, r.bind(), "main", CLAUDE);
    // A reset ten years off, as a forged report might state one.
    await refusedOnPlan(r, window(Math.floor(Date.now() / 1000) + 315_360_000));
    const moved = await ownerRun(r.stub, r.bind());
    expect(moved.run).toMatchObject({ engine: "codex", place: "sandbox" });
    await r.stub.runEvents(runnerBinding(r, moved.start), { frames: [], end: { exit_code: 0 } });
    // A week after the refusal, and the reset still ahead: the owner's own run tries the plan.
    await r.sql("UPDATE vendor_limits SET at = ?", Date.now() / 1000 - VENDOR_WINDOW_S - 1);
    expect((await ownerRun(r.stub, r.bind())).run)
      .toMatchObject({ engine: "claude-code", credential: "vendor_login" });
  });

  it("moves an agent's unattended runs off a plan at its limit to a key only by the owner's " +
     "fallback, never by default, and back once a run of it is served on the plan", async () => {
    const r = await gated();
    await claudePlan(r);
    await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    await refusedOnPlan(r, billing);
    // No other plan, and no choice of the owner's: on the plan as before, which serves it.
    expect(await scheduled(r)).toMatchObject({ engine: "claude-code",
                                               credential: "vendor_login" });
    await refusedOnPlan(r, billing);
    await meteredFallback(r.stub, r.bind());
    // The owner lets a key run whenever no plan can: one at its limit cannot. The owner is told
    // of the move, as of every move of the agent's runs.
    expect(await scheduled(r)).toMatchObject({ credential: "api_key" });
    expect(await told(r, SOURCE_MOVED)).toEqual([expect.stringMatching(
      /^main \(unattended\): its runs now run on your .+ key, in your sandbox\.$/)]);
    // A run of it served on the plan, the owner's own: the plan takes its runs again.
    const { run, start } = await ownerRun(r.stub, r.bind());
    expect(run).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect(await scheduled(r)).toMatchObject({ engine: "claude-code",
                                               credential: "vendor_login" });
    expect((await told(r, SOURCE_MOVED)).at(-1))
      .toBe("main (unattended): its runs now run on your claude-code plan, in your sandbox.");
  });

  it("holds a schedule's fire off a plan at its limit where no other plan can take it, never on " +
     "a key by default, and fires it at its time on the key the owner lets run", async () => {
    const r = await gated();
    await claudePlan(r);
    await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    await refusedOnPlan(r, window(Math.floor(Date.now() / 1000) + 3600));
    const fire = async () => {
      const starts = (await recorder(r.stub)).starts.length;
      await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
      await lanePass(r);
      return (await recorder(r.stub)).starts.slice(starts);
    };
    // The key is connected, but the owner lets none run: the fire passes with no run.
    expect(await fire()).toEqual([]);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    // The owner lets a key run whenever no plan can: the next fire runs on it, at its time.
    await meteredFallback(r.stub, r.bind());
    expect(await fire()).toEqual([expect.objectContaining({ agent: "main",
                                                            credential: "api_key" })]);
    expect(await r.sql("SELECT last_error FROM run_schedules")).toEqual([{ last_error: null }]);
  });

  /** `main` on any engine, its runs free to launch runs, its plan refused with no reset. */
  async function refusedNoReset(r: Gated): Promise<void> {
    await claudePlan(r);
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: ALL_SCOPES });
    await refusedOnPlan(r, billing);
  }

  it("sends a mail the owner posted back to a plan its vendor stated no reset for, as the try",
     async () => {
    const r = await gated();
    await refusedNoReset(r);
    // A mail the owner posted is attended (`ledger.ts`): a person waits on its run.
    const main = (await r.stub.outsideAgents(r.bind())).owner_agents
      .find((agent) => agent.agent === "main")!;
    await r.stub.roomPost(r.bind({ control: OPEN_RECORD }), {
      room_id: dm(main.agent_id), client_message_id: "m-1", body: "a job", parent_id: null });
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts.at(-1))
      .toMatchObject({ agent: "main", engine: "claude-code", credential: "vendor_login" });
  });

  it("keeps an inbound event's run off a plan its vendor stated no reset for, on the key the " +
     "owner lets run", async () => {
    const r = await gated();
    await refusedNoReset(r);
    // A bound app's webhook takes the owner's seat in the room, but no person sent it.
    await inboundEvent(r, "main", "evt-1");
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts.at(-1))
      .toMatchObject({ agent: "main", unattended: true, credential: "api_key" });
  });

  it("keeps a run's own launch off a plan its vendor stated no reset for, on the key the owner " +
     "lets run", async () => {
    const r = await gated();
    await refusedNoReset(r);
    // The owner's own run waits on them: back on the plan, as the try.
    const parent = await ownerRun(r.stub, r.bind());
    expect(parent.run).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    // That run's own launch (`run_start` from inside a run) has no person at it: the plan
    // stays off, and the owner's fallback key takes it.
    const launched = await r.stub.agentRun(runBinding(r, parent.start),
                                           { agent: "main", input: "brief" });
    expect(await startOf(r.stub, (launched as RunReceipt).run_id))
      .toMatchObject({ credential: "api_key" });
  });

  it("ends a plan's limit at a run served on it after the refusal or in its millisecond, though " +
     "that run waited in its conversation from before it", async () => {
    const r = await gated();
    await claudePlan(r);
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const live = await ownerRun(r.stub, r.bind());
    // Written waiting behind the live run, so its seq is older than the refusal's.
    const waiting = await r.stub.agentSubmit({ ...r.bind(), control: OPEN_RECORD }, {
      message: "and then", client_send_id: "behind", agent_id: "main",
      conversation_id: live.run.conversation_id });
    expect(waiting).toMatchObject({ state: "waiting" });
    // A scheduled run meets the plan's limit, no reset stated.
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                      at: Date.now() / 1000 + 3600 });
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await lanePass(r);
    const limited = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
    expect(limited).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    await r.stub.runEvents(runnerBinding(r, limited), { frames: billing as never,
                                                        end: { exit_code: 1 } });
    // The live run fails on its own; the waiting one takes its turn on the plan and is served.
    await r.stub.runEvents(runnerBinding(r, live.start), { frames: [], end: { exit_code: 1 } });
    await lanePass(r);
    const served = await startOf(r.stub, waiting.run_id);
    expect(served).toMatchObject({ engine: "claude-code", credential: "vendor_login" });
    await r.stub.runEvents(runnerBinding(r, served), { frames: [], end: { exit_code: 0 } });
    // Settled in the refusal's own millisecond, it still counts as after: its seq says nothing.
    await r.sql("UPDATE runs SET settled_at = (SELECT settled_at FROM runs WHERE id = ?) " +
                "WHERE id = ?", limited.run, served.run);
    expect(await scheduled(r)).toMatchObject({ engine: "claude-code",
                                               credential: "vendor_login" });
  });
});

/** A one-shot schedule of `main` fired now, its run's start, its run then served. */
async function scheduled(r: Gated): Promise<SandboxStart> {
  await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                    at: Date.now() / 1000 + 3600 });
  await r.sql("UPDATE run_schedules SET next_at = ? WHERE trigger = 'at'",
              Date.now() / 1000 - 1);
  await lanePass(r);
  const start = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
  await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
  return start;
}

describe("the commands an agent's own definition starts", () => {
  it("tell the owner of its own runs apart from an outside client's, as each is decided",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    await ownerFile(r.stub, r.bind(), `${AGENTS_DIR}/main/hooks.json`, JSON.stringify({
      hooks: { session_start: [{ run: ["./hooks/note.sh"] }] } }));
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, actions: [{ act: "workspace.shell", do: "never" }] } });
    const client = await fullClient(r);
    await r.connect("sk-good");
    await meteredFallback(r.stub, r.bind());
    expect(await clientRun(r, client, "c-1")).toMatchObject({ credential: "api_key" });
    await ownerRun(r.stub, r.bind());
    expect((await told(r, "definition_command_dropped")).map((detail) => detail.split(": ")[0])
      .sort()).toEqual(["main", `main (in ${MUSE.client}'s sandbox)`]);
  });
});

describe("a revoked client's sandbox", () => {
  it("takes every notice of it with the revoke, states and events alike, and leaves the " +
     "owner's own and another client's", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "auto", scopes: [] });
    const client = await fullClient(r);
    // A state of its sandbox, told by its run: no sign-in known there, no key let, it waits.
    const waiting = await clientRun(r, client, "c-0");
    expect(waiting).toMatchObject({ state: "waiting", code: PLACE_WAITING });
    // An event of its sandbox, and notices of the owner's own sandbox, of another client's,
    // and of the client's card, which names no sandbox.
    const other = "b".repeat(64);
    const card = `a held call of ${MUSE.client} was let go to make room`;
    for (const [type, detail] of [
      ["signin_lapsed", `claude-code: sign in again inside ${MUSE.client}'s sandbox`],
      ["sync_unnamed", "Your sandbox: files or folders in it have names that are not UTF-8."],
      ["sync_unnamed", `${other}'s sandbox: files or folders in it have names that are not ` +
                       "UTF-8."],
      ["held_request_evicted", card],
    ] as const) {
      await r.sql("INSERT INTO owner_notices (at, type, detail) VALUES (1, ?, ?)", type, detail);
    }
    const kept = async () => (await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type !== "model_chosen")
      .map(({ type, detail }) => [type, detail.split(":")[0]]).sort();
    expect((await kept()).filter(([type]) => type === PLACE_WAITING))
      .toEqual([[PLACE_WAITING, `main (attended, in ${MUSE.client}'s sandbox)`]]);
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect(await kept()).toEqual([["held_request_evicted", card],
                                  ["sync_unnamed", "Your sandbox"],
                                  ["sync_unnamed", `${other}'s sandbox`]]);
  });
});

describe("the owner's Move to… of one waiting run (place-app.md)", () => {
  it("moves a waiting run onto the owner's key at their word, once, and refuses a move to a " +
     "place that cannot take it, a run that runs and a move of nothing", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "mover", { engine: "auto", scopes: [] });
    // No plan, no computer, no AI app: no move places it, and the key is offered, as its
    // answer says.
    const waiting = await ownerWaits(r.stub, r.bind(), "mover");
    expect(waiting).toMatchObject({ place: null, code: KEY_OFFERED });
    expect(await status(r, waiting)).toMatchObject({ movable: [], key_offer: true });
    const owner = { ...r.session(), control: OPEN_RECORD };
    expect((await failure(() => r.stub.runMove(owner, { run_id: waiting.run_id }))).code)
      .toBe("invalid");
    // A move to a place that cannot take it is refused, saying why, and the run waits on as
    // it waited: no computer is on; the sandbox has no plan; a place its name may not use,
    // even with the key.
    const refused = async (move: { place: string; key?: boolean }) =>
      (await failure(() => r.stub.runMove(owner, { run_id: waiting.run_id, ...move }))).code;
    expect(await refused({ place: "device" })).toBe("run_not_movable");
    expect(await refused({ place: "sandbox" })).toBe("run_not_movable");
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, agents: { mover: { places: ["device"] } } }));
    expect(await refused({ place: "sandbox", key: true })).toBe("run_not_movable");
    // Its settings back, the lane's turn finds the key's offer again.
    await ownerPlaces(r.stub, r.bind(), () => ({}));
    await lanePass(r);
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: KEY_OFFERED,
                                                     key_offer: true });
    // This run on the key: placed and started now, on the key the owner connected, and no
    // longer movable.
    expect(await r.stub.runMove(owner, { run_id: waiting.run_id, key: true }))
      .toMatchObject({ run_id: waiting.run_id, credential: "api_key", place: "sandbox",
                       movable: [], key_offer: false });
    const start = await startOf(r.stub, waiting.run_id);
    expect(start).toMatchObject({ credential: "api_key" });
    expect(await status(r, waiting)).toMatchObject({ state: "running" });
    // A run that runs stays where it was placed.
    expect((await failure(() => r.stub.runMove(owner, { run_id: waiting.run_id,
                                                        key: true }))).code)
      .toBe("run_not_movable");
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    // The move changed no rule: the agent's next run waits for the owner's word again.
    expect(await ownerWaits(r.stub, r.bind(), "mover")).toMatchObject({ code: KEY_OFFERED });
    expect((await recorder(r.stub)).starts.filter((one) => one.credential === "api_key")
      .map((one) => one.run)).toEqual([waiting.run_id]);
  });

  it("moves a canary owner's run onto its offered key at the platform's word alone " +
     "(canary.move), as the owner's own move does, and not while the owner is suspended",
     async () => {
    const r = await gated();
    await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "mover", { engine: "auto", scopes: [] });
    const waiting = await ownerWaits(r.stub, r.bind(), "mover");
    expect(waiting).toMatchObject({ code: KEY_OFFERED });
    const platform: Binding = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    const move = (binding: Binding) => r.stub.probeRunMove(binding, { run_id: waiting.run_id });
    // The platform's line alone: never the owner's account, nor its session.
    for (const binding of [r.bind(), { ...r.session(), control: OPEN_RECORD }]) {
      expect((await failure(() => move(binding))).code).toBe("refused");
    }
    // Held to the owner's admission, as the owner's own move is.
    await r.stub.admissionSet(platform, { reason: "abuse", suspended: true });
    expect((await failure(() => move(platform))).code).toBe("owner_suspended");
    await r.stub.admissionSet(platform, { reason: "abuse", suspended: false });
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: KEY_OFFERED });
    // This run, on the owner's key: placed and started now; no rule changed.
    expect(await move(platform)).toEqual({ run_id: waiting.run_id, state: "running",
                                           place: "sandbox" });
    expect(await startOf(r.stub, waiting.run_id)).toMatchObject({ credential: "api_key" });
    expect((await failure(() => move(platform))).code).toBe("run_not_movable");
    expect(await ownerWaits(r.stub, r.bind(), "mover")).toMatchObject({ code: KEY_OFFERED });
  });

  it("refuses the platform's move (canary.move) of a canary owner's run that waits for " +
     "anything but the key it offered, which only its owner moves", async () => {
    const r = await gated();
    await r.connect("sk-good");
    // Pinned to a plan that cannot run it: the run waits for a place, no key offered.
    await claudeSignin(r, await claudePlan(r), false);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, sources: { pinned: { source: "claude-code" } } }));
    await defineAgent(r.stub, r.bind(), "pinned", { engine: "auto", scopes: [] });
    const waiting = await ownerWaits(r.stub, r.bind(), "pinned");
    expect(waiting).toMatchObject({ code: PLACE_WAITING });
    const platform: Binding = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    expect((await failure(() => r.stub.probeRunMove(platform, { run_id: waiting.run_id })))
      .code).toBe("run_not_movable");
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: PLACE_WAITING });
    expect((await recorder(r.stub)).starts.map((one) => one.run)).not.toContain(waiting.run_id);
  });

  it("refuses the platform's move in its admission when the run's wait changed after the door " +
     "read it: a key offer become a pinned plan's wait is the owner's to move", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await claudeSignin(r, await claudePlan(r), false);
    await defineAgent(r.stub, r.bind(), "mover", { engine: "auto", scopes: [] });
    // Past an inline file, so the move's read of the agent reaches the files plane.
    await ownerFile(r.stub, r.bind(), "/workspace/agents/mover/agent.json",
                    JSON.stringify({ engine: "auto", scopes: [] }) + " ".repeat(INLINE_BYTES));
    const waiting = await ownerWaits(r.stub, r.bind(), "mover");
    await drainDue(r.stub);
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: KEY_OFFERED });
    // The door reads the key's offer; its agent's read is held while the owner pins the agent
    // to their lapsed plan and the lane's turn writes the run waiting for it.
    const files = gateFor(env.FILES_GATE, await spaceOf(r.stub));
    await files.arm("getChunks", { hold: "before" });
    const platform: Binding = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    const move = failure(() => r.stub.probeRunMove(platform, { run_id: waiting.run_id }));
    await files.held("getChunks");
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, sources: { mover: { source: "claude-code" } } }));
    await lanePass(r);
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: PLACE_WAITING });
    await files.release("getChunks");
    expect((await move).code).toBe("run_not_movable");
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", code: PLACE_WAITING });
    expect((await recorder(r.stub)).starts.map((one) => one.run)).not.toContain(waiting.run_id);
  });

  it("fails a read whose agent's definition is refused for the moment, and lists no move for a " +
     "run whose definition no longer reads", async () => {
    const r = await gated();
    await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "mover", { engine: "auto", scopes: [] });
    // Past an inline file, so each read of it reaches the files plane.
    await ownerFile(r.stub, r.bind(), "/workspace/agents/mover/agent.json",
                    JSON.stringify({ engine: "auto", scopes: [] }) + " ".repeat(INLINE_BYTES));
    const waiting = await ownerWaits(r.stub, r.bind(), "mover");
    await drainDue(r.stub);
    expect(await status(r, waiting)).toMatchObject({ movable: [], key_offer: true });
    // Its read refused for the moment: the answer fails as the files plane did, for the client
    // to make again, never an answer with no moves.
    const files = gateFor(env.FILES_GATE, await spaceOf(r.stub));
    await files.arm("getChunks", { refuse: { code: "unavailable", message: "held" } });
    expect((await failure(() => status(r, waiting))).code).toBe("unavailable");
    expect(await status(r, waiting)).toMatchObject({ movable: [], key_offer: true });
    // Refused for good: no move places it, and the answer says so.
    await files.arm("getChunks", { refuse: { code: "invalid", message: "unread" } });
    expect(await status(r, waiting)).toMatchObject({ state: "waiting", movable: [],
                                                     key_offer: false });
  });

  it("offers no key to an agent pinned to a plan, and the owner's one-run move onto their key " +
     "still runs that run on it", async () => {
    const r = await gated();
    await r.connect("sk-good");
    // The owner's Claude plan, signed in once and lapsed since: the pin's plan cannot run it.
    await claudeSignin(r, await claudePlan(r), false);
    await ownerPlaces(r.stub, r.bind(), (places) => ({
      ...places, sources: { pinned: { source: "claude-code" } } }));
    await defineAgent(r.stub, r.bind(), "pinned", { engine: "auto", scopes: [] });
    const waiting = await ownerWaits(r.stub, r.bind(), "pinned");
    expect(waiting).toMatchObject({ code: PLACE_WAITING });
    expect(await status(r, waiting)).toMatchObject({ movable: [], key_offer: false });
    // ADR-040 decision 2: that run, once, the owner's own choice in their session.
    expect(await r.stub.runMove({ ...r.session(), control: OPEN_RECORD },
                                { run_id: waiting.run_id, key: true }))
      .toMatchObject({ run_id: waiting.run_id, credential: "api_key", place: "sandbox" });
  });
});
