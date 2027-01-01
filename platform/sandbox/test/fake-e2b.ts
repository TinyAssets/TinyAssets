/**
 * A fake E2B, in tests only: the platform API (`api.e2b.app`) and envd (`sandbox.e2b.app`)
 * as `sandbox/e2b/transport.ts` speaks them, in the field names of E2B's OpenAPI document, with
 * sandboxes held in memory. The tests script it and read back what it received at
 * `https://fake.test/*` (through the `E2B` service binding). It is also the ring's and the
 * pager's queue consumer in tests, recording each ring and each page.
 *
 * The runner's loader (`/usr/local/bin/ta-runner`, `template/ta-runner`) as the template
 * bakes it: a sandbox holds no runner until one is uploaded to the loader's incoming path and
 * installed by its SHA-256 (`install <sha>`: absent, or not its digest); a command names its
 * runner's digest (`<sha> <command>`: absent, or not its digest for one the test tampered),
 * and is recorded with that digest beside it. Its exit codes, paths and the loader's install
 * command are the runner protocol's record (`PROTOCOL`, `runner/protocol.json`), which the
 * test config binds: a single-module fake imports nothing of the runner's. The commands
 * answer as scripted: a sign-in check by engine, the runner's state (for `state` and
 * `quiet-wait`; `state` with the runner's protocol), `adopt` refused ("no") while the state
 * is live, `prepare` dropping every other runner while nothing lives, a move's `carry-out`
 * refused ("no") while the state is live and otherwise packing an archive of its sandbox's at
 * the record's carry path (answered by its size and digest), `carry-in` taking only an upload
 * there of the digest it names, `carry-drop` dropping the archive, and every other command
 * done, answering nothing. An upload can be refused (a full disk), a command's reply lost after
 * it ran (`lost`), a kill's, a create's or a resume's reply lost after it was done (`killLost`,
 * `createLost`, `connectLost`), and a command held before
 * it runs until the test lets it go (`hold`, `/release`).
 */
import { env } from "cloudflare:workers";

/** The parts of the runner protocol's record the fake answers by. */
interface Protocol {
  readonly exit: { readonly ok: number; readonly usage: number; readonly no: number;
                   readonly absent: number; readonly mismatch: number };
  readonly paths: { readonly install: string; readonly incoming: string;
                     readonly carry: string };
}

const protocol = (): Protocol => (env as unknown as { PROTOCOL: Protocol }).PROTOCOL;
/** Where an upload is a runner's bytes for the loader: the record's path less `<digest>`. */
const incomingDir = (): string => protocol().paths.incoming.replace(/<digest>$/, "");

interface FakeSandbox {
  id: string;
  token: string;
  state: "running" | "paused";
  startedAt: number;
  timeout: number;
  pauseMode: "full" | "filesystem" | null;
  network: unknown;
  metadata: Record<string, string>;
  template: string;
  secure: boolean;
  /** The runners installed in it, by digest. */
  runners: Set<string>;
}

