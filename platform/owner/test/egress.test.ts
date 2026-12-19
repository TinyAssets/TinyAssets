/**
 * Sandbox egress at the owner's object: the sandbox's one lease and its two MAC'd tokens,
 * owner-internal; each call admitted at open (`egressOpen`) by every check in order, a model call
 * charged against its run's, the owner's and the source's caps and nothing else, on counters none
 * of them pi's; a refusal kept as a receipt; the streams a change ends; and each charge settled
 * once (`egressSettle`) at the cost the gateway's meter read, or kept whole when it could not;
 * and a connector's calls held to its run's grant and its one URL, unmetered, until its revoke.
 * The egress door itself is the doors' tests'.
 */
import { createHash } from "node:crypto";

import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { verifyToken } from "../../contract/src/routing-mac";
import type { Metering } from "../../contract/src/gateway";
import type { ModelRecord } from "../../contract/src/model-record";
import type { EgressOpened, EgressRefusal } from "../../contract/src/owner";
import {
  EGRESS_BEAT_S, EGRESS_ORIGIN, egressTokenOf, generationOf,
} from "../../contract/src/egress";
import {
  EGRESS_LIMITS, egressPrice,
  heldAtMost, LOST_AFTER_S,
} from "../src/egress";
import {
  EGRESS_DEADLINE_S, METERED_COST_MAX, RESET_LATEST_S, SPEND_KEPT,
} from "../../contract/src/limits";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { apiRules } from "../../contract/src/api-rules";
import { NO_SANDBOX, SANDBOX_DOORS, SANDBOX_ONLY } from "../src/owner-do";
import { SYNC_FENCED } from "../src/files";
import { MODEL_CHOSEN } from "../src/runs";
import { costMicros, largestFitting, priced, SETTLED_WITHIN_S } from "../src/money";
import { MODEL_SETTINGS } from "../../contract/src/policy-document";
import {
  ANTHROPIC, bundled, catalog, type Gated, gated, keySealed, OAUTH, OPENAI, scopeOf,
} from "./gateway-support";
import { signedIn } from "./ledger-support";
import {
  admittedOwner, clockAt, drainDue, failure, gateFor, OPEN_RECORD, unseededObject,
} from "./support";
import {
  NARROWED_WITHIN_S, NETWORK_RETRY_S, NETWORK_UNCONFIRMED, type SandboxRun,
} from "../src/launch";
import { LANE_CALL_MS } from "../src/schedule";
import {
  answeredEnd, defineAgent, hashed, keyPin, later, meteredFallback, ownerFile, ownerRun,
  recorder, released, runnerBinding, runnerSandbox, sandboxOf, scripted, whileOut,
} from "./runs-support";
import { secretOf } from "../../ci/workerd";
import {
  type NetworkPlan, SANDBOX_WAITING, type SandboxSignin, type SandboxStart,
} from "../../contract/src/sandbox";
import { bundledSources, fallbacksMost } from "../../sources/src/catalog";
import { RUN_BASICS, runEnv } from "../../sources/src/run-env";
import { erasedWhole } from "./erasure-support";

afterEach(() => {
  vi.useRealTimers();
});

/** What the sandbox's lease handed its first run's start: its tokens, network and itself. */
interface Opened {
  readonly egress_token: string;
  readonly sync_token: string;
  readonly lease: { readonly lease_id: string; readonly epoch: number };
  readonly network: NetworkPlan;
}

interface Leased {
  readonly opened: Opened;
  /** The run the lease was opened or joined for: the one the calls name. */
  readonly run: string;
  /** That run's start, as the sandbox took it. */
  readonly start: SandboxStart;
  readonly lease_id: string;
  readonly epoch: number;
  readonly egress: string;
  readonly sync: string;
  /** The egress door's binding for this lease's egress token, at `generation`. */
  readonly as: (generation?: number, token?: string) => Binding;
  /** A sync door's binding for this lease's sync token, beside an egress token's hash. */
  readonly synced: (token?: string, egress?: string) => Binding;
}

/**
 * The run a lease is for unless a test says otherwise: Claude Code on the owner's own
 * sign-in, whose environment carries no key at all.
 */
const SIGNED_IN = Object.freeze({ engine: "claude-code" });

/**
 * Caps roomy enough that a test's every call fits, each charging up to the most it costs, and
 * no token cap (the default), under which a call is held for every fallback it lists.
 */
const ROOMY = Object.freeze({ run_requests: 10_000, run_cost: 1_000_000_000_000 });

/** A token's secret's hash, once its MAC is the routing keyring's own for `kind`. */
function hashOf(kind: "egress" | "sync", token: string): string {
  return verifyToken(env.ROUTING_KEYRING, kind, token)!.hash;
}

/** The run a lease is for when the owner holds a connection: pi on that key. */
const onKey = (connection: string) =>
  Object.freeze({ engine: "pi", pin: keyPin(connection) });

/** The run the calls name unless a test says otherwise: the newest one leased. */
let RUN = "";
/** Each run's own secret's hash, as its calls present it (`/r/<run>/<secret>/...`). */
const SECRETS = new Map<string, string>();
const secretFor = (run: string) =>
  (SECRETS.has(run) ? { secret: SECRETS.get(run)! } : {});
/** Each lease's tokens and network, as the start that opened it got them. */
const OPENED = new Map<string, Omit<Opened, "lease">>();

/**
 * A run admitted for `run` (an agent's fixture: its engine, and the owner's pin of its key),
 * through the run door, which opens the sandbox's lease (or joins the live one), its network
 * applied by the start that opened it; the owner's caps made roomy first, unless `roomy`
 * is false. Unless a test names the run, it is pi on the owner's oldest active connection,
 * the one the test calls, or a run on the owner's own sign-in when the owner holds none.
 */
async function leased(r: Gated, roomy = true,
                      run?: Readonly<Record<string, unknown>>): Promise<Leased> {
  if (roomy) {
    await capped(r, ROOMY);
  }
  const [oldest] = await r.sql("SELECT id FROM connections WHERE status = 'active' " +
                               "ORDER BY created_at, id LIMIT 1") as { id: string }[];
  const chosen = run ?? (oldest === undefined ? SIGNED_IN : onKey(oldest.id));
  const { start } = await ownerRun(r.stub, r.bind(), { ...chosen, scopes: [] });
  if (start.tokens !== null) {
    OPENED.set(start.lease.lease_id, { ...start.tokens,
                                       egress_token: egressTokenOf(start.network!.network)!,
                                       network: start.network! });
  }
  const opened: Opened = { ...OPENED.get(start.lease.lease_id)!, lease: start.lease };
  RUN = start.run;
  SECRETS.set(start.run, hashed(secretOf(start)));
  const egress = hashOf("egress", opened.egress_token);
  const sync = hashOf("sync", opened.sync_token);
  return {
    opened, run: start.run, start, lease_id: opened.lease.lease_id, epoch: opened.lease.epoch,
    egress, sync,
    as: (at = generationOf(opened.network.network)!, token = egress) =>
      r.bind({ sandbox: { kind: "egress", token, generation: at, ...secretFor(RUN) } }),
    synced: (token = sync, by = egress) => r.bind({ sandbox: { kind: "sync", token,
                                                                egress: by } }),
  };
}

/** The model every call names unless it says otherwise, and OpenAI's: each catalog's first. */
let MODEL = "";
let OPENAI_MODEL = "";

beforeAll(async () => {
  MODEL = (await catalog(ANTHROPIC))[0]!.id;
  OPENAI_MODEL = (await catalog(OPENAI))[0]!.id;
});

/** The door's open of a call: `extra` its fields, but for the model and tier the reserve names. */
function request(connection: string, extra: Record<string, unknown> = {}) {
  const { model: _model, tier: _tier, fallbacks: _fallbacks, ...open } = extra;
  return { run: RUN, connection, method: "POST", path: "/v1/messages", bytes_hint: 120,
           ...open };
}

/** The gateway's reserve of an admitted call: the model, tier and fallbacks its parse read. */
function reserving(reservation: string, extra: Record<string, unknown> = {}) {
  return { reservation, model: extra["model"] === undefined ? MODEL : extra["model"],
           tier: extra["tier"] ?? null, fallbacks: extra["fallbacks"] ?? [] };
}

/** An admitted call, and a model call's metering once reserved (null for a free call). */
type Admitted = EgressOpened & { readonly metering: Metering | null };

/** A call opened and, for a model call, reserved, as the door and the gateway do. */
async function admitted(r: Gated, lease: Leased, connection: string,
                        extra: Record<string, unknown> = {}): Promise<Admitted> {
  const opened = await r.stub.egressOpen(lease.as(), request(connection, extra));
  if (!opened.ok) {
    throw new Error(`refused ${opened.code}`);
  }
  if (!opened.metered) {
    return { ...opened, metering: null };
  }
  const reserved = await r.stub.egressReserve(lease.as(),
                                              reserving(opened.reservation, extra));
  if (!reserved.ok) {
    throw new Error(`refused ${reserved.code}`);
  }
  return { ...opened, metering: reserved.metering };
}

/** The code a call is refused with, at its open or its reserve, each with its receipt. */
async function refusedWith(r: Gated, binding: Binding, connection: string,
                           extra: Record<string, unknown> = {}): Promise<string> {
  const opened = await r.stub.egressOpen(binding, request(connection, extra));
  let refused: EgressRefusal;
  if (opened.ok) {
    const reserved = opened.metered
      ? await r.stub.egressReserve(binding, reserving(opened.reservation, extra)) : null;
    if (reserved === null || reserved.ok) {
      throw new Error("expected a refusal");
    }
    refused = reserved;
  } else {
    refused = opened;
  }
  const [receipt] = await r.sql("SELECT state, code FROM egress_reservations WHERE id = ?",
                                refused.receipt);
  expect(receipt).toEqual({ state: "refused", code: refused.code });
  return refused.code;
}

/** Each end signal's one read: it resolves, done or failed, when the object ends it. */
const signals = new WeakMap<ReadableStream<Uint8Array>, Promise<boolean>>();

/**
 * Whether the end signal ended within 2 s, once the test ended its stream. That a stream
 * was not ended is read from its row instead: the object marks the row of each stream it
 * ends, and a later end marks only a stream still open.
 */
async function ended(opened: EgressOpened): Promise<boolean> {
  let read = signals.get(opened.ended);
  if (read === undefined) {
    read = opened.ended.getReader().read().then(() => true, () => true);
    signals.set(opened.ended, read);
  }
  const late = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000));
  return Promise.race([read, late]);
}

const held = ({ lease_id, epoch }: Leased) => ({ lease_id, epoch });

/**
 * The lease's run ended with its answer, as its runner reports its CLI's exit: the run settles,
 * and its lease, with no run left under it, is given back (its tokens refused, its streams
 * ended).
 */
async function over(r: Gated, lease: Leased): Promise<void> {
  await r.stub.runEvents(runnerBinding(r, lease.start), answeredEnd());
}

/** One reservation's state and outcome. */
async function state(r: Gated, reservation: string) {
  return (await r.sql("SELECT state, outcome FROM egress_reservations WHERE id = ?",
                      reservation))[0];
}

async function rows(r: Gated) {
  return r.sql("SELECT state, code, ended, outcome, status, bytes, bytes_hint " +
                 "FROM egress_reservations ORDER BY opened_at, rowid");
}

/** Each row's charge: what it held, what it used, and a refusal's binding cap. */
async function charges(r: Gated) {
  return r.sql("SELECT state, source, charge, rule, max_output_tokens, est_tokens, est_cost, " +
                 "tokens, cost FROM egress_reservations ORDER BY opened_at, rowid");
}

/** The run counters, of each run that made a model call, oldest first. */
async function runs(r: Gated) {
  return r.sql("SELECT id AS run, requests, tokens, cost FROM runs WHERE requests > 0 " +
                 "ORDER BY seq");
}

/** What the source's day and month hold. */
async function sourceSpend(r: Gated, source = "anthropic") {
  return r.sql("SELECT substr(period, 1, 1) AS p, cost FROM model_spend WHERE source = ? " +
                 "ORDER BY period", source);
}

const DONE = { state: "succeeded", tokens: 1500, cost: 0.0042 } as const;
const settle = (reservation: string, extra: Record<string, unknown> = {}) =>
  ({ reservation, outcome: "complete", status: 200, bytes: 42, spend: DONE, ...extra });

/** The owner's model policy set, in its session. */
async function capped(r: Gated, models: Record<string, unknown>): Promise<void> {
  const { generation, policy } = await r.stub.policyRead(r.bind());
  await r.stub.policyWrite(r.session(), { expected_generation: generation,
                                          policy: { ...policy, models } });
}

/**
 * The caps set once the lease is held: a model policy write leaves the egress generation, so
 * the network its start applied stays current.
 */
async function cappedLeased(r: Gated, models: Record<string, unknown>): Promise<Leased> {
  const lease = await leased(r);
  await capped(r, models);
  return lease;
}

