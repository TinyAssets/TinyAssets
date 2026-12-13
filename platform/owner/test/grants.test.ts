/**
 * Outside-client grants, admitted by the object that holds them: every outside call is
 * admitted in the object, against its grant, before any door acts. The API-key mint is the
 * binder's.
 */
import { describe, expect, it } from "vitest";

import { GRANT_LIMITS } from "../src/grants";
import { apiKeyOrigin } from "../../contract/src/binding";
import { clock } from "../src/clock";
import type { Origin } from "../../contract/src/binding";
import { POLICY_LIMITS, policyDigest } from "../../contract/src/policy-document";
import {
  asking, DOT, MCP, MUSE, rig, type Rig, signedIn, subscription, dm
} from "./ledger-support";
import { atClock, failure, inStores } from "./support";
import { NOT_AN_AGENT } from "../../contract/src/refusal";

const CHATGPT: Origin = Object.freeze({ client: "1".repeat(64), family: "2".repeat(64) });
const CLAUDE: Origin = Object.freeze({ client: "3".repeat(64), family: "4".repeat(64) });
const READ = Object.freeze({ agent: "main", capability: "read_collections" });
/** The `n`th of the many clients a test fills a bound with; none of the named ones. */
const filler = (n: number) => n.toString(16).padStart(64, "0");
const WRITE = Object.freeze({ ...READ, capability: "write_collections" });

async function clients(r: Rig) {
  return (await r.stub.grantList(r.bind(null))).clients;
}

/** The owner sets a client's grant, against the revision it stands at. */
async function grant(r: Rig, origin: Origin, mode: string, scopes: object[] = []) {
  const row = (await clients(r)).find((c) => c.client === origin.client);
  return r.stub.grantSet(r.session(null), {
    client: origin.client, source: row?.source ?? "mcp", mode, scopes: scopes as never,
    expected_revision: row?.revision ?? 0, name: "" });
}

/** One of the owner's own agents, `name`, made in its session as its app makes one. */
async function ownAgent(r: Rig, name: string) {
  const dir = `/workspace/agents/${name}`;
  await r.stub.fileMkdir(r.session(null), { path: dir, expected_etag: null });
  await r.stub.fileWrite(r.session(null), { path: `${dir}/agent.json`, expected_etag: "",
    content: new TextEncoder().encode(JSON.stringify({ engine: "auto" })) });
}

/** The owner scopes a client's grant to `scopes`, as `agent` when it names one. */
async function scopedAs(r: Rig, origin: Origin, scopes: object[], agent?: string) {
  const row = (await clients(r)).find((c) => c.client === origin.client)!;
  return r.stub.grantSet(r.session(null), {
    client: origin.client, source: row.source, mode: "scoped", scopes: scopes as never,
    expected_revision: row.revision, name: "", ...(agent === undefined ? {} : { agent }) });
}

/** The owner renames a client's grant: the same mode and scopes, against its revision. */
async function rename(r: Rig, origin: Origin, name: string) {
  const row = (await clients(r)).find((c) => c.client === origin.client)!;
  return r.stub.grantSet(r.session(null), {
    client: origin.client, source: row.source, mode: row.mode, scopes: row.scopes as never,
    expected_revision: row.revision, name });
}

async function kindsOf(r: Rig, kind: string) {
  return (await r.table("policy_receipts")).filter((row) => row["kind"] === kind);
}

