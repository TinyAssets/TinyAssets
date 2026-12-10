/**
 * A place's loopback forwarder (`device-shell.md` §6, `untangle-2026-11/door-forwarder.md`): a
 * run's CLI calls its doors on the egress host (its MCP door, its model calls, decide) at
 * `127.0.0.1`, and the forwarder sends each on to the egress host with the place's credential
 * put on (`headers`: the device's key; none on the sandbox, where E2B's transform adds the
 * egress token outside the VM). So no CLI ever speaks TLS to the doors, and the credential
 * never reaches a CLI's process, environment or files: the CLI holds only its run's own URLs
 * and secret, and the forwarder, in the runner's own process, the credential.
 *
 * - **Only a run's own doors**, of a run live here (`live`): a run's MCP door and model calls
 *   by the run in their path, decide by the run its credential names. Anything else is `404`,
 *   so the forwarder is no way to the egress host's other doors (the runner's events, sync and
 *   sign-in), nor to any other host. What a call may do is the doors': each takes a place's
 *   credential only beside the run's own secret.
 * - **No page's call.** A call with an `Origin` is refused (`403`): a CLI sends none, and a
 *   web page the user opens could otherwise reach the loopback.
 * - **Any method**, as the pinned CLIs call an MCP door: `POST`, a standing `GET` whose answer
 *   is a server-sent event stream, and `DELETE` at the end of a session.
 * - **A body whole, an answer as it comes.** A call's body is read whole, bounded at the egress
 *   door's own bound (`EGRESS_BODY_MAX`, `413` past it), so a send can send it again after a
 *   verify failure or a refusal of the transform's headers (`../send.ts` `trustedFetch`); its
 *   answer streams back as the doors send it.
 * - **No deadline of its own**, the CLI's: a call whose CLI hangs up is aborted upstream.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import {
  decideCredential, DECIDE_HEADER, EGRESS_ORIGIN, egressDoor, PLACE_CREDENTIALS,
} from "../../../contract/src/egress";
import { EGRESS_BODY_MAX } from "../../../contract/src/limits";

import type { Fetch } from "./send";

/**
 * Headers a hop holds for itself, or a place's credential (any place's, so a CLI can forge
 * none of them): never passed on.
 */
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade",
                     "proxy-authorization", "proxy-connection", "host", "content-length",
                     ...PLACE_CREDENTIALS]);
/** What `fetch` undid of an answer (its encoding, decoded) is not said again to the CLI. */
const DECODED = new Set(["content-encoding", "content-length", "transfer-encoding",
                         "connection", "keep-alive"]);

/** The run a call names, by its door, or null for a call no run of a CLI makes. */
export function callRun(path: string, headers: IncomingMessage["headers"]): string | null {
  const door = egressDoor(path);
  if (door?.door === "mcp" || door?.door === "model") {
    return door.run;
  }
  if (door?.door === "decide") {
    const value = headers[DECIDE_HEADER];
    return decideCredential(typeof value === "string" ? value : null)?.run ?? null;
  }
  return null;
}

export class Forwarder {
  readonly #server: Server;
  readonly #headers: Readonly<Record<string, string>>;
  readonly #send: Fetch;
  readonly #live: (run: string) => boolean;

  private constructor(server: Server, headers: Readonly<Record<string, string>>, send: Fetch,
                      live: (run: string) => boolean) {
    this.#server = server;
    this.#headers = headers;
    this.#send = send;
    this.#live = live;
  }

