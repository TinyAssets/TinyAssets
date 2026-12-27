/**
 * The postmaster Worker (`platform/postmaster`; ADR-032 d2, `postmaster.md`,
 * `package-directory-2.md`), as owners reach it: one owner's act posts to its outbox and
 * rings the postmaster's queue, which the postmaster consumes, beside the real owner Worker its
 * own `OWNER` binding names. One owner's message reaches another's object only as that owner
 * visiting, at the doors the recipient lets a visitor through, and the recipient's answer or
 * refusal comes back to the act unchanged. Then its queue handler alone, over owners' objects
 * a test stands in for: what no act posts (a door that takes no binding, a ring out of shape).
 */
import { listDurableObjectIds } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { OPEN_RECORD } from "../../ci/fixtures";
import { type Binding, PLATFORM_CALLER } from "../../contract/src/binding";
import type { OwnerDoors } from "../../contract/src/owner-doors";
import { CHUNK_BYTES } from "../../contract/src/limits";
import { cut } from "../../contract/src/content";
import { CARRY_FAILED, CARRY_LEASE_MS, NO_OWNER } from "../../contract/src/postmaster";
import { putOwner } from "../../contract/src/owner-record";
import { QUEUES } from "../../contract/src/queue-names";
import { refusalOf } from "../../contract/src/refusal";
import postmaster from "../src/index";
import type { PostmasterEnv } from "../src/env";

const { OWNER, DIRECTORY } = env as unknown as {
  /** The owner Worker's objects, bound for the test alone, as the doors' binder names them. */
  OWNER: DurableObjectNamespace<OwnerDoors>;
  /** The owner directory, the postmaster's own namespace, where the doors record owners. */
  DIRECTORY: KVNamespace;
};

/** `owner`'s own account, as the binder binds it. */
function own(owner: string): Binding {
  return { owner, caller: owner, origin: null, control: OPEN_RECORD };
}

/**
 * A fresh owner's object, admitted as the doors' sign-up admits one (the object's admit, then
 * the directory's record), which has kept the platform's control record from its owner's own
 * first call, as the binder hands it.
 */
async function admitted(): Promise<string> {
  const name = `owner-${crypto.randomUUID()}`;
  const stub = OWNER.getByName(name);
  await stub.admissionSet({ owner: name, caller: PLATFORM_CALLER, origin: null }, { admit: true });
  await putOwner({ DIRECTORY }, name, { s: "admitted", t: Date.now() });
  await stub.collectionPull(own(name), { collection: "board", limit: 1 });
  return name;
}

/** Whether any object under `name` holds storage: whether a call ever made one there. */
async function made(name: string): Promise<boolean> {
  const id = OWNER.idFromName(name);
  return (await listDurableObjectIds(OWNER)).some((each) => each.equals(id));
}

/** What `call` was refused with: its code and message. */
async function refused(call: () => Promise<unknown>): Promise<[string | undefined, string]> {
  const error = await call().then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(Error);
  return [refusalOf(error)?.code, (error as Error).message];
}

/** `installer`'s listing of `publisher`'s packages: its act, through the postmaster. */
function listed(installer: string, publisher: string) {
  return OWNER.getByName(installer).packageList(own(installer), { owner: publisher });
}

/** `owner` writes `published.json` in its session, as only the owner itself may. */
async function publish(owner: string, packages: string[]): Promise<void> {
  const stub = OWNER.getByName(owner);
  const { session } = await stub.sessionOpen({ ...own(owner),
                                               authenticated_at: Math.floor(Date.now() / 1000) });
  const path = "/workspace/published.json";
  const { entry } = await stub.fileStat(own(owner), { path }) as { entry: { etag: string } | null };
  await stub.fileWrite({ ...own(owner), session }, {
    path, expected_etag: entry?.etag ?? null, content: JSON.stringify({ packages }) });
}

/** `owner`'s own account in a session it opened, as its owner app's calls are. */
async function inSession(owner: string): Promise<Binding> {
  const { session } = await OWNER.getByName(owner).sessionOpen(
    { ...own(owner), authenticated_at: Math.floor(Date.now() / 1000) });
  return { ...own(owner), session };
}

/**
 * Each entry below `dir` in `owner`'s files, by its path there: its kind and mode, and a
 * file's content as the files plane holds it (its bytes kept inline, or its chunks' hashes).
 */