describe("an egress call", () => {
  it("is admitted under a live lease, charged to its run, and settled at its real cost",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    expect(opened).toMatchObject({ ok: true, connection, version: 1, generation: 1,
                                   metering: { input_bytes: 120 } });
    expect(opened.metering!.max_output_tokens).toBeGreaterThan(0);
    expect(opened.blob.startsWith("v1.")).toBe(true);
    expect(await rows(r)).toEqual([{ state: "open", code: null, ended: null, outcome: null,
                                     status: null, bytes: null, bytes_hint: 120 }]);
    expect(opened.metering).toMatchObject({ model: MODEL, tier: null });
    const [charge] = await charges(r);
    // Held for the model the call names: its input at that model's context window, not the
    // body's bytes, and its output at that model's cap.
    const named = (await recordsOf(r, connection)).find((model) => model.id === MODEL)!;
    const output = opened.metering!.max_output_tokens;
    expect(output).toBe(named.maxTokens);
    expect(charge).toMatchObject({ source: "anthropic", charge: "held", cost: null,
                                   max_output_tokens: output,
                                   est_tokens: named.contextWindow + output });
    const estimate = charge!["est_cost"] as number;
    // Priced at that model's dearest rates: input at the dearest of uncached, cache-read
    // and cache-write.
    const top = (rates: { input: number; cacheRead: number; cacheWrite: number }) =>
      Math.max(rates.input, rates.cacheRead, rates.cacheWrite);
    expect(estimate).toBe(priced(
      { cost: { ...named.cost, input: top(named.cost),
                ...(named.cost.tiers === undefined ? {}
                  : { tiers: named.cost.tiers.map((tier) => ({ ...tier, input: top(tier) })) }) } },
      named.contextWindow, output));
    expect(estimate).toBeGreaterThan(0);
    // Held, it counts at its estimate, on the run's and the source's counters.
    expect(await runs(r)).toEqual([{ run: lease.run, requests: 1,
                                     tokens: charge!["est_tokens"], cost: estimate }]);
    expect(await sourceSpend(r)).toEqual([{ p: "d", cost: estimate }, { p: "m", cost: estimate }]);
    // Another token cannot settle it; its own settles it once, at the metered cost.
    expect(await r.stub.egressSettle(lease.as(1, "f".repeat(64)), settle(opened.reservation)))
      .toEqual({ settled: false });
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation)))
      .toEqual({ settled: true });
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation)))
      .toEqual({ settled: false });
    expect(await rows(r)).toMatchObject([{ state: "settled", outcome: "complete", status: 200,
                                           bytes: 42 }]);
    expect(await charges(r)).toMatchObject([{ charge: "succeeded", tokens: 1500, cost: 4200 }]);
    expect(await runs(r)).toEqual([{ run: lease.run, requests: 1, tokens: 1500, cost: 4200 }]);
    // And the run's receipt shows it.
    expect(await r.stub.agentStatus(r.bind(), { run_id: lease.run }))
      .toMatchObject({ requests: 1, tokens: 1500, cost: 4200 });
    expect(await sourceSpend(r)).toEqual([{ p: "d", cost: 4200 }, { p: "m", cost: 4200 }]);
    const { receipts } = await r.stub.egressReceipts(r.bind());
    expect(receipts).toMatchObject([{ reservation: opened.reservation, connection,
                                      method: "POST", path: "/v1/messages", state: "settled",
                                      charge: "succeeded", cost: 4200 }]);
  });

  it("that counts tokens on a key that seals it is free, as its API's rules cite it",
     async () => {
    const r = await gated();
    const counted = { ...ANTHROPIC, endpoints: [...ANTHROPIC.endpoints, {
      origin: "https://api.anthropic.com", paths: ["/v1/messages/count_tokens"],
      methods: ["POST"] }] };
    const connection = await r.connect("sk-good", counted);
    const lease = await leased(r);
    // Claude Code's own count, its beta client's query on it.
    const opened = await admitted(r, lease, connection,
                                  { path: "/v1/messages/count_tokens?beta=true" });
    expect(opened.metering).toBeNull();
    expect(await charges(r)).toMatchObject([{ state: "open", charge: null, est_cost: null }]);
    // Any other sealed POST that is not the source's model call is still never sent.
    const other = await r.connect("sk-good-2", { ...ANTHROPIC, endpoints: [
      ...ANTHROPIC.endpoints, { origin: "https://api.anthropic.com",
                                paths: ["/v1/messages/batches"], methods: ["POST"] }] },
                                  "Other");
    await over(r, lease);
    const onOther = await leased(r, true, onKey(other));
    expect(await refusedWith(r, onOther.as(), other, { path: "/v1/messages/batches" }))
      .toBe("egress_unmetered");
    // Another provider on the same API, sealing the same path: Anthropic's page is not its.
    await over(r, onOther);
    const onCounted = await leased(r, true, onKey(connection));
    await r.sql("UPDATE connections SET provider = 'vercel-ai-gateway' WHERE id = ?", connection);
    expect(await refusedWith(r, onCounted.as(), connection,
                             { path: "/v1/messages/count_tokens" })).toBe("egress_unmetered");
  });

  it("spends only on the connection its run was given", async () => {
    const r = await gated();
    const a = await r.connect("sk-good");
    const b = await r.connect("sk-good-2", ANTHROPIC, "B");
    const onA = await leased(r, true, onKey(a));
    expect(await refusedWith(r, onA.as(), b)).toBe("egress_run_connection");
    expect((await admitted(r, onA, a)).ok).toBe(true);
    // The connection is the run grant's, never the lease's.
    expect(await r.sql("SELECT run, connection FROM run_grants"))
      .toEqual([{ run: onA.run, connection: a }]);
    await over(r, onA);
    expect(await r.sql("SELECT run FROM run_grants")).toEqual([]);
  });

  it("lets a run on the owner's own sign-in spend on no connection at all", async () => {
    const r = await gated();
    const a = await r.connect("sk-good");
    const b = await r.connect("sk-good-2", ANTHROPIC, "B");
    const signedIn = await leased(r, true, SIGNED_IN);
    for (const connection of [a, b, `c${"0".repeat(24)}`]) {
      expect(await refusedWith(r, signedIn.as(), connection), connection)
        .toBe("egress_run_connection");
    }
    // Nor does its call refresh a connection's credential: nothing was opened.
    expect(await charges(r)).toMatchObject([{ state: "refused" }, { state: "refused" },
                                            { state: "refused" }]);
  });

  it("that reads a sealed endpoint is free: admitted unmetered, charged nothing", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection, { method: "GET", path: "/v1/models",
                                                          bytes_hint: null });
    expect(opened.metering).toBeNull();
    expect(await charges(r)).toMatchObject([{ state: "open", charge: null, est_cost: null }]);
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation, {
      spend: { state: "unknown" } }))).toEqual({ settled: true });
    expect(await charges(r)).toMatchObject([{ state: "settled", charge: null, cost: null }]);
    expect(await runs(r)).toEqual([]);
    expect(await sourceSpend(r)).toEqual([]);
  });

  it("is refused at each admit check, in order, each with its code and a receipt", async () => {
    const r = await gated();
    // Sealing a POST that is no model call, which Anthropic's record does not: under a source
    // with no record, so no read brings it forward to one.
    const connection = await r.connect("sk-good", { ...ANTHROPIC, endpoints: [
      ...ANTHROPIC.endpoints, { origin: "https://api.anthropic.com", paths: ["/v1/models"],
                                methods: ["POST"] }] }, "Key", undefined, "anthropic-unlisted");
    const other = await gated();
    const theirs = await other.connect("sk-good");
    const before = await leased(r);
    // An egress write since its start, whose re-apply finds no sandbox: its network stays at
    // the generation that start applied (1), and the policy's is 2.
    await scripted(r.stub, { networkAnswer: { state: "lost" } });
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, egress: { mode: "allowlist", destinations: [] } } });
    // The lease: another token, then the transform's generation, then the network's.
    expect(await refusedWith(r, before.as(2, "f".repeat(64)), connection))
      .toBe("egress_lease_closed");
    expect(await refusedWith(r, before.as(1), connection)).toBe("egress_policy_stale");
    expect(await refusedWith(r, before.as(2), connection)).toBe("egress_network_stale");
    later();
    expect(await refusedWith(r, before.as(2), connection)).toBe("egress_lease_closed");
    const lease = await leased(r);
    expect(await refusedWith(r, before.as(2), connection)).toBe("egress_lease_closed");
    // The run's connection, before the generations: another owner's, or none, is not it.
    expect(await refusedWith(r, lease.as(1), theirs)).toBe("egress_run_connection");
    expect(await refusedWith(r, lease.as(), `c${"0".repeat(24)}`))
      .toBe("egress_run_connection");
    // The run's own connection: one with no scope stored, an unusable blob.
    const [scope] = await r.sql("SELECT egress FROM connections WHERE id = ?", connection);
    await r.sql("UPDATE connections SET egress = NULL WHERE id = ?", connection);
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_connection_refused");
    await r.sql("UPDATE connections SET egress = ? WHERE id = ?", scope!["egress"]!, connection);
    await r.sql("UPDATE connections SET expires_at = 1 WHERE id = ?", connection);
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_connection_refused");
    await r.sql("UPDATE connections SET expires_at = NULL WHERE id = ?", connection);
    // The endpoint: a path, method or prefix not sealed, or a path naming another host.
    for (const extra of [{ path: "/v1/files" }, { method: "DELETE" }, { path: "/v1/messages-x" },
                         { path: "//api.openai.com/v1/messages" },
                         { path: "/v1/%2e%2e/admin" }]) {
      expect(await refusedWith(r, lease.as(), connection, extra)).toBe("egress_endpoint_refused");
    }
    // A sealed write that is not the source's metered model call, or no body length.
    expect(await refusedWith(r, lease.as(), connection, { path: "/v1/models" }))
      .toBe("egress_unmetered");
    expect(await refusedWith(r, lease.as(), connection, { bytes_hint: null }))
      .toBe("egress_length_required");
    expect(await refusedWith(r, lease.as(), connection, { bytes_hint: 0 }))
      .toBe("egress_length_required");
    await admitted(r, lease, connection);
    expect((await r.sql("SELECT COUNT(*) AS n FROM egress_reservations WHERE state = 'open'"))
      [0]).toEqual({ n: 1 });
  });

  it("refreshes an expiring OAuth credential for a live lease's own run connection only",
     async () => {
    const r = await gated();
    const connection = await r.connectOAuth(OAUTH, Date.now() + 60_000);
    const version = async () =>
      (await r.sql("SELECT version FROM connections WHERE id = ?", connection))[0]!["version"];
    // A live lease whose run was not given the connection refreshes nothing.
    const signedIn = await leased(r, true, SIGNED_IN);
    expect(await refusedWith(r, signedIn.as(), connection,
                             { path: "/v1/responses", model: OPENAI_MODEL }))
      .toBe("egress_run_connection");
    expect(await version()).toBe(1);
    await over(r, signedIn);
    const lease = await leased(r);
    expect(await refusedWith(r, lease.as(1, "f".repeat(64)), connection,
                             { path: "/v1/responses", model: OPENAI_MODEL }))
      .toBe("egress_lease_closed");
    expect(await version()).toBe(1);
    await admitted(r, lease, connection, { path: "/v1/responses", model: OPENAI_MODEL });
    expect(await version()).toBe(2);
  });

  it("opens past only a refused refresh: a refresh whose write fails throws", async () => {
    const r = await gated();
    const connection = await r.connectOAuth(OAUTH, Date.now() + 60_000);
    const lease = await leased(r);
    // The refresh's lease write fails, as a storage fault would.
    await r.sql("CREATE TRIGGER probe BEFORE UPDATE ON connections BEGIN " +
                  "SELECT RAISE(ABORT, 'probe'); END");
    const failed = await failure(() => r.stub.egressOpen(
      lease.as(), request(connection, { path: "/v1/responses", model: OPENAI_MODEL })));
    expect(failed.message).toMatch(/probe/);
  });

  it("is held to the owner's open calls, whichever run opened them, and to no rate a minute",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const now = Date.now() / 1000;
    const fill = (count: number, at: number, state: string) => r.sql(
      "INSERT INTO egress_reservations (id, lease_id, run, token, connection_id, method, " +
        "path, generation, opened_at, state, code, outcome, settled_at) SELECT " +
        "lower(hex(randomblob(16))), ?, ?, ?, ?, 'GET', '/x', 1, ?, ?, ?, ?, ? FROM " +
        "(WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
        "SELECT i FROM n)", lease.lease_id, lease.run, lease.egress, connection, at, state,
      state === "refused" ? "egress_rate" : null, state === "settled" ? "complete" : null,
      state === "open" ? null : at, count);
    const first = await admitted(r, lease, connection);
    // One run's calls, far past the 16 a run of the tier's runs it once had: only the
    // owner's count binds.
    await fill(EGRESS_LIMITS.open - 2, now, "open");
    await admitted(r, lease, connection);
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_rate");
    expect(await r.stub.egressSettle(lease.as(), settle(first.reservation)))
      .toEqual({ settled: true });
    await admitted(r, lease, connection);
    // Any number opened within the minute: only the open ones count.
    await r.sql("DELETE FROM egress_reservations");
    await fill(5_000, now - 10, "settled");
    await fill(30, now - 30, "refused");
    await admitted(r, lease, connection);
  });

  it("receipts every refusal, keeping the newest refusalsKept, apart from the admitted",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    await r.stub.egressSettle(lease.as(), settle(opened.reservation));
    // A full bucket of older refusals: each new one lets the oldest go.
    const kept = EGRESS_LIMITS.refusalsKept;
    await r.sql(
      "INSERT INTO egress_reservations (id, lease_id, run, token, connection_id, method, " +
        "path, generation, opened_at, state, code, settled_at) SELECT " +
        "lower(hex(randomblob(16))), ?, ?, ?, ?, 'GET', '/old', 1, ?, 'refused', 'egress_rate', " +
        "? FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
        "SELECT i FROM n)", lease.lease_id, lease.run, lease.egress, connection,
      Date.now() / 1000 - 60, Date.now() / 1000 - 60, kept);
    for (let i = 0; i < 8; i++) {
      await r.stub.egressOpen(lease.as(), request(connection, { path: `/v1/files/${i}` }));
    }
    const late = await r.stub.egressOpen(lease.as(), request(connection, { path: "/v1/x" }));
    expect(late).toMatchObject({ ok: false, code: "egress_endpoint_refused" });
    expect((late as { receipt: unknown }).receipt).not.toBeNull();
    expect(await r.sql("SELECT COUNT(*) AS n, SUM(path = '/old') AS old FROM " +
                         "egress_reservations WHERE state = 'refused'"))
      .toEqual([{ n: kept, old: kept - 9 }]);
    expect(await r.sql("SELECT state FROM egress_reservations WHERE id = ?", opened.reservation))
      .toEqual([{ state: "settled" }]);
  });

  it("of a suspended owner is refused, and settled still, but not under abuse", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    const platform = { owner: r.name, caller: PLATFORM_CALLER, origin: null };
    await r.stub.admissionSet(platform, { reason: "billing", suspended: true });
    expect(await ended(opened)).toBe(true);
    expect((await failure(() => r.stub.egressOpen(lease.as(), request(connection)))).message)
      .toMatch(/^owner_suspended/);
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation, { outcome: "ended",
                                                                         spend: { state: "unknown" } })))
      .toEqual({ settled: true });
    expect(await rows(r)).toMatchObject([{ ended: "admission", outcome: "ended" }]);
    expect((await failure(() => ownerRun(r.stub, r.bind()))).message)
      .toMatch(/^owner_suspended/);
    await r.stub.admissionSet(platform, { reason: "abuse", suspended: true });
    expect((await failure(() => r.stub.egressSettle(lease.as(), settle(opened.reservation))))
      .message).toMatch(/^owner_suspended/);
  });

  it("takes the egress token's binding, which no other door takes, and only it", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    for (const call of [() => r.stub.policyRead(lease.as()),
                        () => r.stub.fileStat(lease.as(), { path: "/workspace/a" }),
                        () => r.stub.mailboxRead(lease.as(), { limit: 1 })]) {
      expect((await failure(call)).message).toBe(SANDBOX_DOORS);
    }
    for (const call of [() => r.stub.egressOpen(r.bind(), request(connection)),
                        () => r.stub.egressSettle(r.bind(), settle("0".repeat(32))),
                        () => r.stub.egressOpen(lease.synced(), request(connection)),
                        () => r.stub.egressSettle(lease.synced(), settle("0".repeat(32))),
                        // The sync doors take the sync token, never the egress token.
                        () => r.stub.fileChanges(lease.as(), { after: 0, limit: 10 }),
                        () => r.stub.fileSyncCommit(lease.as(), { ...held(lease), ops: [] })]) {
      expect((await failure(call)).message).toBe(SANDBOX_ONLY);
    }
    expect((await failure(() => r.stub.egressOpen(lease.as(1, "short"), request(connection))))
      .message).toBe("invalid sandbox binding");
    // The object's own check: the sync token's hash presented as an egress token.
    expect(await refusedWith(r, lease.as(1, lease.sync), connection)).toBe("egress_lease_closed");
    for (const bad of [{ method: "OPTIONS" }, { path: "v1/messages" }, { path: `/${"p".repeat(2048)}` },
                       { path: "/v1/€" }, { path: "/v1/a b" }, { bytes_hint: -1 },
                       { connection: "c1" }, { extra: 1 }]) {
      expect((await failure(() => r.stub.egressOpen(lease.as(), request(connection, bad))))
        .message).toBe("invalid egress request");
    }
  });

  it("writes nothing for a binding not the binder's exact shape, or for a never-seen owner",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const before = await r.sql("SELECT COUNT(*) AS n FROM egress_reservations");
    for (const binding of [{ ...lease.as(), origin: { kind: "mcp" } },
                           { ...lease.as(), caller: "someone-else" },
                           { ...lease.as(), session: "s" },
                           { ...lease.as(), sandbox: { kind: "egress", token: lease.egress,
                                                       generation: 1, extra: 1 } }]) {
      expect((await failure(() => r.stub.egressOpen(binding as Binding, request(connection))))
        .message).toBe("invalid sandbox binding");
    }
    expect(await r.sql("SELECT COUNT(*) AS n FROM egress_reservations")).toEqual(before);
    // An owner whose object no door has bound yet, so never opened a lease: refused, and no
    // row of its own written.
    const { name: stranger, stub } = await unseededObject();
    expect((await failure(() => stub.egressOpen(
      { owner: stranger, caller: stranger, origin: null,
        sandbox: { kind: "egress", token: lease.egress, generation: 1 } },
      request(connection)))).message).toBe(NO_SANDBOX);
    expect(await runInDurableObject(stub, (_instance, state) => [
      ...state.storage.sql.exec("SELECT COUNT(*) AS n FROM object_owner").toArray(),
      ...state.storage.sql.exec("SELECT COUNT(*) AS n FROM egress_reservations").toArray()]))
      .toEqual([{ n: 0 }, { n: 0 }]);
  });
});

