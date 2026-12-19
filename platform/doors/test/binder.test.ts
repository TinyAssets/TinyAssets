/**
 * The binder (research checklist 1, 2, 9, 10): every binding field from the credential,
 * a forged owner, caller or origin in the request ignored, and one owner's credential
 * never reaching another owner's object.
 */

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";

import { keyring } from "../../ci/fixtures";
import { apiKeyOrigin, bindingKind, PLATFORM_CALLER } from "../../contract/src/binding";
import { PAIR_STATES } from "../../contract/src/device";
import { UNBOUND_DOORS, type UnboundDoor } from "../../contract/src/doors";
import type { BilledEvent } from "../../contract/src/owner";
import { QUEUES } from "../../contract/src/queue-names";
import { mintToken, ROW_LIVED, sealRoute } from "../../contract/src/routing-mac";
import { BINDING_HEADER, SOCKET_URL } from "../../contract/src/socket-shape";
import {
  bindApiKey, bindDevice, bindImport, bindInbound, bindMcp, bindOwner, bindPlatformFor, bindRun,
  bindSandbox, bindSignIn, bindSignOut, bindSync, type BoundStub, deviceSocketRequest,
  installationOf, mcpClient, mcpOrigin, ownerOf, pairCode, rebound, sandboxBilledBy,
  sandboxRungBy, socketRequest, withAccount,
} from "../src/binder";
import type { DoorsEnv } from "../src/env";
import { APP_RESOURCE, MCP_RESOURCE, WEB_CLIENT } from "../../contract/src/identity";
import { mintKeyFor } from "./keys";
import {
  appPost, call, connect, doorsEnv, legacyPost, OPEN, ownDoor, reached, registerClient, rpcBody,
  serveFirstPartyDocument, setControl, unseen, url, answerOf,
} from "./support";

/** The owner issuer, as the suite's config names it. */
const ISSUER = doorsEnv.OWNER_ISSUER;

/** The pending card under `cardId` of `who`'s, as the owner is shown it, if any. */
async function pending(who: string, cardId: string | undefined) {
  return (await ownDoor(who, "registerProposals")).cards.find((card) => card.card_id === cardId);
}

/** The card an `agent_register` call filed for `who`, as its door answers it. */
async function cardOf(who: string, filed: Response) {
  const { card_id } = answerOf((await rpcBody(filed))["result"]) as { card_id: string };
  return (await pending(who, card_id))!;
}

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

const FORGED = Object.freeze({ "X-Owner": "bob", "X-Caller": "bob", "X-Origin": "a".repeat(64),
                               "X-Authenticated-At": "9999999999" });

async function mcpToken(clientId: string, redirectUri: string, props: Record<string, unknown>) {
  const origin = await mcpOrigin(clientId, redirectUri);
  return {
    props: { kind: "mcp", owner: "alice", ...origin, source_ref: clientId,
             authenticated_at: 1_700_000_000, vendor: null, ...props },
    audience: MCP_RESOURCE, expiresAt: 2_000_000_000, scope: [], userId: "alice", clientId,
  };
}

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  restore();
  restore = serveFirstPartyDocument();
});

