/**
 * The message ledger's core: attribution, idempotency, rooms, reads and receipts, through
 * the object's RPC door with a {@link Binding}. The object is the account, so no test here
 * erases one or opens it twice.
 */
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { BODY_BYTES_MAX } from "../../contract/src/limits";
import { admittedMethods } from "../../contract/src/wake-records";
import { displayName } from "../src/ledger";
import { OWNER } from "../src/authority";
import type { OwnerDO } from "../src/owner-do";
import { MIGRATIONS } from "../src/schema";
import { apiKeyOrigin } from "../../contract/src/binding";
import { migrate } from "../../contract/src/migrate";
import { policyDigest } from "../../contract/src/policy-document";
import { asking, DOT, MCP, MUSE, origin, rig, subscription, dm } from "./ledger-support";
import { failure, ownerObject, starterSeed } from "./support";

describe("the sender is the verified identity", () => {
  it("attributes, chains, times the reply and moves recipient states", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const first = await r.post(null, dm(muse), { body: '{"sender": "owner"}' });
    expect(first).toEqual({ message_id: first.message_id, recipients: [muse], held: false,
                            paused_reason: "" });
    const forged = await failure(() => r.stub.roomPost(r.bind(MUSE), {
      room_id: dm(muse), client_message_id: "x", body: "x", parent_id: null,
      sender: "owner",
    } as never));
    expect([forged.code, forged.message]).toEqual(["invalid", expect.stringMatching(
      /^invalid ledger request: sender is not one of its fields; /)]);
    const [mail] = (await r.read(MUSE)).messages;
    expect([mail!.sender_kind, mail!.sender_id, mail!.chain_depth]).toEqual(["owner", "owner", 0]);
    expect([mail!.body, mail!.integrity]).toEqual(['{"sender": "owner"}', "ok"]);
    const reply = await r.post(MUSE, dm(muse), { body: "hi", cmid: "r1",
                                                     parent: first.message_id });
    expect(reply.recipients).toEqual([OWNER]);
    const [back] = (await r.read()).messages;
    expect([back!.sender_kind, back!.sender_id, back!.chain_depth]).toEqual(["outside", muse, 1]);
    // The owner reads the agent's reply with its time to reply: its own and its parent's
    // times, as the two messages hold them.
    const at = Object.fromEntries((await r.table("ledger_messages"))
      .map((m) => [m["message_id"], m["created_at"] as number]));
    expect(back!.reply_s).toBe(Math.round((at[reply.message_id]! - at[first.message_id]!)
                                          * 1000) / 1000);
    const again = await r.post(null, dm(muse), { cmid: "c2", parent: reply.message_id });
    const states = Object.fromEntries((await r.table("ledger_recipients"))
      .map((row) => [row["message_id"], row["state"]]));
    expect(states).toEqual({ [first.message_id]: "replied", [reply.message_id]: "replied",
                             [again.message_id]: "queued" });
    const messages = await r.table("ledger_messages");
    expect(messages.find((m) => m["message_id"] === again.message_id)!["chain_depth"]).toBe(0);
    expect(new Set(messages.map((m) => m["chain_root"]))).toEqual(new Set([first.message_id]));
    // Each recipient row keeps when its reader read the message, past its reply.
    const read = Object.fromEntries((await r.table("ledger_recipients"))
      .map((row) => [row["message_id"], [row["agent_id"], row["read_at"]]]));
    expect(read[first.message_id]![0]).toBe(muse);
    expect(read[first.message_id]![1]).toBeGreaterThanOrEqual(at[first.message_id]!);
    expect(read[first.message_id]![1]).toBeLessThanOrEqual(at[reply.message_id]!);
    expect(read[reply.message_id]![0]).toBe(OWNER);
    expect(read[reply.message_id]![1]).toBeGreaterThanOrEqual(at[reply.message_id]!);
    expect(read[again.message_id]).toEqual([muse, null]);
  });

  it("returns the original on a resend and refuses another hash as a conflict", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const sent = await r.post(null, dm(muse), { body: "one" });
    expect(await r.post(null, dm(muse), { body: "one" })).toEqual(sent);
    const dot = await r.register(DOT, "Dot");
    for (const [room, body, parent] of [[dm(muse), "two", null], [dm(dot), "one", null],
                                        [dm(muse), "one", sent.message_id]] as const) {
      const refused = await failure(() => r.post(null, room, { body, parent }));
      expect([refused.code, refused.message]).toEqual(["post_conflict", "conflict"]);
    }
    expect(await r.table("ledger_messages")).toHaveLength(1);
    expect((await r.read(MUSE)).messages.map((m) => m.body)).toEqual(["one"]);
    // The same client id from another sender is that sender's own message.
    expect((await r.post(MUSE, dm(muse), { body: "two" })).message_id)
      .not.toBe(sent.message_id);
  });

  it("keeps dm room and parent rules", async () => {
    const r = await rig();
    const [muse, dot] = [await r.register(MUSE), await r.register(DOT, "Dot")];
    const own = await r.post(MUSE, dm(muse), { cmid: "m1" });
    const toDot = await r.post(null, dm(dot), { cmid: "d1" });
    for (const [origin, room, parent, reason] of [
      [MUSE, dm(dot), null, "an outside agent posts only in its own dm room"],
      [null, "general", null, "room is not an enabled agent's dm"],
      [null, "dm:agent_0000000000000000", null, "room is not an enabled agent's dm"],
      [null, dm(muse), toDot.message_id, "parent is not a message to this sender in this room"],
      [MUSE, dm(muse), own.message_id, "parent is not a message to this sender in this room"],
      [MUSE, dm(muse), "msg_missing", "parent is not a message to this sender in this room"],
      // Each half of Muse's identity alone is not Muse.
      [{ client: MUSE.client, family: DOT.family }, dm(muse), null,
        "an outside agent posts only in its own dm room"],
      [{ client: DOT.client, family: MUSE.family }, dm(muse), null,
        "an outside agent posts only in its own dm room"],
    ] as const) {
      const refused = await failure(() => r.post(origin, room, { cmid: "z", parent }));
      expect([refused.code, refused.message]).toEqual(["refused", reason]);
    }
  });

  it("refuses a disabled agent's room, post and read, and re-enables it as itself", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    await r.post(null, dm(muse));
    const disabled = await r.stub.disableAgent(r.session(null),
                                               { agent_id: muse, reason: "owner removed it" });
    expect([disabled.disabled_reason, disabled.revision]).toEqual(["owner removed it", 2]);
    for (const attempt of [() => r.post(null, dm(muse), { cmid: "c2" }),
                           () => r.post(MUSE, dm(muse), { cmid: "m1" }),
                           () => r.read(MUSE)]) {
      expect((await failure(attempt)).code).toBe("refused");
    }
    expect(await r.register(MUSE)).toBe(muse);
    expect((await r.read(MUSE)).messages).toHaveLength(1);
  });

  it("validates fields and keeps a body verbatim", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    for (const [fields, code, reason] of [
      [{ body: "" }, "message_body", `a message body is 1 to ${BODY_BYTES_MAX} bytes`],
      [{ body: "x".repeat(BODY_BYTES_MAX + 1) }, "message_body",
       `a message body is 1 to ${BODY_BYTES_MAX} bytes`],
      [{ body: "a\uD800b" }, "message_body", "a message body is well-formed text"],
      [{ cmid: "" }, "invalid", "client_message_id is 1 to 128 printable characters"],
      [{ cmid: "a\nb" }, "invalid", "client_message_id is 1 to 128 printable characters"],
    ] as const) {
      const refused = await failure(() => r.post(null, dm(muse), fields));
      expect([refused.code, refused.message]).toEqual([code, reason]);
    }
    const body = '  { "b": 1,  "a": "café 🎲" }\n';
    await r.post(null, dm(muse), { body });
    expect((await r.read(MUSE)).messages[0]!.body).toBe(body);
  });
});