describe("the sync token", () => {
  it("works on the sync doors for its lease and epoch alone, and never on egress", async () => {
    const r = await gated();
    const lease = await leased(r);
    expect(await r.stub.fileChanges(lease.synced(), { after: 0, limit: 10 }))
      .toMatchObject({ cursor: expect.any(Number) });
    expect(await r.stub.fileSyncCommit(lease.synced(), { ...held(lease), ops: [
      { op: "mkdir", path: "/workspace/d", base: null }] }))
      .toMatchObject({ outcomes: [{ path: "/workspace/d", outcome: "committed" }] });
    for (const call of [
      () => r.stub.fileSyncCommit(lease.synced(), { lease_id: lease.lease_id,
                                                    epoch: lease.epoch + 1, ops: [
        { op: "mkdir", path: "/workspace/late", base: null }] }),
      () => r.stub.fileSyncCommit(lease.synced("f".repeat(64)), { ...held(lease), ops: [] }),
      () => r.stub.fileChanges(lease.synced(lease.egress), { after: 0, limit: 10 })]) {
      expect((await failure(call)).message).toBe(SYNC_FENCED);
    }
    for (const call of [() => r.stub.fileStat(lease.synced(), { path: "/workspace/d" }),
                        () => r.stub.policyRead(lease.synced())]) {
      expect((await failure(call)).message).toBe(SANDBOX_DOORS);
    }
    await over(r, lease);
    expect((await failure(() => r.stub.fileChanges(lease.synced(), { after: 0, limit: 10 })))
      .message).toBe(SYNC_FENCED);
  });

  it("works only beside its own lease's egress token: from inside that sandbox",
     async () => {
    const r = await gated();
    const lease = await leased(r);
    for (const egress of ["f".repeat(64), lease.sync]) {
      expect((await failure(() => r.stub.fileChanges(lease.synced(lease.sync, egress),
                                                      { after: 0, limit: 10 }))).message)
        .toBe(SYNC_FENCED);
    }
  });

  it("uploads a file past an inline write as its lease's writer, which its commit takes",
     async () => {
    const r = await gated();
    const lease = await leased(r);
    const bytes = new TextEncoder().encode("y".repeat(6000));
    const hash = createHash("sha256").update(bytes).digest("hex");
    const begun = await r.stub.fileSyncUploadBegin(lease.synced(), {
      ...held(lease), size: bytes.byteLength, chunks: [hash] });
    expect(begun.missing).toEqual([hash]);
    expect(await r.stub.fileSyncUploadChunks(lease.synced(), {
      ...held(lease), intent_id: begun.intent_id, chunks: [{ sha256: hash, bytes }] }))
      .toEqual({ created: 1 });
    expect(await r.stub.fileSyncCommit(lease.synced(), { ...held(lease), ops: [
      { op: "write", path: "/workspace/big.txt", base: null, intent_id: begun.intent_id }] }))
      .toMatchObject({ outcomes: [{ outcome: "committed", entry: { size: 6000 } }] });
    // An upload the owner began is not the lease's to send bytes for.
    const owners = await r.stub.fileUploadBegin(r.bind(), { size: bytes.byteLength,
                                                            chunks: [hash] });
    expect((await failure(() => r.stub.fileSyncUploadChunks(lease.synced(), {
      ...held(lease), intent_id: owners.intent_id, chunks: [{ sha256: hash, bytes }] })))
      .message).toBe(SYNC_FENCED);
    // A lease lost is fenced at the begin.
    expect((await failure(() => r.stub.fileSyncUploadBegin(lease.synced(), {
      lease_id: lease.lease_id, epoch: lease.epoch + 1, size: bytes.byteLength,
      chunks: [hash] }))).message).toBe(SYNC_FENCED);
  });
});

/** Google's record: its model named in the path. */
const GOOGLE = bundled("google_ai_studio");

/** OpenRouter's record: chat completions and Messages by key. */
const OPENROUTER = bundled("openrouter");

/**
 * Each pinned engine's model call as it sends it to the egress door, path and query after
 * the connection (`egress-endpoint.research.md`: pi 1.6.0, Gemini CLI 0.66.0 and Claude
 * Code 2.1.309 run against a stub door, 2026-12-07), by the source record it is made on.
 */
const ENGINE_CALLS = [
  ["pi on OpenRouter's chat completions", "openrouter", "/api/v1/chat/completions"],
  ["pi on OpenRouter's Messages (Claude)", "openrouter", "/api/v1/messages?beta=true"],
  ["pi and Claude Code on Anthropic's Messages", "anthropic", "/v1/messages?beta=true"],
  ["pi on xAI's Responses", "xai", "/v1/responses"],
  ["Gemini CLI on Google's API", "google_ai_studio",
   "/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse"],
] as const;

describe("an engine's model call", () => {
  it.each(ENGINE_CALLS)("admits %s, on a connection of its real source record",
                        async (_engine, source, path) => {
    const r = await gated();
    const connection = await r.connect("sk-good", bundled(source), "Key", undefined, source);
    const lease = await leased(r);
    const opened = await r.stub.egressOpen(lease.as(), request(connection, { path }));
    // A refusal shows its message, which names the call and what the record seals.
    expect(opened.ok ? { metered: opened.metered } : opened.message).toEqual({ metered: true });
  });

  it("refuses a query sent encoded in the path, and names the path it refused", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const lease = await leased(r);
    // `%3F` is a `?` in a path segment: no sealed path, and never read as a query, since the
    // provider would read the path as sent, never the call the check would have admitted.
    const path = "/api/v1/messages%3Fbeta=true";
    const refused = await r.stub.egressOpen(lease.as(), request(connection, { path }));
    expect(refused).toMatchObject({ ok: false, code: "egress_endpoint_refused" });
    expect(refused.ok ? null : refused.message).toMatch(new RegExp(
      `^POST ${path} is not a call this connection is sealed for \\(POST [^)]*` +
      "/api/v1/messages[ ;)]"));
  });
});

/** A connection's models as the object keeps them (`connection_records`). */
async function recordsOf(r: Gated, connection: string): Promise<ModelRecord[]> {
  return (await r.sql("SELECT record FROM connection_records WHERE connection = ?", connection))
    .map(({ record }) => JSON.parse(String(record)) as ModelRecord);
}

/** Models' priced ones, each with what one call of it holds at most (µ$), cheapest first. */
function byHolds(models: ModelRecord[]) {
  return models.filter((model) => model.cost.output > 0)
    .map((model) => ({ model, holds: egressPrice([model], model.contextWindow,
                                                 model.maxTokens) }))
    .sort((a, b) => a.holds - b.holds);
}

/** A connection's priced models, each with what one call of it holds at most (µ$). */
async function pricedModels(r: Gated, connection: string) {
  return byHolds(await recordsOf(r, connection));
}

/** A connection's priced chat-completions models that are no router, cheapest first. */
function chatModels(priced: Awaited<ReturnType<typeof pricedModels>>) {
  return priced.filter(({ model }) => model.api === "openai-completions"
    && !model.id.startsWith("openrouter/"));
}

/** A lease open and applied on the owner's own caps, and its egress binding. */
async function defaultLease(r: Gated): Promise<Leased> {
  return leased(r, false);
}

