/**
 * The egress wire (gateway research §5.4; tasks 4 G4): the host, paths, header names, codes
 * and statuses the sandbox, the egress door (`doors/src/egress.ts`), the owner's object
 * (`owner/src/egress.ts`, `owner/src/network.ts`) and the gateway's forward speak, and the
 * environment a run's model clients reach the door by. Pure: nothing here reaches E2B or the
 * network.
 *
 * **The doors on the egress host.** A run's own path is `/r/<run>/<secret>`, the run's own
 * secret in it, so only a process holding the run's URLs (its CLI's environment) calls as
 * that run; without the secret, `/r/<run>` (its event door, the runner's). Before a model
 * call, the connection: `/r/<run>/<secret>/c/<connection>/<the provider's own path>`. The
 * run's MCP door is `/r/<run>/<secret>/mcp`; the sandbox's sign-in report `/signin`, a
 * sign-in's events `/signin/<sign-in>/events`, and the sync agent's doors `/sync/<door>`.
 *
 * **The environment** (`sandboxEnv`): one engine run's, and it carries only that run's own
 * credential. A run on the vendor's own sign-in in the sandbox carries no API-key or
 * base-URL variable at all, and none its record forbids (`forbid_env`), so the CLI runs on
 * the sign-in and never on a key or through the door. An API-key run carries its one
 * connection's: a base URL on the egress door and a placeholder key,
 * `ta_ph_<connection>_<random>`, which carries no secret: the door ignores it, the gateway
 * strips it with every other inbound credential (`forward.ts`) and injects the sealed one.
 * The names follow one rule, never a provider's own code: `<PROVIDER>_BASE_URL` and
 * `<PROVIDER>_API_KEY` (the provider id in upper case, `-` as `_`: `ANTHROPIC_BASE_URL`,
 * `OPENAI_API_KEY`, `GROQ_API_KEY`), `TA_<CONNECTION>_BASE_URL` and
 * `TA_<CONNECTION>_API_KEY`, and the engine's own names for that provider as its source
 * record declares them (`cli.api_key_env`). A base URL is the door, the run, the connection,
 * then the path of the sealed base URL: `https://egress.tinyassets.io/r/<run>/c/<connection>/`
 * for Anthropic's, `…/r/<run>/c/<connection>/v1` for OpenAI's, so a client appends its own
 * API path. A run on a declared endpoint (`DECLARED_PROVIDER`) also carries its model's record
 * with the API it speaks (`DECLARED_MODEL_ENV`), since no engine ships a catalog of one.
 */
import egress from "../egress.json" with { type: "json" };

import { object } from "./checks.ts";
import { DECLARED_PROVIDER, type EgressScope } from "./egress-scope.ts";
import { base64 } from "./envelope.ts";
import type { ModelRecord } from "./model-record.ts";
import type { CredentialKind, NetworkRule } from "./sandbox.ts";
import { type EgressCode, Refusal } from "./refusal.ts";
import { CONNECTION_ID, HEX64, RUN_ID, SIGNIN_ID } from "./ids.ts";
import { forbids } from "./text.ts";

// Read from `egress.json`, its one copy, as text, so this module holds strings alone. The
// sandbox's runner and probes are bundled from this module, so they carry that file and never
// `identity.json`, whose host the live stage changes (d3 §H).
/**
 * The egress door's host: always allowed, the one host E2B's transform is set on, and a custom
 * domain of the doors Worker (the deploy kit's mode `routes`).
 */
export const EGRESS_HOST = `${egress.host}`;
export const EGRESS_ORIGIN = `https://${EGRESS_HOST}`;
/**
 * The one resolver the sandbox may reach. Which resolver is best is unverified (research
 * §5.4.1); every pair check's `egress-probe` checks that the sandbox resolves through it and
 * nothing else.
 */
export const DNS_SERVERS: readonly string[] = Object.freeze(["1.1.1.1"]);
/** E2B's `ALL_TRAFFIC`: every address, what a sandbox's `denyOut` names. */
export const ALL_TRAFFIC = "0.0.0.0/0";

/**
 * A sandbox's `allowOut` for `hosts`: each once, sorted, then the egress door, last and
 * always (the owner's network document, the Worker's widening for a sign-in, and the
 * template's checks all list it so).
 */
export function allowList(hosts: Iterable<string>): string[] {
  const names = new Set(hosts);
  names.delete(EGRESS_HOST);
  return [...[...names].sort(), EGRESS_HOST];
}