describe("an outside client's grant", () => {
  it("makes two connectors two clients, each full by default, per owner", async () => {
    const r = await rig();
    for (const origin of [CHATGPT, CLAUDE]) {
      expect((await r.stub.outsideAgents(r.bind(origin))).agents).toEqual([]);
    }
    expect((await clients(r)).map((c) => [c.client, c.source, c.mode, c.scopes, c.generation]))
      .toEqual([[CHATGPT.client, "mcp", "full", [], 1], [CLAUDE.client, "mcp", "full", [], 1]]);
    expect(await clients(await rig())).toEqual([]);  // per owner, never shared
    expect((await failure(() => r.stub.grantList(r.bind(MUSE)))).message)
      .toBe("only the owner may read its outside clients");
  });

  it("keeps a scoped client to exactly its triples at its own mailbox", async () => {
    const r = await rig();
    const agent = await r.register(CHATGPT);
    await r.post(null, dm(agent));
    const denied = "outside client capability not granted";
    const calls = {
      read: () => r.read(CHATGPT),
      ack: () => r.ack(CHATGPT, 0),
      post: () => r.post(CHATGPT, dm(agent), { cmid: "m1" }),
    };
    const outcome = async () => Object.fromEntries(await Promise.all(Object.entries(calls)
      .map(async ([name, call]) => [name, await call().then(() => "ok",
                                                           (e: Error) => e.message)])));
    await grant(r, CHATGPT, "scoped", [READ]);
    expect(await outcome()).toEqual({ read: "ok", ack: denied, post: denied });
    await grant(r, CHATGPT, "scoped", [WRITE]);
    expect(await outcome()).toEqual({ read: denied, ack: "ok", post: "ok" });
    await grant(r, CHATGPT, "scoped", [{ ...READ, agent: "x" }, { ...WRITE, agent: "x" }]);
    expect(await outcome()).toEqual({ read: denied, ack: denied, post: denied });
    await grant(r, CHATGPT, "full");
    expect(await outcome()).toEqual({ read: "ok", ack: "ok", post: "ok" });
  });

  it("lets a scoped client subscribe only with read_collections as its agent", async () => {
    const r = await rig();
    const agent = await r.register(CHATGPT, "Muse", "mcp_event");
    const subscribe = () => r.stub.wakeSubscribe(
      r.bind(CHATGPT), subscription({ client: CHATGPT.client }));
    await grant(r, CHATGPT, "scoped", [WRITE]);
    expect((await failure(() => subscribe())).message)
      .toBe("outside client capability not granted");
    await grant(r, CHATGPT, "scoped", [READ]);
    expect((await subscribe()).agent_id).toBe(agent);
    await grant(r, CHATGPT, "scoped", [{ ...READ, agent: "x" }]);
    expect((await failure(() => subscribe())).message)
      .toBe("outside client capability not granted");
  });

  it("refuses the next call after a revoke, and needs a sign-in made after it", async () => {
    const r = await rig();
    const as = (authenticated_at?: number) => r.stub.outsideAgents(
      r.bind(CHATGPT, authenticated_at === undefined ? {} : { authenticated_at }));
    await as(100);
    await grant(r, CHATGPT, "revoked");
    expect((await failure(() => as(2 ** 40))).message).toBe("outside client revoked");
    await grant(r, CHATGPT, "full");
    for (const stale of [100, undefined, signedIn() + 2]) {  // a clock a little ahead too
      expect((await failure(() => as(stale))).message)
        .toBe("a fresh sign-in is required after a revoke");
    }
    expect((await as(2 ** 40)).agents).toEqual([]);
    expect((await clients(r))[0]!.generation).toBe(3);
  });

  it("refuses an API key with no grant, never widening it, and records nothing", async () => {
    const r = await rig();
    const key = "0123456789abcdef";
    const keyed = { source: { kind: "api_key", ref: key } } as const;
    const refused = await failure(() => r.stub.outsideAgents(r.bind(apiKeyOrigin(key), keyed)));
    expect([refused.code, refused.message]).toEqual(["refused", "outside client has no grant"]);
    expect(await clients(r)).toEqual([]);
    await r.keyed(key);
    expect((await r.stub.outsideAgents(r.bind(apiKeyOrigin(key), keyed))).agents).toEqual([]);
    const switched = await failure(() => r.stub.outsideAgents(r.bind(apiKeyOrigin(key))));
    expect(switched.message).toBe("outside client source changed");
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const moved = await failure(() => r.stub.grantSet(r.session(null), {
      client: CHATGPT.client, source: "api_key", mode: "full", scopes: [],
      expected_revision: 1, name: "" }));
    expect(moved.message).toBe("outside client source changed");
  });

  it("changes only in the owner's session, against its revision, receipted", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const change = { client: CHATGPT.client, source: "mcp", mode: "revoked", scopes: [],
                     expected_revision: 1, name: "" };
    for (const [binding, reason] of [
      [r.bind(CHATGPT), "only the owner may change an outside client's grant"],
      [r.bind(null), "interactive owner session required"],
      [r.bind(null, { session: "f".repeat(64) }), "interactive owner session required"],
    ] as const) {
      expect((await failure(() => r.stub.grantSet(binding, change))).message).toBe(reason);
    }
    for (const [extra, name, reason] of [
      [{ client: "x" }, "invalid", "invalid outside client"],
      [{ source: "oauth" }, "invalid", "invalid outside client source"],
      [{ mode: "admin" }, "invalid", "invalid outside grant mode"],
      [{ mode: "scoped" }, "invalid", "a scoped grant, and only a scoped one, names scopes"],
      [{ mode: "full", scopes: [READ] }, "invalid",
        "a scoped grant, and only a scoped one, names scopes"],
      [{ mode: "scoped", scopes: [{ ...READ, universe: "alpha" }] }, "invalid",
        "outside scopes require exact agent and capability"],
      [{ mode: "scoped", scopes: [{ capability: "read_collections" }] }, "invalid",
        "outside scopes require exact agent and capability"],
      [{ mode: "scoped", scopes: Array.from({ length: 2_000 }, () => READ) },
        "invalid", `a grant's scopes are at most ${GRANT_LIMITS.maxScopesBytes} bytes of JSON`],
      [{ expected_revision: -1 }, "invalid", "expected outside grant revision required"],
      [{ name: "n".repeat(81) }, "invalid", "invalid outside client name"],
      [{ expected_revision: 0 }, "refused", "outside grant changed"],
    ] as const) {
      const refused = await failure(() => r.stub.grantSet(r.session(null),
                                                          { ...change, ...extra } as never));
      expect([refused.code, refused.message]).toEqual([name, reason]);
    }
    expect((await clients(r)).map((c) => [c.mode, c.generation])).toEqual([["full", 1]]);
    expect((await kindsOf(r, "refusal")).length).toBe(14);
    const named = await r.stub.grantSet(r.session(null), { ...change, mode: "scoped",
                                                           scopes: [READ], name: "ChatGPT" });
    expect(named).toEqual({ client: CHATGPT.client, mode: "scoped", scopes: [READ],
                            profile: "custom", agent: "main", generation: 2, revision: 2 });
    await grant(r, CHATGPT, "full");  // an empty name keeps the one given
    expect((await clients(r))[0]!.name).toBe("ChatGPT");
    expect((await kindsOf(r, "outside_grant")).map((row) => [
      row["session_id"] !== null, row["rule"], row["decision"], row["generation"],
      row["request_digest"]])).toEqual([
      [true, CHATGPT.client, "scoped", 2, policyDigest({
        client: CHATGPT.client, mode: "scoped", scopes: [READ], name: "ChatGPT", revision: 2,
        profile: "custom", agent: "main" })],
      [true, CHATGPT.client, "full", 3, policyDigest({
        client: CHATGPT.client, mode: "full", scopes: [], name: "ChatGPT", revision: 3,
        profile: "custom", agent: "main" })]]);
  });

  it("is revoked by the owner's account without a session, as a key's revoke is",
     async () => {
    const r = await rig();
    const revoke = (client: string, from: Origin | null = null) =>
      r.stub.grantRevoke(r.bind(from), { client });
    expect(await revoke(CHATGPT.client)).toEqual({ client: CHATGPT.client, revoked: false,
                                                   generation: 0, revision: 0 });
    await r.stub.outsideAgents(r.bind(CHATGPT));
    expect((await failure(() => revoke(CHATGPT.client, CHATGPT))).message)
      .toBe("only the owner may revoke an outside client's grant");
    expect(await revoke(CHATGPT.client)).toEqual({ client: CHATGPT.client, revoked: true,
                                                   generation: 2, revision: 2 });
    expect(await revoke(CHATGPT.client)).toEqual({ client: CHATGPT.client, revoked: true,
                                                   generation: 2, revision: 2 });  // as it stands
    expect((await failure(() => revoke("nope"))).message).toBe("invalid outside client");
    const [row] = await clients(r);
    expect([row!.mode, row!.scopes, row!.revoked_at !== null]).toEqual(["revoked", [], true]);
    expect((await kindsOf(r, "outside_grant")).map((receipt) => [
      receipt["session_id"], receipt["decision"], receipt["generation"]]))
      .toEqual([[null, "revoked", 2]]);
  });

  it("never refuses a new client at the cap: the least recently seen free row goes",
     async () => {
    const r = await rig();
    const id = filler;
    const out = await inStores(r.stub, ({ grants }) => {
      for (let n = 0; n < GRANT_LIMITS.maxFreeClients; n++) {
        grants.admit(id(n), "mcp", null, 1000 + n);
      }
      grants.revoke(id(0), 5000);  // the owner's fence: kept whatever comes
      const admitted = [grants.admit("e".repeat(64), "mcp", null, 6000).mode,
                        grants.admit("f".repeat(64), "mcp", null, 6001).mode];
      const kept = new Set(grants.list().map((c) => c.client));
      return { admitted, revokedKept: kept.has(id(0)), oldestFreeGone: !kept.has(id(1)),
               nextKept: kept.has(id(3)), rows: kept.size,
               revoked: (() => {
                 try {
                   grants.admit(id(0), "mcp", 2 ** 40, 6002);
                   return "admitted";
                 } catch (error) {
                   return (error as Error).message;
                 }
               })() };
    });
    expect(out).toEqual({ admitted: ["full", "full"], revokedKept: true, oldestFreeGone: true,
                          nextKept: true, rows: GRANT_LIMITS.maxFreeClients + 1,
                          revoked: "outside client revoked" });
    // An evicted free row is recorded again, the same, on the client's next call.
    await r.stub.outsideAgents(r.bind({ client: id(1), family: "f".repeat(64) }));
    const back = (await clients(r)).find((c) => c.client === id(1))!;
    expect([back.mode, back.generation, back.owner_set]).toEqual(["full", 1, 0]);
  });

  it("keeps a row an agent holds, and forgets only free rows", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const rows = async () => Object.fromEntries((await clients(r))
      .map((c) => [c.client, [c.owner_set, c.agents]]));
    expect(await rows()).toEqual({ [MUSE.client]: [0, 1], [CHATGPT.client]: [0, 0] });
    for (const client of [MUSE.client]) {
      expect((await failure(() => r.sql("DELETE FROM outside_clients WHERE client = ?",
                                        client))).message)
        .toMatch(/an outside client grant the owner set or an agent holds is never deleted/);
    }
    // The free rows at their bound, CHATGPT's seen least recently: CLAUDE's takes its place.
    const free = Array.from({ length: GRANT_LIMITS.maxFreeClients - 1 }, (_, n) => filler(n));
    await inStores(r.stub, ({ grants }) => {
      const t = clock() + 1;
      free.forEach((client, n) => grants.admit(client, "mcp", null, t + n));
      grants.admit(CLAUDE.client, "mcp", null, t + free.length);  // CHATGPT's free row goes
    });
    expect(Object.keys(await rows()).sort())
      .toEqual([CLAUDE.client, MUSE.client, ...free].sort());
    await r.stub.deleteAgent(r.session(null), { agent_id: muse });
    expect(await rows()).toMatchObject({ [MUSE.client]: [0, 0] });  // free once its agent goes
    await r.sql("DELETE FROM outside_clients WHERE client = ?", MUSE.client);
    // A client recorded after an agent of it was (as a store change could leave it)
    // still counts that agent, so its row is held, not free.
    await inStores(r.stub, ({ grants, ledger }) => {
      ledger.register(DOT, MCP, { display_name: "Dot",
                                  delivery_method: "pull" });
      grants.admit(DOT.client, "mcp", null, clock());
    });
    expect((await rows())[DOT.client]).toEqual([0, 1]);
    const [usage] = await r.sql("SELECT owner_clients, free_clients FROM policy_usage");
    const all = await clients(r);
    expect(usage).toEqual({ owner_clients: all.filter((c) => c.owner_set === 1).length,
                            free_clients: all.filter((c) => c.owner_set === 0 && c.agents === 0)
                              .length });
  });

  it("bounds the rows the owner sets at the owner's own change, never at a revoke",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    await r.stub.outsideAgents(r.bind(CLAUDE));
    // The rows the owner sets one short of their bound; CHATGPT's then takes the last place.
    const owned = Array.from({ length: GRANT_LIMITS.maxOwnerClients - 1 }, (_, n) => filler(n));
    const set = (client: string, expected: number) => r.stub.grantSet(r.session(null), {
      client, source: "mcp", mode: "full", scopes: [], expected_revision: expected, name: "" });
    for (const client of owned) {
      await set(client, 0);
    }
    await set(CHATGPT.client, 1);
    await set(CHATGPT.client, 2);  // the same row again
    for (const client of [CLAUDE.client, DOT.client]) {
      expect((await failure(() => set(client, client === DOT.client ? 0 : 1))).message)
        .toContain("the owner's managed outside clients are at their limit");
    }
    expect((await r.stub.grantRevoke(r.bind(null), { client: CLAUDE.client })).revoked)
      .toBe(true);  // still lands
    await r.stub.outsideAgents(r.bind(MUSE));  // a new client is recorded, never refused
    expect((await clients(r)).map((c) => [c.client, c.owner_set, c.mode]).sort())
      .toEqual([[CHATGPT.client, 1, "full"], [CLAUDE.client, 1, "revoked"],
                [MUSE.client, 0, "full"], ...owned.map((client) => [client, 1, "full"])].sort());
    expect((await failure(() => r.sql("DELETE FROM outside_clients WHERE client = ?",
                                      CHATGPT.client))).message)
      .toMatch(/never deleted/);  // a grant the owner set, standing
  });

  it("rechecks saved work against the generation it was stamped with (standing)",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const standing = (generation: unknown, signed: number | null = 100) =>
      inStores(r.stub, ({ grants }) => {
        try {
          return grants
            .standing(CHATGPT.client, generation, signed).mode;
        } catch (error) {
          return (error as Error).message;
        }
      });
    expect(await standing(1)).toBe("full");
    expect(await standing("1")).toBe("outside client authority changed");
    await grant(r, CHATGPT, "scoped", [READ]);
    expect(await standing(1)).toBe("outside client authority changed");
    expect(await standing(2)).toBe("scoped");
    await grant(r, CHATGPT, "revoked");
    expect(await standing(3)).toBe("outside client revoked");
    await grant(r, CHATGPT, "full");
    expect(await standing(4)).toBe("a fresh sign-in is required after a revoke");
    expect(await standing(4, 2 ** 40)).toBe("full");
    expect(await inStores(r.stub, ({ grants }) => {
      try {
        return grants
          .standing(DOT.client, 1, null).mode;
      } catch (error) {
        return (error as Error).message;
      }
    })).toBe("outside client has no grant");
    expect((await clients(r)).map((c) => c.client)).toEqual([CHATGPT.client]);  // a read
  });

  it("records a client's last call coarsely, so admission is a read most calls", async () => {
    const r = await rig();
    const seen = await inStores(r.stub, ({ grants }) => {
      const at = (now: number) => {
        grants.admit(CHATGPT.client, "mcp", null, now);
        return grants.list()[0]!.last_seen;
      };
      return [at(1000), at(1000 + GRANT_LIMITS.seenIntervalS - 1),
              at(1000 + GRANT_LIMITS.seenIntervalS)];
    });
    expect(seen).toEqual([1000, 1000, 1000 + GRANT_LIMITS.seenIntervalS]);
  });
});