describe("a call's reservation", () => {
  it.each([
    ["OpenRouter", OPENROUTER, "/api/v1/chat/completions"],
    ["ChatGPT's Responses API", OPENAI, "/v1/responses"],
  ])("lets a fresh owner on the default caps call a normal %s model", async (_what, record, path) => {
    const r = await gated();
    const connection = await r.connect("sk-good", record as never);
    const priced = await pricedModels(r, connection);
    const normal = priced[Math.floor(priced.length / 2)]!;
    const lease = await defaultLease(r);
    const opened = await admitted(r, lease, connection, { path, model: normal.model.id });
    expect(opened.metering).toMatchObject({ model: normal.model.id });
    // A Responses call that names no tier is held at the dearest its API allows.
    const tiered = apiRules(record.upstream.apis[0]!.api)!.tier;
    expect((await charges(r))[0])
      .toMatchObject({ est_cost: Math.ceil(normal.holds * (tiered?.absent ?? 1)) });
  });

  it("admits each API's model call on a source of two, each reserved for a model of its API",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const models = await recordsOf(r, connection);
    const claude = models.find((model) => model.id === "anthropic/claude-opus-5.5")!;
    const chat = models.find((model) => model.api === "openai-completions"
      && !model.id.startsWith("openrouter/") && !model.id.endsWith(":free"))!;
    expect(claude.api).toBe("anthropic-messages");
    const lease = await leased(r);
    expect((await admitted(r, lease, connection, { path: "/api/v1/messages",
                                                   model: claude.id })).metering)
      .toMatchObject({ model: claude.id });
    expect((await admitted(r, lease, connection, { path: "/api/v1/chat/completions",
                                                   model: chat.id })).metering)
      .toMatchObject({ model: chat.id });
    // A model of the other API is not this call's.
    expect(await refusedWith(r, lease.as(), connection, { path: "/api/v1/chat/completions",
                                                          model: claude.id }))
      .toBe("egress_unknown_model");
    expect(await refusedWith(r, lease.as(), connection, { path: "/api/v1/messages",
                                                          model: chat.id }))
      .toBe("egress_unknown_model");
  });

  it("reads a model a path names, as Google's API names it", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", GOOGLE);
    const named = (await pricedModels(r, connection))[0]!;
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection, {
      path: `/v1beta/models/${named.model.id}:streamGenerateContent?alt=sse`,
      model: named.model.id });
    expect(opened.metering).toMatchObject({ model: named.model.id });
    expect(await refusedWith(r, lease.as(), connection, {
      path: "/v1beta/models/no-such-model:streamGenerateContent?alt=sse",
      model: "no-such-model" }))
      .toBe("egress_unknown_model");
    // The path names the model: a reserve naming another, listed or not, is not this call.
    expect(await refusedWith(r, lease.as(), connection, {
      path: "/v1beta/models/no-such-model:streamGenerateContent?alt=sse",
      model: named.model.id }))
      .toBe("egress_unknown_model");
  });

  it("holds a call of the dearest model at that model's own price", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENAI);
    const dearest = (await pricedModels(r, connection)).at(-1)!;
    const lease = await leased(r);
    await admitted(r, lease, connection, { path: "/v1/responses", model: dearest.model.id,
                                           tier: "default" });
    expect((await charges(r))[0]).toMatchObject({ charge: "held", est_cost: dearest.holds,
                                                  max_output_tokens: dearest.model.maxTokens });
  });

  it("holds a router's call at the dearest model it may route to, as routed, and refuses a " +
     "model its vendor prices at nothing that is neither a router nor free", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER, "Key", undefined,
                                       "openrouter");
    const models = await recordsOf(r, connection);
    const router = models.find((model) => model.id === "openrouter/auto")!;
    const free = models.find((model) => model.id.endsWith(":free"))!;
    expect(router.cost).toMatchObject({ input: 0, output: 0 });
    const lease = await leased(r);
    const path = "/api/v1/chat/completions";
    const call = (model: string) => admitted(r, lease, connection, { path, model });
    expect((await call(router.id)).metering).toMatchObject({ model: router.id, routed: true });
    // A router to free models alone holds nothing, and settles, as a free model named alone.
    expect((await call("openrouter/free")).metering).toMatchObject({ routed: false });
    expect((await call(free.id)).metering).toMatchObject({ model: free.id, routed: false });
    // The router's input held at its own window, its output at its own cap, each token at
    // the dearest rate of any model the connection lists.
    const holds = egressPrice(models, router.contextWindow, router.maxTokens);
    expect(holds).toBeGreaterThan(egressPrice([router], router.contextWindow, router.maxTokens));
    expect((await charges(r)).map((row) => row["est_cost"])).toEqual([holds, 0, 0]);
    // A call fanned out to several models, and a router no vendor page was read for.
    for (const model of ["openrouter/fusion", "typesafe/jev-router"]) {
      expect(await refusedWith(r, lease.as(), connection, { path, model }), model)
        .toBe("egress_unknown_model");
    }
  });

  it("holds a router's call to the owner's caps, which a free model's call passes", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER, "Key", undefined,
                                       "openrouter");
    const lease = await cappedLeased(r, { ...ROOMY, run_cost: 1_000 });
    const path = "/api/v1/chat/completions";
    expect(await refusedWith(r, lease.as(), connection, { path, model: "openrouter/auto" }))
      .toBe("egress_spend_refused");
    expect((await charges(r)).at(-1)).toMatchObject({ rule: "run_cost" });
    const free = (await recordsOf(r, connection)).find((model) => model.id.endsWith(":free"))!;
    expect((await admitted(r, lease, connection, { path, model: free.id })).metering)
      .toMatchObject({ routed: false });
  });

  it("holds a call at the dearer model it lists as a fallback, and the caps at that hold",
     async () => {
    const path = "/api/v1/chat/completions";
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const chat = chatModels(await pricedModels(r, connection));
    const [cheap, dear] = [chat[0]!, chat[Math.floor(chat.length / 2)]!];
    // Its vendor may serve the call on the dearer one: held at the dearer's rates and window,
    // for the output the gateway clamps the call to, the named model's cap.
    const listed = Math.max(cheap.holds, egressPrice([dear.model], dear.model.contextWindow,
                                                     cheap.model.maxTokens));
    expect(listed).toBeGreaterThan(cheap.holds);
    const lease = await leased(r);
    expect((await admitted(r, lease, connection, { path, model: cheap.model.id,
                                                   fallbacks: [dear.model.id] })).metering)
      .toMatchObject({ model: cheap.model.id, max_output_tokens: cheap.model.maxTokens });
    expect((await charges(r))[0]).toMatchObject({ est_cost: listed });
    // A cap the named model's call fits whole refuses the listed one.
    const capped = await gated();
    const key = await capped.connect("sk-good", OPENROUTER);
    const held = await cappedLeased(capped, { ...ROOMY, run_cost: cheap.holds });
    expect(await refusedWith(capped, held.as(), key, { path, model: cheap.model.id,
                                                       fallbacks: [dear.model.id] }))
      .toBe("egress_spend_refused");
    expect((await admitted(capped, held, key, { path, model: cheap.model.id })).metering)
      .toMatchObject({ max_output_tokens: cheap.model.maxTokens });
    expect((await charges(capped)).map((row) => [row["rule"], row["est_cost"]]))
      .toEqual([["run_cost", null], [null, cheap.holds]]);
  });

  it("refuses a fallback the connection does not list on the call's API, or whose price is " +
     "not known", async () => {
    const path = "/api/v1/chat/completions";
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const cheap = chatModels(await pricedModels(r, connection))[0]!;
    const lease = await leased(r);
    for (const fallback of ["no-such-model", "anthropic/claude-opus-5.5", "openrouter/fusion"]) {
      expect(await refusedWith(r, lease.as(), connection, {
        path, model: cheap.model.id, fallbacks: [cheap.model.id, fallback] }), fallback)
        .toBe("egress_unknown_model");
    }
  });

  it("refuses a call listing more fallbacks than its source's vendor takes, none where its " +
     "record names no list", async () => {
    const path = "/api/v1/chat/completions";
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const cheap = chatModels(await pricedModels(r, connection))[0]!;
    const most = fallbacksMost(bundledSources().get("openrouter"));
    const lease = await leased(r);
    const call = (count: number) => ({ path, model: cheap.model.id,
                                       fallbacks: Array<string>(count).fill(cheap.model.id) });
    expect((await admitted(r, lease, connection, call(most))).metering)
      .toMatchObject({ fallbacks: call(most).fallbacks });
    expect(await refusedWith(r, lease.as(), connection, call(most + 1)))
      .toBe("egress_unmetered");
    // Anthropic's record names no list: its calls list none.
    const other = await gated();
    const direct = await other.connect("sk-good");
    const run = await leased(other);
    expect(await admitted(other, run, direct)).toMatchObject({ metering: { fallbacks: [] } });
    expect(await refusedWith(other, run.as(), direct, { fallbacks: [MODEL] }))
      .toBe("egress_unmetered");
  });

  it("holds the owner's own fallbacks as its chosen model alone, at the prices of the call, " +
     "not of the pick", async () => {
    const path = "/api/v1/chat/completions";
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const models = await recordsOf(r, connection);
    const record = bundledSources().get("openrouter");
    const chat = chatModels(await pricedModels(r, connection));
    // A priced chosen model and a priced fallback `auto` may hand beside it (`#pick`).
    const [chosen, fallback] = chat.flatMap((than) => chat.filter((other) =>
      other !== than && heldAtMost(record, models, other.model, than.model))
      .map((other) => [than, other] as const))[0]!;
    const lease = await leased(r);
    const call = { path, model: chosen.model.id, fallbacks: [fallback.model.id] };
    await admitted(r, lease, connection, call);
    // The catalog then raises the fallback's price, before the run's next call.
    const dearer = { ...fallback.model, cost: { ...fallback.model.cost,
                                                output: fallback.model.cost.output * 1000 } };
    await r.sql("UPDATE connection_records SET record = ? WHERE connection = ? AND model = ?",
                JSON.stringify(dearer), connection, dearer.id);
    await admitted(r, lease, connection, call);
    const raised = egressPrice([dearer], dearer.contextWindow, chosen.model.maxTokens);
    expect(raised).toBeGreaterThan(chosen.holds);
    expect((await charges(r)).map((row) => row["est_cost"])).toEqual([chosen.holds, raised]);
  });

  /** A wider free mate (1M) and a narrower one (200k) of `freeKey`'s chosen model. */
  const TWO_MATES = [["vendor/b:free", 1_048_576, 262_144],
                     ["vendor/c:free", 200_000, 4_096]] as const;

  /**
   * An `auto` run on a free key under the owner's `models` policy: the chosen model (262k)
   * first by id, then its `mates` (id, window, cap), unscored, so in id order.
   */
  const freeKey = async (models: Record<string, unknown>,
                         mates: readonly (readonly [string, number, number])[] = TWO_MATES) => {
    const base = (await catalog(OPENROUTER)).find((model) => model.api === "openai-completions"
      && !model.id.startsWith("openrouter/"))!;
    const free = (id: string, contextWindow: number, maxTokens: number) => ({
      ...base, id, contextWindow, maxTokens,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
    const listed = [free("vendor/a:free", 262_144, 32_768),
                    ...mates.map(([id, window, cap]) => free(id, window, cap))];
    const r = await gated();
    await r.gateway.arm("credit", { answer: { pays: false } });
    await r.gateway.arm("models", { answer: { models: listed } });
    await r.gateway.arm("listing", { answer: { models: listed.map(({ id }) =>
      ({ id, score: null })) } });
    const connection = await r.connect("sk-good", OPENROUTER, "Key", listed, "openrouter");
    await drainDue(r.stub);
    await meteredFallback(r.stub, r.bind());
    await capped(r, models);
    const lease = await leased(r, false, { engine: "auto" });
    expect(lease.start.model).toBe("vendor/a:free");
    const { model, fallbacks } = lease.start;
    return { r, connection, lease, call: { path: "/api/v1/chat/completions", model, fallbacks } };
  };

  it("holds an auto run's call on a free key under the owner's token cap set at its start, " +
     "its wider free mate neither held nor handed back", async () => {
    const { r, connection, lease, call } = await freeKey({ ...ROOMY, run_tokens: 500_000 });
    // The pick reads no cap: the run is handed every free mate, whatever its window.
    expect(call.fallbacks).toEqual(["vendor/b:free", "vendor/c:free"]);
    expect((await admitted(r, lease, connection, call)).metering)
      .toMatchObject({ model: call.model, fallbacks: ["vendor/c:free"] });
    // Its input held at the chosen's window, which the narrower mate does not pass.
    expect((await charges(r))[0]).toMatchObject({ charge: "held", est_cost: 0,
                                                  est_tokens: 262_144 + 32_768 });
  });

  it("holds an auto run's call on a free key whole with no token cap, and its next call " +
     "under the cap the owner sets while it runs (review 6278793690)", async () => {
    const { r, connection, lease, call } = await freeKey(ROOMY);
    expect(call.fallbacks).toEqual(["vendor/b:free", "vendor/c:free"]);
    const first = await admitted(r, lease, connection, call);
    expect(first.metering).toMatchObject({ fallbacks: ["vendor/b:free", "vendor/c:free"] });
    expect(await r.stub.egressSettle(lease.as(), settle(first.reservation, {
      spend: { state: "failed" } }))).toMatchObject({ settled: true });
    // The cap is set mid-run, between the two windows: the next call is still reserved.
    await capped(r, { ...ROOMY, run_tokens: 500_000 });
    expect((await admitted(r, lease, connection, call)).metering)
      .toMatchObject({ fallbacks: ["vendor/c:free"] });
    expect((await charges(r)).map((row) => row["est_tokens"]))
      .toEqual([1_048_576 + 32_768, 262_144 + 32_768]);
  });

  it("hands an auto run the mates no wider than its model first, so a token cap set at its " +
     "start leaves its call those, wider ones ahead in auto's order (review 6314494457)",
     async () => {
    // A full walk of wider mates (1M), as many as the vendor takes (its record's `most`),
    // offered before one fewer no wider (200k).
    const most = bundledSources().get("openrouter")!.fallbacks!.most;
    const wide = Array.from({ length: most }, (_, at) => `vendor/b${at}:free`);
    const narrow = Array.from({ length: most - 1 }, (_, at) => `vendor/c${at}:free`);
    const { r, connection, lease, call } = await freeKey(
      { ...ROOMY, run_tokens: 500_000 },
      [...wide.map((id) => [id, 1_048_576, 262_144] as const),
       ...narrow.map((id) => [id, 200_000, 4_096] as const)]);
    // The narrow ones take their slots, the one left goes to the first wider, in auto's order.
    expect(call.fallbacks).toEqual([wide[0], ...narrow]);
    expect((await admitted(r, lease, connection, call)).metering)
      .toMatchObject({ fallbacks: narrow });
  });

  it("refuses a model its vendor's listing no longer serves the key", async () => {
    const r = await gated();
    // Two of the models `connect` records, from the catalog. The gate hands this owner's
    // next `listing` to whichever read asks first (`ci/gate-worker.ts`), so no other
    // connection of this owner may have a read in flight when it is armed.
    const [served, dropped] = byHolds(await catalog(OPENROUTER)).map(({ model }) => model.id);
    await r.gateway.arm("listing", { answer: { models: [{ id: served!, score: null }] } });
    const connection = await r.connect("sk-good", OPENROUTER, "Key", undefined,
                                       "openrouter");
    await drainDue(r.stub);
    const lease = await leased(r);
    const path = "/api/v1/chat/completions";
    expect((await admitted(r, lease, connection, { path, model: served! })).metering)
      .toMatchObject({ model: served });
    expect(await refusedWith(r, lease.as(), connection, { path, model: dropped! }))
      .toBe("egress_unknown_model");
  });

  it("refuses a model the connection does not list, or a tier pi-ai cannot price", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENAI);
    const lease = await leased(r);
    expect(await refusedWith(r, lease.as(), connection, { path: "/v1/responses",
                                                         model: "no-such-model" }))
      .toBe("egress_unknown_model");
    expect(await refusedWith(r, lease.as(), connection, { path: "/v1/responses",
                                                         model: OPENAI_MODEL, tier: "scale" }))
      .toBe("egress_unpriced_option");
    // Each refused at its reserve: its row a receipt, charged nothing.
    expect(await charges(r)).toMatchObject([{ state: "refused", charge: null },
                                            { state: "refused", charge: null }]);
  });

  it("holds a priority-tier call, or one naming no tier, at the most pi-ai prices a tier at",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENAI);
    const named = (await pricedModels(r, connection))[0]!;
    const lease = await leased(r);
    const call = (tier: string | null) => admitted(r, lease, connection, {
      path: "/v1/responses", model: named.model.id, tier });
    const standard = await call("default");
    const priority = await call("priority");
    // No tier: the account's own default applies, which may be priority.
    const unnamed = await call(null);
    expect(standard.metering).toMatchObject({ tier: "default" });
    expect(priority.metering).toMatchObject({ tier: "priority" });
    expect(unnamed.metering).toMatchObject({ tier: null });
    expect((await charges(r)).map((row) => row["est_cost"]))
      .toEqual([named.holds, Math.ceil(named.holds * 2.5), Math.ceil(named.holds * 2.5)]);
  });
});

describe("admit, then reserve (egress shape research, A′)", () => {
  it("opens a model call uncharged, then charges it once the gateway's parse reserves it",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await r.stub.egressOpen(lease.as(), request(connection));
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    expect(opened.metered).toBe(true);
    expect(opened).not.toHaveProperty("metering");
    expect(await charges(r)).toEqual([{ state: "open", source: null, charge: null, rule: null,
                                        max_output_tokens: null, est_tokens: null,
                                        est_cost: null, tokens: null, cost: null }]);
    expect(await runs(r)).toEqual([]);
    const reserved = await r.stub.egressReserve(lease.as(), reserving(opened.reservation));
    expect(reserved).toMatchObject({ ok: true, metering: { input_bytes: 120, model: MODEL,
                                                           tier: null } });
    expect((await charges(r))[0]).toMatchObject({ state: "open", source: "anthropic",
                                                  charge: "held" });
    // The charge counts to its run, and to the source's day, as an admitted call's did.
    expect(await runs(r)).toMatchObject([{ requests: 1 }]);
    // The reserve left its stream open: the run's end is what ends it.
    await over(r, lease);
    expect(await ended(opened)).toBe(true);
    expect((await rows(r))[0]).toMatchObject({ ended: "run" });
  });

  it("refuses a second reserve, a free call's, a settled call's, or another token's",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const once = await admitted(r, lease, connection);
    expect((await failure(() => r.stub.egressReserve(lease.as(), reserving(once.reservation))))
      .message).toMatch(/^invalid egress reserve/);
    const free = await admitted(r, lease, connection, { method: "GET", path: "/v1/models",
                                                        bytes_hint: null });
    expect((await failure(() => r.stub.egressReserve(lease.as(), reserving(free.reservation))))
      .message).toMatch(/^invalid egress reserve/);
    const opened = await r.stub.egressOpen(lease.as(), request(connection));
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    const other = lease.as(generationOf(lease.opened.network.network)!, "f".repeat(64));
    expect((await failure(() => r.stub.egressReserve(other, reserving(opened.reservation))))
      .message).toMatch(/^invalid egress reserve/);
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation)))
      .toEqual({ settled: true });
    expect((await failure(() => r.stub.egressReserve(lease.as(), reserving(opened.reservation))))
      .message).toMatch(/^invalid egress reserve/);
    for (const bad of [{ reservation: opened.reservation, model: "a b", tier: null },
                       { reservation: opened.reservation, model: MODEL },
                       { reservation: opened.reservation, model: MODEL, tier: null,
                         fallbacks: MODEL },
                       { reservation: opened.reservation, model: MODEL, tier: null,
                         fallbacks: ["a b"] },
                       { reservation: "x", model: MODEL, tier: null }]) {
      // Refused by its shape, before the settled call it names is looked at.
      expect((await failure(() => r.stub.egressReserve(lease.as(), bad as never))).message)
        .toBe("invalid egress reserve");
    }
  });

  it("ends the stream of a call it refuses, its row the refusal's receipt", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await r.stub.egressOpen(lease.as(), request(connection));
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    const refused = await r.stub.egressReserve(lease.as(), reserving(opened.reservation, {
      model: "no-such-model" }));
    expect(refused).toEqual({ ok: false, code: "egress_unknown_model",
                              message: "egress_unknown_model", receipt: opened.reservation });
    expect(await ended(opened)).toBe(true);
    expect(await rows(r)).toMatchObject([{ state: "refused", code: "egress_unknown_model" }]);
    // The door's settle after it changes nothing.
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation)))
      .toEqual({ settled: false });
  });

  it("settles an admitted call lost when its beats stop before any reserve, charged nothing",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await r.stub.egressOpen(lease.as(), request(connection));
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    await r.sql("UPDATE egress_reservations SET opened_at = opened_at - ?", LOST_AFTER_S + 1);
    await admitted(r, lease, connection);  // the next open recovers the lost one first
    expect((await charges(r))[0]).toMatchObject({ state: "settled", charge: null });
    expect(await state(r, opened.reservation)).toEqual({ state: "settled", outcome: "lost" });
    expect(await ended(opened)).toBe(true);
    expect((await failure(() => r.stub.egressReserve(lease.as(), reserving(opened.reservation))))
      .message).toMatch(/^invalid egress reserve/);
  });
});