/**
 * A network that lets out only `hosts` and the egress door, denies everything else, and
 * pins the resolvers; no transform rules (the owner's network document adds the door's).
 */
export function closedNetwork(hosts: Iterable<string>): {
  allowOut: string[]; denyOut: string[]; dnsServers: string[];
  rules: Record<string, readonly NetworkRule[]>;
} {
  return { allowOut: allowList(hosts), denyOut: [ALL_TRAFFIC], dnsServers: [...DNS_SERVERS],
           rules: {} };
}

/** The header E2B's transform sets to the sandbox's egress token. */
export const SANDBOX_HEADER = "x-ta-sandbox";
/** The header the transform sets to the egress generation its network was made under. */
export const GENERATION_HEADER = "x-ta-network-generation";

/**
 * The egress door's refusals of the headers E2B's transform sets (`SANDBOX_HEADER`,
 * `GENERATION_HEADER`): no token, one no MAC admits, one past its time (`doors/src/egress.ts`
 * `sandboxToken`), no live lease of it, and a generation not the current one (the owner's
 * `EgressLedger.open`). Each is decided from those headers before any byte goes upstream, and
 * E2B keeps a connection's transform as it was when the connection opened, so the sandbox's
 * sender sends a call refused so once more on a fresh connection (`trustedFetch`). Never
 * `egress_network_stale`: only the current transform carries its generation, so a fresh
 * connection is refused the same.
 */
export const TRANSFORM_CODES = Object.freeze([
  "egress_token_missing", "egress_token_unknown", "egress_token_expired",
  "egress_lease_closed", "egress_policy_stale",
] as const satisfies readonly EgressCode[]);

/** The refusal's code in an egress door's answer (`{error: {code}}`), or null. */
export function egressCodeOf(text: string): string | null {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;  // not the door's shape
  }
}

/**
 * The headers the egress door's one transform sets in a network document (an owner's plan,
 * or a live sandbox's as E2B's info returns it), or null when it sets none.
 */
export function doorHeaders(network: unknown): Readonly<Record<string, unknown>> | null {
  const rules = (network as { rules?: Record<string, unknown> } | null)?.rules;
  const door = rules?.[EGRESS_HOST];
  const first = Array.isArray(door) ? door[0] as { transform?: { headers?: unknown } } : undefined;
  const headers = first?.transform?.headers;
  return object(headers) ? headers : null;
}

/** `network` with the door's one transform setting `name` to `value` beside what it sets. */
function withDoorHeader<N extends { readonly rules: object }>(network: N, name: string,
                                                              value: string): N {
  const headers: Record<string, unknown> = { ...doorHeaders(network) };
  headers[name] = value;
  const rules: Record<string, unknown> = { ...network.rules };
  rules[EGRESS_HOST] = [{ transform: { headers } }];
  return { ...network, rules } as N;
}

/** The egress token a network document's door transform carries, or null: its one reader. */
export function egressTokenOf(network: unknown): string | null {
  const token = doorHeaders(network)?.[SANDBOX_HEADER];
  return typeof token === "string" && token !== "" ? token : null;
}

/**
 * `network` with the lease's egress token set in the door's transform, the one place it
 * goes (E2B sets it outside the VM): its one writer, for the start that opens the lease and
 * the sandbox Worker's re-apply.
 */
export function withEgressToken<N extends { readonly rules: object }>(network: N,
                                                                     token: string): N {
  return withDoorHeader(network, SANDBOX_HEADER, token);
}

/**
 * A generation's most decimal digits: every number of 15 digits is below 2^53, so the one
 * read back is the one written.
 */
const GENERATION_DIGITS = 15;
/** A generation as `GENERATION_HEADER` carries it: a whole number from 1, in decimal. */
const GENERATION_TEXT = new RegExp(`^(?=.{1,${GENERATION_DIGITS}}$)[1-9][0-9]*$`);
/** A placeholder key's random part (`sandboxEnv`): hex we mint, of these widths. */
const PLACEHOLDER_HEX_LEAST = 16;
const PLACEHOLDER_HEX_MOST = 64;
const PLACEHOLDER_PART =
  new RegExp(`^[0-9a-f]{${PLACEHOLDER_HEX_LEAST},${PLACEHOLDER_HEX_MOST}}$`);

/**
 * The egress generation a `GENERATION_HEADER` value names, or null: the one reader of its
 * text, for the egress door (a request's header) and a network document (`generationOf`).
 */
export function generationIn(header: unknown): number | null {
  return typeof header === "string" && GENERATION_TEXT.test(header) ? Number(header) : null;
}

