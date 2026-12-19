/**
 * The device runner's fakes, tests only: the doors it calls (the egress host's run, sync and
 * decide doors, its model door, and the report's) and the starts the owner's object launches
 * at a device. `device.test.ts` drives the runner with
 * fake CLIs against them, and `confined-run.test.ts` a real CLI on a Mac, so a change to what
 * the doors answer lands here once.
 */
import {
  createServer, type IncomingHttpHeaders, type Server, type ServerResponse,
} from "node:http";

import { LINK_VERSION } from "../../../contract/src/device.ts";
import { egressDoor, runUrls, sandboxEnv } from "../../../contract/src/egress.ts";
import { bundledSources } from "../../../sources/src/catalog.ts";
import { runEnv } from "../../../sources/src/run-env.ts";
import type { StartDoc } from "../../../sandbox/runner/protocol.ts";
import { feedOf, Files } from "../../../sandbox/runner/test/sync-door.ts";

import { doorsFetch } from "./standins.ts";

/** The device's key, as its pairing gave it. */
export const KEY = `ta_key_${"a".repeat(16)}_${"k".repeat(43)}`;
export const RUN = `run_${"5".repeat(32)}`;
export const SECRET = "6".repeat(64);

/** One call the fake doors took. */
export interface Took {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/**
 * The doors, on loopback: each call kept (`took`), the decide door's check answered by the
 * owner's rules (`ruled`), the sync doors by the owner's files (`files`, a commit refused for
 * each of `refused`, storage full), and a run's model calls sent on to the provider at
 * `provider` (none: refused). `onSync` runs once as the sync is first asked for changes.
 */
export class FakeDoors {
  readonly took: Took[] = [];
  readonly files = new Files();
  readonly refused = new Set<string>();
  ruled: string[] = [];
  onSync: (() => void) | null = null;
  provider: string | null = null;
  origin = "";
  readonly #sync = feedOf(this.files, [], this.refused);
  #server: Server | null = null;

  /** Listening, with no call taken, no rule and the agent's folder alone in the files. */
  async open(): Promise<void> {
    this.took.length = 0;
    this.ruled = [];
    this.onSync = null;
    this.provider = null;
    this.files.clear();
    this.refused.clear();
    this.files.set("/workspace/agents", { version: 1, text: null, kind: "dir" });
    this.files.set("/workspace/agents/main", { version: 2, text: null, kind: "dir" });
    this.files.set("/workspace/agents/main/agent.json", { version: 3, text: "{}" });
    const server = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (chunk: Buffer) => { parts.push(chunk); });
      request.on("end", () => {
        const url = new URL(request.url ?? "/", "http://x");
        const body = Buffer.concat(parts).toString("utf8");
        this.took.push({ path: url.pathname, headers: request.headers, body });
        const door = egressDoor(url.pathname);
        if (door?.door === "model" && this.provider !== null) {
          void this.#forward(`${this.provider}${door.path}${url.search}`, request.method ?? "GET",
                             body, response);
          return;
        }
        const got = this.#answer(url.pathname, body);
        response.writeHead(got.status, { "content-type": "application/json" });
        response.end(JSON.stringify(got.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    this.#server = server;
    this.origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    if (server !== null) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }

  /** The app's network, in a test: the doors' and the egress host's origins are these. */
  get fetch(): (url: string, init: RequestInit) => Promise<Response> {
    return doorsFetch(this.origin);
  }

  /** The frames `run`'s event door took, and its end. */
  posted(run = RUN): { frames: { event: Record<string, unknown> }[]; end: unknown } {
    const posts = this.took.filter((call) => call.path === `/r/${run}/events`)
      .map((call) => JSON.parse(call.body) as { frames: { event: Record<string, unknown> }[];
                                                end?: unknown });
    return { frames: posts.flatMap((post) => post.frames), end: posts.at(-1)?.end };
  }

  /** The doors' answer to one call. */
  #answer(path: string, body: string): { status: number; body: unknown } {
    if (path === "/device/report" || path.endsWith("/events")) {
      return { status: 200, body: {} };
    }
    if (path === "/decide") {
      return { status: 200, body: { tools: this.ruled, generation: 1 } };
    }
    if (path.endsWith("/mcp")) {
      return { status: 200, body: { mcp: true } };
    }
    if (path === "/sync/changes") {
      const during = this.onSync;
      this.onSync = null;
      during?.();
    }
    return path.startsWith("/sync/")
      ? this.#sync(path.slice("/sync/".length), JSON.parse(body) as Record<string, unknown>) as
        { status: number; body: unknown }
      : { status: 404, body: {} };
  }

  /** A model call sent on to the provider, its answer returned as it came. */
  async #forward(url: string, method: string, body: string,
                 response: ServerResponse): Promise<void> {
    const got = await fetch(url, { method, headers: { "content-type": "application/json" },
                                   ...(method === "GET" ? {} : { body }) });
    response.writeHead(got.status, { "content-type":
      got.headers.get("content-type") ?? "application/json" });
    response.end(await got.text());
  }
}

/** `engine`'s start on a key of `provider`'s, as the object launches it at a device. */
export function keyStart(engine: string, provider: string, over: Partial<StartDoc> = {}):
    StartDoc {
  const run = over.run ?? RUN;
  const connection = `c${"3".repeat(24)}`;
  const made = runEnv(bundledSources(), engine, "api_key");
  const keyed = sandboxEnv(
    [{ connection, provider,
       egress: { apis: [{ api: "x", base_url: "https://api.example/v1", meter: null }],
                 endpoints: [] } }],
    () => "4".repeat(32),
    { ...made, run, secret: SECRET, connection, api: "x", model_record: null });
  return { run, agent: "main", conversation: `cv_${"c".repeat(32)}`, engine,
           credential: "api_key", model: "model-1", fallbacks: [], session_id: null,
           session_moved: false, prompt: "hello",
           unattended: true, authority: "owner", lease: { lease_id: "b".repeat(32), epoch: 7 },
           config: { generation: 1, egress: { mode: "open", destinations: [] },
                     env: { ...made.env, ...keyed }, inherit: ["PATH"] },
           urls: runUrls(RUN, SECRET), mcp_servers: {}, hooks: {}, ...over };
}

/** `engine`'s start on the device's own sign-in (its vendor's login), as the object launches it. */
export function loginStart(engine: string, over: Partial<StartDoc> = {}): StartDoc {
  const made = runEnv(bundledSources(), engine, "vendor_login");
  const provider = Object.keys(runEnv(bundledSources(), engine, "api_key").api_key_env)[0]!;
  return { ...keyStart(engine, provider), credential: "vendor_login",
           config: { generation: 1, egress: { mode: "open", destinations: [] }, env: made.env,
                     inherit: ["PATH"] }, ...over };
}

/** `start`'s launch, as the doors send it down the link. */
export const launch = (start: StartDoc) => ({ v: LINK_VERSION, type: "launch", start });
