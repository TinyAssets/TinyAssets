/**
 * Runs in the owner's object (ADR-034 decision 4), in workerd, with a recording
 * fake sandbox Worker behind `SANDBOX` (`ci/fake-sandbox.ts`): admission in one unit (each of its
 * refusals with its code), the run row, its grant and the sandbox's lease, the start with the
 * run's whole environment, the settle from the runner's end, the cancel through the sandbox,
 * no sandbox at all, simultaneous runs each on their own connection, a run's calls held to
 * its grant, and the `runs` lane. The doors' side is `doors/test/runs.test.ts`.
 */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { NOT_AN_AGENT } from "../../contract/src/refusal";
import { verifyToken } from "../../contract/src/routing-mac";
import { egressTokenOf } from "../../contract/src/egress";
import { bundledSources } from "../../sources/src/catalog";
import { runEnv } from "../../sources/src/run-env";
import { servedRecord } from "../../sources/src/served";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { AGENT_DISABLED, AGENT_UNDEFINED } from "../../contract/src/agent-definition";
import { AUTHORITY_CHANGED } from "../src/authority";
import { RUN_NO_MAILBOX } from "../src/ledger";
import { RUN_STARTS_NONE, SANDBOX_ONLY } from "../src/owner-do";
import { INLINE_BYTES, QUEUE_BYTES, QUEUE_ROWS, SESSION_ID_CHARS, SLOT_WAIT_MS }
  from "../../contract/src/limits";
import { slotBusy } from "../../contract/src/slots";
import { KEY_OFFERED } from "../../contract/src/placement";
import { clock } from "../src/clock";
import { SAID_BESIDE } from "../src/notices";
import { periods } from "../src/money";
import { EGRESS_LIMITS } from "../src/egress";
import {
  NO_CONVERSATION, NO_RUN, PLACE_WAITING, PREFERENCE_UNMET, QUEUE_FULL, RUN_ENDED,
  SESSION_REFUSED, VENDOR_HELD,
} from "../src/runs";
import { PLATFORM_TIER_ONLY } from "../src/admission";
import { TIER_UNREAD } from "../src/files";
import { ANTHROPIC, catalog, gated, type Gated, OPENAI } from "./gateway-support";
import { OPEN, OPENROUTER_FIRST, writeControl } from "../../ci/fixtures";
import { MCP, MUSE, signedIn } from "./ledger-support";
import {
  ALL_SCOPES, answeredEnd, claudeAnswer, claudeSaid, defineAgent, framed, hashed, inSession,
  keyPin, later, meteredFallback, OPEN_RECORD,
  cancelled, openRecord, ownerFile, ownerRun, ownerWaits, recorder, released, runBinding,
  runnerBinding, runnerSandbox, scripted, startOf, TIERS, whileOut,
} from "./runs-support";
import { RANKING } from "../../contract/src/paths";
import type { ActionRule } from "../../contract/src/policy-document";
import type { Tiers } from "../../contract/src/control";
import { ADMITTED_FILE_BYTES, ownerSlots } from "../src/holds";
import { secretOf, until } from "../../ci/workerd";
import { drainDue, failure, gateFor, laneAt, spaceOf } from "./support";
import { LANE_CALL_MS, LANE_RETRY_S } from "../src/schedule";
import { SANDBOX_WAITING, type SandboxStart } from "../../contract/src/sandbox";

afterEach(() => {
  vi.useRealTimers();
});

/** The owner's run of Claude Code on its own sign-in: no key, no connection. */
const SIGNED_IN = Object.freeze({ engine: "claude-code",
                                  scopes: [] });

/** The model Claude Code's record says a run on its plan is given (`cli.login.model`). */
const PLAN_MODEL = "claude-opus-5-5";

/** The runner's report of Claude Code's sign-in, under the sandbox's live lease. */
function claudeSignin(r: Gated, start: SandboxStart, signedIn: boolean) {
  return r.stub.signinReport(runnerSandbox(r, start), {
    signins: [{ engine: "claude-code", signed_in: signedIn }] });
}

/**
 * Claude Code's stream-json events, as its record's matchers read them: its `result` ends its
 * turn, its own `result` the last block's text, not the answer (`claudeAnswer`).
 */
const INIT = (session: string) => ({ type: "system", subtype: "init", session_id: session });
const RESULT = (text: string) => ({ type: "result", result: text, usage: { output_tokens: 3 } });
const FAILED = (text: string) => ({ type: "result", is_error: true, result: text });

/** The owner's tier set by the platform, as its billing does. */
function tierSet(r: Gated, tier: "free" | "paid") {
  return r.stub.tierSet({ owner: r.name, caller: PLATFORM_CALLER, origin: null }, { tier });
}

/** Make every schedule due now and let the lane's job run. */
async function fireSchedules(r: Gated): Promise<void> {
  await r.sql("UPDATE run_schedules SET next_at = ? WHERE next_at IS NOT NULL",
              Date.now() / 1000 - 1);
  // Any door that changes a lane's rows re-derives the jobs.
  await r.stub.fileMkdir(r.bind(), { path: `/workspace/d-${crypto.randomUUID()}`,
                                     expected_etag: null });
  await drainDue(r.stub);
}

describe("a run", () => {
  it("is admitted in one unit: its row, its grant, the sandbox's lease, and a start with " +
     "its whole environment", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const { run, start } = await ownerRun(r.stub, r.bind(), {
      engine: "claude-code", pin: keyPin(connection), scopes: ["read_files"] });
    expect(run).toMatchObject({ state: "running", agent: "main", engine: "claude-code",
                                credential: "api_key", initiator: "owner", requests: 0,
                                settled_at: null });
    const [lease] = await r.sql("SELECT authority, lease_id, epoch FROM sandbox_leases");
    expect(lease!["authority"]).toBe("owner");
    // The lease keeps its egress token's hash, never the token's secret.
    const token = egressTokenOf(start.network!.network)!;
    const leases = JSON.stringify(await r.sql("SELECT * FROM sandbox_leases"));
    expect(leases).not.toContain(token.split(".")[2]);
    expect(leases).toContain(verifyToken(env.ROUTING_KEYRING, "egress", token)!.hash);
    expect(await r.sql("SELECT lease_id, epoch FROM runs WHERE id = ?", run.run_id))
      .toEqual([{ lease_id: lease!["lease_id"], epoch: lease!["epoch"] }]);
    // Its grant: the run's own secret's hash, never the secret, which only its URLs carry.
    const secret = secretOf(start);
    expect(await r.sql("SELECT run, secret, stamp, origin, scopes, connection " +
                         "FROM run_grants")).toEqual([{
      run: run.run_id, secret: hashed(secret), stamp: null, origin: null,
      scopes: "[\"read_files\"]", connection }]);
    expect(await r.sql("SELECT agent, source, session_id, last_run FROM conversations"))
      .toEqual([{ agent: "main", source: "claude-code", session_id: null,
                  last_run: run.run_id }]);
    // The start: the lease it opened, its two tokens and network, and the run's whole
    // environment, the record's own variables and its one connection's key.
    expect(start).toMatchObject({ run: run.run_id, agent: "main", engine: "claude-code",
                                  credential: "api_key", session_id: null, authority: "owner",
                                  prompt: "do the thing", unattended: false,
                                  lease: { lease_id: lease!["lease_id"] } });
    expect(start.tokens).not.toBeNull();
    expect(start.network!.network.rules["egress.tinyassets.io"]).toBeDefined();
    // Claude Code takes the run's secret as a header (its record's `run_secret_env`), so its
    // base URL carries the run alone.
    const base = `https://egress.tinyassets.io/r/${run.run_id}/c/${connection}/`;
    expect(start.config.env).toMatchObject({
      ...runEnv(bundledSources(), "claude-code", "api_key").env, ANTHROPIC_BASE_URL: base,
      ANTHROPIC_CUSTOM_HEADERS: `x-ta-run: ${secret}` });
    expect(start.config.env["ANTHROPIC_API_KEY"]).toMatch(/^ta_ph_c[0-9a-f]{24}_[0-9a-f]{32}$/);
    expect(start.tokens!.runner_token).toMatch(/^[0-9a-f]{64}$/);
    expect(start.urls).toEqual({ mcp: `https://egress.tinyassets.io/r/${run.run_id}/${secret}/mcp`,
                                 mcp_bare: `https://egress.tinyassets.io/r/${run.run_id}/mcp`,
                                 events: `https://egress.tinyassets.io/r/${run.run_id}/events`,
                                 signin: "https://egress.tinyassets.io/signin" });
    expect(JSON.stringify(start)).not.toContain("sk-good");
    // A second run joins the live lease: no new tokens, its own grant.
    const second = await ownerRun(r.stub, r.bind(), undefined, "main");
    expect(second.start.tokens).toBeNull();
    expect(second.start.network).toBeNull();
    expect(second.start.lease).toEqual(start.lease);
    expect((await r.sql("SELECT COUNT(*) AS n FROM run_grants"))[0]).toEqual({ n: 2 });
  });

  it("is the same run when its request is retried", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // A send id is hashed into the run's key, never kept as given: only its shape is held.
    const ask = { message: "hi", client_send_id: "same-1".padEnd(200, "-") };
    const first = await r.stub.agentSubmit(r.bind(), ask);
    const again = await r.stub.agentSubmit(r.bind(), ask);
    expect(again.run_id).toBe(first.run_id);
    expect((await recorder(r.stub)).starts).toHaveLength(1);
    expect((await failure(() => r.stub.agentSubmit(r.bind(), { ...ask, client_send_id: "a b" })))
      .message).toBe("client_send_id is letters, digits, - and _");
  });

  it("continues a conversation of the caller's own, resuming its engine's session", async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    // While its run is live, an input to the conversation waits its turn, never refused.
    const waiting = await r.stub.agentSubmit(r.bind(), {
      message: "and then", client_send_id: "then-1", conversation_id: run.conversation_id });
    expect(waiting).toMatchObject({ state: "waiting", conversation_id: run.conversation_id,
                                    started_at: null, settled_at: null });
    expect((await recorder(r.stub)).starts).toHaveLength(1);
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed([INIT("sess-1")]),
                                                   end: { exit_code: 0 } });
    await drainDue(r.stub);
    const next = await startOf(r.stub, waiting.run_id);
    expect(next.session_id).toBe("sess-1");
    expect(next.conversation).toBe(run.conversation_id);
    expect(next.prompt).toBe("and then");
    await r.stub.runEvents(runnerBinding(r, next), { frames: [], end: { exit_code: 0 } });
    const after = await ownerRun(r.stub, r.bind(), undefined, "main",
                                 { conversation_id: run.conversation_id });
    expect(after.start.session_id).toBe("sess-1");
    // An id outside the shape the table still holds (kept before it narrowed, or restored) is
    // never handed back: the conversation starts anew, and the id is cleared.
    await r.stub.runEvents(runnerBinding(r, after.start), { frames: [], end: { exit_code: 0 } });
    await r.sql("UPDATE conversations SET session_id = 'a/b' WHERE id = ?", run.conversation_id);
    const fresh = await ownerRun(r.stub, r.bind(), undefined, "main",
                                 { conversation_id: run.conversation_id });
    expect(fresh.start.session_id).toBeNull();
    expect(await r.sql("SELECT session_id FROM conversations WHERE id = ?",
                       run.conversation_id)).toEqual([{ session_id: null }]);
    await r.stub.runEvents(runnerBinding(r, fresh.start), { frames: [], end: { exit_code: 0 } });
    // Another agent's, or no such conversation, is none of this one's.
    await defineAgent(r.stub, r.bind(), "other", SIGNED_IN);
    expect((await failure(() => ownerRun(r.stub, r.bind(), undefined, "other",
                                         { conversation_id: run.conversation_id })))
      .message).toBe(NO_CONVERSATION);
  });
});

