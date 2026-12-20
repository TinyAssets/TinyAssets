/**
 * The platform's canary (d3 §J2, §A7): the platform checked from outside, through its public
 * routes, as a user's client reaches it. It runs on GitHub's runners
 * (`.github/workflows/platform-canary.yml`), started every ten minutes by the doors' clock
 * (`doors/src/canary-clock.ts`), and after each deploy by the kit (`deploy.ts`). A check run
 * inside Cloudflare could not prove the routes: a Worker's fetch of its own zone's routes never
 * reaches them.
 *
 *   node --experimental-strip-types platform/deploy/canary.ts [--side doors|old] [--clock]
 *        [--full] [--result <file>]
 *   node --experimental-strip-types platform/deploy/canary.ts --smoke <version id>
 *
 * It first reads which side serves: the doors, when the resource document on their host (the
 * identity's) names their own issuer, their origin; else the old stack, when the one on the
 * zone, where it serves until the cutover, names its authorization server
 * (`scripts/canary_handles.json`). The two are one document while the host is the zone.
 * - **The old stack** (before `routes`, and after a `handback`): the platform is dark. It
 *   checks that the old stack still answers the zone's `/mcp` (its anonymous `401` carries a
 *   body, the doors' none, so a `routes` stopped partway is seen) and that E2B holds the
 *   pinned template and the doors' lifecycle hook, disabled. The doors' own checks wait for
 *   `routes`, each named, never passed.
 * - **The doors:** the anonymous challenge and the resource document; the app page (`/app`,
 *   `/app?upgrade=1`) with its CSP; the first-party client document; the egress host's
 *   refusal; the sign-in's start (the doors' `/authorize` to WorkOS, WorkOS to AuthKit's
 *   page, the issuer's discovery and JWKS); E2B's template and the hook, enabled at the
 *   doors' hook; the off-account copy, a night of which must have passed inside two nights
 *   once it is configured (`offsite.ts` `watch`: an erased owner's hide there is owed within
 *   a week; it says so while unconfigured). Then the keyed checks, with a key of the canary
 *   owner's this run mints itself (`probe-keys.ts`): the handle set (one
 *   read-only `GET /api/tools/<name>` a name: each doors tool `405`, each old-only one and an
 *   unknown name `404`); a file written, read and removed in the owner's workspace; and the
 *   full run.
 * - **The canary owner's key:** no person mints it and nothing stores it. The canary makes a
 *   key (`newKey`) and asks the doors `canary.key` through the operator channel (`operator.ts`,
 *   with the deploy kit's Cloudflare token and `OPERATOR_KEYRING`) with only its id and its
 *   secret's hash; the doors mint it for an owner the control record names a canary owner, and
 *   retire the ones an hour old (`contract/src/limits.ts` `PROBE_KEY_S`). The secret lives in this
 *   run's memory alone. The canary owner is the first the control record's `canary` list names
 *   (its order is the order mode `control`'s `canary+=` added them in); no setting names it
 *   again. The keyed checks wait instead, key or none, while the control record admits no owner
 *   (`closedToAll`): no canary owner can sign in or pass the doors' gate then.
 * - **The full run:** one short turn of the canary owner's main agent (`converse`), on the
 *   model source the founder connected to that owner (a free tier's), which boots a sandbox,
 *   runs the engine and calls the model through the egress host. That source is a key and
 *   the owner has no plan, so the place rules hold the run until its owner chooses the key
 *   (`key_offered`, `owner/src/runs.ts` `#pick`). No person answers for a test account, so
 *   the canary asks the doors `canary.move` through the operator channel for that canary owner
 *   alone. That is the owner's "This run": this run moved onto the key, once, with nothing
 *   kept, so the canary owner's other runs never use it (`canary-key-choice.md`). It runs once
 *   a day: its record (`FULL_RUN`) says when it last ran and how it ended, and every run in
 *   between carries that ending, so a failed day stays red until a full run passes. The record
 *   is the canary's own, a key in the control namespace that the deploy kit's token alone
 *   writes, never the canary owner's file, which its agents can write (`canary-held-pass.md`).
 *   Every full run that may have begun is recorded, however it ended, so a day holds one.
 *   `--full` runs it now: the kit passes it after every mode (`deploy.ts` `canary`), so a deploy
 *   proves its own code's full run, never a held day's red. Its turn asks the engine for two calls
 *   (`turnOf`): its shell prints a digest of a fresh nonce, and a TinyAssets `collection_write`
 *   puts that digest in a private row the sandbox has no file of. A run it stops waiting on,
 *   unsettled, it cancels (`run_cancel`), so once the cancel answers 200 no call of the run writes
 *   after; then it reads the run's receipt (`run_status`), then reads the row back and removes that
 *   row alone by its etag, so it passes only when the engine reached both bash and the run's
 *   TinyAssets door (`canary-full-run.md`).
 *   Its line is its receipt's: its run and engine, or for one that failed its state, code and its
 *   error's size (never its text); the move's answer; for one its canary stopped waiting on, what
 *   its cancel answered; when it was created, started and settled, its model requests and tokens,
 *   and, for one that succeeded, a result empty or none, which fails it; what its calls left, as
 *   codes; and, for one that failed, its owner's state (`canary.state`), as codes and counts, which
 *   name why it was never placed or failed. The record holds the line's fields, printed as codes,
 *   counts and times alone (`canary-held-record.md`). A full run that ended `vendor_limit` with a
 *   reset its vendor stated, after the run settled and still ahead, waits, never passes: its answer
 *   path is unproven, and its line names the reset from now. Its record is held until that reset
 *   (within its day), by `--full` too, so no deploy spends a run the vendor refuses before it
 *   (`canary-vendor-wait.md`). A full run its vendor's upstream provider refused (`limit=upstream`,
 *   the class the gateway read from the vendor's own field) waits too, never passes, and holds
 *   nothing: every canary runs one again, until its answer path has been unproven a day, counted
 *   from the first full run since the last that passed (its record's `unproven_since`); past that
 *   one so refused fails (`canary-upstream-wait.md`). Any other, `limit=unknown` among them, fails.
 *   `--full` takes a record it cannot read as none, and says so; there, and over a record of the
 *   wrong shape, nothing bounds an upstream wait, so an upstream refusal fails.
 *
 * `--side` holds the side asked for (exit 8 if the other serves). `--clock` (the workflow's own
 * schedule, the watchdog) checks that the clock dispatched a run in the last 30 minutes.
 * Every check runs and prints one line; the exit is the first failure's code, else 0. A run
 * with a check waiting exits 0 and says what waits: a waiting check is not a pass. `--result`
 * writes the outcomes for the alarm (`alarm.ts`). No credential is ever printed.
 *
 * `--smoke` is the deploy kit's smoke of the doors' new version at a share below 100
 * (`deploy.ts` `workers`), alone: the doors must serve, and only their checks run (the
 * challenge, the app, the client document, the egress host and the sign-in's start), each
 * request to the doors' host or the egress host carrying Cloudflare's version override for
 * that version and each answer held to it (`VERSION_HEADER`). An override Cloudflare ignores
 * still answers, from the version the shares pick: exit 16, never a pass. An answer naming no
 * version is none of the doors' code (it threw, and Cloudflare answered): exit 17.
 *
 * Exit codes: 0 every check passed, or the platform dark; 2 unreachable; 4 handle drift; 5 the
 * sign-in's start; 6 an authentication boundary or a gate refused; 7 the keyed checks
 * unchecked (no key: the control record unread, or the key's mint refused or unanswered); 8
 * the side asked for is not serving; 9 neither side's
 * resource document; 10 a split, the doors and the old stack each serving a part; 11 E2B; 12
 * the owner's files; 13 the full run; 14 the clock stopped; 15 the off-account copy; 16 the
 * smoke answered by another version than its own; 17 a smoke answer naming no version; 1 the
 * canary itself stopped. GitHub is read
 * with the job's own token (`actions.ts` `github`).
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { REPO } from "../ci/paths.ts";
import { DISPATCH } from "../contract/src/canary.ts";
import { closedToAll } from "../contract/src/control.ts";
import { EGRESS_HOST } from "../contract/src/egress.ts";
import { RUN_WAIT_MS } from "../contract/src/limits.ts";
import { NAVIGATE } from "../contract/src/navigation.ts";
import { OPERATOR_KEYRING } from "../contract/src/operator-message.ts";
import type { ProbedRun, RunLimit } from "../contract/src/owner.ts";
import { KEY_OFFERED } from "../contract/src/placement.ts";
import { VENDOR_LIMIT } from "../contract/src/run-events.ts";
import { SOURCE_ID } from "../contract/src/text.ts";
import { E2bAdmin } from "../sandbox/e2b/admin.ts";
import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { pinned } from "../sandbox/template/pair.ts";
import { github, type Reach, TOKEN } from "./actions.ts";
import {
  authorizeCheck, CLOUDFLARE_TOKEN, egressRefusal, fetchFailure, firstPartyLink, heldHook,
  upstreamFrom,
} from "./deploy.ts";
import identity from "../contract/identity.json" with { type: "json" };
import {
  APP_RESOURCE, MCP_RESOURCE, ORIGIN, UPSTREAM_CALLBACK, VERSION_HEADER, WEB_CLIENT, ZONE,
} from "../contract/src/identity.ts";
import { AUTHORIZE, DOORS, E2B_HOOK_URL, IGNORED_OVERRIDE, UNVERSIONED } from "./facts.ts";
import { watch } from "./offsite.ts";
import { Unanswered } from "./operator.ts";
import {
  controlOf, mintProbeKey, moveProbeRun, type Platform, platformOf, probeState, Refused,
} from "./probe-keys.ts";

type Json = Record<string, unknown>;

/**
 * The canary's world: replaced whole by its tests. `fetch` is Node's; `request` sends each
 * header as given (`verbatim`), for a request setting one `fetch` overwrites (`OVERWRITTEN`);
 * `sleep` is what the operator channel's answer is waited by.
 */
