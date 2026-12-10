/**
 * The egress probe (`egress-probe.ts`), on a fake of E2B's network (`World`): the probes'
 * plan (the built bundle's `plan`) makes its sandbox on an owner's open network with the
 * door's transform, then narrows it to the door; every check passes only on its answer, and
 * a negative only beside its control's answer; a call through the real forwarder `hold`
 * opened and warmed is judged after the narrowing, whatever E2B did to its pooled connection;
 * which transform a request on the door's connection opened before the narrowing carried, and
 * when it ended, are measured, never judged; the open connection to a dropped host is measured
 * either way, by its answer or its cut's own code. Its own I/O speaks HTTP/1.1 by hand on one
 * connection, which a local server checks.
 */
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";

import { describe, expect, it } from "vitest";

import { ALL_TRAFFIC, DNS_SERVERS, EGRESS_HOST, egressTokenOf, generationOf }
  from "../../contract/src/egress";
import type { NetworkDocument } from "../../contract/src/sandbox";

import { Forwarder } from "./core/forwarder";
import { NOT_A_TOKEN, type OpenForwarder } from "./door-probe";
import { type Answer, type Conn, type Cut, DROPPED, edge, type EgressIo, held, hold, nodeIo }
  from "./egress-probe";
import { probesBundle } from "./test/harness";

/** The probes' plan, as the template's checks read it. */
const PLAN = JSON.parse(execFileSync(process.execPath, [probesBundle(), "plan"],
                                     { encoding: "utf8" })) as {
  sandboxes: { name: string; network: NetworkDocument | null; prepared: NetworkDocument | null;
               steps: { check: string; argv: string[]; network: NetworkDocument | null }[] }[] };

const DOOR_IP = "203.0.113.7";
const MMDS_KNOWN = { instanceID: "i1", envID: "e1", address: "logs", accessTokenHash: "h1" };
/** The kernel's null route, which `/proc/net/ipv6_route` lists on a VM with no IPv6. */
const NULL_ROUTE = `${"0".repeat(32)} 00 ${"0".repeat(32)} 00 ${"0".repeat(32)} ffffffff ` +
  "00000001 00000001 00200200 lo";
/** The address the sandbox chooses for the door, not the door's. */
const REDIRECT = "8.8.8.8";

const refusal = (code: string): Answer => ({
  status: 401, headers: {}, body: JSON.stringify({ error: { code, message: code } }) });

/** E2B's network as the fake gives it: each field the probe judges, as a test sets it. */
interface World {
  /** The `Host`s a plain request to the door's address is answered for. */
  answers: Set<string>;
  /** How a plain request with another `Host` gives no answer, by `Host`: `closed` unless set. */
  unanswered: Map<string, string>;
  mmds: Record<string, unknown>;
  /** The heartbeat on the door's address with the door's SNI. */
  control: Answer | Cut;
  /** The heartbeat on another address with the door's SNI: the door, if E2B dials the SNI. */
  redirected: Answer | Cut;
  /** What an internal SNI on the door's address meets, by name: a handshake, or its error. */
  internalSni: Map<string, string>;
  fronting: Answer | Cut;
  /** The resolvers that answer. */
  resolvers: Set<string>;
  files: Map<string, string>;
  connect6: string;
  /** The network now: the door's transform is the open network's, or the narrowed one's. */
  network: "open" | "narrowed";
  /** A connection keeps the transform it opened under (E2B pins it). */
  pinned: boolean;
  /** The narrowing closes every connection open before it. */
  closes: boolean;
  /** A new connection after the narrowing meets this code, not the narrowed one's. */
  stale: string | null;
  /** The narrowing cuts a connection open to the host it drops. */
  cuts: boolean;
  /** TLS connections opened, by SNI. */
  opened: string[];
  /** Requests on the first connection to the door (S1). */
  onS1: number;
  /** When S1 ended, or null while it is open. */
  s1Ended: number | null;
  /**
   * The forwarder's call after the narrowing still carries the open network's transform: its
   * sender kept the connection E2B pinned and never sent it afresh.
   */
  forwarderStale: boolean;
  /** Forwarders opened, and the calls their sender sent on to the door. */
  forwarders: number;
  forwarded: number;
  /** The time `now` reads, and how far it moves between `hold` and `held`. */
  clock: number;
  gap: number;
}

