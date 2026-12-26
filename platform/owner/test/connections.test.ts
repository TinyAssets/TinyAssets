/**
 * The owner's model connections: the connect doors in the owner's session, OAuth flows bound to it
 * and cancelled with it, a revoke's crypto-delete and its provider revoke, the refresh lease under
 * concurrent sandbox calls (`egressOpen` refreshes a credential near its expiry before it admits a
 * call), the reseal's compare-and-swap (a blob the gateway resealed, handed back at
 * `egressSettle`), the largest built-in catalog, and the plaintext key never in the object.
 */
import { evictDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { env } from "cloudflare:workers";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { secretOf, until } from "../../ci/workerd";
import { verifyToken } from "../../contract/src/routing-mac";
import { supportedApis } from "../../contract/src/api-rules";
import type { EgressScope, Source } from "../../contract/src/egress-scope";
import { PLATFORM_ONLY } from "../src/admission";
import { CONNECTION_LIMITS } from "../src/connections";
import { CONNECTION_NAME_CHARS, MODEL_RECORD_MAX } from "../../contract/src/limits";
import type { ModelRecord } from "../../contract/src/model-record";
import type { EgressOpened, EgressRefusal } from "../../contract/src/owner";
import type { Resealed } from "../../contract/src/gateway";
import type { SandboxStart } from "../../contract/src/sandbox";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { MUSE } from "./ledger-support";
import { failure } from "./support";
import { egressTokenOf, generationOf } from "../../contract/src/egress";
import { defineAgent, hashed, keyPin, OPEN_RECORD, ownerRun, ownerWaits, startOf }
  from "./runs-support";
import {
  ANTHROPIC, bundled, catalog, type Gated, gated, keySealed, OAUTH, OPENAI, opensRetired,
  REDIRECT, scopeOf, tokensSealed,
} from "./gateway-support";
import { OPENROUTER_FIRST } from "../../ci/fixtures";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The connection's blob rows, as stored. */
function secrets(r: Gated, connection: string) {
  return r.sql("SELECT version, kid, blob FROM connection_secrets WHERE connection_id = ?",
               connection);
}

/** Run the object's due lane jobs now. */
async function lanes(r: Gated): Promise<void> {
  await r.sql("UPDATE cf_agents_jobs SET time = 0");
  await runDurableObjectAlarm(r.stub);
  await until(async () => (await r.sql("SELECT id FROM cf_agents_jobs WHERE time <= ?",
                                       Date.now())).length === 0, "the due jobs");
}

/**
 * The sandbox's lease taken for a run on the owner's connection (pi on that key), its
 * network applied by the start that carried it, and the egress door's binding for it, as a
 * sandbox's calls carry it.
 */
async function sandboxOf(r: Gated): Promise<Binding> {
  const [{ id: connection }] = await r.sql(
    "SELECT id FROM connections ORDER BY created_at, id LIMIT 1") as [{ id: string }];
  const { start } = await ownerRun(r.stub, r.bind(), { engine: "pi", pin: keyPin(connection), scopes: [] });
  return egressBinding(r, start);
}

/** The egress door's binding for the run `start` started, as its sandbox's calls carry it. */
function egressBinding(r: Gated, start: SandboxStart): Binding {
  RUN = start.run;
  const token = verifyToken(env.ROUTING_KEYRING, "egress",
                            egressTokenOf(start.network!.network)!)!.hash;
  return r.bind({ sandbox: { kind: "egress", token,
                             generation: generationOf(start.network!.network)!,
                             secret: hashed(secretOf(start)) } });
}

/** The run the sandbox's calls name: the one its lease was opened for. */
let RUN = "";

/** Each owner's one sandbox lease, taken once. */
const leases = new WeakMap<Gated, Promise<Binding>>();

function leaseOf(r: Gated): Promise<Binding> {
  let lease = leases.get(r);
  if (lease === undefined) {
    lease = sandboxOf(r);
    leases.set(r, lease);
  }
  return lease;
}

/** A sandbox's free read of `connection`'s model list, as the egress door opens it. */
function listing(connection: string) {
  return { run: RUN, connection, method: "GET", path: "/v1/models", bytes_hint: null };
}

/**
 * Concurrent sandbox calls of the one connection, each admitted at the egress door's open,
 * which refreshes the credential first when it is near its expiry.
 */
async function calls(r: Gated, many: number): Promise<(EgressOpened | EgressRefusal)[]> {
  const [{ id: connection }] = await r.sql("SELECT id FROM connections") as [{ id: string }];
  const binding = await leaseOf(r);
  return Promise.all(Array.from({ length: many },
                                () => r.stub.egressOpen(binding, listing(connection))));
}

/**
 * The owner's connections a run may be given now: each one an API-key run pinned to it starts
 * on (one that is not active and usable is no source for it, so its run waits).
 */
async function usable(r: Gated): Promise<string[]> {
  const rows = await r.sql("SELECT id FROM connections ORDER BY created_at, id") as
    { id: string }[];
  const given: string[] = [];
  for (const { id } of rows) {
    await defineAgent(r.stub, r.bind(), "main", { engine: "pi", pin: keyPin(id), scopes: [] });
    const run = await r.stub.agentSubmit({ ...r.bind(), control: r.bind().control ?? OPEN_RECORD },
                                         { message: "x", client_send_id: `u-${id}` });
    if (run.state !== "waiting") {
      given.push(id);
    }
  }
  return given;
}

describe("connecting a pasted key", () => {
  it("is prepared, sealed by the gateway, committed and listed without its blob",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-listed");
    const { connections } = await r.stub.connectionList(r.session());
    expect(connections).toHaveLength(1);
    const [listed] = connections;
    expect(listed).toMatchObject({ connection, kind: "api_key", provider: "anthropic",
                                   status: "active", version: 1, expires_at: null,
                                   provider_revoke_pending: false });
    expect(listed!.models).toEqual((await catalog(ANTHROPIC)).map((model) => model.id));
    expect(JSON.stringify(connections)).not.toContain("v1.");
    const [secret] = await secrets(r, connection);
    expect(secret!["version"]).toBe(1);
    expect(String(secret!["blob"]).startsWith(`v1.${String(secret!["kid"])}.`)).toBe(true);
  });

  it("is the owner's own act, in its live session, a refusal receipted", async () => {
    const r = await gated();
    const request = { source: "anthropic", kind: "api_key" as const, display_name: "Key",
                      provider: "anthropic", revocable: false };
    expect((await failure(() => r.stub.connectionPrepare(r.bind(), request))).message)
      .toBe("interactive owner session required");
    expect((await failure(() => r.stub.connectionPrepare(
      r.bind({ origin: MUSE, source: { kind: "mcp", ref: "conn-1" } }), request))).message)
      .toBe("only the owner may connect a model source");
    expect((await failure(() => r.stub.connectionList(r.bind()))).message)
      .toBe("interactive owner session required");
    const { receipts } = await r.stub.policyReceipts(r.bind());
    expect(receipts.filter((receipt) => receipt.kind === "refusal")).toHaveLength(3);
  });

  it("commits only a pending connection at its version, a sealed blob and valid models",
     async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name: "Key", provider: "anthropic",
      revocable: false });
    const sealed = await env.CONNECT.seal(r.name, prepared.connection, 1, "sk-x", ANTHROPIC);
    const models = (await catalog(ANTHROPIC)).slice(0, 2);
    const scope = await scopeOf(ANTHROPIC);
    const commit = (extra: Record<string, unknown>) => r.stub.connectionCommit(r.session(), {
      connection: prepared.connection, version: 1, blob: sealed.blob, kid: sealed.kid, models,
      egress: scope, ...extra } as never);
    for (const [extra, message] of [
      [{ version: 2 }, "no pending connection at this version"],
      [{ kid: "k9" }, "invalid sealed credential"],
      [{ blob: "plaintext-key" }, "invalid sealed credential"],
      [{ models: [{ id: "m" }] }, "invalid connection model"],
      [{ models: [models[0], models[0]] }, "invalid connection models"],
      [{ expires_at: Date.now() }, "an OAuth connection's expiry is epoch ms or null; a key " +
                                   "has none"],
      [{ extra: 1 },
       expect.stringMatching(/^invalid connection request: extra is not one of its fields; /)],
      [{ egress: undefined }, expect.stringMatching(
        /^invalid connection request: egress is undefined: send a value, or leave it out; /)],
      [{ egress: { base_url: "https://api.anthropic.com" } }, "invalid connection egress scope"],
      [{ egress: { ...scope, base_url: "https://api.openai.com" } },
       "invalid connection egress scope"],
      [{ egress: { ...scope, endpoints: Array.from({ length: 16 }, () => ({
         origin: "https://api.anthropic.com", paths: Array.from({ length: 64 }, (_, i) =>
           `/v1/${"p".repeat(200)}${i}`), methods: ["POST"] })) } },
       "invalid connection egress scope"],
    ] as const) {
      expect((await failure(() => commit(extra))).message).toEqual(message);
    }
    await r.sql("UPDATE connections SET pending_until = 1");
    expect((await failure(() => commit({}))).message).toBe("no pending connection at this version");
  });

  it("prepares at most the limit of live connections", async () => {
    const r = await gated();
    const request = { source: "anthropic", kind: "api_key" as const, display_name: "Key",
                      provider: "anthropic", revocable: false };
    for (let i = 0; i < CONNECTION_LIMITS.maxConnections; i++) {
      await r.stub.connectionPrepare(r.session(), request);
    }
    expect((await failure(() => r.stub.connectionPrepare(r.session(), request))).message)
      .toBe("the owner's connections are at their limit");
  });

  it("names a connection in as many characters as its row keeps, and refuses one more",
     async () => {
    const r = await gated();
    const prepare = (display_name: string) => r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name, provider: "anthropic",
      revocable: false });
    // Characters, as the row counts them: a pair of UTF-16 units is one.
    const widest = `${"\u{1F511}".repeat(CONNECTION_NAME_CHARS - 1)}k`;
    await prepare(widest);
    expect(await r.sql("SELECT display_name FROM connections")).toEqual([{ display_name: widest }]);
    expect((await failure(() => prepare(`${widest}k`))).message)
      .toBe(`display_name is 1 to ${CONNECTION_NAME_CHARS} printable characters`);
  });

  it("sweeps a pending connection never committed", async () => {
    const r = await gated();
    await r.stub.connectionPrepare(r.session(), { source: "anthropic", kind: "api_key",
                                                  display_name: "Key", provider: "anthropic",
                                                  revocable: false });
    await r.sql("UPDATE connections SET pending_until = ?", Date.now() / 1000 - 1);
    await lanes(r);
    expect(await r.sql("SELECT * FROM connections")).toEqual([]);
  });
});