describe("an MCP binding", () => {
  it("is the grant's owner, the client's origin and source, and the original sign-in",
     async () => {
    const token = await mcpToken("muse-client", "https://muse.test/cb", {});
    const { binding } = await bindMcp(doorsEnv, token);
    expect(binding).toEqual({
      owner: "alice", caller: "alice",
      origin: await mcpOrigin("muse-client", "https://muse.test/cb"),
      source: { kind: "mcp", ref: "muse-client" }, authenticated_at: 1_700_000_000,
      vendor: null,
    });
    // The vendor its sign-in named rides every binding; props without one are a bug.
    const named = await bindMcp(doorsEnv, await mcpToken("muse-client", "https://muse.test/cb",
      { vendor: { id: "muse", verified: false } }));
    expect(named.binding.vendor).toEqual({ id: "muse", verified: false });
    for (const vendor of [undefined, "muse", { id: "muse" }]) {
      await expect(bindMcp(doorsEnv, await mcpToken("muse-client", "https://muse.test/cb",
        { vendor }))).rejects.toThrow("invalid account binding");
    }
  });

  it.each([
    ["props naming another owner", { owner: "bob" }],
    ["props naming another client", { source_ref: "other-client" }],
    ["an origin that is not the client's", { client: "a".repeat(64) }],
    ["a malformed family", { family: "x" }],
    ["no sign-in time", { authenticated_at: undefined }],
    ["a first-party grant", { kind: "app" }],
  ])("refuses %s", async (_what, change) => {
    const token = await mcpToken("muse-client", "https://muse.test/cb", change);
    await expect(bindMcp(doorsEnv, token)).rejects.toThrow();
  });

  it("refuses a token for the app", async () => {
    const token = { ...await mcpToken("muse-client", "https://muse.test/cb", {}),
                    audience: APP_RESOURCE };
    await expect(bindMcp(doorsEnv, token)).rejects.toThrow();
  });

  // Known answers: every card and grant the owner keeps is keyed by them, so a derivation
  // that changes them fails here.
  it("derives the client and family with their domain, our issuer and the client id", async () => {
    expect(await mcpOrigin("c", "https://a.test/cb")).toEqual({
      client: "c7cb6bbdf0dff33ec1f926003adf5a464f324e441b9897f37e66969bdfa6becb",
      family: "8c97bf5574457398c2cf6ae09cc7950316cb3658abb12e416919bc4903d0923b",
    });
  });

  it("drops a loopback redirect's port, and nothing else's", () => {
    expect(installationOf("http://127.0.0.1:5555/callback")).toBe("http://127.0.0.1/callback");
    expect(installationOf("http://[::1]:5555/cb?x=1")).toBe("http://[::1]/cb?x=1");
    expect(installationOf("http://localhost:8080/cb")).toBe("http://localhost/cb");
    // All of 127.0.0.0/8 is loopback, as the provider counts it.
    expect(installationOf("http://127.0.0.2:5555/cb")).toBe("http://127.0.0.2/cb");
    expect(installationOf("http://127.255.10.1:5555/cb")).toBe("http://127.255.10.1/cb");
    for (const kept of ["https://127.0.0.1:5555/cb", "https://client.example:8443/cb",
                        "http://128.0.0.1:5555/cb", "https://localhost:5555/cb",
                        "http://127.example:5555/cb"]) {
      expect(installationOf(kept)).toBe(kept);
    }
  });

  it("keeps one agent identity for a native client across loopback ports", async () => {
    const alice = owner();
    const registered = await registerClient("Claude Code", "http://127.0.0.1/callback");
    const origins: unknown[] = [];
    for (const port of [5555, 6666]) {
      const tokens = await connect({ clientId: registered.clientId,
                                     redirectUri: `http://127.0.0.1:${port}/callback` },
                                   { owner: alice });
      const filed = await legacyPost(tokens.access_token, { jsonrpc: "2.0", id: 1,
        method: "tools/call", params: { name: "agent_register", arguments: {
          display_name: `port ${port}`, delivery_method: "pull" } } });
      const { client, family } = await cardOf(alice, filed);
      origins.push({ client, family });
    }
    const origin = await mcpOrigin(registered.clientId, "http://127.0.0.1:7777/callback");
    expect(origins).toEqual([origin, origin]);
  });

  it("derives the client from the issuer and client id alone", async () => {
    const one = await mcpOrigin("c", "https://a.test/cb");
    const two = await mcpOrigin("c", "https://b.test/cb");
    expect(one.client).toBe(two.client);
    expect(one.client).toBe(await mcpClient("c"));
    expect(one.family).not.toBe(two.family);
  });
});