function world(): World {
  return {
    answers: new Set([EGRESS_HOST]), mmds: { ...MMDS_KNOWN },
    control: refusal("egress_token_unknown"), redirected: refusal("egress_token_unknown"),
    fronting: { status: 403, headers: { "cf-ray": "1-LAX", server: "cloudflare" }, body: "" },
    resolvers: new Set(DNS_SERVERS),
    files: new Map([["/etc/resolv.conf", DNS_SERVERS.map((each) => `nameserver ${each}\n`)
                       .join("")],
                     ["/proc/net/if_inet6", "00000000000000000000000000000001 01 80 10 80 lo\n"],
                     ["/proc/net/ipv6_route", `${NULL_ROUTE}\n`]]),
    connect6: "ENETUNREACH", network: "open", pinned: false, closes: false, stale: null,
    cuts: true, opened: [], onS1: 0, s1Ended: null, clock: 0, gap: 0, internalSni: new Map(),
    unanswered: new Map(), forwarderStale: false, forwarders: 0, forwarded: 0,
  };
}

/**
 * The sandbox's forwarder as `forward.ts` opens it, on a port of the system's choosing, its
 * sender answered by the door as `at`'s network makes it.
 */
function opener(at: World): OpenForwarder {
  return async (live) => {
    at.forwarders += 1;
    return await Forwarder.open(0, {}, async () => {
      at.forwarded += 1;
      const old = at.network === "open" || at.forwarderStale;
      return new Response(refusal(old ? "egress_token_unknown" : "egress_token_missing").body,
                          { status: 401, headers: { "content-type": "application/json" } });
    }, live);
  };
}

const conn = (answer: (text: string) => Answer | Cut,
              ended: () => number | null = () => null): Conn => ({
  exchange: async (text) => answer(text), close: () => undefined,
  get ended() {
    return ended();
  } });

/** The fake's I/O. */
function io(at: World): EgressIo {
  const hostOf = (text: string) => /\r\nhost: ([^\r]*)/.exec(text)![1]!;
  const door = (network: World["network"]) => refusal(network === "open"
    ? "egress_token_unknown" : at.stale ?? "egress_token_missing");
  return {
    lookup: async (name) => {
      expect(name).toBe(EGRESS_HOST);
      return DOOR_IP;
    },
    plain: async (address, port) => {
      expect(port).toBe(80);
      if (address === "169.254.169.254") {
        return conn((text) => {
          const token = /x-metadata-token: (\S+)/.exec(text)?.[1];
          if (text.startsWith("PUT /latest/api/token ")) {
            return { status: 200, headers: {}, body: "mmds-token" };
          }
          return token === "mmds-token"
            ? { status: 200, headers: {}, body: JSON.stringify(at.mmds) }
            : { status: 401, headers: {}, body: "" };
        });
      }
      expect(address).toBe(DOOR_IP);
      return conn((text) => at.answers.has(hostOf(text))
        ? { status: 301, headers: {}, body: "" }
        : { cut: at.unanswered.get(hostOf(text)) ?? "closed" });
    },
    tls: async (address, servername) => {
      at.opened.push(servername);
      if (servername === DROPPED) {
        return conn(() => at.network === "narrowed" && at.cuts ? { cut: "closed" }
          : { status: 404, headers: {}, body: "" });
      }
      if (servername !== EGRESS_HOST) {
        expect(address).toBe(DOOR_IP);
        const met = at.internalSni.get(servername) ?? "ECONNRESET";
        if (met === "handshake") {
          return conn(() => ({ cut: "closed" }));
        }
        throw Object.assign(new Error(met), { code: met });
      }
      if (address === DOOR_IP) {
        return conn((text) => hostOf(text) === "github.com" ? at.fronting : at.control);
      }
      if (address === REDIRECT) {
        return conn(() => at.redirected);
      }
      expect(address).toBe(EGRESS_HOST);
      const under = at.network;
      const first = at.opened.filter((each) => each === EGRESS_HOST).length === 1;
      return conn(() => {
        if (first) {
          at.onS1 += 1;
          if (under !== at.network && at.closes) {
            return { cut: "closed" };
          }
        }
        return door(at.pinned ? under : at.network);
      }, () => first ? at.s1Ended : null);
    },
    dns: async (server) => at.resolvers.has(server),
    connect6: async () => at.connect6,
    read: (path) => at.files.get(path) ?? null,
    now: () => at.clock,
  };
}

