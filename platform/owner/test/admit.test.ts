/**
 * The platform's explicit admit (`admission.ts`): a fresh object is pending and
 * refuses every door and lane until the platform admits it; the admit is the reserved
 * caller's alone, idempotent, and lifts no suspension; a pending owner is never suspended;
 * the key store's and inbound bindings' rows follow their grants and routes; and the
 * platform canary's key is the platform's alone to mint, and retired an hour on.
 */
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { OWNER_UNADMITTED, PLATFORM_ONLY, PLATFORM_TIER_ONLY } from "../src/admission";
import { apiKeyOrigin, type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { ownerRows } from "../src/door-steps";
import { NO_ERASURE } from "../src/erasure";
import { BREAKER_FAILURES, created, Inbound, INSTALL_PROOF } from "../src/inbound";
import {
  MAX_SKEW_S, PREFIX_MAX, PROOF_HEADER_MAX, profile, proves, VERSION_MAX,
} from "../../contract/src/inbound-proof";
import { sha256Hex } from "../../contract/src/digest";
import { INBOUND_SECRET_LEAST, INBOUND_SECRET_MAX } from "../../contract/src/limits";
import { PROBE_KEY_NAME, TOO_MANY_KEYS } from "../src/keys";
import { KEY_FULL } from "../../contract/src/refusal";
import { MAX_KEYS, PROBE_KEY_S } from "../../contract/src/limits";
import { migrate } from "../../contract/src/migrate";
import { AGENT_ID } from "../../contract/src/text";
import { GRANT_LIMITS } from "../src/grants";
import { LEDGER_LIMITS } from "../src/ledger";
import { INBOUND_DOOR, INBOUND_ONLY, type OwnerDO } from "../src/owner-do";
import { MIGRATIONS } from "../src/schema";
import LOCK from "../migrations.json" with { type: "json" };
import { sqlIn } from "../../ci/workerd";
import { rig } from "./ledger-support";
import {
  atClock, failure, inGate, olderObject, OPEN_RECORD, ownerObject, storesOn,
} from "./support";

function pending(): { stub: DurableObjectStub; owner: string } {
  const owner = `owner-${crypto.randomUUID()}`;
  // `get(idFromName())`, never admitted by the rig: the object as production makes it.
  return { stub: env.OWNER.get(env.OWNER.idFromName(owner)), owner };
}

const platform = (owner: string): Binding => ({ owner, caller: PLATFORM_CALLER, origin: null });
const own = (owner: string): Binding => ({ owner, caller: owner, origin: null });

describe("the platform's admit", () => {
  it("is the only way past a fresh object's pending admission", async () => {
    const { stub, owner } = pending();
    const o = stub as unknown as DurableObjectStub<import("../src/owner-do").OwnerDO>;
    expect((await failure(() => o.grantList(own(owner)))).message).toBe(OWNER_UNADMITTED);
    expect((await failure(() => o.collectionPull(own(owner), { collection: "board",
                                                               limit: 1 }))).message)
      .toBe(OWNER_UNADMITTED);
    expect(await o.admissionSet(platform(owner), { admit: true }))
      .toEqual({ state: "admitted", reasons: [] });
    expect(await o.grantList(own(owner))).toEqual({ clients: [] });
  });

  it("is idempotent and lifts no suspension; a pending owner is never suspended", async () => {
    const { stub, owner } = pending();
    const o = stub as unknown as DurableObjectStub<import("../src/owner-do").OwnerDO>;
    expect((await failure(() => o.admissionSet(platform(owner),
                                               { reason: "billing", suspended: true }))).message)
      .toMatch(/never admitted/);
    await o.admissionSet(platform(owner), { admit: true });
    await o.admissionSet(platform(owner), { reason: "abuse", suspended: true });
    expect(await o.admissionSet(platform(owner), { admit: true }))
      .toEqual({ state: "suspended", reasons: ["abuse"] });
    for (const request of [{ admit: false }, { admit: true, reason: "abuse" }, {}]) {
      expect((await failure(() => o.admissionSet(platform(owner), request as never))).code)
        .toBe("invalid");
    }
  });

  it("is refused from anyone but the platform", async () => {
    const { stub, owner } = pending();
    const o = stub as unknown as DurableObjectStub<import("../src/owner-do").OwnerDO>;
    expect((await failure(() => o.admissionSet(own(owner), { admit: true }))).message)
      .toMatch(/only the platform/);
  });
});

describe("the platform's doors", () => {
  it("refuse the owner's own binding at every reserved and erasure door, and the platform's " +
     "at an erasure door while no erasure is under way", async () => {
    const { stub, owner } = pending();
    await (stub as unknown as DurableObjectStub<import("../src/owner-do").OwnerDO>)
      .admissionSet(platform(owner), { admit: true });
    const o = stub as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const rows = ownerRows().filter((row) => row.caller === "reserved" || row.caller === "erasure");
    expect(rows.map((row) => row.caller)).toEqual(expect.arrayContaining(["reserved", "erasure"]));
    for (const row of rows) {
      const refused = await failure(() => o[row.door]!(own(owner), {}));
      expect([row.door, refused.code, refused.message]).toEqual([row.door, "refused",
        row.action === "tier" ? PLATFORM_TIER_ONLY : PLATFORM_ONLY]);
    }
    for (const row of rows.filter((each) => each.caller === "erasure")) {
      const refused = await failure(() => o[row.door]!(platform(owner), {}));
      expect([row.door, refused.code, refused.message]).toEqual([row.door, "refused",
                                                                 NO_ERASURE]);
    }
  });
});

describe("the platform's read of the owner's state", () => {
  /** Every row of every table the object holds, by table. */
  async function everyRow(stub: DurableObjectStub) {
    const tables = await sqlIn(stub, "SELECT name FROM sqlite_master WHERE type = 'table' AND " +
                                     "name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' " +
                                     "ORDER BY name");
    return Object.fromEntries(await Promise.all(tables.map(async ({ name }) =>
      [name, await sqlIn(stub, `SELECT * FROM "${String(name)}"`)])));
  }

  it("answers its state, its names, codes and counts alone, and changes nothing", async () => {
    const { stub, owner } = pending();
    const o = stub as unknown as DurableObjectStub<import("../src/owner-do").OwnerDO>;
    await o.admissionSet(platform(owner), { admit: true });
    await o.admissionSet(platform(owner), { reason: "abuse", suspended: true });
    const rows = await everyRow(stub);
    const state = { state: "suspended", reasons: ["abuse"], tier: "free", restore: null,
                    runs: 0, stored_bytes: 0 };
    for (let i = 0; i < 2; i++) {
      expect(await o.ownerState(platform(owner))).toEqual(state);
    }
    expect(await everyRow(stub)).toEqual(rows);
  });
});

describe("the key store", () => {
  it("counts live keys strictly, at the owner-set clients' own bound", async () => {
    expect(MAX_KEYS).toBe(GRANT_LIMITS.maxOwnerClients);
    const r = await rig();
    const mint = (keyId: string) => r.stub.keyMint(r.session(null), {
      key_id: keyId, name: "k", scopes: [] });
    for (let i = 0; i < MAX_KEYS; i++) {
      await mint(i.toString(16).padStart(16, "0"));
    }
    expect((await failure(() => mint("f".repeat(16)))).message).toBe(TOO_MANY_KEYS);
    await r.stub.grantRevoke(r.bind(null), { client: apiKeyOrigin("0".repeat(16)).client });
    await mint("f".repeat(16));
    const client = apiKeyOrigin("f".repeat(16)).client;
    await inGate(r.stub, (_instance, state) => {
      const { gate, keys } = storesOn(state);
      return gate.write(() => {
        keys.used("f".repeat(16), 100);
        keys.used("f".repeat(16), 120);
        expect(keys.list().find((key) => key.key_id === "f".repeat(16))?.last_used_at)
          .toBe(100);
        keys.used("f".repeat(16), 161);
        expect(keys.list().find((key) => key.key_id === "f".repeat(16))?.last_used_at)
          .toBe(161);
        keys.forgotten(client);
        expect(keys.idOf(client)).toBeNull();
      });
    });
  });
});

describe("a key's mint", () => {
  it("mints a full key, with no agent, and refuses one naming scopes, which only the doors' " +
     "version before hands on, writing nothing", async () => {
    const r = await rig();
    const scopes = [{ agent: "main", capability: "read_collections" }];
    const refused = await failure(() => r.stub.keyMint(r.session(null), {
      key_id: "1".repeat(16), name: "narrow", scopes }));
    expect([refused.code, refused.message]).toEqual(["invalid", KEY_FULL]);
    expect((await r.stub.keyList(r.bind(null))).keys).toEqual([]);
    expect((await r.stub.grantList(r.bind(null))).clients).toEqual([]);
    expect(await r.stub.keyMint(r.session(null), { key_id: "2".repeat(16), name: "full",
                                                   scopes: [] }))
      .toMatchObject({ name: "full", scopes: [] });
    expect((await r.stub.grantList(r.bind(null))).clients).toEqual([expect.objectContaining({
      client: apiKeyOrigin("2".repeat(16)).client, source: "api_key", mode: "full" })]);
    expect(await sqlIn(r.stub, "SELECT agent_id FROM outside_agents")).toEqual([]);
  });
});

describe("the platform canary's key", () => {
  const id = (n: number) => n.toString(16).padStart(16, "0");

  it("is minted full by the platform's line alone, under a name the owner's own mint is " +
     "refused, and a redelivery mints nothing again", async () => {
    const r = await rig();
    const mint = () => r.stub.probeKeyMint(platform(r.owner), { key_id: id(1) });
    const minted = await mint();
    expect(minted).toEqual({ key_id: id(1), created_at: expect.any(Number), retired: [] });
    expect(await mint()).toEqual(minted);
    expect((await r.stub.keyList(r.bind(null))).keys).toEqual([{ key_id: id(1),
      name: PROBE_KEY_NAME, created_at: minted.created_at, last_used_at: null,
      revoked_at: null }]);
    expect((await r.stub.grantList(r.bind(null))).clients).toEqual([expect.objectContaining({
      client: apiKeyOrigin(id(1)).client, source: "api_key", mode: "full", scopes: [],
      name: PROBE_KEY_NAME })]);
    expect((await failure(() => r.stub.probeKeyMint(r.bind(null), { key_id: id(2) }))).message)
      .toMatch(/only the platform/);
    const refused = await failure(() => r.stub.keyMint(r.session(null), {
      key_id: id(2), name: ` ${PROBE_KEY_NAME} `, scopes: [] }));
    expect([refused.code, refused.message])
      .toEqual(["invalid", `${PROBE_KEY_NAME} names the platform's own keys`]);
    // An id the owner minted is never the platform's.
    await r.stub.keyMint(r.session(null), { key_id: id(3), name: "mine", scopes: [] });
    expect((await failure(() => r.stub.probeKeyMint(platform(r.owner), { key_id: id(3) })))
      .message).toBe("this key id is minted already");
  });

  it("retires, as the owner's revoke does, the canary keys an hour old, and no other key",
     async () => {
    const r = await rig();
    const start = Math.floor(Date.now() / 1000);
    const at = (seconds: number, n: number) => atClock(seconds, () =>
      r.stub.probeKeyMint(platform(r.owner), { key_id: id(n) }));
    await at(start, 1);
    await atClock(start, () => r.stub.keyMint(r.session(null), {
      key_id: id(9), name: "mine", scopes: [] }));
    await at(start + PROBE_KEY_S - 1, 2);
    const third = await at(start + PROBE_KEY_S, 3);
    expect(third.retired).toEqual([id(1)]);
    // Its redelivery names the same retired key, so the doors delete its entry again.
    expect(await at(start + PROBE_KEY_S + 5, 3)).toEqual(third);
    const keys = new Map((await r.stub.keyList(r.bind(null))).keys
      .map((key) => [key.key_id, key.revoked_at]));
    expect(Object.fromEntries(keys)).toEqual({ [id(1)]: start + PROBE_KEY_S, [id(2)]: null,
                                               [id(3)]: null, [id(9)]: null });
    const grants = new Map((await r.stub.grantList(r.bind(null))).clients
      .map((client) => [client.client, client.mode]));
    expect(grants.get(apiKeyOrigin(id(1)).client)).toBe("revoked");
    expect(grants.get(apiKeyOrigin(id(9)).client)).toBe("full");
  });

  it("is revoked now by the platform's line alone, as the owner's revoke does, answering when; " +
     "an owner's own key is never the platform's to revoke", async () => {
    const r = await rig();
    const start = Math.floor(Date.now() / 1000);
    await r.stub.probeKeyMint(platform(r.owner), { key_id: id(1) });
    await r.stub.keyMint(r.session(null), { key_id: id(9), name: "mine", scopes: [] });
    const revoke = (n: number) => r.stub.probeKeyRevoke(platform(r.owner), { key_id: id(n) });
    const revoked = await atClock(start + 5, () => revoke(1));
    expect(revoked).toEqual({ key_id: id(1), revoked_at_ms: (start + 5) * 1000 });
    // Its redelivery revokes nothing again and answers the same time.
    expect(await atClock(start + 9, () => revoke(1))).toEqual(revoked);
    const grants = new Map((await r.stub.grantList(r.bind(null))).clients
      .map((client) => [client.client, client.mode]));
    expect(grants.get(apiKeyOrigin(id(1)).client)).toBe("revoked");
    for (const n of [9, 2]) {
      const refused = await failure(() => revoke(n));
      expect([refused.code, refused.message])
        .toEqual(["not_found", "the platform holds no probe key of this id"]);
    }
    expect(grants.get(apiKeyOrigin(id(9)).client)).toBe("full");
    expect((await failure(() => r.stub.probeKeyRevoke(r.bind(null), { key_id: id(1) }))).message)
      .toMatch(/only the platform/);
  });
});

describe("an inbound binding", () => {
  it("is never claimed by an owner as a shared app's: no door makes one before its install " +
     "flow", async () => {
    const r = await rig();
    const route = `i:slack:workspace:${"b".repeat(64)}`;
    expect((await failure(() => r.stub.inboundCreate(r.session(null),
                                                     { kind: "shared", agent: "main", route })))
      .message).toBe(INSTALL_PROOF);
    expect(await r.stub.inboundList(r.bind(null))).toEqual({ bindings: [] });
  });

  it("names an agent by its id alone, as wide as an agent id is", async () => {
    const r = await rig();
    const create = (agent: string) => r.stub.inboundCreate(r.session(null), {
      kind: "capability", agent, route: `h:${crypto.randomUUID().replace(/-/g, "").repeat(2)}` });
    const widest = `R${"a".repeat(127)}`;
    expect(AGENT_ID.test(widest)).toBe(true);
    expect((await create("Research.v2")).agent).toBe("Research.v2");
    const made = await create(widest);
    expect(made.agent).toBe(widest);
    expect((await r.stub.inboundSet(r.session(null), {
      binding_id: made.binding_id, expected_revision: 1, agent: `S${"b".repeat(127)}` }))
      .agent).toBe(`S${"b".repeat(127)}`);
    for (const agent of [`${widest}a`, "-lead", "a/b"]) {
      expect(await failure(() => create(agent)))
        .toMatchObject({ code: "invalid", message: expect.stringContaining("an agent id is") });
    }
  });

  it("keeps each binding as migration 53 makes its table again, which takes a wider agent",
     async () => {
    const made = await runInDurableObject((await ownerObject()).stub,
                                          (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      olderObject(state, 53 - 1);
      const route = `h:${"c".repeat(64)}`;
      sql.exec("INSERT INTO inbound_bindings (binding_id, kind, agent, enabled, revision, " +
               "route, profile, secret, failures, tripped, created_at, changed_at) VALUES " +
               "(?, 'capability', ?, 1, 3, ?, NULL, NULL, '[2]', 0, 5, 6)", "d".repeat(32),
               "a".repeat(64), route);
      const rows = () => sql.exec("SELECT * FROM inbound_bindings").toArray();
      const before = rows();
      migrate(state.storage, MIGRATIONS, LOCK);
      const after = rows();
      // The remade table still logs its changes, as every exported table does.
      sql.exec("UPDATE log_capture SET capturing = 1");
      sql.exec("UPDATE inbound_bindings SET agent = ?", `R${"a".repeat(127)}`);
      return { before, after, agent: rows()[0]!["agent"],
               logged: sql.exec("SELECT line FROM change_log").toArray()
                 .map((row) => JSON.parse(row["line"] as string) as Record<string, unknown>) };
    });
    expect(made.after).toEqual(made.before);
    expect(made.agent).toBe(`R${"a".repeat(127)}`);
    expect(made.logged).toEqual([
      { t: "row", table: "inbound_bindings",
        row: expect.objectContaining({ binding_id: "d".repeat(32),
                                       agent: `R${"a".repeat(127)}`, revision: 3 }) }]);
  });

  it("trips its breaker at BREAKER_FAILURES in its window, and a change re-arms it", async () => {
    const stub = env.OWNER.getByName(`owner-${crypto.randomUUID()}`);
    await inGate(stub, (_instance, state) => {
      const inbound = new Inbound({ sql: state.storage.sql, transactionSync: (f: () => unknown) => f() } as never);
      const made = inbound.create({ kind: "shared", agent: "main",
                                    route: `i:slack:workspace:${"a".repeat(64)}`, profile: null,
                                    secret: null }, 1000);
      let row = inbound.current(made.binding_id, 1);
      const trips: boolean[] = [];
      for (let i = 0; i < BREAKER_FAILURES; i++) {
        trips.push(inbound.failed(row, 1000 + i));
        row = inbound.current(made.binding_id, 1);
      }
      expect(trips).toEqual([...Array(BREAKER_FAILURES - 1).fill(false), true]);
      expect(row.tripped).toBe(1);
      const set = inbound.set({ binding_id: made.binding_id, expected_revision: 1 }, 1100);
      expect(set).toMatchObject({ revision: 2, tripped: false });
      expect(() => inbound.current(made.binding_id, 1)).toThrow(/withdrawn/);
      // Failures outside the window never add up.
      row = inbound.current(made.binding_id, 2);
      for (let i = 0; i < BREAKER_FAILURES; i++) {
        inbound.failed(row, 2000 + i * 61);
        row = inbound.current(made.binding_id, 2);
      }
      expect(row.tripped).toBe(0);
    });
  });

  it("holds a proof profile whole, and refuses a replay past its skew", () => {
    const slack = profile({ method: "hmac-sha256", signature_header: "x-slack-signature",
                            encoding: "hex", prefix: "v0=", version: "v0",
                            timestamp_header: "x-slack-request-timestamp",
                            max_skew_seconds: 300 });
    expect(proves(slack, {}, new Uint8Array(0), "s", 0)).toBe(false);
    for (const bad of [{ method: "none" }, { method: "hmac-sha256", signature_header: "X-Bad",
                                            encoding: "hex", prefix: "" },
                       { method: "hmac-sha256", signature_header: "x-s", encoding: "hex",
                         prefix: "", timestamp_header: "x-t" },
                       { method: "hmac-sha256", signature_header: "x-s", encoding: "hex",
                         prefix: "", timestamp_header: "x-t", max_skew_seconds: 301 }]) {
      expect(() => profile(bad)).toThrow();
    }
  });

  it("holds a profile's fields, a token and a secret to their named widths, one more or less " +
     "refused", () => {
    const hmac = (over: Record<string, unknown>) => ({
      method: "hmac-sha256", signature_header: "x-s", encoding: "hex", prefix: "", ...over });
    const widest = { prefix: "p".repeat(PREFIX_MAX), version: "v".repeat(VERSION_MAX),
                     signature_header: "h".repeat(PROOF_HEADER_MAX) };
    expect(profile(hmac(widest))).toMatchObject(widest);
    // Every field at its width at once, the prefix all escapes, fits its column's 1,024.
    const full = { ...widest, encoding: "base64", prefix: "\\".repeat(PREFIX_MAX),
                 timestamp_header: "t".repeat(PROOF_HEADER_MAX), max_skew_seconds: MAX_SKEW_S };
    expect(JSON.stringify(profile(hmac(full))).length).toBeLessThanOrEqual(1024);
    for (const over of [{ prefix: "p".repeat(PREFIX_MAX + 1) },
                        { version: "v".repeat(VERSION_MAX + 1) },
                        { signature_header: "h".repeat(PROOF_HEADER_MAX + 1) }]) {
      expect(() => profile(hmac(over)), Object.keys(over)[0]).toThrow();
    }
    // A token is the owner's proof secret, as wide as an HMAC's key may be.
    for (const [length, proven] of [[INBOUND_SECRET_MAX, true],
                                    [INBOUND_SECRET_MAX + 1, false]] as const) {
      const value = "t".repeat(length);
      const token = profile({ method: "token", header: "x-t", digest: sha256Hex(value) });
      expect(proves(token, { "x-t": value }, new Uint8Array(0), null, 0)).toBe(proven);
    }
    const create = (secret: string) => () => created({
      kind: "capability", agent: "main", route: `h:${"a".repeat(64)}`, profile: hmac({}), secret });
    expect(create("s".repeat(INBOUND_SECRET_LEAST))).not.toThrow();
    expect(create("s".repeat(INBOUND_SECRET_LEAST - 1)))
      .toThrow(`an inbound proof secret is ${INBOUND_SECRET_LEAST} to ${INBOUND_SECRET_MAX}`);
  });
});

describe("an inbound event at the object's door, as the doors hand it", () => {
  /** A capability URL's binding, as the owner's app makes it (`hooks/create`). */
  async function capability(r: Awaited<ReturnType<typeof rig>>): Promise<string> {
    const made = await r.stub.inboundCreate(r.session(null), {
      kind: "capability", agent: "main", route: `h:${crypto.randomUUID().replace(/-/g, "")
        .repeat(2)}` });
    return made.binding_id;
  }

  /**
   * A shared app's binding, its install written as its install flow will write it: no door
   * makes one before that flow's proof (`INSTALL_PROOF`).
   */
  async function shared(r: Awaited<ReturnType<typeof rig>>): Promise<string> {
    let id = "";
    await inGate(r.stub, (_instance, state) => {
      const inbound = new Inbound({ sql: state.storage.sql,
                                    transactionSync: (f: () => unknown) => f() } as never);
      id = inbound.create({ kind: "shared", agent: "main",
                            route: `i:slack:workspace:${"d".repeat(64)}`, profile: null,
                            secret: null }, Math.floor(Date.now() / 1000)).binding_id;
    });
    return id;
  }

  /** Event `id` with `body` accepted at the object's door for `binding`, at its revision 1. */
  function accept(r: Awaited<ReturnType<typeof rig>>, binding: string, id: string,
                  body = "{\"x\":1}", at = Math.floor(Date.now() / 1000)) {
    return r.stub.inboundAccept({ owner: r.owner, caller: r.owner, origin: null,
                                  control: OPEN_RECORD, inbound: { binding, revision: 1 } },
                                { event_id: id, event_at: at, body: new TextEncoder().encode(body),
                                  headers: {} });
  }

  const inboundMail = (r: Awaited<ReturnType<typeof rig>>) =>
    r.sql("SELECT message_id FROM ledger_messages WHERE client_message_id LIKE 'inb_%'");

  it("takes an inbound event's binding at inboundAccept alone, and no other there",
     async () => {
    const r = await rig();
    const binding = await capability(r);
    const inbound = { owner: r.owner, caller: r.owner, origin: null, control: OPEN_RECORD,
                      inbound: { binding, revision: 1 } };
    expect(await failure(() => r.stub.grantList(inbound)))
      .toMatchObject({ code: "refused", message: INBOUND_ONLY });
    expect(await failure(() => r.stub.inboundAccept(r.bind(null), {
      event_id: "x", event_at: Math.floor(Date.now() / 1000), body: new Uint8Array(1),
      headers: {} }))).toMatchObject({ code: "refused", message: INBOUND_DOOR });
  });

  it("mails the binding's agent the event's bytes verbatim, once: a replay deduped, the same " +
     "id with other bytes a conflict", async () => {
    const r = await rig();
    const binding = await capability(r);
    const bytes = "{\"raw\": \"é exact bytes\"}";
    const at = Math.floor(Date.now() / 1000);
    const first = await accept(r, binding, "evt-1", bytes, at);
    expect(first).toMatchObject({ state: "admitted", deduped: false });
    const { receipt } = first as { receipt: string };
    const [stored] = await r.sql("SELECT body FROM message_bodies WHERE message_id = ?", receipt);
    const envelope = JSON.parse(String(stored!["body"])) as { inbound: { raw_base64: string } };
    expect(Buffer.from(envelope.inbound.raw_base64, "base64").toString("utf8")).toBe(bytes);
    expect(await accept(r, binding, "evt-1", bytes, at))
      .toEqual({ state: "admitted", receipt, deduped: true });
    expect(await inboundMail(r)).toHaveLength(1);
    expect(await accept(r, binding, "evt-1", "{\"other\":true}", at))
      .toEqual({ state: "refused", error: "event_conflict" });
  });

  it("takes an event's id and time as wide as the doors hand them: no width of their own " +
     "(Fact 15), a time in milliseconds too, and only a time JavaScript holds exactly",
     async () => {
    const r = await rig();
    const binding = await capability(r);
    const id = "\u{1F600}".repeat(300);
    expect(await accept(r, binding, id, "{}", Date.now())).toMatchObject({ state: "admitted" });
    for (const at of [1.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
      expect(await failure(() => accept(r, binding, "evt-t", "{}", at)))
        .toMatchObject({ code: "invalid" });
    }
  });

  it("refuses an event at the hot ceiling mailbox_full, whether it clears by itself or is held " +
     "by a full storage, never counting it to the breaker", async () => {
    const r = await rig();
    const binding = await shared(r);
    for (const blocked of [0, ...Array<number>(BREAKER_FAILURES + 1).fill(1)]) {
      await r.sql("UPDATE ledger_usage SET messages = ?, archive_blocked = ?",
                  LEDGER_LIMITS.maxMessages, blocked);
      expect(await accept(r, binding, `evt-c${crypto.randomUUID()}`))
        .toEqual({ state: "refused", error: "mailbox_full" });
    }
    const { notices } = await r.stub.noticeList(r.bind(null));
    expect(notices.map((notice) => notice.type)).not.toContain("inbound");
  });

  it("trips a shared binding's breaker once the agent's mailbox refused it, telling the owner, " +
     "then no-ops until the owner's change re-arms it", async () => {
    const r = await rig();
    const binding = await shared(r);
    expect(await accept(r, binding, "evt-b0")).toMatchObject({ state: "admitted" });
    // Too much mail unread, owner-wide (one ceiling, no mailbox's own).
    await r.sql("UPDATE ledger_usage SET unacked = 1000000");
    for (let i = 1; i <= BREAKER_FAILURES; i++) {
      expect(await accept(r, binding, `evt-b${i}`))
        .toEqual({ state: "refused", error: "mailbox_full" });
    }
    expect(await accept(r, binding, "evt-t"))
      .toEqual({ state: "no_op", error: "breaker_tripped" });
    const { notices } = await r.stub.noticeList(r.bind(null));
    expect(notices.map((notice) => notice.type)).toContain("inbound");
    await r.sql("UPDATE ledger_usage SET unacked = (SELECT COUNT(*) FROM ledger_messages " +
                "WHERE unacked > 0)");
    const set = await r.stub.inboundSet(r.session(null), { binding_id: binding,
                                                           expected_revision: 1, enabled: true });
    expect(set).toMatchObject({ revision: 2 });
    expect(await r.stub.inboundAccept({ owner: r.owner, caller: r.owner, origin: null,
                                        control: OPEN_RECORD, inbound: { binding, revision: 2 } },
                                      { event_id: "evt-a", event_at: Math.floor(Date.now() / 1000),
                                        body: new TextEncoder().encode("{}"), headers: {} }))
      .toMatchObject({ state: "admitted" });
  });
});