describe("an OAuth flow", () => {
  async function begun(r: Gated, session: () => Binding = r.session) {
    const prepared = await r.stub.connectionPrepare(session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    return { connection: prepared.connection, ...prepared.flow! };
  }

  it("hands back the verifier of its challenge once, in the session that began it",
     async () => {
    const r = await gated();
    const flow = await begun(r);
    expect(flow.code_challenge_method).toBe("S256");
    const [row] = await r.sql("SELECT flow, session_id FROM connection_flows");
    expect(row!["flow"]).toBe(createHash("sha256").update(flow.state).digest("hex"));
    expect(JSON.stringify(row)).not.toContain(flow.state);
    // Another session of the same owner cannot finish it.
    const { session: other } = await r.stub.sessionOpen(
      r.bind({ authenticated_at: Math.floor(Date.now() / 1000) }));
    expect((await failure(() => r.stub.flowFinish(r.bind({ session: other }),
                                                  { state: flow.state }))).message)
      .toBe("no open connection flow for this state in this session");
    const finished = await r.stub.flowFinish(r.session(), { state: flow.state });
    expect(finished).toMatchObject({ connection: flow.connection, version: 1,
                                     redirect_uri: REDIRECT });
    expect(createHash("sha256").update(finished.verifier).digest("base64url"))
      .toBe(flow.code_challenge);
    expect((await failure(() => r.stub.flowFinish(r.session(), { state: flow.state }))).message)
      .toBe("no open connection flow for this state in this session");
    expect(await r.sql("SELECT status, verifier FROM connection_flows"))
      .toEqual([{ status: "used", verifier: null }]);
  });

  it("expires, and is swept at its expiry", async () => {
    const r = await gated();
    const flow = await begun(r);
    await r.sql("UPDATE connection_flows SET expires_at = 1");
    expect((await failure(() => r.stub.flowFinish(r.session(), { state: flow.state }))).message)
      .toBe("no open connection flow for this state in this session");
    await lanes(r);
    expect(await r.sql("SELECT * FROM connection_flows")).toEqual([]);
  });

  it("keeps at most the limit open, and a refused one leaves no pending connection",
     async () => {
    const r = await gated();
    for (let i = 0; i < CONNECTION_LIMITS.maxOpenFlows; i++) {
      await begun(r);
    }
    expect((await failure(() => begun(r))).message)
      .toBe("too many connection flows; finish or wait for one");
    expect(await r.sql("SELECT id FROM connections"))
      .toHaveLength(CONNECTION_LIMITS.maxOpenFlows);
  });

  it("begins with its connection, in one door: OAuth needs a redirect URI, a key none",
     async () => {
    const r = await gated();
    const base = { source: "openai-oauth", display_name: "OAuth", provider: "openai" };
    for (const [request, message] of [
      [{ ...base, kind: "oauth2", revocable: true },
       "an OAuth connection begins its flow at a redirect URI; a key has none"],
      [{ ...base, kind: "api_key", revocable: false, redirect_uri: REDIRECT },
       "an OAuth connection begins its flow at a redirect URI; a key has none"],
      [{ ...base, kind: "api_key", revocable: true },
       "revocable is a boolean, and false for a pasted key"],
      [{ ...base, kind: "oauth2", redirect_uri: REDIRECT },
       expect.stringMatching(/^invalid connection request: revocable is required; /)],
      [{ ...base, kind: "oauth2", revocable: "yes", redirect_uri: REDIRECT },
       "revocable is a boolean, and false for a pasted key"],
      [{ ...base, kind: "oauth2", revocable: true, redirect_uri: "http://tinyassets.io/cb" },
       "invalid redirect URI"],
    ] as const) {
      expect((await failure(() => r.stub.connectionPrepare(r.session(), request as never)))
        .message).toEqual(message);
    }
    expect(await r.sql("SELECT id FROM connections")).toEqual([]);
    expect(await r.sql("SELECT flow FROM connection_flows")).toEqual([]);
    const key = await r.stub.connectionPrepare(r.session(), {
      ...base, kind: "api_key", revocable: false });
    expect(key).not.toHaveProperty("flow");
  });

  it("is cancelled with every session by sessionCloseAll, so a late callback is refused",
     async () => {
    const r = await gated();
    const flows = [await begun(r), await begun(r)];
    const { session: other } = await r.stub.sessionOpen(
      r.bind({ authenticated_at: Math.floor(Date.now() / 1000) }));
    const theirs = await begun(r, () => r.bind({ session: other }));
    // Signing one session out cancels that session's flows only.
    expect(await r.stub.sessionClose(r.bind({ session: other }))).toEqual({ closed: 1 });
    expect((await r.sql("SELECT status FROM connection_flows ORDER BY created_at"))
      .map((row) => row["status"])).toEqual(["open", "open", "cancelled"]);
    expect(await r.stub.sessionCloseAll(r.bind())).toEqual({ closed: 1 });
    expect((await r.sql("SELECT status, verifier FROM connection_flows ORDER BY created_at"))
      .map((row) => [row["status"], row["verifier"]]))
      .toEqual([["cancelled", null], ["cancelled", null], ["cancelled", null]]);
    // The owner signs in again: the late callbacks still find no flow.
    const { session } = await r.stub.sessionOpen(
      r.bind({ authenticated_at: Math.floor(Date.now() / 1000) }));
    for (const flow of [...flows, theirs]) {
      expect((await failure(() => r.stub.flowFinish(r.bind({ session }),
                                                    { state: flow.state }))).message)
        .toBe("no open connection flow for this state in this session");
    }
  });

  it("connects through the gateway's exchange, the tokens only in the sealed blob",
     async () => {
    const r = await gated();
    const connection = await r.connectOAuth();
    const [listed] = (await r.stub.connectionList(r.session())).connections;
    expect(listed).toMatchObject({ connection, kind: "oauth2", status: "active", version: 1 });
    expect(listed!.expires_at).toBeGreaterThan(Date.now());
    // The tokens are in the blob alone: the gateway refreshes from it, and no row holds them.
    const [secret] = await secrets(r, connection);
    expect(await env.GATEWAY.refresh(r.name, connection, 1, secret!["blob"] as string))
      .toMatchObject({ version: 2 });
    expect(JSON.stringify(await r.sql("SELECT * FROM connections"))).not.toMatch(/rt-1|at-1/);
  });
});

describe("a revoke", () => {
  it("deletes an API key's blob in its own unit, and the connection is unusable at once",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-revoked");
    expect(await r.stub.connectionRevoke(r.session(), { connection }))
      .toEqual({ connection, revoked: true, provider_revoke: false });
    expect(await secrets(r, connection)).toEqual([]);
    expect(await usable(r)).toEqual([]);
    expect(await r.stub.connectionRevoke(r.session(), { connection }))
      .toEqual({ connection, revoked: false, provider_revoke: false });
    expect((await r.stub.connectionList(r.session())).connections[0])
      .toMatchObject({ status: "revoked", provider_revoke_pending: false });
  });

  it("queues an OAuth credential's provider revoke, which the lane sends, then deletes it",
     async () => {
    const r = await gated();
    const connection = await r.connectOAuth();
    const [held] = await secrets(r, connection);
    expect(await r.stub.connectionRevoke(r.session(), { connection }))
      .toEqual({ connection, revoked: true, provider_revoke: true });
    // Unusable at once, the blob kept only for the provider revoke, which the lane sends
    // (its job is due at once, so the runtime may already have run it).
    expect(await usable(r)).toEqual([]);
    await lanes(r);
    const sent = (await r.gateway.calls()).filter((call) => call.method === "revokeAtProvider");
    expect(sent.map((call) => call.args))
      .toEqual([[r.name, connection, 1, held!["blob"]]]);
    expect(await secrets(r, connection)).toEqual([]);
    expect((await r.stub.connectionList(r.session())).connections[0])
      .toMatchObject({ status: "revoked", provider_revoke_pending: false });
  });

  it("retries a provider revoke that fails, then deletes the blob anyway, with a notice",
     async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const blob = await tokensSealed("k2", r.name, prepared.connection, "rt-down");
    await r.stub.connectionCommit(r.session(), { connection: prepared.connection, version: 1,
                                                 blob, kid: "k2", models: [],
                                                 expires_at: null, egress: await scopeOf(OAUTH) });
    await r.stub.connectionRevoke(r.session(), { connection: prepared.connection });
    // The first attempt is due at once (the runtime may run it first); each later one waits.
    await lanes(r);
    expect((await r.sql("SELECT revoke_tries FROM connections"))[0]!["revoke_tries"]).toBe(1);
    for (let attempt = 2; attempt < CONNECTION_LIMITS.revokeTries; attempt++) {
      await r.sql("UPDATE connections SET revoke_due = 1");
      await lanes(r);
      expect((await r.sql("SELECT revoke_tries FROM connections"))[0]!["revoke_tries"])
        .toBe(attempt);
      expect(await secrets(r, prepared.connection)).toHaveLength(1);
    }
    await r.sql("UPDATE connections SET revoke_due = 1");
    await lanes(r);
    expect(await secrets(r, prepared.connection)).toEqual([]);
    const { notices } = await r.stub.noticeList(r.bind());
    expect(notices.map((notice) => notice.type)).toContain("connection_revoke_failed");
    expect((await r.sql("SELECT revoke_due FROM connections"))[0]!["revoke_due"]).toBeNull();
  });
});

describe("a credential its provider cannot be asked to revoke", () => {
  async function issued(r: Gated, revocable: boolean) {
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openrouter", kind: "oauth2", display_name: "Bought",
      provider: "anthropic", revocable, redirect_uri: REDIRECT });
    const blob = await keySealed("k2", r.name, prepared.connection, "sk-bought");
    return { connection: prepared.connection, blob };
  }

  it("is deleted in the revoke's unit, never claimed revocable, with a notice", async () => {
    const r = await gated();
    const { connection, blob } = await issued(r, false);
    const view = await r.stub.connectionCommit(r.session(), {
      connection, version: 1, blob, kid: "k2", models: [], expires_at: null,
      egress: await scopeOf(ANTHROPIC) });
    expect(view).toMatchObject({ status: "active", provider_revocable: false });
    expect(await r.stub.connectionRevoke(r.session(), { connection }))
      .toEqual({ connection, revoked: true, provider_revoke: false });
    expect(await secrets(r, connection)).toEqual([]);
    expect((await r.stub.connectionList(r.session())).connections[0])
      .toMatchObject({ status: "revoked", provider_revocable: false,
                       provider_revoke_pending: false });
    const { notices } = await r.stub.noticeList(r.bind());
    expect(notices.find((made) => made.type === "connection_revoke_unsupported")?.detail)
      .toContain("delete it at the provider");
  });

  it("leaves a pasted key without a notice: the owner holds it", async () => {
    const r = await gated();
    const connection = await r.connect("sk-mine");
    await r.stub.connectionRevoke(r.session(), { connection });
    expect((await r.stub.noticeList(r.bind())).notices).toEqual([]);
  });
});

describe("an issued credential whose setup check failed", () => {
  it("is committed in error, its blob kept for the lane's provider revoke", async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const blob = await tokensSealed("k2", r.name, prepared.connection, "rt-1");
    const view = await r.stub.connectionCommit(r.session(), {
      connection: prepared.connection, version: 1, blob, kid: "k2", models: [],
      expires_at: null, failed: "upstream_timeout" });
    expect(view).toMatchObject({ status: "error", provider_revoke_pending: true });
    expect(await usable(r)).toEqual([]);
    await lanes(r);
    const sent = (await r.gateway.calls()).filter((call) => call.method === "revokeAtProvider");
    expect(sent.map((call) => call.args))
      .toEqual([[r.name, prepared.connection, 1, blob]]);
    expect(await secrets(r, prepared.connection)).toEqual([]);
    expect((await r.stub.connectionList(r.session())).connections[0])
      .toMatchObject({ status: "error", provider_revoke_pending: false });
  });

  it("is never stored when it cannot be revoked, and the owner is told", async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openrouter", kind: "oauth2", display_name: "Bought",
      provider: "anthropic", revocable: false, redirect_uri: REDIRECT });
    const blob = await keySealed("k2", r.name, prepared.connection, "sk-bought");
    expect(await r.stub.connectionCommit(r.session(), {
      connection: prepared.connection, version: 1, blob, kid: "k2", models: [],
      expires_at: null, failed: "deadline" }))
      .toMatchObject({ status: "error", provider_revoke_pending: false });
    expect(await secrets(r, prepared.connection)).toEqual([]);
    const { notices } = await r.stub.noticeList(r.bind());
    expect(notices.find((made) => made.type === "connection_setup_failed")?.detail)
      .toMatch(/failed \(deadline\).*delete it at the provider/);
  });

  it("is refused with models, without a code, or for a pasted key", async () => {
    const r = await gated();
    const oauth = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const key = await r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name: "Key", provider: "anthropic",
      revocable: false });
    const models = (await catalog(ANTHROPIC)).slice(0, 1);
    for (const [connection, extra] of [
      [oauth.connection, { failed: "deadline", models }],
      [oauth.connection, { failed: "Not A Code", models: [] }],
      [key.connection, { failed: "deadline", models: [] }],
    ] as const) {
      const blob = await keySealed("k2", r.name, connection, "sk-x");
      expect((await failure(() => r.stub.connectionCommit(r.session(), {
        connection, version: 1, blob, kid: "k2", ...extra } as never))).message)
        .toBe("a failed setup commits an issued credential, its code and no models");
    }
  });
});