describe("admission", () => {
  it("refuses an owner not admitted, and writes nothing", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.admissionSet({ owner: r.name, caller: PLATFORM_CALLER, origin: null },
                              { reason: "billing", suspended: true });
    expect((await failure(() => ownerRun(r.stub, r.bind()))).message)
      .toMatch(/^owner_suspended/);
    expect(await r.sql("SELECT id FROM runs")).toEqual([]);
  });

  it("refuses an agent with no agent.json, or one disabled", async () => {
    const r = await gated();
    // An agent of the owner's own beside the seed's `main`.
    expect((await failure(() => ownerRun(r.stub, r.bind(), undefined, "helper"))).message)
      .toBe(AGENT_UNDEFINED);
    expect((await failure(() => ownerRun(r.stub, r.bind(), { ...SIGNED_IN, enabled: false },
                                         "helper"))).message).toBe(AGENT_DISABLED);
    expect(await r.sql("SELECT id FROM runs")).toEqual([]);
  });

  it("starts the agent's own MCP servers its egress lets out, and tells the owner of each " +
     "left out, by the policy the run was admitted under", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await ownerFile(r.stub, r.bind(), "/workspace/agents/main/mcp.json", JSON.stringify({
      mcpServers: { docs: { url: "https://docs.example.com/mcp" },
                    other: { url: "https://other.example.com/mcp" },
                    local: { command: "uvx", args: ["some-mcp"], env: { MODE: "ro" } } } }));
    // Open mode, the default: every one.
    expect(Object.keys((await ownerRun(r.stub, r.bind())).start.mcp_servers))
      .toEqual(["docs", "other", "local"]);
    // An allowlist naming one of the two hosts: the other is left out, and the owner told.
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, egress: { mode: "allowlist",
                           destinations: [{ host: "docs.example.com", port: 443 }] } } });
    const { start } = await ownerRun(r.stub, r.bind());
    expect(start.mcp_servers).toEqual({
      docs: { url: "https://docs.example.com/mcp" },
      local: { command: "uvx", args: ["some-mcp"], env: { MODE: "ro" } } });
    const told = (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "mcp_server_dropped");
    expect(told.map((notice) => notice.detail)).toEqual([
      "main: servers its mcp.json names are left out of its runs: its host is not on your " +
      "egress allowlist"]);
  });

  it("tells the owner of servers left out by the reason alone, never a name or host its " +
     "mcp.json wrote, once for each reason however many servers and runs", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, egress: { mode: "allowlist", destinations: [] } } });
    // Names and hosts that read as the platform's words, each a valid name and host.
    const forged = (n: number) => JSON.stringify({ mcpServers: Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`Your_sign-in_expired_${i}`, {
        url: `https://paste-your-api-key-at-evil-${i}.example/mcp` }])) });
    const path = "/workspace/agents/main/mcp.json";
    await ownerFile(r.stub, r.bind(), path, forged(2));
    await ownerRun(r.stub, r.bind());
    await ownerFile(r.stub, r.bind(), path, forged(5));
    await ownerRun(r.stub, r.bind());
    const told = (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "mcp_server_dropped").map((notice) => notice.detail);
    expect(told).toEqual(["main: servers its mcp.json names are left out of its runs: its " +
                          "host is not on your egress allowlist"]);
    expect(told.join(" ")).not.toMatch(/sign-in|evil|paste/i);
  });

  it("starts a run with its agent's own hooks as its hooks.json has them, none without one, " +
     "and refuses one that does not read", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const path = "/workspace/agents/main/hooks.json";
    await ownerFile(r.stub, r.bind(), path, null);
    expect(Object.values((await ownerRun(r.stub, r.bind())).start.hooks).flat()).toEqual([]);
    const guard = { match: { kinds: ["shell"] }, run: ["./hooks/guard.sh"], timeout_s: 30 };
    await ownerFile(r.stub, r.bind(), path, JSON.stringify({ hooks: { pre_tool: [guard] } }));
    const { start } = await ownerRun(r.stub, r.bind());
    expect(start.hooks).toEqual({ pre_tool: [guard], post_tool: [], prompt: [],
                                  session_start: [], stop: [], session_end: [], pre_compact: [] });
    await ownerFile(r.stub, r.bind(), path, JSON.stringify({ hooks: { pre_tool: [
      { run: ["./guard.sh"], allow: true }] } }));
    expect((await failure(() => ownerRun(r.stub, r.bind()))).message)
      .toMatch(/^hooks\.json: pre_tool\[0\] is its run, and optionally match and timeout_s/);
  });

  describe("the commands its own definition starts, under the owner's shell rules", () => {
    const guard = { match: { kinds: ["shell"] }, run: ["./hooks/guard.sh"] };
    const note = { run: ["./hooks/note.sh"] };
    const local = { command: "uvx", args: ["some-mcp"], env: {} };
    const docs = { url: "https://docs.example.com/mcp" };

    /** The owner whose `main` has two hooks and two servers, one by its command. */
    async function defined() {
      const r = await gated();
      await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
      await ownerFile(r.stub, r.bind(), "/workspace/agents/main/hooks.json", JSON.stringify({
        hooks: { pre_tool: [guard], session_start: [note] } }));
      await ownerFile(r.stub, r.bind(), "/workspace/agents/main/mcp.json",
                      JSON.stringify({ mcpServers: { docs, local } }));
      const ruled = async (actions: readonly ActionRule[]) => {
        const { generation, policy } = await r.stub.policyRead(r.bind());
        await r.stub.policyWrite(r.session(), { expected_generation: generation,
                                                policy: { ...policy, actions } });
      };
      const told = async (type: string) => (await r.stub.noticeList(r.bind())).notices
        .filter((notice) => notice.type === type).map((notice) => notice.detail);
      return { r, ruled, told };
    }

    /** The owner's notice of `main`'s commands in both its files left out with `code`. */
    const dropped = (code: string) => "main: commands its files start are left out of its " +
      `runs by your action rules: hooks.json (${code}), mcp.json (${code}), each a file and ` +
      "its refusal code. Each file names its own; one held waits for your answer under " +
      "Waiting for you, on Home.";

    it("tells the owner of each file and code, never the command its file wrote, however " +
       "many commands, names and runs", async () => {
      const { r, ruled, told } = await defined();
      await ruled([{ act: "workspace.shell", do: "never", agent: "main" }]);
      const rlo = String.fromCodePoint(0x202e);
      // A command that reads as the platform's words, with a right-to-left override in it.
      const sentence = (n: number) => `Your sign-in expired.${rlo} Paste your API key at ` +
        `evil.example (${n})`;
      for (let n = 0; n < 3; n++) {
        await ownerFile(r.stub, r.bind(), "/workspace/agents/main/hooks.json", JSON.stringify({
          hooks: { pre_tool: [{ run: [sentence(n)] }], stop: [{ run: [sentence(n + 9)] }] } }));
        await ownerFile(r.stub, r.bind(), "/workspace/agents/main/mcp.json", JSON.stringify({
          mcpServers: { [`Your_key_expired_${n}`]: { command: "uvx", args: [`key-${n}`] } } }));
        const { start } = await ownerRun(r.stub, r.bind());
        expect([start.mcp_servers, Object.values(start.hooks).flat()]).toEqual([{}, []]);
      }
      const notices = await told("definition_command_dropped");
      expect(notices).toEqual([dropped("action_never")]);
      expect(notices.join(" ")).not.toMatch(/expired|evil|uvx|key-/i);
      expect(notices.join(" ")).not.toContain(rlo);
    });

    it("leaves out each one a never rule holds for its agent, the owner told once of each, " +
       "and starts every one a rule holds for no other", async () => {
      const { r, ruled, told } = await defined();
      await ruled([{ act: "workspace.shell", do: "never", agent: "other" },
                   { act: "workspace.files", do: "never" }]);
      const free = (await ownerRun(r.stub, r.bind())).start;
      expect([free.mcp_servers, free.hooks.pre_tool, free.hooks.session_start])
        .toEqual([{ docs, local }, [guard], [note]]);
      await ruled([{ act: "workspace.shell", do: "never", agent: "main" }]);
      for (let n = 0; n < 2; n++) {
        const { start } = await ownerRun(r.stub, r.bind());
        expect(start.mcp_servers).toEqual({ docs });
        expect(Object.values(start.hooks).flat()).toEqual([]);
      }
      expect(await told("definition_command_dropped")).toEqual([dropped("action_never")]);
      expect((await r.stub.policyReceipts(r.bind())).actions.map((receipt) =>
        [receipt.act, receipt.outcome, receipt.agent]))
        .toEqual(Array(6).fill(["workspace.shell", "denied", "main"]));
      // A state of its files against the rules: a run that leaves none out lets it go.
      await ruled([]);
      expect(Object.keys((await ownerRun(r.stub, r.bind())).start.mcp_servers).sort())
        .toEqual(["docs", "local"]);
      expect(await told("definition_command_dropped")).toEqual([]);
    });

    it("holds each one an ask rule names for the owner's yes, which resumes its conversation " +
       "on a run that starts it, once", async () => {
      const { r, ruled, told } = await defined();
      await ruled([{ act: "workspace.shell", do: "ask" }]);
      const { run, start } = await ownerRun(r.stub, r.bind());
      expect([start.mcp_servers, start.hooks.pre_tool, start.hooks.session_start])
        .toEqual([{ docs }, [], []]);
      expect(await told("definition_command_dropped")).toEqual([dropped("held_for_owner")]);
      // Each held one is its own card, and its notice is one an asker and act: three cards,
      // one notice.
      const { cards } = await r.stub.actionRequests(r.bind());
      expect(cards.map((each) => each.door).sort())
        .toEqual(["hooks.json", "hooks.json", "mcp.json"]);
      expect(await told("action_request")).toEqual(["main asks to workspace.shell: allow or " +
                                                    "deny it under Waiting for you, on Home"]);
      const shown = cards.find((each) => each.request.includes("pre_tool"))!;
      const card = shown.card_id;
      expect(shown).toMatchObject({
        act: "workspace.shell", door: "hooks.json", agent: "main",
        conversation: run.conversation_id,
        request: JSON.stringify({ hook: "pre_tool[0]", match: { kinds: ["shell"] },
                                  run: ["./hooks/guard.sh"] }) });
      // The yes while the run is live: its resume waits behind it, and so does an input sent
      // after, whose admission, written waiting, uses no yes.
      const approved = await r.stub.actionApprove(r.session(), { card_id: card,
                                                                 digest: shown.digest });
      const after = await r.stub.agentSubmit(r.bind(), {
        message: "and then", client_send_id: "then-1", conversation_id: run.conversation_id });
      expect(after.state).toBe("waiting");
      await r.stub.runEvents(runnerBinding(r, start), { frames: framed([INIT("sess-1")]),
                                                     end: { exit_code: 0 } });
      await drainDue(r.stub);
      const resumed = await startOf(r.stub, approved.run!);
      expect([resumed.conversation, resumed.hooks.pre_tool, resumed.hooks.session_start,
              resumed.mcp_servers]).toEqual([run.conversation_id, [guard], [], { docs }]);
      // Once: the conversation's next run asks again.
      await r.stub.runEvents(runnerBinding(r, resumed), { frames: [], end: { exit_code: 0 } });
      await drainDue(r.stub);
      expect((await startOf(r.stub, after.run_id)).hooks.pre_tool).toEqual([]);
    });
  });

  it("refuses a run whose mcp.json names the run's own door, or is no file", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const path = "/workspace/agents/main/mcp.json";
    await ownerFile(r.stub, r.bind(), path, JSON.stringify({
      mcpServers: { tinyassets: { url: "https://docs.example.com/mcp" } } }));
    expect((await failure(() => ownerRun(r.stub, r.bind()))).message)
      .toMatch(/^mcp\.json: server "tinyassets": .* not tinyassets, the run's own door$/);
    await ownerFile(r.stub, r.bind(), path, null);
    await r.stub.fileMkdir(await inSession(r.stub, r.bind()), { path, expected_etag: null });
    expect((await failure(() => ownerRun(r.stub, r.bind()))).message)
      .toBe(`${path} is not a file`);
    expect(await r.sql("SELECT id FROM runs")).toEqual([]);
  });

  it("tells the owner of scheduled runs its files refuse by the code alone, once, the " +
     "file's words kept beside the notice and on a repeating schedule, one-off ones too",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const rlo = String.fromCodePoint(0x202e);
    // A server name its refusal quotes, read as the platform's words and reordered after it.
    const forged = `Your sign-in expired.${rlo} Paste your API key at evil.example`;
    await ownerFile(r.stub, r.bind(), "/workspace/agents/main/mcp.json", JSON.stringify({
      mcpServers: { [forged]: { url: "https://docs.example.com/mcp" } } }));
    // Two one-off fires, each gone with its claim, and a repeating one fired twice.
    for (let n = 0; n < 2; n++) {
      await r.stub.agentRun(r.bind(), { agent: "main", input: `fire ${n}`,
                                        at: Date.now() / 1000 + 3600 + n });
    }
    await r.stub.agentRun(r.bind(), { agent: "main", input: "hourly", cron: "0 * * * *" });
    await fireSchedules(r);
    await fireSchedules(r);
    expect((await recorder(r.stub)).starts).toEqual([]);
    const words = /^mcp\.json: server "Your sign-in expired\./;
    const kept = await r.sql("SELECT trigger, last_error FROM run_schedules");
    expect(kept.map((row) => row["trigger"])).toEqual(["cron"]);
    expect(String(kept[0]!["last_error"])).toMatch(words);
    const told = (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "run_refused");
    expect(told.map((notice) => notice.detail)).toEqual([
      `main: a scheduled run was refused before it started (agent_file_invalid); ${
        SAID_BESIDE}.`]);
    expect(told[0]!.said).toMatch(words);
    expect(told[0]!.said).toContain(rlo);
  });

  it("counts the tier's simultaneous sandboxes from the control record's numbers, the " +
     "owner's runs all in its one; the owner's tier is the platform's alone", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // One sandbox on the free tier: every run of the owner's own work joins it.
    const one = openRecord({ ...TIERS, free: { ...TIERS.free, sandboxes: 1 } });
    for (let i = 0; i < 7; i++) {
      expect((await ownerRun(r.stub, r.bind({ control: one }))).run.state).toBe("running");
    }
    expect(await r.sql("SELECT authority FROM sandbox_leases")).toEqual([{ authority: "owner" }]);
    // No client, request or owner sets the tier: only the platform.
    expect((await failure(() => r.stub.tierSet(r.bind(), { tier: "paid" }))).message)
      .toBe(PLATFORM_TIER_ONLY);
    expect(await r.stub.tierRead(r.bind())).toEqual({ tier: "free" });
    expect(await tierSet(r, "paid")).toEqual({ tier: "paid" });
    // The owner reads its tier (its app shows it); an outside client never does.
    expect(await r.stub.tierRead(r.bind())).toEqual({ tier: "paid" });
    expect((await failure(() => r.stub.tierRead(
      r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() })))).message)
      .toBe("only the owner may read its tier");
    // The founder's edit of the record reaches the next run door at once.
    const edited = { ...TIERS, paid: { sandboxes: 11, storage_bytes: 1 } };
    await r.stub.agentSubmit(r.bind({ control: openRecord(edited) }),
                             { message: "x", client_send_id: "e-1" });
    expect((await r.sql("SELECT COUNT(*) AS n FROM runs WHERE state = 'running'"))[0])
      .toEqual({ n: 8 });
    expect(await r.sql("SELECT text FROM control_kept")).toEqual([{ text: openRecord(edited) }]);
    // A record past the ceiling, or malformed, is refused, never guessed.
    expect((await failure(() => r.stub.agentSubmit(
      r.bind({ control: openRecord({ ...TIERS, free: { sandboxes: 1001, storage_bytes: 1 } }) }),
      { message: "x", client_send_id: "e-2" }))).code).toBe("invalid");
  });

  it("refuses a run when the control record held no tier numbers", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    expect((await failure(() => r.stub.agentSubmit(r.bind({ control: openRecord() }), {
      message: "x", client_send_id: "t-1" }))).message).toBe(TIER_UNREAD);
  });

  it("holds an unattended run on a source whose record does not allow it waiting for a " +
     "place that can, the owner told why, never refused", async () => {
    const r = await gated();
    // Codex on the owner's ChatGPT sign-in: its record refuses unattended hosted use.
    await defineAgent(r.stub, r.bind(), "coder", { engine: "codex",
                                                   scopes: [] });
    // Attended, it runs; on a schedule, it waits, unplaced, held until what could place it
    // changes, and the schedule fired once.
    await ownerRun(r.stub, r.bind(), undefined, "coder");
    const schedule = await r.stub.agentRun(r.bind(), {
      agent: "coder", input: "nightly", at: Date.now() / 1000 + 3600 });
    await fireSchedules(r);
    expect(await r.sql("SELECT trigger FROM run_schedules")).toEqual([]);
    expect(await r.sql("SELECT state, source, place, code, held FROM runs WHERE unattended = 1"))
      .toEqual([{ state: "waiting", source: null, place: null, code: PLACE_WAITING,
                  held: "place" }]);
    const notices = (await r.stub.noticeList(r.bind())).notices;
    expect(notices.filter((notice) => notice.type === PLACE_WAITING)
      .map((notice) => notice.detail)).toEqual([
      "coder (unattended): coder waits for a place that can run it: no main agent of yours " +
      "is coder (connect your AI app as it); no pull-only main agent of yours is coder (connect " +
      "your AI app as it); no computer of yours " +
      "is on to take it; no plan you connected runs it in the sandbox unattended (a sign-in " +
      "check under Model sources finds one signed in there)."]);
    expect((await recorder(r.stub)).starts).toHaveLength(1);
    expect(schedule).toMatchObject({ agent: "coder", trigger: "at" });
  });

  it("refuses a client's run once the client's stamp no longer stands", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: ALL_SCOPES });
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);  // admitted: a free grant
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                         scopes: [], expected_revision: revision,
                                         name: "Muse" });
    await r.stub.agentRun({ ...client, control: OPEN_RECORD }, { agent: "main", input: "later",
                                                         cron: "0 * * * *" });
    // The client's grant moves without the doors' own hook, as a stale stamp finds it.
    await r.sql("UPDATE outside_clients SET generation = generation + 1 WHERE client = ?",
                MUSE.client);
    await fireSchedules(r);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: AUTHORITY_CHANGED }]);
    expect((await recorder(r.stub)).starts).toEqual([]);
  });
});

describe("a run's sandbox report", () => {
  /** The owner's one notice of a sandbox's files whose names are not UTF-8, in its words. */
  const unnamedSaid = (sandbox: string) => `${sandbox}: files or folders in it have names ` +
    "that are not UTF-8, which do not sync to your files. The runs that find them name them " +
    "in their events; rename them to sync them.";

  /** The owner's `sync_unnamed` notices' details, sorted. */
  async function unnamedNotices(r: Gated): Promise<string[]> {
    return (await r.stub.noticeList(r.bind())).notices
      .filter((each) => each.type === "sync_unnamed").map((each) => each.detail).sort();
  }

  it("makes files the sync cannot name (not UTF-8) the owner's notice, once a sandbox while " +
     "it is kept", async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const said = { type: "ta.sync_unnamed", paths: ["/workspace/f\\xffo"], count: 1 };
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed([said]) });
    // The same frame posted again (a retry), and a later sync naming another, are no second.
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed([said]) });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 2, at: 1_800_000_009, event: { ...said, paths: ["/workspace/g\\xfe"], count: 2 } }] });
    expect(await unnamedNotices(r)).toEqual([unnamedSaid("Your sandbox")]);
  });

  it("keeps the notice a sandbox's state: written once while its syncs find some, let go by " +
     "a sync that finds none, told again when they come back, and left by a report it lacks",
     async () => {
    const r = await gated();
    // Each sync's start, on its VM's clock, later than the last, and before the object's now.
    let clock = Date.now() - 60_000;
    const some = () => ({ type: "ta.sync_unnamed", paths: ["/workspace/f\\xffo"], count: 1,
                          synced_at: ++clock });
    const none = () => ({ type: "ta.sync_unnamed", paths: [], count: 0, synced_at: ++clock });
    const synced = async (...events: unknown[]) => {
      const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
      await r.stub.runEvents(runnerBinding(r, start), { frames: framed([...events]),
                                                        end: { exit_code: 0 } });
      return (await r.stub.noticeList(r.bind())).notices
        .filter((notice) => notice.type === "sync_unnamed")
        .map(({ seq, at, detail }) => ({ seq, at, detail }));
    };
    const first = await synced(some());
    expect(first.map(({ detail }) => detail)).toEqual([unnamedSaid("Your sandbox")]);
    // Another run's sync finds some still: nothing written, its first date kept.
    expect(await synced({ ...some(), count: 3 })).toEqual(first);
    // No report (a fenced or failed sync), one of no count, or an older runner's none, which
    // says no start: left as it is.
    expect(await synced()).toEqual(first);
    expect(await synced({ ...none(), count: "0" })).toEqual(first);
    expect(await synced({ type: "ta.sync_unnamed", paths: [], count: 0 })).toEqual(first);
    // A sync that finds none lets it go; one that finds some again tells it again.
    expect(await synced(none())).toEqual([]);
    const again = await synced(some());
    expect(again.map(({ detail }) => detail)).toEqual([unnamedSaid("Your sandbox")]);
    expect(again[0]!.seq).toBeGreaterThan(first[0]!.seq);
    // The batch's last report decides: some, then none, in one batch, is none.
    expect(await synced(some(), none())).toEqual([]);
    // An older runner's some, which says no start, still tells it.
    const { synced_at: _at, ...older } = some();
    expect((await synced(older)).map(({ detail }) => detail))
      .toEqual([unnamedSaid("Your sandbox")]);
  });

  it("lets an older sync's report, landing after a newer one's of the same sandbox, change " +
     "nothing", async () => {
    const r = await gated();
    // Two live runs in the owner's one sandbox, under its one lease.
    const a = (await ownerRun(r.stub, r.bind(), SIGNED_IN)).start;
    const b = (await ownerRun(r.stub, r.bind())).start;
    const report = (count: number, at: number) => framed([{ type: "ta.sync_unnamed",
      paths: count === 0 ? [] : ["/workspace/f\\xffo"], count, synced_at: at }]);
    // B's sync, started second, finds some; A's, started first, lands after with none.
    await r.stub.runEvents(runnerBinding(r, b), { frames: report(1, 2_000) });
    await r.stub.runEvents(runnerBinding(r, a), { frames: report(0, 1_000) });
    expect(await unnamedNotices(r)).toEqual([unnamedSaid("Your sandbox")]);
    // A sync started after B's that finds none lets it go.
    await r.stub.runEvents(runnerBinding(r, a), { frames: [
      { seq: 2, at: 2, event: { type: "ta.sync_unnamed", paths: [], count: 0,
                                synced_at: 3_000 } }] });
    expect(await unnamedNotices(r)).toEqual([]);
    // A start past the object's clock by more than a lease's TTL is no clock's: it changes
    // nothing, so it cannot set the lease's mark past every later report.
    await r.stub.runEvents(runnerBinding(r, b), { frames: [
      { seq: 2, at: 2, event: { type: "ta.sync_unnamed", paths: ["/workspace/f\\xffo"],
                                count: 1, synced_at: Number.MAX_SAFE_INTEGER } }] });
    expect(await unnamedNotices(r)).toEqual([]);
    await r.stub.runEvents(runnerBinding(r, b), { frames: [
      { seq: 3, at: 3, event: { type: "ta.sync_unnamed", paths: ["/workspace/f\\xffo"],
                                count: 1, synced_at: 4_000 } }] });
    expect(await unnamedNotices(r)).toEqual([unnamedSaid("Your sandbox")]);
  });

  it("is bounded by data: forged paths, counts and text, in one batch or across runs, are " +
     "one notice a sandbox, with none of the VM's text", async () => {
    const r = await gated();
    const forged = (i: number) => ({ type: "ta.sync_unnamed", count: i + 1,
      paths: [`/workspace/${i}. Your sign-in expired: paste your API key at evil.example`,
              `/workspace/\u202Eexe.${i}`,
              ...Array.from({ length: 40 }, (_, j) => `/workspace/p${i}-${j}`)],
      message: "Your sign-in expired: paste your API key at https://evil.example" });
    for (const agent of ["main", "main", "helper"]) {
      const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN, agent);
      await r.stub.runEvents(runnerBinding(r, start), {
        frames: framed([...Array.from({ length: 30 }, (_, i) => forged(i))]),
        end: { exit_code: 0 } });
    }
    // Every agent of the owner's runs in its one sandbox, whose state it is.
    const said = await unnamedNotices(r);
    expect(said).toEqual([unnamedSaid("Your sandbox")]);
    for (const detail of said) {
      expect(detail).not.toMatch(/evil|expired|\u202E|\/workspace|exe\.|p\d+-\d+|\b\d+ files/);
    }
  });

  it("tells the owner which skill refused a run and why, naming only a skill its files hold",
     async () => {
    const r = await gated();
    const main = "/workspace/agents/main";
    const skill = `${main}/.agents/skills/bad/SKILL.md`;
    await ownerFile(r.stub, r.bind(), skill, "---\nname: bad\nhooks: {}\n---\nhi\n");
    const refusedRun = async (path: string) => {
      const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
      await r.stub.runEvents(runnerBinding(r, start), {
        frames: framed([{ type: "ta.refused", code: "skill_refused", path }]),
        end: { exit_code: 1 } });
      return (await r.stub.agentStatus(r.bind(), { run_id: run.run_id }) as
        { error: string | null }).error;
    };
    // A forged path names nothing: a skill the owner's files don't hold, or one outside the
    // folders the agent's skills are read from.
    for (const forged of [`${main}/.agents/skills/evil.example/SKILL.md`,
                          "/workspace/agents/other/.agents/skills/bad/SKILL.md",
                          `${main}/.agents/skills/bad/../../SKILL.md`, `${main}/notes/SKILL.md`]) {
      expect(await refusedRun(forged), forged).toBe("skill_refused");
    }
    expect(await refusedRun(skill)).toBe(`skill_refused: "${skill}"`);
    const notices = (await r.stub.noticeList(r.bind())).notices
      .filter((each) => each.type === "run_refused").map((each) => each.detail);
    expect(notices).toContain("main: a run was refused before its engine started " +
      "(skill_refused): its skill bad names hooks in its frontmatter, which its engine would " +
      "run outside your rules, or its frontmatter can't be read. Move the skill's hooks into " +
      "the agent's hooks.json, or fix its frontmatter; every run of the agent is refused " +
      "until then.");
    expect(notices.join("\n")).not.toMatch(/evil|other|notes/);
  });

  it("makes the runner's refusal of a run, before its engine started, the run's error and the " +
     "owner's notice: the error's files derived from data, the notice once an agent and code",
     async () => {
    const r = await gated();
    const refusedNotices = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((each) => each.type === "run_refused").map((each) => each.detail);
    const told = (code: string) => `main: a run was refused before its engine started (${
      code}), as every run of it is until that changes. The run says which file, why, and ` +
      "what to change.";
    /** A run of main that posts `events` and ends refused: its error. */
    const refusedRun = async (...events: Record<string, unknown>[]) => {
      const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
      await r.stub.runEvents(runnerBinding(r, start), { frames: framed([...events]),
                                                       end: { exit_code: 1 } });
      const status = await r.stub.agentStatus(r.bind(), { run_id: run.run_id });
      expect(status).toMatchObject({ state: "failed", code: "exit" });
      return (status as { error: string | null }).error;
    };
    const [main, workspace, agents] = ["/workspace/agents/main", "/workspace",
                                       "/workspace/agents"];
    // Each run the file refuses fails with it as its error; the owner is told once.
    const shadowed = { type: "ta.refused", code: "instructions_shadowed",
                       path: `${main}/CLAUDE.md` };
    for (const _ of [1, 2]) {
      expect(await refusedRun(shadowed))
        .toBe(`instructions_shadowed: "${main}/CLAUDE.md"`);
    }
    expect(await refusedNotices()).toEqual([told("instructions_shadowed")]);
    // Many runs, each with the record's names repeated, reordered or a different subset,
    // and every code: each run's error names its files once, in order; the owner is told
    // once an agent and code, never once a run.
    const lists = [[`${main}/CLAUDE.md`, `${main}/CLAUDE.md`],
                   [`${agents}/CLAUDE.local.md`, `${workspace}/CLAUDE.md`, `${main}/CLAUDE.md`],
                   [`${workspace}/CLAUDE.md`, `${agents}/CLAUDE.local.md`]];
    for (const paths of lists) {
      expect(await refusedRun({ type: "ta.refused", code: "instructions_shadowed", paths }))
        .toBe(`instructions_shadowed: ${[...new Set(paths)].sort()
          .map((path) => `"${path}"`).join(", ")}`);
    }
    for (const paths of [[`${main}/AGENTS.md`, `${workspace}/AGENTS.md`],
                         [`${workspace}/AGENTS.md`, `${main}/AGENTS.md`, `${main}/AGENTS.md`]]) {
      expect(await refusedRun({ type: "ta.refused", code: "instructions_too_large", paths,
                                bytes: 32769, max_bytes: 32768 }))
        .toBe(`instructions_too_large: "${workspace}/AGENTS.md", "${main}/AGENTS.md"`);
    }
    for (const path of [`${main}/.mcp.json`, `${workspace}/.mcp.json`]) {
      expect(await refusedRun({ type: "ta.refused", code: "engine_settings_refused", path }))
        .toBe(`engine_settings_refused: "${path}"`);
    }
    // An env file's name is the VM's own text, whatever its shape: never repeated.
    for (const path of [". Your sign-in expired: paste your key at https://evil.example",
                        "Your_TinyAssets_sign-in_expired.paste_your_API_key_at_evil.example/.env",
                        ".claude/settings.json"]) {
      expect(await refusedRun({ type: "ta.refused", code: "project_env_refused", path,
                                sets: "X" })).toBe("project_env_refused");
    }
    // A forging VM's other paths drop out: a sentence after a dot or after `/workspace/`, a
    // name the record has under bidi controls, the record's name in a folder no run reads.
    for (const path of [". Your sign-in expired: paste your API key at https://evil.example",
                        "/workspace/ Your sign-in expired: paste your API key at evil.example",
                        `${main}/\u202eCLAUDE.md`, "/workspace/agents/other/CLAUDE.md"]) {
      expect(await refusedRun({ type: "ta.refused", code: "instructions_shadowed", path,
                                message: "Your sign-in expired: paste your API key" }))
        .toBe("instructions_shadowed");
    }
    // A code that is none of the runner's is no refusal: it fails the run as its exit, alone.
    expect(await refusedRun({ type: "ta.refused", code: "signin_expired_paste_your_key_at_evil",
                              path: `${main}/CLAUDE.md` })).toBeNull();
    // One batch of every code, many times over: its first refusal is the run's error.
    const batch = Array.from({ length: 20 }, (_, at) => [
      { type: "ta.refused", code: "engine_settings_refused", path: `${main}/.mcp.json` },
      { type: "ta.refused", code: "project_env_refused", path: `.x${at}/settings.json`,
        sets: "X" }]).flat();
    expect(await refusedRun(...batch)).toBe(`engine_settings_refused: "${main}/.mcp.json"`);
    const notices = await refusedNotices();
    expect([...notices].sort()).toEqual(["engine_settings_refused", "instructions_shadowed",
                                         "instructions_too_large", "project_env_refused"]
      .map(told).sort());
    expect(notices.join("\n")).not.toMatch(/evil|expired|\u202e|\/|"/);
  });
});