describe("a changed or revoked grant ends its agents' wakes", () => {
  it("suppresses the wake and erases the client's subscription in the change's own " +
     "transaction", async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse", "mcp_event", { batch_window_s: 0 });
    await r.subscribe(MUSE);
    await r.post(null, dm(muse), { cmid: "c1" });
    await r.stub.grantRevoke(r.bind(null), { client: MUSE.client });
    const rows = await r.table("ledger_wakes");
    expect(rows.map((w) => w["state"])).toEqual(["suppressed"]);
    expect(JSON.parse(rows[0]!["receipt_json"] as string)).toEqual({ reason: "grant" });
    expect(await r.sql("SELECT * FROM wake_callbacks")).toEqual([]);
    expect(await r.tick(clock() + 1)).toBe(0);
    expect(r.sender.sent).toEqual([]);
    expect((await failure(() => r.subscribe(MUSE))).message)
      .toBe("outside client revoked");  // it cannot subscribe again while revoked
  });

  it("makes a rescoped agent subscribe again under its new grant, and then rings it",
     async () => {
    const r = await rig();
    const dot = await r.register(DOT, "Dot", "mcp_event", { batch_window_s: 0 });
    await r.subscribe(DOT);
    await r.post(null, dm(dot), { cmid: "c1" });
    await grant(r, DOT, "scoped", [READ]);
    expect(await r.sql("SELECT * FROM wake_callbacks")).toEqual([]);
    expect(await r.tick(clock() + 1)).toBe(0);
    expect(r.sender.sent).toEqual([]);
    await r.subscribe(DOT);
    await r.post(null, dm(dot), { cmid: "c2" });
    expect(await r.tick(clock() + 2)).toBe(1);
    expect(r.sender.sent.map((target) => target.agent_id)).toEqual([dot]);
  });

  it("rings a board follower as the owner's agent its grant names, where its triples hold",
     async () => {
    const r = await rig();
    const dot = await r.register(DOT, "Dot", "mcp_event", { batch_window_s: 0 });
    await ownAgent(r, "work");
    await scopedAs(r, DOT, [{ ...READ, agent: "work" }], "work");
    await r.subscribe(DOT, { board: true });
    await r.stub.collectionWrite(r.bind(null), { collection: "board", row_id: "t1", body: "x",
                                                 expected_etag: "", private: false });
    expect((await r.table("ledger_wakes")).map((wake) => wake["agent_id"])).toEqual([dot]);
    expect(await r.tick(clock() + 1)).toBe(1);
    expect(r.sender.sent.map((target) => target.agent_id)).toEqual([dot]);
  });

  it("is rechecked at the claim, so a revoke made around the object still ends the wake",
     async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse", "mcp_event", { batch_window_s: 0 });
    await r.subscribe(MUSE);
    await r.post(null, dm(muse), { cmid: "c1" });
    // no suppression with it
    await r.sql("UPDATE outside_clients SET mode = 'revoked', owner_set = 1");
    expect(await r.tick(clock() + 1)).toBe(0);
    expect(r.sender.sent).toEqual([]);
    const rows = await r.table("ledger_wakes");
    expect(rows.map((w) => w["state"])).toEqual(["suppressed"]);
    expect(JSON.parse(rows[0]!["receipt_json"] as string)).toEqual({ reason: "grant" });
  });
});

