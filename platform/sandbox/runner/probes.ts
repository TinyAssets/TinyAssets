/**
 * The template's standing checks, a bundle of their own beside the runner (the Worker's
 * build, `build/bundle.mjs`): nothing in the runner imports them, so the runner every sandbox
 * runs carries none of them, and this bundle carries what they judge by (the owner's run
 * environment, `runEnv` and `sandboxEnv`, the egress door's paths). The pair the deploy
 * looks for names both bundles' digests (`template/pair.ts`).
 *
 * The bundle is built with the digest of the runner built beside it (`TA_RUNNER_SHA`), and
 * runs through the template's loader as a runner does (`ta-runner install`, then
 * `ta-runner <sha> <command>`), only once that runner is installed and has prepared the
 * sandbox (`template/checks.ts`): every command but `plan` refuses unless that runner is in
 * place. It never runs `prepare` or `adopt`, which would drop the runner's bytes.
 *
 * Its commands are its own, not the Worker's protocol with the runner (`protocol.ts`):
 * - `plan`: what to check, as JSON (`Plan`), run on the host that runs the checks: the
 *   sandboxes and their lifetimes and networks, and every step's command and bound;
 * - `login-probe <engine>`: a record's sign-in up to its prompt, its shape judged;
 * - `route-probe <engine> <provider> <api> <model> <resolver>...`: a keyed engine's four turns
 *   on the door, on one sealed API of its provider's gateway record, given that API's model;
 * - `door-probe`: one heartbeat to the real egress door through E2B's transform, by the
 *   runner's own send under the loader's trust, and one MCP call through the sandbox's
 *   forwarder on its fixed port, each judged by the door's refusal (`door-probe.ts`);
 * - `egress-probe edge | hold | held`: what E2B's network does to a sandbox on an
 *   owner's open network, judged by the same door's refusals (`egress-probe.ts`).
 * Each prints its result as one JSON line and exits 0 when it passed, 3 when it did not.
 */
import { toolName } from "../../contract/src/acts";
import { RUN_DOOR_SERVER } from "../../contract/src/agent-definition";
import { sha256Hex } from "../../contract/src/digest";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

import { DECLARED_PROVIDER, type ModelScope, type Upstream } from "../../contract/src/egress-scope";
import { ALL_TRAFFIC, closedNetwork, DNS_SERVERS, egressBaseUrl, runUrls, sandboxEnv,
         sealedBase } from "../../contract/src/egress";
import { EGRESS_BODY_MAX } from "../../contract/src/limits";
import { FRAME_UNITS_MAX, readEvent, unfinishedAfter } from "../../contract/src/run-events";
import type { NetworkDocument } from "../../contract/src/sandbox";
import { type Catalog, builtinCatalog, modelInfos } from "../../gateway/src/catalog";
import { bundledSources, ownerRecord } from "../../sources/src/catalog";
import { newerFirst, pickable, shippedRanking } from "../../sources/src/ranking";
import type { SourceRecord } from "../../sources/src/schema";
import { runEnv } from "../../sources/src/run-env";
import { engineHosts, type Served, served, signsIn } from "../../sources/src/served";
import { SIGNIN_REFUSALS, signinShape } from "../../sources/src/signin";

import { invocation, isKept, keptPaths } from "./core/engine";
import { relocated } from "./core/forwarder";
import { lineEvent } from "./core/frames";
import { sendWith } from "./send";
import { DOOR_NETWORK, doorProbe } from "./door-probe";
import { EGRESS_COMMAND, egressCommand, NARROWED_NETWORK, OPEN_NETWORK } from "./egress-probe";
import { DOORS, openForwarder } from "./forward";
import { remove, safeDirs, safeWrite } from "./core/fsafe";
import { loginArgv, onTerminal, plain, type Prompt, prompted } from "./core/login";
import { type Layout, scratchOf } from "./core/layout";
import { agentFolder, skillsOf } from "./core/project";
import { engineEnv } from "./core/engine-env";
import { homeOf, record, sortedWalk, storeDir, systemOf } from "./core/session";
import { spawnBounded } from "./core/spawn";
import { COMMAND_MS, EXIT, RUNNERS, type StartDoc, STATE_DIR } from "./protocol";
import { type Captured, mcpLeg, mcpReply, outsideConnects, PROBE_TOOL, reply, type Reply,
         routeVerdict, type ToolCall } from "./route";