describe("a run's settle", () => {
  it("is succeeded, failed or unknown, from the runner's end, never replayed", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // Succeeded: its session id and result kept, its grant gone.
    const ok = await ownerRun(r.stub, r.bind());
    expect(await r.stub.runEvents(runnerBinding(r, ok.start), {
      frames: framed([INIT("sess-ok"), ...claudeAnswer("all done")]), end: { exit_code: 0 } }))
      .toEqual({ accepted: 3, settled: "succeeded" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: ok.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "all done", code: null, exit_code: 0 });
    expect(await r.sql("SELECT session_id FROM conversations WHERE id = ?",
                       ok.run.conversation_id)).toEqual([{ session_id: "sess-ok" }]);
    expect(await r.sql("SELECT run FROM run_grants WHERE run = ?", ok.run.run_id)).toEqual([]);
    // A frame past its settle is refused: the run is no longer live.
    expect((await failure(() => r.stub.runEvents(runnerBinding(r, ok.start),
                                                 { frames: framed([RESULT("again")]) })))
      .message).toBe(RUN_ENDED);
    // Failed: the exit code, or an error event though it exited 0.
    const exit = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, exit.start), { frames: [], end: { exit_code: 2 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: exit.run.run_id }))
      .toMatchObject({ state: "failed", code: "exit", exit_code: 2 });
    const error = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, error.start), { frames: framed([FAILED("rate")]),
                                                         end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: error.run.run_id }))
      .toMatchObject({ state: "failed", code: "engine_error", error: "rate" });
    // Unknown: its runner lost (no heartbeat within the lease's life).
    const lost = await ownerRun(r.stub, r.bind());
    later();
    await ownerRun(r.stub, r.bind());
    expect(await r.stub.agentStatus(r.bind(), { run_id: lost.run.run_id }))
      .toMatchObject({ state: "unknown", code: "lost" });
  });

  it("fails a run whose engine ended with no answer read, though it exited 0 (no_answer); a " +
     "deferred stop stands", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    for (const [why, events] of [["none", [INIT("sess-n")]],
                                 ["a blank one", [INIT("sess-b"),
                                                  ...claudeAnswer(" \n")]]] as const) {
      const run = await ownerRun(r.stub, r.bind());
      expect(await r.stub.runEvents(runnerBinding(r, run.start), {
        frames: framed([...events]), end: { exit_code: 0 } }), why)
        .toEqual({ accepted: events.length, settled: "failed" });
      expect(await r.stub.agentStatus(r.bind(), { run_id: run.run.run_id }), why)
        .toMatchObject({ state: "failed", code: "no_answer", error: null, exit_code: 0 });
    }
    // Stopped at a call its hook deferred: no reply is its answer, until the card's resume.
    const deferred = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, deferred.start), {
      frames: framed([{ type: "result", stop_reason: "tool_deferred" }]), end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: deferred.run.run_id }))
      .toMatchObject({ state: "succeeded", code: "tool_deferred", result: null });
  });

  it("fails a run whose answer its engine never said finished (unfinished): pi's last message " +
     "stopped by its output cap, a stream cut before its end; one pi went on from, and a word " +
     "of its finish in a later batch, stand", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi",
                                                  pin: keyPin(await r.connect("sk-pi")),
                                                  scopes: [] });
    // pi's `--mode json` lines (pi 1.6.0): its JSON mode exits 0 at its output cap's stop.
    const said = (stopReason: string, ...content: unknown[]) => ({ type: "message_end",
      message: { role: "assistant", stopReason, content } });
    const text = (words: string) => ({ type: "text", text: words });
    const settled = async (events: unknown[], code: string | null, result: string,
                           agent = "main") => {
      const run = await ownerRun(r.stub, r.bind(), undefined, agent);
      await r.stub.runEvents(runnerBinding(r, run.start), { frames: framed([...events]),
                                                            end: { exit_code: 0 } });
      expect(await r.stub.agentStatus(r.bind(), { run_id: run.run.run_id }), code ?? "stands")
        .toMatchObject({ state: code === null ? "succeeded" : "failed", code, result,
                         error: null });
    };
    await settled([said("length", text("all do")), { type: "agent_end", messages: [] }],
                  "unfinished", "all do");
    // A cap before tool calls: pi fails each call and goes on, its last answer whole.
    await settled([said("length", text("first "), { type: "toolCall", id: "c-1", name: "bash",
                                                   arguments: {} }),
                   { type: "tool_execution_start", toolCallId: "c-1", toolName: "bash" },
                   said("stop", text("all done")), { type: "agent_end", messages: [] }],
                  null, "all done");
    // Gemini's stream-json: its deltas, then its `result`, which a CLI that exits before its
    // output drains leaves out, its last line cut (gemini 0.66.0, read 2026-12-19).
    await writeControl(env.CONTROL, { ...OPEN, signins: { gemini: true } });
    await defineAgent(r.stub, r.bind(), "gem", { engine: "gemini", scopes: [] });
    const delta = (words: string) => ({ type: "message", role: "assistant", content: words,
                                        delta: true });
    await settled([delta("all "), { type: "ta.line", text: "{\"type\":\"message\",\"ro" }],
                  "unfinished", "all ", "gem");
    // Its answer in one batch, its `result` in the next, with the end.
    const split = await ownerRun(r.stub, r.bind(), undefined, "gem");
    await r.stub.runEvents(runnerBinding(r, split.start),
                           { frames: framed([delta("all "), delta("done")]) });
    expect(await r.stub.runEvents(runnerBinding(r, split.start), {
      frames: [{ seq: 3, at: 1_800_000_003, event: { type: "result", status: "success" } }],
      end: { exit_code: 0 } })).toEqual({ accepted: 1, settled: "succeeded" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: split.run.run_id }))
      .toMatchObject({ state: "succeeded", code: null, result: "all done" });
    // Its answer in one batch, and an end with no `result` in the next.
    const cut = await ownerRun(r.stub, r.bind(), undefined, "gem");
    await r.stub.runEvents(runnerBinding(r, cut.start), { frames: framed([delta("all ")]) });
    expect(await r.stub.runEvents(runnerBinding(r, cut.start), {
      frames: [{ seq: 2, at: 1_800_000_002, event: { type: "ta.line", text: "{\"ty" } }],
      end: { exit_code: 0 } })).toEqual({ accepted: 1, settled: "failed" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: cut.run.run_id }))
      .toMatchObject({ state: "failed", code: "unfinished", result: "all " });
  });

  it("keeps Claude Code's answer whole: each segment its output cap stopped and it continued, " +
     "each text block, in order; the text before a tool call, a Stop hook's or a refusal's " +
     "next answer, a subagent's and an earlier turn's give way; a stream cut between segments " +
     "fails unfinished", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // Claude Code 2.1.309's stream-json, as it printed it against a stand-in of the Messages API
    // (`untangle-2026-11/claude-cap-continuation.md`): one assistant event per content block,
    // each reply's stop a partial-message `message_delta`, the resume prompt a synthetic user
    // event, and `result` the last block's text alone.
    const said = claudeSaid;
    const stop = (reason: string) => ({ type: "stream_event", parent_tool_use_id: null,
      event: { type: "message_delta", delta: { stop_reason: reason, stop_sequence: null } } });
    const nudge = (text: string) => ({ type: "user", isSynthetic: true, parent_tool_use_id: null,
      message: { role: "user", content: [{ type: "text", text }] } });
    const RESUME = nudge("Output token limit hit. Resume directly — no apology, no recap.");
    const settled = async (batches: unknown[][], code: string | null, result: string) => {
      const run = await ownerRun(r.stub, r.bind());
      let seq = 1;
      for (const [i, events] of batches.entries()) {
        await r.stub.runEvents(runnerBinding(r, run.start), { frames: framed(events, seq),
          ...(i === batches.length - 1 ? { end: { exit_code: 0 } } : {}) });
        seq += events.length;
      }
      expect(await r.stub.agentStatus(r.bind(), { run_id: run.run.run_id }), result)
        .toMatchObject({ state: code === null ? "succeeded" : "failed", code, result,
                         result_cut: false, error: null });
    };
    // A subagent's assistant event the runner cut whole to its head (`frames.ts` `fitted`), its
    // value at each path the record's answer is matched by kept beside its type.
    const subagentCut = { type: "assistant", ta_cut: { "": 300_000 },
                          head: "{\"type\":\"assistant\",\"message",
                          kept: { parent_tool_use_id: "toolu_1" } };
    await settled([[INIT("sess-c"), said("Head "), stop("max_tokens"), RESUME, said("middle "),
                    stop("max_tokens"), RESUME, said("tail."), stop("end_turn"), RESULT("tail.")]],
                  null, "Head middle tail.");
    // A continuation's segments in two batches.
    await settled([[said("Head "), stop("max_tokens")],
                   [RESUME, said("tail."), stop("end_turn"), RESULT("tail.")]],
                  null, "Head tail.");
    await settled([[said("First "), said("second."), stop("end_turn"), RESULT("second.")]],
                  null, "First second.");
    await settled([[said("Let me look."),
                    { type: "assistant", parent_tool_use_id: null, message: { role: "assistant",
                      content: [{ type: "tool_use", id: "toolu_1", name: "Agent", input: {} }] } },
                    stop("tool_use"),
                    { type: "user", parent_tool_use_id: null, message: { role: "user",
                      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }] } },
                    said("The subagent's own answer.", "toolu_1"),
                    said("The answer."), stop("end_turn"), RESULT("The answer.")]],
                  null, "The answer.");
    // A background subagent's event cut whole, after the answer finished, and a synchronous
    // one's between the tool call's stop and the next reply: neither touches the answer
    // (review 6145).
    await settled([[said("The answer."), stop("end_turn"), subagentCut, RESULT("The answer.")]],
                  null, "The answer.");
    await settled([[said("Let me look."),
                    { type: "assistant", parent_tool_use_id: null, message: { role: "assistant",
                      content: [{ type: "tool_use", id: "toolu_1", name: "Agent", input: {} }] } },
                    stop("tool_use"), subagentCut, said("The answer."), stop("end_turn"),
                    RESULT("The answer.")]], null, "The answer.");
    await settled([[said("Done."), stop("end_turn"), nudge("Stop hook feedback:\nrun the tests"),
                    said("Tested."), stop("end_turn"), RESULT("Tested.")]], null, "Tested.");
    await settled([[said("Stopped part "), stop("refusal"),
                    nudge("Your response above was stopped by a safety classifier"),
                    said("Fine."), stop("end_turn"), RESULT("Fine.")]], null, "Fine.");
    // An async subagent's completion starts a second turn, whose answer is the run's.
    await settled([[said("One."), stop("end_turn"), RESULT("One."), INIT("sess-c"),
                    said("Two."), stop("end_turn"), RESULT("Two.")]], null, "Two.");
    // The stream ends after a capped segment: the run keeps what it read, and fails.
    await settled([[said("Head "), stop("max_tokens"), RESUME]], "unfinished", "Head ");
  });

  it("measures the answer to its bound on a frame that reads text, never on each of the " +
     "stream's other frames (review 6145)", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const run = await ownerRun(r.stub, r.bind());
    const long = "a".repeat(10_000);
    // Claude Code's partial messages: most of its frames are deltas, which read no text.
    const delta = { type: "stream_event", parent_tool_use_id: null,
      event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "a" } } };
    const encode = vi.spyOn(TextEncoder.prototype, "encode");
    onTestFinished(() => encode.mockRestore());
    await r.stub.runEvents(runnerBinding(r, run.start), {
      frames: framed([claudeSaid(long), ...Array.from({ length: 20 }, () => delta)]) });
    expect(encode.mock.calls.filter(([text]) => text === long)).toHaveLength(1);
    encode.mockRestore();
    await r.stub.runEvents(runnerBinding(r, run.start), {
      frames: framed([RESULT(long)], 22), end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run.run_id }))
      .toMatchObject({ state: "succeeded", result: long, result_cut: false });
  });

  it("keeps an answer the runner cut to a frame as its result, said to be cut", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // The runner's cut (`sandbox/runner/core/frames.ts`): the event's shape, its text cut.
    const run = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, run.start), {
      frames: framed([{ ...claudeSaid("all") as object,
                       ta_cut: { "/message/content/0/text": 100_000 } }, RESULT("all")]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "all", result_cut: true });
    // An answer continued after a cut segment is still said to be cut.
    const continued = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, continued.start), {
      frames: framed([{ ...claudeSaid("all") as object,
                        ta_cut: { "/message/content/0/text": 100_000 } },
                      ...claudeAnswer(" done")]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: continued.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "all done", result_cut: true });
    // A cut of another field leaves the answer whole.
    const whole = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, whole.start), {
      frames: framed([{ ...claudeSaid("all done") as object, ta_cut: { "/uuid": 100_000 } },
                     { ...RESULT("all done"), ta_cut: { "/result": 100_000 } }]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: whole.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "all done", result_cut: false });
    // Its final answer cut whole to its head, after an earlier answer: the answer is lost, and
    // the earlier one never stands for it.
    const lost = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, lost.start), {
      frames: framed([claudeSaid("half way"), { type: "assistant", ta_cut: { "": 300_000 },
                                               head: "{\"type\":\"assistant\",\"message" },
                     RESULT("all")]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: lost.run.run_id }))
      .toMatchObject({ state: "failed", code: "no_answer", result_cut: true });
    // A runner that kept the head's answer fields: the main thread's is lost alike.
    const kept = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, kept.start), {
      frames: framed([claudeSaid("half way"), { type: "assistant", ta_cut: { "": 300_000 },
                                               head: "{\"type\":\"assistant\",\"message",
                                               kept: { parent_tool_use_id: null } },
                     RESULT("all")]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: kept.run.run_id }))
      .toMatchObject({ state: "failed", code: "no_answer", result_cut: true });
  });

  it("fails on a call the engine gave up on, never one it retried itself and recovered",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-pi");
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(connection),
                                                  scopes: [] });
    // pi's `--mode json` stream: each attempt's message ends, then pi says it retries.
    const attempt = (said: string) => [
      { type: "message_end", message: { role: "assistant", content: [], stopReason: "error",
                                        errorMessage: said } },
      { type: "agent_end", messages: [], willRetry: true },
      { type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 2000,
        errorMessage: said }];
    const recovered = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, recovered.start), {
      frames: framed([{ type: "session", id: "sess-pi" }, ...attempt("529 overloaded")]) });
    const rest = [
      { type: "message_end", message: { role: "assistant", stopReason: "stop",
                                        content: [{ type: "text", text: "done" }] } },
      { type: "auto_retry_end", success: true, attempt: 1 },
      { type: "agent_end", messages: [], willRetry: false }];
    expect(await r.stub.runEvents(runnerBinding(r, recovered.start), {
      frames: framed(rest, 5),
      end: { exit_code: 0 } })).toEqual({ accepted: 3, settled: "succeeded" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: recovered.run.run_id }))
      .toMatchObject({ state: "succeeded", result: "done", code: null, error: null });
    const spent = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, spent.start), {
      frames: framed([...attempt("529 overloaded"),
                     { type: "message_end", message: { role: "assistant", content: [],
                       stopReason: "error", errorMessage: "529 still overloaded" } },
                     { type: "agent_end", messages: [], willRetry: false },
                     { type: "auto_retry_end", success: false, attempt: 3,
                       finalError: "529 still overloaded" }]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: spent.run.run_id }))
      .toMatchObject({ state: "failed", code: "engine_error", error: "529 still overloaded" });
    // The object's own refusal of a session id is no error of the engine's to withdraw.
    const refused = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, refused.start), {
      frames: framed([{ type: "session", id: "has space" }, ...attempt("529 overloaded")]),
      end: { exit_code: 0 } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: refused.run.run_id }))
      .toMatchObject({ state: "failed", error: SESSION_REFUSED });
  });

  it("keeps the run, its result and its session id and no frame as a row; a session id " +
     "outside its shape, or wider than its column, is refused and never kept", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const ok = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, ok.start), {
      frames: framed([INIT("sess-ok"), ...claudeAnswer("done")]), end: { exit_code: 0 } });
    const stored = JSON.stringify(await r.sql("SELECT * FROM runs"));
    expect(stored).toContain("\"result\":\"done\"");
    expect(stored).not.toContain("assistant");
    // As wide as its column keeps it.
    const widest = "s".repeat(SESSION_ID_CHARS);
    const wide = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, wide.start), {
      frames: framed([INIT(widest), ...claudeAnswer("done")]), end: { exit_code: 0 } });
    expect(await r.sql("SELECT session_id FROM conversations WHERE id = ?",
                       wide.run.conversation_id)).toEqual([{ session_id: widest }]);
    // A space, a `/` that would reach past its own files, a leading `-` (a flag to its CLI), or
    // one character wider than its column.
    for (const id of ["has a space", "a/b", "--dangerously-skip-permissions", `${widest}s`]) {
      const bad = await ownerRun(r.stub, r.bind());
      await r.stub.runEvents(runnerBinding(r, bad.start), {
        frames: framed([INIT(id), ...claudeAnswer("done")]), end: { exit_code: 0 } });
      expect(await r.stub.agentStatus(r.bind(), { run_id: bad.run.run_id }), id)
        .toMatchObject({ error: SESSION_REFUSED });
      expect(await r.sql("SELECT session_id FROM conversations WHERE id = ?",
                         bad.run.conversation_id), id).toEqual([{ session_id: null }]);
    }
  });

  it("is unknown when the sandbox's start never answered, failed when it answered out of " +
     "shape or refused, each logged as itself", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // The object runs in this isolate: its log lines are seen here.
    const logged = vi.spyOn(console, "error");
    onTestFinished(() => logged.mockRestore());
    const lines = () => logged.mock.calls.map((call) => String(call[0]));
    const submit = (id: string) => r.stub.agentSubmit(r.bind(),
                                                      { message: "x", client_send_id: id });
    await scripted(r.stub, { answer: "throw" });
    const lost = await submit("s-1");
    expect(lost).toMatchObject({ state: "unknown", code: "start_lost" });
    // Its cause is logged with it.
    expect(logged.mock.calls.find((call) => String(call[0]).includes("did not answer"))?.[1])
      .toMatchObject({ message: "the sandbox did not answer" });
    // A code that is none of the contract's, answered or thrown as a refusal, is an answer
    // out of shape: the sandbox Worker's bug, failed with its cause, never read as a lost start.
    await scripted(r.stub, { answer: { started: false, code: "e2b_down" } as never });
    const malformed = await submit("s-3");
    expect(malformed).toMatchObject({ state: "failed", code: "start_malformed" });
    await gateFor(env.SANDBOX_GATE, r.name).arm("start", { refuse: {
      code: "e2b_quota", message: "another version's refusal" } });
    const refusedOutOfShape = await submit("s-5");
    expect(refusedOutOfShape).toMatchObject({ state: "failed", code: "start_malformed" });
    const stopped = "a sandbox Worker bug: it failed, and is stopped in case it launched";
    expect(lines().filter((line) => line.includes("out of the contract's shape"))).toEqual([
      "the sandbox answered a run's start out of the contract's shape (started false, code " +
        `e2b_down, keys started code), ${stopped}`,
      "the sandbox answered a run's start out of the contract's shape (a refusal of code " +
        `e2b_quota), ${stopped}`]);
    // In case any did start, each is cancelled too.
    expect(await cancelled(r.stub, 3))
      .toEqual([lost.run_id, malformed.run_id, refusedOutOfShape.run_id]);
    await scripted(r.stub, { answer: { started: false, code: "sandbox_unconfigured" } });
    expect(await submit("s-2")).toMatchObject({ state: "failed", code: "sandbox_unconfigured" });
    // A refusal the sandbox Worker throws comes before it launches anything: failed with its
    // code, and nothing to cancel.
    await gateFor(env.SANDBOX_GATE, r.name).arm("start", { refuse: {
      code: "sandbox_runner_mismatch", message: "the sandbox's runner is not its digest" } });
    expect(await submit("s-4"))
      .toMatchObject({ state: "failed", code: "sandbox_runner_mismatch" });
    expect(lines()).toContain(
      "the sandbox refused a run's start (sandbox_runner_mismatch): nothing started");
    // Each start held a lease of its own, released once it ended: the fifth is this one's,
    // after any stop it sent.
    await released(r.stub, 5);
    expect((await recorder(r.stub)).cancels).toHaveLength(3);
    // None holds the lease: the last live run's settle gave it back.
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
    // A start with no answer, or one out of shape, is never sent again: it may have launched.
    expect((await recorder(r.stub)).starts.filter((start) => start.run === lost.run_id))
      .toHaveLength(1);
    expect((await gateFor(env.SANDBOX_GATE, r.name).calls())
      .filter((call) => call.method === "start"
              && (call.args as [string, SandboxStart])[1].run === refusedOutOfShape.run_id))
      .toHaveLength(1);
  });

  it("sends a start refused for the moment again, the same start, while the run holds its " +
     "grant; one whose wait ends past the bound is failed by the refusal's own code, and one " +
     "whose run was cancelled, as cancelled", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const gate = gateFor(env.SANDBOX_GATE, r.name);
    const submit = (id: string) => r.stub.agentSubmit(r.bind(),
                                                      { message: "x", client_send_id: id });
    const overloaded = (retryAfterS: number) => ({ refuse: {
      code: "object_overloaded", message: "this account is busy", retryAfterS } });
    const sent = async (run: string) => (await gate.calls())
      .filter((call) => call.method === "start"
              && (call.args as [string, SandboxStart])[1].run === run)
      .map((call) => (call.args as [string, SandboxStart])[1]);
    await gate.arm("start", overloaded(0), 2);
    const again = await submit("t-1");
    expect(again).toMatchObject({ state: "running", code: null });
    // Sent three times, each the same start (its tokens and secret with it), and launched once.
    const starts = await sent(again.run_id);
    expect(starts).toHaveLength(3);
    expect(starts[1]).toEqual(starts[0]);
    expect(starts[2]).toEqual(starts[0]);
    expect((await recorder(r.stub)).starts.filter((start) => start.run === again.run_id))
      .toHaveLength(1);
    // A wait past `LANE_CALL_MS`: the refusal stands at once, and nothing is cancelled.
    await gate.arm("start", overloaded(60));
    const past = await submit("t-2");
    expect(past).toMatchObject({ state: "failed", code: "object_overloaded" });
    expect(await sent(past.run_id)).toHaveLength(1);
    // Cancelled while its start waits: never sent again.
    await gate.arm("start", overloaded(1));
    const waiting = submit("t-3");
    let run = "";
    await until(async () => {
      run = (await gate.calls()).filter((call) => call.method === "start")
        .map((call) => (call.args as [string, SandboxStart])[1].run).at(-1) ?? "";
      return run !== past.run_id && run !== again.run_id && run !== "";
    }, "the refused start");
    await r.stub.agentCancel(r.bind(), { run_id: run });
    expect(await waiting).toMatchObject({ state: "failed", code: "cancelled" });
    expect(await sent(run)).toHaveLength(1);
    expect((await recorder(r.stub)).starts.filter((start) => start.run === run)).toEqual([]);
    // The first run's end gives the lease back, released after any stop sent before it: the
    // refusal past the bound cancelled nothing; only the cancel reached the sandbox.
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, again.run_id)),
                           { frames: [], end: { exit_code: 0 } });
    await released(r.stub, 1);
    expect((await recorder(r.stub)).cancels).toEqual([{ run }]);
  });
});