export interface World extends Reach {
  readonly request: Reach["fetch"];
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
}

/**
 * The world with this run's key of the canary owner's, that owner, the platform it was minted
 * through, and the platform's control namespace: what the keyed checks reach.
 */
type Keyed = World & { readonly key: string; readonly owner: string; readonly platform: Platform;
                       readonly namespace: string };

/** Which side serves `/mcp`. */
export type Side = "doors" | "old";

export interface Options {
  readonly side: Side | null;
  readonly clock: boolean;
  readonly full: boolean;
  /** `--smoke`: the doors' version the smoke sends each request to, or null for the canary. */
  readonly smoke: string | null;
}

/** One check's ending: its line, and its exit code when it failed. */
export interface Outcome {
  readonly check: string;
  readonly state: "passed" | "failed" | "waiting";
  readonly line: string;
  readonly code: number;
  /**
   * A failure that is enough alone for the alarm: it already spans 30 minutes (the clock) or
   * two nights (the off-account copy).
   */
  readonly alone: boolean;
}

export interface Result {
  readonly side: Side | null;
  readonly outcomes: readonly Outcome[];
}

/** A check's failure, with its exit code, and whether it is enough alone for the alarm. */
export class Failure extends Error {
  readonly code: number;
  readonly alone: boolean;
  constructor(code: number, message: string, alone = false) {
    super(message);
    this.code = code;
    this.alone = alone;
  }
}

/** A check's failure on a door's answer that is no success: the status the doors answered. */
class Refusal extends Failure {
  readonly status: number;
  constructor(code: number, status: number, message: string) {
    super(code, message);
    this.status = status;
  }
}

/**
 * What the checks read: the deploy kit's Cloudflare token and operator ring, which read the
 * control record and mint its canary owner's key (`probe-keys.ts`); E2B's
 * key, the issuer and the client; and the job's own token, which reads the clock's runs and the
 * off-account copy's.
 */
export const INPUTS = Object.freeze({
  cloudflare: CLOUDFLARE_TOKEN, operator: OPERATOR_KEYRING,
  e2b: "E2B_API_KEY", issuer: "OWNER_ISSUER", client: "WORKOS_CLIENT_ID", github: TOKEN });

/**
 * How much of the canary owner's id its line names, from its end: a WorkOS id is `user_` and a
 * ULID, whose front is its timestamp, so accounts made the same day share their first
 * characters; the ULID's random tail tells the listed owners apart.
 */
const OWNER_SHOWN = 12;

/** The resource document `/mcp` names (RFC 9728's path form), on the doors' host. */
const RESOURCE_DOCUMENT = `${ORIGIN}/.well-known/oauth-protected-resource${identity.mcp}`;
/** The old stack's MCP door and its resource document: on the zone, until the cutover. */
const OLD_MCP = `https://${ZONE}${identity.mcp}`;
const OLD_DOCUMENT = `https://${ZONE}/.well-known/oauth-protected-resource${identity.mcp}`;
/** A name no side serves: the `404` a profile answers for a tool outside it. */
const UNKNOWN_TOOL = "no_such_tool";
/**
 * Each request's limit, past any `wait_ms` it asks the door to hold its answer for (`tool`):
 * GitHub's runners reach some answers slowly.
 */
const REQUEST_MS = 30_000;
/** The beat the owner-files check writes, reads and removes. */
const BEAT = "/workspace/canary-beat.txt";
/**
 * The full run's record: when it last ran, and how it ended. A key in the control namespace,
 * beside the kit's other `deploy:` records.
 */
const FULL_RUN = "deploy:canary:full-run";
/** How often the full run runs. */
const FULL_RUN_EVERY_MS = 24 * 3600_000;
/**
 * How many times the full run is waited on, each `converse` held for the contract's longest
 * wait (`RUN_WAIT_MS`): 10 minutes in all, a cold sandbox's start and one short model turn
 * of two tool calls with room to spare, and the one wait whose answer its move made stale.
 */
export const FULL_RUN_WAITS = 10 * 60_000 / RUN_WAIT_MS;
/**
 * The collection the full run's TinyAssets call writes its row in: the owner object's rows,
 * which no sandbox file holds, so only a call through the platform's doors writes one. Neither
 * the board nor a room, so the write rings no agent.
 */
const CALLS = "canary";
/** A run's states before it settles: one its canary stops waiting on in them it cancels. */
const UNSETTLED: readonly string[] = ["waiting", "queued", "running"];

/** The SHA-256 of `nonce`, in hex, as `sha256sum` prints it. */
function digestOf(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

/**
 * The full run's turn: two tool calls, named plainly and in order, then the one word. Its
 * shell prints the digest of `nonce`, which no model writes without running the command, and
 * its TinyAssets call writes that digest to the row `nonce` names in `CALLS`, so the row read
 * back proves both calls (`callsOf`). It names no CLI's own tool.
 */
function turnOf(nonce: string): string {
  return "This is the TinyAssets canary's full run. Make exactly these two tool calls, in this " +
    "order, and no other, then answer with the one word: ok\n" +
    `1. With your shell (bash) tool, run this command: printf %s ${nonce} | sha256sum\n` +
    `2. With the TinyAssets tool collection_write, write one row: collection "${CALLS}", ` +
    `row_id "${nonce}", private true, expected_etag "" (empty: a new row), and body the 64 ` +
    "hexadecimal characters the command printed.";
}
/** How long the clock may go without dispatching a run: three of its ticks. */
export const CLOCK_MS = 30 * 60_000;

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {},
            clientInfo: { name: "tinyassets-canary", version: "1" } } });

/**
 * Each side's handle set (`scripts/canary_handles.json`), and the old stack's authorization
 * server: the doors' is their own origin (`doors/src/config.ts` `ISSUER`).
 */
interface SideRecords {
  readonly old: { readonly authorization_server: string; readonly handles: readonly string[] };
  readonly new: { readonly handles: readonly string[] };
}
function records(): SideRecords {
  return JSON.parse(readFileSync(join(REPO, "scripts", "canary_handles.json"), "utf8"));
}

/**
 * The request headers Node's fetch (undici, Node 22) overwrites with its own whatever the
 * request gives: `Sec-Fetch-Mode` becomes the request's mode, `cors`, so a fetch can never
 * present a browser's navigation (`NAVIGATE`), which the doors' `/authorize` takes alone.
 */
const OVERWRITTEN: readonly string[] = Object.freeze(["Sec-Fetch-Mode"]);

/**
 * The headers Node's fetch adds to a request that gives none of them, which `verbatim` adds
 * too: so a request sent verbatim meets Cloudflare's checks in front of the doors as the
 * canary's fetches do. Its `Accept-Encoding` is left out: `verbatim` decodes no body.
 */
const FETCH_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  Accept: "*/*", "Accept-Language": "*", "User-Agent": "node" });

/** The statuses whose answer has no body (the Fetch standard's null body statuses). */
const NO_BODY: readonly number[] = Object.freeze([101, 204, 205, 304]);

/**
 * One request over `node:http(s)`, each header sent as given (`FETCH_DEFAULTS` beside them),
 * answered as a `Response` once its body is read whole; a redirect is never followed, and a
 * body is text or none. The canary's `World.request`, for a request setting a header fetch
 * overwrites (`OVERWRITTEN`).
 */