describe("a provider revoke and a refresh in flight", () => {
  /** An OAuth connection whose token is near expiry, its refresh held until released. */
  async function heldRefresh(r: Gated) {
    const connection = await r.connectOAuth(OAUTH, Date.now() + 60_000);
    await r.gateway.arm("refresh", { hold: "before" });
    const call = calls(r, 1).then(([answer]) => answer!);
    await r.gateway.held("refresh");
    return { connection, call, release: () => r.gateway.release("refresh") };
  }

  it("revokes the rotated tokens of a refresh that lands after the lane revoked the old",
     async () => {
    const r = await gated();
    const { connection, call, release } = await heldRefresh(r);
    const [old] = await secrets(r, connection);
    await r.stub.connectionRevoke(r.session(), { connection });
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "the old tokens' revoke");
    expect((await r.sql("SELECT revoke_due FROM connections"))[0]!["revoke_due"]).toBeNull();
    await release();
    expect(await call).toMatchObject({ ok: false, code: "egress_connection_refused" });
    // The rotated tokens are kept, and owed a revoke of their own.
    expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([2]);
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "the rotated tokens' revoke");
    const sent = (await r.gateway.calls())
      .filter((made) => made.method === "revokeAtProvider").map((made) => made.args as unknown[]);
    expect(sent.map((args) => args.slice(0, 3))).toEqual([[r.name, connection, 1],
                                                         [r.name, connection, 2]]);
    expect(sent[0]![3]).toBe(old!["blob"]);
  });

  it("revokes the newer tokens a refresh stored after the revoke, whenever the lane runs",
     async () => {
    const r = await gated();
    const { connection, call, release } = await heldRefresh(r);
    await r.stub.connectionRevoke(r.session(), { connection });
    // The lane's revoke is due at once: the runtime may send it before the refresh lands.
    await release();
    // The call that asked for the refresh finds its connection gone.
    expect(await call).toMatchObject({ ok: false, code: "egress_connection_refused" });
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "every owed revoke to be sent");
    const sent = (await r.gateway.calls())
      .filter((made) => made.method === "revokeAtProvider").map((made) => made.args as unknown[]);
    expect(sent.at(-1)?.slice(0, 3)).toEqual([r.name, connection, 2]);
    expect((await r.sql("SELECT revoke_due FROM connections"))[0]!["revoke_due"]).toBeNull();
  });

  it("asks again for tokens a refresh stored while the lane's revoke was in flight",
     async () => {
    const r = await gated();
    const { connection, call, release } = await heldRefresh(r);
    const [old] = await secrets(r, connection);
    await r.gateway.arm("revokeAtProvider", { hold: "before" });
    await r.stub.connectionRevoke(r.session(), { connection });
    // The lane sends the revoke of version 1, held, and the refresh lands meanwhile.
    await r.sql("UPDATE cf_agents_jobs SET time = 0");
    void runDurableObjectAlarm(r.stub).catch(() => false);
    const revokes = async () => (await r.gateway.calls())
      .filter((made) => made.method === "revokeAtProvider").map((made) => made.args as unknown[]);
    await until(async () => (await revokes()).length === 1, "the first revoke to be sent");
    await release();
    await call;
    await until(async () => (await secrets(r, connection))
      .some((row) => row["version"] === 2), "the refresh to land");
    await r.gateway.release("revokeAtProvider");
    // The revoke of version 1 settles, and the lane is owed one for version 2.
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "the newer tokens' revoke");
    const sent = await revokes();
    expect(sent[0]).toEqual([r.name, connection, 1, old!["blob"]]);
    expect(sent.at(-1)?.slice(0, 3)).toEqual([r.name, connection, 2]);
  });

  it("deletes the blob of a source with no revocation endpoint, with a notice that the " +
     "provider honours the token until it expires", async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const { revocation_endpoint: _none, ...oauth } = OAUTH.oauth!;
    const blob = await tokensSealed("k2", r.name, prepared.connection, "rt-1",
                                    { ...OAUTH, oauth });
    await r.stub.connectionCommit(r.session(), { connection: prepared.connection, version: 1,
                                                 blob, kid: "k2", models: [],
                                                 expires_at: null, egress: await scopeOf(OAUTH) });
    expect(await r.stub.connectionRevoke(r.session(), { connection: prepared.connection }))
      .toMatchObject({ provider_revoke: true });
    await lanes(r);
    expect(await secrets(r, prepared.connection)).toEqual([]);
    expect((await r.sql("SELECT revoke_due FROM connections"))[0]!["revoke_due"]).toBeNull();
    const { notices } = await r.stub.noticeList(r.bind());
    const notice = notices.find((made) => made.type === "connection_revoke_unsupported");
    expect(notice?.detail).toContain("honours its token until it expires");
    expect(notices.map((made) => made.type)).not.toContain("connection_revoke_failed");
  });
});

describe("the refresh lease", () => {
  it("refreshes an expiring OAuth credential once, however many calls need it", async () => {
    const r = await gated();
    const connection = await r.connectOAuth(OAUTH, Date.now() + 60_000);
    const answers = await calls(r, 4);
    // Every call was admitted with the refreshed token: the one refresh's rotation.
    expect(answers.map((answer) => answer.ok && answer.version)).toEqual([2, 2, 2, 2]);
    const made = (await r.gateway.calls()).map((call) => call.method);
    expect(made.filter((method) => method === "refresh")).toEqual(["refresh"]);
    const [row] = await r.sql("SELECT version, expires_at, lease_id, lease_until " +
                              "FROM connections");
    expect(row).toMatchObject({ version: 2, lease_id: null, lease_until: null });
    expect(row!["expires_at"]).toBeGreaterThan(Date.now() + 1_000_000);
    const [secret] = await secrets(r, connection);
    expect(answers.map((answer) => answer.ok && answer.blob)).toEqual(Array(4).fill(
      secret!["blob"]));
    // And it is the refresh's, sealed for version 2.
    expect(await opensRetired(r.name, connection, 2, secret!["blob"] as string)).toBe(true);
    // Fresh now: the next calls refresh nothing.
    await calls(r, 2);
    expect((await r.gateway.calls()).map((call) => call.method)
      .filter((method) => method === "refresh")).toEqual(["refresh"]);
  });

  it("takes over a lease a dead instance held, and refreshes once", async () => {
    const r = await gated();
    await r.connectOAuth(OAUTH, Date.now() + 60_000);
    await r.sql("UPDATE connections SET lease_id = 'dead', lease_until = ?", Date.now() + 60_000);
    await evictDurableObject(r.stub);
    const answers = await calls(r, 2);
    expect(answers.map((answer) => answer.ok && answer.version)).toEqual([2, 2]);
    expect((await r.sql("SELECT version FROM connections"))[0]!["version"]).toBe(2);
  });

  it("fails every waiting call loudly when the provider refuses the refresh, and the " +
     "connection until the owner reconnects", async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const blob = await tokensSealed("k2", r.name, prepared.connection, "rt-dead");
    await r.stub.connectionCommit(r.session(), {
      connection: prepared.connection, version: 1, blob, kid: "k2",
      models: await catalog(OPENAI), expires_at: Date.now() + 60_000, egress: await scopeOf(OAUTH) });
    const answers = await calls(r, 3);
    expect(answers.map((answer) => !answer.ok && answer.code)).toEqual(Array(3).fill(
      "egress_connection_refused"));
    expect((await r.gateway.calls()).map((call) => call.method)
      .filter((method) => method === "refresh")).toEqual(["refresh"]);
    expect(await r.sql("SELECT status, lease_id FROM connections"))
      .toEqual([{ status: "error", lease_id: null }]);
  });
});

describe("a refresh that lands on a changed connection", () => {
  it.each([
    ["failed meanwhile, as a refused grant leaves it", "UPDATE connections SET status = 'error'",
     { status: "error", version: 1, lease_id: null }],
    ["at a version it was not refreshed from", "UPDATE connections SET version = 7",
     { status: "active", version: 7, lease_id: null }],
    ["under a lease another holder took over", "UPDATE connections SET lease_id = 'other'",
     { status: "active", version: 1, lease_id: "other" }],
  ])("is dropped when the connection %s, and its own lease with it", async (_what, change,
                                                                             after) => {
    const r = await gated();
    const connection = await r.connectOAuth(OAUTH, Date.now() + 60_000);
    await r.gateway.arm("refresh", { hold: "before" });
    const call = calls(r, 1);
    await r.gateway.held("refresh");
    expect((await r.sql("SELECT lease_id FROM connections"))[0]!["lease_id"]).not.toBeNull();
    await r.sql(change);
    await r.gateway.release("refresh");
    await call;
    expect(await r.sql("SELECT status, version, lease_id FROM connections")).toEqual([after]);
    // The refreshed tokens were never stored.
    expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([1]);
  });
});

describe("a credential", () => {
  it("is refused as expired when its refresh came back already past its expiry", async () => {
    const r = await gated();
    // Near its expiry, on a refresh token the provider answers with a token that lives one
    // second (the fake's `rt-lapsed`); the refresh's answer held at the gate while the
    // object's clock passes that second, so it lands already past its expiry.
    const connection = (await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT })).connection;
    const soon = Date.now() + 60_000;
    await r.stub.connectionCommit(r.session(), {
      connection, version: 1, kid: "k2", models: await catalog(OPENAI), expires_at: soon,
      egress: await scopeOf(OAUTH),
      blob: await tokensSealed("k2", r.name, connection, "rt-lapsed") });
    await r.gateway.arm("refresh", { hold: "after" });
    const calling = calls(r, 1);
    await r.gateway.held("refresh");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5_000 });
    await r.gateway.release("refresh");
    const [answer] = await calling;
    expect(answer).toMatchObject({ ok: false, code: "egress_connection_refused" });
    expect(await r.sql("SELECT state, code FROM egress_reservations"))
      .toEqual([{ state: "refused", code: "egress_connection_refused" }]);
  });
});

/**
 * Every model record the gateway's setup check lists from pi-ai's built-in catalogs, as an
 * owner is handed them: each catalog asked by its provider and an API the gateway runs
 * (`catalog`). The gateway lists a catalog by those two, whatever its base URL, so each is
 * asked at one.
 */
function servedRecords(): Promise<{ name: string; models: ModelRecord[] }[]> {
  SERVED ??= Promise.all([...new Set(builtinProviders().flatMap((provider) =>
    provider.getModels().filter((model) => supportedApis().includes(model.api))
      .map((model) => `${provider.id} ${model.api}`)))].map(async (served) => {
    const [provider, api] = served.split(" ") as [string, string];
    const models = await catalog({
      upstream: { provider, apis: [{ api, base_url: "https://catalog.test/v1" }],
                  auth: { header: "authorization", scheme: "Bearer" } },
      endpoints: [{ origin: "https://catalog.test", paths: ["/v1/*"], methods: ["GET", "POST"] }],
    });
    return { name: `${provider}.${api}`, models };
  }));
  return SERVED;
}

let SERVED: ReturnType<typeof servedRecords> | undefined;

/** A JSON text's bytes, as the object bounds a record by. */
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * A record of exactly `bytes` bytes as JSON, named `id`: a thinking map and price tiers, then
 * its name (three-byte characters and one-byte ones, at most 200), padded to it.
 */
function sized(bytes: number, id: string): ModelRecord {
  const record = (name: string, tiers: number): ModelRecord => ({
    id, api: "anthropic-messages", name, reasoning: true,
    thinkingLevelMap: { off: "none", minimal: null, low: "low", medium: "medium", high: "high",
                        xhigh: "xhigh", max: "max" },
    input: ["text", "image"], contextWindow: 200_000, maxTokens: 64_000,
    cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75,
            ...tiers === 0 ? {} : { tiers: Array.from({ length: tiers }, (_, at) => ({
              inputTokensAbove: 1000 * (at + 1), input: 6, output: 22.5, cacheRead: 0.6,
              cacheWrite: 7.5 })) } },
  });
  for (let tiers = 0; tiers <= 16; tiers++) {
    const rest = bytes - bytesOf(record("", tiers));
    const wide = Math.min(Math.floor(rest / 3), 100);
    if (rest >= 1 && rest - 3 * wide <= 100) {
      return record("\u20ac".repeat(wide) + "n".repeat(rest - 3 * wide), tiers);
    }
  }
  throw new Error(`no record of ${bytes} bytes`);
}

describe("the largest built-in catalog", () => {
  it("connects on every API of its provider, found by a scan of pi-ai's providers, each " +
     "record within half the record's bound", async () => {
    // Each provider's records on every API the gateway runs, as one connection reads them.
    const byProvider = new Map<string, { apis: Map<string, string>; count: number }>();
    for (const provider of builtinProviders()) {
      for (const model of provider.getModels()) {
        if (supportedApis().includes(model.api)) {
          const seen = byProvider.get(provider.id) ?? { apis: new Map(), count: 0 };
          seen.apis.set(model.api, seen.apis.get(model.api) ?? model.baseUrl);
          byProvider.set(provider.id, { apis: seen.apis, count: seen.count + 1 });
        }
      }
    }
    const [provider, largest] = [...byProvider].reduce((a, b) => (b[1].count > a[1].count ? b : a));
    expect(largest.count).toBeGreaterThan(256);
    expect(largest.count * 2).toBeLessThanOrEqual(CONNECTION_LIMITS.maxModels);
    const origin = new URL([...largest.apis.values()][0]!).origin;
    const record: Source = {
      upstream: { provider,
                  apis: [...largest.apis].map(([api, base_url]) => ({ api, base_url })),
                  auth: { header: "authorization", scheme: "Bearer" } },
      endpoints: [{ origin, paths: ["/*"], methods: ["GET", "POST"] }],
    };
    const listed = await catalog(record);
    expect(listed).toHaveLength(largest.count);
    expect(new Set(listed.map((model) => model.api))).toEqual(new Set(largest.apis.keys()));
    // Every record of every built-in catalog, as the gateway lists it, within half the bound.
    const widest = Math.max(...(await servedRecords()).flatMap(({ models }) =>
      models.map(bytesOf)));
    expect(widest * 2).toBeLessThanOrEqual(MODEL_RECORD_MAX);
    expect(JSON.stringify(listed)).toContain("thinkingLevelMap");
    const r = await gated();
    const connection = await r.connect("sk-large", record, "Large", listed);
    expect((await r.stub.connectionList(r.session())).connections[0])
      .toMatchObject({ connection, status: "active" });
    expect((await r.stub.connectionList(r.session())).connections[0]!.models)
      .toHaveLength(largest!.count);
  });
});

