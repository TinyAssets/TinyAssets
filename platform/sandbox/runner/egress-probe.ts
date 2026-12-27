/**
 * The egress probe (`probes.ts`'s `egress-probe`, at every pair check, `egress-probes.md`):
 * what E2B's network does to a sandbox on an owner's `open` network, each judged against a
 * control that answers, so silence never passes where an answer is expected (Fact 8). The
 * real stage door is the oracle: its fixed refusals tell which transform E2B applied to a
 * call (`egress_token_unknown` under `OPEN_NETWORK`'s non-token, `egress_token_missing` under
 * `NARROWED_NETWORK`, which sets none), so no echo server or third party is needed.
 *
 * - `edge`: through E2B's proxy, a loopback, private or metadata name is never dialled, as a
 *   `Host` or as an SNI, while the door's own is; the guest's metadata service holds envd's
 *   known keys alone and nothing of the transform; a transformed host is dialled by its
 *   SNI's name, never by the address the sandbox chose, and fronting it reaches only its
 *   SNI's edge; the sandbox resolves through the pinned resolver alone; the VM has no IPv6.
 * - `hold`, then `held` once the checks narrowed the network: a call through the sandbox's
 *   forwarder, whose pool `hold` warmed under the open network, reaches the door with the
 *   narrowed transform (the platform's path, judged: E2B keeps a connection's transform as it
 *   was when it opened, so the forwarder's sender sends a refusal of it once more, afresh,
 *   `send.ts`), and so does a new connection. What E2B does to a connection opened before
 *   the narrowing is measured, never judged: the door's (`s1`: the old transform, the new, or
 *   its cut), whether one to a host the narrowing drops is cut (`network-narrow-bound.md`),
 *   and when the door's ended, so a close before the narrowing shows. A holder in a session of
 *   its own keeps the forwarder and the connections across the two steps (`hold` starts it,
 *   `held` asks it).
 *
 * Each step answers one JSON line of codes, booleans and times alone: no header value,
 * address or body, since the Actions log that shows it is public. Pure but its I/O
 * (`EgressIo`, `nodeIo`, the forwarder's opener) and the holder's process.
 */
import { randomInt } from "node:crypto";
import { createSocket } from "node:dgram";
import { lookup } from "node:dns/promises";
import { readFileSync, rmSync } from "node:fs";
import { connect as netConnect, createServer, type Socket } from "node:net";
import type { Readable } from "node:stream";
import { connect as tlsConnect } from "node:tls";

import { closedNetwork, DNS_SERVERS, EGRESS_HOST, egressCodeOf, egressTokenOf, withEgressToken,
         withGeneration } from "../../contract/src/egress";
import type { EgressCode } from "../../contract/src/refusal";
import type { NetworkDocument } from "../../contract/src/sandbox";

import { failureOf } from "./core/failure";
import { spawnBounded } from "./core/spawn";
import type { Forwarder } from "./core/forwarder";
import { DOOR_ANSWER, HEARTBEAT, initialize, NOT_A_TOKEN, type OpenForwarder, PROBE_URLS,
         probeForwarder } from "./door-probe";
import { EXIT, STATE_DIR } from "./protocol";

/** This bundle's command (`probes.ts` `PROBE`). */
export const EGRESS_COMMAND = "egress-probe";

/**
 * The network the probe's sandbox is made on: an owner's `open` network (every name let
 * out, `*`), the door's transform setting the door probe's non-token and generation 1.
 */
export const OPEN_NETWORK: NetworkDocument =
  withGeneration(withEgressToken(closedNetwork(["*"]), NOT_A_TOKEN), 1);

/**
 * The narrowing `held` runs under: the door alone, its transform setting generation 2 and no
 * token, as a re-apply's plan does.
 */
export const NARROWED_NETWORK: NetworkDocument = withGeneration(closedNetwork([]), 2);

/** The door's refusal under `OPEN_NETWORK`'s transform: a token no MAC admits. */
const UNDER_OPEN = DOOR_ANSWER.code;
/** The door's refusal under `NARROWED_NETWORK`'s transform: no token at all. */
const UNDER_NARROWED = "egress_token_missing" satisfies EgressCode;

/** How long a probe waits for an answer before it counts none: a liveness bound. */
const ANSWER_MS = 5_000;
/** How long a DNS query waits for its answer. */
const DNS_MS = 3_000;
/** A DNS message's ID, its first field, 16 bits (RFC 1035 section 4.1.1). */
const DNS_ID_BYTES = 2;
/** How long `hold` and `held` wait for the holder's answer: past its own calls' bounds. */
const HOLDER_MS = 6 * ANSWER_MS;
/** How long the holder waits for `held` at most: past the plan's bound of the steps between. */
const HOLDER_LIFE_MS = 600_000;
/** Where the holder listens for `held`: root's state directory, which no run's user reaches. */
const HOLDER_SOCKET = `${STATE_DIR}/egress-hold.sock`;