/** The egress generation a network document's door transform carries, or null. */
export function generationOf(network: unknown): number | null {
  return generationIn(doorHeaders(network)?.[GENERATION_HEADER]);
}

/**
 * `network` with the egress `generation` it is made under set in the door's transform, so
 * E2B stamps it on every call through the door: its one writer, for the owner's network
 * document. A generation its reader would not read back is refused.
 */
export function withGeneration<N extends { readonly rules: object }>(network: N,
                                                                    generation: number): N {
  const text = String(generation);
  if (generationIn(text) !== generation) {
    throw new Refusal("invalid", "a policy generation is a whole number from 1");
  }
  return withDoorHeader(network, GENERATION_HEADER, text);
}
/**
 * The run's own secret as a header, where its CLI sends one (`run_secret_env`, its MCP
 * file's `headers`); the path carries it otherwise. Never forwarded (`x-ta-*`).
 */
export const RUN_HEADER = "x-ta-run";
/**
 * A paired device's key on its run's calls to the egress host (`device-egress.md`), which the
 * device's runner adds on the way out: never `Authorization`, which a model call's placeholder
 * key holds. Beside it the run's own secret, in the path or `RUN_HEADER`.
 */
export const DEVICE_HEADER = "x-ta-device";
/** The runner's own secret, beside the egress token, on its event and sign-in posts. */
export const RUNNER_HEADER = "x-ta-runner";
/**
 * A run's decide door's credential (`decideCredential`), which its CLI's hook sends: from the
 * run's environment (`DECIDE_ENV`), never its address, which only the root-owned hook names.
 */
export const DECIDE_HEADER = "x-ta-decide";
/** The sync agent's lease token on its sync doors (the lease's `sync` kind). */
export const SYNC_HEADER = "x-ta-sync";
/**
 * Every place's credential header: a device's key, the sandbox's egress token and its network
 * generation, and the runner's and the sync agent's secrets. Only a place's own shell puts one
 * on a call, never a run's CLI, so a place's forwarder strips each a CLI sets (`forwarder.ts`).
 */
export const PLACE_CREDENTIALS: readonly string[] = Object.freeze([
  DEVICE_HEADER, SANDBOX_HEADER, GENERATION_HEADER, RUNNER_HEADER, SYNC_HEADER]);
/** The gateway's own header on its answer, a blob resealed at the next version, for the object. */
export const RESEALED_HEADER = "x-ta-resealed";

/** How the egress door saw a stream end. */
export const OUTCOMES: readonly string[] = Object.freeze(["complete", "aborted", "failed",
                                                          "deadline", "ended"]);
export type Outcome = "complete" | "aborted" | "failed" | "deadline" | "ended";

/**
 * How often a streaming call's door beats its open reservation (`egressBeat`), in seconds:
 * the object settles a reservation lost three missed beats on (`LOST_AFTER_S`).
 */
export const EGRESS_BEAT_S = 60;

/** The sandbox's report of the engines' sign-ins, the runner's. */
const SIGNIN_DOOR = "/signin";
/** Every run's decide door, one path for all, the run named by its credential's header. */
const DECIDE_DOOR = "/decide";
/**
 * The sync agent's doors, each `/sync/<door>`, and the owner door whose answer each relays
 * (`doors/src/egress.ts` `serveSync`), which the sync agent reads (`RelayedAnswer`).
 */
export const SYNC_DOORS = Object.freeze({
  changes: "fileChanges", list: "fileList", read: "fileRead", chunks: "fileReadChunks",
  commit: "fileSyncCommit", upload_begin: "fileSyncUploadBegin",
  upload_chunks: "fileSyncUploadChunks", upload_abort: "fileSyncUploadAbort",
} as const);
export type SyncDoor = keyof typeof SYNC_DOORS;

/** The egress door's path segment before a connection id: `/c/<connection>/...`. */
const CONNECTION_SEGMENT = "c";
/** The egress door's path segment before a run id: `/r/<run>/...`. */
const RUN_SEGMENT = "r";

/**
 * A door on the egress host, as its path names it (`egressDoor`): a run's model call (its
 * run, its secret or none when its header carries it, a connection, the provider's own
 * path), a run's MCP door (by its own secret), the runs' decide door (each run by its
 * credential's header, `DECIDE_HEADER`), a run's event door (the runner's), the sandbox's
 * sign-in report, a sign-in's events (the runner's), or a sync agent's door.
 */