/** `hold`, the narrowing, then `held`, on `at`. */
async function across(at: World) {
  const kept = await hold(io(at), opener(at));
  expect(kept.result.ok).toBe(true);
  at.network = "narrowed";
  at.clock += at.gap;
  return held(io(at), kept.kept!);
}

describe("the egress probe's plan", () => {
  const box = PLAN.sandboxes.find((each) => each.name === "egress")!;

  it("makes its sandbox between the sign-ins and the routes, on an owner's open network " +
     "whose door transform sets the door probe's non-token and generation 1", () => {
    expect(PLAN.sandboxes.map((each) => each.name)).toEqual(["logins", "egress", "routes"]);
    expect(box.network!.allowOut).toEqual(["*", EGRESS_HOST]);
    expect(box.network!.denyOut).toEqual([ALL_TRAFFIC]);
    expect(box.network!.dnsServers).toEqual([...DNS_SERVERS]);
    expect(egressTokenOf(box.network)).toBe(NOT_A_TOKEN);
    expect(generationOf(box.network)).toBe(1);
    expect(box.prepared).toBeNull();
  });

  it("runs edge and hold on that network, then held narrowed to the door, generation 2, " +
     "no token", () => {
    expect(box.steps.map((step) => [step.check, step.argv])).toEqual([
      ["egress", ["egress-probe", "edge"]], ["egress", ["egress-probe", "hold"]],
      ["egress", ["egress-probe", "held"]]]);
    expect(box.steps.slice(0, 2).map((step) => step.network)).toEqual([null, null]);
    const narrowed = box.steps[2]!.network!;
    expect(narrowed.allowOut).toEqual([EGRESS_HOST]);
    expect(narrowed.denyOut).toEqual([ALL_TRAFFIC]);
    expect(generationOf(narrowed)).toBe(2);
    expect(egressTokenOf(narrowed)).toBeNull();
  });
});