import { giveTree, loginFiles, withRunUser } from "./run-user";
import { binPath, SANDBOX, TERMINAL } from "./sandbox";
import { madeScratch } from "./scratch";
import { asUser, shared } from "./users";

/**
 * The digest of the runner built beside this bundle: `build/bundle.mjs` defines it, and
 * nothing runs this module unbundled.
 */
declare const TA_RUNNER_SHA: string;

const STATE = STATE_DIR;
const OK = EXIT.ok;
const NO = EXIT.no;

const PROBE = Object.freeze({
  plan: "plan",
  login: "login-probe",
  route: "route-probe",
  door: "door-probe",
  egress: EGRESS_COMMAND,
} as const);

/** One command in a check sandbox: its argv, its bound, and the network it runs under. */
export interface PlanStep {
  /** Which check it is: its result goes to the record's `logins`, `routes`, `door` or `egress`. */
  readonly check: "login" | "route" | "door" | "egress";
  /** This bundle's command and its arguments (`ta-runner <probes> ...argv`). */
  readonly argv: readonly string[];
  readonly timeout_s: number;
  /** The sandbox's network replaced with this before the step, or kept (null). */
  readonly network: NetworkDocument | null;
}

/** One throwaway sandbox of the template, and what runs in it, in order. */
export interface PlanSandbox {
  readonly name: string;
  /** Its lifetime: E2B kills it then, whatever the checks are doing. */
  readonly timeout_s: number;
  /** Its network at creation, or E2B's default, open (null). */
  readonly network: NetworkDocument | null;
  /** Commands as root after the runner's install and before its `prepare`, each to exit 0. */
  readonly setup: readonly { readonly argv: readonly string[]; readonly timeout_s: number }[];
  /** Its network replaced with this once the runner prepared it, or kept (null). */
  readonly prepared: NetworkDocument | null;
  readonly steps: readonly PlanStep[];
}

/** What the template's checks run (`plan`): every sandbox, and the runner each prepares. */
export interface Plan {
  /** The runner built beside this bundle, which each sandbox installs and prepares first. */
  readonly runner: string;
  /** `prepare`'s resolvers. */
  readonly resolvers: readonly string[];
  /** The runner's install and `prepare`, each's bound. */
  readonly install_s: number;
  readonly prepare_s: number;
  readonly sandboxes: readonly PlanSandbox[];
}

/** `strace` installed on the route probe's sandbox while its network is open, or nothing. */
const STRACE = "(command -v strace || (apt-get -qq update && apt-get -qq install -y strace)) " +
  ">/dev/null 2>&1; command -v strace >/dev/null";

/** A gateway record, its upstream named. */
type Sealing = SourceRecord & { readonly upstream: Upstream };

/**
 * The declared endpoint a probe of a declared key's route (`DECLARED_PROVIDER`) is sealed by,
 * as an owner declares one (`ownerRecord`, the key door's check): on the one API every engine
 * that runs a declared key speaks, with one model of its own, which `engine` runs. No request
 * reaches its origin: the probe's door answers in its place.
 */
function declaredEndpoint(engine: string): Sealing {
  const origin = "https://llm.example.com";
  return ownerRecord("probe-endpoint", {
    id: "probe-endpoint", display_name: "Probe endpoint", connect: ["api_key"],
    curated: false, provider: DECLARED_PROVIDER,
    apis: [{ api: "openai-completions", base_url: `${origin}/v1` }],
    auth: { header: "authorization", scheme: "Bearer" }, verify_url: `${origin}/v1/models`,
    endpoints: [{ origin, paths: ["/v1/chat/completions"], methods: ["POST"] },
                { origin, paths: ["/v1/models"], methods: ["GET"] }],
    engines: [engine],
    models: [{ id: "probe-model", name: "Probe model", reasoning: false, input: ["text"],
               contextWindow: 128000, maxTokens: 8192,
               cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }],
  }) as Sealing;
}

/**
 * The gateway record that seals `provider`'s key for `engine`: a declared key's, the probe's
 * own declared endpoint (`declaredEndpoint`).
 */