/**
 * The lane's first read of each of the next `connections` connections refused, so each keeps
 * its commit's records (the next is an hour later).
 */
function unread(r: Gated, connections: number): Promise<void> {
  return r.gateway.arm("models", { refuse: { code: "internal", message: "internal" } },
                       connections);
}

describe("a connected model's record", () => {
  /** Commit `models` on a fresh pending connection; the refusal's message, or null. */
  async function committed(r: Gated, models: unknown[]): Promise<string | null> {
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name: "Key", provider: "anthropic",
      revocable: false });
    const sealed = await env.CONNECT.seal(r.name, prepared.connection, 1, "sk-x", ANTHROPIC);
    return r.stub.connectionCommit(r.session(), { connection: prepared.connection, version: 1,
                                                  blob: sealed.blob, kid: sealed.kid,
                                                  models: models as ModelRecord[],
                                                  egress: await scopeOf(ANTHROPIC) })
      .then(() => null, (error: Error) => error.message);
  }

  it("is kept whole for every model of every built-in catalog", async () => {
    const records = (await servedRecords()).flatMap(({ name, models }) =>
      models.map((model, i) => ({ ...model, id: `${name}.${i}` })));
    expect(records.length).toBeGreaterThan(CONNECTION_LIMITS.maxModels);
    const r = await gated();
    await unread(r, Math.ceil(records.length / CONNECTION_LIMITS.maxModels));
    for (let at = 0; at < records.length; at += CONNECTION_LIMITS.maxModels) {
      expect(await committed(r, records.slice(at, at + CONNECTION_LIMITS.maxModels))).toBeNull();
    }
    const kept = await r.sql("SELECT record FROM connection_records ORDER BY model");
    expect(kept.map(({ record }) => JSON.parse(String(record))))
      .toEqual(records.sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(await r.sql("SELECT COUNT(*) AS n FROM connections WHERE models != '[]'"))
      .toEqual([{ n: 0 }]);
  });

  it("keeps a record of MODEL_RECORD_MAX bytes, and refuses one a byte past it", async () => {
    const r = await gated();
    await unread(r, 1);
    expect(await committed(r, [sized(MODEL_RECORD_MAX, "m/at-bound")])).toBeNull();
    expect(await committed(r, [sized(MODEL_RECORD_MAX + 1, "m/past-bound")]))
      .toBe("invalid connection model");
    expect(await r.sql("SELECT model, length(CAST(record AS BLOB)) AS bytes " +
                       "FROM connection_records"))
      .toEqual([{ model: "m/at-bound", bytes: MODEL_RECORD_MAX }]);
  });

  it("keeps maxModels at the record's bound on each connection, up to maxModelsKept across " +
     "them, and refuses one more", { tags: ["large"] }, async () => {
    const { maxModels, maxModelsKept } = CONNECTION_LIMITS;
    const full = (at: number) => Array.from({ length: maxModels }, (_, i) =>
      sized(MODEL_RECORD_MAX, `m/${at}.${String(i).padStart(4, "0")}`));
    const r = await gated();
    await unread(r, maxModelsKept / maxModels);
    expect(await committed(r, [...full(0), sized(MODEL_RECORD_MAX, "m/one-more")]))
      .toBe("invalid connection models");
    for (let at = 0; at < maxModelsKept / maxModels; at++) {
      expect(await committed(r, full(at))).toBeNull();
    }
    expect(await committed(r, [sized(MODEL_RECORD_MAX, "m/one-more")])).toBe(
      "the owner's connections keep their limit of models; revoke one to connect another");
    expect(await r.sql("SELECT COUNT(*) AS n, SUM(length(CAST(record AS BLOB))) AS bytes " +
                       "FROM connection_records"))
      .toEqual([{ n: maxModelsKept, bytes: maxModelsKept * MODEL_RECORD_MAX }]);
    expect((await r.stub.connectionList(r.session())).connections
      .filter((one) => one.status === "active").map((one) => one.models.length))
      .toEqual(Array(maxModelsKept / maxModels).fill(maxModels));
  });

  it.each([
    ["an unknown field", { compat: {} }],
    ["the gateway's own field", { baseUrl: "https://api.anthropic.com" }],
    ["an unknown thinking level", { thinkingLevelMap: { extreme: "x" } }],
    ["a thinking value of another type", { thinkingLevelMap: { high: 1 } }],
    ["a cache lifetime of zero", { promptCache: { short: 0 } }],
    ["an unknown input limit", { inputLimits: { maxTokens: 1 } }],
    ["a request byte limit of zero", { inputLimits: { maxRequestBytes: 0 } }],
    ["an unknown image limit", { inputLimits: { images: { maxSize: 1 } } }],
    ["a fractional image count", { inputLimits: { images: { maxPerMessage: 1.5 } } }],
    ["a JPEG quality past 100", { inputLimits: { images: { resize: { jpegQuality: 101 } } } }],
    ["an unknown resize field", { inputLimits: { images: { resize: { dpi: 72 } } } }],
    ["no tiers in a tier list", { cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0,
                                          tiers: [] } }],
    ["a tier with no threshold", { cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0,
      tiers: [{ input: 2, output: 2, cacheRead: 0, cacheWrite: 0 }] } }],
    ["a tier at a negative price", { cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0,
      tiers: [{ inputTokensAbove: 1, input: -2, output: 2, cacheRead: 0, cacheWrite: 0 }] } }],
    ["a cost with an unknown rate", { cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0,
                                              cacheWrite1h: 2 } }],
    ["a context window of zero", { contextWindow: 0 }],
    // The one checker (`contract/src/model-record.ts`) is the stricter of the owner's and the
    // gateway's on every rule: the owner's bound in UTF-16 units, the gateway's on the rest.
    ["a name past 200 UTF-16 units", { name: "\u{1F600}".repeat(150) }],
    ["an empty name", { name: "" }],
    ["a control character in its name", { name: "a\u0007b" }],
    ["no input type", { input: [] }],
    ["a repeated input type", { input: ["text", "text"] }],
  ])("refuses a model with %s", async (_what, change) => {
    const r = await gated();
    const [model] = await catalog(ANTHROPIC);
    expect(await committed(r, [{ ...model, ...change }])).toBe("invalid connection model");
  });
});

describe("a blob resealed under the active kid", () => {
  async function oldKid(r: Gated) {
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name: "Old", provider: "anthropic",
      revocable: false });
    const blob = await keySealed("k1", r.name, prepared.connection, "sk-old");
    await r.stub.connectionCommit(r.session(), { connection: prepared.connection, version: 1,
                                                 blob, kid: "k1",
                                                 models: await catalog(ANTHROPIC),
                                                 egress: await scopeOf(ANTHROPIC) });
    return prepared.connection;
  }

  /** Each admitted call settled with the blob the gateway resealed from it; those reseals. */
  async function settled(r: Gated, binding: Binding, answers: (EgressOpened | EgressRefusal)[]) {
    const handed: Resealed[] = [];
    for (const answer of answers) {
      if (!answer.ok) {
        throw new Error(`refused ${answer.code}`);
      }
      const resealed = await env.GATEWAY.reseal(r.name, answer.connection, answer.version,
                                                answer.blob);
      await r.stub.egressSettle(binding, { reservation: answer.reservation, outcome: "complete",
                                           status: 200, bytes: 1, spend: { state: "failed" },
                                           resealed });
      handed.push(resealed);
    }
    return handed;
  }

  it("is stored by compare-and-swap: concurrent reseals keep one, at the next version",
     async () => {
    const r = await gated();
    const connection = await oldKid(r);
    const binding = await sandboxOf(r);
    const answers = await Promise.all([1, 2, 3].map(() =>
      r.stub.egressOpen(binding, listing(connection))));
    expect(answers.map((answer) => answer.ok && answer.version)).toEqual([1, 1, 1]);
    const resealed = await settled(r, binding, answers);
    const rows = await secrets(r, connection);
    expect(rows.map((row) => [row["version"], row["kid"]])).toEqual([[2, "k2"]]);
    expect(resealed.map((each) => each.blob)).toContain(rows[0]!["blob"]);
    expect((await r.sql("SELECT version FROM connections"))[0]!["version"]).toBe(2);
    // The next call carries the resealed blob.
    expect((await r.stub.egressOpen(binding, listing(connection)))).toMatchObject({
      ok: true, version: 2, blob: rows[0]!["blob"] });
  });

  it("never overwrites tokens a refresh stored while its call was in flight", async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT });
    const connection = prepared.connection;
    const far = Date.now() + 86_400_000;
    const blob = await tokensSealed("k1", r.name, connection, "rt-1");
    await r.stub.connectionCommit(r.session(), { connection, version: 1, blob, kid: "k1",
                                                 models: await catalog(OPENAI), expires_at: far,
                                                 egress: await scopeOf(OAUTH) });
    const binding = await sandboxOf(r);
    // A call in flight on version 1, under the old kid: its settle carries a reseal.
    const slow = await r.stub.egressOpen(binding, listing(connection));
    expect(slow).toMatchObject({ ok: true, version: 1 });
    // The token nears expiry, and another call refreshes it to version 2.
    await r.sql("UPDATE connections SET expires_at = ?", Date.now() + 60_000);
    const refreshed = await r.stub.egressOpen(binding, listing(connection));
    expect(refreshed).toMatchObject({ ok: true, version: 2 });
    await settled(r, binding, [slow]);
    const rows = await secrets(r, connection);
    expect(rows.map((row) => [row["version"], row["kid"]])).toEqual([[2, "k2"]]);
    // The refresh's blob, sealed for version 2, not the reseal's.
    expect(rows[0]!["blob"]).toBe(refreshed.ok && refreshed.blob);
    expect(await opensRetired(r.name, connection, 2, rows[0]!["blob"] as string)).toBe(true);
  });

  it("is dropped while a refresh holds the lease", async () => {
    const r = await gated();
    const connection = await oldKid(r);
    const binding = await sandboxOf(r);
    const answer = await r.stub.egressOpen(binding, listing(connection));
    await r.sql("UPDATE connections SET lease_id = 'refreshing', lease_until = ?",
                Date.now() + 60_000);
    await settled(r, binding, [answer]);
    expect((await secrets(r, connection)).map((row) => [row["version"], row["kid"]]))
      .toEqual([[1, "k1"]]);
  });

  it("malformed, is the gateway's bug said aloud, never a lost swap; the call still settles",
     async () => {
    const r = await gated();
    const connection = await oldKid(r);
    const binding = await sandboxOf(r);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // A reseal's shape: a blob sealed under its kid (the stored one's, under k1).
    const [{ blob }] = await secrets(r, connection) as [{ blob: string }];
    const good = { blob, kid: "k1", version: 2 };
    for (const resealed of [{ blob: 1 }, { ...good, kid: "k2" }, { ...good, version: "2" },
                            { ...good, extra: 1 }, { ...good, version: 3 }]) {
      const answer = await r.stub.egressOpen(binding, listing(connection));
      expect(answer.ok).toBe(true);
      expect(await r.stub.egressSettle(binding, {
        reservation: answer.ok ? answer.reservation : "", outcome: "complete", status: 200,
        bytes: 1, spend: { state: "failed" }, resealed })).toEqual({ settled: true });
    }
    expect((await secrets(r, connection)).map((row) => [row["version"], row["kid"]]))
      .toEqual([[1, "k1"]]);
    // All five are of the wrong shape, a blob not under its kid and a version past the next
    // among them, and each is logged.
    expect(logged.mock.calls.filter(([line]) =>
      line === "a resealed blob the egress door handed back was malformed")).toHaveLength(5);
  });
});