describe("a reader sees only its own mail", () => {
  it("withholds and flags a tampered or missing body", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    await r.post(null, dm(muse), { body: "pay the invoice" });
    await r.post(null, dm(muse), { body: "second", cmid: "c2" });
    // Storage changed under the object: its own trigger refuses any update of a body.
    await r.sql("DROP TRIGGER message_bodies_kept");
    await r.sql("UPDATE message_bodies SET body = 'pay the hacker!' WHERE body = 'pay the invoice'");
    await r.sql("DELETE FROM message_bodies WHERE body = 'second'");
    expect((await r.read(MUSE)).messages.map((m) => [m.body, m.integrity]))
      .toEqual([[null, "tampered"], [null, "missing"]]);
  });

  it("isolates readers, keeps a cursor per reader and finds nothing new after an ack",
     async () => {
    const r = await rig();
    const [muse, dot] = [await r.register(MUSE), await r.register(DOT, "Dot")];
    await r.post(null, dm(muse), { body: "for muse" });
    await r.post(null, dm(dot), { body: "for dot", cmid: "c2" });
    const first = await r.read(MUSE);
    expect(first.messages.map((m) => m.body)).toEqual(["for muse"]);
    expect((await r.read(DOT)).messages.map((m) => m.body)).toEqual(["for dot"]);
    expect((await r.read()).messages).toEqual([]);  // the owner was sent nothing
    // Before an ack a reread returns the same message_ids, the dedupe key.
    expect((await r.read(MUSE)).messages.map((m) => m.message_id))
      .toEqual(first.messages.map((m) => m.message_id));
    const through = first.messages.at(-1)!.seq;
    expect((await r.ack(MUSE, through)).through).toBe(through);
    const acked = async () => (await r.table("ledger_readers"))
      .filter((x) => x["through_seq"] === through);
    const [reader] = await acked();
    expect(reader!["acked_at"]).not.toBeNull();
    expect((await r.read(MUSE)).messages).toEqual([]);  // a retried session
    expect((await r.ack(MUSE, 0)).through).toBe(through);  // never moves back
    expect((await r.ack(MUSE, through)).through).toBe(through);  // a retry: a no-op
    const past = await failure(() => r.ack(MUSE, through + 10));
    expect(past.message).toBe("ack is past this reader's mail");
    expect((await r.read(DOT)).messages).toHaveLength(1);  // Muse's cursor is Muse's alone
    // The reader's row holds the ack: only one that moves the cursor moves it.
    expect(await acked()).toEqual([reader]);
  });

  it("holds a message back whole, unread, until a read returns it",
     async () => {
    const r = await rig();
    await r.register(MUSE);
    const room = dm((await r.stub.outsideAgents(r.bind(null))).agents[0]!.agent_id);
    const sent: string[] = [];
    for (const n of [0, 1, 2]) {
      sent.push((await r.post(null, room, { body: String(n).repeat(16000), cmid: `c${n}` }))
        .message_id);
    }
    const page = (budget: number) => r.read(MUSE, 10, { max_bytes: budget, pad_bytes: 200 });
    const unread = async () => [
      new Set((await r.table("ledger_recipients")).filter((x) => x["read_at"] !== null)
        .map((x) => x["message_id"])),
      Object.fromEntries((await r.table("ledger_recipients"))
        .map((x) => [x["message_id"], x["state"]])),
    ] as const;
    const first = await page(20000);  // one 16 kB body fits; a second would cross it
    expect([first.messages.map((m) => m.message_id), first.more]).toEqual([sent.slice(0, 1), true]);
    expect(first.messages[0]!.body).toHaveLength(16000);  // whole, never cut
    let [read, states] = await unread();
    expect(read).toEqual(new Set(sent.slice(0, 1)));
    expect(sent.map((m) => states[m])).toEqual(["read", "queued", "queued"]);
    const tiny = await page(1);  // over budget alone: still one whole message, the same one
    expect(tiny.messages.map((m) => m.message_id)).toEqual(sent.slice(0, 1));
    await r.ack(MUSE, first.messages[0]!.seq);
    const rest = await page(40000);
    expect([rest.messages.map((m) => m.message_id), rest.more]).toEqual([sent.slice(1), false]);
    [read, states] = await unread();
    expect(read).toEqual(new Set(sent));
    expect(new Set(Object.values(states))).toEqual(new Set(["read"]));
    for (const [budget, reason] of [[{ max_bytes: 0 }, "max_bytes is a positive integer"],
                                    [{ pad_bytes: -1 }, "pad_bytes is a non-negative integer"]]) {
      expect((await failure(() => r.read(MUSE, 10, budget as never))).message).toBe(reason);
    }
    for (const limit of [0, 101, 1.5]) {
      expect((await failure(() => r.read(MUSE, limit))).message)
        .toBe(limit === 1.5 ? "invalid ledger request: limit is an integer" : "limit is 1 to 100");
    }
    const forged = await failure(() => r.stub.mailboxRead(r.bind(MUSE),
                                                          { limit: 10, sender: "owner" } as never));
    expect(forged.message).toMatch(/^invalid ledger request: sender is not one of its fields; /);
  });

  it("bounds an ack by the reader's own mail and reveals no count", async () => {
    const r = await rig();
    const [muse, dot] = [await r.register(MUSE), await r.register(DOT, "Dot")];
    await r.post(null, dm(muse), { cmid: "m1" });
    for (const n of [0, 1, 2]) {  // later mail to another reader raises the ledger's seq
      await r.post(null, dm(dot), { cmid: `d${n}` });
    }
    const [seq] = (await r.read(MUSE)).messages.map((m) => m.seq);
    expect(seq).toBe(1);
    for (const through of [2, 4, 10_000]) {
      const refused = await failure(() => r.ack(MUSE, through));
      expect([refused.code, refused.message]).toEqual(["refused", "ack is past this reader's mail"]);
    }
    expect((await r.ack(MUSE, 1)).through).toBe(1);
    expect((await r.read(DOT)).messages[0]!.seq).toBe(2);  // Dot's mail intact
    expect((await failure(() => r.ack(MUSE, -1))).message).toBe("through is a ledger seq");
  });

  it("pages whole bodies under a byte budget and loses none", async () => {
    // test_a_read_pages_whole_bodies_under_the_ceiling_and_loses_none: the door's
    // read_collections ceilings, less its headroom, as the ledger's max_bytes.
    for (const [budget, pages] of [[24576 - 1024, 5], [40000 - 1024, 3], [4096 - 1024, 5]]) {
      const r = await rig();
      const room = dm(await r.register(MUSE));
      const sent: string[] = [];
      for (const n of [0, 1, 2, 3, 4]) {
        sent.push((await r.post(null, room, { body: String(n).repeat(16000), cmid: `c${n}` }))
          .message_id);
      }
      const seen: string[] = [];
      let [cursor, count] = [0, 0];
      for (;;) {
        if (cursor) {
          await r.ack(MUSE, cursor);
        }
        const page = await r.read(MUSE, 10, { max_bytes: budget! });
        if (!page.messages.length) {
          break;
        }
        count++;
        const size = new TextEncoder().encode(JSON.stringify(page.messages)).byteLength;
        expect(page.messages.length === 1 || size <= budget!).toBe(true);
        expect(page.messages.every((m) => m.body!.length === 16000)).toBe(true);
        expect(page.more).toBe(seen.length + page.messages.length < sent.length);
        seen.push(...page.messages.map((m) => m.message_id));
        cursor = page.messages.at(-1)!.seq;
      }
      expect([seen, count]).toEqual([sent, pages]);
    }
  });
});