describe("every door admits an outside client against its grant", () => {
  const BOARD = Object.freeze({ collection: "board", row_id: "t" });

  /** Each collection door, as `binding` calls it, and what it answered. */
  async function collectionDoors(r: Rig, binding: ReturnType<Rig["bind"]>) {
    const calls: Record<string, () => Promise<unknown>> = {
      write: () => r.stub.collectionWrite(binding, { ...BOARD, body: "x", expected_etag: "",
                                                      private: false }),
      pull: () => r.stub.collectionPull(binding, { collection: "board", limit: 5 }),
      get: () => r.stub.collectionGet(binding, BOARD),
      history: () => r.stub.collectionHistory(binding, BOARD),
      delete: () => r.stub.collectionDelete(binding, { ...BOARD, expected_etag: "nope" }),
      clear: () => r.stub.collectionClear(binding, { collection: "scratch", writer: null }),
    };
    return Object.fromEntries(await Promise.all(Object.entries(calls).map(async ([door, call]) =>
      [door, await call().then(() => "ok", (error: Error) => error.message)])));
  }

  it("holds each collection door to the client's grant and scopes", async () => {
    const r = await rig();
    await r.register(CHATGPT);
    const all = (answer: string) => ({ write: answer, pull: answer, get: answer,
                                       history: answer, delete: answer, clear: answer });
    expect(await collectionDoors(r, r.bind(CHATGPT))).toEqual(all("ok"));  // full: the owner's
    const denied = "outside client capability not granted";
    await grant(r, CHATGPT, "scoped", [READ]);
    expect(await collectionDoors(r, r.bind(CHATGPT))).toEqual({
      write: denied, pull: "ok", get: "ok", history: "ok", delete: denied, clear: denied });
    await grant(r, CHATGPT, "scoped", [WRITE]);
    expect(await collectionDoors(r, r.bind(CHATGPT))).toEqual({
      write: "ok", pull: denied, get: denied, history: denied, delete: "ok", clear: "ok" });
    await grant(r, CHATGPT, "scoped", [{ ...READ, agent: "x" }, { ...WRITE, agent: "x" }]);
    expect(await collectionDoors(r, r.bind(CHATGPT))).toEqual(all(denied));
    await grant(r, CHATGPT, "revoked");
    expect(await collectionDoors(r, r.bind(CHATGPT))).toEqual(all("outside client revoked"));
    const key = "0123456789abcdef";
    expect(await collectionDoors(r, r.bind(apiKeyOrigin(key), {
      source: { kind: "api_key", ref: key } }))).toEqual(all("outside client has no grant"));
  });

  it("refuses a scoped client whose agent the owner disabled, its pairs holding nothing, " +
     "as a full grant is not; and holds them again once it is enabled", async () => {
    const r = await rig();
    const agent = await r.register(CHATGPT);
    const client = r.bind(CHATGPT);
    const reading = [READ, { ...READ, capability: "read_files" },
                     { ...READ, capability: "converse" }];
    await grant(r, CHATGPT, "scoped", reading);
    const stat = () => r.stub.fileStat(client, { path: "/workspace" })
      .then(() => "ok", (error: Error) => error.message);
    const natives = async () => (await r.stub.outsideAgents(client)).owner_agents.length;
    expect([await stat(), (await collectionDoors(r, client))["pull"]]).toEqual(["ok", "ok"]);
    const listed = await natives();
    expect(listed).toBeGreaterThan(0);
    await r.stub.disableAgent(r.session(null), { agent_id: agent, reason: "paused" });
    // As before the place was dropped, when such a client had no agent to act in.
    expect(await stat()).toBe(NOT_AN_AGENT);
    expect(await failure(() => r.stub.fileStat(client, { path: "/workspace" })))
      .toMatchObject({ code: "refused" });
    expect((await collectionDoors(r, client))["pull"]).toBe(NOT_AN_AGENT);
    expect(await natives()).toBe(0);
    // A full grant is the owner's, whatever its agent; one never registered holds its pairs.
    await grant(r, CHATGPT, "full");
    expect(await stat()).toBe("ok");
    await r.stub.outsideAgents(r.bind(CLAUDE));
    await grant(r, CLAUDE, "scoped", reading);
    expect(await r.stub.fileStat(r.bind(CLAUDE), { path: "/workspace" })).toHaveProperty("entry");
    // Enabled again, its pairs hold again.
    await grant(r, CHATGPT, "scoped", reading);
    expect(await r.register(CHATGPT)).toBe(agent);
    expect([await stat(), await natives()]).toEqual(["ok", listed]);
  });

  it("still serves a visiting owner as itself, but never through an outside client",
     async () => {
    const r = await rig();
    const visitor = { owner: r.owner, caller: "bob", origin: null };
    expect((await r.stub.collectionWrite(visitor, { ...BOARD, body: "hi", expected_etag: "",
                                                    private: false }) as { row: { writer: string } })
      .row.writer).toBe("bob");
    const through = await failure(() => r.stub.collectionPull(
      { owner: r.owner, caller: "bob", origin: CHATGPT, source: MCP },
      { collection: "board", limit: 1 }));
    expect(through.message).toBe("the account answers its owner's own callers only");
    expect((await failure(() => r.stub.outsideAgents(visitor))).message)
      .toBe("the account answers its owner's own callers only");
  });

  it("lets a scoped client propose only with propose_policy where its agent is",
     async () => {
    const r = await rig();
    await r.register(CHATGPT);
    const propose = (request_id: string) => r.stub.policyPropose(r.bind(CHATGPT), {
      change: asking(), request_id });
    await grant(r, CHATGPT, "scoped", [{ ...READ, agent: "u" }]);
    expect((await failure(() => propose("card-x"))).message)
      .toBe("outside client capability not granted");
    await grant(r, CHATGPT, "scoped", [{ ...READ, capability: "propose_policy" }]);
    expect((await propose("card-y")).card_id).toBe("card-y");
    await grant(r, CHATGPT, "revoked");
    expect((await failure(() => propose("card-z"))).message).toBe("outside client revoked");
    for (const [binding, message] of [
      [{ ...r.bind(null), owner: "someone-else" }, "this object belongs to another owner"],
      [{ ...r.bind(null), caller: "bob" }, "the account answers its owner's own callers only"],
      [{ owner: r.owner, caller: r.owner } as never, "invalid account binding"],
    ] as const) {
      expect((await failure(() => r.stub.policyPropose(binding, { change: {} }))).message)
        .toBe(message);
    }
    expect((await r.table("policy_proposals")).map((row) => [row["request_id"],
                                                             row["proposer"]]))
      .toEqual([["card-y", CHATGPT.client]]);
  });

  it("holds one client to its share of the pending proposals, never the owner", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const { pendingProposals: most, pendingPerClient: share } = POLICY_LIMITS;
    const owners = most - share - 1;
    await inStores(r.stub, ({ policy, gate }) => {
      const now = clock();
      const held = (card: string) => policy.list().find((each) => each.card_id === card) ?? null;
      policy.propose(asking(4), "d", CLAUDE.client, now);
      policy.propose(asking(1), "a", CHATGPT.client, now);
      for (let n = 1; n < share; n++) {
        policy.propose(asking(n), `c${n}`, CHATGPT.client, now);
      }
      // Past its share, a client's new card lets its own oldest pending one go, never
      // another's older one.
      policy.propose(asking(-1), "c", CHATGPT.client, now);
      expect([held("a"), held("d") !== null]).toEqual([null, true]);
      for (let n = 0; n < owners; n++) {  // the owner past a client's share
        policy.propose(asking(100 + n), `o${n}`, "owner", now);
      }
      // The set full, the owner's next card lets its own oldest go, never a client's.
      policy.propose(asking(6), "i", "owner", now);
      expect([held("o0"), held("d") !== null]).toEqual([null, true]);
      // An applied card frees its proposer's share.
      const { digest } = held("c2")!;
      gate.storage.sql.exec("UPDATE policy_proposals SET applied_at = ? WHERE request_id = ?",
                             now, "c2");
      expect(digest).toMatch(/^sha256:/);
      policy.propose(asking(7), "g", CHATGPT.client, now);
      expect(held("c3")).not.toBeNull();
      // A client below its share at the full set lets the oldest outside card go: CLAUDE's.
      policy.propose(asking(8), "e", CLAUDE.client, now);
      expect([held("d"), held("o1") !== null]).toEqual([null, true]);
    });
    expect((await r.table("proposal_shares")).map((row) => [row["proposer"], row["pending"]])
      .sort()).toEqual([[CHATGPT.client, share], [CLAUDE.client, 1], ["owner", owners]].sort());
    // Each eviction is told, once an asker, naming the asker and never the change.
    expect((await r.table("owner_notices")).filter((row) => row["type"] ===
      "held_request_evicted").map((row) => row["detail"]).sort()).toEqual(
      [CHATGPT.client, CLAUDE.client, "owner"].map((who) =>
        `a proposal of ${who} was let go to make room for a newer one`).sort());
  });
});