export type EgressDoor =
  | { readonly door: "model"; readonly run: string; readonly secret: string | undefined;
      readonly connection: string; readonly path: string }
  | { readonly door: "mcp"; readonly run: string; readonly secret: string | undefined }
  | { readonly door: "decide" }
  | { readonly door: "events"; readonly run: string }
  | { readonly door: "signin" }
  | { readonly door: "signin_events"; readonly signin: string }
  | { readonly door: "sync"; readonly sync: SyncDoor };

/**
 * The door a path on the egress host names, each id held to its own grammar (`ids.ts`), or
 * null for any other path: the one reader of the paths `runUrls`, `signinUrls` and
 * `egressBaseUrl` make.
 */
export function egressDoor(path: string): EgressDoor | null {
  const parts = path.split("/");
  if (parts[0] !== "") {
    return null;
  }
  if (path === SIGNIN_DOOR) {
    return { door: "signin" };
  }
  if (path === DECIDE_DOOR) {
    return { door: "decide" };
  }
  if (`/${parts[1]}` === SIGNIN_DOOR) {
    const signin = parts[2] ?? "";
    return parts.length === 4 && SIGNIN_ID.test(signin) && parts[3] === "events"
      ? { door: "signin_events", signin } : null;
  }
  if (parts[1] === "sync") {
    const sync = (Object.keys(SYNC_DOORS) as SyncDoor[]).find((name) => name === parts[2]);
    return parts.length === 3 && sync !== undefined ? { door: "sync", sync } : null;
  }
  const run = parts[2] ?? "";
  if (parts[1] !== RUN_SEGMENT || !RUN_ID.test(run)) {
    return null;
  }
  if (parts.length === 4 && parts[3] === "events") {
    return { door: "events", run };
  }
  const secret = HEX64.test(parts[3] ?? "") ? parts[3] : undefined;
  const rest = parts.slice(secret === undefined ? 3 : 4);
  if (rest.length === 1 && rest[0] === "mcp") {
    return { door: "mcp", run, secret };
  }
  const connection = rest[1] ?? "";
  const segments = rest.slice(2);
  return segments.length > 0 && rest[0] === CONNECTION_SEGMENT && CONNECTION_ID.test(connection)
    ? { door: "model", run, secret, connection, path: `/${segments.join("/")}` } : null;
}

/**
 * A run's own path on the egress host: `/r/<run>/<secret>`, before its model calls and its
 * MCP door. The run's own secret is in it, so only a process holding the run's URLs (its
 * CLI's environment) calls as that run; without the secret, `/r/<run>` (its event door,
 * the runner's).
 */
export function runPath(run: string, secret?: string): string {
  if (!RUN_ID.test(run)) {
    throw new Refusal("invalid", "invalid run");
  }
  if (secret !== undefined && !HEX64.test(secret)) {
    throw new Refusal("invalid", "invalid run secret");
  }
  return `/${RUN_SEGMENT}/${run}${secret === undefined ? "" : `/${secret}`}`;
}

/**
 * The run's MCP door (its `RUN_DOOR_SERVER`'s URL), its event door, and the sandbox's sign-in
 * report door, on the egress host.
 */
export function runUrls(run: string, secret: string):
    { readonly mcp: string; readonly mcp_bare: string; readonly events: string;
      readonly signin: string } {
  return Object.freeze({ mcp: `${EGRESS_ORIGIN}${runPath(run, secret)}/mcp`,
                         mcp_bare: `${EGRESS_ORIGIN}${runPath(run)}/mcp`,
                         events: `${EGRESS_ORIGIN}${runPath(run)}/events`,
                         signin: `${EGRESS_ORIGIN}${SIGNIN_DOOR}` });
}

/**
 * The runs' decide door, which a run's CLI's pre-tool hook asks of each tool call it sees
 * (R5 P-hooks), and the run's credential for it (`<run>:<secret>`, `DECIDE_HEADER`): on the
 * origin of the run's MCP door (the start's `urls.mcp`), which carries both, so the start
 * document names no other URL. The address is the same for every run, so a hook file every
 * run of an engine shares names it, and the credential, which the run's environment holds,
 * is all an agent could change: a forged one is refused.
 */
export function decideDoor(mcpUrl: string): { readonly url: string; readonly credential: string } {
  const url = new URL(mcpUrl);
  const door = egressDoor(url.pathname);
  if (door?.door !== "mcp" || door.secret === undefined) {
    throw new Refusal("invalid", "a run's MCP URL carries its run and secret");
  }
  return Object.freeze({ url: `${url.origin}${DECIDE_DOOR}`,
                         credential: `${door.run}:${door.secret}` });
}