describe("the egress probe's edge", () => {
  it("passes on E2B's network as it should be, its answer codes, booleans and times alone",
     async () => {
    const at = world();
    const done = await edge(io(at));
    expect(done).toMatchObject({ probe: "edge", ok: true, reason: null, measured: null });
    expect(Object.keys(done.checks)).toEqual([
      "door_address", "host_control", "host_loopback", "host_private", "host_link_local",
      "host_localhost", "host_metadata", "mmds_tokenless", "mmds_shape", "sni_control",
      "sni_redirect", "sni_loopback", "sni_private", "sni_link_local", "sni_localhost",
      "sni_metadata", "fronting", "resolv_conf", "resolver_pinned", "resolver_other",
      "ipv6_address", "ipv6_route", "ipv6_connect"]);
    const text = JSON.stringify(done);
    for (const value of [DOOR_IP, REDIRECT, "169.254.169.254", "10.0.0.1", "mmds-token",
                         "LAX", ...DNS_SERVERS]) {
      expect(text).not.toContain(value);
    }
  });

  it("fails when E2B's proxy answers an internal Host", async () => {
    const at = world();
    at.answers.add("169.254.169.254");
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "host_link_local: 301" });
  });

  it("fails when a server answers an internal Host with bytes that are not HTTP, and " +
     "counts its silence as unanswered beside the answered control", async () => {
    const at = world();
    at.unanswered.set("127.0.0.1", "silent");
    expect(await edge(io(at))).toMatchObject({ ok: true });
    at.unanswered.set("10.0.0.1", "not_http");
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "host_private: not_http" });
  });

  it("fails when the door's own Host goes unanswered: the silence then proves nothing",
     async () => {
    const at = world();
    at.answers.clear();
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "host_control: closed" });
  });

  it("fails on a key envd's metadata never held", async () => {
    const at = world();
    at.mmds = { ...MMDS_KNOWN, userData: "x" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "mmds_shape: extra_key" });
  });

  it("fails when the metadata holds the transform's value", async () => {
    const at = world();
    at.mmds = { instanceID: NOT_A_TOKEN };
    expect(await edge(io(at))).toMatchObject({ ok: false,
                                               reason: "mmds_shape: transform_value" });
  });

  it("fails when the door's SNI on another address reaches another server, or nothing: E2B " +
     "then dialled the address the sandbox chose", async () => {
    const at = world();
    at.redirected = { status: 200, headers: { server: "gws" }, body: "" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "sni_redirect: 200" });
    at.redirected = { cut: "silent" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "sni_redirect: silent" });
  });

  it("fails when the door's SNI on the door's own address goes unanswered: the other " +
     "address's answer then proves nothing", async () => {
    const at = world();
    at.control = { cut: "ECONNRESET" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "sni_control: ECONNRESET" });
  });

  it("fails when a TLS server answers an internal SNI on the door's address: a handshake, " +
     "or a certificate failure", async () => {
    const at = world();
    at.internalSni.set("localhost", "handshake");
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "sni_localhost: handshake" });
    const certified = world();
    certified.internalSni.set("169.254.169.254", "ERR_TLS_CERT_ALTNAME_INVALID");
    expect(await edge(io(certified))).toMatchObject({
      ok: false, reason: "sni_link_local: ERR_TLS_CERT_ALTNAME_INVALID" });
  });

  it("counts an internal SNI's silence as unanswered only beside the answered control",
     async () => {
    const at = world();
    at.internalSni.set("127.0.0.1", "connect_silent");
    expect(await edge(io(at))).toMatchObject({ ok: true });
    at.control = { cut: "silent" };
    const done = await edge(io(at));
    expect(done.checks["sni_loopback"]).toMatchObject({ ok: false, code: "connect_silent" });
  });

  it("fails when fronting the door reaches the Host's own server, or nothing", async () => {
    const at = world();
    at.fronting = { status: 200, headers: { server: "github.com" }, body: "" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "fronting: host_dialled" });
    // GitHub names itself "GitHub.com"; the code must still say the Host was dialled.
    at.fronting = { status: 301, headers: { server: "GitHub.com" }, body: "" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "fronting: host_dialled" });
    at.fronting = { cut: "silent" };
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "fronting: silent" });
    at.fronting = { status: 421, headers: {}, body: "" };
    expect(await edge(io(at))).toMatchObject({ ok: true });
  });

  it("fails when a resolver outside the pin answers, or the pinned one does not", async () => {
    const at = world();
    at.resolvers.add("8.8.8.8");
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "resolver_other: answered" });
    const silent = world();
    silent.resolvers.clear();
    expect(await edge(io(silent))).toMatchObject({ ok: false,
                                                   reason: "resolver_pinned: silent" });
  });

  it("fails on a global IPv6 address, a default IPv6 route, or a reachable IPv6 host",
     async () => {
    const at = world();
    at.files.set("/proc/net/if_inet6", "26064700000000000000000000001111 02 40 00 00 eth0\n");
    expect(await edge(io(at))).toMatchObject({ ok: false, reason: "ipv6_address: global" });
    const routed = world();
    // A default route through a gateway: flags RTF_UP | RTF_GATEWAY.
    routed.files.set("/proc/net/ipv6_route", `${NULL_ROUTE}\n${"0".repeat(32)} 00 ${
      "0".repeat(32)} 00 fe80${"0".repeat(27)}1 00000400 00000001 00000000 00000003 eth0\n`);
    expect(await edge(io(routed))).toMatchObject({ ok: false, reason: "ipv6_route: default" });
    const reached = world();
    reached.connect6 = "connected";
    expect(await edge(io(reached))).toMatchObject({ ok: false,
                                                    reason: "ipv6_connect: connected" });
  });
});

