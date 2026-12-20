/**
 * The outbox (`src/outbox.ts`; ADR-032 d2, `package-directory-2.md`), as the postmaster meets
 * it: an act's message posted to it, the ring naming this owner alone, the message read and
 * answered under the postmaster's own binding, the act taking its first answer, or its
 * refusal, unchanged, once; each message handed to one read while its lease holds, then to the
 * next, so a ring retried for a lost answer back carries it again, and none whose act is gone;
 * and its doors taking the postmaster alone. The test is the postmaster here: the postmaster's
 * own suite carries one through the queue, and holds its retry's delay to the lease.
 */
import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { until } from "../../ci/workerd";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import { MAX_LIST } from "../../contract/src/limits";
import { CARRY_LEASE_MS } from "../../contract/src/postmaster";
import { QUEUES } from "../../contract/src/queue-names";
import { POST_WAIT_MS } from "../src/outbox";
import { rig, type Rig } from "./ledger-support";
import { failure } from "./support";

const DIRECTORY = { packages: [{ package: "main", description: "The default agent." }],
                    refused: [] };

/** The postmaster's binding for `r`'s owner, as only the postmaster builds it. */
const postmaster = (r: Rig): Binding =>
  ({ owner: r.owner, caller: PLATFORM_CALLER, origin: null, postmaster: true }) as Binding;

/** The messages `r`'s outbox holds, as the postmaster reads them. */
const waiting = async (r: Rig) => (await r.stub.outboxRead(postmaster(r))).messages as
  { id: string; recipient: string; door: string; request: object | null }[];

/** The rows `r`'s outbox holds, whatever a read handed out. */
const rows = async (r: Rig) => (await r.sql("SELECT COUNT(*) AS n FROM outbox"))[0]!["n"];

/**
 * `r`'s listing of `publisher`'s packages, begun, and its one message, as the read that
 * found it posted handed it out.
 */
async function listing(r: Rig, publisher: string) {
  const listed = r.stub.packageList(r.bind(null), { owner: publisher });
  const settled = listed.then(() => null, (error: unknown) => error);
  let read: Awaited<ReturnType<typeof waiting>> = [];
  await until(async () => (read = await waiting(r)).length === 1, "the listing's message");
  return { listed, settled, message: read[0]! };
}

