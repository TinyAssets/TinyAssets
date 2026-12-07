/**
 * A place's loopback forwarder (`forwarder.ts`) against a fake egress host: a live run's call
 * sent on with the place's headers alone, any place's credential a caller set stripped; a
 * page's call, a run not live here and every door but a run's own refused; a standing `GET`'s
 * server-sent events passed as they come, and a `DELETE`; a call whose CLI hangs up aborted
 * upstream, before its answer or in the middle of its stream; a call whose peer failed to
 * verify sent once more by `trustedFetch`, its trust read again; and `relocated`, which moves
 * only a start's egress-host URLs to the loopback.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse }
  from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates } from "node:tls";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DECIDE_HEADER, DEVICE_HEADER, EGRESS_ORIGIN, PLACE_CREDENTIALS, RUN_HEADER, runUrls,
} from "../../../contract/src/egress";

import { callRun, Forwarder, relocated } from "./forwarder";
import { type Fetch, TRUST_ENV, trustedFetch } from "./send";

const RUN = `run_${"5".repeat(32)}`;
const SECRET = "6".repeat(64);
const KEY = `ta_key_${"a".repeat(16)}_${"k".repeat(43)}`;
/** The runtime's `fetch`, the CLI's in these tests, kept before any test stubs the global. */
const cli = globalThis.fetch;

/** One call the fake egress host took. */
interface Took {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
}

let doors: Server;
let origin = "";
let took: Took[] = [];
/** How the fake egress host answers a call it took. */
let answer: (call: Took, response: ServerResponse) => void;
let forwarder: Forwarder | null = null;
let dir = "";

/** The place's network, in a test: the egress host's origin is the fake's. */
const here: Fetch = (url, init) => cli(url.replace(EGRESS_ORIGIN, origin), init);
const live = new Set([RUN]);
const open = async (headers: Record<string, string> = {}, send: Fetch = here) =>
  forwarder = await Forwarder.open(0, headers, send, (run) => live.has(run));
const mcp = () => `${forwarder!.origin}/r/${RUN}/${SECRET}/mcp`;