describe("only the owner's own act lifts a revoke", () => {
  const DAY = 86_400;
  const MONTH = 30 * DAY;
  /** Revoke `origin` at `at` around the doors, as an old revoke would stand. */
  const revokedAt = (r: Rig, origin: Origin, at: number) =>
    inStores(r.stub, ({ grants }) => {
      grants.revoke(origin.client, at);
    });
  const forgetRevoked = (r: Rig, clients: string[], binding = r.session(null)) =>
    r.stub.grantForgetRevoked(binding, { clients });
  const fence = async (r: Rig) =>
    (await r.sql("SELECT mcp_through FROM grant_fences"))[0]!["mcp_through"];

  it("forgets an API key's revoke at the binder's word that the key is deleted", async () => {
    const r = await rig();
    const { origin, source } = await r.keyed("0123456789abcdef");
    const forget = () => r.stub.grantForget(r.bind(null), { client: origin.client });
    expect((await failure(forget)).message)
      .toBe("only a revoked grant is forgotten; revoke it first");
    await r.stub.grantRevoke(r.bind(null), { client: origin.client });
    const [before] = await r.sql("SELECT owner_clients FROM policy_usage");
    expect(await forget()).toEqual({ client: origin.client, forgotten: true });
    expect(await forget()).toEqual({ client: origin.client, forgotten: false });
    const [after] = await r.sql("SELECT owner_clients FROM policy_usage");
    expect([before!["owner_clients"], after!["owner_clients"]]).toEqual([1, 0]);
    const [receipt] = (await kindsOf(r, "outside_grant")).slice(-1);
    expect([receipt!["decision"], receipt!["rule"]]).toEqual(["forgotten", origin.client]);
    // A key with no row is refused, never recorded: forgetting it reopens nothing.
    expect((await failure(() => r.stub.outsideAgents(r.bind(origin, { source })))).message)
      .toBe("outside client has no grant");
    expect(await fence(r)).toBe(0);  // an API key's forget moves no MCP fence
    expect((await failure(() => r.stub.grantForget(r.bind(MUSE), { client: origin.client })))
      .message).toBe("only the owner may forget an outside client's grant");
  });

  it("never lets the binder's forget lift an MCP revoke, however old (probe 1)", async () => {
    const r = await rig();
    const t = clock();
    const signedBefore = Math.floor(t - MONTH - 3600);  // a sign-in from before the revoke
    await r.stub.outsideAgents(r.bind(CHATGPT, { authenticated_at: signedBefore }));
    await revokedAt(r, CHATGPT, t - MONTH - 60);
    expect((await failure(() => r.stub.grantForget(r.bind(null), { client: CHATGPT.client })))
      .message).toBe("only the owner, in its session, forgets an MCP client's revoke");
    expect((await clients(r)).map((c) => [c.client, c.mode])).toEqual([[CHATGPT.client, "revoked"]]);
    expect((await failure(() => r.stub.outsideAgents(
      r.bind(CHATGPT, { authenticated_at: signedBefore })))).message).toBe("outside client revoked");
  });

  it("lifts an MCP revoke only in the owner's session, and the fence still stands",
     async () => {
    const r = await rig();
    const t = clock();
    const signedBefore = Math.floor(t - 3 * DAY);
    await r.stub.outsideAgents(r.bind(CHATGPT, { authenticated_at: signedBefore }));
    await r.stub.outsideAgents(r.bind(CLAUDE, { authenticated_at: signedBefore }));
    await revokedAt(r, CHATGPT, t - 2 * DAY);
    await revokedAt(r, CLAUDE, t - DAY);
    const refused = await failure(() => forgetRevoked(r, [CHATGPT.client], r.bind(null)));
    expect(refused.message).toBe("interactive owner session required");
    expect((await kindsOf(r, "refusal")).at(-1)).toMatchObject({ decision: "deny" });
    expect(await forgetRevoked(r, [CHATGPT.client, CLAUDE.client, DOT.client]))
      .toEqual({ forgotten: [CHATGPT.client, CLAUDE.client], rest: [], mcp_fence: t - DAY });
    expect(await clients(r)).toEqual([]);
    const [receipt] = (await kindsOf(r, "outside_grant")).slice(-1);
    expect([receipt!["decision"], receipt!["session_id"] !== null]).toEqual(["forgotten", true]);
    // The pre-revoke credential, and any client whose sign-in is unknown or older than the
    // latest forgotten revoke, is never recorded; a sign-in after it is, as `full`.
    for (const binding of [r.bind(CHATGPT, { authenticated_at: signedBefore }), r.bind(CHATGPT),
                           r.bind(DOT, { authenticated_at: Math.floor(t - 2 * DAY) }),
                           // within the revoke's clock margin: counted as before it
                           r.bind(DOT, { authenticated_at: Math.ceil(t - DAY) + 2 })]) {
      expect((await failure(() => r.stub.outsideAgents(binding))).message)
        .toBe("a fresh sign-in is required after a revoke");
    }
    expect(await clients(r)).toEqual([]);
    await r.stub.outsideAgents(r.bind(CHATGPT, { authenticated_at: Math.floor(t) }));
    expect((await clients(r)).map((c) => [c.client, c.mode, c.generation, c.owner_set]))
      .toEqual([[CHATGPT.client, "full", 1, 0]]);
    expect((await failure(() => forgetRevoked(r, [CHATGPT.client]))).message)
      .toBe("only a revoked grant is forgotten; revoke it first");
    expect((await failure(() => forgetRevoked(r, []))).message)
      .toBe("forget names at least one outside client, each once");
  });

  it("never forgets a revoked row an agent or stamped work holds", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    await revokedAt(r, MUSE, clock() - DAY);
    expect((await failure(() => forgetRevoked(r, [MUSE.client]))).message)
      .toBe("an agent or a held registration still holds this client's grant");
    await expect(r.sql("DELETE FROM outside_clients WHERE client = ?", MUSE.client))
      .rejects.toThrow(/never deleted/);
    await r.stub.deleteAgent(r.session(null), { agent_id: muse });
    await r.sql("UPDATE outside_clients SET held = 1 WHERE client = ?", MUSE.client);
    expect((await failure(() => forgetRevoked(r, [MUSE.client]))).message)
      .toBe("an agent or a held registration still holds this client's grant");
    await r.sql("UPDATE outside_clients SET held = 0 WHERE client = ?", MUSE.client);
    expect((await forgetRevoked(r, [MUSE.client])).forgotten).toEqual([MUSE.client]);
  });

  it("counts no revoked row toward the live bound, and never forgets a revoke within the " +
     "revoked bound (probe 2)", async () => {
    const r = await rig();
    const t = clock();
    const signedBefore = Math.floor(t - 40 * DAY);
    await r.stub.outsideAgents(r.bind(CHATGPT, { authenticated_at: signedBefore }));
    await r.stub.outsideAgents(r.bind(CLAUDE));
    const set = (client: string, expected: number) => r.stub.grantSet(r.session(null), {
      client, source: "mcp", mode: "full", scopes: [], expected_revision: expected, name: "" });
    // The live rows one short of their bound, and a revoked one beside them.
    for (let n = 0; n < GRANT_LIMITS.maxOwnerClients - 1; n++) {
      await set(filler(n), 0);
    }
    await revokedAt(r, CHATGPT, t - 31 * DAY);
    // A revoked row never holds a live client's place.
    expect(await set(CLAUDE.client, 1)).toMatchObject({ client: CLAUDE.client, mode: "full" });
    expect((await clients(r)).find((c) => c.client === CHATGPT.client)!.mode).toBe("revoked");
    expect((await failure(() => r.stub.outsideAgents(
      r.bind(CHATGPT, { authenticated_at: signedBefore })))).message).toBe("outside client revoked");
    expect(await fence(r)).toBe(0);
  });

  it("forgets the oldest revoked row past the revoked bound, moving the fence",
     async () => {
    const r = await rig();
    const t = clock();
    await r.stub.outsideAgents(r.bind(CHATGPT, { authenticated_at: Math.floor(t - 40 * DAY) }));
    await r.stub.outsideAgents(r.bind(CLAUDE));
    await revokedAt(r, CHATGPT, t - 31 * DAY);
    await revokedAt(r, CLAUDE, t - 30 * DAY);
    // The revoked rows the owner sets, each after CLAUDE's: the last takes the bound's place
    // of the oldest revoke, CHATGPT's, which its set forgets.
    for (let n = 0; n < GRANT_LIMITS.maxOwnerClients - 1; n++) {
      await r.stub.grantSet(r.session(null), { client: filler(n), source: "mcp",
                                               mode: "revoked", scopes: [],
                                               expected_revision: 0, name: "" });
    }
    // Only the oldest revoke is forgotten: every other row stays.
    const fillers = Array.from({ length: GRANT_LIMITS.maxOwnerClients - 1 }, (_, n) => filler(n));
    expect((await clients(r)).map((c) => c.client).sort())
      .toEqual([CLAUDE.client, ...fillers].sort());
    expect(await fence(r)).toBeGreaterThan(0);
  });

  it("keeps the fence at the newest revoke forgotten, and never lowers it",
     async () => {
    const r = await rig();
    const t = Math.floor(clock());
    for (const origin of [CHATGPT, CLAUDE]) {
      await r.stub.outsideAgents(r.bind(origin, { authenticated_at: t - 10 * DAY }));
    }
    await revokedAt(r, CHATGPT, t - 2 * DAY);
    await revokedAt(r, CLAUDE, t - DAY);
    // Newer first: forgetting the older revoke leaves the fence where the newer put it.
    expect((await forgetRevoked(r, [CLAUDE.client])).mcp_fence).toBe(t - DAY);
    expect((await forgetRevoked(r, [CHATGPT.client])).mcp_fence).toBe(t - DAY);
    await expect(r.sql("UPDATE grant_fences SET mcp_through = ?", t - 2 * DAY))
      .rejects.toThrow(/only ever rises/);
    await expect(r.sql("DELETE FROM grant_fences")).rejects.toThrow(/only ever rises/);
    expect(await fence(r)).toBe(t - DAY);
    // The margin's edge is before the fence; a second past it is after.
    const edge = t - DAY + GRANT_LIMITS.revokeClockMarginS;
    expect((await failure(() => r.stub.outsideAgents(r.bind(DOT, { authenticated_at: edge }))))
      .message).toBe("a fresh sign-in is required after a revoke");
    await r.stub.outsideAgents(r.bind(DOT, { authenticated_at: edge + 1 }));
    expect((await clients(r)).map((c) => c.client)).toEqual([DOT.client]);
  });

  it("forgets a page of 100 distinct clients at once, answering the rest", async () => {
    const r = await rig();
    const many = Array.from({ length: 101 }, (_, i) => i.toString(16).padStart(64, "0"));
    expect(await forgetRevoked(r, many))
      .toEqual({ forgotten: [], rest: [many[100]], mcp_fence: 0 });
    expect(await forgetRevoked(r, many.slice(0, 100)))
      .toEqual({ forgotten: [], rest: [], mcp_fence: 0 });
    expect((await failure(() => forgetRevoked(r, [DOT.client, DOT.client]))).message)
      .toBe("forget names at least one outside client, each once");
  });

  it("moves the fence on any delete of a revoked MCP row, even around the module",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    await r.stub.outsideAgents(r.bind(CLAUDE));
    await revokedAt(r, CHATGPT, 5000);
    await r.sql("DELETE FROM outside_clients WHERE client = ?", CHATGPT.client);
    expect(await fence(r)).toBe(5000);
    await r.sql("DELETE FROM outside_clients WHERE client = ?", CLAUDE.client);  // a free row
    expect(await fence(r)).toBe(5000);
    await grant(r, DOT, "full");
    await expect(r.sql("DELETE FROM outside_clients WHERE client = ?", DOT.client))
      .rejects.toThrow(/never deleted/);  // a standing grant the owner set
  });
});

