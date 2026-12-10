/**
 * The sandbox's sender (`send.ts` `sendWith`, `trustedFetch`), against local doors that count
 * their connections: a call whose peer's certificate did not verify reloads the process's
 * trust from its bundle and is sent once more on a fresh pool, so no connection from before it
 * is used again; a call that failed otherwise is the caller's at once; a bundle with no
 * certificate, or none at all, keeps the old trust, named in the log once, and the call's
 * failure stands. A call the door refused for the headers E2B's transform set
 * (`TRANSFORM_CODES`) on a pooled connection, which keeps the transform it opened under, is
 * sent once more on a fresh pool, and the caller gets that answer; refusals at once make one
 * fresh pool, never closing one a resend went out on; any other refusal, or a second, is the
 * caller's; a stream on the old pool runs to its end across the swap. The sandbox's forwarder
 * (`core/forwarder.ts`, as `forward.ts` opens it) sends by it, so a CLI's call is resent too.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createPlain, type IncomingMessage, type ServerResponse }
  from "node:http";
import { createServer as createTls } from "node:https";
import { createServer as createTcp, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates } from "node:tls";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EGRESS_ORIGIN, runUrls, TRANSFORM_CODES } from "../../contract/src/egress";
import { REFUSALS } from "../../contract/src/refusal";

import { failureOf } from "./core/failure";
import { Forwarder } from "./core/forwarder";
import { sendWith, trustedFetch, TRUST_ENV } from "./send";

let dir = "";
let servers: Server[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-send-"));
  servers = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const server of servers) {
    (server as Server & { closeAllConnections?: () => void }).closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dir, { recursive: true, force: true });
});

/** `server` listening on the loopback, its connections counted: its origin and the count. */
async function listening(server: Server, scheme: "http" | "https"):
    Promise<{ origin: string; connections: () => number }> {
  let connections = 0;
  server.on("connection", () => { connections += 1; });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { origin: `${scheme}://127.0.0.1:${(server.address() as { port: number }).port}`,
           connections: () => connections };
}

/** One call, as the run's job posts. */
const post = (origin: string, path = "/events") => sendWith({ "x-ta-runner": "token" })(
  `${origin}${path}`,
  { method: "POST", body: "{}", headers: { "content-type": "application/json" } });

/** `openssl` with `args`, in the test's folder. */
function openssl(...args: string[]): void {
  const made = spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
  expect(made.status, made.stderr).toBe(0);
}

/**
 * A proxy CA of a node, as E2B writes it to the bundle (PEM), and the certificate it signed for
 * the loopback, with its key: the door as that node's proxy shows it.
 */
function nodeCa(): { ca: string; key: string; cert: string } {
  const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"];
  openssl("req", "-x509", ...ec, "-keyout", "ca.key", "-out", "ca.pem", "-days", "1",
          "-subj", "/CN=next node proxy CA");
  openssl("req", ...ec, "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=127.0.0.1");
  writeFileSync(join(dir, "leaf.ext"), "subjectAltName=IP:127.0.0.1\n");
  openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
          "-CAcreateserial", "-out", "leaf.pem", "-days", "1", "-extfile", "leaf.ext");
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  return { ca: read("ca.pem"), key: read("leaf.key"), cert: read("leaf.pem") };
}

const trusted = () => getCACertificates("default").map((pem) => pem.trim());

/** What the doors took: each call's path, headers and body, and the connection it came on. */
interface Took {
  readonly path: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
  readonly socket: number;
}

/**
 * Local doors behind E2B's transform as it keeps it: each connection carries the generation
 * current when it opened (`narrow` moves it), and `answer` answers each call by it.
 */
async function doors(answer: (call: Took, generation: number, now: number,
                              response: ServerResponse) => void) {
  const took: Took[] = [];
  let now = 1;
  const opened = new Map<Socket, { id: number; generation: number }>();
  const server = createPlain((request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (chunk: Buffer) => { parts.push(chunk); });
    request.on("end", () => {
      const at = opened.get(request.socket)!;
      const call = { path: request.url ?? "", headers: request.headers, socket: at.id,
                     body: Buffer.concat(parts).toString("utf8") };
      took.push(call);
      answer(call, at.generation, now, response);
    });
  });
  server.on("connection", (socket: Socket) => {
    opened.set(socket, { id: opened.size + 1, generation: now });
  });
  const { origin, connections } = await listening(server, "http");
  return { origin, connections, took, narrow: () => { now += 1; } };
}

/** The door's refusal of `code`, at its status. */
function refuse(response: ServerResponse, code: string, status: number): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: { code, message: code } }));
}