function sealing(provider: string, engine: string): Sealing {
  if (provider === DECLARED_PROVIDER) {
    return declaredEndpoint(engine);
  }
  const sources = bundledSources();
  const found = [...sources.ids()].sort().map((id) => sources.get(id)!).find((record) =>
    record.upstream?.provider === provider && record.connect.includes("api_key")
    && (record.engines ?? []).includes(engine));
  if (found === undefined) {
    throw new Error(`no gateway record seals ${provider}'s key for ${engine}`);
  }
  return found as Sealing;
}

/**
 * The model a route step on `api` names: of the models the gateway's catalog lists a
 * connection of `record` on that API (`modelInfos`, as the gateway lists one), those a run may
 * be given on its own (`pickable`, the key's payment unknown), the one the platform's ranking
 * places first, newer first within its entry (`newerFirst`): the model `auto` gives a run on
 * a lone key of `record` on that API, when the ranking ranks one.
 */
function probeModel(catalog: Catalog, record: Sealing, api: string): string {
  const ranking = shippedRanking();
  const provider = record.upstream.provider;
  const rank = (id: string) => ranking.rank(provider, id)?.entry ?? Number.MAX_SAFE_INTEGER;
  const [first] = modelInfos(catalog, record.upstream)
    .filter((model) => model.api === api && pickable(record, model.id, null))
    .sort((a, b) => rank(a.id) - rank(b.id) || newerFirst(a.id, b.id));
  if (first === undefined) {
    throw new Error(`the gateway's catalog lists no model a run may be given on ${
      record.id}'s ${api}`);
  }
  return first.id;
}

/**
 * The checks: the runner's way to the real egress door through E2B's transform (`door-probe`),
 * first; each record's sign-in under the production egress allowlist widened by that
 * engine's own hosts, as the sandbox Worker widens a sign-in's network; E2B's network under an
 * owner's open network, then narrowed to the door (`egress-probe`); every keyed engine
 * on every API of every provider it keys, given that API's model (`probeModel`), on a sandbox
 * whose network denies everything once prepared.
 */
export function plan(runner: string): Plan {
  const catalog = builtinCatalog();
  const logins: PlanStep[] = [{ check: "door", timeout_s: COMMAND_MS / 1000,
                                argv: [PROBE.door], network: DOOR_NETWORK }];
  const routes: PlanStep[] = [];
  for (const rec of served().values()) {
    const cli = rec.cli;
    if (signsIn(rec)) {
      logins.push({ check: "login", timeout_s: 180, argv: [PROBE.login, rec.id],
                    network: closedNetwork(engineHosts(rec.id)) });
    }
    for (const provider of Object.keys(cli.api_key_env ?? {}).sort()) {
      const record = sealing(provider, rec.id);
      for (const { api } of record.upstream.apis) {
        routes.push({ check: "route", timeout_s: 300, network: null,
                      argv: [PROBE.route, rec.id, provider, api,
                             probeModel(catalog, record, api), ...DNS_SERVERS] });
      }
    }
  }
  return {
    runner, resolvers: [...DNS_SERVERS], install_s: 120, prepare_s: 300,
    sandboxes: [
      { name: "logins", timeout_s: 900, network: closedNetwork([]), setup: [], prepared: null,
        steps: logins },
      { name: "egress", timeout_s: 600, network: OPEN_NETWORK, setup: [], prepared: null,
        steps: [
          { check: "egress", timeout_s: 180, argv: [PROBE.egress, "edge"], network: null },
          { check: "egress", timeout_s: 60, argv: [PROBE.egress, "hold"], network: null },
          { check: "egress", timeout_s: 60, argv: [PROBE.egress, "held"],
            network: NARROWED_NETWORK },
        ] },
      { name: "routes", timeout_s: 1800, network: null,
        setup: [{ argv: ["/bin/sh", "-c", STRACE], timeout_s: 600 }],
        prepared: { allowOut: [], denyOut: [ALL_TRAFFIC], dnsServers: [...DNS_SERVERS],
                    rules: {} },
        steps: routes },
    ],
  };
}