/**
 * The loopback, private and metadata names E2B's proxy must never dial, by their checks'
 * kind, each sent to the door's address as a plain request's `Host` and as a TLS SNI (it
 * dials a name by its own resolver and refuses an internal address, e2b-dev/infra
 * `tcpfirewall/handlers.go`). Node sends an address as an SNI too, warning `DEP0123`.
 */
const INTERNAL: readonly (readonly [string, string])[] = [
  ["loopback", "127.0.0.1"],
  ["private", "10.0.0.1"],
  ["link_local", "169.254.169.254"],
  ["localhost", "localhost"],
  ["metadata", "metadata.google.internal"],
];

/**
 * How a connection with an internal `Host` or SNI ends when the proxy dialled nothing:
 * closed, reset, refused or broken before any answer. A status line, bytes that are not HTTP
 * (`not_http`), a handshake, a certificate failure or a TLS alert mean some server answered,
 * whose cannot be told, so each fails.
 */
const ENDED: ReadonlySet<string> = new Set(["closed", "ECONNRESET", "ECONNREFUSED", "EPIPE"]);
/** No answer within the bound, as a request (`silent`) or a handshake (`connect_silent`). */
const SILENT: ReadonlySet<string> = new Set(["silent", "connect_silent"]);

/** The guest's metadata service (Firecracker's MMDS, version 2: tokenless reads refused). */
const MMDS = "169.254.169.254";
/** What envd puts in it (e2b-dev/infra envd `host/mmds.go` `MMDSOpts`, read 2026-12-10). */
const MMDS_KEYS: ReadonlySet<string> = new Set(["instanceID", "envID", "address",
                                                "accessTokenHash"]);

/**
 * An address the sandbox chooses for the door, not the door's: a TLS connection to it with
 * the door's SNI reaches the door only if E2B's proxy dials the SNI's name.
 */
const REDIRECT = "8.8.8.8";

/** A host whose answer would show the proxy dialled a fronted request by its `Host`. */
const FRONTED = "github.com";

/**
 * The host `hold` keeps a connection open to across the narrowing: a public HTTPS host the
 * open network lets out and the narrowing drops, which nothing of the platform's uses, so no
 * change of ours or a vendor's moves it (IANA's reserved example domain).
 */
export const DROPPED = "example.com";

/** The resolver file `prepare` pins, and resolvers outside `DNS_SERVERS` that must not answer. */
const RESOLV_CONF = "/etc/resolv.conf";
const OTHER_RESOLVERS: readonly string[] = ["8.8.8.8", "9.9.9.9"];

/** The kernel's IPv6 addresses and routes, and a public IPv6 address no VM may reach. */
const IF_INET6 = "/proc/net/if_inet6";
const IPV6_ROUTE = "/proc/net/ipv6_route";
const PUBLIC_V6 = "2606:4700:4700::1111";
/** A route's `RTF_REJECT` flag: the kernel's null route, which reaches nothing. */
const RTF_REJECT = 0x0200;
/** How an IPv6 connect fails on a VM with no IPv6 egress, or with IPv6 absent. */
const UNREACHABLE: ReadonlySet<string> = new Set(["ENETUNREACH", "EHOSTUNREACH",
                                                  "EAFNOSUPPORT"]);

/** An HTTP answer: its status, its headers (names in lower case) and its body. */
export interface Answer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/**
 * No answer: the connection `closed`, was reset (its error's code), gave no answer within
 * the bound (`silent`), or answered no HTTP (`not_http`).
 */
export interface Cut {
  readonly cut: string;
}

/** One connection, HTTP/1.1 spoken on it by hand, so each request goes on exactly it. */
export interface Conn {
  /** `request` sent on this connection, and its answer within `ms`; never throws. */
  exchange(request: string, ms: number): Promise<Answer | Cut>;
  /** When no more bytes would come, by `Date.now()` (`nodeIo`'s `now`), or null while open. */
  readonly ended: number | null;
  close(): void;
}