describe("a scoped grant's capabilities", () => {
  it("names only the capabilities a door checks", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const refused = await failure(() => grant(r, CHATGPT, "scoped",
                                              [{ ...READ, capability: "read_everything" }]));
    expect([refused.code, refused.message]).toEqual(["invalid", "a scope's capability is one " +
      "of read_collections, write_collections, propose_policy, read_files, write_files, " +
      "converse, run_agents"]);
    for (const capability of ["read_collections", "write_collections", "propose_policy",
                              "read_files", "write_files", "converse", "run_agents"]) {
      expect((await grant(r, CHATGPT, "scoped", [{ ...READ, capability }])).mode).toBe("scoped");
    }
  });
});

describe("the grant row's own rule", () => {
  it("refuses a row the owner never set that is anything but a fresh full grant", async () => {
    const r = await rig();
    for (const values of [
      "'mcp', 'scoped', '[]', 1, NULL, ''", "'api_key', 'full', '[]', 1, NULL, ''",
      "'mcp', 'full', '[]', 2, NULL, ''", "'mcp', 'full', '[]', 1, 5, ''",
      "'mcp', 'full', '[1]', 1, NULL, ''", "'mcp', 'full', '[]', 1, NULL, 'x'",
    ]) {
      await expect(r.sql("INSERT INTO outside_clients (client, source, mode, scopes, " +
                           `generation, revoked_at, name, first_seen, last_seen) VALUES (?, ${
                             values}, 1, 1)`, "9".repeat(64)))
        .rejects.toThrow(/CHECK constraint failed/);
    }
    await r.sql("INSERT INTO outside_clients (client, source, mode, scopes, generation, " +
                  "revoked_at, name, first_seen, last_seen) VALUES (?, 'mcp', 'full', '[]', 1, " +
                  "NULL, '', 1, 1)", "9".repeat(64));
    expect((await clients(r)).map((c) => c.client)).toEqual(["9".repeat(64)]);
  });
});