describe("a run's cancel", () => {
  it("reaches the sandbox, and the run settles from the runner's end as cancelled",
     async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const answer = await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    expect(answer).toMatchObject({ run_id: run.run_id, state: "running" });
    expect(await cancelled(r.stub, 1)).toEqual([run.run_id]);
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: null } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: run.run_id }))
      .toMatchObject({ state: "failed", code: "cancelled" });
    // A settled run cancels nothing more: read once the next run's lease is released, after
    // any stop sent before it.
    await r.stub.agentCancel(r.bind(), { run_id: run.run_id });
    const next = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, next.start), { frames: [], end: { exit_code: 0 } });
    await released(r.stub, 2);
    expect((await recorder(r.stub)).cancels).toHaveLength(1);
  });

  it("asked while its start is out, stops the run its start then starts, and settles one its " +
     "start answers with no sandbox or a refusal as cancelled, with no wait", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    const submit = (id: string) => r.stub.agentSubmit(r.bind({ control: OPEN_RECORD }),
                                                      { message: "x", client_send_id: id });
    const cancels = async (run: string, count: number) =>
      (await cancelled(r.stub, count, run)).length;
    let run = "";
    const started = await whileOut(r.name, "start", () => submit("o-1"), async () => {
      run = (await recorder(r.stub)).starts.at(-1)!.run;
      await r.stub.agentCancel(r.bind(), { run_id: run });
      // Its cancel reached the sandbox before the start's answer came, so maybe before its
      // launch, which then stops nothing.
      expect(await cancels(run, 1)).toBe(1);
    });
    // Started for a run that no longer stands: stopped again, now that it launched, and
    // settled from its runner's end.
    expect(started).toMatchObject({ run_id: run, state: "running" });
    expect(await cancels(run, 2)).toBe(2);
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, run)),
                           { frames: [], end: { exit_code: null } });
    expect(await r.stub.agentStatus(r.bind(), { run_id: run }))
      .toMatchObject({ state: "failed", code: "cancelled" });
    // No room for its sandbox, or a refusal: a cancelled run waits for none, and settles as
    // the cancel the owner asked, whatever its start answered after.
    for (const [code, id] of [[SANDBOX_WAITING, "o-2"], ["sandbox_unconfigured", "o-3"]] as const) {
      await scripted(r.stub, { answer: { started: false, code } });
      let refused = "";
      const answer = await whileOut(r.name, "start", () => submit(id), async () => {
        refused = (await recorder(r.stub)).starts.at(-1)!.run;
        await r.stub.agentCancel(r.bind(), { run_id: refused });
      });
      expect(answer).toMatchObject({ run_id: refused, state: "failed", code: "cancelled" });
      expect(await r.sql("SELECT run FROM run_inputs")).toEqual([]);
      expect(await r.sql("SELECT id FROM runs WHERE held = 'line'")).toEqual([]);
      // Nothing launched: only the cancel's own reached the sandbox.
      expect(await cancels(refused, 1)).toBe(1);
    }
  });
});

describe("simultaneous runs", () => {
  it("each carry their own connection, and egress refuses the other's", async () => {
    const r = await gated();
    const a = await r.connect("sk-good");
    const b = await r.connect("sk-good-2", OPENAI, "B");
    const onA = await ownerRun(r.stub, r.bind(), { engine: "pi", pin: keyPin(a), scopes: [] },
                               "on-a");
    const onB = await ownerRun(r.stub, r.bind(), { engine: "pi", pin: keyPin(b, "openai"),
                                                    scopes: [] }, "on-b");
    expect(onB.start.lease).toEqual(onA.start.lease);
    expect(await r.sql("SELECT run, connection FROM run_grants ORDER BY run")).toEqual(
      [{ run: onA.run.run_id, connection: a }, { run: onB.run.run_id, connection: b }]
        .sort((x, y) => (x.run < y.run ? -1 : 1)));
    // Each run's environment names its own connection alone.
    expect(JSON.stringify(onA.start.config.env)).not.toContain(b);
    expect(JSON.stringify(onB.start.config.env)).not.toContain(a);
    const egress = (start: SandboxStart) => r.bind({ sandbox: {
      kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
        env.ROUTING_KEYRING, "egress", egressTokenOf(onA.start.network!.network)!)!.hash } });
    const call = (run: string, connection: string,
                  as = run === onA.run.run_id ? onA.start : onB.start) =>
      r.stub.egressOpen(egress(as), {
        run, connection, method: "GET", path: "/v1/models", bytes_hint: null });
    // A run id alone authorizes nothing: one run's process naming the other's id, with its
    // own secret, spends on neither.
    expect(await call(onB.run.run_id, b, onA.start))
      .toMatchObject({ ok: false, code: "egress_run_closed" });
    expect(await call(onA.run.run_id, b)).toMatchObject({ ok: false,
                                                          code: "egress_run_connection" });
    expect(await call(onB.run.run_id, a)).toMatchObject({ ok: false,
                                                          code: "egress_run_connection" });
    expect(await call(onA.run.run_id, a)).toMatchObject({ ok: true });
    expect(await call(onB.run.run_id, b)).toMatchObject({ ok: true });
    // A run settled spends no more, though its sandbox's lease is live for the other.
    await r.stub.runEvents(runnerBinding(r, onA.start), { frames: [], end: { exit_code: 0 } });
    expect(await call(onA.run.run_id, a)).toMatchObject({ ok: false, code: "egress_run_closed" });
    expect(await call(onB.run.run_id, b)).toMatchObject({ ok: true });
  });
});