describe("outside agents register from a verified identity", () => {
  it("is one agent per outside identity: filing again re-registers it", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    await r.post(null, dm(muse));
    expect(await r.register(MUSE, "Muse Two")).toBe(muse);
    expect((await r.stub.outsideAgents(r.bind(null))).agents
      .map((a) => [a.agent_id, a.display_name, a.revision]))
      .toEqual([[muse, "Muse Two", 2]]);
    expect((await r.read(MUSE)).messages).toHaveLength(1);  // not locked out
    await r.stub.disableAgent(r.session(null), { agent_id: muse, reason: "paused" });
    const again = await r.registered(MUSE, "Muse", "pull");
    // One revision on from the disable's.
    expect([again.agent_id, again.disabled_reason, again.revision]).toEqual([muse, null, 4]);
  });

  it("needs the owner's live session and a verified source", async () => {
    const r = await rig();
    const request = { display_name: "Muse",
                      delivery_method: "pull" };
    for (const [binding, name, reason] of [
      [r.bind(MUSE, { source: MCP }), "refused", "interactive owner session required"],
      [r.bind(MUSE, { source: MCP, session: "x".repeat(43) }), "refused",
        "an outside client's call never carries the owner's session"],
      [r.bind(MUSE, { source: MCP, session: r.cookie }), "refused",
        "an outside client's call never carries the owner's session"],
      // The owner itself registers only by applying a held card.
      [r.bind(null, { source: MCP, session: r.cookie }), "invalid",
        expect.stringMatching(/^invalid ledger request: card_id is required; /)],
      [{ ...r.bind(MUSE, { session: r.cookie }), source: undefined } as never, "invalid",
        "invalid account binding"],
      [r.bind(MUSE, { session: r.cookie, source: { kind: "oauth", ref: "x" } as never }),
        "invalid", "invalid account binding"],
    ] as const) {
      const refused = await failure(() => r.stub.registerAgent(binding, request as never));
      expect([refused.code, refused.message]).toEqual([name, reason]);
    }
    const disable = await failure(() => r.stub.disableAgent(r.bind(null),
                                                            { agent_id: "x", reason: "y" }));
    expect(disable.message).toBe("interactive owner session required");
    const missing = await failure(() => r.stub.disableAgent(r.session(null),
                                                            { agent_id: "agent_x", reason: "y" }));
    expect([missing.code, missing.message]).toEqual(["refused", "agent not found"]);
    expect(await r.table("outside_agents")).toEqual([]);
  });

  it("takes an API-key agent's identity from its key's own card, for every delivery",
     async () => {
    const r = await rig();
    const key = "0123456789abcdef";
    const { origin, source } = await r.keyed(key);
    const request = { display_name: "Night Agent",
                      delivery_method: "pull" };
    for (const other of [MUSE, apiKeyOrigin("fedcba9876543210")]) {
      const refused = await failure(() => r.stub.registerPropose(r.bind(other, { source }),
                                                                 request));
      expect([refused.code, refused.message])
        .toEqual(["refused", "the origin is not this API key's"]);
    }
    const badKey = await failure(() => r.stub.registerPropose(
      r.bind(origin, { source: { kind: "api_key", ref: "not-a-key" } }), request));
    expect([badKey.code, badKey.message]).toEqual(["invalid", "invalid account binding"]);
    const applied = async (delivery_method: string) => {
      const { card_id, digest } = await r.stub.registerPropose(r.bind(origin, { source }),
                                                               { ...request, delivery_method });
      return r.stub.registerAgent(r.session(null), { card_id, digest });
    };
    const agent = await applied("pull");
    expect([agent.source, agent.source_ref, agent.delivery_method, agent.outside_client])
      .toEqual(["api_key", key, "pull", origin.client]);
    // Filing again is how it changes its delivery: a kind whose doorbell the owner hands over
    // (a Grok Bot), and one its client subscribes over `/mcp`, where a key serves as a token
    // does. The same agent each time, one revision on.
    for (const [delivery_method, revision] of [["webhook", 2], ["mcp_event", 3]] as const) {
      expect(await applied(delivery_method)).toMatchObject({ agent_id: agent.agent_id,
                                                              delivery_method, revision });
    }
  });

  it("admits the delivery a wake-kind record names, with its defaults and bounds",
     async () => {
    const r = await rig();
    for (const method of ["a2a", "carrier pigeon"]) {
      const refused = await failure(() => r.register(MUSE, "Muse", method));
      expect([refused.code, refused.message]).toEqual(
        ["invalid", `delivery_method is one of ${admittedMethods().join(", ")}`]);
    }
    const agent = await r.registered(MUSE, "Muse", "mcp_event");
    // The owner's own settings, off by default: no hourly cap, no batch window.
    expect([agent.max_wakes_per_hour, agent.batch_window_s, agent.revision]).toEqual([null, 0, 1]);
    const limits = async (extra: object) => (await r.stub.policyWakeLimits(r.session(null), {
      agent_id: agent.agent_id, max_wakes_per_hour: 12, batch_window_s: 60,
      expected_generation: (await r.stub.policyRead(r.bind(null))).generation, ...extra })).agent;
    for (const [extra, reason] of [
      [{ max_wakes_per_hour: 0 }, "max_wakes_per_hour is a whole number from 1, or null for none"],
      [{ max_wakes_per_hour: 1.5 },
       "invalid policy request: max_wakes_per_hour is an integer or null"],
      [{ batch_window_s: -1 }, "batch_window_s is a whole number of seconds from 0"],
      [{ batch_window_s: 1.5 }, "invalid policy request: batch_window_s is an integer"],
      [{ agent_id: "agent_x" }, "agent not found"],
    ] as const) {
      expect((await failure(() => limits(extra))).message).toBe(reason);
    }
    const tuned = await limits({ max_wakes_per_hour: 2, batch_window_s: 0 });
    expect([tuned.max_wakes_per_hour, tuned.batch_window_s, tuned.revision]).toEqual([2, 0, 2]);
    // A re-registration keeps the owner's policy; it cannot carry its own.
    const again = await r.registered(MUSE, "Muse", "mcp_event");
    expect([again.max_wakes_per_hour, again.batch_window_s, again.revision]).toEqual([2, 0, 3]);
    const uncapped = await limits({ max_wakes_per_hour: null, batch_window_s: 7200 });
    expect([uncapped.max_wakes_per_hour, uncapped.batch_window_s]).toEqual([null, 7200]);
    const carried = await failure(() => r.stub.registerPropose(r.bind(MUSE), {
      display_name: "Muse", delivery_method: "mcp_event", max_wakes_per_hour: 60 } as never));
    expect(carried.message)
      .toMatch(/^invalid ledger request: max_wakes_per_hour is not one of its fields; /);
  });

  it("lets the owner disable any agent; an outside caller never reaches the door",
     async () => {
    const r = await rig();
    const [muse, dot] = [await r.register(MUSE), await r.register(DOT, "Dot")];
    for (const [binding, reason] of [
      [r.session(MUSE), "an outside client's call never carries the owner's session"],
      [r.bind(MUSE), "only the owner may turn off its agents"],
    ] as const) {
      const refused = await failure(() => r.stub.disableAgent(binding,
                                                              { agent_id: muse, reason: "x" }));
      expect([refused.code, refused.message]).toEqual(["refused", reason]);
    }
    expect((await r.stub.disableAgent(r.session(null), { agent_id: dot, reason: "owner" }))
      .disabled_reason).toBe("owner");
  });

  it("refuses an outside client's call carrying the owner's session at every door",
     async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const outside = r.session(DOT);
    const request = { display_name: "Dot", delivery_method: "pull" };
    for (const call of [
      () => r.stub.outsideAgents(outside),
      () => r.stub.registerPropose(outside, request),
      () => r.stub.registerProposals(outside),
      () => r.stub.registerDecline(outside, { card_id: "card_" + "0".repeat(32),
                                              digest: "0".repeat(64) }),
      () => r.stub.grantForget(outside, { client: DOT.client }),
      () => r.stub.roomPost(outside, { room_id: dm(muse), client_message_id: "c",
                                       body: "x", parent_id: null }),
      () => r.stub.mailboxRead(outside, { limit: 1 }),
      () => r.stub.mailboxAck(outside, { through: 0 }),
      () => r.stub.wakeSubscribe(outside, subscription()),
      () => r.stub.disableAgent(outside, { agent_id: muse, reason: "x" }),
      () => r.stub.deleteAgent(outside, { agent_id: muse }),
      () => r.stub.policyRead(outside),
      () => r.stub.policyPropose(outside, { change: {} }),
      () => r.stub.policyWrite(outside, { expected_generation: 1, policy: {} as never }),
      () => r.stub.grantList(outside),
      () => r.stub.sessionExtend(outside),
      () => r.stub.collectionPull(outside, { collection: "board", limit: 1 }),
    ]) {
      const refused = await failure(call);
      expect([refused.code, refused.message])
        .toEqual(["refused", "an outside client's call never carries the owner's session"]);
    }
    // Refused before any grant is recorded, and before any receipt.
    expect((await r.stub.grantList(r.bind(null))).clients.map((c) => c.client))
      .toEqual([MUSE.client]);
    expect(await r.table("policy_receipts")).toEqual([]);
    // At the registration's door too, an app's or an API key's: each files its own card.
    const { origin, source } = await r.keyed("0123456789abcdef");
    for (const pair of [outside, r.session(origin, source)]) {
      expect((await failure(() => r.stub.registerAgent(pair, request as never))).message)
        .toBe("an outside client's call never carries the owner's session");
    }
    expect(await r.table("outside_agents")).toHaveLength(1);
  });

  it("lets only the owner, in its session, set wake limits or delete an agent", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const policy = { agent_id: muse, max_wakes_per_hour: 30, batch_window_s: 0,
                     expected_generation: 1 };
    for (const [binding, reason, deleting] of [
      [r.session(MUSE), "an outside client's call never carries the owner's session", null],
      [r.bind(null), "interactive owner session required", null],
      [r.bind(MUSE), "only the owner may change its agents' policy",
       "only the owner may delete its agents"],
    ] as const) {
      expect((await failure(() => r.stub.policyWakeLimits(binding, policy))).message)
        .toBe(reason);
      expect((await failure(() => r.stub.deleteAgent(binding, { agent_id: muse }))).message)
        .toBe(deleting ?? reason);
    }
    const [agent] = (await r.stub.outsideAgents(r.bind(null))).agents;
    expect([agent!.max_wakes_per_hour, agent!.revision]).toEqual([null, 1]);
  });

  it("keeps a display name to letters, digits, spaces, dots and dashes, and no secret",
     () => {
    expect(displayName("  Night <Agent>! v1.2-b ")).toBe("Night Agent v1.2-b");
    expect(displayName("Café_Muse")).toBe("Café_Muse");
    for (const secret of ["Bearer abc", "sk-live", "ta_key_x", "https://x", "token=1", "eyJhbG"]) {
      expect(displayName(secret)).toBe("");
    }
    expect(displayName("x".repeat(81))).toBe("");
    expect(displayName(7)).toBe("");
  });
});