interface Script {
  signin: Record<string, number>;
  state: { live: number; quiet: boolean };
  /** Other projects' running sandboxes E2B counts beside these. */
  others: number;
  /** How many pauses answer busy (503) before one goes. */
  busy: number;
  /** A create or resume answered 429 (E2B's concurrency limit). */
  full: boolean;
  /** A create answered 429 with `Retry-After` (E2B's API rate limit). */
  paced: boolean;
  /** What the next pause saves. */
  pauseMode: "full" | "filesystem";
  /** The list answers with no `X-Total-Running`. */
  noCount: boolean;
  /** How many info calls answer 500 (E2B unreachable) before they answer again. */
  down: number;
  /** Answer the next status read after allocation with capacity unavailable. */
  busyInfo: boolean;
  /** Refuse a resumed sandbox's network update after connect succeeded. */
  refuseNetwork: boolean;
  /** A resume of a paused sandbox answered 429, creates still taken. */
  refuseResume: boolean;
  /** A runner command whose process start envd answers 502 (the sandbox went away). */
  broken: string | null;
  /** A runner digest whose installed bytes the loader finds are not their digest. */
  tampered: string | null;
  /** The protocol the runner's `state` reports. */
  protocol: number;
  /** The room left on the sandbox's disk: an upload larger is answered 507 (none: no bound). */
  room: number | null;
  /** A runner command that runs, but whose reply envd loses (answered 502 after it ran). */
  lost: string | null;
  /** The next kill kills, but its reply is lost (answered 502). */
  killLost: boolean;
  /** The next create makes its sandbox, but its reply is lost (answered 502). */
  createLost: boolean;
  /** The next resume resumes its sandbox, but its reply is lost (answered 502). */
  connectLost: boolean;
  /** The size `carry-out` reports of its archive, in place of the archive's own. */
  carryBytes: number | null;
  /**
   * The next run of a runner command, held as it arrives until the test lets it go
   * (`/release`): what it finds is read then. The state lists it while held (`held`).
   */
  hold: string | null;
}

const fake = {
  sandboxes: new Map<string, FakeSandbox>(),
  calls: [] as { method: string; path: string; body: unknown; query: string }[],
  files: new Map<string, string>(),
  /** Each upload under the loader's incoming directory: its bytes' digest. */
  incoming: new Map<string, string>(),
  commands: [] as { sandbox: string; argv: string[]; runner: string | null; user: string }[],
  rings: [] as unknown[],
  /** Each page the line sent the founder (`PAGER`, the pager queue's name). */
  pages: [] as unknown[],
  /** The commands held now (`hold`), each let go by `/release` or a reset. */
  held: [] as { command: string }[],
  script: null as unknown as Script,
  /**
   * The last sandbox id handed out. It counts on across resets, so a look the test before left
   * running never meets a new test's sandbox under its old id: it finds none, and forgets it.
   */
  next: 0,
  /** `next` at the last reset: an id at or below it is a sandbox of a test before this one. */
  born: 0,
  /**
   * E2B's clock: the test's own (its fake `Date`), handed at each reset, and as still as the
   * test's. A sandbox's window moves by `/age` alone.
   */
  now: 0,
};

function reset(now: number): void {
  fake.now = now;
  fake.born = fake.next;
  fake.sandboxes.clear();
  fake.calls = [];
  fake.files.clear();
  fake.incoming.clear();
  fake.commands = [];
  fake.rings = [];
  fake.pages = [];
  fake.held = [];
  fake.script = { signin: {}, state: { live: 1, quiet: false }, others: 0, busy: 0,
                  full: false, paced: false, pauseMode: "full", noCount: false, down: 0, busyInfo: false, refuseNetwork: false,
                  refuseResume: false, broken: null, tampered: null,
                  protocol: (env as unknown as { RUNNER_PROTOCOL: number }).RUNNER_PROTOCOL,
                  room: null, lost: null, killLost: false, createLost: false,
                  connectLost: false, carryBytes: null, hold: null };
}
reset(Date.now());

function info(box: FakeSandbox): unknown {
  return {
    templateID: box.template, sandboxID: box.id, clientID: "x", envdVersion: "0.10.0",
    ...(box.secure ? { envdAccessToken: box.token } : {}),
    startedAt: new Date(box.startedAt).toISOString(),
    endAt: new Date(box.startedAt + box.timeout * 1000).toISOString(), cpuCount: 2,
    memoryMB: 1024, diskSizeMB: 20000, state: box.state, metadata: box.metadata,
    network: box.network, lifecycle: { autoResume: false, onTimeout: "pause" },
    ...(box.state === "paused" ? { pauseMode: box.pauseMode } : {}),
  };
}

function running(): number {
  return [...fake.sandboxes.values()].filter((box) => box.state === "running").length
    + fake.script.others;
}