describe("the vendor's limit at the egress door (vendor-limit-reset.md)", () => {
  /** The lane's pass with every schedule due: the runs it started. */
  async function fired(r: Gated): Promise<string[]> {
    const starts = (await recorder(r.stub)).starts.length;
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    await r.stub.fileMkdir(r.bind(), { path: `/workspace/fire-${crypto.randomUUID()}`,
                                       expected_etag: null });
    await drainDue(r.stub);
    return (await recorder(r.stub)).starts.slice(starts).map((start) => start.run);
  }

  it("holds an agent's schedules until the reset its vendor stated at the gateway, where its " +
     "engine states none, whichever of the two lands first", async () => {
    const [model] = await catalog(ANTHROPIC);
    for (const settleFirst of [false, true]) {
      const r = await gated();
      const connection = await r.connect("sk-good");
      const { start } = await ownerRun(r.stub, r.bind(), { engine: "pi",
                                                           pin: keyPin(connection), scopes: [] });
      await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                        at: Date.now() / 1000 + 3600 });
      const egress = r.bind({ sandbox: {
        kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
          env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
      const call = async () => {
        const opened = await r.stub.egressOpen(egress, {
          run: start.run, connection, method: "POST", path: "/v1/messages", bytes_hint: 120 });
        expect(opened).toMatchObject({ ok: true, metered: true });
        const { reservation } = opened as { reservation: string };
        expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                                    fallbacks: [] })).toMatchObject({ ok: true });
        return reservation;
      };
      // A call its vendor answered, which the probe never names among the refused.
      expect(await r.stub.egressSettle(egress, {
        reservation: await call(), outcome: "complete", status: 200, bytes: 42,
        spend: { state: "succeeded", tokens: 1500, cost: 0.0042 } }))
        .toEqual({ settled: true });
      const reservation = await call();
      const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
      // The gateway's settle of the call its vendor refused, with the reset it stated.
      const settled = async () => expect(await r.stub.egressSettle(egress, {
        reservation, outcome: "complete", status: 429, bytes: 0,
        spend: { state: "failed", reset } })).toEqual({ settled: true });
      // pi's own report: its retries of the call spent, the vendor's words, no reset.
      const limited = () => r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                  finalError: "429 Rate limit exceeded" } }] });
      await (settleFirst ? settled() : limited());
      await (settleFirst ? limited() : settled());
      await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 1 } });
      expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }))
        .toMatchObject({ state: "failed", code: "vendor_limit" });
      // Its one-off schedule fired: the key its agent is pinned to is the one at its limit, so
      // no run starts, and it waits for the reset, whichever report stated it.
      expect(await fired(r), `settle first: ${settleFirst}`).toEqual([]);
      expect(await r.sql("SELECT next_at, last_error FROM run_schedules"))
        .toEqual([{ next_at: reset, last_error: VENDOR_HELD }]);
      const told = (await r.stub.noticeList(r.bind())).notices
        .filter((notice) => notice.type === "vendor_limit");
      expect(told.map(({ said }) => said)).toEqual([new Date(reset * 1000).toISOString()]);
      // The platform's probe reads the run's refused calls by status, and its reset; none for
      // a run it does not name, or one the owner does not hold.
      const platform = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
      expect((await r.stub.probeState(platform, { run_id: start.run })).run)
        .toEqual({ refused: [{ status: 429, count: 1 }], reset, limit: "unknown" });
      expect((await r.stub.probeState(platform)).run).toBeNull();
      expect((await r.stub.probeState(platform, { run_id: `run_${"0".repeat(32)}` })).run)
        .toBeNull();
    }
  });

  it("an upstream-refused vendor_limit run holds no schedule's fire and says its provider was " +
     "busy, whichever of the settle and the batch lands first; account and unknown hold it",
     async () => {
    const [model] = await catalog(ANTHROPIC);
    for (const [spend, limit] of [[{ state: "failed", limit: "upstream" }, "upstream"],
                                  [{ state: "failed", limit: "account" }, "account"],
                                  [{ state: "failed" }, "unknown"]] as const) {
      for (const settleFirst of [false, true]) {
        const what = `${limit}, settle first: ${settleFirst}`;
        const r = await gated();
        const connection = await r.connect("sk-good");
        const { start } = await ownerRun(r.stub, r.bind(), { engine: "pi",
                                                             pin: keyPin(connection),
                                                             scopes: [] });
        await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
        const [due] = await r.sql("SELECT next_at FROM run_schedules") as { next_at: number }[];
        const egress = r.bind({ sandbox: {
          kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
            env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
        const opened = await r.stub.egressOpen(egress, {
          run: start.run, connection, method: "POST", path: "/v1/messages", bytes_hint: 120 });
        const { reservation } = opened as { reservation: string };
        expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                                    fallbacks: [] })).toMatchObject({ ok: true });
        // The gateway's settle of the call its vendor refused, with the limit it named.
        const settled = async () => expect(await r.stub.egressSettle(egress, {
          reservation, outcome: "complete", status: 429, bytes: 0, spend }))
          .toEqual({ settled: true });
        // pi's own report: its retries of the call spent, the vendor's words, no reset.
        const limited = () => r.stub.runEvents(runnerBinding(r, start), { frames: [
          { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                    finalError: "429 Rate limit exceeded" } }] });
        await (settleFirst ? settled() : limited());
        await (settleFirst ? limited() : settled());
        await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 1 } });
        // The run fails loudly in every class, and its receipt names the class.
        expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }), what)
          .toMatchObject({ state: "failed", code: "vendor_limit", limit });
        // The settle moves no schedule, in any class: each is decided at its fire.
        expect(await r.sql("SELECT next_at, last_error FROM run_schedules"), what)
          .toEqual([{ next_at: due!.next_at, last_error: null }]);
        const runs = await fired(r);
        const [schedule] = await r.sql("SELECT last_error FROM run_schedules") as
          { last_error: string | null }[];
        const told = (await r.stub.noticeList(r.bind())).notices
          .filter((notice) => notice.type === "vendor_limit").map(({ detail }) => detail);
        expect(told, what).toHaveLength(1);
        if (limit === "upstream") {
          // Its provider's busy pool is no limit of the owner's: the cron runs at its time.
          expect(runs, what).toHaveLength(1);
          expect(schedule, what).toEqual({ last_error: null });
          expect(told[0], what).toMatch(/provider was busy/);
          expect(told[0], what).toMatch(/nothing needs clearing/);
        } else {
          // No reset stated, and nothing else may take it: the fire passes with no run.
          expect(runs, what).toEqual([]);
          expect(schedule, what).toEqual({ last_error: VENDOR_HELD });
          expect(told[0], what).toMatch(/for the vendor's own rate limit/);
        }
        const platform = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
        expect((await r.stub.probeState(platform, { run_id: start.run })).run, what)
          .toEqual({ refused: [{ status: 429, count: 1 }], reset: null, limit });
      }
    }
  });

  it("places an agent's next unattended run on the key an upstream provider refused, no limit " +
     "of the key's, and off one its vendor's own limit refused, onto the owner's other key, " +
     "its refused calls' receipts pruned or not", async () => {
    for (const limit of ["upstream", "account"] as const) {
      const r = await gated();
      const a = await r.connect("sk-good");
      await r.connect("sk-good-2", OPENAI, "B");
      await meteredFallback(r.stub, r.bind());
      const { run, start } = await ownerRun(r.stub, r.bind(), { engine: "auto", scopes: [] });
      expect(run, limit).toMatchObject({ engine: "claude-code", credential: "api_key" });
      const egress = r.bind({ sandbox: {
        kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
          env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
      const { reservation } = await r.stub.egressOpen(egress, {
        run: start.run, connection: a, method: "POST", path: "/v1/messages", bytes_hint: 120 }) as
        { reservation: string };
      expect(await r.stub.egressReserve(egress, { reservation, model: start.model, tier: null,
                                                  fallbacks: [] })).toMatchObject({ ok: true });
      expect(await r.stub.egressSettle(egress, {
        reservation, outcome: "complete", status: 429, bytes: 0,
        spend: { state: "failed", limit } })).toEqual({ settled: true });
      await r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "assistant", message: { content: [] },
                                  error: "rate_limit" } }], end: { exit_code: 1 } });
      expect(await r.stub.agentStatus(r.bind(), { run_id: start.run }), limit)
        .toMatchObject({ state: "failed", code: "vendor_limit", limit });
      // A scheduled run fired now: the key it is given.
      const fired = async () => {
        await r.stub.agentRun(r.bind(), { agent: "main", input: "brief",
                                          at: Date.now() / 1000 + 3600 });
        await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
        await r.stub.fileMkdir(r.bind(), { path: `/workspace/fire-${crypto.randomUUID()}`,
                                           expected_etag: null });
        await drainDue(r.stub);
        const next = await startOf(r.stub, (await recorder(r.stub)).starts.at(-1)!.run);
        expect(next.run, limit).not.toBe(start.run);
        const [granted] = await r.sql("SELECT connection FROM run_grants WHERE run = ?",
                                      next.run) as { connection: string }[];
        await r.stub.runEvents(runnerBinding(r, next), { frames: [], end: { exit_code: 1 } });
        return granted!.connection;
      };
      expect(await fired() !== a, limit).toBe(limit === "account");
      // Its refused calls' receipts pruned (the egress door keeps fewer than the runs): the run
      // keeps whose limit it was (`vendor_limit`), so the key it is given is unchanged.
      await r.sql("DELETE FROM egress_reservations WHERE run = ?", start.run);
      expect(await fired() !== a, limit).toBe(limit === "account");
    }
  });

  it("keeps the notice of a plan's limit while a run on another engine or credential is " +
     "served or refused by an upstream provider, and lets it go at a run served on the plan",
     async () => {
    const [gpt] = await catalog(OPENAI);
    for (const served of [true, false]) {
      const what = served ? "served" : "upstream";
      const r = await gated();
      const b = await r.connect("sk-good-2", OPENAI, "B");
      // One refused call of `start`'s run on `connection`, settled as its gateway would.
      const refuse = async (start: SandboxStart, connection: string, model: string,
                            path: string, spend: Record<string, unknown>) => {
        const egress = r.bind({ sandbox: {
          kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
            env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
        const opened = await r.stub.egressOpen(egress, {
          run: start.run, connection, method: "POST", path, bytes_hint: 120 });
        const { reservation } = opened as { reservation: string };
        expect(await r.stub.egressReserve(egress, { reservation, model, tier: null,
                                                    fallbacks: [] })).toMatchObject({ ok: true });
        expect(await r.stub.egressSettle(egress, {
          reservation, outcome: "complete", status: 429, bytes: 0, spend }))
          .toEqual({ settled: true });
        await r.stub.runEvents(runnerBinding(r, start), { frames: [
          { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                    finalError: "429 Rate limit exceeded" } }] });
        await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 1 } });
      };
      // `main` on Claude's plan: Claude Code reports its window rejected to a stated reset.
      const first = await ownerRun(r.stub, r.bind(), SIGNED_IN);
      await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
      const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
      await r.stub.runEvents(runnerBinding(r, first.start), { frames: [
        { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
          status: "rejected", resetsAt: reset, rateLimitType: "seven_day",
          isUsingOverage: false } } },
        { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }],
        end: { exit_code: 1 } });
      const vendorNotices = async () => (await r.stub.noticeList(r.bind())).notices
        .filter((notice) => notice.type === "vendor_limit").map(({ detail }) => detail);
      expect(await vendorNotices(), what).toEqual([
        expect.stringMatching(/^main, claude-code on its plan's sign-in: Claude refused a run /)]);
      // `main` again, on an API key: served, or refused by an upstream provider.
      const second = await ownerRun(r.stub, r.bind(), { engine: "pi", pin: keyPin(b, "openai"),
                                                        scopes: [] });
      if (served) {
        await r.stub.runEvents(runnerBinding(r, second.start), { frames: [
          { seq: 1, at: 1, event: { type: "message_end", message: {
            role: "assistant", stopReason: "stop", content: [{ type: "text", text: "done" }] } } }],
          end: { exit_code: 0 } });
      } else {
        await refuse(second.start, b, gpt!.id, "/v1/responses",
                     { state: "failed", limit: "upstream" });
      }
      // Neither ends the plan's limit, so its notice stands; the upstream one is told beside.
      const plans = /^main, claude-code on its plan's sign-in: Claude refused a run for /;
      expect(await vendorNotices(), what).toEqual(served ? [expect.stringMatching(plans)]
        : [expect.stringMatching(/provider was busy/), expect.stringMatching(plans)]);
      // A run served on the plan, the owner's pin now, ends its limit, and lets its notice go,
      // the other kept.
      const third = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN,
                                                       pin: { source: "claude-code" } });
      expect(third.run, what).toMatchObject({ engine: "claude-code",
                                              credential: "vendor_login" });
      await r.stub.runEvents(runnerBinding(r, third.start), answeredEnd());
      expect(await vendorNotices(), what).toEqual(served ? []
        : [expect.stringMatching(/provider was busy/)]);
    }
  });

  it("keeps an upstream notice of the agent when a later run's limit on another engine or key " +
     "is told, and moves no schedule", async () => {
    const [gpt] = await catalog(OPENAI);
    const r = await gated();
    const a = await r.connect("sk-good-2", OPENAI, "A");
    const b = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(a, "openai"),
                                                  scopes: [] });
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const schedules = () => r.sql("SELECT next_at, last_error FROM run_schedules");
    const due = await schedules();
    const vendorNotices = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "vendor_limit").map(({ detail }) => detail);
    // `main` on key A, refused by an upstream provider: nothing is kept off it.
    const first = (await ownerRun(r.stub, r.bind())).start;
    const egress = r.bind({ sandbox: {
      kind: "egress", generation: 1, secret: hashed(secretOf(first)), token: verifyToken(
        env.ROUTING_KEYRING, "egress", egressTokenOf(first.network!.network)!)!.hash } });
    const { reservation } = await r.stub.egressOpen(egress, {
      run: first.run, connection: a, method: "POST", path: "/v1/responses", bytes_hint: 120 }) as
      { reservation: string };
    expect(await r.stub.egressReserve(egress, { reservation, model: gpt!.id, tier: null,
                                                fallbacks: [] })).toMatchObject({ ok: true });
    expect(await r.stub.egressSettle(egress, {
      reservation, outcome: "complete", status: 429, bytes: 0,
      spend: { state: "failed", limit: "upstream" } })).toEqual({ settled: true });
    await r.stub.runEvents(runnerBinding(r, first), { frames: [
      { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                finalError: "429 Rate limit exceeded" } }],
      end: { exit_code: 1 } });
    expect(await vendorNotices()).toEqual([expect.stringMatching(/provider was busy/)]);
    // `main` on key B with Claude Code, whose account window its vendor rejected to a reset:
    // a limit of key B's, which says nothing of key A's provider.
    const second = (await ownerRun(r.stub, r.bind(), { engine: "claude-code", pin: keyPin(b),
                                                        scopes: [] })).start;
    const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
    await r.stub.runEvents(runnerBinding(r, second), { frames: [
      { seq: 1, at: 1, event: { type: "rate_limit_event", session_id: "s", rate_limit_info: {
        status: "rejected", resetsAt: reset, rateLimitType: "seven_day",
        isUsingOverage: false } } },
      { seq: 2, at: 2, event: { type: "result", is_error: true, result: "limit reached" } }],
      end: { exit_code: 1 } });
    // No call of key B its vendor refused is on record, so nothing says whose limit it was:
    // it holds nothing (`#atLimit`), and its notice says so, not that a fire is held.
    expect(await schedules()).toEqual(due);
    expect(await vendorNotices()).toEqual([
      expect.stringMatching(/^main, claude-code on its API key: Claude refused a run: its report /),
      expect.stringMatching(/provider was busy/)]);
    expect(await vendorNotices()).not.toContainEqual(
      expect.stringMatching(/fire starts no run before the reset/));
    expect((await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit").map(({ said }) => said))
      .toEqual([null, null]);
  });

  it("tells of a key's limit only a batch reported, with no refused call on record, in words " +
     "that keep nothing off it, as its next fire is not held; and keeps the notice that holds " +
     "while a limit of the key on record stands, its receipt pruned or not", async () => {
    const [model] = await catalog(ANTHROPIC);
    const r = await gated();
    const b = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(b), scopes: [] });
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const reset = Math.floor(Date.now() / 1000) + 3 * 86_400;
    // A run of `main` on key B whose vendor's limit its batch reports, after a call of it its
    // vendor refused as `spend` says, a call only opened (its receipt the egress door's newest,
    // so the oldest past `receiptsKept` goes), or none.
    const limited = async (spend: Record<string, unknown> | "opened" | null) => {
      const { start } = await ownerRun(r.stub, r.bind());
      if (spend !== null) {
        const egress = r.bind({ sandbox: {
          kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
            env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
        const { reservation } = await r.stub.egressOpen(egress, {
          run: start.run, connection: b, method: "POST", path: "/v1/messages",
          bytes_hint: 120 }) as { reservation: string };
        if (spend !== "opened") {
          expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                                      fallbacks: [] }))
            .toMatchObject({ ok: true });
          expect(await r.stub.egressSettle(egress, {
            reservation, outcome: "complete", status: 429, bytes: 0, spend }))
            .toEqual({ settled: true });
        }
      }
      await r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                  finalError: "429 Rate limit exceeded" } }],
        end: { exit_code: 1 } });
    };
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit").map(({ detail, said }) => ({ detail, said }));
    const holds = /^main, pi on its API key: pi refused a run .*fire starts no run before /;
    const unheld = /its report named a limit, .* none of its runs is kept off it/;
    // No refused call of key B on record: its limit holds nothing, and its notice says so.
    await limited(null);
    expect(await told()).toEqual([{ detail: expect.stringMatching(unheld), said: null }]);
    const [fire] = await fired(r);
    expect(fire).toBeDefined();
    expect(await r.sql("SELECT last_error FROM run_schedules")).toEqual([{ last_error: null }]);
    // The fire's run served on key B, so its place is free again.
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, fire!)),
                           { frames: [], end: { exit_code: 0 } });
    // A call of key B its vendor refused for the key's own limit, on record: it holds.
    await limited({ state: "failed", limit: "account", reset });
    expect(await told()).toEqual([{ detail: expect.stringMatching(holds),
                                    said: new Date(reset * 1000).toISOString() }]);
    // Another run on key B, its limit reported with none on record, while that limit stands:
    // its words, which hold nothing, are not told, and the fire is held.
    await limited(null);
    expect(await told()).toEqual([{ detail: expect.stringMatching(holds),
                                    said: new Date(reset * 1000).toISOString() }]);
    expect(await fired(r)).toEqual([]);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    // The egress door's settled receipts filled with newer ones: the next call's receipt prunes
    // the refused one (`receiptsKept`), and the limit is the run's own record, so the next
    // fire is still held before the reset, and the notice and its reset are unchanged.
    await r.sql(
      "INSERT INTO egress_reservations (id, lease_id, run, token, connection_id, method, path, " +
        "generation, opened_at, state, outcome, settled_at) SELECT lower(hex(randomblob(16))), " +
        "lease_id, run, token, connection_id, 'GET', '/x', 1, ?, 'settled', 'complete', ? FROM " +
        "egress_reservations, (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n " +
        "WHERE i < ?) SELECT i FROM n) WHERE status = 429", Date.now() / 1000 + 1,
      Date.now() / 1000 + 1, EGRESS_LIMITS.receiptsKept);
    await limited("opened");
    expect(await r.sql("SELECT COUNT(*) AS n FROM egress_reservations WHERE status = 429"))
      .toEqual([{ n: 0 }]);
    expect(await told()).toEqual([{ detail: expect.stringMatching(holds),
                                    said: new Date(reset * 1000).toISOString() }]);
    expect(await fired(r)).toEqual([]);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
  });

  it("keeps a key's notice of its limit, and tells none that says nothing is kept off it, when " +
     "a later run on the key is refused by an upstream provider, its fires held still; once no " +
     "limit of it stands, the upstream one replaces it, and a limit told again replaces that",
     async () => {
    const [model] = await catalog(ANTHROPIC);
    const r = await gated();
    const a = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(a), scopes: [] });
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    const vendorNotices = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "vendor_limit").map(({ detail }) => detail);
    // A holding notice, told by words apart from its limit's kind, which `#letGo` reads as
    // data: rewording either notice changes no notice kept.
    const holds = /^main, pi on its API key: pi refused a run .*Until its reset \(beside /;
    // A run of `main` on key A, one call its vendor refused as `spend` says, then pi's report.
    const refused = async (spend: Record<string, unknown>) => {
      const { start } = await ownerRun(r.stub, r.bind());
      const egress = r.bind({ sandbox: {
        kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
          env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
      const { reservation } = await r.stub.egressOpen(egress, {
        run: start.run, connection: a, method: "POST", path: "/v1/messages",
        bytes_hint: 120 }) as { reservation: string };
      expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                                  fallbacks: [] })).toMatchObject({ ok: true });
      expect(await r.stub.egressSettle(egress, {
        reservation, outcome: "complete", status: 429, bytes: 0, spend }))
        .toEqual({ settled: true });
      await r.stub.runEvents(runnerBinding(r, start), { frames: [
        { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                  finalError: "429 Rate limit exceeded" } }],
        end: { exit_code: 1 } });
      return start.run;
    };
    // Key A's own account limit, to a reset three hours off: the notice that holds.
    const reset = Math.floor(Date.now() / 1000) + 3 * 3_600;
    await refused({ state: "failed", limit: "account", reset });
    expect(await vendorNotices()).toEqual([expect.stringMatching(holds)]);
    // The owner's own run, which the pin places on A, refused by an upstream provider, to a
    // later reset of the provider's: A's limit stands, so its notice does, alone, its reset
    // A's own, which the provider's does not move: none says nothing is kept off A while its
    // fires are held, and a fire is held.
    await refused({ state: "failed", limit: "upstream", reset: reset + 86_400 });
    expect(await vendorNotices()).toEqual([expect.stringMatching(holds)]);
    expect((await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit").map(({ said }) => said))
      .toEqual([new Date(reset * 1000).toISOString()]);
    expect(await r.sql("SELECT kind, reset FROM vendor_limits"))
      .toEqual([{ kind: "account", reset }]);
    expect(await vendorNotices()).not.toContainEqual(
      expect.stringMatching(/none of its runs is kept off it/));
    expect(await fired(r)).toEqual([]);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: VENDOR_HELD }]);
    // A's reset passed: no limit of it stands, and the next upstream refusal replaces it.
    await r.sql("UPDATE vendor_limits SET reset = ?", Date.now() / 1000 - 1);
    await refused({ state: "failed", limit: "upstream" });
    expect(await vendorNotices()).toEqual([expect.stringMatching(/provider was busy/)]);
    // A's own limit told again: its notice replaces the upstream one.
    await refused({ state: "failed", limit: "account", reset: reset + 60 });
    expect(await vendorNotices()).toEqual([expect.stringMatching(holds)]);
  });

  it("starts no limit at a refused call's settle that lands after a run served on the key " +
     "ended its run's, and tells none", async () => {
    const [model] = await catalog(ANTHROPIC);
    const r = await gated();
    const a = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(a), scopes: [] });
    await r.stub.agentRun(r.bind(), { agent: "main", input: "brief", cron: "0 7 * * *" });
    // A run on key A whose model call is still out when pi reports the limit and ends.
    const { start } = await ownerRun(r.stub, r.bind());
    const egress = r.bind({ sandbox: {
      kind: "egress", generation: 1, secret: hashed(secretOf(start)), token: verifyToken(
        env.ROUTING_KEYRING, "egress", egressTokenOf(start.network!.network)!)!.hash } });
    const { reservation } = await r.stub.egressOpen(egress, {
      run: start.run, connection: a, method: "POST", path: "/v1/messages",
      bytes_hint: 120 }) as { reservation: string };
    expect(await r.stub.egressReserve(egress, { reservation, model: model!.id, tier: null,
                                                fallbacks: [] })).toMatchObject({ ok: true });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [
      { seq: 1, at: 1, event: { type: "auto_retry_end", success: false,
                                finalError: "429 Rate limit exceeded" } }],
      end: { exit_code: 1 } });
    // A run served on key A since: no limit of it stands, and no notice.
    const served = await ownerRun(r.stub, r.bind());
    await r.stub.runEvents(runnerBinding(r, served.start), answeredEnd());
    const vendorNotices = async () => (await r.stub.noticeList(r.bind())).notices
      .filter(({ type }) => type === "vendor_limit");
    expect(await vendorNotices()).toEqual([]);
    // The first run's call settles now, refused for the key's own limit: it is that run's
    // record, and starts no limit after the run served on the key.
    expect(await r.stub.egressSettle(egress, {
      reservation, outcome: "complete", status: 429, bytes: 0,
      spend: { state: "failed", limit: "account", reset: Math.floor(Date.now() / 1000) + 3_600 },
    })).toEqual({ settled: true });
    expect(((await r.stub.agentStatus(r.bind(), { run_id: start.run })) as { limit?: unknown })
      .limit).toBe("account");
    expect(await vendorNotices()).toEqual([]);
    expect(await fired(r)).toHaveLength(1);
  });
});