async function tree(owner: string, dir: string): Promise<Map<string, unknown>> {
  const stub = OWNER.getByName(owner);
  const found = new Map<string, unknown>();
  const walk = async (at: string): Promise<void> => {
    const { entries } = await stub.fileList(own(owner), { dir: at, limit: 1000 }) as unknown as
      { entries: { path: string; kind: string; mode: number }[] };
    for (const entry of entries) {
      const path = entry.path.slice(dir.length + 1);
      if (entry.kind === "dir") {
        found.set(path, { kind: "dir" });
        await walk(entry.path);
        continue;
      }
      const read = await stub.fileRead(own(owner), { path: entry.path }) as
        { inline?: Uint8Array; chunks?: { sha256: string }[] };
      found.set(path, { kind: "file", mode: entry.mode,
                        content: read.inline === undefined ? read.chunks!.map((c) => c.sha256)
                          : [...read.inline] });
    }
  };
  await walk(dir);
  return found;
}

/** `owner` uploads `bytes` as `path`, a chunk at a time, in its session. */
async function uploaded(owner: string, path: string, bytes: Uint8Array): Promise<void> {
  const stub = OWNER.getByName(owner);
  const chunks = cut(bytes);
  const { intent_id } = await stub.fileUploadBegin(own(owner), {
    size: bytes.length, chunks: chunks.map((chunk) => chunk.sha256) }) as unknown as
    { intent_id: string };
  for (const chunk of chunks) {
    await stub.fileUploadChunks(own(owner), { intent_id, chunks: [
      { sha256: chunk.sha256, bytes: chunk.bytes.slice() }] });
  }
  await stub.fileUploadCommit(await inSession(owner),
                              { intent_id, path, expected_etag: null });
}

describe("the postmaster", () => {
  it("copies another owner's published package whole, verbatim and its own, as that owner " +
     "visiting", async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    const main = "/workspace/agents/main";
    // Three chunks, the last short, across two pages, and bytes no text decoder keeps.
    await uploaded(alice, `${main}/data/big.bin`,
                   new Uint8Array(2 * CHUNK_BYTES + 7).map((_, at) => (at * 31 + 7) % 256));
    await OWNER.getByName(alice).fileWrite(await inSession(alice), {
      path: `${main}/bin/post.sh`, expected_etag: null, content: "#!/bin/sh\necho posted",
      mode: 1 });
    await publish(alice, ["main"]);
    const copy = (agent: string) => OWNER.getByName(bob).packageCopy(
      own(bob), { owner: alice, package: "main", agent });
    const sessioned = async (agent: string) => OWNER.getByName(bob).packageCopy(
      await inSession(bob), { owner: alice, package: "main", agent });
    // The caller's authority over its agents' folder is checked before any page is asked.
    expect((await refused(() => copy("writer")))[0]).toBe("refused");
    const { agent, entry } = await sessioned("writer") as unknown as
      { agent: string; entry: { path: string } };
    expect([agent, entry.path]).toEqual(["writer", "/workspace/agents/writer"]);
    const published = await tree(alice, main);
    expect([...published.keys()]).toEqual(expect.arrayContaining(["data/big.bin", "bin/post.sh",
                                                                  "agent.json"]));
    expect(await tree(bob, "/workspace/agents/writer")).toEqual(published);
    // The copy is bob's own: his writer wrote it, and his change leaves alice's as it was.
    const stat = async (owner: string, path: string) => (await OWNER.getByName(owner).fileStat(
      own(owner), { path }) as { entry: { etag: string; writer: string } | null }).entry;
    expect((await stat(bob, "/workspace/agents/writer/agent.json"))!.writer).toBe("owner");
    await OWNER.getByName(bob).fileWrite(await inSession(bob), {
      path: "/workspace/agents/writer/AGENTS.md", expected_etag: null, content: "bob's own" });
    expect(await tree(alice, main)).toEqual(published);
    // Never over an agent: the second copy of one name is refused, the first left as it was.
    expect(await refused(() => sessioned("writer")))
      .toEqual(["exists", "exists: /workspace/agents/writer is there already"]);
    // Withdrawn, it is gone, and nothing is written; an agent there is refused before any page.
    await publish(alice, []);
    expect(await refused(() => sessioned("writer")))
      .toEqual(["exists", "exists: /workspace/agents/writer is there already"]);
    expect(await refused(() => sessioned("later"))).toEqual(["not_found",
                                                            "no published package main"]);
    expect(await stat(bob, "/workspace/agents/later")).toBeNull();
  });

  it("carries one owner's listing of another's published packages, as that owner visiting",
     async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    expect(await listed(alice, bob)).toEqual({ packages: [], refused: [] });
    await publish(bob, ["main", "absent"]);
    expect(await listed(alice, bob)).toEqual({
      packages: [{ package: "main", description: expect.stringMatching(/\S/) }],
      refused: [{ package: "absent", why: expect.any(String) }] });
    // Withdrawn: the next listing names it no more.
    await publish(bob, []);
    expect(await listed(alice, bob)).toEqual({ packages: [], refused: [] });
  });

  it("hands back the recipient's refusal unchanged", async () => {
    const [alice, bob] = [await admitted(), await admitted()];
    await OWNER.getByName(bob).admissionSet({ owner: bob, caller: PLATFORM_CALLER, origin: null },
                                            { reason: "abuse", suspended: true });
    const answer = await refused(() => listed(alice, bob));
    expect(answer[0]).toBe("owner_suspended");
    expect(answer).toEqual(await refused(() => OWNER.getByName(bob).publishedPackages(
      { owner: bob, caller: alice, origin: null })));
  });

  it("visits no name the platform has not admitted, and makes no object there", async () => {
    const alice = await admitted();
    const [stranger, erased] = [`owner-${crypto.randomUUID()}`, `owner-${crypto.randomUUID()}`];
    await putOwner({ DIRECTORY }, erased, { s: "erased", t: Date.now() });
    for (const name of [stranger, erased]) {
      expect(await refused(() => listed(alice, name))).toEqual(["not_found", NO_OWNER]);
      expect(await made(name)).toBe(false);
    }
  });

  it("names no second owner but the sender: an owner to itself is refused", async () => {
    const bob = await admitted();
    expect(await refused(() => listed(bob, bob)))
      .toEqual(["invalid", "invalid visitor binding"]);
  });
});