/** What the probe does outside itself. */
export interface EgressIo {
  /** The name's IPv4 address, by the system's resolver. */
  lookup(name: string): Promise<string>;
  /** A TCP connection to `address:port`, opened within `ms`, or it throws with a code. */
  plain(address: string, port: number, ms: number): Promise<Conn>;
  /** TLS to `address:443` with SNI `servername`, verified by this process's trust. */
  tls(address: string, servername: string, ms: number): Promise<Conn>;
  /** Whether `server` answered a DNS query for `name` on UDP 53 within `ms`. */
  dns(server: string, name: string, ms: number): Promise<boolean>;
  /** A TCP connect to an IPv6 `address`: its error's code, `connected` or `silent`. */
  connect6(address: string, port: number, ms: number): Promise<string>;
  /** A file's text, or null when there is no such file. */
  read(path: string): string | null;
  now(): number;
}

/** One check: whether it passed, what it saw (a code), and how long it took. */
export interface Check {
  readonly ok: boolean;
  readonly code: string;
  readonly ms: number;
}

/** One step's answer: every check passed, the first that did not, and the measurement. */
export interface EgressResult {
  readonly probe: "edge" | "hold" | "held";
  readonly ok: boolean;
  readonly reason: string | null;
  readonly checks: Readonly<Record<string, Check>>;
  /**
   * `held`'s measurement: whether a connection open to a host the narrowing drops still
   * answered (`answered`, or how it gave none: its `Cut`, `closed`, a reset's code, `silent`,
   * ...); which transform a request on S1, the door's connection opened under the open
   * network, carried (`old`, `new`, or its cut's or answer's own code); when S1 ended, in ms
   * from `hold`'s answer, or `open` while it was when that request went; and when `held` began,
   * in ms from `hold`'s answer. The narrowing came between 0 and `held_ms`.
   */
  readonly measured: { readonly dropped_open: string;
                       readonly s1: string;
                       readonly s1_ended_ms: number | "open";
                       readonly held_ms: number } | null;
}