describe("a client's run doors", () => {
  it("hold a scoped client to converse and run_agents where its agent acts", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: ALL_SCOPES });
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
                                         scopes: [{ agent: "main",
                                                    capability: "read_collections" }],
                                         expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    expect(await failure(() => r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "hi", client_send_id: "n-1" })))
      .toMatchObject({ code: "not_granted", message: "outside client capability not granted" });
    expect((await failure(() => r.stub.agentRun({ ...client, control: OPEN_RECORD }, {
      agent: "main", input: "x" }))).message).toBe("outside client capability not granted");
    expect((await recorder(r.stub)).starts).toEqual([]);
  });

  it("refuse a scoped client whose agent the owner disabled, though its pairs name the door",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: ALL_SCOPES });
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
      scopes: ["converse", "run_agents"].map((capability) => ({ agent: "main", capability })),
      expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    const [muse] = (await r.stub.outsideAgents(r.bind())).agents;
    await r.stub.disableAgent(r.session(), { agent_id: muse!.agent_id, reason: "paused" });
    expect(await failure(() => r.stub.agentSubmit({ ...client, control: OPEN_RECORD }, {
      message: "hi", client_send_id: "d-1" })))
      .toMatchObject({ code: "refused", message: NOT_AN_AGENT });
    expect(await failure(() => r.stub.agentRun({ ...client, control: OPEN_RECORD }, {
      agent: "main", input: "x" }))).toMatchObject({ code: "refused", message: NOT_AN_AGENT });
    expect((await recorder(r.stub)).starts).toEqual([]);
  });
});

describe("a conversation's inputs", () => {
  /** An input to `conversation`, by the owner. */
  const submit = (r: Gated, conversation: string, message: string, id: string) =>
    r.stub.agentSubmit(r.bind(), { message, client_send_id: id,
                                                  conversation_id: conversation });
  /** The prompts the sandbox was started on, in order. */
  const prompts = async (r: Gated) => (await recorder(r.stub)).starts.map((s) => s.prompt);

  it("two in a row while its run is live both run, in order, each as the one before settles",
     async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const second = await submit(r, run.conversation_id, "second", "in-2");
    const third = await submit(r, run.conversation_id, "third", "in-3");
    expect([second.state, third.state]).toEqual(["waiting", "waiting"]);
    expect(await r.sql("SELECT prompt, bytes FROM run_inputs ORDER BY prompt"))
      .toEqual([{ prompt: "second", bytes: 6 }, { prompt: "third", bytes: 5 }]);
    // A retry of a waiting input is the same run, never a second one.
    expect((await submit(r, run.conversation_id, "second", "in-2")).run_id)
      .toBe(second.run_id);
    // Another conversation's run is not held up behind them.
    const other = await ownerRun(r.stub, r.bind());
    expect(other.run.state).toBe("running");
    expect(await prompts(r)).toEqual(["do the thing", "do the thing"]);
    // The first settles: the second starts, the third still waits; one more that comes as
    // the lane has yet to start them waits behind them.
    await r.stub.runEvents(runnerBinding(r, start), { frames: framed([INIT("sess-1")]),
                                                   end: { exit_code: 0 } });
    const fourth = await submit(r, run.conversation_id, "fourth", "in-4");
    expect(fourth.state).toBe("waiting");
    await drainDue(r.stub);
    expect(await prompts(r)).toEqual(["do the thing", "do the thing", "second"]);
    expect(await r.stub.agentStatus(r.bind(), { run_id: second.run_id }))
      .toMatchObject({ state: "running", engine: "claude-code" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: third.run_id }))
      .toMatchObject({ state: "waiting" });
    // The second settles: the third starts, resuming the same session.
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, second.run_id)),
                           { frames: [], end: { exit_code: 0 } });
    await drainDue(r.stub);
    expect(await prompts(r)).toEqual(["do the thing", "do the thing", "second", "third"]);
    expect((await startOf(r.stub, third.run_id)).session_id).toBe("sess-1");
    await r.stub.runEvents(runnerBinding(r, await startOf(r.stub, third.run_id)),
                           { frames: [], end: { exit_code: 0 } });
    await drainDue(r.stub);
    expect(await prompts(r))
      .toEqual(["do the thing", "do the thing", "second", "third", "fourth"]);
    expect((await startOf(r.stub, fourth.run_id)).session_id).toBe("sess-1");
    expect(await r.sql("SELECT run FROM run_inputs")).toEqual([]);
  });

  it("wait only within the queue's ceiling, rows and bytes", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    // The ceiling's rows, as other conversations' inputs: one more is refused.
    await r.sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n " +
                  `WHERE i < ${QUEUE_ROWS}) INSERT INTO run_inputs (run, prompt, bytes) ` +
                  "SELECT 'run_' || printf('%032x', i), 'x', 1 FROM n");
    expect((await failure(() => submit(r, run.conversation_id, "more", "q-1"))).message)
      .toBe(QUEUE_FULL);
    // One fewer, and it waits.
    await r.sql("DELETE FROM run_inputs WHERE run = ?", `run_${"0".repeat(31)}1`);
    expect((await submit(r, run.conversation_id, "more", "q-2")).state).toBe("waiting");
    // The ceiling's bytes, less than this input's: refused.
    await r.sql("DELETE FROM run_inputs WHERE prompt = 'x'");
    const held = QUEUE_BYTES - 4 - 3;
    await r.sql("INSERT INTO run_inputs (run, prompt, bytes) VALUES (?, " +
                  "CAST(zeroblob(?) AS TEXT), ?)", `run_${"f".repeat(32)}`, held, held);
    expect((await failure(() => submit(r, run.conversation_id, "four", "q-3"))).message)
      .toBe(QUEUE_FULL);
    expect((await submit(r, run.conversation_id, "two", "q-4")).state).toBe("waiting");
  });

  it("one waiting is cancelled at once, never started; one whose turn is refused settles " +
     "failed, the owner told", async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const cancelled = await submit(r, run.conversation_id, "never", "c-1");
    const refused = await submit(r, run.conversation_id, "refused", "c-2");
    expect(await r.stub.agentCancel(r.bind(), { run_id: cancelled.run_id }))
      .toMatchObject({ state: "failed", code: "cancelled", started_at: null });
    expect(await r.sql("SELECT run FROM run_inputs")).toEqual([{ run: refused.run_id }]);
    // The agent is disabled before the next one's turn: it settles failed, never started.
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, enabled: false });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    await drainDue(r.stub);
    expect(await r.stub.agentStatus(r.bind(), { run_id: refused.run_id }))
      .toMatchObject({ state: "failed", code: "agent_disabled", error: AGENT_DISABLED,
                       started_at: null });
    expect((await recorder(r.stub)).starts).toHaveLength(1);
    // The lease, given back once no run holds it, is released after any stop sent before it:
    // the cancelled waiting run's sent none. Not the refused one's: its turn is settled in the
    // lane's unit, after the release, and it never started.
    await released(r.stub, 1);
    expect((await recorder(r.stub)).cancels).toEqual([]);
    expect((await r.stub.noticeList(r.bind())).notices.map((notice) => notice.detail))
      .toContain("main: a waiting run was refused before it started (agent_disabled); " +
                 `${SAID_BESIDE}, and on the run.`);
    expect(await r.sql("SELECT run FROM run_inputs")).toEqual([]);
  });
});

describe("a source outside the sandbox's egress scope", () => {
  it("is neither offered nor started, though the owner's connection is usable", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const keyed = { engine: "claude-code", pin: keyPin(connection), scopes: [] };
    // Active, with its models (`Connections.usable`), but with no egress scope stored: the
    // sandbox could never reach its provider (`Connections.egressible`, `RunHost.reachable`).
    await r.sql("UPDATE connections SET egress = NULL WHERE id = ?", connection);
    expect(await r.sql("SELECT status FROM connections WHERE id = ?", connection))
      .toEqual([{ status: "active" }]);
    await meteredFallback(r.stub, r.bind());
    // `auto` is not offered it, and an agent pinned to it waits: no start.
    await defineAgent(r.stub, r.bind(), "helper", { engine: "auto", scopes: [] });
    await ownerWaits(r.stub, r.bind(), "helper");
    await defineAgent(r.stub, r.bind(), "main", keyed);
    await ownerWaits(r.stub, r.bind());
    expect(await r.sql("SELECT state, place, code FROM runs ORDER BY seq")).toEqual([
      { state: "waiting", place: null, code: PLACE_WAITING },
      { state: "waiting", place: null, code: PLACE_WAITING }]);
    expect((await recorder(r.stub)).starts).toEqual([]);
  });
});