describe("the platform's reseal sweep", () => {
  const platform = (r: Gated): Binding => ({ owner: r.name, caller: PLATFORM_CALLER,
                                             origin: null });
  const kids = async (r: Gated) => (await r.sql(
    "SELECT connection_id, version, kid FROM connection_secrets ORDER BY connection_id"))
    .map((row) => [row["connection_id"], row["version"], row["kid"]]);
  /** An API key connection committed with a blob sealed under `kid`. */
  const keyUnder = async (r: Gated, kid: "k1" | "k2") => {
    const { connection } = await r.stub.connectionPrepare(r.session(), {
      source: "anthropic", kind: "api_key", display_name: "Key", provider: "anthropic",
      revocable: false });
    await r.stub.connectionCommit(r.session(), {
      connection, version: 1, kid, models: await catalog(ANTHROPIC),
      egress: await scopeOf(ANTHROPIC), blob: await keySealed(kid, r.name, connection,
                                                              `sk-${kid}`) });
    return connection;
  };

  it("reseals an idle blob under an older kid, and leaves one under the active kid",
     async () => {
    const r = await gated();
    const idle = await keyUnder(r, "k1");
    const current = await keyUnder(r, "k2");
    expect((await failure(() => r.stub.gatewayReseal(r.bind()))).message).toBe(PLATFORM_ONLY);
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 1, left: 0, kid: "k2" });
    const swept = [[idle, 2, "k2"], [current, 1, "k2"]]
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
    expect(await kids(r)).toEqual(swept);
    const [row] = await secrets(r, idle);
    expect(await opensRetired(r.name, idle, 2, row!["blob"] as string)).toBe(true);
    // Nothing is left under the older kid: a second sweep reseals nothing.
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 0, left: 0, kid: "k2" });
    expect(await kids(r)).toEqual(swept);
  });

  it("counts a blob the gateway refuses left, and reseals the other all the same", async () => {
    const r = await gated();
    const [a, b] = [await keyUnder(r, "k1"), await keyUnder(r, "k1")].sort();
    // The first's blob is the second's: it opens for no binding of its own.
    await r.sql("UPDATE connection_secrets SET blob = (SELECT blob FROM connection_secrets " +
                "WHERE connection_id = ?) WHERE connection_id = ?", b!, a!);
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 1, left: 1, kid: "k2" });
    expect(await kids(r)).toEqual([[a, 1, "k1"], [b, 2, "k2"]]);
  });

  it("fails on a reseal the gateway handed misshapen, so no kid leaves the ring on its bug",
     async () => {
    const r = await gated();
    const connection = await keyUnder(r, "k1");
    const [row] = await secrets(r, connection);
    await r.gateway.arm("reseal", { answer: { blob: row!["blob"], kid: "k2", version: "2" } });
    expect((await failure(() => r.stub.gatewayReseal(platform(r)))).message)
      .toBe("invalid resealed credential");
    expect(await kids(r)).toEqual([[connection, 1, "k1"]]);
  });

  it("fails on a misshapen reseal of a blob already under the active kid, its version too",
     async () => {
    const r = await gated();
    const connection = await keyUnder(r, "k2");
    const [row] = await secrets(r, connection);
    // Under the active kid, with a version past the next: no kid comparison skips the check.
    await r.gateway.arm("reseal", { answer: { blob: row!["blob"], kid: "k2", version: 3 } });
    expect((await failure(() => r.stub.gatewayReseal(platform(r)))).message)
      .toBe("invalid resealed credential");
    expect(await kids(r)).toEqual([[connection, 1, "k2"]]);
  });

  it("leaves a blob a refresh holds, and counts it left for the next sweep", async () => {
    const r = await gated();
    const connection = await keyUnder(r, "k1");
    await r.sql("UPDATE connections SET lease_id = 'refreshing', lease_until = ?",
                Date.now() + 60_000);
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 0, left: 1, kid: "k2" });
    expect(await kids(r)).toEqual([[connection, 1, "k1"]]);
    await r.sql("UPDATE connections SET lease_id = NULL, lease_until = NULL");
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 1, left: 0, kid: "k2" });
    expect(await kids(r)).toEqual([[connection, 2, "k2"]]);
  });

  it("reseals a blob kept for its provider revoke, and the revoke is sent for it too",
     async () => {
    const r = await gated();
    const connection = (await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT })).connection;
    const far = Date.now() + 86_400_000;
    await r.stub.connectionCommit(r.session(), {
      connection, version: 1, kid: "k1", models: await catalog(OPENAI), expires_at: far,
      egress: await scopeOf(OAUTH), blob: await tokensSealed("k1", r.name, connection, "rt-1") });
    await r.gateway.arm("revokeAtProvider", { hold: "before" });
    await r.stub.connectionRevoke(r.session(), { connection });
    // The lane sends the revoke of version 1, held, and the sweep reseals meanwhile.
    await r.sql("UPDATE cf_agents_jobs SET time = 0");
    void runDurableObjectAlarm(r.stub).catch(() => false);
    const revokes = async () => (await r.gateway.calls())
      .filter((made) => made.method === "revokeAtProvider").map((made) => made.args as unknown[]);
    await until(async () => (await revokes()).length === 1, "the first revoke to be sent");
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 1, left: 0, kid: "k2" });
    expect(await kids(r)).toEqual([[connection, 2, "k2"]]);
    await r.gateway.release("revokeAtProvider");
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "the resealed blob's revoke");
    expect((await revokes()).map((sent) => sent.slice(0, 3)))
      .toEqual([[r.name, connection, 1], [r.name, connection, 2]]);
  });

  it("leaves a revoked connection's kept blob while its refresh is in flight, so the " +
     "rotated tokens are kept for the provider revoke", async () => {
    const r = await gated();
    const connection = (await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT })).connection;
    const soon = Date.now() + 60_000;
    await r.stub.connectionCommit(r.session(), {
      connection, version: 1, kid: "k1", models: await catalog(OPENAI), expires_at: soon,
      egress: await scopeOf(OAUTH), blob: await tokensSealed("k1", r.name, connection, "rt-1") });
    await r.gateway.arm("refresh", { hold: "before" });
    // The lane's provider revoke is held, so the kept blob stays for the sweep.
    await r.gateway.arm("revokeAtProvider", { hold: "before" });
    const calling = calls(r, 1).then(() => undefined, () => undefined);
    await until(async () => (await r.sql("SELECT lease_id FROM connections"))[0]!["lease_id"]
      !== null, "the lease to be taken");
    await r.stub.connectionRevoke(r.session(), { connection });
    // The revoke cleared the row's lease: only this instance's refresh still holds the blob.
    expect(await r.sql("SELECT status, lease_id FROM connections"))
      .toEqual([{ status: "revoked", lease_id: null }]);
    expect(await r.stub.gatewayReseal(platform(r))).toEqual({ resealed: 0, left: 1, kid: "k2" });
    expect(await kids(r)).toEqual([[connection, 1, "k1"]]);
    await r.gateway.release("refresh");
    await calling;
    await until(async () => (await kids(r))[0]?.[1] === 2, "the refreshed tokens to be kept");
    // The refresh's tokens, at version 2 under the active kid: the sweep resealed none.
    const [row] = await secrets(r, connection);
    expect(await opensRetired(r.name, connection, 2, row!["blob"] as string)).toBe(true);
    await r.gateway.release("revokeAtProvider");
  });

  it("never brings back a blob its provider revoke deleted while the gateway resealed it",
     async () => {
    const r = await gated();
    const connection = (await r.stub.connectionPrepare(r.session(), {
      source: "openai-oauth", kind: "oauth2", display_name: "OAuth", provider: "openai",
      revocable: true, redirect_uri: REDIRECT })).connection;
    const far = Date.now() + 86_400_000;
    await r.stub.connectionCommit(r.session(), {
      connection, version: 1, kid: "k1", models: await catalog(OPENAI), expires_at: far,
      egress: await scopeOf(OAUTH), blob: await tokensSealed("k1", r.name, connection, "rt-1") });
    await r.gateway.arm("reseal", { hold: "after" });
    await r.gateway.arm("revokeAtProvider", { hold: "before" });
    await r.stub.connectionRevoke(r.session(), { connection });
    // The sweep reads the kept blob and waits on its reseal; the lane's revoke deletes it.
    const sweep = r.stub.gatewayReseal(platform(r));
    await r.gateway.held("reseal");
    // The lane's revoke, sent (by the runtime's alarm, or this one) and held, let go.
    await r.sql("UPDATE cf_agents_jobs SET time = 0");
    void runDurableObjectAlarm(r.stub).catch(() => false);
    await r.gateway.held("revokeAtProvider");
    await r.gateway.release("revokeAtProvider");
    await until(async () => {
      await lanes(r);
      return (await secrets(r, connection)).length === 0;
    }, "the provider revoke");
    await r.gateway.release("reseal");
    expect(await sweep).toEqual({ resealed: 0, left: 1, kid: "k2" });
    expect(await secrets(r, connection)).toEqual([]);
  });
});

describe("what a key can pay for", () => {
  /** OpenRouter's record, which says how its key reports what it pays for. */
  const OPENROUTER = "openrouter";
  const pays = async (r: Gated) => (await r.stub.connectionList(r.session())).connections
    .map((view) => view.pays);
  const kept = (r: Gated) => r.sql("SELECT pays, due IS NOT NULL AS due FROM connection_credit");
  const told = async (r: Gated) => (await r.stub.noticeList(r.bind())).notices
    .filter((notice) => notice.type === "connection_free_only").length;

  it("is read once a connection is active, and read again while its key pays for nothing",
     async () => {
    const r = await gated();
    await r.gateway.arm("credit", { answer: { pays: false } });
    await r.connect("sk-good", bundled(OPENROUTER), "OpenRouter", undefined, OPENROUTER);
    await lanes(r);
    expect(await pays(r)).toEqual([false]);
    expect(await kept(r)).toEqual([{ pays: 0, due: 1 }]);
    expect(await told(r)).toBe(1);
    // The read its record names, with the connection's blob.
    const [sent] = (await r.gateway.calls()).filter((call) => call.method === "credit");
    expect((sent!.args as unknown[])[4]).toEqual({ url: "https://openrouter.ai/api/v1/key",
                                                   none_when: expect.any(Array) });
    // Credit bought: the next read says it pays, and nothing is read again.
    await r.gateway.arm("credit", { answer: { pays: true } });
    await r.sql("UPDATE connection_credit SET due = 0");
    await lanes(r);
    expect(await pays(r)).toEqual([true]);
    expect(await kept(r)).toEqual([{ pays: 1, due: 0 }]);
  });

  it("is never read for a source that reports nothing, and goes with its revoke", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await lanes(r);
    expect(await pays(r)).toEqual([null]);
    expect(await kept(r)).toEqual([{ pays: null, due: 0 }]);
    expect((await r.gateway.calls()).filter((call) => call.method === "credit")).toEqual([]);
    await r.stub.connectionRevoke(r.session(), { connection });
    expect(await kept(r)).toEqual([]);
  });

  it("is learned from a refused call, on a connection whose blob reaches no read too (its " +
     "record reaches further than it was sealed for)", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENAI, "OpenRouter", undefined, OPENROUTER);
    // Its sealed endpoints hold no read: nothing is sent, and nothing is read again.
    await lanes(r);
    expect(await pays(r)).toEqual([null]);
    expect(await kept(r)).toEqual([{ pays: null, due: 0 }]);
    const binding = await sandboxOf(r);
    const settle = async (status: number) => {
      const answer = await r.stub.egressOpen(binding, listing(connection));
      if (!answer.ok) {
        throw new Error(`refused ${answer.code}`);
      }
      await r.stub.egressSettle(binding, { reservation: answer.reservation, outcome: "complete",
                                           status, bytes: 1, spend: { state: "failed" } });
    };
    // A rate limit says nothing of credit; the record's payment refusal does.
    await settle(429);
    expect(await pays(r)).toEqual([null]);
    await settle(402);
    expect(await pays(r)).toEqual([false]);
    expect(await told(r)).toBe(1);
    await settle(402);
    expect(await told(r)).toBe(1);
    // Its recheck, with no read on its blob: the mark lapses, so credit bought is seen.
    expect(await kept(r)).toEqual([{ pays: 0, due: 1 }]);
    await r.sql("UPDATE connection_credit SET due = 0");
    await lanes(r);
    expect(await pays(r)).toEqual([null]);
    expect(await kept(r)).toEqual([{ pays: null, due: 0 }]);
  });
});