describe("the spend caps", () => {
  it.each([
    ["the run's requests", { run_requests: 1 }, null, "run_requests"],
    ["the run's cost", { run_cost: 1 }, null, "run_cost"],
    ["the run's tokens", { run_tokens: 100 }, null, "run_tokens"],
    ["the run's tokens, the input counted in them", { run_tokens: 1_100 }, null, "run_tokens"],
    ["the owner's day", { daily_cost: 1 }, null, "daily_cost"],
    ["the owner's month", { monthly_cost: 1 }, null, "monthly_cost"],
    ["the source's day", { sources: { anthropic: { daily_cost: 1 } } }, null,
     "source_daily_cost"],
    ["the source's month", { sources: { anthropic: { monthly_cost: 1 } } }, null,
     "source_monthly_cost"],
  ])("refuse a call past %s before any forward, its receipt kept",
     async (_what, models, _none, rule) => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await cappedLeased(r, { ...ROOMY, ...models });
    if (rule === "run_requests") {
      await admitted(r, lease, connection);
    }
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    expect((await charges(r)).at(-1)).toMatchObject({ state: "refused", charge: null, rule });
  });

  it("price each model to its own window and cap, at its dearest rates", () => {
    const rates = { input: 1, output: 10, cacheRead: 0, cacheWrite: 2 };
    const wide = { cost: rates, contextWindow: 1_000_000, maxTokens: 1_000 } as ModelRecord;
    const dear = { cost: { ...rates, output: 20, cacheWrite: 3 }, contextWindow: 100_000,
                   maxTokens: 50_000 } as ModelRecord;
    // The wide model's million input tokens at 2, its thousand output at 10; the dear one's
    // hundred thousand at 3 and its 50,000 at 20: the dearer of the two.
    expect(egressPrice([wide, dear], 1_000_000, 50_000))
      .toBe(Math.max(1_000_000 * 2 + 1_000 * 10, 100_000 * 3 + 50_000 * 20));
  });

  it("price a long-context tier for the whole call once its input passes the threshold, " +
     "each price rounded up to the next µ$", () => {
    const tiered = { cost: { input: 3, output: 15, cacheRead: 0, cacheWrite: 0,
                             tiers: [{ inputTokensAbove: 2000, input: 6, output: 30,
                                       cacheRead: 0, cacheWrite: 0 }] },
                     contextWindow: 1_000_000, maxTokens: 100_000 } as ModelRecord;
    // At the threshold, the base rates: 2000 at 3 and 4000 at 15.
    expect(egressPrice([tiered], 2000, 4000)).toBe(2000 * 3 + 4000 * 15);
    // Past it, every token at the tier's: 2001 at 6 and 4000 at 30.
    expect(egressPrice([tiered], 2001, 4000)).toBe(2001 * 6 + 4000 * 30);
    // 1.5 µ$ of input.
    expect(priced({ cost: { input: 0.5, output: 0.25, cacheRead: 0, cacheWrite: 0 } }, 3, 0))
      .toBe(2);
  });

  it("admit a fallback only where its call holds no more than the one reserved for the chosen",
     () => {
    const record = bundledSources().get("openrouter")!;
    const rates = { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1 };
    const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const model = (id: string, cost: Partial<ModelRecord["cost"]> = {}, contextWindow = 100_000,
                   maxTokens = 10_000) =>
      ({ id, contextWindow, maxTokens, cost: { ...rates, ...cost } }) as ModelRecord;
    const CHOSEN = model("acme/chosen");
    const at = (fallback: ModelRecord, chosen = CHOSEN, more: ModelRecord[] = []) =>
      heldAtMost(record, [chosen, fallback, ...more], fallback, chosen);
    // Priced alike, or below, on the same window or a shorter one: admitted.
    expect(at(model("acme/same"))).toBe(true);
    expect(at(model("acme/cheap", { input: 0.5, output: 1 }, 50_000))).toBe(true);
    // Dearer on any rate a call is reserved at: refused.
    expect(at(model("acme/output", { output: 2.5 }))).toBe(false);
    expect(at(model("acme/write", { cacheWrite: 1.25 }))).toBe(false);
    expect(at(model("acme/read", { cacheRead: 1.5 }))).toBe(false);
    // Alike at its base rates but dearer past a long context: refused.
    const tier = { inputTokensAbove: 50_000, ...rates, input: 2, cacheWrite: 2 };
    expect(at(model("acme/long", { tiers: [tier] }))).toBe(false);
    // A longer window at the same rates holds its longer input: refused.
    expect(at(model("acme/wide", {}, 200_000))).toBe(false);
    // Bounded by the hold, not by the window or the cap: a longer window at a cheaper input,
    // and a larger cap, whose output the call is clamped to the chosen's, hold no more.
    expect(at(model("acme/wide-cheap", { input: 0.4, cacheWrite: 0.4 }, 200_000))).toBe(true);
    expect(at(model("acme/long-output", {}, 100_000, 20_000))).toBe(true);
    // A free model holds nothing whatever its window: every free mate is admitted, and a
    // priced one whose longer window raises the hold is not.
    const FREE = model("acme/chosen:free", ZERO, 262_144, 32_768);
    expect(at(model("acme/wide:free", ZERO, 1_048_576, 262_144), FREE)).toBe(true);
    expect(at(model("acme/wide-priced", {}, 1_048_576, 262_144), FREE)).toBe(false);
    // A router is what it may route to: refused while that holds a dearer model.
    const router = model("openrouter/auto", ZERO);
    expect(at(router, CHOSEN, [model("acme/cheap", { input: 0.5 })])).toBe(true);
    expect(at(router, CHOSEN, [model("acme/dear", { output: 3 })])).toBe(false);
    // A model whose price is not known (listed at zero, no router and not free): never.
    expect(at(model("acme/unpriced", ZERO))).toBe(false);
    // A router to a cheap model of a long output and a dear one of a short output is held at
    // each one's rates for its own output: a fallback at the dear one's rates with the cheap
    // one's output would bill past what was held, unless its output is the shortest.
    const routes = { ...record, routers: [{ models: ["acme/router"], to: ["acme/a", "acme/b"],
                                            alone: false, cite: record.routers![0]!.cite }] };
    const routed = [model("acme/router", ZERO, 100_000, 100_000),
                    model("acme/a", { input: 0.5, output: 1 }, 100_000, 100_000),
                    model("acme/b", { output: 4 }, 100_000, 4_000)];
    const fallback = (maxTokens: number) => model("acme/f", { output: 4 }, 100_000, maxTokens);
    const over = (maxTokens: number) => heldAtMost(routes, [...routed, fallback(maxTokens)],
                                                   fallback(maxTokens), routed[0]!);
    expect(over(100_000)).toBe(false);
    expect(over(4_000)).toBe(true);
  });

  it("find the most output a cost room takes by bisection, about log2 of the bound in prices",
     () => {
    // The steepest search: the largest output any model takes, at the policy's largest
    // ceiling, against a cheap record of the real catalog's.
    const record = { cost: { input: 0.029, output: 0.03, cacheRead: 0, cacheWrite: 0 } };
    let calls = 0;
    const fits = (output: number) => {
      calls += 1;
      return priced(record, 50_000, output) <= MODEL_SETTINGS.daily_cost[1];
    };
    expect(largestFitting(100_000_000, fits)).toBe(100_000_000);
    expect(calls).toBeLessThanOrEqual(28);
    calls = 0;
    const room = 1_000_000;
    const found = largestFitting(100_000_000, (output) => {
      calls += 1;
      return priced(record, 50_000, output) <= room;
    });
    expect(calls).toBeLessThanOrEqual(28);
    expect(priced(record, 50_000, found)).toBeLessThanOrEqual(room);
    expect(priced(record, 50_000, found + 1)).toBeGreaterThan(room);
    expect(largestFitting(-1, () => true)).toBe(-1);
    expect(largestFitting(10, () => false)).toBe(-1);
    expect(largestFitting(0, () => true)).toBe(0);
  });

  it("refuse a call the caps leave fewer than the floor's output tokens", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const window = (await recordsOf(r, connection)).find((model) => model.id === MODEL)!
      .contextWindow;
    // Room for the input and 500 output tokens: under the 1,024 a call is worth.
    const lease = await cappedLeased(r, { ...ROOMY, run_tokens: window + 500 });
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    expect((await charges(r)).at(-1)).toMatchObject({ rule: "run_tokens" });
  });

  it("prune the spend counters at each open, so an owner who uses only the sandbox never " +
     "fills them", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    // Old counters, long out of the window: as many as the schema keeps.
    await r.sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
                  "INSERT INTO model_spend (period, source, cost) SELECT 'd:2019-01-01', " +
                  "'old-' || i, 1 FROM n", SPEND_KEPT);
    await admitted(r, lease, connection);
    expect(await r.sql("SELECT COUNT(*) AS n FROM model_spend WHERE period = 'd:2019-01-01'"))
      .toEqual([{ n: 0 }]);
    expect(await sourceSpend(r)).toHaveLength(2);
  });

  it("keep the whole charge when the usage cannot be read, and a refusal's at nothing",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    const [charge] = await charges(r);
    await r.stub.egressSettle(lease.as(), settle(opened.reservation, { outcome: "aborted",
                                                                        spend: { state: "unknown" } }));
    expect(await charges(r)).toMatchObject([{ charge: "unknown", cost: null }]);
    expect(await runs(r)).toMatchObject([{ requests: 1, cost: charge!["est_cost"],
                                           tokens: charge!["est_tokens"] }]);
    expect(await sourceSpend(r)).toEqual([{ p: "d", cost: charge!["est_cost"] },
                                          { p: "m", cost: charge!["est_cost"] }]);
    // A provider's refusal before any output costs nothing, and counts as the run's request
    // still.
    const refused = await admitted(r, lease, connection);
    await r.stub.egressSettle(lease.as(), settle(refused.reservation, { status: 429,
                                                                         spend: { state: "failed" } }));
    expect((await charges(r)).at(-1)).toMatchObject({ charge: "failed", cost: 0, tokens: 0 });
    expect(await runs(r)).toMatchObject([{ requests: 2, cost: charge!["est_cost"] }]);
    expect((await failure(() => r.stub.egressSettle(lease.as(), settle(refused.reservation, {
      spend: { state: "succeeded", tokens: -1, cost: 1 } })))).message)
      .toBe("invalid egress settle");
    // The model the answer says served it is kept on the receipt.
    const snapshot = await admitted(r, lease, connection);
    await r.stub.egressSettle(lease.as(), settle(snapshot.reservation, {
      spend: { ...DONE, served: "model-x-2026-01-01" } }));
    expect((await r.stub.egressReceipts(r.bind())).receipts[0])
      .toMatchObject({ reservation: snapshot.reservation, charge: "succeeded",
                       served: "model-x-2026-01-01" });
    // A bill within its hold tells the owner nothing but the model its run is given.
    expect((await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type !== MODEL_CHOSEN)).toEqual([]);
    expect((await failure(() => r.stub.egressSettle(lease.as(), settle(snapshot.reservation, {
      spend: { ...DONE, served: "a b" } })))).message).toBe("invalid egress settle");
    // A settled charge never moves again.
    await expect(r.sql("UPDATE egress_reservations SET charge = 'held' WHERE charge = 'failed'"))
      .rejects.toThrow(/settled once/);
  });

  it("keep the reset a refused call's vendor stated on its run, whole seconds since the epoch " +
     "up to RESET_LATEST_S, the latest of its calls'; refused as anything else", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const reset = async () => (await r.sql("SELECT vendor_reset FROM runs WHERE id = ?",
                                           lease.run))[0]!["vendor_reset"];
    const refused = (reservation: string, spend: Record<string, unknown>) =>
      r.stub.egressSettle(lease.as(), settle(reservation, { status: 429, spend }));
    const first = await admitted(r, lease, connection);
    for (const bad of [-1, 1.5, "60", null, RESET_LATEST_S + 1, Number.MAX_SAFE_INTEGER]) {
      expect((await failure(() => refused(first.reservation, { state: "failed", reset: bad })))
        .message, String(bad)).toBe("invalid egress settle");
    }
    // A reset is a refused call's: an outcome not known states none.
    expect((await failure(() => refused(first.reservation, { state: "unknown", reset: 60 })))
      .message).toBe("invalid egress settle");
    expect(await reset()).toBeNull();
    const at = Math.floor(Date.now() / 1000) + 60;
    expect(await refused(first.reservation, { state: "failed", reset: at }))
      .toEqual({ settled: true });
    expect(await reset()).toBe(at);
    // Each later call's reset moves it only later; a call that states none leaves it.
    for (const [spend, kept] of [[{ state: "failed", reset: at - 30 }, at],
                                 [{ state: "failed" }, at],
                                 [{ state: "failed", reset: RESET_LATEST_S }, RESET_LATEST_S]] as
           const) {
      const call = await admitted(r, lease, connection);
      expect(await refused(call.reservation, spend)).toEqual({ settled: true });
      expect(await reset()).toBe(kept);
    }
  });

  it("keep the limit a refused call's vendor stated on its row, account or upstream on a " +
     "failed spend alone; its run's is the account's where any refused call says so, else " +
     "unknown where any states none, else upstream", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const ended = (reservation: string, status: number, spend: Record<string, unknown>) =>
      r.stub.egressSettle(lease.as(), settle(reservation, { status, spend }));
    const kept = async (reservation: string) => (await r.sql(
      "SELECT limit_class FROM egress_reservations WHERE id = ?", reservation))[0]!["limit_class"];
    const limit = async () => ((await r.stub.agentStatus(r.bind(), { run_id: lease.run })) as
      { limit?: unknown }).limit;
    const first = await admitted(r, lease, connection);
    for (const bad of [{ ...DONE, limit: "upstream" }, { state: "unknown", limit: "upstream" },
                       { state: "failed", limit: "unknown" }, { state: "failed", limit: null },
                       { state: "failed", limit: "Upstream" }, { state: "failed", limit: 1 }]) {
      expect((await failure(() => ended(first.reservation, 429, bad))).message,
             JSON.stringify(bad)).toBe("invalid egress settle");
    }
    // No call refused, nor one served: the run names no limit.
    expect(await limit()).toBeNull();
    expect(await ended(first.reservation, 200, DONE)).toEqual({ settled: true });
    expect(await kept(first.reservation)).toBeNull();
    expect(await limit()).toBeNull();
    for (const [status, spend, row, run] of [
      [429, { state: "failed", limit: "upstream" }, "upstream", "upstream"],
      [429, { state: "failed", reset: RESET_LATEST_S, limit: "upstream" }, "upstream",
       "upstream"],
      // A refusal that names no limit (another vendor's, or a value its record lists not).
      [503, { state: "failed" }, null, "unknown"],
      [429, { state: "failed", limit: "upstream" }, "upstream", "unknown"],
      [429, { state: "failed", limit: "account" }, "account", "account"],
      [429, { state: "failed", limit: "upstream" }, "upstream", "account"],
    ] as const) {
      const call = await admitted(r, lease, connection);
      expect(await ended(call.reservation, status, spend)).toEqual({ settled: true });
      expect(await kept(call.reservation), JSON.stringify(spend)).toBe(row);
      expect(await limit(), JSON.stringify(spend)).toBe(run);
    }
  });

  it("record a bill above its hold in full, every cap counting it, and refuse one past " +
     "METERED_COST_MAX, which no counter holds exactly", async () => {
    const probe = await gated();
    const probed = await probe.connect("sk-good");
    await admitted(probe, await leased(probe), probed);
    const [{ est_cost: one }] = (await charges(probe)) as [{ est_cost: number }];
    const r = await gated();
    const connection = await r.connect("sk-good");
    // The owner's day has room for three holds; the overspend takes ten.
    const lease = await cappedLeased(r, { ...ROOMY, daily_cost: one * 3 });
    const over = await admitted(r, lease, connection);
    const bill = (one * 10) / 1_000_000;
    // Past the bound, or no number a counter can hold: refused, and nothing moved.
    for (const cost of [1e308, METERED_COST_MAX * (1 + 1e-9), Number.MAX_VALUE]) {
      expect((await failure(() => r.stub.egressSettle(lease.as(), settle(over.reservation, {
        spend: { ...DONE, cost } })))).message).toBe("invalid egress settle");
    }
    expect(await sourceSpend(r)).toEqual([{ p: "d", cost: one }, { p: "m", cost: one }]);
    expect(() => costMicros(1e308)).toThrow(RangeError);
    const overspent = async () => (await r.stub.noticeList(r.bind())).notices
      .filter((notice) => notice.type === "egress_overspent").length;
    expect(await overspent()).toBe(0);
    expect(await r.stub.egressSettle(lease.as(), settle(over.reservation, {
      spend: { ...DONE, cost: bill } }))).toEqual({ settled: true });
    // The owner is told once, since the caps now count more than any hold said.
    expect(await overspent()).toBe(1);
    expect((await r.stub.egressReceipts(r.bind())).receipts[0])
      .toMatchObject({ reservation: over.reservation, charge: "succeeded", est_cost: one,
                       cost: one * 10 });
    expect(await runs(r)).toMatchObject([{ requests: 1, cost: one * 10 }]);
    expect(await sourceSpend(r)).toEqual([{ p: "d", cost: one * 10 }, { p: "m", cost: one * 10 }]);
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    expect((await charges(r)).at(-1)).toMatchObject({ rule: "daily_cost" });
    // At the bound, exact; and counters past what SQLite's SUM adds still read.
    const most = await gated();
    const mostly = await most.connect("sk-good");
    const box = await cappedLeased(most, { ...ROOMY, daily_cost: one * 3 });
    const top = await admitted(most, box, mostly);
    await most.stub.egressSettle(box.as(), settle(top.reservation, {
      spend: { ...DONE, cost: METERED_COST_MAX } }));
    expect((await charges(most))[0]).toMatchObject({ cost: METERED_COST_MAX * 1_000_000 });
    await most.sql("INSERT INTO model_spend (period, source, cost) SELECT period, 'other', " +
                     "9223372036854775807 FROM model_spend WHERE period LIKE 'd:%'");
    expect(await refusedWith(most, box.as(), mostly)).toBe("egress_spend_refused");
    expect((await charges(most)).at(-1)).toMatchObject({ rule: "daily_cost" });
  });

  it("let two calls at once never pass a cap between them", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const probe = await gated();
    const probed = await probe.connect("sk-good");
    const box = await leased(probe);
    await admitted(probe, box, probed);
    const [{ est_cost: one }] = (await charges(probe)) as [{ est_cost: number }];
    // Room for one whole call's charge, not two.
    const lease = await cappedLeased(r, { ...ROOMY, run_cost: one + Math.floor(one / 2) });
    const [first, second] = await Promise.all([
      r.stub.egressOpen(lease.as(), request(connection)),
      r.stub.egressOpen(lease.as(), request(connection))]);
    if (!first.ok || !second.ok) {
      throw new Error("both are admitted: admission charges nothing");
    }
    // Their reserves at once, each in its own unit.
    const reserved = await Promise.all([first, second].map((opened) =>
      r.stub.egressReserve(lease.as(), reserving(opened.reservation))));
    expect(reserved.map((each) => each.ok)).toContain(true);
    const holding = (await charges(r)).filter((row) => row["charge"] === "held");
    const total = holding.reduce((sum, row) => sum + (row["est_cost"] as number), 0);
    expect(total).toBeLessThanOrEqual(one + Math.floor(one / 2));
    expect((await runs(r))[0]!["cost"]).toBe(total);
    // The second is shrunk to what the first left, or refused when that is under the floor.
    const refusals = (await charges(r)).filter((row) => row["state"] === "refused");
    for (const refusal of refusals) {
      expect(refusal).toMatchObject({ rule: "run_cost" });
    }
  });

  it("count a run as its own: a new run starts afresh, its own counters on its receipt",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await cappedLeased(r, { ...ROOMY, run_requests: 2 });
    const open = await admitted(r, lease, connection);
    await admitted(r, lease, connection);
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    await r.stub.egressSettle(lease.as(), settle(open.reservation));
    // Settled, its request still counts: the run's cap is its calls, not those open.
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    // A second run beside it, on the same lease, starts afresh on counters of its own.
    const next = await leased(r, false);
    expect(next.lease_id).toBe(lease.lease_id);
    expect(next.run).not.toBe(lease.run);
    await admitted(r, next, connection);
    expect(await runs(r)).toMatchObject([{ run: lease.run, requests: 2 },
                                         { run: next.run, requests: 1 }]);
    // The first run's own calls still refuse it, never the second's.
    RUN = lease.run;
    expect(await refusedWith(r, lease.as(), connection)).toBe("egress_spend_refused");
    // A settled run keeps its counters on its receipt.
    await over(r, lease);
    expect(await r.stub.agentStatus(r.bind(), { run_id: lease.run }))
      .toMatchObject({ state: "succeeded", requests: 2 });
  });
});