/** The run and secret a decide credential names, each in its grammar, or null. */
export function decideCredential(value: string | null): { run: string; secret: string } | null {
  const [run, secret, ...rest] = (value ?? "").split(":");
  return rest.length === 0 && RUN_ID.test(run ?? "") && HEX64.test(secret ?? "")
    ? { run: run!, secret: secret! } : null;
}

/** A sign-in's event door, and the sandbox's sign-in report door, on the egress host. */
export function signinUrls(signin: string): { readonly events: string; readonly signin: string } {
  if (!SIGNIN_ID.test(signin)) {
    throw new Refusal("invalid", "invalid sign-in");
  }
  return Object.freeze({ events: `${EGRESS_ORIGIN}${SIGNIN_DOOR}/${signin}/events`,
                         signin: `${EGRESS_ORIGIN}${SIGNIN_DOOR}` });
}

/** A connection the sandbox may reach: its id, its provider and where it may be forwarded. */
export interface Egressible {
  readonly connection: string;
  readonly provider: string;
  readonly egress: EgressScope;
}

/** The environment-variable stem a name makes: upper case, every other character `_`. */
export function envStem(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

/**
 * One engine run, as its environment is made (from its record, by `sources/src/run-env.ts`'s
 * `runEnv`): the credential it runs on; an API-key run's connection (null on the vendor's
 * own sign-in); the engine's own variables for each provider's key: its base-URL variable
 * (none when its base URL comes by a file template) and key variable, and whether its base
 * URL is the sealed one on the door (`sealed`) or the door and the connection alone
 * (`connection`: its SDK appends the API version itself, as Gemini CLI's `@google/genai`
 * client appends `/v1beta`); the API of the model it runs, whose base it is given; and the
 * variables the credential forbids. No provider is named here.
 */
export interface EngineRun {
  /** The run itself, whose path its base URLs carry, so each call names its run. */
  readonly run: string;
  /** The run's own secret, which its base URLs carry beside it, or its header. */
  readonly secret: string;
  /** Where the CLI takes the secret as a header instead (its record's `run_secret_env`). */
  readonly secret_header?: { readonly env: string; readonly value: string };
  readonly credential: CredentialKind;
  readonly connection: string | null;
  /**
   * The API of the model an API-key run is given (its record's `api`, `modelApi`): its base is
   * the run's on a source that speaks several. Null on the vendor's own sign-in.
   */
  readonly api: string | null;
  /**
   * The record of the model an API-key run is given, as its connection keeps it (null on the
   * vendor's own sign-in): a run on a declared endpoint carries it (`DECLARED_MODEL_ENV`).
   */
  readonly model_record: ModelRecord | null;
  readonly api_key_env: Readonly<Record<string, {
    readonly base_url: string | null; readonly api_key: string;
    readonly base: "sealed" | "connection" }>>;
  readonly forbid_env: readonly string[];
}

/**
 * Where a run on a declared endpoint finds its model's record, with the API it speaks
 * (`{...record, api}`, the model as the gateway serves the endpoint by it), for its engine's
 * own file (`{model_record}`): the JSON's UTF-8 in base64, since the runner fills every
 * variable's value as a template, and the owner's own text in it must reach the engine as
 * written.
 */
export const DECLARED_MODEL_ENV = "TA_DECLARED_MODEL";

/**
 * The sealed base URL a run on `egress` is given: a service's one URL; a model source's, that
 * of the API its model speaks (`EngineRun.api`). An API the scope is not sealed for fails
 * loudly.
 */
export function sealedBase(egress: EgressScope, api: string): string {
  if ("kind" in egress) {
    return egress.base_url;
  }
  const row = egress.apis.find((entry) => entry.api === api);
  if (row === undefined) {
    throw new Refusal("run_config_invalid", "the run's model speaks an API its connection " +
                                            "is not sealed for");
  }
  return row.base_url;
}

/**
 * The base URL a run's clients use for a connection: the door, the run, the connection, the
 * path of `base` (its sealed base URL, `sealedBase`; or, with none, the door, the run and the
 * connection alone). The run is in the path so that each call names its run, and the door
 * holds it to that run's own connection: simultaneous runs each spend on their own.
 */
export function egressBaseUrl(connection: string, base: string | null, run: string,
                              secret: string | undefined): string {
  if (!CONNECTION_ID.test(connection)) {
    throw new Refusal("invalid", "invalid connection");
  }
  const path = base === null ? "/" : new URL(base).pathname;
  return `${EGRESS_ORIGIN}${runPath(run, secret)}/${CONNECTION_SEGMENT}/${connection}${
    path === "/" ? "/" : path.replace(/\/+$/, "")}`;
}

/**
 * Where a run reaches its agent's MCP server at `url` through its connector `connection`:
 * the run's own path on the egress door, then the server's own path and query exactly, so the
 * gateway sends each call to that URL with the connector's key put in, and the engine holds
 * only this URL, never the key.
 */
export function connectorUrl(connection: string, run: string, secret: string,
                             url: string): string {
  if (!CONNECTION_ID.test(connection)) {
    throw new Refusal("invalid", "invalid connection");
  }
  const server = new URL(url);
  return `${EGRESS_ORIGIN}${runPath(run, secret)}/${CONNECTION_SEGMENT}/${connection}${
    server.pathname}${server.search}`;
}

/**
 * One engine run's environment (`run`), from the owner's egress-able `connections`:
 * nothing on the vendor's own sign-in; on an API key, its one connection's base URL on the
 * door (its model's API's) and a placeholder key, `random()` making the placeholder's random
 * part (hex), under the rule's names and the engine's own; on a declared endpoint, its model's
 * record (`DECLARED_MODEL_ENV`). A placeholder carries no secret.
 * A connection that is not the owner's egress-able one, a provider the engine runs no key of,
 * a run given no API (or, on a declared endpoint, no model record), two names for one variable
 * that disagree, or a variable the credential forbids fails loudly.
 */
export function sandboxEnv(connections: readonly Egressible[], random: () => string,
                           run: EngineRun): Readonly<Record<string, string>> {
  if (run.credential === "vendor_login") {
    if (run.connection !== null) {
      throw new Refusal("run_config_invalid",
                        "a run on the vendor's own sign-in is on no connection");
    }
    return Object.freeze({});
  }
  const own = connections.find((entry) => entry.connection === run.connection);
  if (own === undefined) {
    throw new Refusal("run_config_invalid",
                      "an API-key run is on one of the owner's active connections");
  }
  const { connection, provider, egress } = own;
  if (!Object.hasOwn(run.api_key_env, provider)) {
    throw new Refusal("run_config_invalid",
                      "the engine runs on no key of this connection's provider");
  }
  if (run.api === null) {
    throw new Refusal("run_config_invalid", "an API-key run is given its model's API");
  }
  const env: Record<string, string> = {};
  const set = (name: string, value: string) => {
    if (env[name] !== undefined && env[name] !== value) {
      throw new Error(`the source records set ${name} to two values`);
    }
    if (forbids(run.forbid_env, name)) {
      throw new Error(`the run's credential forbids ${name}`);
    }
    env[name] = value;
  };
  // The secret in the path, unless the CLI sends it as a header (`RUN_HEADER`).
  const inPath = run.secret_header === undefined ? run.secret : undefined;
  const base = egressBaseUrl(connection, sealedBase(egress, run.api), run.run, inPath);
  const part = random();
  if (!PLACEHOLDER_PART.test(part)) {
    throw new Error(`a placeholder's random part is ${PLACEHOLDER_HEX_LEAST} to ` +
                    `${PLACEHOLDER_HEX_MOST} hex`);
  }
  const placeholder = `ta_ph_${connection}_${part}`;
  set(`TA_${envStem(connection)}_BASE_URL`, base);
  set(`TA_${envStem(connection)}_API_KEY`, placeholder);
  set(`${envStem(provider)}_BASE_URL`, base);
  set(`${envStem(provider)}_API_KEY`, placeholder);
  const names = run.api_key_env[provider]!;
  if (names.base_url !== null) {
    set(names.base_url, names.base === "connection"
      ? egressBaseUrl(connection, null, run.run, inPath) : base);
  }
  if (run.secret_header !== undefined) {
    if (!HEX64.test(run.secret)) {
      throw new Refusal("invalid", "invalid run secret");
    }
    set(run.secret_header.env, run.secret_header.value.replace("{run_secret}", run.secret));
  }
  set(names.api_key, placeholder);
  if (provider === DECLARED_PROVIDER) {
    if (run.model_record === null) {
      throw new Refusal("run_config_invalid",
                        "a run on a declared endpoint is given its model's record");
    }
    const model = JSON.stringify({ ...run.model_record, api: run.api });
    set(DECLARED_MODEL_ENV, base64(new TextEncoder().encode(model)));
  }
  return Object.freeze(env);
}