/**
 * The standing check of a record's sign-in (at every pair check, so at every pinned CLI's
 * version bump): the record's login run, as a sign-in runs it, up to
 * the prompt its patterns find, then stopped. Its answer: whether the prompt is the record's
 * own shape (`signinShape`), the URL's host, whether a code was shown, and whether the URL
 * would send the owner's browser back to `localhost` (which strands it). No account needed.
 */
async function loginProbe(engine: string): Promise<number> {
  const rec = record(engine);
  const login = rec.cli.login;
  if (login === undefined) {
    throw new Error(`engine ${engine} has no vendor sign-in`);
  }
  let shown: Prompt = { url: null, code: null };
  await withRunUser(rec, `probe-${rec.id}-${process.pid}`,
                    { signedIn: true, resumes: null, keeps: false }, async (session) => {
    const { as, home } = session;
    loginFiles(rec, session);
    // As long as a command may take: a CLI that shows no prompt by then shows none. The
    // answer waits for its close, so no exited child is left unreaped for the user's
    // processes' kill to wait on.
    const cli = spawnBounded(asUser(as, [shared()],
                                    onTerminal(loginArgv(login, binPath(rec)),
                                               TERMINAL)),
                             { env: engineEnv(rec, home), cwd: home,
                               stdio: ["pipe", "pipe", "pipe"] }, COMMAND_MS);
    let text = "";
    const read = (data: Buffer) => {
      text = (text + plain(data.toString("utf8"))).slice(-FRAME_UNITS_MAX);
      shown = prompted(login, text, shown);
      const wantsCode = login.code_pattern !== undefined;
      if (shown.url !== null && (!wantsCode || shown.code !== null)) {
        cli.stop();
      }
    };
    cli.child.stdout!.on("data", read);
    cli.child.stderr!.on("data", read);
    await cli.exit;
  });
  const redirect = shown.url === null ? null : new URL(shown.url).searchParams.get("redirect_uri");
  const local = redirect !== null && /^https?:\/\/(?:localhost|127\.|\[::1\])/.test(redirect);
  const refused = shown.url === null ? null
    : signinShape(rec, "sandbox", shown.url, shown.code);
  const why = shown.url === null ? "no sign-in URL shown"
    : local ? "the URL sends the browser back to localhost"
      : refused === null ? null : SIGNIN_REFUSALS[refused];
  process.stdout.write(JSON.stringify({
    engine, ok: why === null, reason: why,
    host: shown.url === null ? null : new URL(shown.url).hostname, code_shown: shown.code !== null }));
  return why === null ? OK : NO;
}

// -- the route probe --------------------------------------------------------------------

/** How much of a probe turn's stderr is kept: its end, where a CLI says why it stopped. */
const STDERR_TAIL = 600;

/** How long one probe turn may take: a command's bound. */
const ROUTE_PROBE_MS = COMMAND_MS;

const hex = (bytes: number) => randomBytes(bytes).toString("hex");

/**
 * Another place's workspace root, where the third turn's agent folder is: another working
 * folder for the same agent, as a device's is (its own data folder's).
 */
const ELSEWHERE: Layout = Object.freeze({ ...SANDBOX, workspace: "/var/lib/ta-route-elsewhere" });

/** The sealed APIs a provider's key goes to, as the gateway's record for it says. */
function sealedScope(provider: string, engine: string): ModelScope {
  return { apis: sealing(provider, engine).upstream.apis.map((row) => ({ ...row, meter: null })),
           endpoints: [] };
}

/**
 * The call of the run's door's tool a probe's model makes, in the CLI's own terms: the tool by
 * the name the record gives an MCP server's tool (`decide.mcp`), or through the CLI's own tool
 * where the record says it takes no direct call (`mcp.via`).
 */
function doorCall(rec: Served): ToolCall {
  const decide = rec.cli.decide;
  if ("unsupported" in decide) {
    throw new Error(`engine ${rec.id}'s record names no MCP tool (cli.decide.mcp)`);
  }
  const name = toolName(decide.mcp, RUN_DOOR_SERVER, PROBE_TOOL.name);
  const via = rec.cli.mcp.via;
  return via === undefined ? { name }
    : { name: via.tool, input: via.input.replaceAll("{tool}", name) };
}

/**
 * One probe turn's outcome: its working folder, its exit, the session it named, whether it
 * gave its final text, as a run reads its answer: its engine saying it finished.
 */