describe("the spend counters", () => {
  /** The first instant of 2026-12, seconds. */
  const DECEMBER = Date.UTC(2026, 11, 1) / 1000;
  /** Another source's counters, by period. */
  const others = async (r: Gated) => (await r.sql(
    "SELECT period FROM model_spend WHERE source = 'other' ORDER BY period"))
    .map((row) => row["period"]);

  it("are kept until every charge reserved in their period has settled, and no longer, " +
     "each reserve pruning before it adds one", async () => {
    // The last charge reserved on 29 November may settle until a moment before this.
    const edge = Date.UTC(2026, 10, 30) / 1000 + SETTLED_WITHIN_S;
    clockAt(edge - 1);
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    for (const period of ["d:2026-11-28", "d:2026-11-29", "d:2026-11-30", "d:2026-12-01",
                          "m:2026-10", "m:2026-11", "m:2026-12"]) {
      await r.sql("INSERT INTO model_spend (period, source, cost) VALUES (?, 'other', 1)",
                  period);
    }
    await admitted(r, lease, connection);
    expect(await others(r)).toEqual(["d:2026-11-29", "d:2026-11-30", "d:2026-12-01",
                                     "m:2026-11", "m:2026-12"]);
    clockAt(edge);
    await admitted(r, lease, connection);
    expect(await others(r)).toEqual(["d:2026-11-30", "d:2026-12-01", "m:2026-11",
                                     "m:2026-12"]);
  });

  it("hold a charge reserved before midnight until it settles, its settle moving its own " +
     "counters", async () => {
    clockAt(DECEMBER - 10);
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const first = await admitted(r, lease, connection);
    // Another call's reserve, past midnight, prunes before the first settles.
    clockAt(DECEMBER + 5);
    await admitted(r, lease, connection);
    expect(await r.stub.egressSettle(lease.as(), settle(first.reservation)))
      .toEqual({ settled: true });
    expect(await r.sql("SELECT period, cost FROM model_spend WHERE period < 'd:2026-12' " +
                         "OR period = 'm:2026-11' ORDER BY period"))
      .toEqual([{ period: "d:2026-11-30", cost: 4200 }, { period: "m:2026-11", cost: 4200 }]);
  });
});

describe("a change that ends egress", () => {
  it("is a policy write: its streams end; the network is stale only when egress changed",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation,
                                            policy: { ...policy, models: { ...ROOMY,
                                                                           run_requests: 50 } } });
    expect(await ended(opened)).toBe(true);
    expect(await rows(r)).toMatchObject([{ state: "open", ended: "policy" }]);
    // A write that leaves the egress table as it was leaves the network current: the lane
    // it wakes re-applies nothing.
    await drainDue(r.stub);
    expect((await recorder(r.stub)).networks).toEqual([]);
    await admitted(r, lease, connection);
    // A policy change outside the document (an agent's wake limits: \`Policy.changed\`), neither.
    await r.sql("UPDATE owner_policy SET generation = generation + 1");
    await admitted(r, lease, connection);
    // An egress write whose re-apply finds no sandbox (\`lost\`): the network stays stale.
    await scripted(r.stub, { networkAnswer: { state: "lost" } });
    const latest = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: latest.generation, policy: {
      ...latest.policy, egress: { mode: "allowlist", destinations: [] } } });
    await drainDue(r.stub);
    const { networks } = await recorder(r.stub);
    expect(networks).toMatchObject([{
      lease: { lease_id: lease.lease_id, epoch: lease.epoch },
      network: { mode: "allowlist", boundary: false } }]);
    expect(networks.map((each) => generationOf(each.network.network))).toEqual([2]);
    expect(await refusedWith(r, lease.as(1), connection)).toBe("egress_policy_stale");
    expect(await refusedWith(r, lease.as(2), connection)).toBe("egress_network_stale");
    // The next start that opens a lease carries the new network, and applies it.
    later();
    const next = await leased(r, false);
    expect(generationOf(next.opened.network.network)).toBe(2);
    expect(await r.stub.egressOpen(next.as(2), request(connection)))
      .toMatchObject({ ok: true, generation: 2 });
  });

  it("is its run's end, its lease's successor, or its connection's revoke, each its own " +
     "streams only", async () => {
    const r = await gated();
    const first = await r.connect("sk-good");
    const second = await r.connect("sk-good-2", ANTHROPIC, "Second");
    const third = await r.connect("sk-good-3", ANTHROPIC, "Third");
    const lease = await leased(r, true, onKey(first));
    const a = await admitted(r, lease, first);
    // Another connection's revoke leaves the stream be; its own connection's ends it.
    await r.stub.connectionRevoke(r.session(), { connection: second });
    expect((await rows(r))[0]).toMatchObject({ ended: null });
    await r.stub.connectionRevoke(r.session(), { connection: first });
    expect(await ended(a)).toBe(true);
    await over(r, lease);
    const next = await leased(r, true, onKey(third));
    expect(next.lease_id).not.toBe(lease.lease_id);
    const b = await admitted(r, next, third);
    await over(r, next);
    expect(await ended(b)).toBe(true);
    expect(await rows(r)).toMatchObject([{ ended: "connection" }, { ended: "run" }]);
    const last = await leased(r, true, onKey(third));
    const c = await admitted(r, last, third);
    later();
    await leased(r, false, onKey(third));
    // The lapsed lease's run was lost: settled unknown, its streams ended with it.
    expect(await ended(c)).toBe(true);
    expect((await rows(r)).at(-1)).toMatchObject({ ended: "run" });
    expect(await r.stub.agentStatus(r.bind(), { run_id: last.run }))
      .toMatchObject({ state: "unknown", code: "lost" });
  });
});

describe("a lease given back", () => {
  it("ends its streams when a sign-in that held it ends (leaseFreed)", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await capped(r, ROOMY);
    await defineAgent(r.stub, r.bind(), "main", { ...onKey(connection), scopes: [] });
    // A sign-in holds the owner's lease first, so the run joins it: the sign-in's start
    // opened the lease, carrying its network.
    const { id } = await r.stub.signinStart(r.bind(), { engine: "claude-code" }) as { id: string };
    const signin = (await recorder(r.stub)).signins.at(-1)! as SandboxSignin;
    const sl = signin as unknown as SandboxStart;
    expect(await r.sql("SELECT network_generation FROM sandbox_leases"))
      .toEqual([{ network_generation: generationOf(sl.network!.network) }]);
    await scripted(r.stub, { answer: { started: false, code: SANDBOX_WAITING } });
    let call: EgressOpened | EgressRefusal | null = null;
    const run = await whileOut(r.name, "start", () => r.stub.agentSubmit(
      r.bind(), { message: "go", client_send_id: "q-2" }), async () => {
      const start = (await recorder(r.stub)).starts.at(-1)!;
      call = await r.stub.egressOpen({
        owner: r.name, caller: r.name, origin: null, sandbox: {
          kind: "egress", token: hashOf("egress", egressTokenOf(sl.network!.network)!),
          generation: generationOf(sl.network!.network)!, secret: hashed(secretOf(start)) } },
        { run: start.run, connection, method: "GET", path: "/v1/models", bytes_hint: null });
    });
    expect(run).toMatchObject({ state: "waiting", code: SANDBOX_WAITING });
    expect(call).toMatchObject({ ok: true });
    // The sign-in still holds the lease: the run's wait gave nothing back, the stream is live.
    expect((await rows(r)).at(-1)).toMatchObject({ state: "open", ended: null });
    // The sign-in ends: its lease is given back, and the stream under it with it.
    await r.stub.signinEvents(runnerSandbox(r, sl), { id, frames: [
      { seq: 1, at: Date.now() / 1000, event: { type: "ta.signin", state: "cancelled" } }],
      end: { exit_code: 1 } });
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
    expect((await rows(r)).at(-1)).toMatchObject({ ended: "lease" });
  });

  it("ends its streams: a start the sandbox has no room for gives its lease back", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await capped(r, ROOMY);
    await defineAgent(r.stub, r.bind(), "main", { ...onKey(connection), scopes: [] });
    // While the start is out (the run queued, its lease and grant live), the run's process
    // opens a model call on its lease; then the sandbox answers it has no room.
    await scripted(r.stub, { answer: { started: false, code: SANDBOX_WAITING } });
    let call: EgressOpened | EgressRefusal | null = null;
    const run = await whileOut(r.name, "start", () => r.stub.agentSubmit(
      r.bind(), { message: "go", client_send_id: "q-1" }), async () => {
      const start = (await recorder(r.stub)).starts.at(-1)!;
      call = await r.stub.egressOpen({
        owner: r.name, caller: r.name, origin: null, sandbox: {
          kind: "egress", token: hashOf("egress", egressTokenOf(start.network!.network)!),
          generation: generationOf(start.network!.network)!, secret: hashed(secretOf(start)) } },
        { run: start.run, connection, method: "GET", path: "/v1/models", bytes_hint: null });
    });
    expect(run).toMatchObject({ state: "waiting", code: SANDBOX_WAITING });
    expect(call).toMatchObject({ ok: true });
    // Its run never started, so no run's end ended the stream: the lease's did, its signal
    // closed as the start's answer gave the lease back.
    expect(await ended(call! as EgressOpened)).toBe(true);
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
    expect((await rows(r)).at(-1)).toMatchObject({ ended: "lease" });
  });
});

describe("the owner's erasure", () => {
  it("ends every stream, and then every door refuses", async () => {
    const owner = `owner-${crypto.randomUUID()}`;
    const stub = await admittedOwner(owner);
    const bind = (extra: Partial<Binding> = {}): Binding =>
      ({ owner, caller: owner, origin: null,
         ...("sandbox" in extra ? {} : { control: OPEN_RECORD }), ...extra });
    const { session: cookie } = await stub.sessionOpen(bind({ authenticated_at: signedIn() }));
    const session = bind({ session: cookie });
    const prepared = await stub.connectionPrepare(session, {
      source: "anthropic", kind: "api_key", display_name: "Key", provider: "anthropic",
      revocable: false });
    const sealed = await env.CONNECT.seal(owner, prepared.connection, 1, "sk-good", ANTHROPIC);
    await stub.connectionCommit(session, {
      connection: prepared.connection, version: 1, blob: sealed.blob, kid: sealed.kid,
      models: await catalog(ANTHROPIC), egress: await scopeOf(ANTHROPIC) });
    const { start } = await ownerRun(stub, bind(), { engine: "pi", pin: keyPin(prepared.connection),
                                                     scopes: [] });
    RUN = start.run;
    const sandbox = bind({ sandbox: { kind: "egress",
                                      token: hashOf("egress",
                                                    egressTokenOf(start.network!.network)!),
                                      generation: 1, secret: hashed(secretOf(start)) } });
    const open = await stub.egressOpen(sandbox, request(prepared.connection));
    expect(open.ok).toBe(true);
    await erasedWhole(stub, owner, session);
    expect(await ended(open as EgressOpened)).toBe(true);
    expect((await failure(() => stub.egressOpen(sandbox, request(prepared.connection))))
      .message).toMatch(/^owner_erased/);
  });
});

describe("a reservation", () => {
  it("beaten by its door stays open; with its beats stopped it is settled lost within " +
     "minutes, and past the day's deadline whatever its beats", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    // Opened long ago, but beaten just now: its door still streams it.
    await r.sql("UPDATE egress_reservations SET opened_at = opened_at - ?", 10 * LOST_AFTER_S);
    expect(await r.stub.egressBeat(lease.as(), { reservation: opened.reservation }))
      .toEqual({ beat: true });
    await admitted(r, lease, connection);
    expect((await state(r, opened.reservation)))
      .toMatchObject({ state: "open" });
    // Its beats stop (a doors restart): lost three beats on, its slot and charge let go.
    await r.sql("UPDATE egress_reservations SET beat_at = beat_at - ? WHERE id = ?",
                LOST_AFTER_S + 1, opened.reservation);
    await admitted(r, lease, connection);
    expect((await state(r, opened.reservation)))
      .toMatchObject({ state: "settled", outcome: "lost" });
    expect(await r.stub.egressBeat(lease.as(), { reservation: opened.reservation }))
      .toEqual({ beat: false });
    // A row beaten forever is still lost past the door's one-day deadline.
    const forever = await admitted(r, lease, connection);
    await r.sql("UPDATE egress_reservations SET opened_at = opened_at - ? WHERE id = ?",
                EGRESS_DEADLINE_S + 2 * EGRESS_BEAT_S, forever.reservation);
    await r.stub.egressBeat(lease.as(), { reservation: forever.reservation });
    await admitted(r, lease, connection);
    expect((await state(r, forever.reservation)))
      .toMatchObject({ state: "settled", outcome: "lost" });
  });

  it("never settled is settled lost past its door's deadline, its charge unknown", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    const opened = await admitted(r, lease, connection);
    await r.sql("UPDATE egress_reservations SET opened_at = opened_at - ?", LOST_AFTER_S - 5);
    await admitted(r, lease, connection);
    expect((await rows(r))[0]).toMatchObject({ state: "open" });
    await r.sql("UPDATE egress_reservations SET opened_at = opened_at - 10 WHERE id = ?",
                opened.reservation);
    await admitted(r, lease, connection);
    expect((await rows(r))[0]).toMatchObject({ state: "settled", outcome: "lost" });
    expect((await charges(r))[0]).toMatchObject({ charge: "unknown", cost: null });
    expect(await ended(opened)).toBe(true);
    expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation)))
      .toEqual({ settled: false });
  });

  it("keeps a blob the gateway resealed meanwhile, by the connection's compare-and-swap",
     async () => {
    const r = await gated();
    const prepared = await r.stub.connectionPrepare(r.session(), {
      source: "openai", kind: "api_key", display_name: "Old", provider: "openai",
      revocable: false });
    const blob = await keySealed("k1", r.name, prepared.connection, "sk-old", OPENAI);
    await r.stub.connectionCommit(r.session(), {
      connection: prepared.connection, version: 1, blob, kid: "k1",
      models: await catalog(OPENAI), egress: await scopeOf(OPENAI) });
    const lease = await leased(r);
    const opened = await admitted(r, lease, prepared.connection,
                                  { path: "/v1/responses", model: OPENAI_MODEL });
    const resealed = await env.GATEWAY.reseal(r.name, prepared.connection, 1, opened.blob);
    expect(await r.stub.egressSettle(lease.as(), { ...settle(opened.reservation), resealed }))
      .toEqual({ settled: true });
    expect(await r.sql("SELECT version, kid FROM connection_secrets WHERE connection_id = ?",
                       prepared.connection)).toEqual([{ version: 2, kid: resealed.kid }]);
  });
});