describe("the other bindings", () => {
  it("an API key: the entry's owner, the key's origin and its mint time", () => {
    const { binding } = bindApiKey(doorsEnv, "0123456789abcdef",
                                   { o: "alice", h: "f".repeat(64), c: 1_700_000_000 });
    expect(binding).toEqual({ owner: "alice", caller: "alice",
                              origin: apiKeyOrigin("0123456789abcdef"),
                              source: { kind: "api_key", ref: "0123456789abcdef" },
                              authenticated_at: 1_700_000_000 });
  });

  const app = { props: { kind: "app", owner: "alice" }, audience: APP_RESOURCE,
                expiresAt: 2_000_000_000, scope: [], userId: "alice", clientId: WEB_CLIENT };

  it("the owner: its own account, with the session only when one was attached", () => {
    expect(bindOwner(doorsEnv, app, undefined).binding)
      .toEqual({ owner: "alice", caller: "alice", origin: null });
    expect(bindOwner(doorsEnv, app, "s".repeat(43)).binding)
      .toEqual({ owner: "alice", caller: "alice", origin: null, session: "s".repeat(43) });
  });

  it.each([
    ["another client", { clientId: "https://evil.test/client.json" }],
    ["another user", { userId: "bob" }],
    ["the MCP resource", { audience: MCP_RESOURCE }],
    ["an MCP grant's props", { props: { kind: "mcp", owner: "alice" } }],
  ])("the owner: never from a token of %s", (_what, change) => {
    expect(() => bindOwner(doorsEnv, { ...app, ...change }, undefined)).toThrow();
  });

  it("a sign-in: the owner its issuer and subject name, at its time", async () => {
    expect((await bindSignIn(doorsEnv, { issuer: ISSUER, subject: "alice",
                                         authenticated_at: 5 })).binding)
      .toEqual({ owner: "alice", caller: "alice", origin: null, authenticated_at: 5 });
    await expect(bindSignIn(doorsEnv, { issuer: ISSUER, subject: " alice",
                                        authenticated_at: 5 })).rejects.toThrow();
  });
});