beforeEach(async () => {
  took = [];
  answer = (_, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ mcp: true }));
  };
  doors = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (chunk: Buffer) => { parts.push(chunk); });
    request.on("end", () => {
      const call = { method: request.method ?? "", headers: request.headers,
                     path: new URL(request.url ?? "/", "http://x").pathname,
                     body: Buffer.concat(parts).toString("utf8") };
      took.push(call);
      answer(call, response);
    });
  });
  await new Promise<void>((resolve) => doors.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(doors.address() as { port: number }).port}`;
  dir = mkdtempSync(join(tmpdir(), "ta-forwarder-"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await forwarder?.close();
  forwarder = null;
  doors.closeAllConnections();
  await new Promise((resolve) => doors.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

describe("the forwarder", () => {
  it.each([
    ["a device's", { [DEVICE_HEADER]: KEY }],
    ["the sandbox's", {}],
  ])("sends a live run's call on with %s headers alone, whatever the caller set",
     async (_, place) => {
    await open(place);
    const forged = Object.fromEntries(PLACE_CREDENTIALS.map((name) => [name, "forged"]));
    const got = await cli(mcp(), { method: "POST", body: "{\"id\":1}",
                                   headers: { ...forged, [RUN_HEADER]: SECRET } });
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({ mcp: true });
    const call = took.at(-1)!;
    expect(call.body).toBe("{\"id\":1}");
    expect(call.headers[RUN_HEADER]).toBe(SECRET);
    expect(Object.fromEntries(PLACE_CREDENTIALS.flatMap((name) =>
      call.headers[name] === undefined ? [] : [[name, call.headers[name]]]))).toEqual(place);
  });

  it("refuses a page's call, a run not live here, and every door but a run's own",
     async () => {
    await open({ [DEVICE_HEADER]: KEY });
    const status = async (path: string, headers: Record<string, string> = {}) =>
      (await cli(`${forwarder!.origin}${path}`, { method: "POST", body: "{}", headers }))
        .status;
    expect(await status(`/r/${RUN}/${SECRET}/mcp`, { origin: "https://evil.example" }))
      .toBe(403);
    expect(await status(`/r/run_${"9".repeat(32)}/${SECRET}/mcp`)).toBe(404);
    for (const path of [`/r/${RUN}/events`, "/sync/commit", "/device/report", "/signin",
                        "/decide"]) {
      expect(await status(path), path).toBe(404);
    }
    expect(took).toEqual([]);
  });

  it("names the run of a decide call by its credential", () => {
    expect(callRun("/decide", { [DECIDE_HEADER]: `${RUN}:${SECRET}` })).toBe(RUN);
    expect(callRun("/decide", {})).toBeNull();
  });

  it("passes a standing GET's server-sent events on as the doors send them", async () => {
    let more: (() => void) | null = null;
    answer = (_, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("data: one\n\n");
      more = () => response.end("data: two\n\n");
    };
    await open();
    const got = await cli(mcp(), { headers: { accept: "text/event-stream" } });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("text/event-stream");
    const reader = got.body!.getReader();
    const first = await reader.read();
    // The first event came through while the doors still hold the stream open.
    expect(new TextDecoder().decode(first.value)).toBe("data: one\n\n");
    expect(took.map((call) => call.method)).toEqual(["GET"]);
    more!();
    let rest = "";
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      rest += new TextDecoder().decode(read.value);
    }
    expect(rest).toBe("data: two\n\n");
  });

  it("passes a DELETE on, as a CLI ends its MCP session", async () => {
    answer = (_, response) => {
      response.writeHead(204);
      response.end();
    };
    await open();
    const got = await cli(mcp(), { method: "DELETE", headers: { "mcp-session-id": "s1" } });
    expect(got.status).toBe(204);
    expect(took.map((call) => [call.method, call.path, call.headers["mcp-session-id"]]))
      .toEqual([["DELETE", `/r/${RUN}/${SECRET}/mcp`, "s1"]]);
  });

  it("aborts the call upstream when its CLI hangs up", async () => {
    const reached = Promise.withResolvers<void>();
    const cut = Promise.withResolvers<boolean>();
    answer = (_, response) => {
      response.once("close", () => cut.resolve(response.writableFinished));
      reached.resolve();
    };
    await open();
    const hangUp = new AbortController();
    const call = cli(mcp(), { method: "POST", body: "{}", signal: hangUp.signal });
    await reached.promise;
    hangUp.abort();
    await expect(call).rejects.toThrow();
    // The doors' connection closed before they answered: the forwarder's call went with it.
    expect(await cut.promise).toBe(false);
    expect(took).toHaveLength(1);
  });

  it("aborts the call upstream when its CLI hangs up in the middle of its stream", async () => {
    const cut = Promise.withResolvers<boolean>();
    answer = (_, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("data: one\n\n");
      response.once("close", () => cut.resolve(response.writableFinished));
    };
    await open();
    const hangUp = new AbortController();
    const got = await cli(mcp(), { headers: { accept: "text/event-stream" },
                                   signal: hangUp.signal });
    const reader = got.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: one\n\n");
    hangUp.abort();
    // The stream the doors still held open closed under them: the forwarder's call went too.
    expect(await cut.promise).toBe(false);
  });

  it("sends once more by trustedFetch a call its peer failed to verify, trust read again",
     async () => {
    const made = spawnSync("openssl", [
      "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
      "-keyout", join(dir, "ca.key"), "-out", join(dir, "ca.pem"), "-days", "1", "-subj",
      "/CN=next node proxy CA"], { encoding: "utf8" });
    expect(made.status, made.stderr).toBe(0);
    const ca = readFileSync(join(dir, "ca.pem"), "utf8");
    const bundle = join(dir, "ca-certificates.crt");
    writeFileSync(bundle, ca);
    vi.stubEnv(TRUST_ENV, bundle);
    // The runtime's `fetch` as the node's proxy answers it: its first call meets a CA this
    // process does not trust yet; the next reaches the doors.
    const runtime = vi.fn<Fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed", { cause: Object.assign(
        new Error("unable to verify the first certificate"),
        { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }) }))
      .mockImplementation(here);
    vi.stubGlobal("fetch", runtime);
    const trusted = () => getCACertificates("default").map((pem) => pem.trim());
    expect(trusted()).not.toContain(ca.trim());
    await open({}, trustedFetch);
    const got = await cli(mcp(), { method: "POST", body: "{\"id\":2}" });
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({ mcp: true });
    expect(runtime).toHaveBeenCalledTimes(2);
    expect(took.map((call) => call.body)).toEqual(["{\"id\":2}"]);
    expect(trusted()).toContain(ca.trim());
  });
});

describe("relocated", () => {
  it("moves only a start's egress-host URLs to the loopback", () => {
    const urls = runUrls(RUN, SECRET);
    const base = `${EGRESS_ORIGIN}/r/${RUN}/${SECRET}/m/c${"3".repeat(24)}/x`;
    const start = {
      urls, prompt: "hello",
      config: { generation: 1, env: { OPENAI_BASE_URL: base, NAMED: `${EGRESS_ORIGIN}`,
                                      HOST_ONLY: new URL(EGRESS_ORIGIN).host } },
      mcp_servers: { own: { url: "https://mcp.example/x" },
                     linked: { url: `${EGRESS_ORIGIN}/r/${RUN}/${SECRET}/c/linked` },
                     cmd: { command: "x", args: [], env: {} } },
    };
    const moved = relocated(start, "http://127.0.0.1:1");
    expect(moved.urls).toEqual({
      ...urls, mcp: `http://127.0.0.1:1/r/${RUN}/${SECRET}/mcp`,
      mcp_bare: urls.mcp_bare.replace(EGRESS_ORIGIN, "http://127.0.0.1:1") });
    expect(moved.config).toEqual({ generation: 1, env: {
      ...start.config.env, OPENAI_BASE_URL: base.replace(EGRESS_ORIGIN, "http://127.0.0.1:1") } });
    expect(moved.mcp_servers).toEqual({
      ...start.mcp_servers,
      linked: { url: `http://127.0.0.1:1/r/${RUN}/${SECRET}/c/linked` } });
    expect(moved.prompt).toBe(start.prompt);
  });
});