  /**
   * The forwarder listening on the loopback's `port` (its place's `Layout.doorsPort`: 0 for one
   * of the system's choosing), putting `headers` (the place's credential) on each call of a run
   * `live` names, sent by `send` to the egress host.
   */
  static async open(port: number, headers: Readonly<Record<string, string>>, send: Fetch,
                    live: (run: string) => boolean): Promise<Forwarder> {
    let forwarder: Forwarder | null = null;
    const server = createServer((request, response) => {
      void forwarder!.#forward(request, response).catch(() => {
        if (!response.headersSent) {
          response.writeHead(502, { "content-type": "application/json" });
        }
        response.end();
      });
    });
    forwarder = new Forwarder(server, headers, send, live);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => resolve());
    });
    return forwarder;
  }

  /** Where a run's CLI calls its doors here (`forwarderOrigin`). */
  get origin(): string {
    return forwarderOrigin((this.#server.address() as { port: number }).port);
  }

  close(): Promise<void> {
    this.#server.closeAllConnections();
    return new Promise((resolve) => this.#server.close(() => resolve()));
  }

  async #forward(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.headers.origin !== undefined) {
      return refuse(response, 403, "forward_origin_refused");
    }
    const run = callRun(url.pathname, request.headers);
    if (run === null || !this.#live(run)) {
      return refuse(response, 404, "forward_not_a_run_door");
    }
    const body = await bodyOf(request);
    if (body === null) {
      return refuse(response, 413, "egress_body_too_large");
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (!HOP.has(name) && value !== undefined) {
        headers[name] = Array.isArray(value) ? value.join(", ") : value;
      }
    }
    // The CLI hung up (its answer's connection closed before its end): the call upstream goes.
    const hungUp = new AbortController();
    response.once("close", () => hungUp.abort());
    const method = request.method ?? "GET";
    const answer = await this.#send(`${EGRESS_ORIGIN}${url.pathname}${url.search}`, {
      method, headers: { ...headers, ...this.#headers }, redirect: "manual",
      signal: hungUp.signal, ...(method === "GET" || method === "HEAD" ? {} : { body }) });
    const out: Record<string, string> = {};
    answer.headers.forEach((value, name) => {
      if (!DECODED.has(name)) {
        out[name] = value;
      }
    });
    response.writeHead(answer.status, out);
    if (answer.body === null) {
      response.end();
      return;
    }
    const web = answer.body as unknown as Parameters<typeof Readable.fromWeb>[0];
    await pipeline(Readable.fromWeb(web), response);
  }
}

/** Where a run's CLI calls its doors at a forwarder on the loopback's `port`. */
export function forwarderOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function refuse(response: ServerResponse, status: number, code: string): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: { code } }));
}

/** A call's body whole, or null once it passes `EGRESS_BODY_MAX`. */
async function bodyOf(request: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += (chunk as Buffer).length;
    if (bytes > EGRESS_BODY_MAX) {
      request.destroy();
      return null;
    }
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}

/**
 * A run's start with its CLI's doors moved to the forwarder (`origin`): its MCP doors, each
 * variable its config sets to an egress-host URL (a model's base URL) and each of its own MCP
 * servers reached through the egress door (a connector's). Its event and sign-in doors stay:
 * the runner posts those itself, with its place's credential put on by its own `Send`. Only a
 * value that is an egress-host URL moves, never one that merely holds the host's name.
 */
export function relocated<Start extends {
  readonly urls: { readonly mcp: string; readonly mcp_bare: string };
  readonly config: { readonly env: Readonly<Record<string, string>> };
  readonly mcp_servers: Readonly<Record<string, { readonly url: string } | object>>;
}>(start: Start, origin: string): Start {
  const moved = (value: string) =>
    value.startsWith(`${EGRESS_ORIGIN}/`) ? `${origin}${value.slice(EGRESS_ORIGIN.length)}`
      : value;
  return {
    ...start,
    urls: { ...start.urls, mcp: moved(start.urls.mcp), mcp_bare: moved(start.urls.mcp_bare) },
    config: { ...start.config, env: Object.fromEntries(Object.entries(start.config.env)
      .map(([name, value]) => [name, moved(value)])) },
    mcp_servers: Object.fromEntries(Object.entries(start.mcp_servers).map(([name, server]) =>
      [name, "url" in server && typeof server.url === "string"
        ? { ...server, url: moved(server.url) } : server])),
  };
}