describe("the outbox", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts an act's message, rings with its own name alone, and takes its first answer once",
     async () => {
    const r = await rig();
    const { listed, message } = await listing(r, "user_publisher");
    expect(message).toMatchObject({ recipient: "user_publisher", door: "publishedPackages" });
    expect(message.id).toMatch(/^[0-9a-f]{32}$/);
    await until(async () => (await env.QUEUES_SENT.of(QUEUES.POSTMASTER, r.owner)).length > 0,
                "the ring");
    expect(await env.QUEUES_SENT.of(QUEUES.POSTMASTER, r.owner)).toEqual([{ owner: r.owner }]);
    expect(await r.stub.outboxAnswer(postmaster(r), { id: message.id, answer: DIRECTORY }))
      .toEqual({ taken: true });
    expect(await listed).toEqual(DIRECTORY);
    // Carried twice: the second answer finds no message waiting, and is dropped.
    expect(await r.stub.outboxAnswer(postmaster(r), { id: message.id, answer: { other: 1 } }))
      .toEqual({ taken: false });
    expect(await waiting(r)).toEqual([]);
  });

  it("carries the request its act gave, and none for an act that gives none", async () => {
    const r = await rig();
    const listed = await listing(r, "user_publisher");
    expect(listed.message.request).toBeNull();
    await r.stub.outboxAnswer(postmaster(r), { id: listed.message.id, answer: DIRECTORY });
    const copied = r.stub.packageCopy(r.session(null), { owner: "user_publisher",
                                                         package: "main", agent: "writer" });
    const settled = copied.then(() => null, (error: unknown) => error);
    let read: Awaited<ReturnType<typeof waiting>> = [];
    await until(async () => (read = await waiting(r)).some(
      (message) => message.door === "publishedFiles"), "the copy's message");
    const message = read.find((each) => each.door === "publishedFiles")!;
    expect(message).toMatchObject({ recipient: "user_publisher", request: { package: "main" } });
    await r.stub.outboxAnswer(postmaster(r), {
      id: message.id, refused: { code: "not_found", message: "no published package main" } });
    expect(await settled).toMatchObject({ code: "not_found" });
  });

  it("hands the act its recipient's refusal, unchanged", async () => {
    const r = await rig();
    const { settled, message } = await listing(r, "user_publisher");
    expect(await r.stub.outboxAnswer(postmaster(r), {
      id: message.id, refused: { code: "not_found", message: "no published package main" } }))
      .toEqual({ taken: true });
    expect(await settled).toMatchObject({ name: "Refusal", code: "not_found",
                                          message: "no published package main" });
    expect(await waiting(r)).toEqual([]);
  });

  it("takes an answer of its own shape alone", async () => {
    const r = await rig();
    const { settled, message } = await listing(r, "user_publisher");
    for (const answer of [{ id: message.id }, { id: message.id, answer: 1, refused: {} },
                          { id: message.id, refused: { code: "no_such_code", message: "m" } },
                          { id: 7, answer: 1 }]) {
      expect(await failure(() => r.stub.outboxAnswer(postmaster(r), answer)))
        .toMatchObject({ code: "invalid" });
    }
    expect(await rows(r)).toBe(1);
    await r.stub.outboxAnswer(postmaster(r), { id: message.id, answer: DIRECTORY });
    expect(await settled).toBeNull();
  });

  it("hands each message to one read while its lease holds, then to the next, and none whose " +
     "act is gone, which it drops", async () => {
    const r = await rig();
    // A row no act of this instance waits on: its act's instance ended, so no answer reaches it.
    await r.sql("INSERT INTO outbox (id, recipient, door) VALUES (?, ?, ?)", "f".repeat(32),
                "user_publisher", "publishedPackages");
    const { listed, message } = await listing(r, "user_publisher");
    expect(message).toMatchObject({ recipient: "user_publisher", door: "publishedPackages" });
    expect(message.id).not.toBe("f".repeat(32));
    // A second ring's read, while the first carries it: nothing to carry twice.
    expect(await waiting(r)).toEqual([]);
    expect(await rows(r)).toBe(1);
    // Its lease run out with no answer back: the next read takes it again.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + CARRY_LEASE_MS });
    expect(await waiting(r)).toEqual([message]);
    expect(await waiting(r)).toEqual([]);
    expect(await r.stub.outboxAnswer(postmaster(r), { id: message.id, answer: DIRECTORY }))
      .toEqual({ taken: true });
    expect(await listed).toEqual(DIRECTORY);
    expect(await rows(r)).toBe(0);
  });

  it("takes back a message whose answer did not land: an answer back fails once, then the " +
     "retried ring answers both acts", async () => {
    const r = await rig();
    const first = r.stub.packageList(r.bind(null), { owner: "user_first" });
    const second = r.stub.packageList(r.bind(null), { owner: "user_second" });
    await until(async () => await rows(r) === 2, "both acts' messages");
    const listingOf = (name: string) => ({ packages: [{ package: name, description: "" }],
                                           refused: [] });
    // A ring reads both; the first's answer back is lost, the second's lands.
    const read = await waiting(r);
    expect(read.map((message) => message.recipient)).toEqual(["user_first", "user_second"]);
    expect(await r.stub.outboxAnswer(postmaster(r), { id: read[1]!.id,
                                                      answer: listingOf("user_second") }))
      .toEqual({ taken: true });
    expect(await second).toEqual(listingOf("user_second"));
    // Another ring before the lease runs out: the lost answer's message is still leased.
    expect(await waiting(r)).toEqual([]);
    // The retried ring, which the postmaster has the queue deliver once the lease has run out
    // (the postmaster's own suite holds the delay), takes it back and answers it.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + CARRY_LEASE_MS });
    expect(await waiting(r)).toEqual([read[0]]);
    expect(await r.stub.outboxAnswer(postmaster(r), { id: read[0]!.id,
                                                      answer: listingOf("user_first") }))
      .toEqual({ taken: true });
    expect(await first).toEqual(listingOf("user_first"));
    expect(await rows(r)).toBe(0);
  });

  it("fails its act loudly when no answer comes in time, and drops one that comes after",
     async () => {
    const r = await rig();
    // The wait passes on the fake clock, advanced inside the object (workerd resolves a timer
    // it set only in its own context).
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const { settled, message } = await listing(r, "user_publisher");
    await until(async () => await runInDurableObject(r.stub, () => vi.getTimerCount()) > 0,
                "the act's wait");
    await runInDurableObject(r.stub, () => vi.advanceTimersByTimeAsync(POST_WAIT_MS));
    expect(await settled).toMatchObject({
      name: "Refusal", code: "unavailable",
      message: "the postmaster did not carry this message in time" });
    expect(await waiting(r)).toEqual([]);
    expect(await r.stub.outboxAnswer(postmaster(r), { id: message.id, answer: DIRECTORY }))
      .toEqual({ taken: false });
  });

  it("refuses a post past one page of messages waiting, having rung for them", async () => {
    const r = await rig();
    await r.sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) " +
                "INSERT INTO outbox (id, recipient, door) SELECT printf('%032x', i), " +
                "'user_publisher', 'publishedPackages' FROM n", MAX_LIST);
    expect(await failure(() => r.stub.packageList(r.bind(null), { owner: "user_publisher" })))
      .toMatchObject({ code: "busy", message: `the outbox holds ${MAX_LIST} messages the ` +
                       "postmaster has not carried yet" });
    await until(async () => (await env.QUEUES_SENT.of(QUEUES.POSTMASTER, r.owner)).length > 0,
                "the ring");
    // No act of this instance waits on them, so the postmaster's read drops them all.
    expect(await waiting(r)).toEqual([]);
    expect(await rows(r)).toBe(0);
  });

  it("is read and answered by the postmaster alone, which reaches no other door", async () => {
    const r = await rig();
    const reserved = { owner: r.owner, caller: PLATFORM_CALLER, origin: null } as Binding;
    for (const binding of [r.bind(null), r.session(null), reserved,
                           { owner: r.owner, caller: "user_visitor", origin: null } as Binding]) {
      expect(await failure(() => r.stub.outboxRead(binding))).toMatchObject({
        code: "refused", message: "only the postmaster reads and answers the outbox, and " +
          "nothing else" });
    }
    expect(await failure(() => r.stub.fileText(postmaster(r), { path: "/workspace/USER.md" })))
      .toMatchObject({ code: "refused" });
    expect(await failure(() => r.stub.publishedPackages(postmaster(r))))
      .toMatchObject({ code: "refused" });
    expect(await failure(() => r.stub.admissionSet(postmaster(r), { admit: true })))
      .toMatchObject({ code: "refused" });
  });
});