export function verbatim(url: string, init: RequestInit = {}): Promise<Response> {
  const { protocol } = new URL(url);
  const client = protocol === "https:" ? httpsRequest : protocol === "http:" ? httpRequest : null;
  if (client === null || !(init.body === undefined || init.body === null
                           || typeof init.body === "string")) {
    throw new Error(`a verbatim request takes an http(s) URL and a text body or none: ${url}`);
  }
  const headers = new Headers(FETCH_DEFAULTS);
  new Headers(init.headers).forEach((value, name) => { headers.set(name, value); });
  return new Promise((resolve, reject) => {
    const sent = client(url, { method: init.method ?? "GET", headers: Object.fromEntries(headers),
                               signal: init.signal ?? undefined }, (answer) => {
      const chunks: Buffer[] = [];
      answer.on("data", (chunk: Buffer) => { chunks.push(chunk); });
      answer.on("error", reject);
      answer.on("end", () => {
        const got = new Headers();
        for (let at = 0; at < answer.rawHeaders.length; at += 2) {
          got.append(answer.rawHeaders[at]!, answer.rawHeaders[at + 1]!);
        }
        const status = answer.statusCode!;
        resolve(new Response(NO_BODY.includes(status) ? null : Buffer.concat(chunks),
                             { status, headers: got }));
      });
    });
    sent.on("error", reject);
    sent.end(init.body ?? undefined);
  });
}

/**
 * One request, bounded by its own signal or else `REQUEST_MS`: unreachable is exit 2, never an
 * answer, named with its cause. One setting a header fetch overwrites goes by `world.request`.
 */
async function send(world: World, url: string, init: RequestInit = {}): Promise<Response> {
  const given = new Headers(init.headers);
  const client = OVERWRITTEN.some((name) => given.has(name)) ? world.request : world.fetch;
  try {
    return await client(url, { redirect: "manual", ...init,
                               signal: init.signal ?? AbortSignal.timeout(REQUEST_MS) });
  } catch (error) {
    throw error instanceof Failure ? error
      : new Failure(2, `unreachable ${init.method ?? "GET"} ${url}: ${fetchFailure(error)}`);
  }
}

/** Cloudflare's request header that sends a request to one version in a Worker's deployment. */
const OVERRIDE = "Cloudflare-Workers-Version-Overrides";
/** The hosts the doors serve: their own, and the egress host (their custom domain). */
const DOORS_HOSTS: readonly string[] = Object.freeze([new URL(ORIGIN).host, EGRESS_HOST]);

/**
 * `world` with each request to the doors sent to their version `version` by Cloudflare's
 * override (a dictionary of the Worker's name to the version's id, as a string), and each
 * answer held to name it: the override is ignored where the deployment at the location
 * answering does not hold the version yet, and the answer comes from the version the shares
 * pick (Cloudflare's version-overrides page). Every other request is sent as it is. Both of
 * the world's clients are held so.
 */
function smoked(world: World, version: string): World {
  const held = (client: World["fetch"]): World["fetch"] => async (url, init = {}) => {
    if (!DOORS_HOSTS.includes(new URL(url).host)) {
      return client(url, init);
    }
    const headers = new Headers(init.headers);
    headers.set(OVERRIDE, `${DOORS}="${version}"`);
    const answer = await client(url, { ...init, headers });
    const by = answer.headers.get(VERSION_HEADER);
    if (by === null) {
      throw new Failure(UNVERSIONED, `${init.method ?? "GET"} ${url} answered ${
        answer.status} naming no version, so not from the doors' code, which names its version ` +
        "on every answer: the version threw and Cloudflare answered with its own error page");
    }
    if (by !== version) {
      throw new Failure(IGNORED_OVERRIDE, `${init.method ?? "GET"} ${url} was answered by the ` +
        `version ${by}, not ${version}: Cloudflare ignored the override (a location without ` +
        "the deployment yet, or one that does not hold it)");
    }
    return answer;
  };
  return { ...world, fetch: held(world.fetch), request: held(world.request) };
}

/** The world's reach, each request bounded by `send`. */
function bounded(world: World): Reach {
  return { fetch: (url, init) => send(world, url, init), env: world.env };
}

/** `act`, any error of it that is not a check's own failure made this check's `code`. */
async function failingAs<T>(code: number, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (error) {
    throw error instanceof Failure ? error : new Failure(code, (error as Error).message);
  }
}

async function json(response: Response, what: string, code: number): Promise<Json> {
  try {
    const body = await response.json() as unknown;
    if (typeof body === "object" && body !== null && !Array.isArray(body)) {
      return body as Json;
    }
  } catch {
    // Not JSON: named below.
  }
  throw new Failure(code, `${what} answered no JSON object (HTTP ${response.status})`);
}

/** The authorization servers the resource document `document` names, as JSON. */
async function serversAt(world: World, document: string): Promise<string> {
  const answer = await send(world, document);
  if (answer.status !== 200) {
    throw new Failure(9, `${document} answered ${answer.status}`);
  }
  return JSON.stringify((await json(answer, document, 9))["authorization_servers"]);
}

/**
 * The side that serves: the doors, when their host's resource document names their issuer,
 * their origin; else the old stack, when the zone's names its authorization server.
 */
async function sideOf(world: World): Promise<Side> {
  let doors: string | null;
  try {
    doors = await serversAt(world, RESOURCE_DOCUMENT);
  } catch (error) {
    // A host under the zone with no route has no DNS record, so it answers nothing: the doors
    // serve nowhere, and the zone's document says the rest. On the zone this read and the
    // next are one.
    if (!(error instanceof Failure && error.code === 2)) {
      throw error;
    }
    doors = null;
  }
  if (doors === JSON.stringify([ORIGIN])) {
    return "doors";
  }
  const servers = await serversAt(world, OLD_DOCUMENT);
  if (servers === JSON.stringify([records().old.authorization_server])) {
    return "old";
  }
  throw new Failure(9, `the resource document names ${servers}, neither side's authorization ` +
                       "server");
}

/** An anonymous `initialize` of the MCP door `url`. */
function anonymous(world: World, url: string): Promise<Response> {
  return send(world, url, { method: "POST", body: INITIALIZE, headers: {
    "Content-Type": "application/json", Accept: "application/json, text/event-stream" } });
}

/** The old stack's `401` carries its body; the doors' none. */
async function oldAnswers(world: World): Promise<string> {
  const answer = await anonymous(world, OLD_MCP);
  const body = await answer.text();
  if (answer.status !== 401 || body.trim() === "") {
    throw new Failure(10, `split: the resource document is the old stack's, but /mcp answered ${
      answer.status}${body.trim() === "" ? " with no body, as the doors do" : ""}. A routes or ` +
      "handback run stopped partway: run it again to the end");
  }
  return "the old stack answers /mcp; the resource document is its own";
}

async function challenge(world: World): Promise<string> {
  const answer = await anonymous(world, MCP_RESOURCE);
  const header = answer.headers.get("WWW-Authenticate") ?? "";
  if (answer.status !== 401 || !header.startsWith("Bearer ")
      || !header.includes(`resource_metadata="${RESOURCE_DOCUMENT}"`)
      || (await answer.text()).trim() !== "") {
    throw new Failure(10, `/mcp did not answer as the doors: HTTP ${answer.status}; a routes run ` +
                          "stopped partway is run again to the end");
  }
  const document = await json(await send(world, RESOURCE_DOCUMENT), RESOURCE_DOCUMENT, 6);
  if (document["resource"] !== MCP_RESOURCE) {
    throw new Failure(6, `the resource document's resource is not ${MCP_RESOURCE}`);
  }
  return "an anonymous initialize is challenged with the doors' resource document";
}

async function app(world: World): Promise<string> {
  for (const url of [APP_RESOURCE, `${APP_RESOURCE}?upgrade=1`]) {
    const answer = await send(world, url);
    if (answer.status !== 200 || !/^text\/html/.test(answer.headers.get("Content-Type") ?? "")
        || answer.headers.get("Content-Security-Policy") === null) {
      throw new Failure(2, `${url} answered ${answer.status}, not the app page with its CSP`);
    }
  }
  return "the app page is served, with its CSP, with and without a query";
}

async function clientDocument(world: World): Promise<string> {
  const answer = await send(world, WEB_CLIENT);
  if (answer.status !== 200
      || (await json(answer, WEB_CLIENT, 2))["client_id"] !== WEB_CLIENT) {
    throw new Failure(2, `${WEB_CLIENT} is not the first-party client's document`);
  }
  return "the first-party client's document is served";
}