/** A message as an outbox holds it. */
type Message = { readonly id: string; readonly recipient: string; readonly door: string;
                 readonly request: object | null };

/**
 * The owners' objects as the queue handler reaches them, stood in for: `outboxes` the messages
 * each sender's outbox holds; each call recorded with what it was handed, and a recipient's
 * door answering whose it is, or failing with no refusal where `fails` says (an outage, a
 * disconnect). The directory admits every owner.
 */
function stand(outboxes: Readonly<Record<string, readonly unknown[]>>,
               fails: (owner: string, door: string) => boolean = () => false) {
  const calls: { owner: string; door: string; args: unknown[] }[] = [];
  const objects = {
    getByName: (owner: string) => new Proxy({}, {
      get: (_target, door: string) => async (...args: unknown[]) => {
        calls.push({ owner, door, args });
        if (fails(owner, door)) {
          throw new Error(`${owner}'s ${door} is out`);
        }
        return door === "outboxRead" ? { messages: outboxes[owner] ?? [] }
          : door === "outboxAnswer" ? { taken: true } : { read: owner };
      },
    }),
  };
  const directory = { get: async () => ({ s: "admitted", t: 1 }) };
  return { env: { OWNER: objects, DIRECTORY: directory } as unknown as PostmasterEnv, calls };
}

/** A batch of rings, each recording whether it was acked or retried, and after how long. */
function batch(...bodies: unknown[]) {
  const settled: string[] = [];
  const messages = bodies.map((body, index) => ({
    id: String(index), timestamp: new Date(), attempts: 1, body,
    ack: () => settled.push(`ack ${index}`),
    retry: (options?: QueueRetryOptions) =>
      settled.push(`retry ${index} after ${options?.delaySeconds}`),
  }));
  return { rings: { queue: QUEUES.POSTMASTER, messages, ackAll: () => undefined,
                    retryAll: () => undefined } as unknown as MessageBatch<unknown>, settled };
}