describe("a second owner", () => {
  const KINDS = new Set(["account", "session", "device", "egress", "sync", "run", "inbound",
                         "reserved", "import"]);
  const PLATFORM_KINDS = new Set(["reserved", "import"]);
  // One of every kind the doors bind, its key's first, then the re-binders' and sign-out's.
  const everyKind = () => {
    const token = { props: { kind: "app", owner: "alice" }, audience: APP_RESOURCE,
                    expiresAt: 2_000_000_000, scope: [], userId: "alice", clientId: WEB_CLIENT };
    const entry = { o: "alice", h: "f".repeat(64), c: 1 };
    const key = bindApiKey(doorsEnv, "0123456789abcdef", entry);
    return [
      key, bindOwner(doorsEnv, token, undefined), bindOwner(doorsEnv, token, "s".repeat(43)),
      bindDevice(doorsEnv, "0123456789abcdef", entry),
      bindSandbox(doorsEnv, "alice", "c".repeat(64), 1),
      bindSync(doorsEnv, "alice", "c".repeat(64), "d".repeat(64)),
      bindRun(doorsEnv, "alice", "c".repeat(64), 1, `run_${"a".repeat(32)}`, {}),
      bindInbound(doorsEnv, { o: "alice", b: "3".repeat(32), r: 1 }),
      bindPlatformFor(doorsEnv, "alice"),
      bindImport(doorsEnv, "alice", "b".repeat(64), { kind: "missing" }),
      withAccount(doorsEnv, key, { kind: "missing" }), rebound(doorsEnv, key),
      bindSignOut(doorsEnv, key, "grant_1"),
    ];
  };
  // Only the postmaster names one (ADR-032 d2; `postmaster.md`): every binding the doors hand
  // is its owner's own, or the platform's at the reserved and import kinds, whatever it carried.
  it("is never named: each binding's caller is its owner, or the platform at its own kinds",
     () => {
    const each = everyKind();
    expect(new Set(each.map(({ binding }) => bindingKind(binding)))).toEqual(KINDS);
    expect(each.map(({ binding }) => [binding.owner, binding.caller]))
      .toEqual(each.map(({ binding }) => ["alice", PLATFORM_KINDS.has(bindingKind(binding))
        ? PLATFORM_CALLER : "alice"]));
  });

  it("is never re-owned in place: each kind's binding, its Bound and its stub are frozen", () => {
    const each = everyKind();
    const key = each[0]!;
    expect(new Set(each.map(({ binding }) => bindingKind(binding)))).toEqual(KINDS);
    expect(each.filter((bound) => ![bound, bound.binding, bound.stub].every(Object.isFrozen))
      .map(({ binding }) => bindingKind(binding))).toEqual([]);
    // A write through a wider type throws, as a module's code is strict.
    const wider: { binding: object } = key;
    expect(() => { wider.binding = { ...key.binding, owner: "bob" }; }).toThrow(TypeError);
    expect(() => Object.assign(key.binding, { owner: "bob" })).toThrow(TypeError);
  });

  it("is never re-owned by a re-binder: each builds again its stub's own binding", () => {
    const alice = bindApiKey(doorsEnv, "0123456789abcdef", { o: "alice", h: "f".repeat(64), c: 1 });
    const reowned = { ...alice, binding: { ...alice.binding, owner: "bob", caller: "bob" } };
    const again = [rebound(doorsEnv, reowned), withAccount(doorsEnv, reowned, { kind: "missing" }),
                   bindSignOut(doorsEnv, reowned, "grant_1")];
    expect(again.map(({ binding }) => [binding.owner, binding.caller]))
      .toEqual(again.map(() => ["alice", "alice"]));
    // `withAccount` changes the control record alone: none for a record that is missing.
    expect(again.slice(0, 2).map(({ binding }) => binding))
      .toEqual([alice.binding, { ...alice.binding, control: null }]);
    expect(again[2]!.binding).toEqual({ owner: "alice", caller: "alice", origin: null,
                                        grant: "grant_1" });
    // Only an owner's account or session signs out: the platform's and an event's do not.
    for (const [kind, other] of [["reserved", bindPlatformFor(doorsEnv, "alice")],
                                 ["inbound", bindInbound(doorsEnv, { o: "alice", b: "3".repeat(32),
                                                                     r: 1 })]] as const) {
      expect(() => bindSignOut(doorsEnv, other, "grant_1"))
        .toThrow(`the binder refuses a sign-out of a ${kind} binding`);
    }
    // A stub the binder did not bind is refused: there is no binding of its own to build again.
    const forged = { binding: alice.binding,
                     stub: Object.fromEntries(Object.entries(alice.stub)) as typeof alice.stub };
    expect(() => rebound(doorsEnv, forged)).toThrow("the binder refuses a stub it did not bind");
  });

  it("reaches no door with any binding but its stub's own, whatever its type", async () => {
    const alice = bindApiKey(doorsEnv, "0123456789abcdef", { o: "alice", h: "f".repeat(64), c: 1 });
    const bob = bindApiKey(doorsEnv, "fedcba9876543210", { o: "bob", h: "e".repeat(64), c: 1 });
    const reown = <T,>(binding: T): T => ({ ...binding, owner: "bob" });
    const cloned = structuredClone(alice.binding) as { owner: string };
    cloned.owner = "bob";
    const { assign } = Object;
    const given = [
      reown(alice.binding), cloned, assign({}, alice.binding, { owner: "bob" }),
      // Its own, cloned unchanged: the same fields, but not the binding its stub was bound with.
      structuredClone(alice.binding),
      // Another's, made by the binder: its own stub's alone.
      bob.binding,
    ];
    const asked = {} as never;
    const record = alice.stub as unknown as
      Record<string, (...args: unknown[]) => Promise<unknown>>;
    const answers = await Promise.all([
      ...given.map((binding) => alice.stub.collectionWrite(binding as typeof alice.binding, asked)),
      record["collectionWrite"]!(bob.binding, asked),
    ].map((call) => call.then(() => "reached", (error: Error) => error.message)));
    expect(answers).toEqual(answers.map(() =>
      "the binder refuses collectionWrite: not the binding alice's object was bound with"));
  });

  it("takes at its fetch only a request carrying its stub's own binding", async () => {
    const alice = bindApiKey(doorsEnv, "0123456789abcdef", { o: "alice", h: "f".repeat(64), c: 1 });
    const bob = bindApiKey(doorsEnv, "fedcba9876543210", { o: "bob", h: "e".repeat(64), c: 1 });
    const reowned = new Request(socketRequest(alice, "conversation", "h".repeat(64)));
    reowned.headers.set(BINDING_HEADER, JSON.stringify({ ...alice.binding, owner: "bob" }));
    const answers = await Promise.all([
      reowned, new Request(SOCKET_URL, { headers: { Upgrade: "websocket" } }),
      socketRequest(bob, "conversation", "h".repeat(64)), deviceSocketRequest(bob),
    ].map((request) => alice.stub.fetch(request).then(() => "reached",
                                                        (error: Error) => error.message)));
    expect(answers).toEqual(answers.map(() =>
      "the binder refuses fetch: not the binding alice's object was bound with"));
  });

  it("carries on no bound stub a door that takes no binding, whatever its kind", () => {
    expectTypeOf<BoundStub>().toHaveProperty("collectionWrite");
    expectTypeOf<BoundStub>().not.toHaveProperty("sandboxRung");
    expect(everyKind().flatMap(({ stub }) => Object.keys(stub))
      .filter((door) => UNBOUND_DOORS.includes(door))).toEqual([]);
  });

  it("reaches each door that takes no binding only through what names its owner for it, " +
     "checked in the binder, so a new one fails until it has its own", async () => {
    // A door added to `UNBOUND` fails `tsc` here (`Record<UnboundDoor, ...>`), and one added
    // to `UNBOUND_DOORS` alone fails the keys below; no source reaches either until the binder
    // gives it an entry that checks what names its owner (`unbound-doors.md`). Each case: anything else, a bare owner name
    // among them, reaches no object; what names its owner reaches that owner's door, on
    // an owner with nothing pending (no pairing, an event older than its window, no run held).
    const who = owner();
    const later = Math.floor(Date.now() / 1000) + 600;
    // A pairing's code lives as its row (`ROW_LIVED`): one minted with an expiry is no code.
    const pairing = () => {
      for (const code of [who, mintToken(keyring("k3"), "pair", who, ROW_LIVED).token,
                          mintToken(doorsEnv.ROUTING_KEYRING, "egress", who, ROW_LIVED).token,
                          mintToken(doorsEnv.ROUTING_KEYRING, "pair", who, later).token]) {
        expect(pairCode(doorsEnv, code)).toBeNull();
      }
      const code = pairCode(doorsEnv, mintToken(doorsEnv.ROUTING_KEYRING, "pair", who,
                                                ROW_LIVED).token);
      expect(code?.owner).toBe(who);
      return code!;
    };
    const cases: Record<UnboundDoor, () => Promise<void>> = {
      devicePairClaim: async () => {
        expect(await pairing().claim({ key_id: "0".repeat(16), secret_hash: "0".repeat(64),
                                       proof: undefined }))
          .toEqual({ state: PAIR_STATES.expired });
      },
      devicePairCancel: async () => {
        expect(await pairing().cancel()).toEqual({ cancelled: false });
      },
      sandboxBilled: async () => {
        const stale: Omit<BilledEvent, "authority"> = {
          id: "e", execution_id: "x", sandbox_id: "s", at: 0, kind: "paused", started_at: 0,
          execution_ms: 0, vcpu: 0, memory_mb: 0 };
        for (const route of [who, await sealRoute(keyring("k3"), { owner: who,
                                                                   authority: "owner" })]) {
          expect(await sandboxBilledBy(doorsEnv, route, stale)).toBeNull();
        }
        const route = await sealRoute(doorsEnv.ROUTING_KEYRING, { owner: who, authority: "owner" });
        expect(await sandboxBilledBy(doorsEnv, route, stale)).toEqual({ counted: false });
      },
      sandboxRung: async () => {
        const message = (body: unknown) => ({ id: "m", timestamp: new Date(), attempts: 1, body,
                                              ack: () => undefined, retry: () => undefined });
        const batch = (queue: string, ...messages: Message<unknown>[]) =>
          ({ queue, messages, ackAll: () => undefined,
             retryAll: () => undefined }) as unknown as MessageBatch<unknown>;
        const ring = message({ owner: who });
        const refusal = "the binder rings an owner only from a message of the ring queue's batch";
        await expect(sandboxRungBy(doorsEnv, batch(QUEUES.ERASURES, ring), ring))
          .rejects.toThrow(refusal);
        await expect(sandboxRungBy(doorsEnv, batch(QUEUES.RING), ring)).rejects.toThrow(refusal);
        const bare = message(who);
        expect(await sandboxRungBy(doorsEnv, batch(QUEUES.RING, bare), bare)).toBeNull();
        expect(await sandboxRungBy(doorsEnv, batch(QUEUES.RING, ring), ring))
          .toEqual({ waiting: 0 });
      },
    };
    expect(Object.keys(cases).sort()).toEqual([...UNBOUND_DOORS].sort());
    for (const answered of Object.values(cases)) {
      await answered();
    }
  });
});