interface ProbeTurn {
  readonly cwd: string;
  /** Its stderr's last `STDERR_TAIL` characters, in the result when it failed. */
  readonly stderr: string;
  readonly exit: number;
  readonly session_id: string | null;
  readonly answered: boolean;
  readonly resumed: boolean;
  readonly connects: string[];
}

/**
 * One keyed engine on one provider's sealed `api`, given `model`, run as a run runs it (the
 * real `invocation`, `runEnv` and `sandboxEnv`, and the run session, `withRunUser`, for an
 * API-key run): its start the real one, its doors moved to the forwarder's fixed port
 * (`relocated`, `DOORS`) as a run's are, where a capture server stands in for the forwarder,
 * as root, at the doors' real paths: it answers the MCP door as a server does (`mcpReply`)
 * and each model request with a minimal valid reply in that API's wire format, the first that
 * can carry it a call of the door's tool (`doorCall`), and no later one, so a CLI that refuses
 * the call still ends its turn; the CLI under `strace` for its connects, with
 * a fake sign-in seeded in every one of its store's `secret_paths`. Four turns: a new
 * conversation; its resume (its home made again from the store with the files the record's
 * `resume_paths` name alone, as the next run's is), compacting first where the record says
 * how (`cli.compaction`); its resume at another place, the same way but in another working
 * folder (`ELSEWHERE`), its start saying the session moved (the record's `fork_argv` where it
 * has one), as a conversation's next run at another place is; and there, a moved start of a
 * session the place does not hold. The first three must exit 0 with their final text, the
 * first name its session where the record resumes by one, the others resume it and carry the
 * first turn's own word, a compaction be seen, and the third run in another folder than the
 * first. The fourth must refuse loudly, never start afresh with the conversation's context
 * lost (Fact 8): a non-zero exit, its reason on stderr (which a run posts as `ta.stderr`), no
 * final text and no model request. Every request of all four is judged (`routeVerdict`).
 */