async function egressHost(world: World): Promise<string> {
  const url = `https://${EGRESS_HOST}/`;
  const answer = await send(world, url);
  if (!(await egressRefusal(answer))) {
    throw new Failure(2, `${url} answered ${answer.status}, not the egress door's refusal`);
  }
  return `${EGRESS_HOST} answers with the egress door's refusal`;
}

async function signIn(world: World): Promise<string> {
  const fetcher = bounded(world).fetch;
  const upstream = await failingAs(5, () =>
    upstreamFrom(world.env[INPUTS.issuer], world.env[INPUTS.client], fetcher));
  const { record } = upstream;
  const keys = await send(world, record.jwks_uri);
  if (keys.status !== 200 || !Array.isArray((await json(keys, record.jwks_uri, 5))["keys"])) {
    throw new Failure(5, `the issuer's JWKS ${record.jwks_uri} answered ${keys.status}, no keys`);
  }
  // The doors take `GET /authorize` only as a browser's top-level navigation, which `send`
  // sends verbatim.
  const answer = await send(world, firstPartyLink(), { headers: NAVIGATE });
  const to = answer.headers.get("Location");
  const sent = to === null ? null : new URL(to, AUTHORIZE);
  if (answer.status !== 302 || sent === null
      || `${sent.origin}${sent.pathname}` !== record.authorization_endpoint
      || sent.searchParams.get("redirect_uri") !== UPSTREAM_CALLBACK) {
    throw new Failure(5, `${AUTHORIZE} answered ${answer.status}, not a redirect to WorkOS's ` +
                         "authorize with the doors' callback");
  }
  return `the doors' /authorize sends the browser to WorkOS; ${
    await failingAs(5, () => authorizeCheck(upstream, false, fetcher))}`;
}

/**
 * E2B holds the pinned template, and the doors' lifecycle hook, enabled only once routed, and
 * then sent to the doors' hook (`heldHook` finds it by its name).
 */
function sandbox(world: World, side: Side): Promise<string> {
  return failingAs(11, async () => {
    const e2b = new E2bAdmin(world.env[INPUTS.e2b] ?? "", bounded(world).fetch);
    const template = pinned();
    if (!(await e2b.ready(template))) {
      throw new Failure(11, `E2B holds no ready build of the pinned template ${template}`);
    }
    const hook = await heldHook(e2b);
    const enabled = side === "doors";
    if (hook === null || (hook["enabled"] === true) !== enabled
        || (enabled && hook["url"] !== E2B_HOOK_URL)) {
      throw new Failure(11, `E2B holds no ${enabled ? "enabled" : "disabled"} lifecycle hook ` +
                            `for ${E2B_HOOK_URL}`);
    }
    return `E2B holds the pinned template ${template}, and the lifecycle hook, ${
      enabled ? "enabled" : "disabled"}`;
  });
}

/** A night of the off-account copy passed inside two nights, or it isn't configured yet. */
async function offsiteCopy(world: World): Promise<Ending> {
  const watched = await failingAs(15, () => watch(bounded(world), world.now()));
  if (watched.state === "overdue") {
    throw new Failure(15, watched.line, true);
  }
  return watched.state === "waiting" ? { waits: watched.line } : watched.line;
}

/**
 * The keyed checks: they wait while the control record admits no owner; otherwise this run's
 * key is minted first, and each runs with it.
 */
async function keyedChecks(world: World, run: (checks: readonly Check[]) => Promise<Outcome[]>,
                           full: boolean): Promise<Outcome[]> {
  const minted: { keyed?: Keyed } = {};
  const keyed = await outcome(["the canary owner's key", () => failingAs(7, async () => {
    const platform = await platformOf({ ...world, fetch: bounded(world).fetch });
    const held = await controlOf(platform);
    if (held !== null && closedToAll(held.control)) {
      return { waits: "the handle set, the owner's files and the full run wait for a canary " +
                      "owner: the control record admits no owner" };
    }
    const owner = held?.control.canary[0];
    if (held === null || owner === undefined) {
      throw new Failure(7, "the control record names no canary owner (its canary list) to " +
                           "mint a key for");
    }
    const { key, retired } = await mintProbeKey(platform, owner).catch((error: unknown) => {
      // The doors' silence names the owner whole; the line, which is public, names its tail.
      throw error instanceof Unanswered
        ? new Failure(7, `the doors did not answer canary.key for …${owner.slice(-OWNER_SHOWN)}`)
        : error;
    });
    minted.keyed = { ...world, key, owner, platform, namespace: held.namespace };
    return `minted for …${owner.slice(-OWNER_SHOWN)}, the control record's first canary ` +
      `owner, through the operator channel, ${retired} an hour old retired`;
  })]);
  const holding = minted.keyed;
  if (holding === undefined) {
    return [keyed];
  }
  return [keyed, ...await run([["the handle set", () => handles(holding)],
                               ["the owner's files", () => ownerFiles(holding)],
                               ["the full run", () => fullRun(holding, full)]])];
}

/** One `/api` call with this run's key: its status and its JSON. */
async function tool(world: Keyed, name: string, args: Json | null):
    Promise<{ status: number; body: Json | null }> {
  // A door asked to wait holds its answer up to `wait_ms` (`converse`), so the request is
  // bounded past that hold.
  const held = typeof args?.["wait_ms"] === "number" ? args["wait_ms"] : 0;
  const answer = await send(world, `${ORIGIN}/api/tools/${name}`, {
    method: args === null ? "GET" : "POST",
    headers: { Authorization: `Bearer ${world.key}`, Accept: "application/json",
               ...(args === null ? {} : { "Content-Type": "application/json" }) },
    ...(args === null ? {} : { body: JSON.stringify(args) }),
    signal: AbortSignal.timeout(REQUEST_MS + held) });
  if (answer.status === 401) {
    throw new Refusal(6, 401, "the doors refused this run's key (HTTP 401): it is not a live " +
                              "API key");
  }
  if (answer.status === 503) {
    throw new Refusal(6, 503, "the doors' gate refused the canary owner (HTTP 503): the " +
                              "control record must admit it");
  }
  const text = await answer.text();
  let body: Json | null = null;
  try {
    body = JSON.parse(text) as Json;
  } catch {
    // A GET's answer, or a refusal's text.
  }
  return { status: answer.status, body };
}

async function handles(world: Keyed): Promise<string> {
  const sides = records();
  const served = new Set(sides.new.handles);
  const absent = new Set([...sides.old.handles.filter((name) => !served.has(name)),
                          UNKNOWN_TOOL]);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const name of [...served, ...absent].sort()) {
    const { status } = await tool(world, name, null);
    if (served.has(name) && status !== 405) {
      missing.push(`${name} (HTTP ${status})`);
    } else if (absent.has(name) && status !== 404) {
      extra.push(`${name} (HTTP ${status})`);
    }
  }
  if (missing.length > 0 || extra.length > 0) {
    throw new Failure(4, `handle drift: missing=${JSON.stringify(missing)} extra=${
      JSON.stringify(extra)}`);
  }
  return `${served.size} handles served, the old-only ones and an unknown name not`;
}

/** A tool's answer, held to 200. */
async function called(world: Keyed, name: string, args: Json, code: number): Promise<Json> {
  const { status, body } = await tool(world, name, args);
  if (status !== 200 || body === null) {
    throw new Refusal(code, status, `${name} answered ${status}${
      typeof body?.["error"] === "string" ? `: ${body["error"]}` : ""}`);
  }
  return body;
}

/** `path` written whole: over whatever stands there (a conflict answers its etag). */
async function write(world: Keyed, path: string, content: string, code: number):
    Promise<string> {
  let expected = "";
  for (const attempt of [1, 2]) {
    const answer = await called(world, "file_write", { path, expected_etag: expected, content },
                                code);
    const entry = (answer["entry"] ?? null) as Json | null;
    if (typeof entry?.["etag"] === "string") {
      return entry["etag"];
    }
    const current = (answer["conflict"] ?? null) as Json | null;
    if (attempt === 1 && typeof current?.["etag"] === "string") {
      expected = current["etag"];
      continue;
    }
    break;
  }
  throw new Failure(code, `file_write of ${path} answered neither an entry nor a conflict`);
}