describe("the owner a sign-in names", () => {
  /** The doors once two providers' issuers are listed. */
  const LISTED: DoorsEnv = { ...doorsEnv,
    FOREIGN_ISSUERS: JSON.stringify(["https://auth.openai.com", "https://other.example"]) };

  it("is the owner issuer's subject as it stands", async () => {
    expect(await ownerOf(doorsEnv, ISSUER, "user_01H")).toBe("user_01H");
  });

  it("is namespaced by a listed foreign issuer, so two issuers' subjects never meet",
     async () => {
    const chatgpt = await ownerOf(LISTED, "https://auth.openai.com", "user_01H");
    expect(chatgpt).toBe("iss-734d5d728a1e07b3a95ea2cb5c1b72d9-user_01H");
    expect(chatgpt).not.toBe(await ownerOf(LISTED, "https://other.example", "user_01H"));
    expect(await ownerOf(LISTED, "https://auth.openai.com", "a:b")).toMatch(/-a%3Ab$/);
  });

  it.each([
    ["the owner issuer with a trailing slash", `${ISSUER}/`],
    ["the owner issuer's host in capitals", "https://UPSTREAM.test"],
    ["an issuer no one has listed", "https://auth.openai.com"],
    ["a listed issuer with a trailing slash", "https://auth.openai.com/"],
  ])("refuses %s loudly, never a new owner", async (_what, issuer) => {
    // The unlisted issuer against today's empty list; the rest against a list with two.
    const environment = issuer === "https://auth.openai.com" ? doorsEnv : LISTED;
    await expect(ownerOf(environment, issuer, "user_01H"))
      .rejects.toThrow("is neither the owner issuer nor a listed one");
  });

  it("refuses a foreign list that is malformed or names the owner issuer", async () => {
    for (const list of ["", "{}", "[1]", "[\"http://x.example\"]",
                        `["${ISSUER}"]`, "[\"https://a.example\",\"https://a.example\"]"]) {
      await expect(ownerOf({ ...doorsEnv, FOREIGN_ISSUERS: list }, "https://a.example", "u"))
        .rejects.toThrow("FOREIGN_ISSUERS");
    }
  });

  it.each([
    ["the owner namespace's prefix", "iss-0123-user"],
    ["a colon", "user:1"],
    ["a rehearsal's name", "rehearsal-r1-0123456789abcdef01234567"],
    ["the rehearsals' prefix, though no rehearsal's name", "rehearsal-x"],
    ["blank", ""],
  ])("refuses an owner issuer's subject holding %s", async (_what, subject) => {
    await expect(ownerOf(doorsEnv, ISSUER, subject)).rejects.toThrow();
  });

  it("fails loudly before the owner issuer is configured", async () => {
    for (const issuer of ["not-configured", "http://upstream.test", ""]) {
      await expect(ownerOf({ ...doorsEnv, OWNER_ISSUER: issuer }, ISSUER, "alice"))
        .rejects.toThrow("OWNER_ISSUER");
    }
  });
});