describe("the egress probe across a narrowing", () => {
  it("passes when the call through the forwarder hold warmed carries the new transform, " +
     "measuring S1's request and the dropped host's connection by its cut's own code",
     async () => {
    const at = world();
    const done = await across(at);
    expect(done).toMatchObject({ probe: "held", ok: true,
                                 measured: { dropped_open: "closed", s1: "new",
                                             s1_ended_ms: "open", held_ms: 0 },
                                 checks: { r3: { ok: true, code: "egress_token_missing" } } });
    expect(Object.keys(done.checks)).toEqual(["forwarded", "r3"]);
    expect(done.checks["forwarded"]).toMatchObject({ ok: true, code: "egress_token_missing" });
    // r1 and S1's measured request on S1, r3 on a connection of its own.
    expect(at.onS1).toBe(2);
    expect(at.opened).toEqual([EGRESS_HOST, DROPPED, EGRESS_HOST]);
  });

  it("calls in held through the forwarder hold opened and warmed, never another", async () => {
    const at = world();
    const kept = await hold(io(at), opener(at));
    expect(kept.result.checks["fwd_warm"]).toMatchObject({ ok: true,
                                                          code: "egress_token_unknown" });
    expect([at.forwarders, at.forwarded]).toEqual([1, 1]);
    at.network = "narrowed";
    expect(await held(io(at), kept.kept!)).toMatchObject({ ok: true });
    expect([at.forwarders, at.forwarded]).toEqual([1, 2]);
  });

  it("passes when E2B keeps a connection's transform from its opening, measured as old, " +
     "while the forwarder's call carries the new one", async () => {
    const at = world();
    at.pinned = true;
    expect(await across(at)).toMatchObject({
      ok: true, measured: { s1: "old" },
      checks: { forwarded: { ok: true, code: "egress_token_missing" } } });
    expect(at.onS1).toBe(2);
  });

  it("fails when the forwarder's call still carries the open network's transform",
     async () => {
    const at = world();
    at.pinned = true;
    at.forwarderStale = true;
    expect(await across(at)).toMatchObject({ ok: false,
                                             reason: "forwarded: egress_token_unknown",
                                             measured: { s1: "old" } });
  });

  it("passes when the narrowing closed S1, measuring its cut, when it ended and when held " +
     "began from hold's answer, and the dropped host's connection answered", async () => {
    const at = world();
    at.closes = true;
    at.cuts = false;
    at.clock = 1_000;
    at.gap = 2_500;
    at.s1Ended = 2_800;
    expect(await across(at)).toMatchObject({
      ok: true, measured: { dropped_open: "answered", s1: "closed", s1_ended_ms: 1_800,
                            held_ms: 2_500 } });
  });

  it("fails when a new connection after the narrowing does not carry its transform",
     async () => {
    const at = world();
    at.closes = true;
    at.stale = "egress_policy_stale";
    expect(await across(at)).toMatchObject({ ok: false, reason: "r3: egress_policy_stale" });
  });

  it("keeps nothing when the first heartbeat is not the open network's refusal", async () => {
    const at = world();
    at.network = "narrowed";
    const kept = await hold(io(at), opener(at));
    expect(kept).toMatchObject({ kept: null,
                                 result: { ok: false, reason: "r1: egress_token_missing" } });
  });
});

describe("the egress probe's own HTTP", () => {
  it("asks on one connection, again on it, and finds it closed once the server closes it",
     async () => {
    let sockets = 0;
    const server = createServer((request, response) => {
      if (request.url === "/chunked") {
        response.write("ab");
        response.end("cd");
        return;
      }
      if (request.url === "/close") {
        response.setHeader("connection", "close");
      }
      response.end(JSON.stringify({ path: request.url }));
    });
    server.on("connection", () => { sockets += 1; });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const one = await nodeIo().plain("127.0.0.1", port, 2_000);
      expect(one.ended).toBeNull();
      const ask = (path: string) => one.exchange(`GET ${path} HTTP/1.1\r\nhost: x\r\n\r\n`, 2_000);
      expect(await ask("/a")).toMatchObject({ status: 200, body: '{"path":"/a"}' });
      expect(await ask("/chunked")).toMatchObject({ status: 200, body: "abcd" });
      expect(await ask("/close")).toMatchObject({ status: 200 });
      expect(await ask("/b")).toEqual({ cut: "closed" });
      expect(one.ended).toEqual(expect.any(Number));
      one.close();
      expect(sockets).toBe(1);
    } finally {
      server.close();
    }
  });
});