describe("the postmaster's queue", () => {
  it("reads the outbox of the owner its ring names alone, as the postmaster, and carries each " +
     "message as that owner visiting", async () => {
    const { env: stood, calls } = stand({ "user_a": [
      { id: "m1", recipient: "user_b", door: "publishedPackages", request: null }] });
    const { rings, settled } = batch({ owner: "user_a" });
    await postmaster.queue(rings, stood);
    expect(settled).toEqual(["ack 0"]);
    const postmasterOf = { owner: "user_a", caller: PLATFORM_CALLER, origin: null,
                           postmaster: true };
    expect(calls).toEqual([
      { owner: "user_a", door: "outboxRead", args: [postmasterOf] },
      { owner: "user_b", door: "publishedPackages",
        args: [{ owner: "user_b", caller: "user_a", origin: null }] },
      { owner: "user_a", door: "outboxAnswer",
        args: [postmasterOf, { id: "m1", answer: { read: "user_b" } }] },
    ]);
  });

  it("hands a door the request its act gave, and a door that takes none nothing",
     async () => {
    const asked = { package: "main", after: "data/big.bin", offset: 4, state: "f".repeat(64) };
    const { env: stood, calls } = stand({ "user_a": [
      { id: "m1", recipient: "user_b", door: "publishedFiles", request: asked },
      { id: "m2", recipient: "user_b", door: "publishedPackages", request: null },
      { id: "m3", recipient: "user_b", door: "publishedPackages", request: { owner: "x" } }] });
    await postmaster.queue(batch({ owner: "user_a" }).rings, stood);
    const visiting = { owner: "user_b", caller: "user_a", origin: null };
    expect(calls.filter((call) => call.owner === "user_b")).toEqual([
      { owner: "user_b", door: "publishedFiles", args: [visiting, asked] },
      { owner: "user_b", door: "publishedPackages", args: [visiting] }]);
    expect(calls.filter((call) => call.door === "outboxAnswer").map((call) => call.args[1])[2])
      .toMatchObject({ id: "m3", refused: { code: "invalid" } });
  });

  it("reads an outbox from an owner before requests: a message with none carries none",
     async () => {
    const { env: stood, calls } = stand({ "user_a": [
      { id: "m1", recipient: "user_b", door: "publishedPackages" }] });
    await postmaster.queue(batch({ owner: "user_a" }).rings, stood);
    expect(calls.slice(1).map((call) => [call.owner, call.door, call.args])).toEqual([
      ["user_b", "publishedPackages", [{ owner: "user_b", caller: "user_a", origin: null }]],
      ["user_a", "outboxAnswer", [{ owner: "user_a", caller: PLATFORM_CALLER, origin: null,
                                    postmaster: true }, { id: "m1", answer: { read: "user_b" } }]],
    ]);
  });

  it("carries an owner's bound doors alone: never its fetch, alarm or unbound doors",
     async () => {
    const doors = ["fetch", "alarm", "sandboxBilled", "devicePairClaim", "constructor"];
    const { env: stood, calls } = stand({ "user_a": doors.map((door): Message =>
      ({ id: door, recipient: "user_b", door, request: null })) });
    await postmaster.queue(batch({ owner: "user_a" }).rings, stood);
    expect(calls.filter((call) => call.owner === "user_b")).toEqual([]);
    expect(calls.filter((call) => call.door === "outboxAnswer").map((call) => call.args[1]))
      .toEqual(doors.map((door) => ({ id: door, refused: {
        code: "invalid", message: "the postmaster carries an owner's bound doors alone" } })));
  });

  it("carries nothing as the platform: a ring naming it reaches no recipient", async () => {
    const { env: stood, calls } = stand({ [PLATFORM_CALLER]: [
      { id: "m1", recipient: "user_b", door: "publishedPackages", request: null }] });
    const { rings, settled } = batch({ owner: PLATFORM_CALLER });
    await postmaster.queue(rings, stood);
    expect(settled).toEqual(["ack 0"]);
    expect(calls.filter((call) => call.owner === "user_b")).toEqual([]);
    expect(calls.filter((call) => call.door === "outboxAnswer").map((call) => call.args[1]))
      .toEqual([{ id: "m1", refused: { code: "invalid", message: "invalid visitor binding" } }]);
  });

  it("carries the rest of an outbox past a message whose carry or answer back failed, and " +
     "retries a ring only for its outbox's read or an answer back, once its lease runs out",
     async () => {
    let lost = 1;
    const { env: stood, calls } = stand({
      "user_a": [{ id: "m1", recipient: "user_x", door: "publishedPackages", request: null },
                 { id: "m2", recipient: "user_b", door: "publishedPackages", request: null }],
      "user_c": [{ id: "m3", recipient: "user_b", door: "publishedPackages", request: null },
                 { id: "m4", recipient: "user_b", door: "publishedPackages", request: null }],
    }, (owner, door) => owner === "user_x"
      || (owner === "user_c" && door === "outboxAnswer" && lost-- > 0));
    const { rings, settled } = batch({ owner: "user_a" }, { owner: "user_c" });
    await postmaster.queue(rings, stood);
    expect(settled).toEqual(["ack 0", `retry 1 after ${CARRY_LEASE_MS / 1000}`]);
    expect(calls.filter((call) => call.door === "outboxAnswer").map((call) => call.args[1]))
      .toEqual([{ id: "m1", refused: { code: "unavailable", message: CARRY_FAILED } },
                { id: "m2", answer: { read: "user_b" } },
                { id: "m3", answer: { read: "user_b" } },
                { id: "m4", answer: { read: "user_b" } }]);
  });

  it("drops a ring out of shape, and retries one whose outbox it could not carry", async () => {
    const { env: stood, calls } = stand({ "user_a": [{ id: "m1", recipient: "user_b" }],
                                          "user_c": [{ id: "m1", recipient: "user_b", door: 7 }] });
    const { rings, settled } = batch({ owner: "user_a", extra: 1 }, "user_a",
                                     { owner: "user_a" }, { owner: "user_c" });
    await postmaster.queue(rings, stood);
    expect(settled).toEqual(["ack 0", "ack 1", `retry 2 after ${CARRY_LEASE_MS / 1000}`,
                             `retry 3 after ${CARRY_LEASE_MS / 1000}`]);
    expect(calls.map((call) => call.door)).toEqual(["outboxRead", "outboxRead"]);
  });
});