describe("the ledger's binding", () => {
  it("answers only the object's owner's own accounts, with a well-formed origin", async () => {
    const r = await rig();
    const visitor = await failure(() => r.stub.outsideAgents({ owner: r.owner, caller: "bob",
                                                               origin: null }));
    expect([visitor.code, visitor.message])
      .toEqual(["refused", "the account answers its owner's own callers only"]);
    for (const origin of [{ client: "a", family: "b" }, { client: "a".repeat(64) },
                          { ...MUSE, extra: "x" }, "owner"]) {
      const refused = await failure(() => r.stub.outsideAgents(r.bind(origin as never)));
      expect([refused.code, refused.message]).toEqual(["invalid", "invalid account binding"]);
    }
    const bare = await failure(() => r.stub.outsideAgents({ owner: r.owner, caller: r.owner } as never));
    expect(bare.message).toBe("invalid account binding");
    expect((await r.stub.outsideAgents(r.bind(MUSE))).agents).toEqual([]);
  });

  it("lists every agent to the owner, and an outside caller only its own", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const dot = await r.register(DOT, "Dot");
    const ids = async (from: typeof MUSE | null) =>
      new Set((await r.stub.outsideAgents(r.bind(from))).agents.map((a) => a.agent_id));
    expect(await ids(null)).toEqual(new Set([muse, dot]));
    expect(await ids(MUSE)).toEqual(new Set([muse]));
    expect(await ids(DOT)).toEqual(new Set([dot]));
    expect(await ids({ client: MUSE.client, family: DOT.family })).toEqual(new Set());
  });

  it("migrates the ledger tables with zeroed counters", async () => {
    const r = await rig();
    await r.stub.outsideAgents(r.bind(null));
    const tables = (await r.sql("SELECT name FROM sqlite_master WHERE type = 'table'"))
      .map((t) => t["name"]);
    for (const table of ["outside_agents", "ledger_messages", "ledger_recipients",
                         "ledger_readers", "ledger_wakes", "wake_callbacks",
                         "message_bodies", "ledger_usage"]) {
      expect(tables).toContain(table);
    }
    expect(tables).not.toContain("ledger_receipts");
    // The owner's own agents its seed defines are its only identities yet.
    const seeded = starterSeed().agents.length;
    expect(await r.table("ledger_usage")).toEqual([
      { only: 1, agents: seeded, enabled_agents: seeded, messages: 0, settled_wakes: 0, unacked: 0,
        acked_bytes: 0, last_seq: 0, archive_blocked: 0, archive_fails: 0,
        archive_error: null }]);
  });

  it("moves each receipt's fact onto its recipient row as it deletes the receipts", async () => {
    const receipts = MIGRATIONS.findIndex((each) => each.includes("DROP TABLE ledger_receipts"));
    const moved = await runInDurableObject((await ownerObject()).stub, (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      // Back to an object of the migrations before it, the owner's tables gone first.
      for (const { name } of sql.exec<{ name: string }>("SELECT name FROM sqlite_master " +
          "WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' " +
          "AND name NOT GLOB 'cf_*'").toArray()) {
        sql.exec(`DROP TABLE "${name}"`);
      }
      migrate(state.storage, MIGRATIONS.slice(0, receipts));
      // Three messages to Muse: read twice, failed, and neither; a wake's failure beside them.
      // The last two reply to the first: one's receipt went, so its time is its parent's.
      for (const [seq, held] of [[1, "replied"], [2, "failed"], [3, "queued"]] as const) {
        sql.exec("INSERT INTO ledger_messages (seq, message_id, command_center_id, room_id, " +
                   "sender_kind, sender_id, client_message_id, body_sha256, parent_id, " +
                   "chain_root, chain_depth, created_at, body_bytes, line_bytes) VALUES (?, ?, " +
                   "'', 'dm:m', 'owner', 'owner', ?, ?, ?, 'm1', 0, ?, 1, 1)", seq, `m${seq}`,
                 `c${seq}`, "0".repeat(64), seq === 1 ? null : "m1", seq);
        sql.exec("INSERT INTO ledger_recipients (message_id, agent_id, seq, state, " +
                   "changed_at) VALUES (?, 'muse', ?, ?, 1)", `m${seq}`, seq, held);
      }
      for (const [kind, ref, at, detail] of [
        ["read", "m1", 5, "{}"], ["read", "m1", 3, "{}"], ["read", "m1", 4, "{}"],
        ["failed", "m2", 6, '{"reason":"sender_gone"}'], ["failed", "w1", 7, '{"reason":"x"}'],
        ["ack", "1", 8, "{}"], ["reply", "m3", 9, '{"parent_id":"m1","reply_s":2.5}']] as const) {
        sql.exec("INSERT INTO ledger_receipts (agent_id, kind, ref, at, detail_json) VALUES " +
                   "('muse', ?, ?, ?, ?)", kind, ref, at, detail);
      }
      migrate(state.storage, MIGRATIONS);
      return {
        rows: sql.exec("SELECT message_id, read_at, failed_reason FROM ledger_recipients " +
                       "ORDER BY seq").toArray(),
        replies: sql.exec("SELECT reply_s FROM ledger_messages ORDER BY seq").toArray()
          .map((m) => m["reply_s"]),
        receipts: sql.exec("SELECT name FROM sqlite_master WHERE tbl_name = 'ledger_receipts' " +
                           "OR name GLOB 'ledger_receipts*'").toArray(),
      };
    });
    expect(moved.rows).toEqual([
      { message_id: "m1", read_at: 3, failed_reason: null },
      { message_id: "m2", read_at: null, failed_reason: "sender_gone" },
      { message_id: "m3", read_at: null, failed_reason: null }]);
    expect(moved.replies).toEqual([null, 1, 2.5]);
    expect(moved.receipts).toEqual([]);
  });

  it("drops the place: an identity's other rows, the cards and their Home notices, and " +
     "triples to pairs (migration 44)", async () => {
    const dropped = MIGRATIONS.findIndex((each) =>
      each.some((line) => line.startsWith("CREATE TABLE outside_agents_gone ")));
    expect(dropped).toBe(43);
    const [client, other, family] = ["a".repeat(64), "c".repeat(64), "b".repeat(64)];
    const after = await runInDurableObject((await ownerObject()).stub,
                                           (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      for (const { name } of sql.exec<{ name: string }>("SELECT name FROM sqlite_master " +
          "WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' " +
          "AND name NOT GLOB 'cf_*'").toArray()) {
        sql.exec(`DROP TABLE "${name}"`);
      }
      migrate(state.storage, MIGRATIONS.slice(0, dropped));
      sql.exec("INSERT INTO outside_clients (client, source, mode, scopes, generation, name, " +
                 "first_seen, last_seen, owner_set) VALUES (?, 'mcp', 'scoped', ?, 1, 'x', " +
                 "1, 1, 1)", client, JSON.stringify([
        { universe: "u1", agent: "main", capability: "converse" },
        { universe: "u2", agent: "main", capability: "converse" },
        { universe: "u1", agent: "main", capability: "read_graph" }]));
      sql.exec("INSERT INTO outside_clients (client, source, mode, scopes, generation, name, " +
                 "first_seen, last_seen) VALUES (?, 'mcp', 'full', '[]', 1, '', 1, 1)", other);
      // One identity registered in two places: the enabled row is kept.
      for (const [id, center, from, disabled, at] of [
        ["agent_old", "main", client, "off", 1], ["agent_new", "u1", client, null, 2],
        ["agent_other", "main", other, null, 3]] as const) {
        sql.exec("INSERT INTO outside_agents (agent_id, command_center_id, outside_client, " +
                   "outside_family, source, source_ref, display_name, delivery_method, " +
                   "recipe_id, revision, disabled_reason, created_at) VALUES (?, ?, ?, ?, " +
                   "'mcp', 'r', 'n', 'pull', NULL, 1, ?, ?)", id, center, from, family,
                 disabled, at);
      }
      for (const [seq, to] of [[1, "agent_old"], [2, "agent_new"]] as const) {
        sql.exec("INSERT INTO ledger_messages (seq, message_id, command_center_id, room_id, " +
                   "sender_kind, sender_id, client_message_id, body_sha256, parent_id, " +
                   "chain_root, chain_depth, created_at, body_bytes, line_bytes) VALUES (?, ?, " +
                   "'u1', ?, 'owner', 'owner', ?, ?, NULL, ?, 0, 1, 1, 1)", seq, `m${seq}`,
                 `dm:${to}`, `c${seq}`, "0".repeat(64), `m${seq}`);
        sql.exec("INSERT INTO ledger_recipients (message_id, agent_id, seq, state, " +
                   "changed_at) VALUES (?, ?, ?, 'queued', 1)", `m${seq}`, to, seq);
      }
      sql.exec("INSERT INTO agent_cards (card_id, client, family, source_ref, generation, " +
                 "request, digest, filed_at) VALUES (?, ?, ?, 'r', 1, '{}', 'd', 1)",
               "card_" + "0".repeat(32), other, family);
      // The card's notice on Home, its approve gone with it; another kind stays.
      for (const [at, type] of [[1, "agent_registration"], [2, "held_request_evicted"]]) {
        sql.exec("INSERT INTO owner_notices (at, type, detail) VALUES (?, ?, 'x')", at, type);
      }
      migrate(state.storage, MIGRATIONS);
      return {
        agents: sql.exec("SELECT agent_id FROM outside_agents ORDER BY agent_id").toArray(),
        clients: sql.exec("SELECT client, agents, scopes FROM outside_clients ORDER BY client")
          .toArray(),
        mail: sql.exec("SELECT message_id, agent_id FROM ledger_recipients").toArray(),
        messages: sql.exec("SELECT message_id FROM ledger_messages").toArray(),
        cards: sql.exec("SELECT card_id FROM agent_cards").toArray(),
        notices: sql.exec("SELECT type FROM owner_notices").toArray(),
        // The registry's unique key is its identity's index: no second beside it.
        indexes: sql.exec("SELECT name FROM sqlite_master WHERE type = 'index' AND " +
                          "tbl_name = 'outside_agents' ORDER BY name").toArray(),
        placed: sql.exec("SELECT name FROM sqlite_master WHERE sql LIKE '%command_center%' " +
                         "OR sql LIKE '%recipe_id%' OR sql LIKE '%a2a%'").toArray(),
      };
    });
    expect(after.agents).toEqual([{ agent_id: "agent_new" }, { agent_id: "agent_other" }]);
    // The pairs, their old capability named anew by migration 45.
    expect(after.clients).toEqual([
      { client, agents: 1, scopes: JSON.stringify([{ agent: "main", capability: "converse" },
                                                   { agent: "main",
                                                     capability: "read_collections" }]) },
      { client: other, agents: 1, scopes: "[]" }]);
    expect(after.mail).toEqual([{ message_id: "m2", agent_id: "agent_new" }]);
    expect(after.messages).toEqual([{ message_id: "m2" }]);
    expect(after.cards).toEqual([]);
    expect(after.notices).toEqual([{ type: "held_request_evicted" }]);
    expect(after.indexes).toEqual([{ name: "outside_ringing" },
                                   { name: "sqlite_autoindex_outside_agents_1" },
                                   { name: "sqlite_autoindex_outside_agents_2" }]);
    expect(after.placed).toEqual([]);
  });

  it("makes each hot room's rows under its old id, and a pending purge its rooms with the " +
     "owner and the owner's own agents (migration 19)", async () => {
    const rooms = MIGRATIONS.findIndex((each) =>
      each.some((line) => line.startsWith("CREATE TABLE rooms ")));
    expect(rooms).toBe(18);
    const made = await runInDurableObject((await ownerObject()).stub,
                                          (_instance: OwnerDO, state) => {
      const sql = state.storage.sql;
      for (const { name } of sql.exec<{ name: string }>("SELECT name FROM sqlite_master " +
          "WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' " +
          "AND name NOT GLOB 'cf_*'").toArray()) {
        sql.exec(`DROP TABLE "${name}"`);
      }
      migrate(state.storage, MIGRATIONS.slice(0, rooms));
      const [outside, own] = ["agent_0123456789abcdef", "ta_0123456789abcdef"];
      for (const [seq, room] of [[1, `dm:${own}`], [2, `dm:${outside}`],
                                 [3, `dm:${outside}+${own}`], [4, `dm:${own}`]] as const) {
        sql.exec("INSERT INTO ledger_messages (seq, message_id, command_center_id, room_id, " +
                   "sender_kind, sender_id, client_message_id, body_sha256, parent_id, " +
                   "chain_root, chain_depth, created_at, body_bytes, line_bytes) VALUES (?, ?, " +
                   "'', ?, 'owner', 'owner', ?, ?, null, ?, 0, ?, 1, 1)", seq, `m${seq}`, room,
                 `c${seq}`, "0".repeat(64), `m${seq}`, seq);
      }
      sql.exec("INSERT INTO native_agents (agent_id, agent, created_at) VALUES (?, 'main', 1)",
               own);
      sql.exec("INSERT INTO archive_purges (agent_id, at) VALUES ('agent_ffffffffffffffff', 1)");
      migrate(state.storage, MIGRATIONS);
      return {
        rooms: sql.exec("SELECT room_id, members_key, created_at FROM rooms ORDER BY room_id")
          .toArray(),
        members: sql.exec("SELECT room_id, member_id FROM room_members " +
                          "ORDER BY room_id, member_id").toArray(),
        purges: sql.exec("SELECT room_id FROM archive_purges ORDER BY room_id").toArray(),
      };
    });
    const [outside, own] = ["agent_0123456789abcdef", "ta_0123456789abcdef"];
    expect(made.rooms).toEqual([
      { room_id: `dm:${outside}`, members_key: `${outside}+owner`, created_at: 2 },
      { room_id: `dm:${outside}+${own}`, members_key: `${outside}+${own}`, created_at: 3 },
      { room_id: `dm:${own}`, members_key: `owner+${own}`, created_at: 1 }]);
    expect(made.members).toEqual([
      { room_id: `dm:${outside}`, member_id: outside },
      { room_id: `dm:${outside}`, member_id: "owner" },
      { room_id: `dm:${outside}+${own}`, member_id: outside },
      { room_id: `dm:${outside}+${own}`, member_id: own },
      { room_id: `dm:${own}`, member_id: "owner" },
      { room_id: `dm:${own}`, member_id: own }]);
    expect(made.purges).toEqual([{ room_id: "dm:agent_ffffffffffffffff" },
                                 { room_id: `dm:agent_ffffffffffffffff+${own}` }]);
  });
});