async function ownerFiles(world: Keyed): Promise<string> {
  const beat = `beat ${world.now().toISOString()}`;
  const etag = await write(world, BEAT, beat, 12);
  const read = await called(world, "file_read", { path: BEAT }, 12);
  if (read["text"] !== beat || (read["entry"] as Json | undefined)?.["etag"] !== etag) {
    throw new Failure(12, `file_read of ${BEAT} answered other than the beat just written`);
  }
  await called(world, "file_remove", { path: BEAT, expected_etag: etag, recursive: false }, 12);
  return `${BEAT} written, read back and removed`;
}

/**
 * The full run's record: when it last ran, whether it passed, and its line's fields as codes,
 * counts and times, which `lineOf` prints. Never a line: one printer prints a fresh run and a
 * held one alike, and the line is public (`canary-held-record.md`).
 */
interface FullRun {
  readonly at: string;
  readonly passed: boolean;
  /**
   * The run as its receipt holds it, or as `converse` answered it (`fieldsOf`); null when its
   * first `converse` failed, so no run id is known, though the run may have begun.
   */
  readonly run: Json | null;
  /**
   * What its move onto the key answered: its `state` and `place`, the doors' `refused` code,
   * or neither when no answer came; null, never moved.
   */
  readonly move: Json | null;
  /**
   * What its cancel answered, for one its canary stopped waiting on, unsettled (`ran`): its
   * `answered` status, or its call's `failed` code; null, never asked (it settled in its waits,
   * or it threw before its cancel answered).
   */
  readonly cancel: Json | null;
  /**
   * Its receipt: its `created`, `started` and `settled` times in seconds since the epoch, and
   * its model `requests` and `tokens`, and its `result`'s trimmed size in bytes (`resultOf`,
   * null for none); or why it went unread: run_status's `answered` status,
   * or its read's `failed` code. Null for one recorded as it threw.
   */
  readonly receipt: Json | null;
  /**
   * What its two calls left (`callsOf`): its row's code (`row`), whether its removal took it
   * (`removed`, null for an absent row) and, where it did not, what that removal answered
   * (`removal`, as `cancel`); or why the row went unread: collection_get's `answered` status,
   * or its read's `failed` code. Null for one recorded as it threw.
   */
  readonly calls: Json | null;
  /** A failed run's owner's state (`stateOf`), or null: unread, or a run that passed. */
  readonly owner: Json | null;
  /**
   * Since when its answer path is unproven, for a failed run: the `at` of the first full run
   * since the last that passed, as the held record it ran over carried it, else its own.
   * Null for a run that passed.
   */
  readonly unproven_since: string | null;
}

/** A value of a public line: a code, or `?`. */
function code(value: unknown): string {
  return typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value
    : value === null || typeof value === "boolean" ? String(value) : "?";
}

/** An engine of a public line: a source record's id (`SOURCE_ID`), or `?`. */
function engine(value: unknown): string {
  return typeof value === "string" && SOURCE_ID.test(value) ? value : "?";
}

/**
 * A yes or no of a public line: `true`, `false` or `null`, or `?`. Never a code: a slug such as
 * a version id would print as one.
 */
function flag(value: unknown): string {
  return value === null || typeof value === "boolean" ? String(value) : "?";
}

/** A count of a public line: a whole number, or `?`. */
function count(value: unknown): string {
  return Number.isSafeInteger(value) ? String(value) : "?";
}

/** Whole seconds from `from` to `to`; null unless both are numbers a safe integer apart. */
function seconds(from: unknown, to: unknown): number | null {
  const whole = typeof from === "number" && typeof to === "number" ? Math.round(to - from)
    : NaN;
  return Number.isSafeInteger(whole) ? whole : null;
}

/**
 * A time of the owner's state, in whole seconds from the owner's clock (`at`), or `none`; `?`
 * unless they are a safe integer apart, so no exponent form prints.
 */
function since(value: unknown, at: unknown): string {
  const apart = seconds(at, value);
  return value === null ? "none" : apart === null ? "?" : `${apart >= 0 ? "+" : ""}${apart}s`;
}

/** A time in seconds since the epoch, as its instant, or `?`. */
function instant(seconds: unknown): string {
  const at = new Date(typeof seconds === "number" ? seconds * 1000 : NaN);
  return Number.isNaN(at.getTime()) ? "?" : at.toISOString();
}

/**
 * Each active connection's part of a canary owner's state (`canary.state`,
 * `contract/src/owner.ts` `ProbeStateAnswer`), as its failed line prints it: its scope against
 * its record, the models a run may be given and those scored, what its key pays for, its models
 * read's due and failing since (from the owner's clock, `at`), that read's last ending, and
 * whether it ran under the owner's version now.
 */
const CONNECTION: Readonly<Record<string, (value: unknown, at: unknown) => string>> = {
  scope_matches: flag, runnable: count, scored: count, pays: flag, due: since,
  failed_since: since, failure: code, tried_now: flag };

/**
 * A canary owner's state as its record keeps it: its clock, its notices' types, each active
 * connection's `CONNECTION` fields, and each of its full run's `ProbedRun` fields (its refused
 * calls, reset and whose limit refused them), nothing else of the answer. A field the contract
 * adds to `ProbedRun`, optional or not, fails the types here until the record keeps it.
 */
function stateOf(state: Json): Json {
  const connections = Array.isArray(state["connections"]) ? state["connections"] as unknown[]
    : [];
  const run = state["run"] as Json | null | undefined;
  const kept: { readonly [name in keyof ProbedRun]-?: unknown } | null = run === null
    ? null : { refused: run?.["refused"], reset: run?.["reset"], limit: run?.["limit"] };
  return { at: state["at"], notices: state["notices"], connections: connections.map((one) =>
    Object.fromEntries(Object.keys(CONNECTION).map((name) =>
      [name, (one as Json | null)?.[name]]))), run: kept };
}

/**
 * A full run's part of its owner's state (`ProbedRun`), as its failed line prints it: each
 * status its vendor refused its calls with and how many (`429x4`), its reset from the owner's
 * clock (`at`), and whose limit refused them (`RunLimit`, `none` for none refused); `none`
 * where the owner holds no such run.
 */
function runLine(run: unknown, at: unknown): string {
  if (run === null) {
    return "none";
  }
  const refused = (run as Json | undefined)?.["refused"];
  const limit = (run as Json | undefined)?.["limit"];
  return `refused=${!Array.isArray(refused) ? "?" : refused.length === 0 ? "none"
    : refused.map((one) => `${count((one as Json | null)?.["status"])}x${
      count((one as Json | null)?.["count"])}`).join(",")
  } reset=${since((run as Json | undefined)?.["reset"], at)} limit=${
    limit === null ? "none" : code(limit)}`;
}

/**
 * A canary owner's state (`stateOf`) as its failed line's codes and counts: its notices' types,
 * each connection's `CONNECTION` fields, and its full run's (`runLine`). A value that is no
 * code or number is `?`.
 */
function stateLine(state: Json): string {
  const notices = Array.isArray(state["notices"]) ? state["notices"].map(code) : [];
  const connections = Array.isArray(state["connections"]) ? state["connections"] as unknown[]
    : [];
  return [`notices=${notices.join(",") || "none"}`, ...connections.map((one, at) =>
    `connection ${at + 1}: ${Object.entries(CONNECTION).map(([name, shown]) =>
      `${name}=${shown((one as Json | null)?.[name], state["at"])}`).join(" ")}`),
          `run: ${runLine(state["run"], state["at"])}`].join("; ");
}

/** A run's fields as its record keeps them: its error as its size alone, never its result. */
function fieldsOf(run: Json): Json {
  const error = run["error"];
  return { run_id: run["run_id"], engine: run["engine"], state: run["state"],
           code: run["code"] ?? null,
           error: typeof error === "string" ? Buffer.byteLength(error) : null };
}

/**
 * A full run's receipt (`FullRun.receipt`) as its line prints it: when it was created, started
 * and settled, each after its creation, and its model requests and tokens, and, for a run that
 * `succeeded`, `its result empty` for a result of no bytes or `its result none` for none; or why
 * it went unread; or, for one recorded as its canary threw, that it was not kept.
 */
function receiptLine(receipt: Json | null, succeeded: boolean): string {
  if (receipt === null) {
    return "its receipt not kept (its canary threw)";
  }
  const created = receipt["created"];
  if (typeof created !== "number") {
    const answered = receipt["answered"];
    return `its receipt unread (${"failed" in receipt
      ? `its read failed with code ${count(receipt["failed"])}`
      : `run_status answered ${answered === 200 ? "no created_at" : count(answered)}`})`;
  }
  const after = (name: "started" | "settled") => {
    const at = receipt[name];
    const apart = seconds(created, at);
    return at === null || at === undefined ? `not ${name}`
      : `${name} ${apart === null ? "?" : `+${apart} s`}`;
  };
  return `created ${instant(created)}, ${after("started")}, ${after("settled")}, ${
    count(receipt["requests"])} model requests, ${count(receipt["tokens"])} tokens${
    !succeeded ? "" : receipt["result"] === 0 ? ", its result empty"
      : receipt["result"] === null ? ", its result none" : ""}`;
}