async function probeRoute(rec: Served, provider: string, api: string, model: string,
                          resolvers: readonly string[]): Promise<Record<string, unknown>> {
  const cli = rec.cli;
  const egress = sealedScope(provider, rec.id);
  const requests: Captured[] = [];
  const call = doorCall(rec);
  // What the door's tool answers, which the CLI's next model request carries once it gave it.
  const word = `pong${hex(8)}`;
  let called = false;
  const server = createHttpServer((request: IncomingMessage, response) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= EGRESS_BODY_MAX) {
        chunks.push(chunk);
      }
    });
    request.on("end", () => {
      const captured: Captured = {
        method: request.method ?? "", url: request.url ?? "",
        headers: Object.fromEntries(Object.entries(request.headers).map(([name, value]) =>
          [name, Array.isArray(value) ? value.join(", ") : value ?? ""])),
        body: Buffer.concat(chunks).toString("utf8") };
      requests.push(captured);
      let answer: Reply;
      if (captured.url.split("?")[0]!.endsWith("/mcp")) {
        answer = mcpReply(captured, word);
      } else {
        const made = reply(api, captured, called ? null : call);
        called ||= made.called;
        answer = made;
      }
      response.writeHead(answer.status, { "content-type": answer.type });
      response.end(answer.body);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(SANDBOX.doorsPort, "127.0.0.1", resolve);
  });
  const run = `run_${hex(16)}`;
  const secret = hex(32);
  const connection = `c${hex(12)}`;
  const marker = `ta_fake_signin_${hex(16)}`;
  // The first turn's own word, which a resumed turn's requests carry only if it loaded the
  // first turn's history (a CLI that silently starts afresh fails).
  const nonce = `probe${hex(8)}`;
  const engine = runEnv(bundledSources(), rec.id, "api_key");
  // Its model's record, as the launcher hands a run on a key the one its connection lists.
  const record = modelInfos(builtinCatalog(), sealing(provider, rec.id).upstream)
    .find((one) => one.id === model) ?? null;
  const keyed = sandboxEnv([{ connection, provider, egress }], () => hex(16),
                           { ...engine, run, secret, connection, api, model_record: record });
  const placeholder = Object.values(keyed).find((value) => value.startsWith("ta_ph_"))!;
  const names = cli.api_key_env![provider]!;
  const inPath = engine.secret_header === undefined ? secret : undefined;
  const prefix = new URL(egressBaseUrl(connection, names.base_url !== null
    && names.base === "connection" ? null : sealedBase(egress, api), run, inPath)).pathname;
  const first: StartDoc = {
    run, agent: "route-probe", conversation: `cv_${hex(16)}`, engine: rec.id,
    credential: "api_key", model, fallbacks: [], session_id: null, session_moved: false,
    prompt: `Remember the word ${nonce}. Reply with the word OK.`, unattended: false,
    authority: "owner",
    lease: { lease_id: hex(16), epoch: 1 },
    config: { generation: 1, egress: { mode: "open", destinations: [] },
              env: { ...engine.env, ...keyed }, inherit: engine.inherit },
    urls: runUrls(run, secret), mcp_servers: {}, hooks: {} };
  // A fake sign-in in each of the store's secret paths: if any of it reaches a request, a
  // key run's home carried the sign-in. Its marker alone, in no engine's file shape: the store
  // is root's alone, a key run's home takes no secret path from it (`makeHome`), and a turn
  // whose home holds one fails before its CLI starts (`carried`), so no engine is ever handed
  // it to parse.
  const store = `${storeDir(SANDBOX)}/${rec.id}`;
  // What the store held before the probe: only what the probe adds (its fake sign-in, its
  // turns' sessions) goes at its end.
  const had = new Set(existsSync(store) ? sortedWalk(store) : []);
  const seeded: string[] = [];
  for (const rel of keptPaths(rec).secrets) {
    const concrete = rel.split("/").map((part) => part === "*" ? "probe" : part).join("/");
    const path = join(store, concrete.endsWith("/") ? `${concrete}probe.json` : concrete);
    if (!existsSync(path)) {
      safeDirs("/", dirname(path), 0o700);
      safeWrite(store, path, new TextEncoder().encode(marker), 0o600);
      seeded.push(path);
    }
  }
  const name = `route-${rec.id}-${process.pid}`;
  const agentDir = (layout: Layout) => agentFolder(layout.workspace, first.agent);
  const turns: ProbeTurn[] = [];

  /**
   * One turn, as one run runs at `layout`'s workspace: its own user and home, then its home
   * kept and dropped.
   */
  const turn = async (start: StartDoc, resumed: boolean, extra: readonly string[],
                      layout: Layout): Promise<ProbeTurn> => {
    const home = homeOf(SANDBOX, name);
    const system = systemOf(SANDBOX, name);
    const trace = `${STATE}/route-${name}.trace`;
    const call = invocation(rec, relocated(start, DOORS), process.env, {
      layout, home, sessions: store, system, folders: [],
      skills: [...skillsOf(layout.workspace, start.agent).values()] });
    if (call.resumed !== resumed) {
      throw new Error(resumed ? "a resumed turn does not resume the first"
        : "the first turn resumes nothing");
    }
    try {
      return await withRunUser(rec, name, { signedIn: false, resumes: start.session_id,
                                            keeps: true, files: call.files,
                                            copies: call.copies }, async ({ as }) => {
        const carried = [...sortedWalk(home)].filter((rel) =>
          isKept(keptPaths(rec).secrets, rel));
        if (carried.length > 0) {
          throw new Error(`an API-key run's home carries the sign-in's ${carried.join(", ")}`);
        }
        giveTree(call.cwd, as);
        const argv = [call.argv[0]!, ...extra, ...call.argv.slice(1)];
        const probe = spawnBounded(["strace", "-f", "-qq", "-e", "trace=connect", "-o", trace,
                                    "--", ...asUser(as, [shared()], argv)], {
          cwd: call.cwd, env: call.env,
          stdio: [call.stdin === null ? "ignore" : "pipe", "pipe", "pipe"] }, ROUTE_PROBE_MS);
        const { child } = probe;
        let session: string | null = null;
        let said = false;
        let unfinished = false;
        let text = "";
        let stderr = "";
        child.stderr!.on("data", (data: Buffer) => {
          stderr = (stderr + data.toString("utf8")).slice(-STDERR_TAIL);
        });
        if (call.stdin !== null) {
          child.stdin!.on("error", () => undefined);
          child.stdin!.end(call.stdin);
        }
        createInterface({ input: child.stdout! }).on("line", (line) => {
          if (line.trim() === "") {
            return;
          }
          const read = readEvent(cli.engine.events, lineEvent(line));
          session = read.session_id ?? session;
          if (read.text !== null) {
            // Its final text, as the run reads it: deltas accumulated where the record says.
            text = read.text.accumulate ? text + read.text.value : read.text.value;
            said ||= text.includes("OK");
          }
          unfinished = unfinishedAfter(unfinished, read);
        });
        const exit = await probe.exit;
        return { cwd: call.cwd, stderr, exit, session_id: session, answered: said && !unfinished,
                 resumed: call.resumed,
                 connects: outsideConnects(existsSync(trace) ? readFileSync(trace, "utf8") : "",
                                           resolvers) };
      });
    } finally {
      remove(trace);
    }
  };

  let failed: string | null = null;
  let compacted: boolean | null = null;
  let history: boolean | null = null;
  try {
    if (spawnSync("strace", ["-V"], { encoding: "utf8" }).status !== 0) {
      throw new Error("strace is not installed in the probe's sandbox");
    }
    for (const layout of [SANDBOX, ELSEWHERE]) {
      const dir = agentDir(layout);
      remove(dir);
      safeDirs("/", dir, 0o755);
      writeFileSync(`${dir}/agent.json`, JSON.stringify({ engine: rec.id, scopes: [] }));
      writeFileSync(`${dir}/AGENTS.md`, "# Route probe\n\nReply with the word OK.\n");
    }
    // Its agent's scratch, which its environment names, made as a run's is.
    madeScratch(first.agent);
    const one = await turn(first, false, [], SANDBOX);
    turns.push(one);
    if (one.exit !== 0 || !one.answered) {
      throw new Error(`the first turn did not complete (exit ${one.exit}${one.answered ? ""
        : ", no finished final text"})`);
    }
    if (one.session_id === null) {
      throw new Error("the first turn named no session to resume");
    }
    const before = requests.length;
    const two = await turn({ ...first, session_id: one.session_id,
                             prompt: "Reply with the word OK once more." }, true,
                           cli.compaction?.argv ?? [], SANDBOX);
    turns.push(two);
    if (two.exit !== 0 || !two.answered) {
      throw new Error(`the resumed turn did not complete (exit ${two.exit}${two.answered ? ""
        : ", no finished final text"})`);
    }
    history = requests.slice(before).some((request) => request.body.includes(nonce));
    if (!history) {
      throw new Error("the resumed turn's requests carry none of the first turn's history");
    }
    if (cli.compaction !== undefined) {
      compacted = requests.slice(before).some((request) =>
        request.body.includes(cli.compaction!.marker));
      if (!compacted) {
        throw new Error("the resumed turn made no compaction request");
      }
    }
    // The session the owner keeps after the second turn: the one it named, or the first's.
    const beforeMove = requests.length;
    const three = await turn({ ...first, session_id: two.session_id ?? one.session_id,
                               session_moved: true,
                               prompt: "Reply with the word OK at another place." }, true, [],
                             ELSEWHERE);
    turns.push(three);
    if (three.cwd === one.cwd) {
      throw new Error("the turn at another place ran in the first turn's working folder");
    }
    if (three.exit !== 0 || !three.answered) {
      throw new Error(`the turn at another place did not complete (exit ${three.exit}${
        three.answered ? "" : ", no finished final text"})`);
    }
    history = requests.slice(beforeMove).some((request) => request.body.includes(nonce));
    if (!history) {
      throw new Error("the turn at another place's requests carry none of the first turn's " +
                      "history");
    }
    const beforeMissing = requests.length;
    const four = await turn({ ...first, session_id: randomUUID(), session_moved: true }, true,
                            [], ELSEWHERE);
    turns.push(four);
    const asked = requests.slice(beforeMissing).some((request) =>
      !request.url.split("?")[0]!.endsWith("/mcp"));
    const quiet = [four.exit === 0 ? "exited 0" : null, four.answered ? "gave a final text" : null,
                   asked ? "asked the model" : null,
                   four.stderr.trim() === "" ? "said nothing on stderr" : null]
      .filter((why) => why !== null);
    if (quiet.length > 0) {
      throw new Error("the turn resuming a session its place does not hold did not refuse it " +
                      `loudly: it ${quiet.join(", ")}`);
    }
  } catch (error) {
    failed = String(error instanceof Error ? error.message : error);
  } finally {
    remove(agentDir(SANDBOX));
    remove(ELSEWHERE.workspace);
    remove(scratchOf(SANDBOX, first.agent));
    for (const rel of existsSync(store) ? sortedWalk(store) : []) {
      if (!had.has(rel)) {
        remove(join(store, rel));  // the probe's own sessions and its fake sign-in
      }
    }
    for (const path of seeded) {
      remove(path);
    }
    server.close();
  }
  // What the CLI did is judged whatever happened: a leak or an outside connect is named
  // before the turn's own failure.
  const mcp = [new URL(first.urls.mcp).pathname, new URL(first.urls.mcp_bare).pathname];
  const reason = routeVerdict(requests, turns.flatMap((each) => each.connects), {
    prefix, placeholder, secret, marker, resolvers, mcp, answer: word,
    secretInHeader: engine.secret_header !== undefined }) ?? failed;
  return { engine: rec.id, provider, api, model, ok: reason === null, reason,
           turns: turns.map((each) => ({ exit: each.exit, answered: each.answered,
                                         resumed: each.resumed,
                                         ...(each.exit === 0 && each.answered ? {}
                                           : { stderr: each.stderr.trim() }) })),
           compacted, history, mcp: mcpLeg(requests, mcp, word),
           requests: requests.map((request) => `${request.method} ${request.url.split("?")[0]}`),
           connects: [...new Set(turns.flatMap((each) => each.connects))] };
}