describe("the sandbox's lease", () => {
  it("is its authority's sandbox lease, with its two MAC'd tokens' hashes and the runner's, " +
     "which its last run's end clears",
     async () => {
    const r = await gated();
    const lease = await leased(r);
    const tokens = { egress: lease.opened.egress_token, sync: lease.opened.sync_token };
    for (const [kind, token] of Object.entries(tokens) as ["egress" | "sync", string][]) {
      expect(token).toMatch(/^[A-Za-z0-9_-]+\.0\.[A-Za-z0-9_-]{43}\.k1\.[A-Za-z0-9_-]{43}$/);
      // It has no deadline of its own: it lives while its lease is renewed.
      expect(verifyToken(env.ROUTING_KEYRING, kind, token)!.expires).toBe(0);
      expect(verifyToken(env.ROUTING_KEYRING, kind, token)!.owner).toBe(r.name);
      // Each is its own kind's alone.
      expect(verifyToken(env.ROUTING_KEYRING, kind === "egress" ? "sync" : "egress", token))
        .toBeNull();
    }
    expect(lease.egress).not.toBe(lease.sync);
    expect(await r.sql("SELECT authority, lease_id, epoch, egress_token, sync_token, " +
                         "network_generation FROM sandbox_leases"))
      .toEqual([{ authority: "owner", lease_id: lease.lease_id, epoch: lease.epoch,
                  egress_token: lease.egress, sync_token: lease.sync,
                  network_generation: 1 }]);
    expect(await r.sql("SELECT epoch FROM file_space")).toEqual([{ epoch: lease.epoch }]);
    expect(JSON.stringify(await r.sql("SELECT * FROM sandbox_leases")))
      .not.toContain(lease.opened.egress_token.split(".")[2]);
    // Its runner's every event batch is its heartbeat: the lease lives on from that batch.
    const [opened] = await r.sql("SELECT lease_expires FROM sandbox_leases") as
      { lease_expires: number }[];
    later(30);
    await r.stub.runEvents(runnerBinding(r, lease.start), { frames: [] });
    const [renewed] = await r.sql("SELECT lease_expires FROM sandbox_leases") as
      { lease_expires: number }[];
    expect(renewed!.lease_expires).toBeGreaterThanOrEqual(opened!.lease_expires + 29);
    // No run meets a deadline: the tokens die with the lease, given back once its last run
    // ends.
    await over(r, lease);
    expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
    expect(await refusedWith(r, lease.as(), await r.connect("sk-good")))
      .toBe("egress_lease_closed");
    const first = await leased(r);
    later();
    const next = await leased(r);
    // A lapsed lease's successor has tokens of its own, its network applied by its own start.
    expect(await r.sql("SELECT egress_token, network_generation FROM sandbox_leases"))
      .toEqual([{ egress_token: next.egress, network_generation: 1 }]);
    expect(first.egress).not.toBe(next.egress);
  });

  it("hands the sandbox its policy and its clients' environment", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const { start } = await ownerRun(r.stub, r.bind(), { engine: "claude-code",
                                                         pin: keyPin(connection),
                                                         scopes: [] });
    const { config } = start;
    expect(config.generation).toBe(1);
    expect(config.egress).toEqual({ mode: "open", destinations: [] });
    // The run's whole environment: HOME, the record's own variables and the key's.
    expect(config.env).toMatchObject({ HOME: "{home}", CLAUDE_CONFIG_DIR: "{home}/.claude",
                                       DISABLE_AUTOUPDATER: "1" });
    expect(config.inherit).toEqual(RUN_BASICS);
    // Claude Code carries the run's secret as a header, its base URL the run alone.
    expect(config.env["ANTHROPIC_BASE_URL"])
      .toBe(`https://egress.tinyassets.io/r/${start.run}/c/${connection}/`);
    expect(config.env["ANTHROPIC_CUSTOM_HEADERS"]).toBe(`x-ta-run: ${secretOf(start)}`);
    expect(config.env["ANTHROPIC_API_KEY"]).toMatch(new RegExp(`^ta_ph_${connection}_[0-9a-f]{32}$`));
    expect(JSON.stringify(config)).not.toContain("sk-good");
  });

  it("gives a run the base of its model's API on a source of two, and one naming none a " +
     "model its connection lists", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good", OPENROUTER);
    const started = async (engine: string, model?: string) => (await ownerRun(r.stub, r.bind(), {
      engine, pin: keyPin(connection, "openrouter"), scopes: [],
      ...(model === undefined ? {} : { model }) })).start;
    const apis = new Map((await recordsOf(r, connection)).map((model) => [model.id, model.api]));
    const paths: Readonly<Record<string, string>> = { "anthropic-messages": "/api",
                                                      "openai-completions": "/api/v1" };
    const base = (start: SandboxStart) => `https://egress.tinyassets.io/r/${start.run}/${
      secretOf(start)}/c/${connection}${paths[apis.get(start.model!)!]!}`;
    const chat = [...apis].find(([, api]) => api === "openai-completions")![0];
    for (const model of ["anthropic/claude-opus-5.5", chat]) {
      const start = await started("pi", model);
      expect(start.model).toBe(model);
      expect(start.config.env["OPENROUTER_BASE_URL"]).toBe(base(start));
    }
    // Naming none, it is given a model the connection lists (the one `auto` would pick, as
    // the runs test holds), never its engine's own default, and that model's API's base.
    const unnamed = await started("pi");
    expect(apis.has(unnamed.model!)).toBe(true);
    expect(unnamed.config.env["OPENROUTER_BASE_URL"]).toBe(base(unnamed));
  });

  it("gives a run on the owner's own sign-in no key, though the owner has one", async () => {
    const r = await gated();
    await r.connect("sk-good");
    const { start: { config } } = await ownerRun(r.stub, r.bind(), { ...SIGNED_IN, scopes: [] });
    // The allow-list alone: HOME and Claude Code's own variables, no key and no base URL.
    expect(config.env).toEqual(runEnv(bundledSources(), "claude-code",
                                      "vendor_login").env);
    expect(config.env["HOME"]).toBe("{home}");
    expect(Object.keys(config.env).filter((name) => /API_KEY|BASE_URL|TOKEN/.test(name)))
      .toEqual([]);
    expect(config.inherit).toEqual(RUN_BASICS);
  });
});

describe("a sandbox's network", () => {
  /** The egress door's binding for `start`'s lease and run, at the transform's `generation`. */
  const egressOf = (r: Gated, start: SandboxStart, generation: number) => r.bind({ sandbox: {
    kind: "egress", token: hashOf("egress", egressTokenOf(start.network!.network)!), generation,
    secret: hashed(secretOf(start)) } });

  it("is marked by the unit that dispatches the start carrying it: the run's first model " +
     "call is admitted, with nothing else marking it", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await capped(r, ROOMY);
    const { start } = await ownerRun(r.stub, r.bind(), { ...onKey(connection), scopes: [] });
    RUN = start.run;
    expect(generationOf(start.network!.network)).toBe(1);
    const opened = await r.stub.egressOpen(egressOf(r, start, 1), request(connection));
    expect(opened.ok || opened.code).toBe(true);  // its refusal's code, were it refused
    expect(opened).toMatchObject({ ok: true, connection, generation: 1 });
    expect(await r.sql("SELECT network_generation FROM sandbox_leases"))
      .toEqual([{ network_generation: 1 }]);
  });

  it("admits the run's first model call made before its start's answer is recorded",
     async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await capped(r, ROOMY);
    // The runner launched, its CLI calls its model at once: the start has not answered yet.
    let call: EgressOpened | EgressRefusal | null = null;
    const { run, start } = await whileOut(r.name, "start", () => ownerRun(
      r.stub, r.bind(), { ...onKey(connection), scopes: [] }), async () => {
      const out = (await recorder(r.stub)).starts.at(-1)!;
      RUN = out.run;
      call = await r.stub.egressOpen(egressOf(r, out, generationOf(out.network!.network)!),
                                     request(connection));
    });
    expect(run).toMatchObject({ state: "running" });
    expect(call).toMatchObject({ ok: true, connection, generation: generationOf(start.network!.network),
                                 metered: true });
  });

  it("is applied at that start's own generation: a policy write during the start leaves " +
     "the newer one stale", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    await capped(r, ROOMY);
    // The write's re-apply reaches the Worker before this start does: no sandbox has the
    // lease yet (\`lost\`), so the lane tries it again later.
    await scripted(r.stub, { networkAnswer: { state: "lost" } });
    const { start } = await whileOut(r.name, "start", () => ownerRun(
      r.stub, r.bind(), { ...onKey(connection), scopes: [] }), async () => {
      const { generation, policy } = await r.stub.policyRead(r.bind());
      await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
        ...policy, egress: { mode: "allowlist", destinations: [] } } });
    });
    RUN = start.run;
    expect(generationOf(start.network!.network)).toBe(1);
    expect(await r.sql("SELECT network_generation FROM sandbox_leases"))
      .toEqual([{ network_generation: 1 }]);
    expect(await refusedWith(r, egressOf(r, start, 1), connection)).toBe("egress_policy_stale");
    expect(await refusedWith(r, egressOf(r, start, 2), connection)).toBe("egress_network_stale");
  });
});