describe("a refused widening's receipt", () => {
  it("is left for each refused register, disable or delete, and never holds the cookie",
     async () => {
    const r = await rig();
    const muse = await r.register(MUSE);
    const request = { display_name: "Dot",
                      delivery_method: "pull" };
    for (const call of [
      () => r.stub.registerAgent(r.bind(DOT), request as never),  // no session
      async () => {  // a held card, applied by a digest it was not shown with
        const { card_id } = await r.stub.registerPropose(r.bind(DOT), request);
        return r.stub.registerAgent(r.session(null), { card_id, digest: "0".repeat(64) });
      },
      () => r.stub.disableAgent(r.bind(DOT), { agent_id: muse, reason: "x" }),
      () => r.stub.deleteAgent(r.bind(MUSE), { agent_id: muse }),
      () => r.stub.deleteAgent(r.session(null), { agent_id: "agent_x" }),
      () => r.stub.deleteAgent(r.session(null), { agent_id: muse, extra: 1 } as never),
    ]) {
      await failure(call);
    }
    // A call that never reached the account (another caller, a malformed origin) is no
    // owner's widening, and leaves nothing.
    await failure(() => r.stub.registerAgent({ owner: r.owner, caller: "bob", origin: DOT,
                                               source: MCP, session: r.cookie }, request as never));
    await failure(() => r.stub.disableAgent(r.bind({ client: "a" } as never,
                                                   { session: r.cookie }),
                                            { agent_id: muse, reason: "x" }));
    await failure(() => r.stub.disableAgent(r.session(DOT), { agent_id: muse, reason: "x" }));
    const refusals = (await r.table("policy_receipts"))
      .filter((row) => row["kind"] === "refusal");
    expect(refusals).toHaveLength(6);
    expect(refusals.map((row) => [row["rule"], row["decision"], row["outcome"],
                                  row["session_id"]]))
      .toEqual(Array(6).fill(["interactive_owner_session", "deny", "refused", null]));
    expect(refusals[0]!["request_digest"]).toBe(policyDigest({
      action: "OUTSIDE_AGENTS.register", request: { request, origin: DOT } }));
    expect(refusals[3]!["request_digest"]).toBe(policyDigest({
      action: "OUTSIDE_AGENTS.delete", request: { request: { agent_id: muse },
                                                  origin: MUSE } }));
    expect(JSON.stringify(refusals)).not.toContain(r.cookie);
    expect((await r.stub.outsideAgents(r.bind(null))).agents.map((a) => a.agent_id))
      .toEqual([muse]);
  });

  it("is kept even when the refused change wrote first and rolled back", async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse", "mcp_event");
    const stale = await failure(() => r.stub.policyWakeLimits(r.session(null), {
      agent_id: muse, max_wakes_per_hour: 1, batch_window_s: 0, expected_generation: 7 }));
    expect(stale.message).toBe("policy generation changed");
    const [agent] = (await r.stub.outsideAgents(r.bind(null))).agents;
    expect([agent!.max_wakes_per_hour, agent!.revision]).toEqual([null, 1]);
    expect((await r.table("policy_receipts")).map((row) => row["kind"])).toEqual(["refusal"]);
  });
});