/** Answered as E2B's transform makes it: a connection from before the narrowing is refused. */
const pinned = (code: string, status: number) =>
  (_: Took, generation: number, now: number, response: ServerResponse) => {
    if (generation < now) {
      refuse(response, code, status);
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true }));
  };

/**
 * A call to `origin` answered and read, its connection then back in the pool: the pool takes it
 * back on the event loop's next turn after its answer was read, so the next call finds it.
 */
async function warmed(origin: string, path: string): Promise<void> {
  expect(await (await post(origin, path)).json()).toEqual({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
}

describe("the sandbox's sender", () => {
  it("sends a call its peer's certificate failed once more, trusting the bundle read again",
     async () => {
    const { ca, key, cert } = nodeCa();
    const bundle = join(dir, "ca-certificates.crt");
    writeFileSync(bundle, ca);
    vi.stubEnv(TRUST_ENV, bundle);
    const took: IncomingMessage["headers"][] = [];
    const tls = createTls({ key, cert }, (request, response) => {
      took.push(request.headers);
      response.end("{}");
    });
    const { origin, connections } = await listening(tls, "https");
    expect(trusted()).not.toContain(ca.trim());
    expect((await post(origin)).status).toBe(200);
    expect(trusted()).toContain(ca.trim());
    expect(connections()).toBe(2);
    expect(took).toHaveLength(1);
    expect(took[0]).toMatchObject({ "content-type": "application/json", "x-ta-runner": "token" });
    expect(console.error).not.toHaveBeenCalled();
  });

  it("lets go of the old pool's warmed connections after a verify failure", async () => {
    const { ca, key, cert } = nodeCa();
    const bundle = join(dir, "ca-certificates.crt");
    writeFileSync(bundle, ca);
    vi.stubEnv(TRUST_ENV, bundle);
    const door = await doors(pinned("egress_lease_closed", 401));
    // Connection 1 idles in the pool, then carries an old transform, as after a resume.
    await warmed(door.origin, "/warm");
    door.narrow();
    const tls = await listening(
      createTls({ key, cert }, (_request, response) => response.end("{}")), "https");
    expect((await post(tls.origin)).status).toBe(200);
    // The pool the verify failure left holds no connection from before it: a new one opens.
    expect((await post(door.origin)).status).toBe(200);
    expect(door.took.map((call) => [call.path, call.socket]))
      .toEqual([["/warm", 1], ["/events", 2]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("never sends again a call that failed otherwise", async () => {
    const { origin, connections } = await listening(
      createTcp((socket) => socket.destroy()), "http");
    const failed = await post(origin).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(Error);
    expect(failureOf(failed)).not.toBe("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    expect(connections()).toBe(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ["holds no certificate", (bundle: string) => { writeFileSync(bundle, ""); }],
    ["is gone", () => undefined],
  ])("keeps the old trust when the bundle %s, names why once, and the call's failure stands",
     async (_, spoil) => {
    const { key, cert } = nodeCa();
    const bundle = join(dir, "ca-certificates.crt");
    spoil(bundle);
    vi.stubEnv(TRUST_ENV, bundle);
    const before = trusted();
    const { origin, connections } = await listening(
      createTls({ key, cert }, (_request, response) => response.end("{}")), "https");
    for (let call = 1; call <= 2; call += 1) {
      expect(failureOf(await post(origin).catch((error: unknown) => error)))
        .toBe("UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    }
    expect(connections()).toBe(4);
    expect(trusted()).toEqual(before);
    const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(`the trust bundle ${bundle} was not read again`);
  });

  it.each(TRANSFORM_CODES.map((code) => [code, REFUSALS[code].status] as const))(
    "sends a call the door refused %s on a pooled connection once more on a fresh one, and " +
    "the caller gets its answer", async (code, status) => {
      const door = await doors(pinned(code, status));
      // Two connections in the pool, both from before the narrowing: a resend on this pool
      // would find the other.
      await Promise.all([warmed(door.origin, "/warm"), warmed(door.origin, "/warm")]);
      door.narrow();
      const got = await post(door.origin);
      expect([got.status, await got.json()]).toEqual([200, { ok: true }]);
      // The refused call on a pooled connection, the resend on a new one.
      expect(door.took.map((call) => call.path)).toEqual(["/warm", "/warm", "/events",
                                                          "/events"]);
      expect(door.took[2]!.socket).toBeLessThan(3);
      expect(door.took[3]!.socket).toBe(3);
      expect(door.took[3]!.body).toBe("{}");
      expect(door.took[3]!.headers["x-ta-runner"]).toBe("token");
      const logged = vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
      expect(logged).toHaveLength(1);
      expect(logged[0]).toContain(code);
      expect(logged[0]).not.toContain(door.origin);
    });

  it.each([
    ["egress_network_stale", 409], ["egress_run_closed", 401], ["invalid_api_key", 401],
  ] as const)("passes the door's %s on, never sent again", async (code, status) => {
    const door = await doors((_call, _generation, _now, response) =>
      refuse(response, code, status));
    const got = await post(door.origin);
    expect([got.status, await got.json()]).toEqual([status, { error: { code, message: code } }]);
    expect(door.took).toHaveLength(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("passes a second refusal of the transform's headers on: sent once more only", async () => {
    const door = await doors((_call, _generation, _now, response) =>
      refuse(response, "egress_policy_stale", 409));
    const got = await post(door.origin);
    expect([got.status, ((await got.json()) as { error: { code: string } }).error.code])
      .toEqual([409, "egress_policy_stale"]);
    expect(door.took.map((call) => call.socket)).toEqual([1, 2]);
  });

  it("lets a stream on the old pool run to its end across the swap", async () => {
    let release: () => void = () => undefined;
    const door = await doors((call, generation, now, response) => {
      if (call.path === "/stream") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write("data: one\n\n");
        release = () => response.end("data: two\n\n");
        return;
      }
      pinned("egress_lease_closed", 401)(call, generation, now, response);
    });
    const stream = await post(door.origin, "/stream");
    const reader = stream.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: one\n\n");
    // A call beside the stream opens a second connection, which then idles in the pool.
    await warmed(door.origin, "/warm");
    door.narrow();
    expect((await post(door.origin)).status).toBe(200);
    expect(door.took.map((call) => [call.path, call.socket])).toEqual([
      ["/stream", 1], ["/warm", 2], ["/events", 2], ["/events", 3]]);
    release();
    let rest = "";
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      rest += new TextDecoder().decode(read.value);
    }
    expect(rest).toBe("data: two\n\n");
  });

  it("makes one fresh pool for refusals at once, and closes none a resend went out on",
     async () => {
    const refused = pinned("egress_policy_stale", 409);
    const held: (() => void)[] = [];
    const door = await doors((call, generation, now, response) => {
      if (call.path === "/events" && generation === now) {
        // A resend, on a new connection: both answered once both are in, so both are open.
        held.push(() => refused(call, generation, now, response));
        if (held.length === 2) {
          held.splice(0).forEach((answer) => answer());
        }
        return;
      }
      refused(call, generation, now, response);
    });
    await Promise.all([warmed(door.origin, "/warm"), warmed(door.origin, "/warm")]);
    door.narrow();
    const resent = await Promise.all([post(door.origin), post(door.origin)]);
    expect(resent.map((got) => got.status)).toEqual([200, 200]);
    await Promise.all(resent.map((got) => got.json()));
    // As `warmed`: both connections back in the pool.
    await new Promise((resolve) => setImmediate(resolve));
    const next = await Promise.all([post(door.origin, "/next"), post(door.origin, "/next")]);
    expect(next.map((got) => got.status)).toEqual([200, 200]);
    const sockets = (path: string) => door.took.filter((call) => call.path === path)
      .map((call) => call.socket).sort();
    expect(sockets("/events")).toEqual([1, 2, 3, 4]);
    expect(sockets("/next")).toEqual([3, 4]);
    expect(door.connections()).toBe(4);
  });
});

describe("the sandbox's forwarder, which sends by it", () => {
  const RUN = `run_${"5".repeat(32)}`;
  const SECRET = "6".repeat(64);

  it("sends a CLI's call the doors refused for the transform's headers once more, on a " +
     "fresh connection, and the CLI gets that answer", async () => {
    const door = await doors(pinned("egress_policy_stale", 409));
    await warmed(door.origin, "/warm");
    door.narrow();
    const forwarder = await Forwarder.open(
      0, {}, (url, init) => trustedFetch(url.replace(EGRESS_ORIGIN, door.origin), init),
      (run) => run === RUN);
    try {
      const got = await fetch(runUrls(RUN, SECRET).mcp.replace(EGRESS_ORIGIN, forwarder.origin),
                              { method: "POST", body: "{\"id\":2}" });
      expect([got.status, await got.json()]).toEqual([200, { ok: true }]);
    } finally {
      await forwarder.close();
    }
    expect(door.took.map((call) => [call.socket, call.body]))
      .toEqual([[1, "{}"], [1, "{\"id\":2}"], [2, "{\"id\":2}"]]);
  });
});