describe("a live lease's network re-applied after an egress write", () => {
  /**
   * The owner's egress table changed (the egress generation moves, to 2 from a fresh 1),
   * then the pass of the `runs` lane the write's unit woke.
   */
  async function egressWrite(r: Gated, mode: "allowlist" | "open" = "allowlist"):
      Promise<void> {
    const { generation, policy } = await r.stub.policyRead(r.bind());
    await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
      ...policy, egress: { mode, destinations: [] } } });
    await drainDue(r.stub);
  }

  /** The lease's network as the object holds it: confirmed, out, and its retry clock. */
  function networkRow(r: Gated) {
    return r.sql("SELECT network_generation, network_pending, network_tried_at IS NOT NULL " +
                 "AS tried FROM sandbox_leases");
  }

  /** The `runs` lane's pass now, as its alarm would run it. */
  async function laneNow(r: Gated): Promise<void> {
    await r.sql("UPDATE cf_agents_jobs SET time = 0");
    await drainDue(r.stub);
  }

  it("is re-applied by the lane the write wakes: a call under the new generation is " +
     "admitted from the moment the re-apply is out", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    await admitted(r, lease, connection);
    // While the re-apply is out, the run's call through the new network: only that network's
    // transform sets the new generation, so it is admitted before the answer comes.
    let call: EgressOpened | EgressRefusal | null = null;
    await whileOut(r.name, "network", () => egressWrite(r), async () => {
      call = await r.stub.egressOpen(lease.as(2), request(connection));
    });
    const [sent, ...more] = (await recorder(r.stub)).networks;
    expect(more).toEqual([]);
    expect(sent).toMatchObject({ authority: "owner",
                                 lease: { lease_id: lease.lease_id, epoch: lease.epoch },
                                 network: { mode: "allowlist" } });
    // Its plan sets the new generation and no egress token: the Worker keeps the live one.
    expect([generationOf(sent!.network.network), egressTokenOf(sent!.network.network)])
      .toEqual([2, null]);
    expect(call).toMatchObject({ ok: true, generation: 2 });
    expect(await networkRow(r)).toEqual([{ network_generation: 2, network_pending: null,
                                           tried: 0 }]);
    // The run's next call is admitted under the new generation; the old one is refused.
    expect(await r.stub.egressOpen(lease.as(2), request(connection)))
      .toMatchObject({ ok: true, generation: 2 });
    expect(await refusedWith(r, lease.as(1), connection)).toBe("egress_policy_stale");
  });

  it("is tried again by the lane once it failed, its calls refused until it lands; at " +
     "once under a newer generation", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    await scripted(r.stub, { networkAnswer: "throw" });
    await egressWrite(r);
    expect((await recorder(r.stub)).networks).toHaveLength(1);
    // Failed: nothing is out under the new generation, so its calls stay refused.
    expect(await networkRow(r)).toEqual([{ network_generation: 1, network_pending: null,
                                           tried: 1 }]);
    expect(await refusedWith(r, lease.as(2), connection)).toBe("egress_network_stale");
    // The lane waits out its retry clock: a pass before then sends nothing.
    await laneNow(r);
    expect((await recorder(r.stub)).networks).toHaveLength(1);
    expect(await refusedWith(r, lease.as(2), connection)).toBe("egress_network_stale");
    // Past it, the lane sends it again, and this time it lands.
    // A newer generation is sent at once, whatever the clock.
    await egressWrite(r, "open");
    expect((await recorder(r.stub)).networks.map((each) => generationOf(each.network.network)))
      .toEqual([2, 3]);
    expect(await refusedWith(r, lease.as(3), connection)).toBe("egress_network_stale");
    await scripted(r.stub, { networkAnswer: { state: "applied" } });
    await r.sql("UPDATE sandbox_leases SET network_tried_at = network_tried_at - ?",
                NETWORK_RETRY_S);
    await laneNow(r);
    expect((await recorder(r.stub)).networks).toHaveLength(3);
    expect(await networkRow(r)).toEqual([{ network_generation: 3, network_pending: null,
                                           tried: 0 }]);
    expect(await r.stub.egressOpen(lease.as(3), request(connection)))
      .toMatchObject({ ok: true, generation: 3 });
  });

  it("fails an answer out of the contract's shape, or a refusal, each logged as itself, and " +
     "tries it again", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    // The object runs in this isolate: its log lines are seen here.
    const logged = vi.spyOn(console, "error");
    onTestFinished(() => logged.mockRestore());
    const lines = () => logged.mock.calls.map((call) => String(call[0]))
      .filter((line) => line.includes("network re-apply"));
    const failedNow = async (generation: number) => {
      expect(await networkRow(r)).toEqual([{ network_generation: 1, network_pending: null,
                                             tried: 1 }]);
      expect(await refusedWith(r, lease.as(generation), connection))
        .toBe("egress_network_stale");
    };
    // Another version's state, with a key the contract has none of: its value is never logged.
    await scripted(r.stub, { networkAnswer: { state: "gone", note: "a value" } as never });
    await egressWrite(r);
    await failedNow(2);
    // A contract field's value not in a code's shape (hosts, say) is logged by its type.
    await scripted(r.stub, { networkAnswer: { state: ["leak.example"] } as never });
    await egressWrite(r, "open");
    await failedNow(3);
    const gate = gateFor(env.SANDBOX_GATE, r.name);
    await gate.arm("network", { refuse: { code: "e2b_quota", message: "another version's" } });
    await egressWrite(r);
    await failedNow(4);
    await gate.arm("network", { refuse: { code: "object_overloaded", message: "busy" } });
    await egressWrite(r, "open");
    await failedNow(5);
    const again = "the lane tries again";
    expect(lines()).toEqual([
      "the sandbox answered a lease's network re-apply out of the contract's shape (state " +
        `gone, keys state note), a sandbox Worker bug: it failed, and ${again}`,
      "the sandbox answered a lease's network re-apply out of the contract's shape (state " +
        `object, keys state), a sandbox Worker bug: it failed, and ${again}`,
      "the sandbox answered a lease's network re-apply out of the contract's shape (a refusal " +
        `of code e2b_quota), a sandbox Worker bug: it failed, and ${again}`,
      `the sandbox refused a lease's network re-apply (object_overloaded); ${again}`]);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/a value|leak\.example/);
    // Past its retry clock the lane sends it again, and it lands (the refused two never
    // reached the Worker).
    await scripted(r.stub, { networkAnswer: { state: "applied" } });
    await r.sql("UPDATE sandbox_leases SET network_tried_at = network_tried_at - ?",
                NETWORK_RETRY_S);
    await laneNow(r);
    expect((await recorder(r.stub)).networks.map((each) => generationOf(each.network.network)))
      .toEqual([2, 3, 5]);
    expect(await networkRow(r)).toEqual([{ network_generation: 5, network_pending: null,
                                           tried: 0 }]);
  });

  it("never sends a re-apply again while one is out: its retry outlasts a call's bound", () => {
    expect(NETWORK_RETRY_S * 1000).toBeGreaterThan(LANE_CALL_MS);
  });

  it("is kept out for a paused sandbox, applied as it resumes, and sent again until it " +
     "is confirmed", async () => {
    const r = await gated();
    const connection = await r.connect("sk-good");
    const lease = await leased(r);
    await scripted(r.stub, { networkAnswer: { state: "at_resume" } });
    await egressWrite(r);
    // Out still: a call through the new network (once its sandbox resumes) is admitted.
    expect(await networkRow(r)).toEqual([{ network_generation: 1, network_pending: 2,
                                           tried: 1 }]);
    expect(await r.stub.egressOpen(lease.as(2), request(connection)))
      .toMatchObject({ ok: true, generation: 2 });
    // The lane asks again past its retry clock; the resumed sandbox has it now.
    await scripted(r.stub, { networkAnswer: { state: "applied" } });
    await r.sql("UPDATE sandbox_leases SET network_tried_at = network_tried_at - ?",
                NETWORK_RETRY_S);
    await laneNow(r);
    expect((await recorder(r.stub)).networks).toHaveLength(2);
    expect(await networkRow(r)).toEqual([{ network_generation: 2, network_pending: null,
                                           tried: 0 }]);
  });

  /** The lease's narrowing owed (1) or not (0), as the object holds it. */
  function narrowedRow(r: Gated) {
    return r.sql("SELECT narrowed_at IS NOT NULL AS owed FROM sandbox_leases");
  }

  it.each([["no answer", "throw"], ["a lost sandbox", { state: "lost" }]] as const)(
    "gives its lease back when a narrowing is not in force within its bound (%s): its runs " +
    "and sign-ins stopped, the owner told", async (_name, answer) => {
      const r = await gated();
      const connection = await r.connect("sk-good");
      await capped(r, ROOMY);
      await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: [] });
      // A sign-in opens the owner's lease, and a run on the vendor's sign-in joins it: the
      // login and the CLI whose direct calls never cross the egress door.
      const { id } = await r.stub.signinStart(r.bind(), { engine: "claude-code" }) as
        { id: string };
      const { start } = await ownerRun(r.stub, r.bind());
      const signin = (await recorder(r.stub)).signins.at(-1)! as unknown as SandboxStart;
      // The two runners' doors, by the lease's runner secret: open while the lease lives.
      const runner = runnerSandbox(r, signin);
      const runRunner = runnerBinding(r, start);
      await r.stub.runEvents(runRunner, { frames: [] });
      await scripted(r.stub, { networkAnswer: answer as never });
      // The default policy is open: an allowlist lets out less, a narrowing.
      await egressWrite(r);
      expect(await narrowedRow(r)).toEqual([{ owed: 1 }]);
      // Within its bound the lease lives, its re-apply tried again; the lane comes back at
      // the bound, sooner than the retry clock (10 s of it left here).
      await r.sql("UPDATE sandbox_leases SET network_tried_at = network_tried_at - ?, " +
                    "narrowed_at = narrowed_at - ?", NETWORK_RETRY_S, NARROWED_WITHIN_S - 10);
      await laneNow(r);
      expect((await recorder(r.stub)).networks).toHaveLength(2);
      expect(await r.sql("SELECT state FROM runs WHERE id = ?", start.run))
        .toEqual([{ state: "running" }]);
      const [job] = await r.sql("SELECT time FROM cf_agents_jobs WHERE id = " +
                                  "'owner-schedule/runs'");
      expect(job!["time"]).toBeLessThanOrEqual(Date.now() + 10_000);
      // Past it, unconfirmed still: the lease is given back whole.
      await r.sql("UPDATE sandbox_leases SET narrowed_at = narrowed_at - 10");
      await laneNow(r);
      expect(await r.sql("SELECT lease_id FROM sandbox_leases")).toEqual([]);
      expect(await r.sql("SELECT state, code FROM runs WHERE id = ?", start.run))
        .toEqual([{ state: "failed", code: NETWORK_UNCONFIRMED }]);
      expect(await r.sql("SELECT id FROM sandbox_signins")).toEqual([]);
      await released(r.stub, 1);
      const seen = await recorder(r.stub);
      expect(seen.cancels).toContainEqual({ run: start.run });
      expect(seen.signinCancels).toContainEqual({ authority: "owner", id });
      expect(seen.releases).toEqual([{ lease_id: start.lease.lease_id }]);
      // Each stop reached the sandbox before the lease's release, which drops the lease's
      // launched runs (a cancel after it finds nothing to stop) and pauses only a sandbox
      // nothing lives in.
      const order = (await gateFor(env.SANDBOX_GATE, r.name).calls()).map((call) => call.method)
        .filter((method) => ["cancel", "signinCancel", "release"].includes(method));
      expect([order.slice(0, -1).sort(), order.at(-1)])
        .toEqual([["cancel", "signinCancel"], "release"]);
      // The runners' next posts are refused, so each stops its CLI inside the sandbox
      // whatever the sandbox Worker does; the lease's egress token admits nothing.
      for (const refused of [
        await failure(() => r.stub.runEvents(runRunner, { frames: [] })),
        await failure(() => r.stub.signinEvents(runner, { id, frames: [] }))]) {
        expect(refused.message).toMatch(/^run_ended: /);
      }
      expect(await refusedWith(r, sandboxOf(r, start, { secret: hashed(secretOf(start)) }),
                               connection, { run: start.run })).toBe("egress_lease_closed");
      const { notices } = await r.stub.noticeList(r.bind());
      expect(notices).toContainEqual(expect.objectContaining({
        type: NETWORK_UNCONFIRMED,
        detail: expect.stringMatching(/your own sandbox within 60 s.*1 run\(s\) and 1 sign-in/),
      }));
    });

  it("keeps a lease whose narrowing landed in time, and stops nothing for a widening that " +
     "never lands", async () => {
    const r = await gated();
    const lease = await leased(r);
    await scripted(r.stub, { networkAnswer: { state: "applied" } });
    await egressWrite(r);
    expect(await narrowedRow(r)).toEqual([{ owed: 0 }]);
    // Back to open lets out more: the old network is the narrower, so nothing is owed.
    await scripted(r.stub, { networkAnswer: "throw" });
    await egressWrite(r, "open");
    expect(await narrowedRow(r)).toEqual([{ owed: 0 }]);
    await r.sql("UPDATE sandbox_leases SET network_tried_at = network_tried_at - ?",
                NARROWED_WITHIN_S);
    await laneNow(r);
    expect(await r.sql("SELECT lease_id FROM sandbox_leases"))
      .toEqual([{ lease_id: lease.lease_id }]);
    expect(await r.sql("SELECT state FROM runs WHERE id = ?", lease.run))
      .toEqual([{ state: "running" }]);
    expect((await r.stub.noticeList(r.bind())).notices.map((each) => each.type))
      .not.toContain(NETWORK_UNCONFIRMED);
  });

  it("bounds a narrowing past two whole tries: the write's own and one retry", () => {
    expect(NETWORK_RETRY_S + LANE_CALL_MS / 1000).toBeLessThan(NARROWED_WITHIN_S);
  });

  it("leaves the policy write to answer at once, whatever the sandbox Worker does",
     async () => {
    const r = await gated();
    await leased(r);
    // Every re-apply held at the gate, its answer never given while the write waits.
    const sandbox = gateFor(env.SANDBOX_GATE, r.name);
    await sandbox.arm("network", { hold: "before" });
    const { generation, policy } = await r.stub.policyRead(r.bind());
    const written = r.stub.policyWrite(r.session(), { expected_generation: generation,
      policy: { ...policy, egress: { mode: "allowlist", destinations: [] } } });
    // The write answers, on no clock: a write that waited on the sandbox would never answer
    // here, since the re-apply then reaches the gate and stays held, never let go.
    expect(await written).toMatchObject({ policy: { egress: { mode: "allowlist" } } });
    expect(await sandbox.held("network")).toHaveLength(1);
  });
});

describe("a connector", () => {
  const SERVER = "https://mcp.example.com/mcp/";
  const KEY = "sk-server-connector-0123";

  /** The agent's servers: one at the connector's URL, one at the same path on another host. */
  async function served(r: Gated): Promise<void> {
    await defineAgent(r.stub, r.bind(), "main", { ...SIGNED_IN, scopes: [] });
    await ownerFile(r.stub, r.bind(), "/workspace/agents/main/mcp.json", JSON.stringify({
      mcpServers: { docs: { url: SERVER }, other: { url: "https://other.example.com/mcp/" } } }));
  }

  /** A call of the lease's run on `connection` at `path`, as the egress door opens it. */
  const call = (connection: string, path = "/mcp/", method = "POST") =>
    ({ run: RUN, connection, method, path, bytes_hint: 2 });

  it("binds the agent's server at its URL to the run, reached through the egress door, its " +
     "key nowhere in the run's start", async () => {
    const r = await gated();
    const connector = await r.connectService(KEY, SERVER);
    await served(r);
    const lease = await leased(r, true, SIGNED_IN);
    const secret = secretOf(lease.start);
    expect(lease.start.mcp_servers).toEqual({
      docs: { url: `${EGRESS_ORIGIN}/r/${lease.run}/${secret}/c/${connector}/mcp/` },
      other: { url: "https://other.example.com/mcp/" } });
    expect(await r.sql("SELECT connection, connectors FROM run_grants"))
      .toEqual([{ connection: null, connectors: JSON.stringify([connector]) }]);
    // Never in what the sandbox is handed: its start, its environment, its servers.
    expect(JSON.stringify(lease.start)).not.toContain(KEY);
    expect(JSON.stringify(await recorder(r.stub))).not.toContain(KEY);
  });

  it("admits the run's calls on its own URL unmetered, and no other path, connector or role",
     async () => {
    const r = await gated();
    const connector = await r.connectService(KEY, SERVER);
    // Another server's key, which this agent names no server for.
    const elsewhere = await r.connectService("sk-elsewhere-0123",
                                             "https://other2.example.com/mcp/");
    await served(r);
    const lease = await leased(r, true, SIGNED_IN);
    for (const method of ["POST", "GET", "DELETE"]) {
      const opened = await r.stub.egressOpen(lease.as(), call(connector, "/mcp/", method));
      expect(opened).toMatchObject({ ok: true, connection: connector, metered: false });
    }
    // Its key only where it was sealed, by the gateway's own rule.
    expect(await refusedWith(r, lease.as(), connector, call(connector, "/admin")))
      .toBe("egress_endpoint_refused");
    expect(await refusedWith(r, lease.as(), connector, call(connector, "/mcp/", "PUT")))
      .toBe("egress_endpoint_refused");
    // A connector the run's grant does not hold, though the owner's.
    expect(await refusedWith(r, lease.as(), elsewhere, call(elsewhere)))
      .toBe("egress_run_connection");
    // A model connection named among the connectors is still no connector.
    const model = await r.connect("sk-good");
    await r.sql("UPDATE run_grants SET connectors = ?", JSON.stringify([connector, model]));
    expect(await refusedWith(r, lease.as(), model, call(model, "/v1/models", "GET")))
      .toBe("egress_run_connection");
  });

  it("is held to the owner's egress policy as it stands, so a narrowed one stops a live run's " +
     "calls", async () => {
    const r = await gated();
    const connector = await r.connectService(KEY, SERVER);
    await served(r);
    const lease = await leased(r, true, SIGNED_IN);
    const egress = async (destinations: { host: string; port: number }[]) => {
      const { generation, policy } = await r.stub.policyRead(r.bind());
      await r.stub.policyWrite(r.session(), { expected_generation: generation, policy: {
        ...policy, egress: { mode: "allowlist", destinations } } });
      await drainDue(r.stub);
    };
    await egress([]);
    expect(await refusedWith(r, lease.as(2), connector, call(connector)))
      .toBe("egress_endpoint_refused");
    // Named apart from a call its key is not sealed for: its URL is, its host is not let out.
    expect(await r.stub.egressOpen(lease.as(2), call(connector))).toMatchObject({
      message: "POST /mcp/: the owner's egress policy does not let out mcp.example.com" });
    await egress([{ host: "mcp.example.com", port: 443 }]);
    expect(await r.stub.egressOpen(lease.as(3), call(connector)))
      .toMatchObject({ ok: true, connection: connector });
  });

  it("leaves whose limit its run's vendor refused the run's model calls for to those calls: " +
     "its own refusal, as a model connection's free read's, names none", async () => {
    const r = await gated();
    const connector = await r.connectService(KEY, SERVER);
    const model = await r.connect("sk-good");
    await served(r);
    const lease = await leased(r, true, onKey(model));
    const limit = async () => ((await r.stub.agentStatus(r.bind(), { run_id: lease.run })) as
      { limit?: unknown }).limit;
    // The connector's server answers 404, and so does a read of the model connection's list.
    for (const [connection, path, method] of [[connector, "/mcp/", "POST"],
                                              [model, "/v1/models", "GET"]] as const) {
      const opened = await r.stub.egressOpen(lease.as(), call(connection, path, method));
      if (!opened.ok) {
        throw new Error(`refused ${opened.code}`);
      }
      expect(await r.stub.egressSettle(lease.as(), settle(opened.reservation, {
        status: 404, spend: { state: "failed" } }))).toEqual({ settled: true });
    }
    expect(await limit()).toBeNull();
    // Its model call refused for an upstream provider's limit: the run's is the provider's.
    const refused = await admitted(r, lease, model);
    expect(await r.stub.egressSettle(lease.as(), settle(refused.reservation, {
      status: 429, spend: { state: "failed", limit: "upstream" } }))).toEqual({ settled: true });
    expect(await limit()).toBe("upstream");
  });

  it("stops at its revoke: its open streams end, and no call is admitted after", async () => {
    const r = await gated();
    const connector = await r.connectService(KEY, SERVER);
    await served(r);
    const lease = await leased(r, true, SIGNED_IN);
    const opened = await r.stub.egressOpen(lease.as(), call(connector));
    if (!opened.ok) {
      throw new Error(`refused ${opened.code}`);
    }
    await r.stub.connectionRevoke(r.session(), { connection: connector });
    expect(await ended(opened)).toBe(true);
    expect(await r.sql("SELECT count(*) AS n FROM connection_secrets WHERE connection_id = ?",
                       connector)).toEqual([{ n: 0 }]);
    expect(await refusedWith(r, lease.as(), connector, call(connector)))
      .toBe("egress_connection_refused");
    // The next run's server is not bound to it: it goes straight to the server, keyless.
    await over(r, lease);
    const next = await leased(r, true, SIGNED_IN);
    expect(next.start.mcp_servers["docs"]).toEqual({ url: SERVER });
  });
});