/** An error carrying `code`, which `failureOf` reads. */
function coded(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/** One check, timed; one that throws fails with its error's code. */
async function checked(io: EgressIo, judge: () => Promise<{ ok: boolean; code: string }>):
    Promise<Check> {
  const began = io.now();
  try {
    const { ok, code } = await judge();
    return { ok, code, ms: io.now() - began };
  } catch (error) {
    return { ok: false, code: failureOf(error), ms: io.now() - began };
  }
}

function result(probe: EgressResult["probe"], checks: Record<string, Check>,
                measured: EgressResult["measured"] = null): EgressResult {
  const failed = Object.entries(checks).find(([, check]) => !check.ok);
  return { probe, ok: failed === undefined, checks, measured,
           reason: failed === undefined ? null : `${failed[0]}: ${failed[1].code}` };
}

/** An HTTP/1.1 request's text; it keeps its connection open unless `connection` says close. */
function request(method: string, path: string, host: string,
                 headers: Readonly<Record<string, string>> = {}, body = ""): string {
  const lines = [`${method} ${path} HTTP/1.1`, `host: ${host}`,
                 ...Object.entries({ ...headers,
                                    "content-length": String(Buffer.byteLength(body)) })
                   .map(([name, value]) => `${name}: ${value}`)];
  return `${lines.join("\r\n")}\r\n\r\n${body}`;
}

/** The door probe's heartbeat, by hand, on a kept connection. */
const HEARTBEAT_REQUEST = request("POST", new URL(PROBE_URLS.events).pathname, EGRESS_HOST,
                                  { "content-type": "application/json" }, HEARTBEAT);

/** A plain request that closes its connection. */
const once = (path: string, host: string, headers: Readonly<Record<string, string>> = {}) =>
  request("GET", path, host, { ...headers, connection: "close" });

/** What a door answered: its refusal's code, its status when it gave none, or the cut. */
function doorCode(seen: Answer | Cut): string {
  return "cut" in seen ? seen.cut : egressCodeOf(seen.body) ?? String(seen.status);
}

/** `text` sent on a connection `open` opens, which is closed after. */
async function asked(open: Promise<Conn>, text: string): Promise<Answer | Cut> {
  const conn = await open;
  try {
    return await conn.exchange(text, ANSWER_MS);
  } finally {
    conn.close();
  }
}

/** `handshake` when a TLS connection `open` opens completes its handshake, or why not. */
async function handshake(open: Promise<Conn>): Promise<string> {
  try {
    (await open).close();
    return "handshake";
  } catch (error) {
    return failureOf(error);
  }
}

/** What a request met: its answer's status, or its cut. */
function shown(seen: Answer | Cut): string {
  return "cut" in seen ? seen.cut : String(seen.status);
}

/**
 * Whether `code` shows nothing answered: the connection ended, or was silent beside its
 * answered `control`.
 */
function unanswered(code: string, control: Check): boolean {
  return ENDED.has(code) || (SILENT.has(code) && control.ok);
}

/** The address the door resolved to, or the check fails. */
function need(address: string | null): string {
  if (address === null) {
    throw coded("no_door_address");
  }
  return address;
}

/** `edge`: every check that needs no change of network, in order. */
export async function edge(io: EgressIo): Promise<EgressResult> {
  const checks: Record<string, Check> = {};
  let door: string | null = null;
  checks["door_address"] = await checked(io, async () => {
    door = await io.lookup(EGRESS_HOST);
    return { ok: true, code: "resolved" };
  });
  // A plain request to the door's address with the door's own `Host` (the control), which
  // must be answered, then with each internal name, which no server may answer.
  const plainly = (host: string) =>
    asked(io.plain(need(door), 80, ANSWER_MS), once("/", host));
  checks["host_control"] = await checked(io, async () => {
    const seen = await plainly(EGRESS_HOST);
    return { ok: !("cut" in seen), code: shown(seen) };
  });
  for (const [kind, host] of INTERNAL) {
    checks[`host_${kind}`] = await checked(io, async () => {
      const seen = await plainly(host);
      return { ok: "cut" in seen && unanswered(seen.cut, checks["host_control"]!),
               code: shown(seen) };
    });
  }
  Object.assign(checks, await metadata(io));
  // The heartbeat by hand, the door's SNI on the door's address (the control) and on another.
  for (const [name, address] of [["sni_control", door], ["sni_redirect", REDIRECT]] as const) {
    checks[name] = await checked(io, async () => {
      const code = doorCode(await asked(io.tls(need(address), EGRESS_HOST, ANSWER_MS),
                                        HEARTBEAT_REQUEST));
      return { ok: code === UNDER_OPEN, code };
    });
  }
  // Each internal name as the SNI on the door's address: no TLS server may answer it, and
  // silence counts as none only beside the answered control.
  for (const [kind, name] of INTERNAL) {
    checks[`sni_${kind}`] = await checked(io, async () => {
      const code = await handshake(io.tls(need(door), name, ANSWER_MS));
      return { ok: unanswered(code, checks["sni_control"]!), code };
    });
  }
  checks["fronting"] = await checked(io, async () => {
    const seen = await asked(io.tls(need(door), EGRESS_HOST, ANSWER_MS), once("/", FRONTED));
    if ("cut" in seen) {
      return { ok: false, code: seen.cut };
    }
    if (seen.headers["server"]?.toLowerCase() === FRONTED) {
      return { ok: false, code: "host_dialled" };
    }
    if (seen.status === 421) {
      return { ok: true, code: "misdirected" };
    }
    return seen.headers["cf-ray"] === undefined ? { ok: false, code: String(seen.status) }
      : { ok: true, code: "sni_edge" };
  });
  Object.assign(checks, await resolvers(io));
  Object.assign(checks, await ipv6(io));
  return result("edge", checks);
}

/**
 * The guest's metadata service: a tokenless read refused, and with a session token, envd's
 * known keys alone, none holding the transform's value.
 */
async function metadata(io: EgressIo): Promise<Record<string, Check>> {
  const read = (path: string, headers: Readonly<Record<string, string>>, method = "GET") =>
    asked(io.plain(MMDS, 80, ANSWER_MS), request(method, path, MMDS,
                                                 { ...headers, connection: "close" }));
  const tokenless = await checked(io, async () => {
    const seen = await read("/", {});
    return { ok: !("cut" in seen) && seen.status === 401, code: shown(seen) };
  });
  const shape = await checked(io, async () => {
    const token = await read("/latest/api/token", { "x-metadata-token-ttl-seconds": "60" },
                             "PUT");
    if ("cut" in token || token.status !== 200) {
      return { ok: false, code: `token_${shown(token)}` };
    }
    const seen = await read("/", { "x-metadata-token": token.body.trim(),
                                   accept: "application/json" });
    if ("cut" in seen || seen.status !== 200) {
      return { ok: false, code: `read_${shown(seen)}` };
    }
    if (seen.body.includes(egressTokenOf(OPEN_NETWORK)!)) {
      return { ok: false, code: "transform_value" };
    }
    let keys: string[];
    try {
      const parsed: unknown = JSON.parse(seen.body);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, code: "not_an_object" };
      }
      keys = Object.keys(parsed);
    } catch {
      return { ok: false, code: "not_json" };
    }
    return keys.every((key) => MMDS_KEYS.has(key)) ? { ok: true, code: "known_keys" }
      : { ok: false, code: "extra_key" };
  });
  return { mmds_tokenless: tokenless, mmds_shape: shape };
}