describe("the policy store's counters", () => {
  it("equal a recount of their rows after any sequence", async () => {
    const r = await rig();
    const muse = await r.register(MUSE);  // a row its agent holds
    const fresh = await r.stub.sessionOpen(r.bind(null, {
      authenticated_at: Math.floor(Date.now() / 1000) }));
    await r.stub.sessionClose(r.bind(null, { session: r.cookie }));
    await r.stub.outsideAgents(r.bind(DOT));
    await r.stub.outsideAgents(r.bind(origin(7)));  // a free row
    await r.stub.grantRevoke(r.bind(null), { client: DOT.client });  // a row the owner set
    await r.stub.policyPropose(r.bind(MUSE), { change: asking(), request_id: "a" });
    await r.stub.policyPropose(r.bind(MUSE), { change: asking(3), request_id: "c" });
    await r.stub.policyPropose(r.bind(null), { change: asking(2), request_id: "b" });
    await r.stub.policyPropose(r.bind(null), { change: asking() });
    await failure(() => r.stub.policyWrite(r.bind(null), { expected_generation: 1,
                                                          policy: {} as never }));
    await r.sql("UPDATE policy_proposals SET applied_at = 5 WHERE request_id = 'a'");
    const recount = async () => {
      const [usage] = await r.sql(
        "SELECT sessions, owner_clients, free_clients, pending_proposals, applied_proposals, " +
          "owner_receipts, agent_receipts, refusal_receipts, (SELECT json_group_object(" +
          "proposer, pending) FROM (SELECT * FROM proposal_shares ORDER BY proposer)) AS shares, " +
          "(SELECT json_group_object(client, agents) FROM (SELECT * FROM outside_clients " +
          "ORDER BY client)) AS held FROM policy_usage");
      const [actual] = await r.sql(
        "SELECT (SELECT COUNT(*) FROM owner_sessions) AS sessions, " +
          "(SELECT COUNT(*) FROM outside_clients WHERE owner_set = 1) AS owner_clients, " +
          "(SELECT COUNT(*) FROM outside_clients WHERE owner_set = 0 AND agents = 0) " +
          "AS free_clients, " +
          "(SELECT COUNT(*) FROM policy_proposals WHERE applied_at IS NULL) " +
          "AS pending_proposals, " +
          "(SELECT COUNT(*) FROM policy_proposals WHERE applied_at IS NOT NULL) " +
          "AS applied_proposals, " +
          "(SELECT COUNT(*) FROM policy_receipts WHERE bucket = 'owner') AS owner_receipts, " +
          "(SELECT COUNT(*) FROM policy_receipts WHERE bucket = 'agent') AS agent_receipts, " +
          "(SELECT COUNT(*) FROM policy_receipts WHERE bucket = 'refusal') AS refusal_receipts, " +
          "(SELECT json_group_object(proposer, n) FROM (SELECT proposer, COUNT(*) AS n " +
          "FROM policy_proposals WHERE applied_at IS NULL GROUP BY proposer " +
          "ORDER BY proposer)) AS shares, " +
          "(SELECT json_group_object(c.client, (SELECT COUNT(*) FROM outside_agents a " +
          "WHERE a.outside_client = c.client)) FROM (SELECT * FROM outside_clients " +
          "ORDER BY client) c) AS held");
      return [usage, actual];
    };
    const [usage, actual] = await recount();
    expect(usage).toEqual(actual);
    expect(usage).toMatchObject({ sessions: 1, owner_clients: 1, free_clients: 1,
                                  pending_proposals: 3, applied_proposals: 1,
                                  owner_receipts: 1, agent_receipts: 4, refusal_receipts: 1 });
    expect(JSON.parse(usage!["shares"] as string)).toEqual({ owner: 2, [MUSE.client]: 1 });
    await r.stub.deleteAgent(r.bind(null, { session: fresh.session }), { agent_id: muse });
    await r.sql("DELETE FROM policy_proposals");
    const [after, recounted] = await recount();
    expect(after).toEqual(recounted);
    expect(after).toMatchObject({ free_clients: 2, pending_proposals: 0, applied_proposals: 0,
                                  shares: "{}" });
  });
});

describe("a registration's identity", () => {
  it("never moves to another client or id, so its client's agent count holds",
     async () => {
    const r = await rig();
    const muse = await r.register(MUSE, "Muse");
    for (const change of [`outside_client = '${DOT.client}'`, "agent_id = 'agent_moved'"]) {
      expect((await failure(() => r.sql(`UPDATE outside_agents SET ${change} ` +
                                         "WHERE agent_id = ?", muse))).message)
        .toMatch(/a registration never changes its id or client/);
    }
    expect(await r.sql("SELECT client, agents FROM outside_clients WHERE client = ?",
                       MUSE.client)).toEqual([{ client: MUSE.client, agents: 1 }]);
    expect(await r.sql("SELECT outside_client AS client, COUNT(*) AS n FROM outside_agents " +
                       "GROUP BY outside_client")).toEqual([{ client: MUSE.client, n: 1 }]);
    // Its other fields still change.
    await r.sql("UPDATE outside_agents SET display_name = 'Renamed' WHERE agent_id = ?", muse);
  });
});