describe("a grant's revision apart from its authority", () => {
  it("moves the revision on every set and revoke, the generation only with the mode or " +
     "scopes", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const set = (mode: string, scopes: object[], name: string, expected: number) =>
      r.stub.grantSet(r.session(null), { client: CHATGPT.client, source: "mcp", mode,
                                         scopes: scopes as never, expected_revision: expected,
                                         name });
    expect(await set("full", [], "ChatGPT", 1)).toEqual({
      client: CHATGPT.client, mode: "full", scopes: [], profile: "custom", agent: "main",
      generation: 1, revision: 2 });
    expect(await set("scoped", [READ, WRITE], "", 2))
      .toMatchObject({ generation: 2, revision: 3 });
    // The same triples, reordered and repeated, hold the same: a rename.
    expect(await set("scoped", [WRITE, READ, WRITE], "Chat", 3))
      .toMatchObject({ generation: 2, revision: 4 });
    expect(await set("scoped", [READ], "", 4)).toMatchObject({ generation: 3, revision: 5 });
    expect(await set("full", [], "", 5)).toMatchObject({ generation: 4, revision: 6 });
    expect((await r.stub.grantRevoke(r.bind(null), { client: CHATGPT.client })).generation)
      .toBe(5);
    expect((await clients(r)).map((c) => [c.generation, c.revision])).toEqual([[5, 7]]);
    expect((await r.stub.grantRevoke(r.bind(null), { client: CHATGPT.client })).revision)
      .toBe(7);  // as it stands, so the owner's next set names it
    expect(await set("revoked", [], "Old", 7)).toMatchObject({ generation: 5, revision: 8 });
    expect((await clients(r)).map((c) => [c.name, c.mode, c.generation, c.revision]))
      .toEqual([["Old", "revoked", 5, 8]]);
    const receipts = await kindsOf(r, "outside_grant");
    expect(receipts.map((row) => row["generation"])).toEqual([1, 2, 2, 3, 4, 5, 5]);
    expect(receipts[0]!["request_digest"]).toBe(policyDigest({
      client: CHATGPT.client, mode: "full", scopes: [], name: "ChatGPT", revision: 2,
      profile: "custom", agent: "main" }));
    expect(new Set(receipts.map((row) => row["request_digest"])).size).toBe(7);
  });

  it("names the owner's agent the client is: main until the owner names a live one, which " +
     "moves the generation and is where its triples hold", async () => {
    const r = await rig();
    await r.register(CHATGPT);  // its one enabled agent, registered in alpha
    await ownAgent(r, "work");
    const set = (agent?: string) => scopedAs(r, CHATGPT, [{ ...READ, agent: "work" }], agent);
    const digest = () => r.stub.boardDigest(r.bind(CHATGPT), { limit: 10 });
    expect((await clients(r))[0]!.agent).toBe("main");
    // A scoped grant holds its triples as the agent it names: as `main`, `work`'s are none.
    expect(await set()).toMatchObject({ agent: "main", generation: 2 });
    expect((await failure(digest)).code).toBe("not_granted");
    expect(await set("work")).toMatchObject({ agent: "work", generation: 3 });
    await expect(digest()).resolves.toBeDefined();
    // Kept by a set that names none; refused when no live agent of the owner's.
    expect(await set()).toMatchObject({ agent: "work", generation: 3 });
    for (const [agent, code] of [["ghost", "no_agent"], ["../main", "invalid"]] as const) {
      expect((await failure(() => set(agent))).code).toBe(code);
    }
    expect((await clients(r))[0]).toMatchObject({ agent: "work", generation: 3 });
  });

  it("moves the generation by one when a scope is added", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const set = (scopes: object[], expected: number) =>
      r.stub.grantSet(r.session(null), { client: CHATGPT.client, source: "mcp",
                                         mode: "scoped", scopes: scopes as never,
                                         expected_revision: expected, name: "" });
    expect(await set([READ], 1)).toMatchObject({ generation: 2, revision: 2 });
    expect(await set([READ, WRITE], 2)).toMatchObject({ generation: 3, revision: 3 });
  });

  it("keeps a revoked grant's fence when it is set revoked again, and times a new revoke",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    let generation = (await clients(r))[0]!.generation;
    /** Whether a set at `at` moved the grant's authority (its generation), and its fence. */
    const set = async (mode: string, expected: number, name: string, at: number) => {
      const done = await atClock(at, () => r.stub.grantSet(r.session(null), {
        client: CHATGPT.client, source: "mcp", mode, scopes: [], expected_revision: expected,
        name }));
      const moved = done.generation !== generation;
      generation = done.generation;
      return [moved, (await clients(r))[0]!.revoked_at];
    };
    expect([...await set("revoked", 1, "", 100), ...await set("revoked", 2, "Old", 200),
            ...await set("full", 3, "", 300), ...await set("revoked", 4, "", 400)])
      .toEqual([true, 100, false, 100, true, 100, true, 400]);
  });

  it("refuses a stale revision on every set, a rename included", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const set = (change: object, expected: number) => r.stub.grantSet(r.session(null), {
      client: CHATGPT.client, source: "mcp", mode: "full", scopes: [], name: "",
      expected_revision: expected, ...change });
    await set({ name: "ChatGPT" }, 1);
    const changes = [{ name: "Again" }, { mode: "scoped", scopes: [READ] }, {},
                     { mode: "revoked" }];
    for (const [change, expected] of [...changes.map((one) => [one, 1] as const),
                                      [{ name: "Ahead" }, 3] as const]) {
      const refused = await failure(() => set(change, expected));
      expect([refused.code, refused.message]).toEqual(["refused", "outside grant changed"]);
    }
    await r.stub.grantRevoke(r.bind(null), { client: CHATGPT.client });
    expect((await failure(() => set({ mode: "revoked", name: "Old" }, 2))).message)
      .toBe("outside grant changed");
    expect((await clients(r)).map((c) => [c.name, c.mode, c.generation, c.revision]))
      .toEqual([["ChatGPT", "revoked", 2, 3]]);
    expect(await set({ mode: "revoked", name: "Old" }, 3)).toMatchObject({ revision: 4 });
  });

  it("keeps a stamp made before a rename standing, and refuses one made before a scope " +
     "change", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const standing = (generation: number) => inStores(r.stub, ({ grants }) => {
      try {
        return grants
          .standing(CHATGPT.client, generation, 100).mode;
      } catch (error) {
        return (error as Error).message;
      }
    });
    await grant(r, CHATGPT, "scoped", [READ]);
    expect(await standing(2)).toBe("scoped");
    await rename(r, CHATGPT, "ChatGPT");
    expect(await standing(2)).toBe("scoped");
    await grant(r, CHATGPT, "scoped", [WRITE]);
    expect(await standing(2)).toBe("outside client authority changed");
    expect(await standing(3)).toBe("scoped");
  });

  it("leaves a renamed client's wakes and callback as they were, and ends them on a scope " +
     "change", async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse", "mcp_event", { batch_window_s: 0 });
    await r.subscribe(MUSE);
    await r.post(null, dm(muse), { cmid: "c1" });
    await rename(r, MUSE, "Muse");
    expect((await r.table("ledger_wakes")).map((w) => w["state"])).toEqual(["pending"]);
    expect(await r.tick(clock() + 1)).toBe(1);
    expect(r.sender.sent.map((target) => target.agent_id)).toEqual([muse]);
    expect(await r.sql("SELECT * FROM wake_callbacks")).toHaveLength(1);
    await r.post(null, dm(muse), { cmid: "c2" });
    await grant(r, MUSE, "scoped", [READ]);
    expect((await r.table("ledger_wakes")).map((w) => w["state"]).slice(1))
      .toEqual(["suppressed"]);
    expect(await r.sql("SELECT * FROM wake_callbacks")).toEqual([]);
  });
});