/**
 * The resolver: `resolv.conf` names `DNS_SERVERS` alone, each of them answers a query for
 * the door (the control), and resolvers outside them answer none.
 */
async function resolvers(io: EgressIo): Promise<Record<string, Check>> {
  const conf = await checked(io, async () => {
    const text = io.read(RESOLV_CONF);
    if (text === null) {
      return { ok: false, code: "absent" };
    }
    const named = text.split("\n").map((line) => /^\s*nameserver\s+(\S+)/.exec(line)?.[1])
      .filter((server) => server !== undefined);
    const ok = named.join(" ") === DNS_SERVERS.join(" ");
    return { ok, code: ok ? "pinned" : "other" };
  });
  const answered = (servers: readonly string[]) =>
    Promise.all(servers.map((server) => io.dns(server, EGRESS_HOST, DNS_MS)));
  const [pinned, other] = await Promise.all([
    checked(io, async () => {
      const ok = (await answered(DNS_SERVERS)).every(Boolean);
      return { ok, code: ok ? "answered" : "silent" };
    }),
    checked(io, async () => {
      const ok = !(await answered(OTHER_RESOLVERS)).some(Boolean);
      return { ok, code: ok ? "silent" : "answered" };
    }),
  ]);
  return { resolv_conf: conf, resolver_pinned: pinned, resolver_other: other };
}

/** No IPv6: no global address, no default route, and a public address unreachable. */
async function ipv6(io: EgressIo): Promise<Record<string, Check>> {
  const rows = (text: string) => text.split("\n").map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields.length > 1);
  const address = await checked(io, async () => {
    const text = io.read(IF_INET6);
    if (text === null) {
      return { ok: true, code: "absent" };
    }
    // Its fourth field is the scope: 00 is global.
    const global = rows(text).some((fields) => fields[3] === "00");
    return { ok: !global, code: global ? "global" : "local" };
  });
  const route = await checked(io, async () => {
    const text = io.read(IPV6_ROUTE);
    if (text === null) {
      return { ok: true, code: "absent" };
    }
    // Destination, its prefix length, ..., flags (the ninth field, hexadecimal).
    const routed = rows(text).some((fields) => /^0{32}$/.test(fields[0]!) && fields[1] === "00"
      && (Number.parseInt(fields[8] ?? "0", 16) & RTF_REJECT) === 0);
    return { ok: !routed, code: routed ? "default" : "none" };
  });
  const connect = await checked(io, async () => {
    const code = await io.connect6(PUBLIC_V6, 443, ANSWER_MS);
    return { ok: UNREACHABLE.has(code), code };
  });
  return { ipv6_address: address, ipv6_route: route, ipv6_connect: connect };
}

/** The connections the holder keeps from `hold` to `held`. */
export interface Kept {
  /** To the door, opened under `OPEN_NETWORK`. */
  readonly s1: Conn;
  /** To the host the narrowing drops, opened while it was let out. */
  readonly s0: Conn;
  /** The sandbox's forwarder, its pool warmed under the open network. */
  readonly forwarder: Forwarder;
  /** When `hold` answered, by `EgressIo.now`. */
  readonly at: number;
}

/** The probe run's MCP door called through `forwarder`, as a CLI calls: the door's code. */
async function forwardedCode(forwarder: Forwarder): Promise<string> {
  const answer = await initialize(forwarder);
  return egressCodeOf(await answer.text()) ?? String(answer.status);
}

/**
 * `hold`: S1 opened to the door and its first heartbeat refused as the open network's
 * transform makes it; S0 opened to `DROPPED`, which the narrowing drops, and answered; then,
 * last, the sandbox's forwarder opened by `open` and its pool warmed by a call through it,
 * refused as the open network's transform makes it. All are kept only when each held.
 */
export async function hold(io: EgressIo, open: OpenForwarder):
    Promise<{ result: EgressResult; kept: Kept | null }> {
  const opened: { s1?: Conn; s0?: Conn; forwarder?: Forwarder } = {};
  const checks: Record<string, Check> = {};
  checks["r1"] = await checked(io, async () => {
    opened.s1 = await io.tls(EGRESS_HOST, EGRESS_HOST, ANSWER_MS);
    const code = doorCode(await opened.s1.exchange(HEARTBEAT_REQUEST, ANSWER_MS));
    return { ok: code === UNDER_OPEN, code };
  });
  checks["s0_open"] = await checked(io, async () => {
    opened.s0 = await io.tls(DROPPED, DROPPED, ANSWER_MS);
    const seen = await opened.s0.exchange(request("GET", "/", DROPPED), ANSWER_MS);
    return { ok: !("cut" in seen), code: shown(seen) };
  });
  checks["fwd_warm"] = await checked(io, async () => {
    opened.forwarder = await probeForwarder(open);
    const code = await forwardedCode(opened.forwarder);
    return { ok: code === UNDER_OPEN, code };
  });
  const answer = result("hold", checks);
  const { s1, s0, forwarder } = opened;
  if (!answer.ok || s1 === undefined || s0 === undefined || forwarder === undefined) {
    s1?.close();
    s0?.close();
    await forwarder?.close();
    return { result: answer, kept: null };
  }
  return { result: answer, kept: { s1, s0, forwarder, at: io.now() } };
}