/**
 * The route probe of one keyed engine on one provider's sealed API, given its model
 * (`route-probe <engine> <provider> <api> <model> <resolver>...`, on a sandbox whose network
 * denies all), run as a run runs it (`probeRoute`): its one JSON line.
 */
async function routeProbe(engine: string, provider: string, api: string, model: string,
                          resolvers: readonly string[]): Promise<number> {
  const rec = record(engine);
  if (rec.cli.api_key_env?.[provider] === undefined) {
    throw new Error(`engine ${engine} runs on no API key of provider ${provider}`);
  }
  const result = await probeRoute(rec, provider, api, model, resolvers);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return result["ok"] === true ? OK : NO;
}

/**
 * Why this sandbox cannot be checked by this bundle, or null: the runner it was built beside
 * must be installed here, byte for byte, as the loader installed it.
 */
function unpaired(): string | null {
  const file = `${RUNNERS}/${TA_RUNNER_SHA}/runner.mjs`;
  if (!existsSync(file)
      || sha256Hex(readFileSync(file)) !== TA_RUNNER_SHA) {
    return `the runner ${TA_RUNNER_SHA} the probes were built beside is not installed here`;
  }
  return null;
}

export async function main(argv: readonly string[]): Promise<number> {
  const [command, ...args] = argv;
  if (command === PROBE.plan) {
    process.stdout.write(`${JSON.stringify(plan(TA_RUNNER_SHA))}\n`);
    return OK;
  }
  if (command !== PROBE.login && command !== PROBE.route && command !== PROBE.door
      && command !== PROBE.egress) {
    process.stderr.write(`probes: no command ${String(command)}\n`);
    return EXIT.usage;
  }
  const refused = unpaired();
  if (refused !== null) {
    throw new Error(refused);
  }
  if (command === PROBE.login) {
    return loginProbe(args[0] ?? "");
  }
  if (command === PROBE.door) {
    const result = await doorProbe(sendWith({}), openForwarder);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.ok ? OK : NO;
  }
  if (command === PROBE.egress) {
    return egressCommand(args, openForwarder);
  }
  const [engine, provider, api, model, ...resolvers] = args;
  if (model === undefined) {
    process.stderr.write("probes: route-probe <engine> <provider> <api> <model> <resolver>...\n");
    return EXIT.usage;
  }
  return routeProbe(engine!, provider!, api!, model, resolvers);
}

main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
  process.stderr.write(`probes: ${String(error)}\n`);
  process.exit(1);
});