describe("the platform's probe of a run", () => {
  it("names the limit its vendor refused the run's model calls for, as their settles stated " +
     "it: none until one is refused, the account's over an upstream provider's", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const [model] = await catalog(ANTHROPIC);
    const binding = await sandboxOf(r);
    const probed = async () => (await r.stub.probeState({ owner: r.name,
                                                          caller: PLATFORM_CALLER,
                                                          origin: null }, { run_id: RUN })).run;
    // A model call, reserved as the gateway's parse reserves one: only its refusal says whose.
    const settled = async (spend: Record<string, unknown>) => {
      const answer = await r.stub.egressOpen(binding, { run: RUN, connection, method: "POST",
                                                        path: "/v1/messages", bytes_hint: 120 });
      if (!answer.ok) {
        throw new Error(`refused ${answer.code}`);
      }
      expect(await r.stub.egressReserve(binding, { reservation: answer.reservation,
                                                   model: model!.id, tier: null,
                                                   fallbacks: [] })).toMatchObject({ ok: true });
      await r.stub.egressSettle(binding, { reservation: answer.reservation, outcome: "complete",
                                           status: 429, bytes: 1, spend });
    };
    expect(await probed()).toEqual({ refused: [], reset: null, limit: null });
    await settled({ state: "failed", limit: "upstream" });
    expect(await probed()).toEqual({ refused: [{ status: 429, count: 1 }], reset: null,
                                     limit: "upstream" });
    await settled({ state: "failed", limit: "account" });
    expect(await probed()).toEqual({ refused: [{ status: 429, count: 2 }], reset: null,
                                     limit: "account" });
  });
});