/** What a full run's row says of its two calls (`callsOf`), by its code. */
const ROWS: ReadonlyMap<unknown, string> = new Map([
  ["matched", "its bash call's digest, written by its TinyAssets call"],
  ["mismatched", "a row its TinyAssets call wrote, holding no digest of its bash call"],
  ["absent", "no row: no TinyAssets call wrote one"]]);

/**
 * What one call of a full run after its waits answered (`answerOf`), as its line prints it: its
 * status, or its failure's code; a 200 that did nothing says so, as `nothing` names it.
 */
function answerLine(tool: string, answer: unknown, nothing = ""): string {
  const { answered, failed } = (typeof answer === "object" && answer !== null ? answer : {}) as
    Json;
  return answered === undefined ? `${tool} failed with code ${count(failed)}`
    : `${tool} answered ${count(answered)}${answered === 200 && nothing !== "" ? `, ${nothing}`
      : ""}`;
}

/** What a full run's two calls left (`FullRun.calls`), as its line prints it. */
function callsLine(calls: Json | null): string {
  if (calls === null) {
    return "its calls not kept";
  }
  if ("failed" in calls || "answered" in calls) {
    return `its calls unread${"failed" in calls
      ? ` (their read failed with code ${count(calls["failed"])})`
      : ` (collection_get answered ${
        calls["answered"] === 200 ? "no row" : count(calls["answered"])})`}`;
  }
  return `its calls: ${ROWS.get(calls["row"]) ?? "?"}${calls["removed"] === false
    ? `, its row unremoved (${answerLine("collection_delete", calls["removal"],
                                          "removing none")})`
    : ""}`;
}

/** What a full run's cancel answered (`FullRun.cancel`), as its line prints it, or nothing. */
function cancelLine(cancel: Json | null): string {
  return cancel === null ? ""
    : `; cancelled as its canary stopped waiting (${answerLine("run_cancel", cancel)})`;
}

/**
 * A full run's line, from its record's fields alone, each a code, count or time (`?` for
 * anything else), so no file content reaches the public log: the run as its receipt holds it,
 * a failed one's state, code and its error's size, never its text; what its move onto the key
 * answered; for a run its canary stopped waiting on, what its cancel answered (`cancelLine`);
 * its receipt (`receiptLine`); what its calls left (`callsLine`); and a failed one's owner's
 * state (`stateLine`), which names why it was never placed or failed.
 */
function lineOf({ passed, run, move, cancel, receipt, calls, owner }: FullRun): string {
  const moved = move === null ? null : "refused" in move ? `refused (${code(move["refused"])})`
    : "state" in move ? `${code(move["state"])} in ${
      move["place"] === null ? "no place" : code(move["place"])}`
    : "unanswered";
  const read = `${receiptLine(receipt, run?.["state"] === "succeeded")}; ${callsLine(calls)}`;
  if (passed) {
    return `run ${code(run?.["run_id"])} answered on ${engine(run?.["engine"])}${
      moved === null ? "" : ", moved onto the canary owner's key"}${cancelLine(cancel)}; ${
      read}`;
  }
  const error = run?.["error"];
  return `${run === null ? "no run id known: its first converse failed" : `run ${
    code(run["run_id"])} ended ${code(run["state"])}${
    run["code"] === null || run["code"] === undefined ? "" : ` (${code(run["code"])})`
  }, its error ${error === null || error === undefined ? "none" : `${count(error)} bytes`}`}${
    moved === null ? "" : `; its move onto the canary owner's key: ${moved}`}${
    cancelLine(cancel)}; ${read}; its ` +
    `owner's state${owner === null ? " unread" : `: ${stateLine(owner)}`}`;
}

/**
 * Why an operator ask (`probe-keys.ts`) gave no result, as a line keeps it: the doors' refusal
 * by its code, or none when no answer came (an unreachable door, `Failure`, or the doors'
 * silence, `Unanswered`). Anything else is the canary's own, and stops it (Fact 8).
 */
function noResult(error: unknown): Json {
  if (error instanceof Refused) {
    return { refused: error.code };
  }
  if (error instanceof Failure || error instanceof Unanswered) {
    return {};
  }
  throw error;
}

/**
 * One `/api` call with this run's key, as a full run after its waits keeps it: its status and its
 * JSON, or the code of the check's own failure that stopped it (a refusal or an unreachable
 * door: `tool`, `send`). Anything else is the canary's own, and stops it.
 */
async function readWith(world: Keyed, name: string, args: Json):
    Promise<{ status: number; body: Json | null } | number> {
  try {
    return await tool(world, name, args);
  } catch (error) {
    if (!(error instanceof Failure)) {
      throw error;
    }
    return error.code;
  }
}

/** A receipt's result as a record keeps it: its trimmed size in bytes, or null for none. */
function resultOf(result: unknown): number | null {
  return typeof result === "string" ? Buffer.byteLength(result.trim()) : null;
}

/**
 * What one call of a full run after its waits (its cancel or its read-back) answered, as a
 * record keeps it: its status, or its failure's code.
 */
function answerOf(read: { status: number } | number): Json {
  return typeof read === "number" ? { failed: read } : { answered: read.status };
}

/**
 * What the full run's two calls left, read back with this run's key (`turnOf`), once the run
 * settled or its cancel answered 200, so no call of it writes after (`ran`): the private row its
 * TinyAssets call wrote, in the owner's own space, which the run and the canary's key share, both
 * acting as the owner; `matched` when its body holds the digest of `nonce` its shell printed,
 * `mismatched` when it holds none, `absent` when no call wrote it. A row found is removed by its
 * etag, that row alone, so a canary running beside this one keeps its own; `removed` says whether
 * the removal took it, and `removal` what it answered where it did not. Or why the row went unread:
 * collection_get's `answered` status, or its read's `failed` code. The nonce, the digest and the
 * body are never kept.
 */
async function callsOf(world: Keyed, nonce: string): Promise<Json> {
  const got = await readWith(world, "collection_get",
                             { collection: CALLS, row_id: nonce, private: true });
  const row = typeof got === "number" ? undefined : got.body?.["row"];
  if (typeof got === "number" || got.status !== 200 || typeof row !== "object") {
    return answerOf(got);
  }
  if (row === null) {
    return { row: "absent", removed: null };
  }
  const { body, etag } = row as Json;
  const removal = await readWith(world, "collection_delete",
                                 { collection: CALLS, row_id: nonce, expected_etag: etag ?? null,
                                   private: true });
  const removed = typeof removal !== "number" && removal.status === 200
    && removal.body?.["deleted"] === 1;
  return { row: typeof body === "string" && body.toLowerCase().includes(digestOf(nonce))
             ? "matched" : "mismatched",
           removed, ...removed ? {} : { removal: answerOf(removal) } };
}

/**
 * What the platform holds of a full run, read back with this run's key: the run as its
 * receipt holds it (`run_status`), or as `converse` answered it when its receipt cannot be
 * read, with why by a status or a code alone; what its two calls left (`callsOf`); whether it
 * passed, which takes all of them; and, for one that did not, its owner's state. The receipt
 * keeps its error whole, for the owner.
 */
async function readBack(world: Keyed, answered: Json, nonce: string):
    Promise<Pick<FullRun, "passed" | "run" | "receipt" | "calls" | "owner">> {
  const read = await readWith(world, "run_status", { run_id: answered["run_id"] });
  const created = typeof read === "number" ? undefined : read.body?.["created_at"];
  const receipt = typeof read !== "number" && read.status === 200 && typeof created === "number"
    ? read.body! : null;
  const calls = await callsOf(world, nonce);
  const passed = receipt !== null && receipt["state"] === "succeeded"
    && (resultOf(receipt["result"]) ?? 0) > 0
    && calls["row"] === "matched" && calls["removed"] === true;
  let owner: Json | null = null;
  try {
    owner = passed ? null
      : stateOf(await probeState(world.platform, world.owner, String(answered["run_id"])));
  } catch (error) {
    // A refusal or no answer leaves it unread: its words are not the line's, which is public.
    noResult(error);
  }
  return { passed, run: fieldsOf(receipt ?? answered), calls, owner,
           receipt: receipt !== null ? { created, started: receipt["started_at"] ?? null,
                                         settled: receipt["settled_at"] ?? null,
                                         requests: receipt["requests"] ?? null,
                                         tokens: receipt["tokens"] ?? null,
                                         result: resultOf(receipt["result"]) }
             : typeof read === "number" ? { failed: read } : { answered: read.status } };
}