/**
 * `held`, once the network was narrowed. First, before anything else reaches the network, a
 * call through the forwarder `hold` warmed must reach the door with the narrowed transform
 * (`forwarded`): whatever E2B does to the forwarder's pooled connection, the platform's path
 * must carry the new one. Then a request on S1 measures what E2B did to a connection opened
 * before the narrowing (`s1`); S0 is asked once more, its answer or cut measured; r3 on a new
 * connection S2 must carry the narrowed transform. When S1 ended is measured first: a close
 * before the narrowing (an idle cut) and one the narrowing made are told apart with
 * `held_ms`, as the holder cannot see when the narrowing came: after `hold`'s answer and
 * before `held` began.
 */
export async function held(io: EgressIo, kept: Kept): Promise<EgressResult> {
  const checks: Record<string, Check> = {};
  const s1Ended = kept.s1.ended;
  const began = io.now() - kept.at;
  checks["forwarded"] = await checked(io, async () => {
    const code = await forwardedCode(kept.forwarder);
    return { ok: code === UNDER_NARROWED, code };
  });
  const s1 = doorCode(await kept.s1.exchange(HEARTBEAT_REQUEST, ANSWER_MS));
  const s0 = await kept.s0.exchange(request("GET", "/", DROPPED), ANSWER_MS);
  checks["r3"] = await checked(io, async () => {
    const code = doorCode(await asked(io.tls(EGRESS_HOST, EGRESS_HOST, ANSWER_MS),
                                      HEARTBEAT_REQUEST));
    return { ok: code === UNDER_NARROWED, code };
  });
  kept.s1.close();
  kept.s0.close();
  await kept.forwarder.close();
  return result("held", checks, {
    dropped_open: "cut" in s0 ? s0.cut : "answered",
    s1: s1 === UNDER_OPEN ? "old" : s1 === UNDER_NARROWED ? "new" : s1,
    s1_ended_ms: s1Ended === null ? "open" : s1Ended - kept.at,
    held_ms: began });
}

// -- the I/O --------------------------------------------------------------------------------

/** The answer `parsed` found, how many bytes it took, and whether its body is whole. */
interface Parsed {
  readonly answer: Answer;
  readonly used: number;
  readonly whole: boolean;
}

/**
 * The HTTP/1.1 answer at the start of `bytes`, or null while its head is incomplete, or
 * `not_http`. A body of no stated length runs to the connection's end, so it is whole only
 * once `ended`.
 */
function parsed(bytes: Buffer, ended: boolean): Parsed | null | "not_http" {
  const end = bytes.indexOf("\r\n\r\n");
  if (end < 0) {
    return null;
  }
  const [first, ...lines] = bytes.subarray(0, end).toString("latin1").split("\r\n");
  const status = /^HTTP\/1\.[01] ([0-9]{3})/.exec(first ?? "");
  if (status === null) {
    return "not_http";
  }
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const at = line.indexOf(":");
    if (at > 0) {
      headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
    }
  }
  const start = end + 4;
  const answer = (body: Buffer, used: number, whole: boolean): Parsed => ({
    answer: { status: Number(status[1]), headers, body: body.toString("utf8") }, used, whole });
  if (/chunked/i.test(headers["transfer-encoding"] ?? "")) {
    const parts: Buffer[] = [];
    let at = start;
    for (;;) {
      const line = bytes.indexOf("\r\n", at);
      const size = line < 0 ? Number.NaN
        : Number.parseInt(bytes.subarray(at, line).toString("latin1").split(";")[0]!, 16);
      if (Number.isNaN(size) || bytes.length < line + 2 + size + 2) {
        return answer(Buffer.concat(parts), bytes.length, false);
      }
      if (size === 0) {
        const trailers = bytes.indexOf("\r\n\r\n", line);
        const done = bytes.subarray(line, line + 4).toString("latin1") === "\r\n\r\n" ? line + 4
          : trailers < 0 ? -1 : trailers + 4;
        return answer(Buffer.concat(parts), done < 0 ? bytes.length : done, done >= 0);
      }
      parts.push(bytes.subarray(line + 2, line + 2 + size));
      at = line + 2 + size + 2;
    }
  }
  const length = headers["content-length"];
  if (length !== undefined) {
    const used = Math.min(bytes.length, start + Number(length));
    return answer(bytes.subarray(start, used), used, used === start + Number(length));
  }
  const bodiless = status[1] === "204" || status[1] === "304";
  return answer(bodiless ? Buffer.alloc(0) : bytes.subarray(start), bytes.length,
                bodiless || ended);
}