describe("the models it reaches now", () => {
  const OPENROUTER = "openrouter";
  /** Each connection's kept models, their ids and scores by id, and whether a read is due. */
  const kept = async (r: Gated) => Promise.all((await r.sql(
    "SELECT connection, due IS NOT NULL AS due FROM connection_model_reads")).map(async (row) => ({
      models: (await r.sql("SELECT model, score FROM connection_records WHERE connection = ? " +
                           "ORDER BY model", row["connection"]!))
        .map((one) => [one["model"], one["score"]]),
      due: row["due"] })));
  /** Ids, or id and score pairs, in the order they are kept and listed: by id. */
  const byId = <T extends string | readonly [string | undefined, unknown]>(list: T[]): T[] =>
    [...list].sort((a, b) => {
      const [x, y] = [typeof a === "string" ? a : a[0]!, typeof b === "string" ? b : b[0]!];
      return x < y ? -1 : x > y ? 1 : 0;
    });
  const models = async (r: Gated) =>
    (await r.stub.connectionList(r.session())).connections[0]!.models;
  /**
   * Once the lane has kept a read of the models: its due set again, after now. A row the lane
   * made is due at once, and the test sets one due at 0, so neither passes before the read's
   * outcome.
   */
  const read = (r: Gated) => until(async () => (await r.sql(
    "SELECT due FROM connection_model_reads WHERE due > ?", Date.now() / 1000)).length === 1,
                                   "the models read");
  const again = async (r: Gated, answer: unknown) => {
    await r.gateway.arm("listing", { answer });
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
  };

  it("is read once a connection is active, and its models are then the ones its vendor lists, " +
     "with their scores, read again daily", async () => {
    const r = await gated();
    const [one, two, three] = (await catalog(bundled(OPENROUTER))).map((model) => model.id);
    await r.gateway.arm("listing", { answer: { models: [
      { id: one!, score: 13.6 }, { id: two!, score: null },
      { id: "vendor/not-its-model", score: 60 }] } });
    const connection = await r.connect("sk-good", bundled(OPENROUTER), "OpenRouter", undefined,
                                       OPENROUTER);
    await lanes(r);
    await read(r);
    expect(await kept(r)).toEqual([{ models: byId([[one, 13.6], [two, null]]), due: 1 }]);
    expect(await models(r)).toEqual(byId([one!, two!]));
    // The read its record names, with the connection's blob.
    const [sent] = (await r.gateway.calls()).filter((call) => call.method === "listing");
    expect((sent!.args as unknown[]).slice(1)).toEqual([
      connection, 1, expect.any(String),
      { url: "https://openrouter.ai/api/v1/models/user", rows: ["data"], id: ["id"],
        score: ["benchmarks", "artificial_analysis", "intelligence_index"] }]);
    // A model its vendor stops serving goes, and one it serves again comes back.
    await again(r, { models: [{ id: two!, score: null }, { id: three!, score: 2 }] });
    expect(await models(r)).toEqual(byId([two!, three!]));
    await again(r, { models: [{ id: one!, score: 13.6 }] });
    expect(await models(r)).toEqual([one]);
    // An answer of another shape, or one that lists none of its models, keeps what was read,
    // and is read again later; the owner is told of the last, once.
    const unmatched = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "connection_listing_unmatched").length;
    for (const answer of [{ models: [{ id: one!, score: "high" }] },
                          { models: [{ id: one! }] },
                          { models: [{ id: "vendor/not-its-model", score: 60 }] },
                          { models: [{ id: "vendor/not-its-model", score: 60 }] }]) {
      await again(r, answer);
      expect(await models(r), JSON.stringify(answer)).toEqual([one]);
    }
    expect(await unmatched()).toBe(1);
    await r.stub.connectionRevoke(r.session(), { connection });
    expect(await kept(r)).toEqual([]);
    expect(await r.sql("SELECT model FROM connection_records")).toEqual([]);
    expect(await models(r)).toEqual([]);
  });

  it("follows the gateway's catalog, not the one it connected under: a model and a price the " +
     "catalog changed since reach it with no reconnect", async () => {
    const r = await gated();
    const now = await catalog(ANTHROPIC);
    const [gone, priced, ...rest] = now;
    // Committed under an older catalog: one model it lacked, and one priced otherwise.
    await r.connect("sk-good", ANTHROPIC, "Key", [
      { ...priced!, cost: { ...priced!.cost, input: priced!.cost.input + 1 } }, ...rest]);
    expect(await models(r)).not.toContain(gone!.id);
    await lanes(r);
    await read(r);
    expect(await models(r)).toEqual(byId(now.map((model) => model.id)));
    const records = (await r.sql("SELECT record FROM connection_records"))
      .map(({ record }) => JSON.parse(String(record)) as ModelRecord);
    expect(records.find((model) => model.id === priced!.id)!.cost).toEqual(priced!.cost);
    // Each names the API its blob reaches it on.
    expect(new Set(records.map((model) => model.api))).toEqual(new Set(["anthropic-messages"]));
    // Nothing a call of the gateway's reaches outside the gateway: no listing for this source.
    expect((await r.gateway.calls()).filter((call) => call.method === "listing")).toEqual([]);
  });

  /** A connection's stored scope and blob version. */
  const stored = async (r: Gated) => {
    const [row] = await r.sql("SELECT egress, version FROM connections");
    return { scope: JSON.parse(String(row!["egress"])) as EgressScope,
             version: row!["version"] };
  };
  const reachNotices = async (r: Gated) => (await r.stub.noticeList(r.bind())).notices
    .filter((notice) => notice.type === "connection_reach_changed").map((one) => one.detail);
  /** OpenRouter's first record at another origin: its record now names a site it lacks. */
  const movedAway = (): Source => {
    const elsewhere = (text: string) => text.replace("https://openrouter.ai",
                                                     "https://api.openrouter.example");
    return {
      upstream: { ...OPENROUTER_FIRST.upstream,
                  verify_url: elsewhere(OPENROUTER_FIRST.upstream.verify_url!),
                  apis: OPENROUTER_FIRST.upstream.apis.map((row) => ({
                    ...row, base_url: elsewhere(row.base_url) })) },
      endpoints: OPENROUTER_FIRST.endpoints.map((entry) => ({
        ...entry, origin: elsewhere(entry.origin) })),
    };
  };

  it("brings a connection sealed under an older record forward to it at one read, its " +
     "vendor's listing scoring none of its models: its key's credit read, Claude on the " +
     "Messages API and its call there, and the run that waited for it placed, with no " +
     "reconnect and no other door's call", async () => {
    const r = await gated();
    // Committed under pi-ai 1.4.0, its records naming no API; its first models read fails,
    // so its credit is read on its blob as sealed, which reaches no such read. Its key's
    // listing scores none of the models it lists, as a vendor with no data for them answers.
    // The object runs in this isolate: its log lines are seen here.
    const logged = vi.spyOn(console, "error");
    const records = (await catalog(OPENROUTER_FIRST)).map(({ api: _api, ...record }) => record);
    await r.gateway.arm("models", { refuse: { code: "internal", message: "internal" } });
    const connection = await r.connect("sk-unscored", OPENROUTER_FIRST, "OpenRouter", records,
                                       OPENROUTER);
    await lanes(r);
    await until(async () => (await r.sql("SELECT 1 FROM connection_credit WHERE pays IS NULL " +
                                         "AND due IS NULL")).length === 1, "the credit read");
    // Its records, which name no API, are no model a run may be given: on the scope's one
    // API, a Claude alias would go to the chat base (`POST /api/v1/v1/messages`). A run of
    // one waits for one, held for a place, and nothing starts.
    await defineAgent(r.stub, r.bind(), "stale", { engine: "pi", pin: keyPin(connection),
                                                   scopes: [] });
    const waiting = await ownerWaits(r.stub, r.bind(), "stale");
    const state = async () => (await r.sql("SELECT state, held FROM runs WHERE id = ?",
                                           waiting.run_id))[0];
    expect(await state()).toEqual({ state: "waiting", held: "place" });
    // One read with today's record, through the real gateway and its vendor's listing.
    const today = bundled(OPENROUTER);
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
    await until(async () => (await r.sql("SELECT 1 FROM connection_credit WHERE pays = 1"))
      .length === 1, "its credit read on the blob brought forward");
    // The read that kept its records rang the run held for a place, and the runs lane placed
    // it, with no door's call between.
    await until(async () => (await state())!["state"] !== "waiting", "the waiting run placed");
    const { scope, version } = await stored(r);
    expect(version).toBe(2);
    expect(scope).toMatchObject({ endpoints: today.endpoints, apis: [
      { api: "openai-completions" },
      { api: "anthropic-messages", base_url: "https://openrouter.ai/api" }] });
    expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([2]);
    // Its listing read with the blob it keeps.
    const listed = (await r.gateway.calls()).filter((call) => call.method === "listing");
    expect((listed.at(-1)!.args as unknown[])[2]).toBe(2);
    const kept = (await r.sql("SELECT record FROM connection_records"))
      .map(({ record }) => JSON.parse(String(record)) as ModelRecord);
    expect(new Set(kept.map((model) => model.api)))
      .toEqual(new Set(["openai-completions", "anthropic-messages"]));
    expect((await r.stub.connectionList(r.session())).connections[0]!.pays).toBe(true);
    // The run that waited makes its call there.
    const binding = egressBinding(r, await startOf(r.stub, waiting.run_id));
    const messages = { run: RUN, connection, method: "POST", path: "/api/v1/messages?beta=true",
                       bytes_hint: 120 };
    expect(await r.stub.egressOpen(binding, messages)).toMatchObject({ ok: true, metered: true });
    expect(await reachNotices(r)).toEqual([]);
    // The platform's probe reads it kept, and that its vendor scores none of it.
    expect((await r.stub.probeState({ owner: r.name, caller: PLATFORM_CALLER, origin: null }))
      .connections).toEqual([{ scope_matches: true, runnable: 2, scored: 0, pays: true,
                               due: expect.any(Number), failed_since: null, failure: null,
                               tried_now: true }]);
    // Its record names a score path, so a read that scores none is logged, by its count.
    expect(logged.mock.calls.map((call) => String(call[0]))).toContain(
      "a connection's listing read scored none of its 2 models at its record's score path; " +
      "they are ranked by price");
  });

  /** The two models the carried bring-forward's connection keeps, the second scored. */
  const held = ["anthropic/claude-opus-5.5", "google/gemma-4-26b-a4b-it:free"];
  /**
   * The #5947 bring-forward's connection, keeping two records naming no API (`held`), the last
   * listing having scored one, and a run that waits for it; then, after `before`, one read
   * with today's record: its key checked and its blob resealed, its listing `listing`.
   */
  const carrying = async (listing: Parameters<Gated["gateway"]["arm"]>[1],
                          before: (r: Gated) => Promise<unknown> = async () => undefined) => {
    const r = await gated();
    const records = (await catalog(bundled(OPENROUTER)))
      .filter((model) => held.includes(model.id)).map(({ api: _api, ...record }) => record);
    expect(records.map((model) => model.id)).toEqual(held);
    await r.gateway.arm("models", { refuse: { code: "internal", message: "internal" } });
    const connection = await r.connect("sk-unscored", OPENROUTER_FIRST, "OpenRouter", records,
                                       OPENROUTER);
    await lanes(r);
    await until(async () => (await r.sql("SELECT 1 FROM connection_credit WHERE pays IS NULL " +
                                         "AND due IS NULL")).length === 1, "the credit read");
    await r.sql("UPDATE connection_records SET score = 13.6 WHERE model = ?", held[1]!);
    await defineAgent(r.stub, r.bind(), "stale", { engine: "pi", pin: keyPin(connection),
                                                   scopes: [] });
    const waiting = await ownerWaits(r.stub, r.bind(), "stale");
    const state = async () => (await r.sql("SELECT state, held FROM runs WHERE id = ?",
                                           waiting.run_id))[0];
    expect(await state()).toEqual({ state: "waiting", held: "place" });
    const sealed = await stored(r);
    await before(r);
    await r.gateway.arm("listing", listing);
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
    const probed = async () => (await r.stub.probeState({ owner: r.name,
                                                          caller: PLATFORM_CALLER,
                                                          origin: null })).connections;
    /** Its models as kept: each id, its score and the API its record names. */
    const kept = async () => (await r.sql(
      "SELECT model, score, record FROM connection_records WHERE connection = ? ORDER BY model",
      connection)).map(({ model, score, record }) =>
      [model, score, (JSON.parse(String(record)) as ModelRecord).api]);
    return { r, connection, state, sealed, probed, kept };
  };
  /**
   * That read kept the bring-forward: version 2 with the Messages API, the models it kept each
   * naming its API with its last score and none other added, its credit read and the waiting
   * run placed, and its listing read again later, its `failure` named.
   */
  const carriedForward = async (carried: Awaited<ReturnType<typeof carrying>>,
                                failure: string, failing: boolean) => {
    const { r, connection, state, probed, kept } = carried;
    await until(async () => (await r.sql("SELECT 1 FROM connection_credit WHERE pays = 1"))
      .length === 1, "its credit read on the blob brought forward");
    await until(async () => (await state())!["state"] !== "waiting", "the waiting run placed");
    const { scope, version } = await stored(r);
    expect(version).toBe(2);
    expect(scope).toMatchObject({ apis: expect.arrayContaining([expect.objectContaining({
      api: "anthropic-messages", base_url: "https://openrouter.ai/api" })]) });
    expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([2]);
    expect(await kept())
      .toEqual([[held[0], null, "anthropic-messages"], [held[1], 13.6, "openai-completions"]]);
    expect(await probed()).toEqual([{ scope_matches: true, runnable: 2, scored: 1, pays: true,
                                      due: expect.any(Number),
                                      failed_since: failing ? expect.any(Number) : null,
                                      failure, tried_now: true }]);
  };

  it("keeps a bring-forward whose listing gave no verdict, refused or listing none of its " +
     "models: its blob, its scope and the records of the models it kept, each naming its API " +
     "with its last score, its credit read and the run that waited for it placed, the listing " +
     "read again later", async () => {
    // A refused listing is a failing read; one that lists none of its models is told by its
    // own notice.
    await carriedForward(await carrying(
      { refuse: { code: "upstream_error", message: "upstream_error" } }),
                         "listing_upstream_error", true);
    await carriedForward(await carrying(
      { answer: { models: [{ id: "vendor/not-its-model", score: 60 }] } }), "unmatched", false);
  });

  it("keeps a bring-forward whose listing is past maxModelsKept with the owner's other " +
     "connections, where the models it kept fit, and none where they do not",
     { tags: ["large"] }, async () => {
    const listed = { answer: { models: (await catalog(bundled(OPENROUTER)))
      .map(({ id }) => ({ id, score: null })) } };
    expect(listed.answer.models.length).toBeGreaterThan(held.length);
    /** The owner's other connections' records, leaving room for `room` models. */
    const others = (room: number) => (r: Gated) => r.sql(
      "INSERT INTO connection_records (connection, model, record, score) WITH RECURSIVE " +
        "n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) SELECT ?, 'pad/' || i, " +
        "'{}', NULL FROM n", CONNECTION_LIMITS.maxModelsKept - room, "o".repeat(25));
    await carriedForward(await carrying(listed, others(held.length)), "limit", false);
    // One model short of room for the two it keeps: nothing is kept, the limit never passed.
    // It stands for a connection from before migration 35, whose models are still in
    // `row.models`, or for a lowered `maxModelsKept`: `#carried`'s `#fits` is no dead branch.
    const { r, sealed, kept, probed } = await carrying(listed, others(held.length - 1));
    expect(await stored(r)).toEqual(sealed);
    expect(await kept()).toEqual([[held[0], null, undefined], [held[1], 13.6, undefined]]);
    expect(await probed()).toMatchObject([{ scope_matches: false, failure: "limit" }]);
  });

  it("counts a carried bring-forward that loses its compare-and-swap as a failing read: it " +
     "keeps its blob, scope and records as they were, and its run waits", async () => {
    // A refresh's lease held through the read, its listing refused or listing none of its
    // models.
    for (const listing of [{ refuse: { code: "upstream_error", message: "upstream_error" } },
                           { answer: { models: [{ id: "vendor/not-its-model", score: 60 }] } }]) {
      const { r, connection, state, sealed, probed, kept } = await carrying(listing, (owner) =>
        owner.sql("UPDATE connections SET lease_until = ?", Date.now() + 86_400_000));
      expect(await stored(r)).toEqual(sealed);
      expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([1]);
      expect(await kept()).toEqual([[held[0], null, undefined], [held[1], 13.6, undefined]]);
      expect(await state()).toEqual({ state: "waiting", held: "place" });
      expect(await probed()).toEqual([{ scope_matches: false, runnable: 0, scored: 1,
                                        pays: null, due: expect.any(Number),
                                        failed_since: expect.any(Number),
                                        failure: "swap_lost", tried_now: true }]);
    }
  });

  it("names in its failure the gateway call that refused its read: its key's check, where it " +
     "brings its blob forward, or its vendor's listing", async () => {
    const r = await gated();
    // Each sealed under OpenRouter's first record, so each read checks its key: one the
    // vendor refuses (401), which keeps nothing, and one whose listing lists nothing, whose
    // blob, checked, is brought forward all the same.
    const refused = await r.connect("sk-bad", OPENROUTER_FIRST, "Refused", undefined,
                                    OPENROUTER);
    const unlisted = await r.connect("sk-good", OPENROUTER_FIRST, "Unlisted", undefined,
                                     OPENROUTER);
    await lanes(r);
    await until(async () => (await r.sql("SELECT 1 FROM connection_model_reads WHERE " +
      "failure IS NOT NULL")).length === 2, "the models reads");
    expect(await r.sql("SELECT connection, failure FROM connection_model_reads ORDER BY " +
                       "failure")).toEqual([
      { connection: unlisted, failure: "listing_upstream_malformed" },
      { connection: refused, failure: "models_upstream_unauthorized" }]);
    expect(await r.sql("SELECT id, version FROM connections ORDER BY version")).toEqual([
      { id: refused, version: 1 }, { id: unlisted, version: 2 }]);
  });

  it("keeps a reseal the gateway handed misshapen to its own connection's read: the pass reads " +
     "the next, and the row names it", async () => {
    const r = await gated();
    const malformed = await r.connect("sk-unscored", bundled(OPENROUTER), "Malformed",
                                      undefined, OPENROUTER);
    const other = await r.connect("sk-unscored", bundled(OPENROUTER), "Other", undefined,
                                  OPENROUTER);
    const reads = async () => Object.fromEntries((await r.sql(
      "SELECT connection, due, failure FROM connection_model_reads"))
      .map((row): [string, [number, unknown]] =>
        [String(row["connection"]), [Number(row["due"]), row["failure"]]]));
    const readBoth = () => until(async () => Object.values(await reads()).filter(([due]) =>
      due > Date.now() / 1000).length === 2, "the models reads");
    await lanes(r);
    await readBoth();
    expect(Object.values(await reads()).map(([, failure]) => failure)).toEqual([null, null]);
    // The misshapen one is read first in the next pass, its gateway's answer a reseal whose
    // version is no number.
    await r.sql("UPDATE connection_model_reads SET due = CASE connection WHEN ? THEN 0 ELSE 1 " +
                "END", malformed);
    const [row] = await secrets(r, malformed);
    await r.gateway.arm("models", { answer: {
      models: await catalog(bundled(OPENROUTER)), egress: await scopeOf(bundled(OPENROUTER)),
      resealed: { blob: row!["blob"], kid: "k2", version: "2" } } });
    const modelsCalls = async () => (await r.gateway.calls())
      .filter((call) => call.method === "models").length;
    const listingCalls = async () => (await r.gateway.calls())
      .filter((call) => call.method === "listing").length;
    const before = await modelsCalls();
    const listedBefore = await listingCalls();
    const logged = vi.spyOn(console, "error");
    await lanes(r);
    await readBoth();
    // Both read in one pass: no retry of a pass that failed read either again. The misshapen
    // reseal never reaches a listing read: only the other's goes out.
    expect(await modelsCalls() - before).toBe(2);
    expect(await listingCalls() - listedBefore).toBe(1);
    expect(Object.fromEntries(Object.entries(await reads()).map(([id, [, failure]]) =>
      [id, failure]))).toEqual({ [malformed]: "resealed_malformed", [other]: null });
    expect(logged).toHaveBeenCalledWith(
      "a connection's models read failed (resealed_malformed); it is read again later");
    expect((await secrets(r, malformed)).map((each) => each["version"])).toEqual([1]);
  });

  it("never brings a connection forward to a site it was not sealed for: it keeps what it " +
     "reached, and its owner is told once what a reconnect adds", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", movedAway(), "OpenRouter", undefined,
                                       OPENROUTER);
    const before = await stored(r);
    const committed = await models(r);
    for (let pass = 0; pass < 2; pass++) {
      await r.sql("UPDATE connection_model_reads SET due = 0");
      await lanes(r);
      await read(r);
    }
    expect(await stored(r)).toEqual(before);
    expect((await secrets(r, connection)).map((row) => row["version"])).toEqual([1]);
    expect(await models(r)).toEqual(committed);
    expect(await reachNotices(r)).toEqual([
      `OpenRouter (${connection}): TinyAssets now reaches this source at https://openrouter.ai, ` +
      "a site it was not connected for, so it keeps the models and calls it had; reconnect it " +
      "to add what is new"]);
  });

  it("is due at once at a start under a new version where its last read kept nothing or its " +
     "record moved, and not at a start under the version its last read ran", async () => {
    const r = await gated();
    // Two sealed under OpenRouter's first record, their records naming no API, whose keys the
    // vendor refuses at its check; one sealed under its record now, whose listing lists
    // nothing; and one whose read is kept.
    const first = async () => (await catalog(OPENROUTER_FIRST))
      .map(({ api: _api, ...record }) => record);
    const older = await r.connect("sk-bad", OPENROUTER_FIRST, "Older", await first(),
                                  OPENROUTER);
    const current = await r.connect("sk-good", bundled(OPENROUTER), "Current", undefined,
                                    OPENROUTER);
    const kept = await r.connect("sk-unscored", bundled(OPENROUTER), "Kept", undefined,
                                 OPENROUTER);
    const moved = await r.connect("sk-bad", OPENROUTER_FIRST, "Moved", await first(),
                                  OPENROUTER);
    const due = async (connection: string) => Number((await r.sql(
      "SELECT due FROM connection_model_reads WHERE connection = ?", connection))[0]?.["due"]);
    const dues = async () => [await due(older), await due(current), await due(kept),
                              await due(moved)];
    const read = (...connections: string[]) => until(async () => (await Promise.all(
      connections.map(due))).every((at) => at > Date.now() / 1000), "the models reads");
    const failures = async () => Object.fromEntries((await r.sql(
      "SELECT connection, failure FROM connection_model_reads"))
      .map((row) => [row["connection"], row["failure"]]));
    await lanes(r);
    await read(older, current, kept, moved);
    expect(await failures()).toEqual({
      [older]: "models_upstream_unauthorized", [current]: "listing_upstream_malformed",
      [kept]: null, [moved]: "models_upstream_unauthorized" });
    // Each read ran under the code before this one, which kept the digest of the record's
    // sealed values it handed, and each is due half an hour from now: stage's state at the
    // deploy of #5953.
    const digest = createHash("sha256").update(JSON.stringify(bundled(OPENROUTER)))
      .digest("hex");
    const later = Date.now() / 1000 + 1800;
    await r.sql("UPDATE connection_model_reads SET due = ?, tried = ?", later, digest);
    // The last one's read kept its models, before its record moved: its scope is not its
    // record's, though nothing failed.
    await r.sql("UPDATE connection_model_reads SET failure = NULL WHERE connection = ?", moved);
    // The probe shows each read's ending is the code before's.
    const probed = async () => (await r.stub.probeState({ owner: r.name,
      caller: PLATFORM_CALLER, origin: null })).connections;
    expect(await probed()).toMatchObject([{ tried_now: false }, { tried_now: false },
                                          { tried_now: false }, { tried_now: false }]);
    // A deploy: the object starts under this version, and the two whose last read kept
    // nothing, and the one whose record moved, are read now, not half an hour from now; the
    // kept one waits.
    await evictDurableObject(r.stub);
    await lanes(r);
    await until(async () => (await probed()).filter(({ tried_now }) => tried_now).length === 3,
                "the reads under this version");
    await read(older, current, moved);
    expect(await due(kept)).toBe(later);
    // Refused again under this version: a start under it makes no read due, as an idle
    // eviction's is.
    const before = await dues();
    await evictDurableObject(r.stub);
    expect(await dues()).toEqual(before);
    // The probe names why: the older one's scope not its record's, no model a run may be
    // given (its records name no API), how each read ended, and under which version.
    expect(await probed()).toMatchObject([
      { scope_matches: false, runnable: 0, pays: null, due: before[0],
        failed_since: expect.any(Number), failure: "models_upstream_unauthorized",
        tried_now: true },
      { scope_matches: true, failure: "listing_upstream_malformed", tried_now: true },
      { scope_matches: true, failure: null, tried_now: false },
      { scope_matches: false, failure: "models_upstream_unauthorized", tried_now: true }]);
  });

  it("makes no read due at an object's start under the version its last read ran: a " +
     "connection whose read failed, or reached further, keeps its hourly retry", async () => {
    const r = await gated();
    // One whose key's check fails, and one sealed at an origin its record no longer names.
    await r.gateway.arm("models", { refuse: { code: "upstream_unauthorized",
                                              message: "upstream_unauthorized" } });
    const failed = await r.connect("sk-good", OPENROUTER_FIRST, "OpenRouter", undefined,
                                   OPENROUTER);
    await lanes(r);
    await read(r);
    const further = await r.connect("sk-good", movedAway(), "Other", undefined, OPENROUTER);
    await lanes(r);
    await until(async () => (await r.sql("SELECT due FROM connection_model_reads WHERE due > ?",
                                          Date.now() / 1000)).length === 2, "the models reads");
    expect(await reachNotices(r)).toHaveLength(1);
    const due = async (connection: string) => (await r.sql(
      "SELECT due FROM connection_model_reads WHERE connection = ?", connection))[0]!["due"];
    const before = [await due(failed), await due(further)];
    // The object starts again, as after an idle eviction: its version has not moved.
    await evictDurableObject(r.stub);
    expect([await due(failed), await due(further)]).toEqual(before);
  });

  it("tells its owner once its models reads have failed for modelsFailingS, and lets that go " +
     "at a read that answers", async () => {
    const r = await gated();
    const failing = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "connection_models_failing")
      .map((notice) => notice.detail);
    const pass = async (refused: boolean) => {
      if (refused) {
        await r.gateway.arm("models", { refuse: { code: "upstream_unauthorized",
                                                  message: "upstream_unauthorized" } });
      }
      await r.sql("UPDATE connection_model_reads SET due = 0");
      await lanes(r);
      await read(r);
    };
    await r.gateway.arm("models", { refuse: { code: "upstream_unauthorized",
                                              message: "upstream_unauthorized" } });
    const connection = await r.connect("sk-good");
    await lanes(r);
    await read(r);
    // One failed read is not told: an outage passes.
    expect(await failing()).toEqual([]);
    // Its reads failing since modelsFailingS ago: told once, however often they fail again.
    await r.sql("UPDATE connection_model_reads SET failed_since = failed_since - ?",
                CONNECTION_LIMITS.modelsFailingS);
    await pass(true);
    await pass(true);
    const told = `Key (${connection}): its models could not be read for ` +
      `${CONNECTION_LIMITS.modelsFailingS / 3600} hours, so it keeps the ones it had and is ` +
      "read again hourly; if its key was revoked or expired at the provider, reconnect it";
    expect(await failing()).toEqual([told]);
    // A read that answers lets it go, and the next failure starts its count again.
    await pass(false);
    expect(await failing()).toEqual([]);
    await pass(true);
    expect(await failing()).toEqual([]);
  });

  it("counts a bring-forward that loses its compare-and-swap as a failing read, so one that " +
     "loses at every read is told after modelsFailingS", async () => {
    const r = await gated();
    const failing = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "connection_models_failing").length;
    const listed = async () => r.gateway.arm("listing", { answer: { models: (await catalog(
      bundled(OPENROUTER))).map(({ id }) => ({ id, score: null })) } });
    // Sealed under OpenRouter's first record, so each read brings it forward; a refresh's
    // lease held through every read, so each loses its compare-and-swap.
    await r.gateway.arm("models", { refuse: { code: "internal", message: "internal" } });
    const connection = await r.connect("sk-good", OPENROUTER_FIRST, "OpenRouter", undefined,
                                       OPENROUTER);
    await lanes(r);
    await read(r);
    await r.sql("UPDATE connections SET lease_until = ?", Date.now() + 86_400_000);
    const reads = async () => (await r.sql("SELECT failure, failed_since FROM " +
      "connection_model_reads WHERE connection = ?", connection))[0]!;
    const since = (await reads())["failed_since"];
    await listed();
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
    expect(await reads()).toEqual({ failure: "swap_lost", failed_since: since });
    expect((await stored(r)).version).toBe(1);
    // Losing since modelsFailingS ago: told, as any read that keeps failing is.
    await r.sql("UPDATE connection_model_reads SET failed_since = failed_since - ?",
                CONNECTION_LIMITS.modelsFailingS);
    await listed();
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
    expect(await failing()).toBe(1);
  });

  it("lets go of a connection's state notices at its revoke, and of no other's", async () => {
    const r = await gated();
    const told = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => ["connection_models_failing", "connection_reach_changed"]
        .includes(notice.type)).map((notice) => notice.detail!.split(":")[0]).sort();
    const refuse = () => r.gateway.arm("models", { refuse: {
      code: "upstream_unauthorized", message: "upstream_unauthorized" } });
    // Two whose models reads have failed for modelsFailingS.
    const failing = async (display: string) => {
      await refuse();
      const connection = await r.connect("sk-good", ANTHROPIC, display);
      await lanes(r);
      await until(async () => (await r.sql("SELECT 1 FROM connection_model_reads WHERE " +
        "connection = ? AND failed_since IS NOT NULL", connection)).length === 1, "its read");
      await r.sql("UPDATE connection_model_reads SET due = 0, failed_since = failed_since - ? " +
                  "WHERE connection = ?", CONNECTION_LIMITS.modelsFailingS, connection);
      await refuse();
      await lanes(r);
      await until(async () => (await told()).includes(`${display} (${connection})`),
                  "its notice");
      return connection;
    };
    const revoked = await failing("Revoked");
    const kept = await failing("Kept");
    // And one sealed at a site its record no longer names.
    const moved = await r.connect("sk-good", movedAway(), "Moved", undefined, OPENROUTER);
    await lanes(r);
    await until(async () => (await reachNotices(r)).length === 1, "its reach notice");
    expect(await told()).toEqual([`Kept (${kept})`, `Moved (${moved})`,
                                  `Revoked (${revoked})`].sort());
    for (const connection of [revoked, moved]) {
      await r.stub.connectionRevoke(r.session(), { connection });
    }
    expect(await told()).toEqual([`Kept (${kept})`]);
  });

  it("keeps what it has when the gateway's read fails, and reads again an hour later",
     async () => {
    const r = await gated();
    await r.gateway.arm("models", { refuse: { code: "internal", message: "internal" } });
    await r.connect("sk-good");
    await lanes(r);
    const committed = byId((await catalog(ANTHROPIC)).map((model) => model.id));
    await until(async () => (await r.sql("SELECT due FROM connection_model_reads WHERE due > ?",
                                          Date.now() / 1000)).length === 1, "the failed read");
    expect(await kept(r)).toEqual([{ models: committed.map((id) => [id, null]), due: 1 }]);
    expect(await models(r)).toEqual(committed);
    const [{ due }] = await r.sql("SELECT due FROM connection_model_reads") as [{ due: number }];
    expect(due - Date.now() / 1000).toBeLessThanOrEqual(CONNECTION_LIMITS.modelsRetryS);
  });

  it("follows a catalog of maxModels at the record's bound, and keeps what it has while one " +
     "read would pass the owner's maxModelsKept", { tags: ["large"] }, async () => {
    const { maxModels, maxModelsKept } = CONNECTION_LIMITS;
    const full = (name: string, count = maxModels) => Array.from({ length: count }, (_, i) =>
      sized(MODEL_RECORD_MAX, `${name}/${String(i).padStart(4, "0")}`));
    const r = await gated();
    /** Once `n` connections' reads are kept, each due again after now. */
    const reads = (n: number) => until(async () => (await r.sql(
      "SELECT due FROM connection_model_reads WHERE due > ?", Date.now() / 1000)).length === n,
                                       "the models reads");
    const committed = byId((await catalog(ANTHROPIC)).map((model) => model.id));
    // The owner's other connections, each keeping its commit's records (its read refused),
    // hold the rest of its limit.
    const others = [...Array.from({ length: maxModelsKept / maxModels - 1 }, (_, at) =>
      full(`m${at}`)), full("b", maxModels - committed.length)];
    await unread(r, others.length);
    const ids: string[] = [];
    for (const list of others) {
      ids.push(await r.connect("sk-good", ANTHROPIC, "Other", list));
    }
    await lanes(r);
    await reads(others.length);
    const connection = await r.connect("sk-good");
    await lanes(r);
    await reads(others.length + 1);
    const listed = async () => (await r.stub.connectionList(r.session())).connections
      .find((one) => one.connection === connection)!.models;
    expect(await listed()).toEqual(committed);
    const readAgain = async () => {
      await r.gateway.arm("models", { answer: { models: full("a") } });
      await r.sql("UPDATE connection_model_reads SET due = 0 WHERE connection = ?", connection);
      await lanes(r);
      await reads(ids.length + 1);
    };
    await readAgain();
    expect(await listed()).toEqual(committed);
    // The owner is told, once, and how to make room.
    await readAgain();
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "connection_models_limit")
      .map((notice) => notice.detail)).toEqual([expect.stringContaining(
        `(${maxModelsKept} in all), so it keeps the ones it had`)]);
    // With room again, the same read is kept: each of its records whole.
    await r.stub.connectionRevoke(r.session(), { connection: ids.pop()! });
    await readAgain();
    expect(await listed()).toEqual(full("a").map((model) => model.id));
    expect((await r.sql("SELECT record FROM connection_records WHERE connection = ? " +
                        "ORDER BY model", connection))
      .map(({ record }) => JSON.parse(String(record)))).toEqual(full("a"));
  });

  it("is a connection's committed before migration 35 the records its row kept, until its " +
     "first read", async () => {
    const r = await gated();
    await unread(r, 1);
    const connection = await r.connect("sk-good");
    await lanes(r);
    await read(r);
    const committed = await catalog(ANTHROPIC);
    // As migration 35 leaves one: its records on its row, and none kept apart.
    await r.sql("UPDATE connections SET models = ? WHERE id = ?",
                JSON.stringify(committed.slice(1)), connection);
    await r.sql("DELETE FROM connection_records");
    expect(await models(r)).toEqual(committed.slice(1).map((model) => model.id));
    await r.sql("UPDATE connection_model_reads SET due = 0");
    await lanes(r);
    await read(r);
    expect(await models(r)).toEqual(byId(committed.map((model) => model.id)));
  });
});

describe("the plaintext key", () => {
  it("never reaches the object's storage, its gateway calls or its logs", async () => {
    const r = await gated();
    const key = `sk-plaintext-${crypto.randomUUID()}`;
    const logged: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(" "));
      });
    }
    // The binder seals the key with the gateway; the object is handed only the blob.
    const connection = await r.connect(key);
    expect((await calls(r, 2)).map((answer) => answer.ok)).toEqual([true, true]);
    await r.stub.connectionRevoke(r.session(), { connection });
    const made = await r.gateway.calls();
    expect(made.filter((call) => JSON.stringify(call.args).includes(key))).toEqual([]);
    const tables = await r.sql("SELECT name FROM sqlite_master WHERE type = 'table' " +
                               "AND name NOT LIKE '_cf_%'");
    expect(tables.length).toBeGreaterThan(20);
    for (const { name } of tables) {
      const rows = await r.sql(`SELECT * FROM "${String(name)}"`);
      expect([name, JSON.stringify(rows).includes(key)]).toEqual([name, false]);
    }
    expect(logged.filter((line) => line.includes(key))).toEqual([]);
  });
});