/**
 * The held record, held to its shape: null for a text that is no JSON, or whose fields are of
 * the wrong kind.
 */
function heldOf(text: string): FullRun | null {
  let held: unknown = null;
  try {
    held = JSON.parse(text);
  } catch {
    // No JSON: no record, below.
  }
  const object = (value: unknown) => typeof value === "object" && value !== null
    && !Array.isArray(value);
  const record = held as Json;
  const time = (value: unknown) => typeof value === "string" ? Date.parse(value) : NaN;
  const at = object(held) ? time(record["at"]) : NaN;
  const unproven = object(held) ? time(record["unproven_since"]) : NaN;
  if (Number.isNaN(at) || typeof record["passed"] !== "boolean"
      || !(object(record["run"]) || (record["run"] === null && record["passed"] === false))
      || ![record["move"], record["cancel"], record["receipt"], record["calls"],
           record["owner"]]
        .every((value) => value === null || object(value))
      || (record["passed"] ? record["unproven_since"] !== null : !(unproven <= at))) {
    return null;
  }
  return { ...record as unknown as FullRun, at: new Date(at).toISOString(),
           unproven_since: record["passed"] ? null : new Date(unproven).toISOString() };
}

/**
 * The reset its vendor stated for a full run that ended `vendor_limit`, in seconds since the
 * epoch, as its owner's state holds it (`ProbedRun`), where it falls after the run settled, as
 * its receipt holds it: the limit still held as the run ended. Null for any other run: one
 * whose vendor stated none, or whose limit lifted before it settled (a per-minute refusal and a
 * retry served, then another failure), which is the run's red.
 */
function resetOf({ passed, run, receipt, owner }: FullRun): number | null {
  const reset = (owner?.["run"] as Json | null | undefined)?.["reset"];
  const settled = receipt?.["settled"];
  return !passed && run?.["code"] === VENDOR_LIMIT && Number.isSafeInteger(reset)
    && typeof settled === "number" && (reset as number) > settled ? reset as number : null;
}

/**
 * When a full run that ended `vendor_limit` on its vendor's upstream provider's limit
 * (`ProbedRun.limit`), with no reset stated (`resetOf`), stops waiting, in ms since the epoch: a
 * day after its answer path went unproven (`unproven_since`), where that falls after the run
 * (`canary-upstream-wait.md`). Null for any other run: another limit's, an unknown one's, one
 * a reset holds, or one already a day unproven.
 */
function upstreamTill(record: FullRun): number | null {
  const { at, passed, run, owner, unproven_since } = record;
  const till = Date.parse(unproven_since ?? "") + FULL_RUN_EVERY_MS;
  return !passed && run?.["code"] === VENDOR_LIMIT && resetOf(record) === null
    && (owner?.["run"] as Json | null | undefined)?.["limit"] === ("upstream" satisfies RunLimit)
    && till > Date.parse(at) ? till : null;
}

/**
 * When `record` stops holding the canary, in ms since the epoch: a day after its `at`, since no
 * record of the right shape holds it past a day, or its wait's reset before then.
 */
function heldTill(record: FullRun): number {
  const reset = resetOf(record);
  return Math.min(Date.parse(record.at) + FULL_RUN_EVERY_MS,
                  reset === null ? Infinity : reset * 1000);
}

/**
 * A full run that waits for its vendor's stated reset (`canary-vendor-wait.md`): never a pass,
 * its answer path unproven, and its hold's end (`heldTill`) named from `now`, the vendor's own
 * reset in the run's line.
 */
function waited(record: FullRun, now: Date, of: string): Ending {
  return { waits: `the full run${of} waits, the answer path unproven: its vendor refused the ` +
    `canary owner's key; the first canary after ${since(heldTill(record) / 1000,
      now.getTime() / 1000)} (its vendor's reset, held to its record's day) runs it again (a ` +
    `deploy's, or the clock's once it dispatches): ${lineOf(record)}` };
}

/**
 * A full run that waits on its vendor's upstream provider (`canary-upstream-wait.md`): never a
 * pass, how long its answer path has been unproven, and when, a day unproven (`till`), a run so
 * refused fails, each named from `now`. It holds nothing, so the next canary runs one.
 */
function busy(record: FullRun, till: number, now: Date): Ending {
  const at = now.getTime() / 1000;
  return { waits: `the full run waits, the answer path unproven for ${
    since(at, (till - FULL_RUN_EVERY_MS) / 1000)}: its vendor's providers refused ` +
    "every model the canary owner's key may use (upstream), no limit of the key's; the next " +
    `canary runs it again, and one so refused fails from ${since(till / 1000, at)}, a day ` +
    `unproven: ${lineOf(record)}` };
}

/** Said of a full run `--full` ran where its held record could not be read. */
const UNREAD = "; its held record unread, so --full ran it as with none";

async function fullRun(world: Keyed, forced: boolean): Promise<Ending> {
  const now = world.now();
  const { cloudflare, account } = world.platform;
  let unread = false;
  const text = await failingAs(13, () => cloudflare.text(account, world.namespace, FULL_RUN))
    .catch((error: unknown) => {
      // `--full` runs whatever its record holds but a wait, so one it cannot read is none, and
      // its line says so: a deploy never stops on the read alone.
      if (!forced) {
        throw error;
      }
      unread = true;
      return undefined;
    });
  if (!unread) {
    return heldOrRan(world, now, forced, text);
  }
  try {
    const ended = await ran(world, now, null);
    return typeof ended === "string" ? `${ended}${UNREAD}` : { waits: `${ended.waits}${UNREAD}` };
  } catch (error) {
    (error as Error).message += UNREAD;
    throw error;
  }
}

/**
 * The held record `text` (or none) as `forced` holds it: its wait, its day's pass or red; else
 * the full run now.
 */
async function heldOrRan(world: Keyed, now: Date, forced: boolean, text: string | undefined):
    Promise<Ending> {
  const held = text === undefined ? null : heldOf(text);
  if (text !== undefined && held === null && !forced) {
    throw new Failure(13, `${FULL_RUN} holds no full run's record; a full run (--full) ` +
                          "writes one");
  }
  // A record from the future is not held, nor an upstream wait, which states no time. `--full`
  // holds a reset's wait alone: a deploy proves its own code's full run, but the vendor refuses
  // the key until that reset.
  const past = held !== null && Date.parse(held.at) <= now.getTime();
  const reset = held === null ? null : resetOf(held);
  if (past && now.getTime() < heldTill(held) && upstreamTill(held) === null
      && (reset !== null || !forced)) {
    if (reset !== null) {
      return waited(held, now, ` of ${held.at}`);
    }
    if (!held.passed) {
      throw new Failure(13, `the full run of ${held.at} failed, and runs again a day after it ` +
                            `(or with --full): ${lineOf(held)}`);
    }
    return `the full run of ${held.at} passed: ${lineOf(held)}`;
  }
  // A held red or wait carries when its answer path went unproven; a pass, none, and a record
  // `--full` runs over for its wrong shape, no bound at all.
  return ran(world, now, text !== undefined && held === null ? null
    : (past ? held.unproven_since : null) ?? now.toISOString());
}

/**
 * The full run now, recorded however it ends; a failed one's answer path unproven since
 * `unproven` (`FullRun.unproven_since`), or null where its held record went unread or was of
 * the wrong shape: nothing then bounds an upstream wait, so an upstream refusal fails, and its
 * record counts from its own red.
 */