describe("a grant's tool profile", () => {
  it("names custom until the owner names another, and moves the generation",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const [free] = await clients(r);
    expect(free).toMatchObject({ profile: "custom", generation: 1 });
    const row = free!;
    const listed = await r.stub.grantSet(r.session(null), {
      client: CHATGPT.client, source: "mcp", mode: "full", scopes: [],
      expected_revision: row.revision, name: "", profile: "directory" });
    expect(listed).toMatchObject({ profile: "directory", generation: 2 });
    // A set that names no profile keeps the grant's own, and moves only the revision.
    const renamed = await rename(r, CHATGPT, "ChatGPT");
    expect(renamed).toMatchObject({ profile: "directory", generation: 2 });
    for (const profile of ["run", "everything", 7, null]) {
      const refused = await failure(() => r.stub.grantSet(r.session(null), {
        client: CHATGPT.client, source: "mcp", mode: "full", scopes: [],
        expected_revision: renamed.revision, name: "", profile: profile as never }));
      expect([refused.code, refused.message]).toEqual(["invalid", typeof profile === "string"
        ? "a grant's profile is one of directory, custom"
        : "invalid policy request: profile is a string"]);
    }
  });

  it("is held by the row's own rule: a free row names custom", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CLAUDE));
    const changed = await failure(() => r.sql(
      "UPDATE outside_clients SET profile = 'directory' WHERE client = ?", CLAUDE.client));
    expect(changed.message).toMatch(/CHECK/);
    const unknown = await failure(() => r.sql(
      "UPDATE outside_clients SET owner_set = 1, profile = 'run' WHERE client = ?",
      CLAUDE.client));
    expect(unknown.message).toMatch(/CHECK/);
  });
});

describe("a grant's tool profile", () => {
  it("names custom until the owner names another, and moves the generation",
     async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CHATGPT));
    const [free] = await clients(r);
    expect(free).toMatchObject({ profile: "custom", generation: 1 });
    const row = free!;
    const listed = await r.stub.grantSet(r.session(null), {
      client: CHATGPT.client, source: "mcp", mode: "full", scopes: [],
      expected_revision: row.revision, name: "", profile: "directory" });
    expect(listed).toMatchObject({ profile: "directory", generation: 2 });
    // A set that names no profile keeps the grant's own, and moves only the revision.
    const renamed = await rename(r, CHATGPT, "ChatGPT");
    expect(renamed).toMatchObject({ profile: "directory", generation: 2 });
    for (const profile of ["run", "everything", 7, null]) {
      const refused = await failure(() => r.stub.grantSet(r.session(null), {
        client: CHATGPT.client, source: "mcp", mode: "full", scopes: [],
        expected_revision: renamed.revision, name: "", profile: profile as never }));
      expect([refused.code, refused.message]).toEqual(["invalid", typeof profile === "string"
        ? "a grant's profile is one of directory, custom"
        : "invalid policy request: profile is a string"]);
    }
  });

  it("is held by the row's own rule: a free row names custom", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(CLAUDE));
    const changed = await failure(() => r.sql(
      "UPDATE outside_clients SET profile = 'directory' WHERE client = ?", CLAUDE.client));
    expect(changed.message).toMatch(/CHECK/);
    const unknown = await failure(() => r.sql(
      "UPDATE outside_clients SET owner_set = 1, profile = 'run' WHERE client = ?",
      CLAUDE.client));
    expect(unknown.message).toMatch(/CHECK/);
  });
});