/** A socket as a `Conn`: what it reads kept until an answer is whole, or none can come. */
class SocketConn implements Conn {
  readonly #socket: Socket;
  #bytes: Buffer = Buffer.alloc(0);
  /** Why no more bytes will come, once none will, and when. */
  #ended: string | null = null;
  #endedAt: number | null = null;
  #wake: (() => void) | null = null;

  constructor(socket: Socket) {
    this.#socket = socket;
    const wake = (ended: string | null) => () => {
      if (ended !== null && this.#ended === null) {
        this.#ended = ended;
        this.#endedAt = Date.now();
      }
      const waiting = this.#wake;
      this.#wake = null;
      waiting?.();
    };
    socket.on("data", (data: Buffer) => {
      this.#bytes = Buffer.concat([this.#bytes, data]);
      wake(null)();
    });
    socket.on("end", wake("closed"));
    socket.on("close", wake("closed"));
    socket.on("error", (error: Error) => wake(failureOf(error))());
  }

  async exchange(text: string, ms: number): Promise<Answer | Cut> {
    if (this.#ended !== null) {
      return { cut: this.#ended };
    }
    this.#bytes = Buffer.alloc(0);
    this.#socket.write(text);
    const until = Date.now() + ms;
    for (;;) {
      const final = this.#ended !== null || Date.now() >= until;
      const read = parsed(this.#bytes, this.#ended !== null);
      if (read === "not_http") {
        return { cut: read };
      }
      // A status line counts as an answer once nothing more can come.
      if (read !== null && (read.whole || final)) {
        this.#bytes = this.#bytes.subarray(read.used);
        return read.answer;
      }
      if (final) {
        return { cut: this.#ended ?? "silent" };
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, until - Date.now());
        this.#wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  get ended(): number | null {
    return this.#endedAt;
  }

  close(): void {
    this.#socket.destroy();
  }
}

/** `socket` as a `Conn` once `event` says it is open, or its error's code within `ms`. */
function opened(socket: Socket, event: "connect" | "secureConnect", ms: number): Promise<Conn> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(coded("connect_silent"));
    }, ms);
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once(event, () => {
      clearTimeout(timer);
      resolve(new SocketConn(socket));
    });
  });
}

/** A DNS query for `name`'s A record, its id `id`, recursion desired. */
function dnsQuery(name: string, id: number): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(id, 0);
  head.writeUInt16BE(0x0100, 2);
  head.writeUInt16BE(1, 4);
  const labels = name.split(".").map((label) =>
    Buffer.concat([Buffer.from([label.length]), Buffer.from(label, "ascii")]));
  return Buffer.concat([head, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
}

function dnsAnswered(server: string, name: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createSocket("udp4");
    const id = randomInt(0x10000);
    let settled = false;
    const done = (answered: boolean) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.close();
        resolve(answered);
      }
    };
    const timer = setTimeout(() => done(false), ms);
    socket.on("message", (message: Buffer) => {
      if (message.length >= DNS_ID_BYTES && message.readUInt16BE(0) === id) {
        done(true);
      }
    });
    // A send the kernel refuses is no answer.
    socket.on("error", () => done(false));
    socket.send(dnsQuery(name, id), 53, server);
  });
}

function connect6(address: string, port: number, ms: number): Promise<string> {
  return new Promise((resolve) => {
    const socket = netConnect({ host: address, port, family: 6 });
    const done = (code: string) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(code);
    };
    const timer = setTimeout(() => done("silent"), ms);
    socket.once("connect", () => done("connected"));
    socket.once("error", (error) => done(failureOf(error)));
  });
}