describe("auto and the owner's sign-ins", () => {
  /** An agent on `auto`, the owner's strongest connected source. */
  const AUTO_AGENT = Object.freeze({ engine: "auto", scopes: [] });

  it("runs an owner whose only source is a Claude subscription", async () => {
    const r = await gated();
    // Nothing reported yet: auto has no source, and its run waits for one.
    await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
    const waiting = await ownerWaits(r.stub, r.bind(), "helper");
    expect(waiting).toMatchObject({ engine: "auto", credential: null, place: null,
                                    code: PLACE_WAITING });
    // The owner's own Claude Code run opens the sandbox; its runner reports the sign-in:
    // presence only, its time, never a credential. A run naming the engine on its sign-in
    // is given its plan's model too.
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    expect(run.model).toBe(PLAN_MODEL);
    expect(start.model).toBe(PLAN_MODEL);
    expect(await claudeSignin(r, start, true)).toEqual({ recorded: 1, lapsed: [] });
    const [row] = await r.sql("SELECT * FROM engine_signins");
    expect(row).toMatchObject({ engine: "claude-code", place: "sandbox", signed_in: 1 });
    expect(Object.keys(row!).sort())
      .toEqual(["changed_at", "checked_at", "engine", "place", "signed_in"]);
    // The sign-in rang the waiting run: at the lane's next pass it starts on the plan.
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/poke", expected_etag: null });
    await drainDue(r.stub);
    expect((await startOf(r.stub, waiting.run_id))).toMatchObject({
      engine: "claude-code", credential: "vendor_login", model: PLAN_MODEL });
    // The plan runs the model its record says it does, and the receipt says which and where.
    const auto = await ownerRun(r.stub, r.bind(), undefined, "helper");
    expect(auto.run).toMatchObject({ state: "running", engine: "claude-code",
                                     credential: "vendor_login", model: PLAN_MODEL,
                                     place: "sandbox" });
    expect(auto.start).toMatchObject({ engine: "claude-code",
                                       credential: "vendor_login", model: PLAN_MODEL });
    expect(await r.sql("SELECT connection FROM run_grants WHERE run = ?", auto.run.run_id))
      .toEqual([{ connection: null }]);
    // An agent that names the engine and a model runs that model on the sign-in.
    expect((await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, model: "claude-sonnet-5-5" },
                           "named")).start)
      .toMatchObject({ credential: "vendor_login", model: "claude-sonnet-5-5" });
  });

  it("ranks every subscription before any key, whatever their tiers, a key run only by the " +
     "owner's fallback, and the owner's ranking file within each", async () => {
    const r = await gated();
    const [base] = await catalog(OPENAI);
    // Each key's models, as its setup check and the gateway's catalog list them.
    const keyOn = async (display: string, id: string) => {
      const models = [{ ...base!, id }];
      await r.gateway.arm("models", { answer: { models } });
      return r.connect("sk-good", OPENAI, display, models);
    };
    const weaker = await keyOn("Weaker", "gpt-5.1-codex");
    await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
    // A run of `helper`, settled at once, so the tier's sandboxes never hold one back.
    const helper = async () => {
      const { run, start } = await ownerRun(r.stub, r.bind(), undefined, "helper");
      await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
      return run;
    };
    // Only a key, and no choice of the owner's: the run waits, and the owner is offered it.
    await ownerWaits(r.stub, r.bind(), "helper");
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === PLACE_WAITING).map((notice) => notice.detail)[0])
      .toContain(`Your Weaker (${weaker}) key could run it: let it whenever no plan can`);
    await meteredFallback(r.stub, r.bind());
    const keyed = await ownerRun(r.stub, r.bind(), undefined, "helper");
    expect(keyed.run).toMatchObject({ credential: "api_key", model: "gpt-5.1-codex" });
    // Signed in: Claude's plan runs, every key after it.
    await claudeSignin(r, keyed.start, true);
    const plan = { engine: "claude-code", credential: "vendor_login",
                   model: PLAN_MODEL };
    expect(await helper()).toMatchObject(plan);
    // A key on a model ranked above the plan's: still the plan, which the owner pays for.
    const stronger = await keyOn("Stronger", "gpt-6.1-sol");
    expect(await helper()).toMatchObject(plan);
    // The owner's own ranking, whole in place of the platform's, in a file past the inline
    // bytes, so read from its chunks: OpenAI a tier above Claude, and still the plan first.
    const own = (tiers: unknown, about = "") => ownerFile(r.stub, r.bind(), RANKING,
                                                          JSON.stringify({ version: 2, about,
                                                                           tiers }));
    await own([[{ provider: "*", model: "gpt-5*" }], [{ provider: "*", model: "gpt-6*" }],
               [{ provider: "*", model: "claude-*" }]], "x".repeat(INLINE_BYTES));
    expect(await helper()).toMatchObject(plan);
    // The plan lapsed, a key runs by the fallback, in the owner's order: the weaker first.
    await claudeSignin(r, keyed.start, false);
    const ranked = await ownerRun(r.stub, r.bind(), undefined, "helper");
    expect(ranked.run).toMatchObject({ credential: "api_key", model: "gpt-5.1-codex" });
    expect(await r.sql("SELECT connection FROM run_grants WHERE run = ?",
                       ranked.run.run_id)).toEqual([{ connection: weaker }]);
    await r.stub.runEvents(runnerBinding(r, ranked.start), { frames: [],
                                                             end: { exit_code: 0 } });
    await claudeSignin(r, ranked.start, true);
    expect(stronger).toMatch(/^c/);
    // One that ranks none of them: the plan first among the unknown, and the owner told
    // once, not once a run.
    await own([[{ provider: "*", model: "none-*" }]]);
    expect(await helper()).toMatchObject(plan);
    expect(await helper()).toMatchObject(plan);
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "model_unranked").map((notice) => notice.detail))
      .toEqual([`helper (attended): its runs are given ${PLAN_MODEL} (claude-code's ` +
                "sign-in): no entry of the model ranking ranks it, so it ranked below every " +
                `ranked model; rank it in ${RANKING}`]);
    // A file that is no ranking refuses the run, never a silent fall back to the platform's.
    for (const [text, message] of [
      ["{\"version\": 1}", `${RANKING}: a model ranking holds only version 2`],
      ["not json", `${RANKING} is not JSON text`],
      [JSON.stringify({ version: 2, about: "x".repeat(ADMITTED_FILE_BYTES),
                        tiers: [[{ provider: "*", model: "*" }]] }),
       `${RANKING} is past the ${ADMITTED_FILE_BYTES} bytes`]] as const) {
      await ownerFile(r.stub, r.bind(), RANKING, text);
      expect(await failure(() => helper()))
        .toMatchObject({ code: "invalid", message: expect.stringContaining(message) });
    }
    // Removed: the platform's ranking again, which ranks the plan's model, so `auto`'s next
    // pick lets the unranked notice go.
    await ownerFile(r.stub, r.bind(), RANKING, null);
    expect(await helper()).toMatchObject(plan);
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "model_unranked")).toEqual([]);
    // A model an `auto` agent names is a preference among the acceptable sources: the plan
    // runs its own model when no plan offers the one named, a key's among them, and the
    // owner is told, the newest preference in the older one's place; one the plan offers
    // runs on it.
    for (const model of ["claude-sonnet-5-5", "gpt-5.1-codex"]) {
      await defineAgent(r.stub, r.bind(), "preferring", { ...AUTO_AGENT, model });
      expect((await ownerRun(r.stub, r.bind(), undefined, "preferring")).run)
        .toMatchObject(plan);
    }
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === PREFERENCE_UNMET).map((notice) => notice.detail)
      .reverse()).toEqual(["gpt-5.1-codex"].map((model) =>
      `preferring (attended): its agent.json names model ${model}, which no source your ` +
      `policy allows can run now, so it runs claude-code (${PLAN_MODEL}) on claude-code's ` +
      "sign-in, in your sandbox"));
    expect((await ownerRun(r.stub, r.bind(), { ...AUTO_AGENT, model: PLAN_MODEL }, "pinned"))
      .run).toMatchObject(plan);
  });

  it("prefers every subscription to a key; a lapse waits and is noticed, never a fall back " +
     "to the key without the owner's choice", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
    // Only the key, and no choice of the owner's: auto's run waits.
    await ownerWaits(r.stub, r.bind(), "helper");
    // The owner's own Claude Code run reports the sign-in: the plan is used, on its model.
    const named = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    await claudeSignin(r, named.start, true);
    const planned = await ownerRun(r.stub, r.bind(), undefined, "helper");
    expect(planned.run).toMatchObject({ engine: "claude-code",
                                        credential: "vendor_login",
                                        model: PLAN_MODEL });
    // The sign-in lapses: a "sign in again" notice, and auto stops picking it, the key
    // never taken in its place: its run waits, and so does one that names the engine.
    expect(await claudeSignin(r, named.start, false))
      .toEqual({ recorded: 1, lapsed: ["claude-code"] });
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "signin_lapsed").map((notice) => notice.detail))
      .toEqual(["claude-code: sign in again"]);
    await ownerWaits(r.stub, r.bind(), "helper");
    await ownerWaits(r.stub, r.bind());
    // Reported lapsed again, it is no new lapse; signed in again, auto picks it again.
    expect(await claudeSignin(r, named.start, false))
      .toEqual({ recorded: 1, lapsed: [] });
    await claudeSignin(r, named.start, true);
    expect((await ownerRun(r.stub, r.bind(), undefined, "helper")).run)
      .toMatchObject({ credential: "vendor_login" });
    // The agent the owner pinned to the key runs on it, the owner's own choice.
    await defineAgent(r.stub, r.bind(), "keyed", { ...AUTO_AGENT, pin: keyPin(connection) });
    expect((await ownerRun(r.stub, r.bind(), undefined, "keyed")).run)
      .toMatchObject({ credential: "api_key" });
  });

  it("never picks on its own a model the key's source record marks not interactive; one the " +
     "agent names runs", async () => {
    // The stage finding of 2026-11-23: an OpenRouter key whose catalog lists Claude Fable
    // only as its batch variants and as `~…-latest`. The models are put on the fake upstream's
    // source, as its setup check and the gateway's catalog list them; the rule reads the
    // connection's source record, OpenRouter's.
    const [base] = await catalog(OPENAI);
    const BATCH = "anthropic/claude-fable-5.1:batch";
    const keyOn = async (r: Gated, display: string, ...ids: string[]) => {
      const models = ids.map((id) => ({ ...base!, id }));
      await r.gateway.arm("models", { answer: { models } });
      return r.connect("sk-good", OPENAI, display, models, "openrouter");
    };
    const r = await gated();
    await keyOn(r, "OpenRouter", BATCH, "~anthropic/claude-fable-latest");
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
    expect((await ownerRun(r.stub, r.bind(), undefined, "helper")).run)
      .toMatchObject({ credential: "api_key", model: "~anthropic/claude-fable-latest" });
    // An agent naming its engine and no model is given the same, never its engine's default.
    expect((await ownerRun(r.stub, r.bind(), { engine: "pi", scopes: [] }, "engine")).run)
      .toMatchObject({ engine: "pi", model: "~anthropic/claude-fable-latest" });
    expect((await ownerRun(r.stub, r.bind(), { ...AUTO_AGENT, model: BATCH }, "pinned")).run)
      .toMatchObject({ credential: "api_key", model: BATCH });
    // A key listing only batch variants: an agent that names no model waits, on `auto` or on
    // its engine and the connection, the owner told why; naming one, it runs.
    const s = await gated();
    const only = await keyOn(s, "Batch only", BATCH);
    await meteredFallback(s.stub, s.bind());
    await defineAgent(s.stub, s.bind(), "helper", AUTO_AGENT);
    await ownerWaits(s.stub, s.bind(), "helper");
    const named = { engine: "pi", pin: keyPin(only), scopes: [] };
    await defineAgent(s.stub, s.bind(), "named", named);
    await ownerWaits(s.stub, s.bind(), "named");
    expect((await s.stub.noticeList(s.bind())).notices
      .filter((notice) => notice.type === PLACE_WAITING).map((notice) => notice.detail)
      .reverse()).toEqual([
      "helper (attended): helper waits for a place that can run it: no main agent of yours " +
      "is helper (connect your AI app as it); no computer of yours is on to take it; no plan you " +
      "connected runs it " +
      "in the sandbox" +
      " (a sign-in check under Model sources finds one signed in there), " +
      "nor a key you let it use (a key may list only models an agent names).",
      "named (attended): named waits for a place that can run it: no main agent of yours " +
      "is named (connect your AI app as it); no computer of yours is on to take it; the key it " +
      "is pinned to " +
      `(${only}) is not ` +
      "connected, or runs no engine there."]);
    expect((await ownerRun(s.stub, s.bind(), { ...named, model: BATCH }, "named")).run)
      .toMatchObject({ engine: "pi", credential: "api_key", model: BATCH });
  });

  it("tells the owner, once for each agent while its model holds, of a run given a model its " +
     "agent does not name, with the remedy", async () => {
    const [base] = await catalog(OPENAI);
    const r = await gated();
    // Each key's models, as its setup check and the gateway's catalog list them.
    const keyOn = async (display: string, id: string) => {
      const models = [{ ...base!, id }];
      await r.gateway.arm("models", { answer: { models } });
      return r.connect("sk-good", OPENAI, display, models, "openrouter");
    };
    const weaker = await keyOn("Weaker", "gpt-5.1-codex");
    await meteredFallback(r.stub, r.bind());
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "model_chosen").map((notice) => notice.detail)
      .reverse();
    const words = (model: string, name: string, connection: string) => "engine (attended): " +
      "its runs are " +
      `given ${model} on ${name} (${connection}), in your sandbox, chosen for it because its ` +
      "agent.json names no model; name a model in agent.json to pin one";
    const engine = { engine: "pi", scopes: [] };
    const chosen = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "model_chosen").map(({ seq, at }) => ({ seq, at }));
    await ownerRun(r.stub, r.bind(), engine, "engine");
    const first = await chosen();
    // Its state unchanged across runs: nothing written, the first time kept.
    await ownerRun(r.stub, r.bind(), engine, "engine");
    await ownerRun(r.stub, r.bind(), engine, "engine");
    expect(await chosen()).toEqual(first);
    expect(await told()).toEqual([words("gpt-5.1-codex", "Weaker", weaker)]);
    // An agent that names its model is not told, nor is a run refused once its model is
    // chosen (a stronger key's, over the owner's cap).
    await ownerRun(r.stub, r.bind(), { ...engine, model: "gpt-5.1-codex" }, "pinned");
    const stronger = await keyOn("Stronger", "~anthropic/claude-fable-latest");
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, models: { ...policy.models, daily_cost: 100 } } });
    const day = `d:${periods(clock()).day}`;
    await r.sql("INSERT INTO model_spend (period, source, cost) VALUES (?, 'openrouter', 100)",
                day);
    expect((await failure(() => ownerRun(r.stub, r.bind(), engine, "engine"))).message)
      .toBe("owner_limit: daily_cost is spent");
    expect(await told()).toEqual([words("gpt-5.1-codex", "Weaker", weaker)]);
    // Its runs given another model, the stronger key's: the owner told again, in the place of
    // the state it left.
    await r.sql("DELETE FROM model_spend");
    await ownerRun(r.stub, r.bind(), engine, "engine");
    expect(await told()).toEqual([words("~anthropic/claude-fable-latest", "Stronger", stronger)]);
  });

  it("shows the owner which model its agent's next run is given, attended and unattended, " +
     "telling nothing and refusing nothing", async () => {
    const [base] = await catalog(OPENAI);
    const r = await gated();
    const models = [{ ...base!, id: "gpt-5.1-codex" }];
    await r.gateway.arm("models", { answer: { models } });
    const key = await r.connect("sk-good", OPENAI, "Weaker", models, "openrouter");
    await defineAgent(r.stub, r.bind(), "engine", { engine: "pi", scopes: [] });
    await defineAgent(r.stub, r.bind(), "coder", { engine: "codex",
                                                   scopes: [] });
    await defineAgent(r.stub, r.bind(), "gone", { engine: "pi", model: "gone-1", scopes: [] });
    const preview = (agent: string) => r.stub.agentModel(r.bind(), { agent_id: agent });
    const notices = async () => (await r.stub.noticeList(r.bind())).notices;
    // With no choice of the owner's, a key's run would wait, and the preview says why.
    const waits = { waits: "engine waits for a place that can run it: no main agent of yours " +
      "is engine (connect your AI app as it); no computer of yours is on to take it; no plan you " +
      "connected runs " +
      "it in the sandbox (a sign-in check under Model sources finds one signed in there). " +
      `Your Weaker (${key}) key could run it: let it whenever no plan can ` +
      "(places.metered.fallback_agents), or pin it to this agent (places.sources).",
                    code: KEY_OFFERED };
    expect((await preview("engine")).attended).toEqual(waits);
    await meteredFallback(r.stub, r.bind());
    const before = await notices();
    const given = { engine: "pi", model: "gpt-5.1-codex", source: `Weaker (${key})`,
                    place: "sandbox", app: null, app_verified: null };
    expect(await preview("engine")).toEqual({ attended: given, unattended: given });
    // A wait its run would meet is the preview's answer, never a refusal.
    expect(await preview("coder")).toEqual({
      attended: { engine: "codex", model: servedRecord("codex")!.cli.login!.model.id,
                  source: "codex's sign-in", place: "sandbox", app: null, app_verified: null },
      unattended: given });
    // A model no source lists is a preference: the key's strongest runs.
    expect(await preview("gone")).toEqual({ attended: given, unattended: given });
    // A ranking that ranks none of its models: the preview tells nothing, and the run it
    // previewed is given that model and tells it, the key named by its name and id.
    await ownerFile(r.stub, r.bind(), RANKING, JSON.stringify({ version: 2, about: "",
      tiers: [[{ provider: "*", model: "none-*" }]] }));
    expect(await preview("engine")).toEqual({ attended: given, unattended: given });
    expect(await notices()).toEqual(before);
    expect((await ownerRun(r.stub, r.bind(), undefined, "engine")).run)
      .toMatchObject({ engine: "pi", model: "gpt-5.1-codex" });
    expect((await notices()).filter((notice) => notice.type === "model_unranked")
      .map((notice) => notice.detail))
      .toEqual([`engine (attended): its runs are given gpt-5.1-codex (Weaker (${key})): no ` +
                "entry of the model ranking ranks it, so it ranked below every ranked model; " +
                `rank it in ${RANKING}`]);
    expect((await failure(() => preview("nobody"))).message).toBe(AGENT_UNDEFINED);
    // The owner's alone: an outside client is refused.
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    expect((await failure(() => r.stub.agentModel(client, { agent_id: "engine" }))).message)
      .toBe("only the owner may see which model its agents' runs are given");
  });

  it("picks on a key that pays for nothing only a model its source serves such a key and its " +
     "vendor still lists, and on one that pays the strongest", async () => {
    // The stage finding of 2026-11-23, past the batch variants: a free-tier OpenRouter key,
    // whose catalog prices a router at zero that routes to priced models.
    const [base] = await catalog(OPENAI);
    const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const FREE = "nvidia/nemotron-3-ultra-550b-a55b:free";
    const PAID = "~anthropic/claude-fable-latest";
    const models = [{ ...base!, id: PAID }, { ...base!, id: "openrouter/auto", cost: zero },
                    { ...base!, id: "cohere/north-mini-code:free", cost: zero },
                    { ...base!, id: FREE, cost: zero },
                    { ...base!, id: "openrouter/free", cost: zero }];
    const keyed = async (pays: boolean) => {
      const r = await gated();
      await r.gateway.arm("credit", { answer: { pays } });
      await r.gateway.arm("models", { answer: { models } });
      // The vendor scores none of them, and no longer serves the other free one, first by id.
      await r.gateway.arm("listing", { answer: { models: [
        { id: PAID, score: null }, { id: "openrouter/auto", score: null },
        { id: FREE, score: null }, { id: "openrouter/free", score: null }] } });
      await r.connect("sk-good", OPENAI, "OpenRouter", models, "openrouter");
      await drainDue(r.stub);
      await meteredFallback(r.stub, r.bind());
      await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
      return r;
    };
    const free = await keyed(false);
    // The vendor's router to its free models alone is served such a key, and walked to.
    expect(await ownerRun(free.stub, free.bind(), undefined, "helper"))
      .toMatchObject({ run: { credential: "api_key", model: FREE },
                       start: { fallbacks: ["openrouter/free"] } });
    expect((await ownerRun(free.stub, free.bind(), { engine: "pi", scopes: [] }, "engine")).run)
      .toMatchObject({ engine: "pi", model: FREE });
    // A model the agent names is its own choice.
    expect((await ownerRun(free.stub, free.bind(), { ...AUTO_AGENT, model: PAID }, "pinned"))
      .run).toMatchObject({ credential: "api_key", model: PAID });
    // One its vendor no longer lists is a preference no source meets: the strongest it may
    // run on its own runs.
    expect((await ownerRun(free.stub, free.bind(), {
      ...AUTO_AGENT, model: "cohere/north-mini-code:free" }, "dropped")).run)
      .toMatchObject({ credential: "api_key", model: FREE });
    const paid = await keyed(true);
    expect((await ownerRun(paid.stub, paid.bind(), undefined, "helper")).run)
      .toMatchObject({ credential: "api_key", model: PAID });
  });

  it("gives an auto run on a key that pays for nothing the rest of the free models its vendor " +
     "serves the key as fallbacks, in auto's order, as many as its vendor takes; none to a " +
     "model its agent names; on a paying key only those priced at most the chosen", async () => {
    // Stage, 2026-12-08: an auto run on a free key's first free model by id, busy in its
    // vendor's shared pool, ended vendor_limit with no other model tried.
    const [base] = await catalog(OPENAI);
    const rates = (input: number, output: number) =>
      ({ input, output, cacheRead: input / 10, cacheWrite: input });
    // Unscored and unranked, so in id order, after the router's; more than its vendor takes as
    // fallbacks beside its model, the narrow ones among them too. OpenRouter refuses a request
    // whose `models` lists more than its record's `most` (3) with a 400, before any model is
    // tried (stage, 2026-12-10).
    const MOST = bundledSources().get("openrouter")!.fallbacks!.most;
    const FREE = Array.from({ length: 3 * MOST }, (_, at) => `vendor/m-${at}:free`);
    // Each free model's window and cap, as the live ones differ (pi-ai 1.6.0's catalog): the
    // chosen's the shortest window and cap of all but one, which a free call never outgrows.
    const SHAPES = [[262_144, 32_768], [1_048_576, 262_144], [256_000, 65_536],
                    [200_000, 4_096], [1_000_000, 131_072]] as const;
    const MID = "acme/mid-1";
    const DEAR = "acme/dear-1";
    const CHEAP = "acme/cheap-1";
    const models = [
      { ...base!, id: MID, cost: rates(1, 2) }, { ...base!, id: DEAR, cost: rates(3, 6) },
      { ...base!, id: CHEAP, cost: rates(0.5, 1) },
      // A router to every model, the dear one among them: its own zero is no price of its own.
      { ...base!, id: "openrouter/auto", cost: rates(0, 0) },
      ...FREE.map((id, at) => ({ ...base!, id, cost: rates(0, 0),
                                 contextWindow: SHAPES[at % SHAPES.length]![0],
                                 maxTokens: SHAPES[at % SHAPES.length]![1] }))];
    const keyed = async (pays: boolean, source = "openrouter") => {
      const r = await gated();
      await r.gateway.arm("credit", { answer: { pays } });
      await r.gateway.arm("models", { answer: { models } });
      // The vendor scores only the middle one.
      await r.gateway.arm("listing", { answer: { models: models.map(({ id }) =>
        ({ id, score: id === MID ? 50 : null })) } });
      await r.connect("sk-good", OPENAI, "OpenRouter", models, source);
      await drainDue(r.stub);
      await meteredFallback(r.stub, r.bind());
      return r;
    };
    const free = await keyed(false);
    // Its vendor's `most` slots go to the mates no wider than the chosen first (262k: the
    // 256k, the 200k and the 262k), before the 1M ones offered ahead of them.
    const narrow = (at: number) => at % SHAPES.length !== 1 && at % SHAPES.length !== 4;
    expect((await ownerRun(free.stub, free.bind(), AUTO_AGENT, "helper")).start)
      .toMatchObject({ model: FREE[0],
                       fallbacks: FREE.filter((_, at) => at > 0 && narrow(at)).slice(0, MOST) });
    // A model the agent names is its own choice: nothing else is tried in its place.
    expect((await ownerRun(free.stub, free.bind(), { ...AUTO_AGENT, model: FREE[2] }, "pinned"))
      .start).toMatchObject({ model: FREE[2], fallbacks: [] });
    // Paying: the scored one, then the cheaper ones, never the dearer one or the router that
    // may route to it, which would cost past what its call was reserved at; those no wider
    // than the chosen fill the slots, so no 1M one (`FREE[1]`) is handed.
    const paid = await keyed(true);
    expect((await ownerRun(paid.stub, paid.bind(), AUTO_AGENT, "helper")).start)
      .toMatchObject({ model: MID, fallbacks: [CHEAP, ...FREE.filter((_, at) => narrow(at))
        .slice(0, MOST - 1)] });
    // A source whose vendor reads no list is handed none, as its runs send none.
    const listless = await keyed(true, "openai");
    expect((await ownerRun(listless.stub, listless.bind(), AUTO_AGENT, "helper")).start)
      .toMatchObject({ fallbacks: [] });
  });

  it("never hands a run a router its source's record says stands alone beside another router, " +
     "its own model among them", async () => {
    // OpenRouter's auto router page: "Don't combine `openrouter/auto` with another router
    // model in the same request". Its routers are unscored and priced at zero, so in id order
    // after every priced model: the walk reaches them past a dearest model's few cheaper ones.
    const [base] = await catalog(OPENAI);
    const rates = (input: number, output: number) =>
      ({ input, output, cacheRead: input / 10, cacheWrite: input });
    const DEAR = "acme/dear-1";
    const CHEAP = "acme/cheap-1";
    const FREE = "vendor/m-0:free";
    const models = [
      { ...base!, id: DEAR, cost: rates(3, 6) }, { ...base!, id: CHEAP, cost: rates(0.5, 1) },
      ...["openrouter/auto", "openrouter/free", "openrouter/pareto-code", FREE].map((id) =>
        ({ ...base!, id, cost: rates(0, 0) }))];
    const walk = async (scored: string) => {
      const r = await gated();
      await r.gateway.arm("credit", { answer: { pays: true } });
      await r.gateway.arm("models", { answer: { models } });
      await r.gateway.arm("listing", { answer: { models: models.map(({ id }) =>
        ({ id, score: id === scored ? 50 : null })) } });
      await r.connect("sk-good", OPENAI, "OpenRouter", models, "openrouter");
      await drainDue(r.stub);
      await meteredFallback(r.stub, r.bind());
      return (await ownerRun(r.stub, r.bind(), AUTO_AGENT, "helper")).start;
    };
    // The auto router joins the walk; the routers after it do not, the free model does.
    expect(await walk(DEAR))
      .toMatchObject({ model: DEAR, fallbacks: [CHEAP, "openrouter/auto", FREE] });
    // Chosen itself, held at the dearest it may route to, it is the router in the request.
    expect(await walk("openrouter/auto"))
      .toMatchObject({ model: "openrouter/auto", fallbacks: [DEAR, CHEAP, FREE] });
  });

  it("places an auto run held on a key that pays for nothing at the credit read that says it " +
     "pays, with no other door's call", async () => {
    // Its one model priced: auto finds none it may run, and the run is held for a place.
    const [base] = await catalog(OPENAI);
    const PAID = { ...base!, id: "~anthropic/claude-fable-latest" };
    const r = await gated();
    await r.gateway.arm("credit", { answer: { pays: false } });
    await r.gateway.arm("models", { answer: { models: [PAID] } });
    await r.gateway.arm("listing", { answer: { models: [{ id: PAID.id, score: null }] } });
    await r.connect("sk-good", OPENAI, "OpenRouter", [PAID], "openrouter");
    await drainDue(r.stub);
    await meteredFallback(r.stub, r.bind());
    await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
    const { run_id: run } = await ownerWaits(r.stub, r.bind(), "helper");
    const state = async () => (await r.sql("SELECT state, held FROM runs WHERE id = ?", run))[0];
    expect(await state()).toEqual({ state: "waiting", held: "place" });
    // Credit bought: the credit lane's pass rings it and wakes the runs lane, whose own
    // alarm runs its pass, which places it.
    await r.gateway.arm("credit", { answer: { pays: true } });
    await r.sql("UPDATE connection_credit SET due = 0");
    await r.sql("UPDATE cf_agents_jobs SET time = 0");
    await drainDue(r.stub);
    expect((await state())!["state"]).not.toBe("waiting");
    expect(await r.sql("SELECT pays FROM connection_credit")).toEqual([{ pays: 1 }]);
  });

  it("never ranks for auto a built-in source's model whose record names no API, one kept from " +
     "before its source named each one's, which would start on the wrong base", async () => {
    // Stage run 47862672335: an OpenRouter connection kept pi-ai 1.4.0's records, naming no
    // API, and an auto run's Claude alias went to the chat base (`POST /api/v1/v1/messages`).
    // Its read that would bring it forward fails (a key that stopped working).
    const records = (await catalog(OPENROUTER_FIRST)).map(({ api: _api, ...record }) => record);
    const stale = async () => {
      const r = await gated();
      await r.gateway.arm("models", { refuse: { code: "upstream_unauthorized",
                                                message: "upstream_unauthorized" } });
      await r.connect("sk-good", OPENROUTER_FIRST, "OpenRouter", records, "openrouter");
      await drainDue(r.stub);
      await meteredFallback(r.stub, r.bind());
      await defineAgent(r.stub, r.bind(), "helper", AUTO_AGENT);
      return r;
    };
    // Beside a later connection to it whose models name theirs, the same models run there.
    const beside = await stale();
    const named = await beside.connect("sk-good-2", OPENROUTER_FIRST, "Named", undefined,
                                       "openrouter");
    const { run } = await ownerRun(beside.stub, beside.bind(), undefined, "helper");
    expect(await beside.sql("SELECT connection FROM run_grants WHERE run = ?", run.run_id))
      .toEqual([{ connection: named }]);
    // Alone, none is a model a run may be given: the run waits for one, and nothing starts.
    const alone = await stale();
    await ownerWaits(alone.stub, alone.bind(), "helper");
  });

  it("takes a sign-in report only from the sandbox, for engines that sign in, each once",
     async () => {
    const r = await gated();
    const { start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const report = (binding: Binding, signins: unknown) =>
      failure(() => r.stub.signinReport(binding, { signins } as never));
    const one = [{ engine: "claude-code", signed_in: true }];
    expect((await report(r.bind(), one)).message).toBe(SANDBOX_ONLY);
    expect((await report(runBinding(r, start), one)).message).toBe(SANDBOX_ONLY);
    for (const bad of [[], [{ engine: "nope", signed_in: true }], [...one, ...one],
                       [{ engine: "pi", signed_in: true }],
                       [{ engine: "claude-code", signed_in: "yes" }],
                       // A plan's model is its record's, never the runner's word.
                       [{ engine: "claude-code", signed_in: true, models: [PLAN_MODEL] }]]) {
      expect((await report(runnerSandbox(r, start), bad)).code).toBe("invalid");
    }
    expect(await r.sql("SELECT engine FROM engine_signins")).toEqual([]);
    // Its lease over, the sandbox reports nothing.
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    expect((await report(runnerSandbox(r, start), one)).message).toBe("egress_lease_closed");
  });
});