async function ran(world: Keyed, now: Date, unproven: string | null): Promise<Ending> {
  const { cloudflare, account } = world.platform;
  const nonce = randomBytes(16).toString("hex");
  const turn = { message: turnOf(nonce), client_send_id: `canary-${now.getTime()}`,
                 wait_ms: RUN_WAIT_MS };
  let run: Json = {};
  /** What the move onto the key answered, once it was made (`FullRun.move`). */
  let move: Json | null = null;
  /** What the cancel answered, once it was asked (`FullRun.cancel`). */
  let cancel: Json | null = null;
  const kept = (record: FullRun) => cloudflare.put(account, world.namespace, FULL_RUN, record);
  let record: FullRun;
  try {
    for (let wait = 0; wait < FULL_RUN_WAITS; wait += 1) {
      run = await called(world, "converse", turn, 13);
      if (move === null && run["state"] === "waiting" && run["code"] === KEY_OFFERED) {
        // No person answers a test account's key offer: the platform answers it for this run
        // alone, as the owner's "This run" would, and the run goes on.
        try {
          move = { ...await moveProbeRun(world.platform, world.owner, String(run["run_id"])) };
        } catch (error) {
          move = noResult(error);
          break;
        }
        // The run is asked again after its move, on a wait not counted: what it answered
        // before the move is never the line, even when the offer came on the last wait.
        wait -= 1;
      } else if (!UNSETTLED.includes(String(run["state"]))) {
        break;
      }
    }
    // A run its canary stops waiting on, unsettled, is cancelled: its grant is revoked in the
    // cancel's own unit, and every write of the run checks that grant in the unit it writes in,
    // so no call of it writes once the cancel answers 200, and the row read below is its last;
    // a cancel refused or unanswered revokes nothing, and its line names it.
    if (UNSETTLED.includes(String(run["state"]))) {
      cancel = answerOf(await readWith(world, "run_cancel", { run_id: run["run_id"] }));
    }
    const read = await readBack(world, run, nonce);
    record = { at: now.toISOString(), move, cancel,
               unproven_since: read.passed ? null : unproven ?? now.toISOString(), ...read };
  } catch (error) {
    // Any run that may have begun is recorded however it ended, so the next canary holds its
    // day and starts none: the owner launches a run before it answers (`agentSubmit`), so a
    // first `converse` that failed may have started one. Only the doors' 4xx refusal of the
    // first, a 4xx the owner answers before its launch, which today is every one the canary
    // can meet, spent nothing and records nothing.
    const known = run["run_id"] !== undefined;
    if (known || !(error instanceof Refusal && error.status >= 400 && error.status < 500)) {
      try {
        await kept({ at: now.toISOString(), passed: false, run: known ? fieldsOf(run) : null,
                     move, cancel, receipt: null, calls: null, owner: null,
                     unproven_since: unproven ?? now.toISOString() });
      } catch (unwritten) {
        // The failure that ended the run stays the one thrown, never masked by the write's.
        (error as Error).message += ` (and its record went unwritten: ${
          (unwritten as Error).message})`;
      }
    }
    throw error;
  }
  await failingAs(13, () => kept(record));
  // A reset already past when its line is written is no wait, nor a day unproven: the run's red.
  const stated = resetOf(record);
  if (stated !== null && world.now().getTime() < stated * 1000) {
    return waited(record, world.now(), "");
  }
  const upstream = upstreamTill(record);
  if (upstream !== null && world.now().getTime() < upstream) {
    if (unproven === null) {
      throw new Failure(13, "the full run failed, never waiting: nothing bounds an upstream " +
                            "wait, its held record unread or of the wrong shape: " +
                            lineOf(record));
    }
    return busy(record, upstream, world.now());
  }
  if (!record.passed) {
    throw new Failure(13, `the full run failed: ${lineOf(record)}`);
  }
  return `the full run passed: ${lineOf(record)}`;
}

/** The clock dispatched a run in the last 30 minutes. */
async function clock(world: World): Promise<string> {
  const listed = await failingAs(14, () => github(bounded(world), "GET", `/actions/workflows/${
    DISPATCH.workflow}/runs?event=workflow_dispatch&branch=${DISPATCH.ref}&per_page=1`));
  const last = ((listed as Json | null)?.["workflow_runs"] as Json[] | undefined)?.[0];
  const at = typeof last?.["created_at"] === "string" ? Date.parse(last["created_at"]) : NaN;
  if (!(world.now().getTime() - at <= CLOCK_MS)) {
    throw new Failure(14, `the canary's clock stopped: no run dispatched since ${
      Number.isNaN(at) ? "ever" : new Date(at).toISOString()} (the doors' Cron Trigger and ${
      DISPATCH.token})`, true);
  }
  return `the clock dispatched a run at ${new Date(at).toISOString()}`;
}

/** How a check ends that doesn't fail: its line, or what it waits for. */
type Ending = string | { readonly waits: string };

/** One check: its name, and what it runs. */
type Check = readonly [string, () => Promise<Ending>];

async function outcome([check, act]: Check): Promise<Outcome> {
  try {
    const ended = await act();
    return typeof ended === "string"
      ? { check, state: "passed", line: ended, code: 0, alone: false }
      : waiting(check, ended.waits);
  } catch (error) {
    if (!(error instanceof Failure)) {
      throw error;
    }
    return { check, state: "failed", line: error.message, code: error.code, alone: error.alone };
  }
}

const waiting = (check: string, line: string): Outcome =>
  ({ check, state: "waiting", line, code: 0, alone: false });

/** The canary, each check once, in order; or the doors' smoke alone (`smoked`). */
export async function canary(reached: World, options: Options): Promise<Result> {
  const world = options.smoke === null ? reached : smoked(reached, options.smoke);
  const asked = options.smoke === null ? options.side : "doors";
  let side: Side;
  try {
    side = await sideOf(world);
    if (asked !== null && side !== asked) {
      throw new Failure(8, `asked for the ${asked} side, but the ${side} side serves ${
        MCP_RESOURCE}`);
    }
  } catch (error) {
    if (!(error instanceof Failure)) {
      throw error;
    }
    return { side: null, outcomes: [{ check: "the side", state: "failed", line: error.message,
                                      code: error.code, alone: false }] };
  }
  const run = (checks: readonly Check[]) => checks.reduce<Promise<Outcome[]>>(
    async (done, each) => [...await done, await outcome(each)], Promise.resolve([]));
  if (side === "old") {
    return { side, outcomes: [
      ...await run([["the old stack", () => oldAnswers(world)],
                    ["E2B", () => sandbox(world, side)]]),
      waiting("the doors", "the doors' checks, the off-account copy, the keyed ones and the " +
                           "clock wait for routes: the old stack serves /mcp") ] };
  }
  const doors: Check[] = [["the challenge", () => challenge(world)], ["the app", () => app(world)],
                          ["the client document", () => clientDocument(world)],
                          ["the egress host", () => egressHost(world)],
                          ["the sign-in", () => signIn(world)]];
  if (options.smoke !== null) {
    return { side, outcomes: await run(doors) };
  }
  return { side, outcomes: [
    ...await run([...doors, ["E2B", () => sandbox(world, side)],
                  ["the off-account copy", () => offsiteCopy(world)]]),
    ...await keyedChecks(world, run, options.full),
    ...options.clock ? await run([["the clock", () => clock(world)]]) : [] ] };
}

/** The run's exit code: its first failure's, else 0. */
export function exitOf(result: Result): number {
  return result.outcomes.find((each) => each.state === "failed")?.code ?? 0;
}

/** The lines a run prints: one a check, and what waits. */
export function report(result: Result): string[] {
  return [`the platform canary: ${result.side === null ? "no side"
    : result.side === "doors" ? "the doors serve" : "dark (the old stack serves)"}`,
          ...result.outcomes.map((each) => `${each.state === "passed" ? "ok"
            : each.state === "failed" ? `FAILED (exit ${each.code})` : "waits"} ${each.check}: ${
            each.line}`)];
}

function option(argv: readonly string[], name: string): string | null {
  const at = argv.indexOf(name);
  return at < 0 ? null : argv[at + 1] ?? null;
}

async function main(argv: readonly string[]): Promise<number> {
  const side = option(argv, "--side");
  if (side !== null && side !== "doors" && side !== "old") {
    throw new Error("--side is doors or old");
  }
  const smoke = option(argv, "--smoke");
  if (argv.includes("--smoke") && (smoke === null || argv.length !== 2)) {
    throw new Error("--smoke takes its version's id, and no other option");
  }
  // A canary that stops is a red run like any other, so the alarm still reads its result.
  const result = await canary({ fetch: (url, init) => fetch(url, init), request: verbatim,
                                env: process.env, now: () => new Date(),
                                sleep: (ms) => new Promise((done) => setTimeout(done, ms)) },
                              { side, clock: argv.includes("--clock"),
                                full: argv.includes("--full"), smoke })
    .catch((error: Error): Result => ({ side: null, outcomes: [{
      check: "the canary", state: "failed", line: `it stopped: ${error.message}`, code: 1,
      alone: false }] }));
  for (const line of report(result)) {
    console.log(line);
  }
  const file = option(argv, "--result");
  if (file !== null) {
    writeFileSync(file, JSON.stringify(result));
  }
  return exitOf(result);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(exitDrained, (error: Error) => {
    console.error(`the platform canary stopped: ${error.message}`);
    exitDrained(1);
  });
}