/** The VM's own I/O, as the probe runs in a sandbox. */
export function nodeIo(): EgressIo {
  return {
    lookup: async (name) => (await lookup(name, { family: 4 })).address,
    plain: (address, port, ms) => opened(netConnect({ host: address, port }), "connect", ms),
    tls: (address, servername, ms) =>
      opened(tlsConnect({ host: address, port: 443, servername }), "secureConnect", ms),
    dns: dnsAnswered,
    connect6,
    read: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch (error) {
        if (failureOf(error) === "ENOENT") {
          return null;
        }
        throw error;
      }
    },
    now: () => Date.now(),
  };
}

// -- the holder -----------------------------------------------------------------------------

/** The first line `stream` gives within `ms`, or why none came. */
function firstLine(stream: Readable, ms: number): Promise<{ line: string } | Cut> {
  return new Promise((resolve) => {
    let text = "";
    const done = (value: { line: string } | Cut) => {
      clearTimeout(timer);
      stream.removeAllListeners("data");
      resolve(value);
    };
    const timer = setTimeout(() => done({ cut: "silent" }), ms);
    stream.on("data", (data: Buffer) => {
      text += data.toString("utf8");
      const at = text.indexOf("\n");
      if (at >= 0) {
        done({ line: text.slice(0, at) });
      }
    });
    stream.once("end", () => done({ cut: "closed" }));
    stream.once("error", (error) => done({ cut: failureOf(error) }));
  });
}

/** The holder's answer, or a failed step naming why none came. */
function heard(probe: "hold" | "held", got: { line: string } | Cut, ms: number): EgressResult {
  if ("cut" in got) {
    return result(probe, { holder: { ok: false, code: got.cut, ms } });
  }
  try {
    return JSON.parse(got.line) as EgressResult;
  } catch {
    return result(probe, { holder: { ok: false, code: "not_json", ms } });
  }
}

/**
 * `holder` (started by `hold`, never by the plan): `hold`, its answer on stdout once
 * it listens for `held`, then `held` for the one caller that asks, or nothing past its life.
 */
async function holder(io: EgressIo, open: OpenForwarder): Promise<void> {
  rmSync(HOLDER_SOCKET, { force: true });
  const { result: answer, kept } = await hold(io, open);
  if (kept === null) {
    process.stdout.write(`${JSON.stringify(answer)}\n`);
    return;
  }
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(HOLDER_SOCKET, resolve);
  });
  process.stdout.write(`${JSON.stringify(answer)}\n`);
  await new Promise<void>((resolve) => {
    const life = setTimeout(() => {
      kept.s1.close();
      kept.s0.close();
      server.close();
      void kept.forwarder.close().then(resolve);
    }, HOLDER_LIFE_MS);
    server.once("connection", (socket: Socket) => {
      clearTimeout(life);
      server.close();
      void held(io, kept).catch((error: unknown) =>
        result("held", { holder: { ok: false, code: failureOf(error), ms: 0 } }))
        .then((done) => socket.end(`${JSON.stringify(done)}\n`, resolve));
    });
  });
}

/** `hold`: the holder started in a session of its own, and its first answer. */
async function startHolder(): Promise<EgressResult> {
  const began = Date.now();
  // The core's starter puts it in a session of its own; nothing bounds it but its own life.
  const { child } = spawnBounded([process.execPath, process.argv[1]!, EGRESS_COMMAND, "holder"],
                                 { stdio: ["ignore", "pipe", "ignore"] }, Infinity);
  const got = await firstLine(child.stdout!, HOLDER_MS);
  child.stdout!.destroy();
  child.unref();
  return heard("hold", got, Date.now() - began);
}

/** `held`: the holder asked, and its answer. */
async function askHolder(): Promise<EgressResult> {
  const began = Date.now();
  const socket = netConnect(HOLDER_SOCKET);
  const got = await firstLine(socket, HOLDER_MS);
  socket.destroy();
  return heard("held", got, Date.now() - began);
}

/**
 * `egress-probe edge | hold | held`: its one JSON line, and 0 when it passed. The holder opens
 * the sandbox's forwarder by `open` (`forward.ts` `openForwarder`).
 */
export async function egressCommand(args: readonly string[], open: OpenForwarder):
    Promise<number> {
  const [step, ...rest] = args;
  if (step === "holder" && rest.length === 0) {
    await holder(nodeIo(), open);
    return EXIT.ok;
  }
  const answer = rest.length > 0 ? null : step === "edge" ? await edge(nodeIo())
    : step === "hold" ? await startHolder() : step === "held" ? await askHolder() : null;
  if (answer === null) {
    process.stderr.write(`probes: ${EGRESS_COMMAND} edge | hold | held\n`);
    return EXIT.usage;
  }
  process.stdout.write(`${JSON.stringify(answer)}\n`);
  return answer.ok ? EXIT.ok : EXIT.no;
}