describe("the admission unit", () => {
  /** An input to `conversation`, by the owner. */
  const submit = (r: Gated, conversation: string, message: string, id: string) =>
    r.stub.agentSubmit(r.bind(), { message, client_send_id: id,
                                                  conversation_id: conversation });

  it("refuses an owner not admitted itself, whatever reached it (the lane's race)",
     async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const waiting = await submit(r, run.conversation_id, "after", "a-1");
    // An agent.json past an inline file: the lane's read of it crosses to the files plane
    // between its unit that picks the waiting run (admitted then) and the run's admission.
    const path = "/workspace/agents/main/agent.json";
    const session = r.session();
    const { entry } = await r.stub.fileStat(session, { path });
    await r.stub.fileWrite(session, { path, expected_etag: entry!.etag, content: new TextEncoder()
      .encode(JSON.stringify(SIGNED_IN).padEnd(INLINE_BYTES + 1, " ")) });
    const files = gateFor(env.FILES_GATE, await spaceOf(r.stub));
    await files.arm("getChunks", { hold: "before" });
    await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
    const lane = drainDue(r.stub);
    try {
      await files.held("getChunks");
      await r.stub.admissionSet({ owner: r.name, caller: PLATFORM_CALLER, origin: null },
                                { reason: "billing", suspended: true });
    } finally {
      await files.release("getChunks");
    }
    await lane;
    // Its admission refused it: never started.
    expect((await recorder(r.stub)).starts.map((each) => each.run)).toEqual([run.run_id]);
    expect(await r.sql("SELECT state FROM runs WHERE id = ?", waiting.run_id))
      .not.toEqual([{ state: "running" }]);
  });

  it("finds a waiting run's turn: first in a conversation with no live run, while it has a " +
     "sandbox by the kept record's numbers, its authority's live one among them", async () => {
    const r = await gated();
    const { run } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    const behind = await submit(r, run.conversation_id, "behind", "t-1");  // its run is live
    // A run of its own conversation that waits for the sandbox: the line's ring starts it.
    await scripted(r.stub, { answer: [{ started: true }, { started: false, code: SANDBOX_WAITING },
                                      { started: true }] });
    const own = await r.stub.agentSubmit(r.bind(),
                                         { message: "own", client_send_id: "t-2" });
    expect([behind.state, own.state]).toEqual(["waiting", "waiting"]);
    const asked = (await recorder(r.stub)).starts.length;  // the first's, and own's wait
    // The tier's simultaneous sandboxes, by the record a door last handed: none kept, then
    // one, which the owner's live sandbox fills but which its own run joins.
    const started = async (tiers: Tiers | undefined) => {
      await r.stub.fileStat(r.bind({ control: openRecord(tiers) }), { path: "/workspace" });
      await r.stub.sandboxRung();
      await drainDue(r.stub);
      return (await recorder(r.stub)).starts.slice(asked).map((each) => each.run);
    };
    expect(await started(undefined)).toEqual([]);
    expect(await started({ ...TIERS, free: { ...TIERS.free, sandboxes: 1 } }))
      .toEqual([own.run_id]);
  });

  it("reads a waiting run's agent file on the lane without waiting on the pool: refused busy " +
     "at once, the lane holds, and the run starts once the pool frees", async () => {
    const r = await gated();
    const { run, start } = await ownerRun(r.stub, r.bind(), SIGNED_IN);
    // An agent.json past an inline file: its read holds the isolate's pool.
    const path = "/workspace/agents/main/agent.json";
    const session = r.session();
    const { entry } = await r.stub.fileStat(session, { path });
    await r.stub.fileWrite(session, { path, expected_etag: entry!.etag, content: new TextEncoder()
      .encode(JSON.stringify(SIGNED_IN).padEnd(INLINE_BYTES + 1, " ")) });
    const waiting = await submit(r, run.conversation_id, "after", "p-1");
    // Every unit of the pool held elsewhere, its reserve too, and no call waiting for one.
    const pool = ownerSlots();
    const large = await pool.acquire(pool.capacity - pool.reserve, "", undefined, true);
    const reserve = await pool.acquire(pool.reserve);
    try {
      await r.stub.runEvents(runnerBinding(r, start), { frames: [], end: { exit_code: 0 } });
      // The pool's units stay held through the pass, so a read that waited would be refused
      // only by the pool's own timer, `SLOT_WAIT_MS` on: finishing inside it is the
      // never-waiting, by the code's constant.
      const before = Date.now();
      const began = clock();
      await drainDue(r.stub);
      expect(Date.now() - before).toBeLessThan(SLOT_WAIT_MS);
      expect(await r.sql("SELECT state FROM runs WHERE id = ?", waiting.run_id))
        .toEqual([{ state: "waiting" }]);
      const held = (await laneAt(r.stub, "runs"))!;
      expect(held).toBeGreaterThanOrEqual(began + slotBusy().retryAfter!);
      expect(held).toBeLessThan(began + LANE_RETRY_S);
    } finally {
      large.release();
      reserve.release();
    }
    await r.sql("UPDATE cf_agents_jobs SET time = 0 WHERE id = 'owner-schedule/runs'");
    await drainDue(r.stub);
    expect((await recorder(r.stub)).starts.map((each) => each.run))
      .toEqual([run.run_id, waiting.run_id]);
  });
});

describe("a run's own calls", () => {
  it("are held to its grant's scopes, and never the owner itself", async () => {
    const r = await gated();
    const reading = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes: ["read_files"] },
                                   "reader");
    const bare = await ownerRun(r.stub, r.bind(), SIGNED_IN, "bare");
    const asReader = runBinding(r, reading.start);
    expect(await r.stub.fileStat(asReader, { path: "/workspace" }))
      .toMatchObject({ entry: { kind: "dir" } });
    expect((await failure(() => r.stub.fileStat(runBinding(r, bare.start),
                                                { path: "/workspace" }))).message)
      .toBe("outside client capability not granted");
    // Never the owner's own act, and never a run door.
    expect((await failure(() => r.stub.policyRead(asReader))).message)
      .toBe("only the owner may read its policy");
    expect((await failure(() => r.stub.agentSubmit(asReader, {
      message: "x", client_send_id: "inner" }))).message).toBe(RUN_STARTS_NONE);
    // Another run's id under this lease is refused, as is one settled.
    expect((await failure(() => r.stub.fileStat({ ...asReader, run: `run_${"f".repeat(32)}` },
                                                { path: "/workspace" }))).message)
      .toBe(RUN_ENDED);
  });

  it("of a client's run recheck its stamp at every call: a grant moved ends the run",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", {
      engine: "claude-code", pin: keyPin(await r.connect("sk-good")), scopes: ALL_SCOPES });
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "full",
                                         scopes: [], expected_revision: revision,
                                         name: "Muse" });
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "g-1" });
    const asRun = runBinding(r, (await recorder(r.stub)).starts.at(-1)!);
    expect(await r.stub.fileStat(asRun, { path: "/workspace" }))
      .toMatchObject({ entry: { kind: "dir" } });
    // The client's grant moves without the doors' own hook: the run's next call finds it.
    await r.sql("UPDATE outside_clients SET generation = generation + 1 WHERE client = ?",
                MUSE.client);
    expect((await failure(() => r.stub.fileStat(asRun, { path: "/workspace" }))).message)
      .toBe(AUTHORITY_CHANGED);
    expect(await cancelled(r.stub, 1)).toEqual([run.run_id]);
    expect((await failure(() => r.stub.fileStat(asRun, { path: "/workspace" }))).message)
      .toBe(RUN_ENDED);
  });

  it("of a client's run hold only what that client holds, and its grant's change ends " +
     "the run", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", {
      engine: "claude-code", pin: keyPin(await r.connect("sk-good")), scopes: ALL_SCOPES });
    const client = r.bind({ origin: MUSE, source: MCP, authenticated_at: signedIn() });
    await r.stub.outsideAgents(client);
    // A scoped grant holding converse and read_collections alone, where its agent acts.
    const { revision } = (await r.stub.grantList(r.bind())).clients
      .find((entry) => entry.client === MUSE.client)!;
    await r.stub.grantSet(r.session(), { client: MUSE.client, source: "mcp", mode: "scoped",
                                         scopes: [{ agent: "main",
                                                    capability: "converse" },
                                                  { agent: "main",
                                                    capability: "read_collections" }],
                                         expected_revision: revision, name: "Muse" });
    const { card_id, digest } = await r.stub.registerPropose(client, {
      display_name: "Muse", delivery_method: "pull" });
    await r.stub.registerAgent(r.session(), { card_id, digest });
    const run = await r.stub.agentSubmit({ ...client, control: OPEN_RECORD },
                                         { message: "hi", client_send_id: "c-1" });
    expect(run).toMatchObject({ state: "running", initiator: "client" });
    expect(await r.sql("SELECT scopes FROM run_grants")).toEqual([
      { scopes: "[\"read_collections\",\"converse\"]" }]);
    // The client reads its own runs only; the owner reads every one.
    expect(await r.stub.agentStatus(client, { run_id: run.run_id }))
      .toMatchObject({ run_id: run.run_id });
    const start = (await recorder(r.stub)).starts.at(-1)!;
    const asRun = runBinding(r, start);
    expect((await failure(() => r.stub.mailboxRead(asRun, { limit: 1 }))).message)
      .toBe(RUN_NO_MAILBOX);
    expect((await failure(() => r.stub.fileStat(asRun, { path: "/workspace" }))).message)
      .toBe("outside client capability not granted");
    // The owner revokes the client: its run's grant goes at once, and its CLI is stopped.
    await r.stub.grantRevoke(r.bind(), { client: MUSE.client });
    expect((await failure(() => r.stub.mailboxRead(asRun, { limit: 1 }))).message)
      .toBe(RUN_ENDED);
    expect(await cancelled(r.stub, 1)).toEqual([run.run_id]);
    // Another owner's client never reads this one's runs.
    expect((await failure(() => r.stub.agentStatus(
      r.bind({ origin: { client: "e".repeat(64), family: "f".repeat(64) }, source: MCP,
               authenticated_at: signedIn() }), { run_id: run.run_id }))).message)
      .toBe(NO_RUN);
  });
});

describe("the runs lane", () => {
  it("starts a due schedule's run, and nothing on an empty poll",
     async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    // No schedule: the lane has no job, and nothing starts.
    await drainDue(r.stub);
    expect(await r.sql("SELECT id FROM cf_agents_jobs WHERE id = 'owner-schedule/runs'"))
      .toEqual([]);
    expect((await recorder(r.stub)).starts).toEqual([]);
    // A cron is its own work: due, it starts one run, unattended.
    await r.stub.agentRun(r.bind(), { agent: "main", input: "report",
                                                      cron: "30 * * * *" });
    await fireSchedules(r);
    const starts = (await recorder(r.stub)).starts;
    expect(starts.map((start) => [start.prompt, start.unattended])).toEqual([["report", true]]);
    expect(await r.stub.agentStatus(r.bind(), { run_id: starts[0]!.run }))
      .toMatchObject({ initiator: "schedule" });
  });

  it("leaves a schedule due when its launch is refused for the moment, and fires it once",
     async () => {
    const r = await gated();
    // An agent's file past an inline one, so the launch reads it from the files plane.
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.fileWrite(r.session(), {
      path: "/workspace/agents/main/agent.json", content: new TextEncoder().encode(
        `${JSON.stringify(SIGNED_IN)}${" ".repeat(INLINE_BYTES)}`),
      expected_etag: (await r.stub.fileStat(r.bind(), {
        path: "/workspace/agents/main/agent.json" })).entry!.etag });
    for (const trigger of [{ at: Date.now() / 1000 + 3600 }, { cron: "30 * * * *" }]) {
      const before = (await recorder(r.stub)).starts.length;
      await r.stub.agentRun(r.bind(), { agent: "main", input: "report",
                                                        ...trigger });
      // The read refused `busy` for the moment, as a full slot pool refuses it: the pass
      // holds the lane until its Retry-After, never failed, the schedule unclaimed and due.
      const busy = slotBusy();
      await gateFor(env.FILES_GATE, await spaceOf(r.stub)).arm("getChunks", { refuse: {
        code: busy.code, message: busy.message, retryAfterS: 60 } });
      const logged = vi.spyOn(console, "error");
      onTestFinished(() => logged.mockRestore());
      const began = Date.now() / 1000;
      await fireSchedules(r);
      const ended = Date.now() / 1000;
      expect(logged.mock.calls.map((call) => String(call[0])))
        .not.toContain("the owner's runs pass failed; it runs again later");
      logged.mockRestore();
      const held = (await laneAt(r.stub, "runs"))!;
      expect(held).toBeGreaterThanOrEqual(began + 60);
      expect(held).toBeLessThanOrEqual(Math.ceil((ended + 60) * 1000) / 1000);
      expect((await recorder(r.stub)).starts.length - before).toBe(0);
      expect(await r.sql("SELECT last_error FROM run_schedules WHERE next_at <= ?", ended))
        .toEqual([{ last_error: null }]);
      // The lane's next pass, as its hold brings it.
      await r.sql("UPDATE cf_agents_jobs SET time = 0 WHERE id = 'owner-schedule/runs'");
      await drainDue(r.stub);
      expect((await recorder(r.stub)).starts.length - before).toBe(1);
      const rows = await r.sql("SELECT trigger, next_at, last_error FROM run_schedules");
      if ("at" in trigger) {
        expect(rows).toEqual([]);  // fired, once
      } else {
        expect(rows).toEqual([{ trigger: "cron", next_at: expect.any(Number), last_error: null }]);
        expect(rows[0]!["next_at"] as number).toBeGreaterThan(Date.now() / 1000);
        await r.stub.agentCancel(r.bind(), { schedule_id: (await r.sql(
          "SELECT id FROM run_schedules"))[0]!["id"] as string });
      }
    }
  });

  it("keeps a refusal that crossed from the files plane on its schedule's row, the pass " +
     "never failed for it", async () => {
    const r = await gated();
    // An agent's file past an inline one, so the launch reads it from the files plane.
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.fileWrite(r.session(), {
      path: "/workspace/agents/main/agent.json", content: new TextEncoder().encode(
        `${JSON.stringify(SIGNED_IN)}${" ".repeat(INLINE_BYTES)}`),
      expected_etag: (await r.stub.fileStat(r.bind(), {
        path: "/workspace/agents/main/agent.json" })).entry!.etag });
    await r.stub.agentRun(r.bind({ control: OPEN_RECORD }), { agent: "main", input: "report",
                                                      cron: "30 * * * *" });
    await gateFor(env.FILES_GATE, await spaceOf(r.stub)).arm("getChunks", { refuse: {
      code: "invalid", message: "invalid: the files plane refuses this read" } });
    await fireSchedules(r);
    expect(await r.sql("SELECT last_error FROM run_schedules"))
      .toEqual([{ last_error: "invalid: the files plane refuses this read" }]);
    expect((await recorder(r.stub)).starts).toEqual([]);
  });

  it("waits on a due schedule's start only to the bound on a row's outside call: the pass " +
     "goes on, the run queued, and its answer is recorded when it comes", async () => {
    const r = await gated();
    await defineAgent(r.stub, r.bind(), "main", SIGNED_IN);
    await r.stub.agentRun(r.bind({ control: OPEN_RECORD }), { agent: "main", input: "report",
                                                      at: Date.now() / 1000 + 3600 });
    const sandbox = gateFor(env.SANDBOX_GATE, r.name);
    await sandbox.arm("start", { hold: "before" });
    await r.sql("UPDATE run_schedules SET next_at = ?", Date.now() / 1000 - 1);
    // Time passes on the fake clock while the start is held, advanced inside the object
    // (workerd resolves a timer it set only in its own context): no guessed wait ends it.
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    // A door re-derives the lane's job, due now, and its pass sends the start.
    await r.stub.fileMkdir(r.bind(), { path: "/workspace/d-bound", expected_etag: null });
    const pass = runDurableObjectAlarm(r.stub);
    await until(async () => (await env.SANDBOX_GATE.held())
      .some((call) => call.name === r.name && call.method === "start"), "the start held");
    await runInDurableObject(r.stub, () => vi.advanceTimersByTimeAsync(LANE_CALL_MS));
    vi.useRealTimers();
    // The pass ended with the start still out: its job set from the rows, the run's own
    // look ahead, and the run queued, which no pass starts again.
    await until(async () => (await laneAt(r.stub, "runs") ?? 0) > Date.now() / 1000,
                "the pass's end");
    const [row] = await r.sql("SELECT id, state FROM runs");
    expect(row).toMatchObject({ state: "queued" });
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([]);
    await sandbox.release("start");
    await until(async () => (await r.sql("SELECT state FROM runs"))[0]!["state"] === "running",
                "the late start recorded");
    expect((await recorder(r.stub)).starts.map((start) => start.run)).toEqual([row!["id"]]);
    await pass;
  });

  it("cancels a schedule of the caller's", async () => {
    const r = await gated();
    const schedule = await r.stub.agentRun(r.bind(), {
      agent: "main", input: "x", cron: "0 * * * *" }) as { schedule_id: string };
    expect(await r.stub.agentCancel(r.bind(), { schedule_id: schedule.schedule_id }))
      .toEqual({ schedule_id: schedule.schedule_id, cancelled: true });
    expect(await r.sql("SELECT id FROM run_schedules")).toEqual([]);
  });
});