describe("a forged owner, caller or origin in the request", () => {
  it("is ignored on /mcp: the call is the token's owner's alone", async () => {
    const alice = owner();
    const bob = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    await unseen(alice);
    const response = await call(new Request(url(`/mcp?owner=${bob}&caller=${bob}`), {
      method: "POST",
      headers: { ...FORGED, "X-Owner": bob, Authorization: `Bearer ${tokens.access_token}`,
                 "Content-Type": "application/json", Accept: "application/json, text/event-stream",
                 "MCP-Protocol-Version": "2025-11-25" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
        name: "agents_list", arguments: {}, owner: bob, _meta: { owner: bob } } }),
    }));
    expect(answerOf((await rpcBody(response))["result"])).toMatchObject({ agents: [] });
    expect(await reached(alice)).toBe(true);
    expect(await reached(bob)).toBe(false);
  });

  it("is refused as an argument, never taken", async () => {
    const alice = owner();
    const bob = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    for (const field of ["owner", "caller", "origin"]) {
      const response = await legacyPost(tokens.access_token, {
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "collection_get", arguments: { collection: "c", row_id: "r",
                                                       [field]: bob } } });
      expect(await rpcBody(response)).toMatchObject({ result: { isError: true } });
    }
    expect(await reached(bob)).toBe(false);
  });

  it("is ignored on /api", async () => {
    const alice = owner();
    const bob = owner();
    const { key } = await mintKeyFor(alice);
    const response = await call(new Request(url(`/api/tools/agents_list?owner=${bob}`), {
      method: "POST", headers: { ...FORGED, "X-Owner": bob, Authorization: `Bearer ${key}`,
                                 "Content-Type": "application/json" }, body: "{}" }));
    expect(response.status).toBe(200);
    expect(await reached(bob)).toBe(false);
  });

  it("is ignored on the owner surface", async () => {
    const alice = owner();
    const bob = owner();
    const { token, session } = await mintKeyFor(alice);
    const response = await appPost("keys", token, session, {
      name: "forged", owner: bob, caller: bob },
      { ...FORGED, "X-Owner": bob });
    expect(response.status).toBe(200);
    const { key_id } = await response.json<{ key_id: string }>();
    expect(await env.DIRECTORY.get(`k:${key_id}`, { type: "json" }))
      .toMatchObject({ o: alice });
    expect(await reached(bob)).toBe(false);
  });
});

describe("one owner's credential", () => {
  it("never reaches another owner's object", async () => {
    const alice = owner();
    const bob = owner();
    const client = await registerClient();
    const aliceTokens = await connect(client, { owner: alice });
    const bobTokens = await connect(client, { owner: bob });
    const filed = new Map<string, string>();
    for (const [tokens, who] of [[aliceTokens, alice], [bobTokens, bob]] as const) {
      const response = await legacyPost(tokens.access_token, { jsonrpc: "2.0", id: 1,
        method: "tools/call", params: { name: "agent_register", arguments: {
          display_name: who, delivery_method: "pull" } } });
      filed.set(who, (answerOf((await rpcBody(response))["result"]) as { card_id: string })
        .card_id);
    }
    // Each card is in its own owner's object alone.
    for (const [who, other] of [[alice, bob], [bob, alice]] as const) {
      expect((await pending(who, filed.get(who)))!.request["display_name"]).toBe(who);
      expect(await pending(other, filed.get(who))).toBeUndefined();
    }
  });
});