function envelope(message: unknown, flags = 0): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(message));
  const out = new Uint8Array(5 + body.length);
  out[0] = flags;
  new DataView(out.buffer).setUint32(1, body.length);
  out.set(body, 5);
  return out;
}

function b64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

async function sha256(bytes: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The loader: `install <sha>`, or a command by its runner's digest (`argv` without it). */
function loader(box: FakeSandbox, raw: string[]):
    { code: number; out: string; argv: string[]; runner: string | null } {
  const { exit, paths } = protocol();
  const [cmd, first, ...rest] = raw;
  if (first === paths.install) {
    const digest = rest[0] ?? "";
    const path = `${box.id}:${incomingDir()}${digest}`;
    const got = fake.incoming.get(path);
    fake.incoming.delete(path);
    const code = got === undefined ? exit.absent : got !== digest ? exit.mismatch : exit.ok;
    if (code === exit.ok) {
      box.runners.add(digest);
    }
    return { code, out: "", argv: [cmd!, paths.install, digest], runner: null };
  }
  const digest = first ?? "";
  const argv = [cmd!, ...rest];
  if (!/^[0-9a-f]{64}$/.test(digest)) {
    return { code: exit.usage, out: "", argv, runner: digest };
  }
  if (!box.runners.has(digest)) {
    return { code: exit.absent, out: "", argv, runner: digest };
  }
  if (fake.script.tampered === digest) {
    return { code: exit.mismatch, out: "", argv, runner: digest };
  }
  if (rest[0] === "adopt" || rest[0] === "carry-out") {
    return { code: fake.script.state.live > 0 ? exit.no : exit.ok, out: "", argv,
             runner: digest };
  }
  if (rest[0] === "prepare" && fake.script.state.live === 0) {
    box.runners = new Set([digest]);  // the other runners' bytes dropped, nothing living
  }
  return { ...runner(argv), argv, runner: digest };
}

function runner(argv: string[]): { code: number; out: string } {
  const { exit } = protocol();
  const [, command, arg] = argv;
  if (command === "signin-check") {
    return { code: fake.script.signin[arg ?? ""] ?? exit.no, out: "" };
  }
  if (command === "state") {
    return { code: exit.ok, out: JSON.stringify({ ...fake.script.state,
                                                  protocol: fake.script.protocol }) };
  }
  if (command === "quiet-wait") {
    return { code: exit.ok, out: JSON.stringify(fake.script.state) };
  }
  return { code: exit.ok, out: "" };
}

function connected(box: FakeSandbox, status = 200): Response {
  return Response.json({ sandboxID: box.id, envdAccessToken: box.token, templateID: "t",
                         clientID: "x", envdVersion: "0.10.0" }, { status });
}

async function api(request: Request, url: URL): Promise<Response> {
  if (request.headers.get("X-API-Key") !== "e2b_test_key_0000") {
    return Response.json({ code: 401, message: "bad key" }, { status: 401 });
  }
  const [, first, second, third, fourth] = url.pathname.split("/");
  const named = first === "v2" ? third : second;
  if (named !== undefined && Number(/^sbx(\d+)$/.exec(named)?.[1] ?? Infinity) <= fake.born) {
    // A look still running from a test before this one's reset: its sandbox is gone, as E2B
    // answers one it holds no more, and the call is that test's, never in this one's record.
    return Response.json({ code: 404, message: "no sandbox" }, { status: 404 });
  }
  const text = request.method === "GET" ? "" : await request.text();
  const body: unknown = text === "" ? null : JSON.parse(text);
  fake.calls.push({ method: request.method, path: url.pathname, body, query: url.search });
  if (request.method === "POST" && first === "v2" && second === "sandboxes" && !third) {
    if (fake.script.full) {
      return Response.json({ code: 429, message: "concurrency" }, { status: 429 });
    }
    if (fake.script.paced) {
      return Response.json({ code: 429, message: "Rate limit exceeded" },
                           { status: 429, headers: { "Retry-After": "1" } });
    }
    const b = body as { templateID: string; timeout: number; network: unknown; secure: boolean;
                        metadata: Record<string, string> };
    const id = `sbx${String(fake.next += 1).padStart(5, "0")}`;
    const box: FakeSandbox = { id, token: `envd-${id}`, state: "running", startedAt: fake.now,
                               timeout: b.timeout, pauseMode: null, network: b.network,
                               metadata: b.metadata, template: b.templateID,
                               secure: b.secure === true, runners: new Set() };
    fake.sandboxes.set(id, box);
    if (fake.script.createLost) {
      fake.script.createLost = false;
      return new Response("the reply was lost", { status: 502 });
    }
    return Response.json({ templateID: b.templateID, sandboxID: id, clientID: "x",
                           envdVersion: "0.10.0",
                           ...(box.secure ? { envdAccessToken: box.token } : {}) },
                         { status: 201 });
  }
  if (request.method === "GET" && first === "v2" && second === "sandboxes" && !third) {
    const states = (url.searchParams.get("state") ?? "running,paused").split(",");
    const [key, value] = (url.searchParams.get("metadata") ?? "=").split("=")
      .map(decodeURIComponent);
    const listed = [...fake.sandboxes.values()].filter((box) => states.includes(box.state)
      && (key === "" || box.metadata[key!] === value)).map(info);
    return Response.json(listed, { headers: fake.script.noCount ? {}
      : { "X-Total-Running": String(running()) } });
  }
  const id = named!;
  const action = first === "v2" ? fourth : third;
  const box = fake.sandboxes.get(id);
  if (box === undefined) {
    return Response.json({ code: 404, message: "no sandbox" }, { status: 404 });
  }
  if (request.method === "GET" && action === undefined) {
    if (fake.script.busyInfo) {
      fake.script.busyInfo = false;
      return Response.json({ code: 503, message: "busy" }, { status: 503 });
    }
    if (fake.script.down > 0) {
      fake.script.down -= 1;
      return Response.json({ code: 500, message: "down" }, { status: 500 });
    }
    return Response.json(info(box));
  }
  if (request.method === "DELETE") {
    fake.sandboxes.delete(id);
    if (fake.script.killLost) {
      fake.script.killLost = false;
      return new Response("the reply was lost", { status: 502 });
    }
    return new Response(null, { status: 204 });
  }
  if (action === "pause") {
    if (fake.script.busy > 0) {
      fake.script.busy -= 1;
      return Response.json({ code: 503, message: "busy" }, { status: 503 });
    }
    if (box.state === "paused") {
      return Response.json({ code: 409, message: "paused" }, { status: 409 });
    }
    box.state = "paused";
    box.pauseMode = fake.script.pauseMode;
    return new Response(null, { status: 204 });
  }
  if (action === "connect") {
    if (box.state === "running") {
      return connected(box);
    }
    if (fake.script.full || fake.script.refuseResume) {
      return Response.json({ code: 429, message: "concurrency" }, { status: 429 });
    }
    box.state = "running";
    box.startedAt = fake.now;
    box.timeout = (body as { timeout: number }).timeout;
    if (fake.script.connectLost) {
      fake.script.connectLost = false;
      return new Response("the reply was lost", { status: 502 });
    }
    return connected(box, 201);
  }
  if (action === "network" && request.method === "PUT") {
    if (fake.script.refuseNetwork) {
      return Response.json({ code: 500, message: "network down" }, { status: 500 });
    }
    box.network = body;
    return new Response(null, { status: 204 });
  }
  return Response.json({ code: 404, message: "no route" }, { status: 404 });
}

async function envd(request: Request, url: URL): Promise<Response> {
  const id = request.headers.get("E2b-Sandbox-Id") ?? "";
  const box = fake.sandboxes.get(id);
  if (box === undefined || (box.secure && request.headers.get("X-Access-Token") !== box.token)
      || request.headers.get("E2b-Sandbox-Port") !== "49983") {
    return new Response("unauthorized", { status: 401 });
  }
  if (box.state !== "running") {
    return new Response("paused", { status: 502 });
  }
  const user = atob((request.headers.get("Authorization") ?? "Basic ").slice(6)).split(":")[0]!;
  if (url.pathname === "/files" && request.method === "GET") {
    const file = fake.files.get(`${id}:${url.searchParams.get("path") ?? ""}`);
    return file === undefined ? new Response("no such file", { status: 404 })
      : new Response(file);
  }
  if (url.pathname === "/files") {
    const path = url.searchParams.get("path") ?? "";
    const bytes = await request.arrayBuffer();
    if (fake.script.room !== null && bytes.byteLength > fake.script.room) {
      return new Response("no space left on device", { status: 507 });
    }
    if (path.startsWith(incomingDir())) {
      // A runner's bytes: kept as their digest and size, not the bundle itself.
      const digest = await sha256(bytes);
      fake.incoming.set(`${id}:${path}`, digest);
      fake.files.set(`${id}:${path}`, `sha256:${digest} bytes:${bytes.byteLength}`);
    } else {
      fake.files.set(`${id}:${path}`, new TextDecoder().decode(bytes));
    }
    return Response.json([{ name: "x", type: "file", path }]);
  }
  if (url.pathname === "/process.Process/Start") {
    const bytes = new Uint8Array(await request.arrayBuffer());
    const length = new DataView(bytes.buffer).getUint32(1);
    const start = JSON.parse(new TextDecoder().decode(bytes.subarray(5, 5 + length))) as {
      process: { cmd: string; args: string[] } };
    const raw = [start.process.cmd, ...start.process.args];
    const install = raw[1] === protocol().paths.install;
    const command = install ? "install" : raw[2];
    if (command !== undefined && command === fake.script.broken) {
      // The process never starts: nothing of it runs.
      fake.commands.push({ sandbox: id, argv: [raw[0]!, ...raw.slice(install ? 1 : 2)],
                           runner: install ? null : raw[1]!, user });
      return new Response("envd went away", { status: 502 });
    }
    // A command is recorded in the log of the test it began in: one answered late, after the
    // next test's reset (an alarm's look still running from the test before), lands in the
    // discarded log, never in the next test's.
    const log = fake.commands;
    if (command !== undefined && command === fake.script.hold) {
      // Polled inside this request: workerd wakes no request by a promise another resolves.
      fake.script.hold = null;
      const held = { command };
      fake.held.push(held);
      while (fake.held.includes(held)) {
        await scheduler.wait(2);
      }
    }
    let done = loader(box, raw);
    const carry = `${id}:${protocol().paths.carry}`;
    if (done.argv[1] === "carry-out" && done.code === protocol().exit.ok) {
      // What lives in this sandbox alone, named by it, so a test sees where it went.
      const archive = `carry of ${id}`;
      fake.files.set(carry, archive);
      const bytes = new TextEncoder().encode(archive);
      done = { ...done, out: JSON.stringify({ bytes: fake.script.carryBytes ?? bytes.byteLength,
                                              sha256: await sha256(bytes) }) };
    }
    if (done.argv[1] === "carry-drop") {
      fake.files.delete(carry);
    }
    if (done.argv[1] === "carry-in") {
      const archive = fake.files.get(carry);
      fake.files.delete(carry);
      const took = archive !== undefined
        && await sha256(new TextEncoder().encode(archive)) === done.argv[2];
      done = { ...done, code: took ? protocol().exit.ok : 1 };
      if (took) {
        fake.files.set(`${id}:carried`, archive!);
      }
    }
    const argv = done.argv;
    log.push({ sandbox: id, argv, runner: done.runner, user });
    if (command !== undefined && command === fake.script.lost) {
      return new Response("envd went away", { status: 502 });  // it ran; its reply is lost
    }
    const parts = [envelope({ event: { start: { pid: 42 } } }),
                   ...(done.out === "" ? [] : [envelope({ event: { data: { stdout: b64(done.out) } } })]),
                   envelope({ event: { end: { exitCode: done.code, exited: true,
                                               status: `exit status ${done.code}` } } }),
                   envelope({}, 2)];
    return new Response(new Blob(parts), { headers: { "content-type": "application/connect+json" } });
  }
  return new Response("no route", { status: 404 });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.host === "api.e2b.app") {
      return api(request, url);
    }
    if (url.host === "sandbox.e2b.app") {
      return envd(request, url);
    }
    if (url.host === "fake.test") {
      if (url.pathname === "/reset") {
        reset((await request.json() as { now: number }).now);
        return Response.json({});
      }
      if (url.pathname === "/script") {
        Object.assign(fake.script, await request.json());
        return Response.json(fake.script);
      }
      if (url.pathname === "/release") {
        fake.held = [];
        return Response.json({});
      }
      if (url.pathname === "/age") {
        // A sandbox's running window moved back by `s` seconds: time passing in a test.
        const { id, s } = await request.json() as { id: string; s: number };
        fake.sandboxes.get(id)!.startedAt -= s * 1000;
        return Response.json({});
      }
      if (url.pathname === "/pause") {
        // E2B's own timeout pausing it, unseen by the Worker.
        const { id } = await request.json() as { id: string };
        fake.sandboxes.get(id)!.state = "paused";
        fake.sandboxes.get(id)!.pauseMode = "full";
        return Response.json({});
      }
      if (url.pathname === "/gone") {
        // E2B holds the sandbox no more (killed, or expired), unseen by the Worker.
        const { id } = await request.json() as { id: string };
        fake.sandboxes.delete(id);
        return Response.json({});
      }
      if (url.pathname === "/stray") {
        // A sandbox E2B holds under a tag whose row the Worker lost.
        const { metadata } = await request.json() as { metadata: Record<string, string> };
        const id = `sbx${String(fake.next += 1).padStart(5, "0")}`;
        fake.sandboxes.set(id, { id, token: `envd-${id}`, state: "paused", startedAt: fake.now,
                                 timeout: 60, pauseMode: "full", network: null, metadata,
                                 template: "t", secure: true, runners: new Set() });
        return Response.json({ id });
      }
      if (url.pathname === "/metadata") {
        // A sandbox's metadata set whole: one made from an older pin, or before any was named.
        const { id, metadata } = await request.json() as { id: string;
                                                          metadata: Record<string, string> };
        fake.sandboxes.get(id)!.metadata = metadata;
        return Response.json({});
      }
      if (url.pathname === "/runners") {
        // A sandbox's installed runners set whole: one born under an older Worker's.
        const { id, runners } = await request.json() as { id: string; runners: string[] };
        fake.sandboxes.get(id)!.runners = new Set(runners);
        return Response.json({});
      }
      return Response.json({ sandboxes: [...fake.sandboxes.values()].map((box) => ({
                               ...box, runners: [...box.runners] })), calls: fake.calls,
                             files: Object.fromEntries(fake.files), commands: fake.commands,
                             rings: fake.rings, pages: fake.pages,
                             held: fake.held.map((each) => each.command) });
    }
    return new Response(`the sandbox Worker reached ${url.host}, which is not E2B`,
                        { status: 599 });
  },
  /** The ring's and the pager's queue consumer, in tests: each ring and each page recorded. */
  async queue(batch: MessageBatch<unknown>): Promise<void> {
    const pager = (env as unknown as { PAGER: string }).PAGER;
    for (const message of batch.messages) {
      (batch.queue === pager ? fake.pages : fake.rings).push(message.body);
      message.ack();
    }
  },
};
