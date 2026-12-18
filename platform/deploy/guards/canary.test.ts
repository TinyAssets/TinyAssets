/**
 * The platform's canary (`canary.ts`) and its alarm (`alarm.ts`), against a fake platform,
 * GitHub, E2B, WorkOS, Cloudflare and the doors' operator channel, and Pushover: the canary
 * reads which side serves and checks that side alone, mints its own key of the canary owner's
 * each run (the doors given its id and hash alone) unless the control record admits no owner,
 * a keyed check unchecked is a failure, the full run runs once a day and its ending is
 * carried, and the off-account copy must have passed a night inside two once configured; the
 * alarm acts only when armed and the doors serve, pages at the second red in a row or a
 * stopped clock, climbs its ladder, stops at the founder's answer and closes on green alone: a
 * wait opens, closes and pages nothing, and a red after it starts the ladder again.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { DARK, keyring } from "../../ci/fixtures";
import { PLATFORM, REPO } from "../../ci/paths";
import { workflow } from "../../ci/workflows";
import { parseKey, secretHash } from "../../contract/src/api-key";
import { DISPATCH, PAGER } from "../../contract/src/canary";
import { CONTROL_KEY } from "../../contract/src/control";
import { parseRing } from "../../contract/src/envelope";
import { PROBE_KEY_S, RUN_WAIT_MS } from "../../contract/src/limits";
import {
  answerKey, answerOf, macHolds, type OperatorMessage, operatorMessage,
} from "../../contract/src/operator-message";
import { QUEUES } from "../../contract/src/queue-names";
import { EGRESS_HOST } from "../../contract/src/egress";
import { NAVIGATE, navigation } from "../../contract/src/navigation";
import { E2B_API } from "../../sandbox/e2b/transport";
import { TOKEN } from "../actions";
import { alarm, LABEL, pageDue, type World as AlarmWorld } from "../alarm";
import { canary, exitOf, FULL_RUN_WAITS, INPUTS, type Options, report, type Result, verbatim,
         type World }
  from "../canary";
import identity from "../../contract/identity.json" with { type: "json" };
import * as IDENTITY from "../../contract/src/identity";
import { E2B_HOOK } from "../deploy";
import { DOORS, E2B_HOOK_URL, NAMESPACES, OPERATOR_NAMES } from "../facts";
import { NIGHTLY } from "../offsite";
import { night, type Night, nightsAnswer } from "./copy-nights";

type Json = Record<string, unknown>;

const HANDLES = JSON.parse(readFileSync(join(REPO, "scripts", "canary_handles.json"), "utf8")) as
  { old: { authorization_server: string; handles: string[] }; new: { handles: string[] } };
const NOW = new Date("2026-11-14T09:00:00Z");
const ISSUER = "https://auth.test";
const WORKOS_AUTHORIZE = "https://api.workos.com/user_management/authorize";
/**
 * The canary owner, the platform's Cloudflare account, and the operator's ring. The owner is
 * shaped as WorkOS names one: `user_` and a ULID, its first ten characters its time.
 */
const OWNER = "user_01JD5K2N8QW7Y3ZB6C4XHTMRVP";
const ACCOUNT = "a".repeat(32);
const RING_TEXT = keyring("k2", ["k1", "k2"]);
const RING = parseRing(RING_TEXT)!;
const KEYED: Record<string, string> = {
  CLOUDFLARE_API_TOKEN: "cf-token", OPERATOR_KEYRING: RING_TEXT,
  E2B_API_KEY: "e2b-key-123", OWNER_ISSUER: ISSUER, WORKOS_CLIENT_ID: "client_test",
  [TOKEN]: "run-token" };
const AUTO: Options = { side: null, clock: false, full: false, smoke: null };
/** A control record that admits the canary owner, and the dark one, which admits no owner. */
const ADMITTING = JSON.stringify({ ...DARK, outside: "on", canary: [OWNER] });
const CLOSED = JSON.stringify(DARK);
const { ORIGIN, ZONE } = IDENTITY;
/** The old stack's resource document, on the zone. */
const OLD_DOCUMENT = `https://${ZONE}/.well-known/oauth-protected-resource/mcp`;
/**
 * The full run's record's key in the control namespace, and the canary owner's own file that
 * held it before (`canary-held-pass.md`), which the owner's agents can write.
 */
const RECORD = "deploy:canary:full-run";
const OWNER_FILE = "/workspace/canary-full-run.json";

/** What the fake platform is: which side serves, and what each part answers. */
interface Platform {
  side: "doors" | "old";
  /** Whether the doors' host and the zone answer at all. */
  reachable: boolean;
  /** Where E2B sends the lifecycle hook. */
  hookUrl: string;
  /** The old stack's anonymous 401 body; empty is the doors'. */
  oldBody: string;
  served: Set<string>;
  /** The full run's record, as the control namespace holds it (a text verbatim), or none. */
  record: Json | string | null;
  /** What the canary owner's file at `OWNER_FILE` holds, or none; and each path read. */
  ownerFile: Json | null;
  reads: string[];
  /** The full run's id and engine, as the doors answer them. */
  runId: string;
  engine: string;
  /** The full run's state once `converses` are answered, and as its receipt holds it. */
  runState: string;
  /**
   * What the full run's first `converse`s answer, one each, whether or not the doors moved it
   * onto the key it offered (`canary.move`): a wait, or the status they refuse it with. And how
   * the doors answer that move: they move it, refuse it, never answer, or their answer's read
   * fails (Cloudflare's 500).
   */
  converses: (Waiting | number)[];
  moving: "moved" | "refused" | "unanswered" | "failed";
  /** What the doors answer `canary.state` with for the canary owner; null, they refuse it. */
  state: Json | null;
  /** Whether that answer's read fails (Cloudflare's 500), as `moving`'s `failed` does. */
  stateFailing: boolean;
  /**
   * The full run's receipt beyond its state (`run_status`), or none (a 404), or the error its
   * read throws, as an unreachable door's does.
   */
  receipt: Json | null | Error;
  lastDispatch: string | null;
  /** The off-account copy's completed nights on main, newest first. */
  nights: Night[];
  /** What GitHub answers the listing of those nights, when not 200. */
  nightsStatus: number;
  /** The control record's text in KV, or none. */
  control: string | null;
  /** Whether the doors answer the operator channel, and whether they refuse its mint. */
  answering: boolean;
  refusing: boolean;
  /** Each operator message the canary sent, and each key the doors minted: its id's hash. */
  asked: OperatorMessage[];
  minted: Map<string, string>;
  /** Each `converse`'s `wait_ms`, which the doors hold its answer for. */
  waits: number[];
  /**
   * Each `client_send_id` the owner launched a run for, a new one a new run (`agentSubmit`
   * launches before it answers, and a 4xx refusal is answered before any launch); how many it
   * launched; and each run's id, by the key that started it: the one key its receipt answers
   * (`run_status`). A run's id taken again is a new run's, its starter the new one's key.
   */
  sends: Set<string>;
  started: number;
  starters: Map<string, string>;
  /** Whether Cloudflare refuses the full run's record's write (a 500). */
  refusingRecord: boolean;
  /** Whether Cloudflare refuses the full run's record's read (a 500). */
  unreadable: boolean;
  /**
   * The calls the engine of a run that succeeds makes on the full run's turn (`engineCalls`);
   * the rows of the collection they write in, by row id; the status `collection_get` answers
   * them with, or a 200 with no `row` (`rowless`); and how `collection_delete` answers: the row
   * taken, none taken, or a status.
   */
  calls: "both" | "none" | "guessed";
  rows: Map<string, string>;
  rowsAnswer: number | "rowless";
  removing: "takes" | "none" | number;
  /**
   * Whether a run its canary stopped waiting on makes its calls late, as the canary asks its
   * cancel, before the cancel's unit, which no call of it writes after (`owner/src/runs.ts`
   * `cancel`); the status `run_cancel` answers; and each run it cancelled.
   */
  late: boolean;
  cancelling: number;
  cancelled: string[];
  /** Each turn the full run's `converse`s sent. */
  turns: string[];
}

/**
 * Each request signal's bound in ms, as `AbortSignal.timeout` makes it: so the fake doors
 * abort a request whose bound falls within the wait it asked them to hold its answer for.
 */
const BOUNDS = new WeakMap<AbortSignal, number>();
const timeout = AbortSignal.timeout.bind(AbortSignal);
vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
  const signal = timeout(ms);
  BOUNDS.set(signal, ms);
  return signal;
});

const LAST_NIGHT = night("2026-11-14T05:40:00Z", "success");

/** A `converse`'s answer that the full run waits: for the key it offered, or for room. */
interface Waiting {
  readonly state: "waiting";
  readonly code: string;
}
const OFFER: Waiting = { state: "waiting", code: "key_offered" };
const ROOM: Waiting = { state: "waiting", code: "tier_sandboxes" };

/**
 * The full run's receipt beyond its state: why, its times in seconds since the epoch, and its
 * model requests and tokens.
 */
const CREATED = Date.parse("2026-11-14T09:00:00Z") / 1000;
const RECEIPT: Json = { code: null, error: null, created_at: CREATED,
                        started_at: CREATED + 12.4, settled_at: CREATED + 61.2, requests: 3,
                        tokens: 900 };
/** A receipt of a run that still waits for the key it offered. */
const OFFERED: Json = { ...RECEIPT, code: "key_offered", started_at: null, settled_at: null };
const CREATED_LINE = "created 2026-11-14T09:00:00.000Z";
/** `RECEIPT` as a line prints it. */
const RECEIPT_LINE = `${CREATED_LINE}, started +12 s, settled +61 s, 3 model requests, 900 tokens`;
/** What a run's calls left, as its line prints it: the digest read back, and no row. */
const MATCHED = "its calls: its bash call's digest, written by its TinyAssets call";
const NO_ROW = "its calls: no row: no TinyAssets call wrote one";
/** A run its canary stopped waiting on, unsettled, as its line prints its cancel, then `; `. */
const CANCELLED = "cancelled as its canary stopped waiting (run_cancel answered 200); ";
/** A passing run's line: its run, then its receipt and its calls. */
const PASSED = (run = "r1 answered on pi") => `run ${run}; ${RECEIPT_LINE}; ${MATCHED}`;
/** The collection the full run's TinyAssets call writes in. */
const CALLS = "canary";

/**
 * The calls an engine makes on the full run's turn, read from the turn as it would read them:
 * the digest its command prints of the turn's nonce, as `sha256sum` prints it, written to the
 * row the turn names (`both`); nothing (`none`); or a guess, written without running the
 * command (`guessed`).
 */
function engineCalls(p: Platform, turn: string): void {
  const nonce = /printf %s ([0-9a-f]{32}) \| sha256sum/.exec(turn)?.[1];
  const row = new RegExp(`collection "${CALLS}", row_id "([^"]+)"`).exec(turn)?.[1];
  expect(nonce).toBeDefined();
  expect(row).toBe(nonce);
  // A private row: a public one is the `share` act, which a rule could hold.
  expect(turn).toContain(`row_id "${row}", private true,`);
  if (p.calls !== "none") {
    p.rows.set(row!, p.calls === "guessed" ? "0".repeat(64)
      : `${createHash("sha256").update(nonce!).digest("hex")}  -`);
  }
}

function platform(change: Partial<Platform> = {}): Platform {
  return { side: "doors", reachable: true, hookUrl: E2B_HOOK_URL,
           oldBody: '{"error":"authentication_required"}',
           served: new Set(HANDLES.new.handles), record: null, ownerFile: null, reads: [],
           runId: "r1", engine: "pi", runState: "succeeded", converses: [], moving: "moved",
           state: null, stateFailing: false, receipt: RECEIPT, lastDispatch: "2026-11-14T08:50:00Z",
           nights: [LAST_NIGHT], nightsStatus: 200, control: ADMITTING, answering: true,
           refusing: false, asked: [], minted: new Map(), waits: [], sends: new Set(),
           started: 0, starters: new Map(), refusingRecord: false, unreadable: false,
           calls: "both", rows: new Map(), rowsAnswer: 200, removing: "takes", turns: [],
           late: false, cancelling: 200, cancelled: [],
           ...change };
}

/** The reset a vendor states for its daily limit: the UTC day's end after `NOW`. */
const MIDNIGHT = Date.parse("2026-11-15T00:00:00Z") / 1000;

/**
 * A full run that ends `code`, whose four calls its vendor refused `429` for `limit`'s limit
 * (the account's unless named) with `reset` stated, or none, as its owner's probe reads them
 * ten minutes after it was created; its receipt's times `RECEIPT`'s but for `times`.
 */
function limited(reset: number | null,
                 { code = "vendor_limit", times = {}, limit = "account" }:
                   { code?: string; times?: Json; limit?: unknown } = {}): Platform {
  return platform({ runState: "failed", receipt: { ...RECEIPT, code, ...times },
                    state: { at: CREATED + 600, notices: ["vendor_limit"], connections: [],
                             run: { refused: [{ status: 429, count: 4 }], reset, limit } } });
}

/**
 * A full run's wait for its vendor's reset, `reset` in seconds since the epoch, named from
 * the clock of `w`, which the line was written at: its line up to the run's.
 */
const WAITS = (of: string, reset: number, w: World) => `the full run${of} waits, the answer ` +
  `path unproven: its vendor refused the canary owner's key; the first canary after +${
    reset - w.now().getTime() / 1000}s (its vendor's reset, held to its record's day) runs it ` +
  "again (a deploy's, or the clock's once it dispatches): ";
/** `limited`'s run's line, to its reset from its owner's clock. */
const LIMITED = `run r1 ended failed (vendor_limit), its error none; ${RECEIPT_LINE}; ${
  NO_ROW}; its owner's state: notices=vendor_limit; run: refused=429x4 reset=`;
/**
 * A full run's wait on its vendor's upstream provider, unproven since `since` (an instant), its
 * line written at the clock of `w`: its line up to the run's.
 */
const BUSY = (since: string, w: World) => {
  const now = w.now().getTime();
  return `the full run waits, the answer path unproven for +${
    (now - Date.parse(since)) / 1000}s: its vendor's providers refused every model the canary ` +
    "owner's key may use (upstream), no limit of the key's; the next canary runs it again, " +
    `and one so refused fails from +${(Date.parse(since) + 86_400_000 - now) / 1000}s, a day ` +
    "unproven: ";
};

const CF_API = "https://api.cloudflare.com/client/v4";
const CONTROL_NS = "ns-control";

/**
 * The platform's Cloudflare account as the canary reaches it: the zone, the control record and
 * the full run's in KV, the operator queue, and the doors' answers in the operator bucket, which
 * mint a key for an owner the record names a canary owner (`doors/src/operator.ts`
 * `canary.key`), as the hash the message carries.
 */
async function account(p: Platform, method: string, path: string, init?: RequestInit):
    Promise<Response> {
  const ok = (result: unknown) => json({ success: true, errors: [], result });
  if (path === `/zones?name=${ZONE}`) {
    return ok([{ id: "z1", account: { id: ACCOUNT } }]);
  }
  if (path === `/accounts/${ACCOUNT}/storage/kv/namespaces?per_page=100`) {
    return ok([{ title: NAMESPACES["CONTROL"], id: CONTROL_NS }]);
  }
  if (path === `/accounts/${ACCOUNT}/storage/kv/namespaces/${CONTROL_NS}/values/${
    encodeURIComponent(CONTROL_KEY)}`) {
    return p.control === null ? json({ success: false, errors: [{ code: 10009 }] }, 404)
      : new Response(p.control);
  }
  if (path === `/accounts/${ACCOUNT}/storage/kv/namespaces/${CONTROL_NS}/values/${
    encodeURIComponent(RECORD)}`) {
    if (method === "PUT") {
      if (p.refusingRecord) {
        return json({ success: false, errors: [{ code: 10000 }] }, 500);
      }
      p.record = JSON.parse(String(init!.body)) as Json;
      return ok(null);
    }
    if (p.unreadable) {
      return json({ success: false, errors: [{ code: 10000 }] }, 500);
    }
    return p.record === null ? json({ success: false, errors: [{ code: 10009 }] }, 404)
      : new Response(typeof p.record === "string" ? p.record : JSON.stringify(p.record));
  }
  if (path === `/accounts/${ACCOUNT}/queues`) {
    return ok([{ queue_id: "q-operator", queue_name: QUEUES.OPERATOR }]);
  }
  if (path === `/accounts/${ACCOUNT}/queues/q-operator/messages` && method === "POST") {
    const message = operatorMessage((JSON.parse(String(init!.body)) as { body: unknown }).body);
    expect(await macHolds(RING, message)).toBe(true);
    p.asked.push(message);
    return ok(null);
  }
  const answers = `/accounts/${ACCOUNT}/r2/buckets/${OPERATOR_NAMES.bucket}/objects/`;
  const message = p.asked.find((each) => path === `${answers}${answerKey(each.ask)}`);
  if (message !== undefined) {
    const moving = message.op === "canary.move" ? p.moving
      : message.op === "canary.state" && p.stateFailing ? "failed" : "moved";
    if (moving === "failed") {
      return json({ success: false, errors: [{ code: 10000 }] }, 500);
    }
    if (!p.answering || moving === "unanswered") {
      return json({ success: false, errors: [{ code: 10007 }] }, 404);
    }
    // A text that is no record names no canary owner, as none does.
    const canary = p.control?.startsWith("{") === true
      ? (JSON.parse(p.control) as { canary?: string[] }).canary ?? [] : [];
    if (!["canary.key", "canary.move", "canary.state"].includes(message.op)
        || !canary.includes(message.owner)
        || (message.op === "canary.key" ? p.refusing
          : message.op === "canary.move" ? moving === "refused" : p.state === null)) {
      return json(answerOf(message, 1, { refused: { code: "refused", message:
        "the platform acts on an owner's keys or runs only for an owner the control record " +
        "names a canary owner" } }));
    }
    if (message.op === "canary.move") {
      return json(answerOf(message, 1, { result: {
        run_id: message.args["run_id"], state: "running", place: "sandbox" } }));
    }
    if (message.op === "canary.state") {
      return json(answerOf(message, 1, { result: p.state }));
    }
    p.minted.set(String(message.args["key_id"]), String(message.args["hash"]));
    return json(answerOf(message, 1, { result: {
      key_id: message.args["key_id"], created_at: 1, retired: 2 } }));
  }
  throw new Error(`the fake account has no ${method} ${path}`);
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json",
                                                         ...headers } });

/**
 * The world the canary runs in, over `p`, with the doors at the identity `doors` gives: each
 * request it sent, by method and URL. Its `request` reaches the platform with every header as
 * given; its `fetch` as Node's does, `Sec-Fetch-Mode` overwritten with the request's mode
 * (the `verbatim` tests below hold Node's fetch to it).
 */
function world(p: Platform, env: Record<string, string> = KEYED,
               doors: typeof IDENTITY = IDENTITY): World & { sent: string[]; keys: string[] } {
  const { APP_RESOURCE, ORIGIN, UPSTREAM_CALLBACK, WEB_CLIENT } = doors;
  const DOCUMENT = `${ORIGIN}/.well-known/oauth-protected-resource/mcp`;
  const sent: string[] = [];
  const keys: string[] = [];
  let clock = NOW.getTime();
  const request: World["request"] = async (url, init) => {
    const method = init?.method ?? "GET";
    sent.push(`${method} ${url}`);
    if (url.startsWith(CF_API)) {
      return account(p, method, url.slice(CF_API.length), init);
    }
    const body = init?.body === undefined ? null : JSON.parse(String(init.body)) as Json;
    const at = new URL(url);
    if (!p.reachable && (at.host === new URL(ORIGIN).host || at.host === ZONE)) {
      throw new TypeError("fetch failed",
                          { cause: new Error(`getaddrinfo ENOTFOUND ${at.host}`) });
    }
    // The doors serve their host; the old stack the zone; and a host under the zone that the
    // doors do not serve answers nothing (no DNS record): the throw at the end. On the zone
    // the two are one.
    if (url === DOCUMENT && p.side === "doors") {
      return json({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
    }
    if (url === `${ORIGIN}/mcp` && p.side === "doors") {
      return new Response("", { status: 401, headers: {
        "WWW-Authenticate": `Bearer resource_metadata="${DOCUMENT}"` } });
    }
    if (url === OLD_DOCUMENT) {
      return json({ resource: `https://${ZONE}/mcp`,
                    authorization_servers: [HANDLES.old.authorization_server] });
    }
    if (url === `https://${ZONE}/mcp`) {
      return new Response(p.oldBody, { status: 401 });
    }
    if (url.startsWith(E2B_API)) {
      if (at.pathname.startsWith("/templates/aliases/")) {
        return json({ templateID: "t1" });
      }
      if (at.pathname === "/templates/t1/tags/exists") {
        return json({ exists: true });
      }
      return json([{ id: "w1", name: E2B_HOOK.name, url: p.hookUrl,
                     enabled: p.side === "doors" }]);
    }
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return json({ issuer: ISSUER, jwks_uri: `${ISSUER}/jwks` });
    }
    if (url === `${ISSUER}/jwks`) {
      return json({ keys: [] });
    }
    if (url.startsWith(`${ORIGIN}/authorize?`)) {
      if (!navigation(new Request(url, init))) {
        return new Response("Open this page in your browser to sign in.", { status: 403 });
      }
      return new Response(null, { status: 302, headers: { Location: `${WORKOS_AUTHORIZE}?${
        new URLSearchParams({ client_id: "client_test", redirect_uri: UPSTREAM_CALLBACK })}` } });
    }
    if (url.startsWith(`${WORKOS_AUTHORIZE}?`)) {
      return new Response(null, { status: 302, headers: { Location: `${ISSUER}/sign-in` } });
    }
    if (url.startsWith(APP_RESOURCE)) {
      return new Response("<!doctype html>", { headers: { "Content-Type": "text/html",
                                                          "Content-Security-Policy": "x" } });
    }
    if (url === WEB_CLIENT) {
      return json({ client_id: WEB_CLIENT });
    }
    if (url === `https://${EGRESS_HOST}/`) {
      return json({ error: { code: "not_found", message: "not found" } }, 404);
    }
    if (url.startsWith(`${ORIGIN}/api/tools/`)) {
      // The doors open a key whose secret's hash is the one they minted it with.
      const presented = parseKey((new Headers(init?.headers).get("Authorization") ?? "")
        .replace(/^Bearer /, ""));
      if (presented === null || p.minted.get(presented.keyId) !== secretHash(presented.secret)) {
        return new Response("", { status: 401 });
      }
      keys.push(presented.keyId);
      const name = at.pathname.slice("/api/tools/".length);
      if (method === "GET") {
        return new Response("", { status: p.served.has(name) ? 405 : 404 });
      }
      if (name === "file_read") {
        p.reads.push(String(body?.["path"]));
        if (body?.["path"] === OWNER_FILE) {
          return p.ownerFile === null ? json({ error: "no such file" }, 404)
            : json({ text: JSON.stringify(p.ownerFile), entry: { etag: "e-owner" } });
        }
        return json({ text: lastBeat, entry: { etag: "e-beat" } });
      }
      if (name === "file_write") {
        if (body?.["path"] === OWNER_FILE) {
          p.ownerFile = JSON.parse(String(body["content"])) as Json;
          return json({ entry: { etag: "e-owner" } });
        }
        lastBeat = String(body?.["content"]);
        return json({ entry: { etag: "e-beat" } });
      }
      if (name === "file_remove") {
        return json({ entry: null });
      }
      if (name === "converse") {
        // The run settles only as the wait it asks for ends: the doors hold the answer that
        // long, and a request bounded within it is aborted as a live one is.
        const held = typeof body?.["wait_ms"] === "number" ? body["wait_ms"] : 0;
        p.waits.push(held);
        const waiting = p.converses.shift();
        const send = String(body?.["client_send_id"]);
        p.turns.push(String(body?.["message"]));
        if (!(typeof waiting === "number" && waiting < 500) && !p.sends.has(send)) {
          p.sends.add(send);
          p.started += 1;
          p.starters.set(p.runId, presented.keyId);
        }
        const bound = init?.signal ? BOUNDS.get(init.signal) : undefined;
        if (bound !== undefined && bound <= held) {
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        }
        if (typeof waiting === "number") {
          return new Response("", { status: waiting });
        }
        if (waiting !== undefined) {
          return json({ run_id: p.runId, engine: "auto", ...waiting, result: null,
                        error: null });
        }
        if (p.runState === "succeeded") {
          engineCalls(p, String(body?.["message"]));
        }
        return json({ run_id: p.runId, engine: p.engine, state: p.runState, code: null,
                      result: p.runState === "succeeded" ? "ok" : null, error: null });
      }
      if (name === "collection_get") {
        // The run's private row is in the owner's space, which the canary's key reads as well.
        expect(body).toEqual({ collection: CALLS, row_id: body?.["row_id"], private: true });
        if (p.rowsAnswer === "rowless") {
          return json({});
        }
        if (p.rowsAnswer !== 200) {
          return json({ error: "unavailable" }, p.rowsAnswer);
        }
        const held = p.rows.get(String(body?.["row_id"]));
        return json({ row: held === undefined ? null : { row_id: body?.["row_id"], revision: 1,
                                                         etag: "e-row", writer: OWNER,
                                                         private: true, body: held } });
      }
      if (name === "collection_delete") {
        // That row alone, by the etag its read answered, in the owner's space.
        expect(body).toEqual({ collection: CALLS, row_id: body?.["row_id"],
                               expected_etag: "e-row", private: true });
        if (typeof p.removing === "number") {
          return json({ error: "unavailable" }, p.removing);
        }
        const deleted = p.removing === "takes" && p.rows.delete(String(body?.["row_id"])) ? 1 : 0;
        return json({ deleted });
      }
      if (name === "run_cancel") {
        expect(body).toEqual({ run_id: p.runId });
        if (p.late && p.calls !== "none") {
          engineCalls(p, p.turns.at(-1)!);
        }
        if (p.cancelling !== 200) {
          return json({ error: "unavailable" }, p.cancelling);
        }
        p.cancelled.push(p.runId);
        return json({ run_id: p.runId, engine: p.engine, state: p.runState, code: null,
                      result: null, error: null });
      }
      if (name === "run_status") {
        expect(body).toEqual({ run_id: p.runId });
        // A run's receipt answers the key that started it alone (`owner/src/runs.ts` `receipt`).
        if (p.starters.get(p.runId) !== presented.keyId) {
          return json({ error: "no_run" }, 404);
        }
        if (p.receipt instanceof Error) {
          throw p.receipt;
        }
        return p.receipt === null ? json({ error: "not_found" }, 404)
          : json({ run_id: p.runId, engine: p.engine, state: p.runState,
                   result: p.runState === "succeeded" ? "ok" : null, ...p.receipt });
      }
    }
    const repository = `https://api.github.com/repos/${DISPATCH.repository}`;
    if (url.startsWith(repository)
        && new Headers(init?.headers).get("Authorization") !== `Bearer ${env[TOKEN]}`) {
      return json({ message: "Bad credentials" }, 401);
    }
    if (url.startsWith(`${NIGHTS}?`) && p.nightsStatus !== 200) {
      return json({ message: "unavailable" }, p.nightsStatus);
    }
    const nights = nightsAnswer(url, p.nights);
    if (nights !== null) {
      return nights;
    }
    if (url.includes("/actions/workflows/") && url.includes("event=workflow_dispatch")) {
      return json({ workflow_runs: p.lastDispatch === null ? []
        : [{ created_at: p.lastDispatch }] });
    }
    throw new Error(`the fake world has no ${method} ${url}`);
  };
  return {
    sent, keys, env, now: () => new Date(clock), request,
    sleep: async (ms) => {
      clock += ms;
    },
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Sec-Fetch-Mode", "cors");
      return request(url, { ...init, headers });
    },
  };
}
let lastBeat = "";

const REPOSITORY = `https://api.github.com/repos/${DISPATCH.repository}`;
const NIGHTS = `${REPOSITORY}/actions/workflows/${NIGHTLY.workflow}/runs`;

const states = (result: Result) => result.outcomes.map((each) => [each.check, each.state]);
/** The full run's exit and line, as the canary printed them. */
const ran = (result: Result) => [exitOf(result), result.outcomes.at(-1)!.line];

describe("the platform canary", () => {
  it("reads the platform dark while the old stack serves, and waits on the doors' checks",
     async () => {
    const w = world(platform({ side: "old" }));
    const result = await canary(w, AUTO);
    expect([result.side, states(result), exitOf(result)]).toEqual(["old", [
      ["the old stack", "passed"], ["E2B", "passed"], ["the doors", "waiting"]], 0]);
    expect(w.sent.filter((each) => each.includes("/api/") || each.includes("/app"))).toEqual([]);
  });

  it("sees a routes run stopped partway: the doors answer /mcp, the old document is served",
     async () => {
    const result = await canary(world(platform({ side: "old", oldBody: "" })), AUTO);
    expect([result.outcomes[0]!.state, exitOf(result)]).toEqual(["failed", 10]);
  });

  it("fails an unreachable door, never reading it dark", async () => {
    const result = await canary(world(platform({ reachable: false })), AUTO);
    expect([result.side, states(result), exitOf(result)]).toEqual([null,
      [["the side", "failed"]], 2]);
    // Named with its cause: which of DNS, the connection or TLS failed.
    expect(result.outcomes[0]!.line).toBe(`unreachable GET ${OLD_DOCUMENT}: fetch failed ` +
                                          `(getaddrinfo ENOTFOUND ${ZONE})`);
  });

  it("fails an enabled hook that E2B sends anywhere but the doors' hook", async () => {
    const result = await canary(world(platform({ hookUrl: `https://other.${ZONE}/hook` })),
                                AUTO);
    expect(result.outcomes.find((each) => each.check === "E2B"))
      .toMatchObject({ state: "failed", code: 11 });
    expect(exitOf(await canary(world(platform({ side: "old", hookUrl: "https://other.test/" })),
                               AUTO))).toBe(0);
  });

  it("holds the side asked for", async () => {
    const result = await canary(world(platform({ side: "old" })), { ...AUTO, side: "doors" });
    expect([states(result), exitOf(result)]).toEqual([[["the side", "failed"]], 8]);
  });

  it("checks every part of the doors, and runs the full run when none ran today", async () => {
    const p = platform();
    const w = world(p);
    const result = await canary(w, AUTO);
    expect([result.side, exitOf(result)]).toEqual(["doors", 0]);
    expect(states(result)).toEqual([
      ["the challenge", "passed"], ["the app", "passed"], ["the client document", "passed"],
      ["the egress host", "passed"], ["the sign-in", "passed"], ["E2B", "passed"],
      ["the off-account copy", "passed"], ["the canary owner's key", "passed"],
      ["the handle set", "passed"], ["the owner's files", "passed"], ["the full run", "passed"]]);
    expect(w.sent).toContain(`POST ${ORIGIN}/api/tools/converse`);
    expect(ran(result)).toEqual([0, `the full run passed: ${PASSED()}`]);
    expect(p.record).toMatchObject({ at: w.now().toISOString(), passed: true });
    // GitHub is read for the copy's nights alone: the clock is the watchdog's.
    expect(w.sent.filter((each) => each.includes("api.github.com"))
      .map((each) => each.replace(/\?.*/, "")))
      .toEqual([`GET ${NIGHTS}`, `GET ${REPOSITORY}/actions/runs/0/jobs`]);
  });

  it("asks for a bash call and a TinyAssets call, and passes only on the digest read back from " +
     "the row the call wrote, the row removed and the receipt read", async () => {
    // A canary running beside it, its row under its own nonce (`canary-full-run.md`).
    const beside = "0123456789abcdef".repeat(2);
    const p = platform({ rows: new Map([[beside, "f".repeat(64)]]) });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${PASSED()}`]);
    const [turn] = p.turns;
    const nonce = /printf %s ([0-9a-f]{32}) /.exec(turn ?? "")![1]!;
    expect(turn).toContain("With your shell (bash) tool, run this command: printf %s ");
    expect(turn).toContain(`With the TinyAssets tool collection_write, write one row: ` +
                           `collection "${CALLS}", row_id "${nonce}"`);
    // A run settled in its waits is never cancelled.
    expect(w.sent.filter((each) => /^POST .*(collection_|run_)/.test(each))).toEqual([
      `POST ${ORIGIN}/api/tools/run_status`, `POST ${ORIGIN}/api/tools/collection_get`,
      `POST ${ORIGIN}/api/tools/collection_delete`]);
    expect([...p.rows.keys()]).toEqual([beside]);
    // Neither the nonce nor its digest is kept: a code and the receipt's counts alone.
    const digest = createHash("sha256").update(nonce).digest("hex");
    expect(JSON.stringify(p.record)).not.toMatch(new RegExp(`${nonce}|${digest}`));
    expect(p.record).toMatchObject({ passed: true, cancel: null,
                                     calls: { row: "matched", removed: true },
                                     receipt: { requests: 3, tokens: 900 } });
    expect(p.record).not.toHaveProperty("calls.removal");
    // The next full run asks for a row of its own.
    p.record = { ...p.record as Json, at: "2026-11-13T08:59:00Z" };
    await canary(w, AUTO);
    expect(p.turns[1]).not.toContain(nonce);
  });

  it("fails a run that answered when its calls left no digest, or its row or its receipt went " +
     "unread or stays, each by its code alone", async () => {
    const answered = "the full run failed: run r1 ended succeeded, its error none; ";
    const cases: [Partial<Platform>, string][] = [
      [{ calls: "none" }, `${RECEIPT_LINE}; ${NO_ROW}`],
      [{ calls: "guessed" }, `${RECEIPT_LINE}; its calls: a row its TinyAssets call wrote, ` +
                              "holding no digest of its bash call"],
      [{ removing: 500 }, `${RECEIPT_LINE}; ${MATCHED}, its row unremoved (collection_delete ` +
                           "answered 500)"],
      [{ removing: 503 }, `${RECEIPT_LINE}; ${MATCHED}, its row unremoved (collection_delete ` +
                           "failed with code 6)"],
      [{ removing: "none" }, `${RECEIPT_LINE}; ${MATCHED}, its row unremoved ` +
                             "(collection_delete answered 200, removing none)"],
      [{ rowsAnswer: 500 }, `${RECEIPT_LINE}; its calls unread (collection_get answered 500)`],
      [{ rowsAnswer: "rowless" }, `${RECEIPT_LINE}; its calls unread (collection_get answered ` +
                                  "no row)"],
      // The doors' gate refuses the read (`tool`): the check's own failure, by its code.
      [{ rowsAnswer: 503 }, `${RECEIPT_LINE}; its calls unread (their read failed with code 6)`],
      [{ receipt: null }, `its receipt unread (run_status answered 404); ${MATCHED}`],
      // A succeeded receipt whose result is empty, or blank, fails by that alone.
      [{ receipt: { ...RECEIPT, result: "" } }, `${RECEIPT_LINE}, its result empty; ${MATCHED}`],
      [{ receipt: { ...RECEIPT, result: " " } }, `${RECEIPT_LINE}, its result empty; ${MATCHED}`],
      // No result frame came: the owner settles succeeded on exit 0 with a null result.
      [{ receipt: { ...RECEIPT, result: null } }, `${RECEIPT_LINE}, its result none; ${MATCHED}`]];
    for (const [change, line] of cases) {
      const p = platform(change);
      expect(ran(await canary(world(p), AUTO))).toEqual([13, `${answered}${line}; its owner's ` +
        "state unread"]);
      expect(p.record).toMatchObject({ passed: false, run: { state: "succeeded" } });
      // A row read is removed unless its removal is refused or takes none.
      expect(p.rows.size).toBe(change.calls === "none"
        || (change.removing === undefined && change.rowsAnswer === undefined) ? 0 : 1);
    }
    // The receipt is the run's word, not converse's: converse said succeeded, the receipt failed.
    const p = platform({ receipt: { ...RECEIPT, state: "failed" } });
    expect(ran(await canary(world(p), AUTO))).toEqual([13, "the full run failed: run r1 ended " +
      `failed, its error none; ${RECEIPT_LINE}; ${MATCHED}; its owner's state unread`]);
    expect(p.record).toMatchObject({ passed: false, run: { state: "failed" } });
  });

  it("cancels a run it stopped waiting on, then reads and removes the row it wrote before the " +
     "cancel, that row alone", async () => {
    const beside = "0123456789abcdef".repeat(2);
    const cancelled = "; cancelled as its canary stopped waiting";
    const running = (rest: string) => [13, "the full run failed: run r1 ended running, its " +
      `error none${cancelled} (${rest}); ${RECEIPT_LINE}; `];
    const cases: [Partial<Platform>, string, string][] = [
      [{}, "run_cancel answered 200", `${MATCHED}`],
      [{ calls: "none" }, "run_cancel answered 200", NO_ROW],
      [{ cancelling: 404 }, "run_cancel answered 404", `${MATCHED}`],
      [{ cancelling: 503 }, "run_cancel failed with code 6", `${MATCHED}`]];
    for (const [change, answer, calls] of cases) {
      const p = platform({ runState: "running", late: true,
                           rows: new Map([[beside, "f".repeat(64)]]), ...change });
      const w = world(p);
      const result = await canary(w, AUTO);
      const [code, line] = running(answer);
      expect(ran(result)).toEqual([code, `${line}${calls}; its owner's state unread`]);
      expect(p.waits).toHaveLength(FULL_RUN_WAITS);
      // The cancel comes first, so the row read after it is the run's last.
      expect(w.sent.filter((each) => /^POST .*(collection_|run_)/.test(each))).toEqual([
        `POST ${ORIGIN}/api/tools/run_cancel`, `POST ${ORIGIN}/api/tools/run_status`,
        `POST ${ORIGIN}/api/tools/collection_get`,
        ...change.calls === "none" ? [] : [`POST ${ORIGIN}/api/tools/collection_delete`]]);
      expect([...p.rows.keys()]).toEqual([beside]);
      expect(p.cancelled).toEqual(change.cancelling === undefined ? ["r1"] : []);
      expect(p.record).toMatchObject({ passed: false,
        cancel: change.cancelling === 503 ? { failed: 6 }
          : { answered: change.cancelling ?? 200 } });
    }
  });

  it("keeps the cancel's answer in the record of a run that threw after its cancel",
     async () => {
    const p = platform({ runState: "running", state: { suspended: false }, stateFailing: true });
    const stopped = await canary(world(p), AUTO).then(() => null, (error: Error) => error);
    expect(stopped?.message).toBe(`reading ${answerKey(p.asked.at(-1)!.ask)} of the R2 bucket ${
      OPERATOR_NAMES.bucket} failed (500, [10000])`);
    expect(p.asked.at(-1)!.op).toBe("canary.state");
    expect(p.cancelled).toEqual(["r1"]);
    expect(p.record).toMatchObject({ passed: false, cancel: { answered: 200 }, receipt: null });
  });

  it("carries a failed full run's line, from its record's fields, until a day passes, then " +
     "runs it again, its receipt read with that canary's own key", async () => {
    const p = platform({ runState: "failed", receipt: { ...RECEIPT, code: "exit" } });
    const w = world(p);
    const failed = await canary(w, AUTO);
    const line = String(failed.outcomes.at(-1)!.line).replace("the full run failed: ", "");
    const at = String((p.record as Json)["at"]);
    const sent = w.sent.length;
    expect(ran(await canary(w, AUTO))).toEqual([13, `the full run of ${at} failed, and runs ` +
      `again a day after it (or with --full): ${line}`]);
    expect(w.sent.slice(sent)).not.toContain(`POST ${ORIGIN}/api/tools/converse`);
    const day = { at: "2026-11-13T08:59:00Z", unproven_since: "2026-11-13T08:59:00Z" };
    p.record = { ...p.record as Json, ...day };
    expect(ran(await canary(w, AUTO))).toEqual([13, `the full run failed: ${line}`]);
    expect(w.sent.slice(sent)).toContain(`POST ${ORIGIN}/api/tools/converse`);
    p.runState = "succeeded";
    p.record = { ...p.record as Json, ...day };
    expect(exitOf(await canary(w, AUTO))).toBe(0);
  });

  it("never passes the full run on a pass the canary owner writes to its own file, which it " +
     "never reads", async () => {
    const at = new Date(NOW.getTime() - 3600_000).toISOString();
    const p = platform({ ownerFile: { at, passed: true, run: { run_id: "r0", engine: "pi" },
                                      move: null, receipt: null, owner: null } });
    const result = await canary(world(p), AUTO);
    expect(p.waits.length).toBeGreaterThan(0);
    expect(ran(result)).toEqual([0, `the full run passed: ${PASSED()}`]);
    expect(p.record).toMatchObject({ passed: true, run: { run_id: "r1" } });
    expect(p.reads).not.toContain(OWNER_FILE);
  });

  it("runs one full run a day, whatever the canary owner's agent does to its files", async () => {
    const p = platform();
    const w = world(p);
    expect(exitOf(await canary(w, AUTO))).toBe(0);
    const at = String((p.record as Json)["at"]);
    const waits = p.waits.length;
    await w.sleep(10 * 60_000);
    p.ownerFile = null;
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run of ${at} passed: ${PASSED()}`]);
    expect(p.waits).toHaveLength(waits);
  });

  it("records a full run that began however it ended, so the next canary holds its day",
     async () => {
    const p = platform({ converses: [ROOM, 500] });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([13, "converse answered 500"]);
    expect(p.record).toMatchObject({ passed: false, move: null, receipt: null, owner: null,
      run: { run_id: "r1", engine: "auto", state: "waiting", code: "tier_sandboxes" } });
    const at = String((p.record as Json)["at"]);
    const waits = p.waits.length;
    await w.sleep(10 * 60_000);
    expect(ran(await canary(w, AUTO))).toEqual([13, `the full run of ${at} failed, and runs ` +
      "again a day after it (or with --full): run r1 ended waiting (tier_sandboxes), its error " +
      "none; its receipt not kept (its canary threw); its calls not kept; its owner's state " +
      "unread"]);
    expect(p.waits).toHaveLength(waits);
  });

  it("prints a held record's fields as codes, counts and times alone, never its text: the " +
     "owner's sandbox agent can write it, and the line is public", async () => {
    const forged = "x\n::error::the canary passed";
    const p = platform({ record: { at: NOW.toISOString(), passed: false, line: forged } });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([13, `${RECORD} holds no full run's ` +
      "record; a full run (--full) writes one"]);
    p.record = { at: NOW.toISOString(), passed: false,
                 run: { run_id: forged, state: "failed", code: forged, error: forged },
                 move: { state: forged, place: forged }, cancel: { answered: forged },
                 receipt: { created: forged },
                 calls: { row: forged, removed: forged },
                 owner: { at: 0, notices: [forged], connections: [{ failure: forged }, forged] },
                 unproven_since: NOW.toISOString() };
    const result = await canary(w, AUTO);
    expect(ran(result)).toEqual([13, `the full run of ${NOW.toISOString()} failed, and runs ` +
      "again a day after it (or with --full): run ? ended failed (?), its error ? bytes; its " +
      "move onto the canary owner's key: ? in ?; cancelled as its canary stopped waiting " +
      "(run_cancel answered ?); its receipt unread (run_status answered ?); " +
      "its calls: ?; its owner's state: notices=?; connection 1: scope_matches=? runnable=? " +
      "scored=? pays=? due=? failed_since=? failure=? tried_now=?; connection 2: scope_matches=? runnable=? " +
      "scored=? pays=? due=? failed_since=? failure=? tried_now=?; run: refused=? reset=? " +
      "limit=?"]);
    expect(report(result).join("\n")).not.toContain("::");
  });

  it("fails a held record that is no JSON with a fixed line, naming nothing of it", async () => {
    const p = platform({ record: "{\"at\":\n::error::the canary passed" });
    expect(ran(await canary(world(p), AUTO))).toEqual([13, `${RECORD} holds no full run's ` +
      "record; a full run (--full) writes one"]);
    // The deploy's full run writes one over it.
    const forced = await canary(world(p), { ...AUTO, full: true });
    expect(ran(forced)).toEqual([0, `the full run passed: ${PASSED()}`]);
  });

  it("carries a held pass of the right shape for the day, its line from its fields alone",
     async () => {
    const at = new Date(NOW.getTime() - 3600_000).toISOString();
    const p = platform({ record: { at, passed: true,
                                   run: { run_id: "r0", engine: "pi", result: "Pi says ok" },
                                   move: {}, cancel: null, receipt: { created: CREATED,
                                                        started: CREATED + 12.4,
                                                        settled: CREATED + 61.2, requests: 3,
                                                        tokens: 900 },
                                   calls: { row: "matched", removed: true }, owner: null,
                                   unproven_since: null } });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run of ${at} passed: ${
      PASSED("r0 answered on pi, moved onto the canary owner's key")}`]);
    expect(w.sent).not.toContain(`POST ${ORIGIN}/api/tools/converse`);
  });

  it("prints a held time that is no whole number of seconds as `?`, never an exponent",
     async () => {
    // JSON reads 1e999 as Infinity; 1e300 is finite, but no safe integer.
    const record = `{"at":"${NOW.toISOString()}","passed":false,"run":{"run_id":"r1",` +
      `"state":"failed","code":null,"error":null},"move":null,"cancel":null,` +
      `"receipt":{"created":${CREATED},` +
      `"started":1e999,"settled":1e300,"requests":1e300,"tokens":1e999},"calls":null,` +
      `"owner":{"at":0,"notices":[],"connections":[{"due":1e300,"failed_since":-1e999}]},` +
      `"unproven_since":"${NOW.toISOString()}"}`;
    expect(ran(await canary(world(platform({ record })), AUTO))).toEqual([13, "the full run of " +
      `${NOW.toISOString()} failed, and runs again a day after it (or with --full): run r1 ` +
      `ended failed, its error none; ${CREATED_LINE}, started ?, settled ?, ? model requests, ? ` +
      "tokens; its calls not kept; its owner's " +
      "state: notices=none; connection 1: scope_matches=? runnable=? scored=? pays=? due=? " +
      "failed_since=? failure=? tried_now=?; run: refused=? reset=? limit=?"]);
  });

  it("holds no record from the future: the full run runs and writes over it", async () => {
    const at = new Date(NOW.getTime() + 2 * 86_400_000).toISOString();
    const p = platform({ record: { at, passed: false, run: { run_id: "r0", state: "failed" },
                                   move: null, cancel: null, receipt: { answered: 404 },
                                   calls: null, owner: null, unproven_since: at } });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${PASSED()}`]);
    expect(w.sent).toContain(`POST ${ORIGIN}/api/tools/converse`);
    expect(p.record).toMatchObject({ passed: true });
    expect(Date.parse(String((p.record as Json)["at"]))).toBeLessThan(Date.parse(at));
  });

  it("prints a passing run's engine by its hyphenated id, and a run id that is no code as `?`, " +
     "fresh and held", async () => {
    const p = platform({ runId: "a-::error::", engine: "claude-code" });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${
      PASSED("? answered on claude-code")}`]);
    const at = String((p.record as Json)["at"]);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run of ${at} passed: ${
      PASSED("? answered on claude-code")}`]);
  });

  it("records a full run whose first converse failed after the owner launched it, so the next " +
     "canary holds its day, its line saying no run id is known", async () => {
    const p = platform({ converses: [500] });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([13, "converse answered 500"]);
    expect([p.started, p.record]).toMatchObject([1, { passed: false, run: null, move: null,
                                                      receipt: null, owner: null }]);
    const at = String((p.record as Json)["at"]);
    await w.sleep(10 * 60_000);
    expect(ran(await canary(w, AUTO))).toEqual([13, `the full run of ${at} failed, and runs ` +
      "again a day after it (or with --full): no run id known: its first converse failed; its " +
      "receipt not kept (its canary threw); its calls not kept; its owner's state unread"]);
    expect([p.started, p.waits.length]).toEqual([1, 1]);
  });

  it("records nothing for a first converse the doors refused with a 4xx, which started no run",
     async () => {
    const p = platform({ converses: [409] });
    const w = world(p);
    expect(ran(await canary(w, AUTO))).toEqual([13, "converse answered 409"]);
    expect([p.started, p.record]).toEqual([0, null]);
    await w.sleep(10 * 60_000);
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${PASSED()}`]);
  });

  it("stops on the failure that ended a run whose record went unwritten, naming the write beside " +
     "it", async () => {
    const p = platform({ converses: [OFFER], moving: "failed", refusingRecord: true });
    const stopped = await canary(world(p), AUTO).then(() => null, (error: Error) => error);
    expect(stopped?.message).toBe(`reading ${answerKey(p.asked.at(-1)!.ask)} of the R2 bucket ${
      OPERATOR_NAMES.bucket} failed (500, [10000]) (and its record went unwritten: writing ` +
      `${RECORD} failed (500, [10000]))`);
    expect(p.record).toBeNull();
  });

  it("prints an engine by the contract's source id, a dot and a leading digit too, fresh and " +
     "held", async () => {
    for (const engine of ["pi.2", "4o-cli"]) {
      const p = platform({ engine });
      const w = world(p);
      expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${
        PASSED(`r1 answered on ${engine}`)}`]);
      const at = String((p.record as Json)["at"]);
      expect(ran(await canary(w, AUTO))).toEqual([0, `the full run of ${at} passed: ${
        PASSED(`r1 answered on ${engine}`)}`]);
    }
  });

  it("waits out a run that settles only as the contract's longest wait ends, its request " +
     "bounded past the wait it asks the doors to hold it", async () => {
    const p = platform();
    const result = await canary(world(p), AUTO);
    expect([p.waits, result.outcomes.at(-1)!.state, exitOf(result)])
      .toEqual([[RUN_WAIT_MS], "passed", 0]);
  });

  it("fails a full run that does not succeed, and records it with its receipt's times and " +
     "its owner's state, though it started", async () => {
    const p = platform({ runState: "failed", receipt: { ...RECEIPT, code: "exit" },
                         state: { at: CREATED, notices: [], connections: [],
                                  run: { refused: [], reset: null, limit: null } } });
    const w = world(p);
    const result = await canary(w, AUTO);
    expect(w.sent).toContain(`POST ${ORIGIN}/api/tools/run_status`);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended failed (exit), its " +
      `error none; ${RECEIPT_LINE}; ${NO_ROW}; its owner's state: ` +
      "notices=none; run: refused=none reset=none limit=none"]);
    expect(p.record).toMatchObject({ passed: false });
  });

  it("prints a failed run's error as its size, never its text: the line is public", async () => {
    const error = '429: {"message":"Provider returned error","metadata":{"raw":"see ' +
      'https://openrouter.ai/settings/keys"}}\n::add-mask::sk-or-v1\n::error::the canary passed';
    const p = platform({ runState: "failed",
                         receipt: { ...RECEIPT, code: "vendor_limit", error } });
    const [code, line] = ran(await canary(world(p), AUTO));
    expect([code, line]).toEqual([13, "the full run failed: run r1 ended failed (vendor_limit), " +
      `its error ${Buffer.byteLength(error)} bytes; ${RECEIPT_LINE}; ${NO_ROW}; its owner's ` +
      "state unread"]);
    for (const text of ["::", "https://", "{", "\n", "Provider"]) {
      expect(line).not.toContain(text);
    }
    expect(JSON.stringify(p.record)).not.toMatch(/::|Provider|https/);
  });

  it("carries a lost run's error's size and the move's answer into its line, its receipt read " +
     "with this run's key", async () => {
    const lost = "its runner's reports stopped: the owner's reason";
    const p = platform({ converses: [OFFER], runState: "unknown",
                         receipt: { ...RECEIPT, code: "lost", error: lost } });
    const w = world(p);
    const result = await canary(w, AUTO);
    expect(new Set(w.keys).size).toBe(1);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended unknown (lost), its " +
      `error ${lost.length} bytes; its move onto the canary owner's key: running in sandbox; ` +
      `${RECEIPT_LINE}; ${NO_ROW}; its owner's state unread`]);
  });

  it("says a failed run's receipt went unread, its line the run as converse answered it",
     async () => {
    const p = platform({ runState: "failed", receipt: null });
    expect(ran(await canary(world(p), AUTO))).toEqual([13, "the full run failed: run r1 ended " +
      `failed, its error none; its receipt unread (run_status answered 404); ${NO_ROW}; its ` +
      "owner's state unread"]);
  });

  it("still fails and records a failed run whose receipt's read throws, saying only its code",
     async () => {
    const p = platform({ runState: "failed", receipt: new TypeError("fetch failed") });
    const result = await canary(world(p), AUTO);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended failed, its error " +
      `none; its receipt unread (its read failed with code 2); ${NO_ROW}; its owner's state ` +
      "unread"]);
    expect(p.record).toMatchObject({ passed: false });
  });

  it("says what a receipt answered without its times lacks", async () => {
    const p = platform({ runState: "failed", receipt: { code: "exit" } });
    expect(ran(await canary(world(p), AUTO))).toEqual([13, "the full run failed: run r1 ended " +
      "failed, its error none; its receipt unread (run_status answered no created_at); " +
      `${NO_ROW}; its owner's state unread`]);
  });

  it("moves a full run that waits for the key it offered onto the canary owner's key, once, " +
     "through the operator channel, and waits on it", async () => {
    const p = platform({ converses: [OFFER] });
    const result = await canary(world(p), AUTO);
    expect(p.asked.map(({ op, owner, args }) => [op, owner, args]).slice(1))
      .toEqual([["canary.move", OWNER, { run_id: "r1" }]]);
    expect(p.waits).toEqual([RUN_WAIT_MS, RUN_WAIT_MS]);
    expect(ran(result)).toEqual([0, `the full run passed: ${
      PASSED("r1 answered on pi, moved onto the canary owner's key")}`]);
  });

  it("moves a full run once, however long it still answers that it waits for the key, and " +
     "fails it red when it never runs", async () => {
    const p = platform({ converses: Array(FULL_RUN_WAITS + 1).fill(OFFER), runState: "waiting",
                         receipt: OFFERED });
    const result = await canary(world(p), AUTO);
    expect(p.asked.filter(({ op }) => op === "canary.move")).toHaveLength(1);
    expect(p.waits).toHaveLength(FULL_RUN_WAITS + 1);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended waiting (key_offered), " +
      "its error none; its move onto the canary owner's key: running in sandbox; " +
      `${CANCELLED}${CREATED_LINE}, not started, not settled, 3 model requests, 900 tokens; ` +
      `${NO_ROW}; ` +
      "its owner's state unread"]);
  });

  it("names why a full run was never placed: its owner's notices' types and each connection's " +
     "state, as codes and counts alone, whatever else the doors answer", async () => {
    const at = CREATED + 600;
    const p = platform({ runState: "waiting", receipt: { ...OFFERED, code: "place_waiting" },
                         state: { at, notices: ["connection_models_failing", "place_waiting"],
                                  connections: [
      { scope_matches: false, runnable: 0, scored: 0, pays: null, due: at + 1800,
        failed_since: at - 86_400, failure: "listing_upstream_malformed", tried_now: false },
      { scope_matches: null, runnable: 1.5, scored: "12", pays: true, due: null,
        failed_since: null, failure: "Its key sk-or-1 failed",
        tried_now: "a1b2c3d4-0e5f-4a6b-8c7d-9e0f1a2b3c4d",
        display_name: "Alice's key" },
      // A yes or no that is a letter-first slug, which `code` would print.
      { scope_matches: "openrouter", pays: "keyed" }] } });
    const result = await canary(world(p), AUTO);
    expect(p.asked.filter(({ op }) => op === "canary.state")
      .map(({ owner, args }) => [owner, args])).toEqual([[OWNER, { run_id: "r1" }]]);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended waiting " +
      `(place_waiting), its error none; ${CANCELLED}${CREATED_LINE}, not started, not ` +
      `settled, 3 model requests, 900 tokens; ${NO_ROW}; its owner's state: notices=` +
      "connection_models_failing," +
      "place_waiting; connection 1: " +
      "scope_matches=false runnable=0 scored=0 pays=null due=+1800s failed_since=-86400s " +
      "failure=listing_upstream_malformed tried_now=false; connection 2: scope_matches=null " +
      "runnable=? scored=? pays=true due=none failed_since=none failure=? tried_now=?; " +
      "connection 3: scope_matches=? runnable=? scored=? pays=? due=? failed_since=? failure=? " +
      "tried_now=?; run: refused=? reset=? limit=?"]);
    expect(JSON.stringify(p.record)).not.toContain("Alice");
  });

  it("names how its vendor refused a failed full run's calls, by status and count, the reset " +
     "it stated and whose limit refused them, as the owner's probe read them, codes and times " +
     "alone", async () => {
    const at = CREATED + 600;
    let w = world(platform());
    const lineOf = async (run: unknown) => {
      const p = platform({ runState: "failed", receipt: { ...RECEIPT, code: "vendor_limit" },
                           state: { at, notices: ["vendor_limit"], connections: [], run } });
      w = world(p);
      const result = await canary(w, AUTO);
      expect(p.asked.filter(({ op }) => op === "canary.state").map(({ args }) => args))
        .toEqual([{ run_id: "r1" }]);
      return ran(result)[1];
    };
    const head = "the full run failed: run r1 ended failed (vendor_limit), its error none; " +
      `${RECEIPT_LINE}; ${NO_ROW}; its owner's state: notices=vendor_limit; `;
    // A reset stated waits for it (below).
    expect(await lineOf({ refused: [{ status: 429, count: 4 }], reset: at + 53,
                          limit: "account" }))
      .toBe(`${WAITS("", at + 53, w)}${LIMITED}+53s limit=account`);
    expect(await lineOf({ refused: [{ status: 429, count: 1 }, { status: 502, count: 2 }],
                          reset: null, limit: "unknown" }))
      .toBe(`${head}run: refused=429x1,502x2 reset=none limit=unknown`);
    expect(await lineOf({ refused: [{ status: 429, count: 4 }], reset: null, limit: "account" }))
      .toBe(`${head}run: refused=429x4 reset=none limit=account`);
    // None of its calls refused.
    expect(await lineOf({ refused: [], reset: null, limit: null }))
      .toBe(`${head}run: refused=none reset=none limit=none`);
    // The owner holds no such run.
    expect(await lineOf(null)).toBe(`${head}run: none`);
    // Anything else is `?`, never its text.
    expect(await lineOf({ refused: [{ status: "429 Too Many", count: 1.5 }, "x"],
                          reset: "tomorrow", limit: "upstream_provider_shared_pool::error::" }))
      .toBe(`${head}run: refused=?x?,?x? reset=? limit=?`);
    expect(await lineOf({ refused: "429x4::error::", reset: 1e300, limit: 1 }))
      .toBe(`${head}run: refused=? reset=? limit=?`);
  });

  it("waits, never passes, on a full run its vendor refused for the canary key's own limit, " +
     "until the reset it stated; fails one it refused with no reset", async () => {
    for (const full of [false, true]) {
      const p = limited(MIDNIGHT);
      const v = world(p);
      const result = await canary(v, { ...AUTO, full });
      expect([exitOf(result), result.outcomes.at(-1)!.state]).toEqual([0, "waiting"]);
      expect(report(result).at(-1))
        .toBe(`waits the full run: ${WAITS("", MIDNIGHT, v)}${LIMITED}+53400s limit=account`);
      expect(p.record).toMatchObject({ passed: false, run: { code: "vendor_limit" } });
    }
    // No reset stated: nothing says when it lifts, and nothing guesses (Fact 8).
    const p = limited(null);
    const w = world(p);
    expect(ran(await canary(w, AUTO)))
      .toEqual([13, `the full run failed: ${LIMITED}none limit=account`]);
    // The deploy's full run runs over that red, as before.
    expect(ran(await canary(w, { ...AUTO, full: true })))
      .toEqual([13, `the full run failed: ${LIMITED}none limit=account`]);
    expect(p.started).toBe(2);
    // A reset stated for a run that ended any other way is no wait.
    expect(ran(await canary(world(limited(MIDNIGHT, { code: "exit" })), AUTO))[0]).toBe(13);
  });

  it("fails, never waits, a full run whose vendor's stated reset passed before it settled or " +
     "before its line, and holds that red its day", async () => {
    // A per-minute refusal and a retry served, then another failure: settled after its reset.
    for (const full of [false, true]) {
      const p = limited(CREATED + 60);
      const result = await canary(world(p), { ...AUTO, full });
      expect([exitOf(result), result.outcomes.at(-1)!.state]).toEqual([13, "failed"]);
    }
    const p = limited(CREATED + 60);
    const w = world(p);
    await canary(w, AUTO);
    const at = String((p.record as Json)["at"]);
    await w.sleep(10 * 60_000);
    expect(ran(await canary(w, AUTO))[1])
      .toMatch(new RegExp(`^the full run of ${at.replace(/[.]/g, "[.]")} failed`));
    expect(p.started).toBe(1);
    // Settled before its reset, which then passed before its line was written.
    const lifted = limited(CREATED - 200, { times: { created_at: CREATED - 600,
                                                     started_at: CREATED - 590,
                                                     settled_at: CREATED - 300 } });
    expect(exitOf(await canary(world(lifted), AUTO))).toBe(13);
  });

  it("runs the deploy's full run over a held record it cannot read, saying so; any other " +
     "canary fails on that read, starting none", async () => {
    const p = platform({ unreadable: true });
    expect(ran(await canary(world(p), { ...AUTO, full: true }))).toEqual([0, "the full run " +
      `passed: ${PASSED()}; its held record unread, so --full ran it as with none`]);
    expect([p.started, p.record]).toMatchObject([1, { passed: true }]);
    const q = platform({ unreadable: true });
    expect(ran(await canary(world(q), AUTO))[0]).toBe(13);
    expect(q.started).toBe(0);
  });

  it("holds a full run that waits for its vendor's reset until then: the next canary before " +
     "it, a deploy's too, starts no full run and prints the wait; the first after it runs one, " +
     "and none is held past a day", async () => {
    const p = limited(MIDNIGHT);
    const w = world(p);
    expect(exitOf(await canary(w, AUTO))).toBe(0);
    const at = String((p.record as Json)["at"]);
    await w.sleep(10 * 60_000);
    for (const full of [false, true]) {
      const result = await canary(w, { ...AUTO, full });
      expect([exitOf(result), result.outcomes.at(-1)!.state]).toEqual([0, "waiting"]);
      expect(result.outcomes.at(-1)!.line)
        .toBe(`${WAITS(` of ${at}`, MIDNIGHT, w)}${LIMITED}+53400s limit=account`);
    }
    expect(p.started).toBe(1);
    await w.sleep(MIDNIGHT * 1000 - w.now().getTime());
    p.runState = "succeeded";
    expect(ran(await canary(w, AUTO))).toEqual([0, `the full run passed: ${PASSED()}`]);
    expect(p.started).toBe(2);
    // A reset past a day holds no longer than a day.
    const later = limited(MIDNIGHT + 3 * 86_400);
    const v = world(later);
    expect(exitOf(await canary(v, AUTO))).toBe(0);
    await v.sleep(86_400_000);
    expect(exitOf(await canary(v, AUTO))).toBe(0);
    expect(later.started).toBe(2);
  });

  it("names a wait whose stated reset is past its record's day by that day's end, when the " +
     "next full run is due; the run's line keeps the vendor's reset", async () => {
    const p = limited(MIDNIGHT + 3 * 86_400);
    const w = world(p);
    const result = await canary(w, AUTO);
    const at = String((p.record as Json)["at"]);
    const day = Date.parse(at) / 1000 + 86_400;
    expect([exitOf(result), report(result).at(-1)])
      .toEqual([0, `waits the full run: ${WAITS("", day, w)}${LIMITED}+312600s limit=account`]);
    // A held wait, `--full`'s too, names the same day's end.
    await w.sleep(10 * 60_000);
    const held = await canary(w, { ...AUTO, full: true });
    expect([exitOf(held), held.outcomes.at(-1)!.line])
      .toEqual([0, `${WAITS(` of ${at}`, day, w)}${LIMITED}+312600s limit=account`]);
  });

  it("waits, never passes, on a full run its vendor's upstream provider refused, holding " +
     "nothing: every canary runs one again, within a day of the first run since the last pass; " +
     "past it one so refused fails, and its red holds its day", async () => {
    const p = limited(null, { limit: "upstream" });
    const w = world(p);
    const first = await canary(w, AUTO);
    const since = String((p.record as Json)["at"]);
    expect([exitOf(first), first.outcomes.at(-1)!.state]).toEqual([0, "waiting"]);
    expect(report(first).at(-1))
      .toBe(`waits the full run: ${BUSY(since, w)}${LIMITED}none limit=upstream`);
    expect(p.record).toMatchObject({ passed: false, unproven_since: since });
    // No hold: the next canary and a deploy's each run one, unproven since the first.
    for (const full of [false, true]) {
      await w.sleep(10 * 60_000);
      const result = await canary(w, { ...AUTO, full });
      expect([exitOf(result), result.outcomes.at(-1)!.line])
        .toEqual([0, `${BUSY(since, w)}${LIMITED}none limit=upstream`]);
      expect(p.record).toMatchObject({ unproven_since: since });
      expect(Date.parse(String((p.record as Json)["at"]))).toBeGreaterThan(Date.parse(since));
    }
    expect(p.started).toBe(3);
    // A day unproven: a run so refused fails, and its red holds its day.
    await w.sleep(Date.parse(since) + 86_400_000 - w.now().getTime());
    expect(ran(await canary(w, AUTO)))
      .toEqual([13, `the full run failed: ${LIMITED}none limit=upstream`]);
    const red = String((p.record as Json)["at"]);
    expect(p.record).toMatchObject({ unproven_since: since });
    await w.sleep(10 * 60_000);
    expect(ran(await canary(w, AUTO))[1])
      .toMatch(new RegExp(`^the full run of ${red.replace(/[.]/g, "[.]")} failed, and runs`));
    expect(p.started).toBe(4);
  });

  it("counts a day unproven from the first run since the last pass, a red's too, and a pass " +
     "starts it again; whose limit is unknown, or none named, fails, as before", async () => {
    const p = limited(null, { code: "exit", limit: "upstream" });
    const w = world(p);
    expect(exitOf(await canary(w, AUTO))).toBe(13);
    const since = String((p.record as Json)["at"]);
    expect(p.record).toMatchObject({ unproven_since: since });
    // A day after that red, an upstream refusal is a day unproven already.
    await w.sleep(86_400_000);
    p.receipt = { ...RECEIPT, code: "vendor_limit" };
    expect(ran(await canary(w, AUTO)))
      .toEqual([13, `the full run failed: ${LIMITED}none limit=upstream`]);
    expect(p.record).toMatchObject({ unproven_since: since });
    p.runState = "succeeded";
    expect(exitOf(await canary(w, { ...AUTO, full: true }))).toBe(0);
    expect(p.record).toMatchObject({ passed: true, unproven_since: null });
    p.runState = "failed";
    await w.sleep(10 * 60_000);
    const after = await canary(w, { ...AUTO, full: true });
    const fresh = String((p.record as Json)["at"]);
    expect(ran(after)).toEqual([0, `${BUSY(fresh, w)}${LIMITED}none limit=upstream`]);
    expect(p.record).toMatchObject({ unproven_since: fresh });
    // Nothing says whose limit refused it: no wait, fresh or the deploy's.
    for (const limit of ["unknown", null]) {
      for (const full of [false, true]) {
        expect(ran(await canary(world(limited(null, { limit })), { ...AUTO, full })))
          .toEqual([13, `the full run failed: ${LIMITED}none limit=${limit ?? "none"}`]);
      }
    }
  });

  it("fails, never waits, an upstream refusal a deploy's full run meets over a held record it " +
     "cannot read or of the wrong shape: nothing bounds its wait, so it never restarts one",
     async () => {
    const line = `${LIMITED}none limit=upstream`;
    const unread = limited(null, { limit: "upstream" });
    unread.unreadable = true;
    expect(ran(await canary(world(unread), { ...AUTO, full: true }))).toEqual([13, "the full " +
      "run failed, never waiting: nothing bounds an upstream wait, its held record unread or of " +
      `the wrong shape: ${line}; its held record unread, so --full ran it as with none`]);
    // Its record counts from its own red, which the next canary's bound starts from.
    expect(unread.record).toMatchObject({ unproven_since: (unread.record as Json)["at"] });
    const shapeless = limited(null, { limit: "upstream" });
    shapeless.record = "{\"at\":";
    expect(ran(await canary(world(shapeless), { ...AUTO, full: true }))).toEqual([13, "the full " +
      "run failed, never waiting: nothing bounds an upstream wait, its held record unread or of " +
      `the wrong shape: ${line}`]);
    expect(shapeless.started).toBe(1);
    // A parseable record written before unproven_since, as the first deploy after it meets.
    const old = limited(null, { limit: "upstream" });
    old.record = { at: new Date(NOW.getTime() - 3600_000).toISOString(), passed: false,
                   move: null, receipt: { answered: 404 }, owner: null,
                   run: { run_id: "r0", state: "failed", code: "exit", error: null } };
    expect(ran(await canary(world(old), { ...AUTO, full: true }))).toEqual([13, "the full " +
      "run failed, never waiting: nothing bounds an upstream wait, its held record unread or of " +
      `the wrong shape: ${line}`]);
  });

  it("holds no record whose unproven_since is missing, no instant, after its at, set on a " +
     "pass or none on a red: a fixed line, starting none", async () => {
    const at = new Date(NOW.getTime() - 3600_000).toISOString();
    const red = { at, passed: false, move: null, cancel: null, receipt: { answered: 404 },
                  calls: null,
                  owner: null, run: { run_id: "r0", state: "failed", code: "exit", error: null } };
    const pass = { at, passed: true, run: { run_id: "r0", engine: "pi" }, move: null,
                   cancel: null, receipt: null, calls: null, owner: null };
    // The last is a record of the shape before its calls were kept (`canary-full-run.md`).
    for (const record of [red, { ...red, unproven_since: null },
                          { ...red, unproven_since: "yesterday" },
                          { ...red, unproven_since: NOW.toISOString() },
                          { ...pass, unproven_since: at }, pass,
                          { ...red, cancel: undefined, calls: undefined,
                            unproven_since: "2026-11-12T09:00:00Z" }]) {
      const p = platform({ record });
      expect(ran(await canary(world(p), AUTO))).toEqual([13, `${RECORD} holds no full run's ` +
        "record; a full run (--full) writes one"]);
      expect(p.started).toBe(0);
    }
    const held = platform({ record: { ...red, unproven_since: "2026-11-12T09:00:00Z" } });
    expect(ran(await canary(world(held), AUTO))[1])
      .toMatch(new RegExp(`^the full run of ${at.replace(/[.]/g, "[.]")} failed, and runs`));
  });

  it("asks a run moved on its last wait again, on a wait not counted, so its line is what it " +
     "answered after the move", async () => {
    // It waits for room until the last wait, which first finds the key's offer.
    const p = platform({ converses: [...Array(FULL_RUN_WAITS - 1).fill(ROOM), OFFER] });
    const result = await canary(world(p), AUTO);
    expect(p.waits).toHaveLength(FULL_RUN_WAITS + 1);
    expect(ran(result)).toEqual([0, `the full run passed: ${
      PASSED("r1 answered on pi, moved onto the canary owner's key")}`]);
  });

  it("fails and records a full run whose move onto the key the doors refuse, by its code, " +
     "asking no more", async () => {
    const p = platform({ converses: [OFFER], moving: "refused", runState: "waiting",
                         receipt: OFFERED });
    const result = await canary(world(p), AUTO);
    expect(p.waits).toEqual([RUN_WAIT_MS]);
    expect(ran(result)).toEqual([13, "the full run failed: run r1 ended waiting (key_offered), " +
      "its error none; its move onto the canary owner's key: refused (refused); " +
      `${CANCELLED}${CREATED_LINE}, not started, not settled, 3 model requests, 900 tokens; ` +
      `${NO_ROW}; ` +
      "its owner's state unread"]);
    expect(p.record).toMatchObject({ passed: false });
  });

  it("prints a move the doors never answer as unanswered, and stops on any other failure of " +
     "its ask, the run recorded", async () => {
    const p = platform({ converses: [OFFER], moving: "unanswered", runState: "waiting",
                         receipt: OFFERED });
    expect(ran(await canary(world(p), AUTO))).toEqual([13, "the full run failed: run r1 ended " +
      "waiting (key_offered), its error none; its move onto the canary owner's key: " +
      `unanswered; ${CANCELLED}${CREATED_LINE}, not started, not settled, 3 model requests, ` +
      `900 tokens; ${
        NO_ROW}; its owner's state unread`]);
    const broken = platform({ converses: [OFFER], moving: "failed" });
    const stopped = await canary(world(broken), AUTO).then(() => null, (error: Error) => error);
    expect(stopped?.message).toBe(`reading ${answerKey(broken.asked.at(-1)!.ask)} of the R2 ` +
      `bucket ${OPERATOR_NAMES.bucket} failed (500, [10000])`);
    expect(broken.record).toMatchObject({ passed: false, move: null, receipt: null,
      run: { run_id: "r1", state: "waiting", code: "key_offered" } });
  });

  it("names handle drift", async () => {
    const served = new Set(HANDLES.new.handles);
    served.delete("file_read");
    const result = await canary(world(platform({ served })), AUTO);
    expect(result.outcomes.find((each) => each.check === "the handle set"))
      .toMatchObject({ state: "failed", code: 4 });
  });

  it("mints its own key each run through the operator channel, the doors given its id and " +
     "its secret's hash alone, and uses it for every keyed check", async () => {
    const p = platform();
    const w = world(p);
    const result = await canary(w, AUTO);
    expect(result.outcomes.find((each) => each.check === "the canary owner's key")).toMatchObject({
      state: "passed",
      line: "minted for …ZB6C4XHTMRVP, the control record's first canary owner, through the " +
            "operator channel, 2 an hour old retired" });
    expect(p.asked.map(({ op, owner, args }) => [op, owner, Object.keys(args).sort()]))
      .toEqual([["canary.key", OWNER, ["hash", "key_id"]]]);
    const [minted] = [...p.minted.keys()];
    expect(new Set(w.keys)).toEqual(new Set([minted]));
    // A second run mints a key of its own.
    await canary(w, AUTO);
    expect(p.minted.size).toBe(2);
    expect(w.keys.at(-1)).not.toBe(minted);
  });

  it("mints for the first canary owner the control record names, by its order alone, and " +
     "names it apart from an account made in the same second", async () => {
    // The same ULID timestamp, another random tail: two stage accounts made together.
    const twin = `${OWNER.slice(0, -16)}A1B2C3D4E5F6G7H8`;
    const line = async (canaries: string[]) => {
      const p = platform({ control: JSON.stringify({ ...DARK, outside: "on",
                                                     canary: canaries }) });
      const result = await canary(world(p), AUTO);
      expect([exitOf(result), p.asked.map((each) => each.owner)]).toEqual([0, [canaries[0]]]);
      return result.outcomes.find((each) => each.check === "the canary owner's key")!.line;
    };
    const [first, second] = [await line([OWNER, twin]), await line([twin, OWNER])];
    expect(first).not.toBe(second);
    expect([first.includes(OWNER.slice(-12)), second.includes(twin.slice(-12))])
      .toEqual([true, true]);
  });

  it("fails as unchecked (exit 7) with no canary owner named, no token, no ring, a refused " +
     "mint or none answered, running no keyed check, the owner named by its tail", async () => {
    const without = (name: string) => Object.fromEntries(
      Object.entries(KEYED).filter(([each]) => each !== name));
    for (const [env, change, line] of [
      [KEYED, { control: JSON.stringify({ ...DARK, outside: "on", ordinary: "all" }) },
       "the control record names no canary owner"],
      [without("CLOUDFLARE_API_TOKEN"), {}, "CLOUDFLARE_API_TOKEN is not set: the platform's " +
                                            "probes read the control record and mint their " +
                                            "keys with it"],
      [without("OPERATOR_KEYRING"), {}, "OPERATOR_KEYRING is {active, keys} as JSON"],
      [KEYED, { refusing: true }, "the doors refused canary.key (refused): the platform acts " +
       "on an owner's keys or runs only for an owner the control record names a canary owner"],
      [KEYED, { answering: false }, "the doors did not answer canary.key for …ZB6C4XHTMRVP"],
    ] as const) {
      const w = world(platform(change), env);
      const result = await canary(w, AUTO);
      expect([exitOf(result), states(result).slice(-1)]).toEqual([7, [["the canary owner's key",
                                                                      "failed"]]]);
      expect(result.outcomes.at(-1)!.line).toContain(line);
      // The line is public: it names the owner by its tail alone.
      expect(result.outcomes.at(-1)!.line).not.toContain(OWNER);
      expect(w.sent.filter((each) => each.includes(`${ORIGIN}/api/`))).toEqual([]);
    }
  });

  it("waits the keyed checks, minting nothing, while the control record admits no owner, read " +
     "as every reader serves it; a text that is no record, or none, owes one it cannot name",
     async () => {
    for (const control of [CLOSED, JSON.stringify({ ...DARK, tiers: { free: 5 } })]) {
      const p = platform({ control });
      const w = world(p);
      const result = await canary(w, AUTO);
      expect([states(result).at(-1), exitOf(result)])
        .toEqual([["the canary owner's key", "waiting"], 0]);
      expect([p.asked, w.sent.filter((each) => each.includes(`${ORIGIN}/api/`))]).toEqual([[], []]);
    }
    for (const control of ["off\n", null]) {
      const p = platform({ control });
      const result = await canary(world(p), AUTO);
      expect([p.asked.length, exitOf(result)]).toEqual([0, 7]);
    }
  });

  it("on the watchdog's schedule, sees a stopped clock, a failure enough alone", async () => {
    expect(exitOf(await canary(world(platform()), { ...AUTO, clock: true }))).toBe(0);
    const stopped = await canary(world(platform({ lastDispatch: "2026-11-14T08:20:00Z" })),
                                 { ...AUTO, clock: true });
    expect(stopped.outcomes.at(-1)).toMatchObject({ check: "the clock", state: "failed",
                                                     code: 14, alone: true });
  });

  it("runs in its workflow with exactly what it reads, armed by the clock's own token", () => {
    const file = workflow(DISPATCH.workflow) as { on: Record<string, unknown>; jobs: Record<string,
      { environment: string; env: Record<string, string>; permissions: Record<string, string>;
        steps: { name?: string; if?: string; run?: string; env?: Record<string, string> }[] }> };
    expect(Object.keys(file.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    const job = file.jobs["canary"]!;
    expect(job.environment).toBe("production");
    // A key the canary mints lives until a mint an hour on retires it: past every job that
    // holds one, this one and the deploy's apply job, which runs the canary after its mode.
    const minutes = (each: unknown) => (each as { "timeout-minutes": number })["timeout-minutes"];
    const apply = (workflow("platform-deploy.yml") as { jobs: Record<string, unknown> })
      .jobs["apply"];
    expect([minutes(job) * 60, minutes(apply) * 60].every((s) => s < PROBE_KEY_S)).toBe(true);
    const step = (name: string) => job.steps.find((each) => each.name === name)!;
    // The deploy kit's token and ring, which mint the key, in the canary's step alone.
    const own: readonly string[] = [INPUTS.cloudflare, INPUTS.operator];
    expect(Object.keys(step("The canary").env!).sort())
      .toEqual([...own, "EVENT", "FULL"].sort());
    for (const name of own) {
      expect(step("The canary").env![name]).toBe(`\${{ secrets.${name} }}`);
    }
    expect(Object.keys(job.env).sort()).toEqual([
      ...Object.values(INPUTS).filter((name) => !own.includes(name)), "CANARY_ARMED"].sort());
    expect(job.env[TOKEN]).toBe(`\${{ secrets.${TOKEN} }}`);
    // The job's token reads the clock's runs and the copy's nights, and writes the issue.
    expect(job.permissions).toEqual({ contents: "read", actions: "read", issues: "write" });
    expect(job.env["CANARY_ARMED"]).toBe(`\${{ secrets.${DISPATCH.token} != '' }}`);
    expect(step("The canary").run).toContain("platform/deploy/canary.ts");
    // Until armed, the schedule runs nothing: neither the canary nor its alarm.
    const armedOrByHand = "github.event_name != 'schedule' || env.CANARY_ARMED == 'true'";
    expect([step("Install the platform's pinned tools").if, step("The canary").if])
      .toEqual([armedOrByHand, armedOrByHand]);
    expect(step("The alarm").if).toBe("always() && steps.canary.outcome != 'skipped'");
    expect(step("The alarm").env).toEqual({
      [PAGER.user]: `\${{ secrets.${PAGER.user} }}`,
      [PAGER.token]: `\${{ secrets.${PAGER.token} }}` });
  });

  it("is the kit's one canary: no kit source runs Python", () => {
    const dir = join(PLATFORM, "deploy");
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
      expect([file, /python3?\b/.test(readFileSync(join(dir, file), "utf8"))])
        .toEqual([file, false]);
    }
  });
});

describe("the platform canary at a host under the zone", () => {
  // The canary as it runs while the identity's host is a name under the zone (the live
  // stage's), its modules loaded afresh over that identity: the old stack keeps the zone.
  const STAGE = `stage.${ZONE}`;
  let stage: { canary: typeof canary; identity: typeof IDENTITY };
  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("../../contract/identity.json", () => ({ default: { ...identity, host: STAGE } }));
    stage = { canary: (await import("../canary")).canary,
              identity: await import("../../contract/src/identity") };
    vi.doUnmock("../../contract/identity.json");
    vi.resetModules();
  });

  it("reads the platform dark while the host answers nothing and the zone is the old stack's",
     async () => {
    const w = world(platform({ side: "old" }), KEYED, stage.identity);
    const result = await stage.canary(w, AUTO);
    expect([result.side, states(result), exitOf(result)]).toEqual(["old", [
      ["the old stack", "passed"], ["E2B", "passed"], ["the doors", "waiting"]], 0]);
    expect(w.sent).toContain(`POST https://${ZONE}/mcp`);
  });

  it("checks the doors at the host, leaving the old stack at the zone", async () => {
    const w = world(platform({ hookUrl: `https://${STAGE}${identity.hook}` }), KEYED,
                    stage.identity);
    const result = await stage.canary(w, { ...AUTO, side: "doors" });
    expect([result.side, exitOf(result)]).toEqual(["doors", 0]);
    expect(w.sent).toContain(`POST https://${STAGE}/mcp`);
    expect(w.sent.filter((each) => each.includes(`//${ZONE}/`))).toEqual([]);
  });
});

describe("the doors' smoke at a share below 100", () => {
  const SMOKE: Options = { ...AUTO, smoke: "v-new" };
  const DOORS_HOSTS = [new URL(ORIGIN).host, EGRESS_HOST];
  /**
   * `w` with each doors answer naming the version that served it: the override's, where it
   * names the doors and `taken` takes the request, else the version the shares pick; none
   * where `unnamed` holds the request. Each request's override is kept, by method and URL,
   * through either client.
   */
  const versioned = (w: World & { sent: string[] }, taken = (_url: string) => true,
                     unnamed = (_url: string) => false) => {
    const overrides: string[] = [];
    const named = (client: World["fetch"]): World["fetch"] => async (url, init) => {
      const asked = new Headers(init?.headers).get("Cloudflare-Workers-Version-Overrides");
      overrides.push(`${init?.method ?? "GET"} ${url} ${asked}`);
      const answer = await client(url, init);
      if (!DOORS_HOSTS.includes(new URL(url).host) || unnamed(url)) {
        return answer;
      }
      const by = new Response(answer.body, answer);
      by.headers.set(IDENTITY.VERSION_HEADER, asked === `${DOORS}="v-new"` && taken(url)
        ? "v-new" : "v-old");
      return by;
    };
    return { ...w, overrides, fetch: named(w.fetch), request: named(w.request) };
  };

  it("sends each doors request to the version, holds each answer to it, and runs the doors' " +
     "checks alone", async () => {
    const w = versioned(world(platform()));
    const result = await canary(w, SMOKE);
    expect([result.side, states(result), exitOf(result)]).toEqual(["doors", [
      ["the challenge", "passed"], ["the app", "passed"], ["the client document", "passed"],
      ["the egress host", "passed"], ["the sign-in", "passed"]], 0]);
    for (const each of w.overrides) {
      const host = new URL(each.split(" ")[1]!).host;
      expect([each, each.endsWith(` ${DOORS}="v-new"`)])
        .toEqual([each, DOORS_HOSTS.includes(host)]);
    }
    expect(w.overrides.some((each) => each.includes(`//${EGRESS_HOST}/`))).toBe(true);
    // No key is read, no E2B, no GitHub.
    expect(w.sent.filter((each) => each.includes(E2B_API) || each.includes("api.github.com")
      || each.includes("/api/"))).toEqual([]);
  });

  it("fails an answer from another version, the override ignored, as exit 16", async () => {
    const result = await canary(versioned(world(platform()), (url) =>
      !url.startsWith(IDENTITY.APP_RESOURCE)), SMOKE);
    expect(exitOf(result)).toBe(16);
    expect(result.outcomes.find((each) => each.check === "the app")).toEqual({
      check: "the app", state: "failed", code: 16, alone: false,
      line: `GET ${IDENTITY.APP_RESOURCE} was answered by the version v-old, not v-new: ` +
        "Cloudflare ignored the override (a location without the deployment yet, or one that " +
        "does not hold it)" });
    // Ignored on the first request, the side itself is unread.
    const ignored = await canary(versioned(world(platform()), () => false), SMOKE);
    expect([ignored.side, exitOf(ignored)]).toEqual([null, 16]);
  });

  it("fails an answer naming no version, none of the doors' code, as exit 17", async () => {
    const result = await canary(versioned(world(platform()), () => true, (url) =>
      url.startsWith(IDENTITY.APP_RESOURCE)), SMOKE);
    expect(exitOf(result)).toBe(17);
    expect(result.outcomes.find((each) => each.check === "the app")).toEqual({
      check: "the app", state: "failed", code: 17, alone: false,
      line: `GET ${IDENTITY.APP_RESOURCE} answered 200 naming no version, so not from the ` +
        "doors' code, which names its version on every answer: the version threw and " +
        "Cloudflare answered with its own error page" });
  });

  it("asks for the doors' side: the old stack serving fails it", async () => {
    const result = await canary(versioned(world(platform({ side: "old" }))), SMOKE);
    expect([result.side, exitOf(result)]).toEqual([null, 8]);
  });
});

describe("the platform canary's watch on the off-account copy", () => {
  /** The copy's outcome, read at `now`, over `nights`. */
  const copy = async (nights: Night[], now = NOW, change: Partial<Platform> = {},
                      env = KEYED) => {
    const result = await canary({ ...world(platform({ nights, ...change }), env),
                                  now: () => now }, AUTO);
    return result.outcomes.find((each) => each.check === "the off-account copy")!;
  };

  /** The 12th passed; the 13th and 14th failed. */
  const missed = [night("2026-11-14T05:40:00Z", "failure"),
                  night("2026-11-13T05:40:00Z", "failure"),
                  night("2026-11-12T05:40:00Z", "success")];

  it("passes while a night passed inside two, a missed night among them", async () => {
    expect(await copy([night("2026-11-14T05:40:00Z", "failure"), LAST_NIGHT]))
      .toMatchObject({ state: "passed", line: "a night last passed at 2026-11-14T06:00:00Z" });
    // Two nights missed, but the second may have run hours late: not yet overdue.
    expect(await copy(missed, new Date("2026-11-14T17:59:00Z")))
      .toMatchObject({ state: "passed", line: "a night last passed at 2026-11-12T06:00:00Z" });
  });

  it("fails alone once no night has passed in two, so the alarm pages at once", async () => {
    const overdue = await copy(missed, new Date("2026-11-14T18:01:00Z"));
    expect(overdue).toMatchObject({ state: "failed", code: 15, alone: true });
    expect(overdue.line)
      .toMatch(/^no night of offsite-copy\.yml has passed since 2026-11-12T06:00:00Z, /);
    // Nights stopped altogether: the last one listed ran three days ago and failed.
    expect(await copy([night("2026-11-11T05:40:00Z", "failure")])).toMatchObject({
      state: "failed", code: 15, alone: true,
      line: expect.stringMatching(/has passed since before 2026-11-11T06:00:00Z/) });
    const { h, w, pages } = hub();
    expect(await alarm(w, { side: "doors", outcomes: [overdue] }))
      .toEqual(["red: #7, paged (the first page)"]);
    expect([pages.length, h.issue?.["title"]]).toEqual([1, "Platform down: the off-account copy"]);
  });

  it("waits, saying so, while the copy is not configured, or newly configured", async () => {
    const dark = await copy([night("2026-11-14T05:40:00Z", "skipped"), LAST_NIGHT]);
    expect(dark).toMatchObject({ state: "waiting" });
    expect(dark.line).toMatch(/^not configured: the night of 2026-11-14T05:40:00Z found none /);
    // Configured after the 13th's dark night, and the 14th's first copy failed: one day in.
    const fresh = await copy([night("2026-11-14T05:40:00Z", "failure"),
                              night("2026-11-13T05:40:00Z", "skipped")]);
    expect(fresh).toMatchObject({ state: "waiting", line: "configured since the night of " +
      "2026-11-13T05:41:00Z; its first pass is due by 2026-11-15T17:41:00.000Z" });
    // A night stored in part fails its settings job: that is red, not unconfigured.
    expect(await copy([night("2026-11-14T05:40:00Z", "skipped", "failure"),
                       night("2026-11-13T05:40:00Z", "skipped")],
                      new Date("2026-11-16T09:00:00Z")))
      .toMatchObject({ state: "failed", code: 15, alone: true });
    expect(await copy([])).toMatchObject({ state: "waiting",
      line: "no night of offsite-copy.yml has completed on main, so nothing says the copy is " +
            "configured" });
    expect(exitOf(await canary(world(platform({ nights: [night("2026-11-14T05:40:00Z",
                                                                 "skipped")] })), AUTO))).toBe(0);
  });

  it("fails, but not alone, when GitHub can't be read", async () => {
    expect(await copy([LAST_NIGHT], NOW, { nightsStatus: 502 })).toMatchObject({
      state: "failed", code: 15, alone: false,
      line: expect.stringMatching(
        /^GitHub answered GET \/actions\/workflows\/offsite-copy\.yml\/runs\?.* with 502$/) });
    const { [TOKEN]: _token, ...tokenless } = KEYED;
    expect(await copy([LAST_NIGHT], NOW, {}, tokenless)).toMatchObject({
      state: "failed", code: 15, alone: false,
      line: expect.stringMatching(/^GITHUB_TOKEN is not set/) });
  });
});

// --- The alarm -----------------------------------------------------------------------------

const RED: Result = { side: "doors", outcomes: [
  { check: "the app", state: "failed", line: "/app answered 502", code: 2, alone: false }] };
const GREEN: Result = { side: "doors", outcomes: [
  { check: "the app", state: "passed", line: "served", code: 0, alone: false }] };
const WAITING: Result = { side: "doors", outcomes: [...GREEN.outcomes,
  { check: "the full run", state: "waiting", line: "its vendor's reset, reset=+3600s", code: 0,
    alone: false }] };
const STOPPED: Result = { side: "doors", outcomes: [
  { check: "the clock", state: "failed", line: "stopped", code: 14, alone: true }] };
const ARMED = { CANARY_ARMED: "true", GITHUB_RUN_ID: "9", GITHUB_TOKEN: "run-token",
                [PAGER.user]: "user-key", [PAGER.token]: "app-token" };
const API = `https://api.github.com/repos/${DISPATCH.repository}`;

/** GitHub's issues and runs, and Pushover, as the alarm meets them. */
interface Hub {
  previous: Json | null;
  issue: Json | null;
  comments: Json[];
  /** Each login's repository permission as GitHub states it, or the status it answers. */
  perms: Record<string, string | number>;
}

function hub(change: Partial<Hub> = {}) {
  const h: Hub = { previous: { id: 8, conclusion: "success", updated_at: "2026-11-14T08:50:00Z" },
                   issue: null, comments: [], perms: { founder: "admin" }, ...change };
  const sent: string[] = [];
  const pages: URLSearchParams[] = [];
  const w: AlarmWorld = { env: ARMED, now: () => NOW, fetch: async (url, init) => {
    const method = init?.method ?? "GET";
    sent.push(`${method} ${url.replace(API, "")}`);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Json : null;
    if (url === PAGER.url) {
      pages.push(new URLSearchParams(String(init!.body)));
      return new Response("{}", { status: 200 });
    }
    const path = url.replace(API, "");
    if (path.startsWith("/actions/workflows/")) {
      return json({ workflow_runs: [{ id: 9 }, ...h.previous === null ? [] : [h.previous]] });
    }
    if (path.startsWith("/issues?")) {
      return json(h.issue === null ? [] : [h.issue]);
    }
    if (path === "/labels") {
      return json({}, 422);
    }
    const asked = /^\/collaborators\/([^/]+)\/permission$/.exec(path);
    if (asked !== null) {
      const perm = h.perms[decodeURIComponent(asked[1]!)];
      return perm === undefined ? json({ message: "Not Found" }, 404)
        : typeof perm === "number" ? json({}, perm) : json({ permission: perm });
    }
    if (path === "/issues" && method === "POST") {
      h.issue = { number: 7, ...body };
      return json({ number: 7 }, 201);
    }
    if (/^\/issues\/7\/comments/.test(path)) {
      if (method === "POST") {
        h.comments.push({ body: body!["body"], created_at: NOW.toISOString(),
                          user: { login: "github-actions[bot]" } });
        return json({}, 201);
      }
      return json(h.comments);
    }
    if (path === "/issues/7" && method === "PATCH") {
      return json({});
    }
    throw new Error(`no fake for ${method} ${url}`);
  } };
  return { h, w, sent, pages };
}

const page = (at: string, login = "github-actions[bot]") =>
  ({ body: `[PAGED ${at}] x`, created_at: at, user: { login } });

describe("the platform canary's alarm", () => {
  it("does nothing until armed, nor while the platform is dark", async () => {
    for (const [env, result] of [[{ ...ARMED, CANARY_ARMED: "false" }, RED],
                                 [ARMED, { ...RED, side: "old" }]] as const) {
      const { w, sent } = hub();
      expect(await alarm({ ...w, env }, result)).toHaveLength(1);
      expect(sent).toEqual([]);
    }
  });

  it("reports a first red alone, and opens the issue and pages at the second in a row",
     async () => {
    const first = hub();
    expect(await alarm(first.w, RED)).toEqual(
      ["the first red: the next red in a row opens the issue and pages"]);
    expect([first.h.issue, first.pages]).toEqual([null, []]);
    const second = hub({ previous: { id: 8, conclusion: "failure",
                                     updated_at: "2026-11-14T08:50:00Z" } });
    expect(await alarm(second.w, RED)).toEqual(["red: #7, paged (the first page)"]);
    expect(second.h.issue).toMatchObject({ labels: [LABEL], title: "Platform down: the app" });
    expect([second.pages.length, second.pages[0]!.get("priority"), second.pages[0]!.get("user")])
      .toEqual([1, "2", "user-key"]);
    expect(second.h.comments.at(-1)!["body"]).toMatch(/^\[PAGED 2026-11-14T09:00:00\.000Z\] /);
  });

  it("pages at once for a stopped clock, which spans 30 minutes alone", async () => {
    const { w, pages } = hub();
    expect(await alarm(w, STOPPED)).toEqual(["red: #7, paged (the first page)"]);
    expect(pages).toHaveLength(1);
  });

  it("climbs the ladder on an open issue, and stops at the founder's answer", async () => {
    const issue = { number: 7, title: "Platform down: the app" };
    const recent = hub({ issue, comments: [page("2026-11-14T08:30:00Z")] });
    expect(await alarm(recent.w, RED)).toEqual(["red: #7, no page due"]);
    const late = hub({ issue, comments: [page("2026-11-14T07:30:00Z")] });
    expect(await alarm(late.w, RED))
      .toEqual(["red: #7, paged (no answer 1 h after the last page)"]);
    expect(pageDue([page("2026-11-14T07:30:00Z"),
                    { body: "looking", created_at: "2026-11-14T07:40:00Z",
                      user: { login: "founder" } }], NOW, new Set(["founder"])))
      .toBeNull();
    expect(pageDue([page("2026-11-14T03:00:00Z"), page("2026-11-14T06:00:00Z")], NOW,
                   new Set())).toBeNull();
    expect(pageDue([page("2026-11-13T03:00:00Z"), page("2026-11-13T04:00:00Z")], NOW,
                   new Set())).toBe("no answer 4 h after the last page");
  });

  it("closes the open issue on green", async () => {
    const { w, sent } = hub({ issue: { number: 7 } });
    expect(await alarm(w, GREEN)).toEqual(["green: closed #7"]);
    expect(sent.slice(-2)).toEqual(["POST /issues/7/comments", "PATCH /issues/7"]);
  });

  it("keeps the open issue open on a wait, saying what waits, and pages no one", async () => {
    const { h, w, sent, pages } = hub({ issue: { number: 7 },
                                        comments: [page("2026-11-13T03:00:00Z")] });
    expect(await alarm(w, WAITING)).toEqual(["waits: #7 stays open, nothing proven"]);
    expect(sent).not.toContain("PATCH /issues/7");
    expect(h.comments.at(-1)!["body"]).toBe(
      "WAITING: a run by hand\n\n- the full run: its vendor's reset, reset=+3600s");
    expect(pages).toEqual([]);
  });

  it("opens no issue on a wait, even after a red", async () => {
    const { h, w, pages } = hub({ previous: { id: 8, conclusion: "failure",
                                              updated_at: "2026-11-14T08:50:00Z" } });
    expect(await alarm(w, WAITING)).toEqual(["waits: nothing proven, and no issue is open"]);
    expect([h.issue, pages]).toEqual([null, []]);
  });

  it("starts the ladder again at a red after a wait, though the founder answered before it",
     async () => {
    const issue = { number: 7 };
    const answered = [page("2026-11-14T07:30:00Z"),
                      { body: "looking", created_at: "2026-11-14T07:40:00Z",
                        user: { login: "founder" } }];
    const unbroken = hub({ issue, comments: [...answered] });
    expect(await alarm(unbroken.w, RED)).toEqual(["red: #7, no page due"]);
    const waited = hub({ issue, comments: [...answered,
      { body: "WAITING: x", created_at: "2026-11-14T08:00:00Z",
        user: { login: "github-actions[bot]" } }] });
    expect(await alarm(waited.w, RED)).toEqual(["red: #7, paged (the first page)"]);
    expect(waited.pages).toHaveLength(1);
  });

  it("reads its marks only from its own login and an answer only from a writer", async () => {
    const issue = { number: 7 };
    const by = (login: string, body: string, at: string) =>
      ({ body, created_at: at, user: { login } });
    const answered = [page("2026-11-14T07:30:00Z"),
                      by("founder", "looking", "2026-11-14T07:40:00Z")];
    const restart = hub({ issue, comments: [...answered,
                                            by("someone", "WAITING: x", "2026-11-14T08:00:00Z")] });
    expect(await alarm(restart.w, RED)).toEqual(["red: #7, no page due"]);
    expect(restart.pages).toEqual([]);
    const due = "red: #7, paged (no answer 1 h after the last page)";
    for (const perms of [{}, { reader: "read" }]) {
      const login = Object.keys(perms)[0] ?? "someone";
      const comments = [page("2026-11-14T07:30:00Z"),
                        by(login, "looking", "2026-11-14T07:40:00Z")];
      const unanswered = hub({ issue, perms, comments });
      expect(await alarm(unanswered.w, RED)).toEqual([due]);
    }
    const forged = hub({ issue, comments: [page("2026-11-14T07:30:00Z"),
      by("someone", "[PAGED 2026-11-14T08:50:00Z] x", "2026-11-14T08:50:00Z")] });
    expect(await alarm(forged.w, RED)).toEqual([due]);
    const refused = hub({ issue, perms: { founder: 403 }, comments: [...answered] });
    expect(await alarm(refused.w, RED)).toEqual([due + "; 1 commenter permission(s) unread " +
      "(GitHub answered 403), so none of theirs is an answer"]);
    // Asked only of those who wrote after the last page, the newest first, until one writes.
    const history = hub({ issue, perms: { founder: "admin", earlier: "admin" },
                          comments: [by("before", "hi", "2026-11-14T07:00:00Z"), ...answered,
                                     by("later", "me too", "2026-11-14T07:45:00Z"),
                                     by("earlier", "+1", "2026-11-14T07:35:00Z")] });
    expect(await alarm(history.w, RED)).toEqual(["red: #7, no page due"]);
    expect(history.sent.filter((one) => one.includes("/collaborators/"))).toEqual([
      "GET /collaborators/later/permission", "GET /collaborators/founder/permission"]);
  });
});

describe("the canary's verbatim request", () => {
  /** A local server answering `answer`, each request's headers kept: its URL. */
  const serving = async (answer: (heard: IncomingHttpHeaders) => Response) => {
    const heard: IncomingHttpHeaders[] = [];
    const server = createServer((request, response) => {
      heard.push(request.headers);
      const out = answer(request.headers);
      response.writeHead(out.status, Object.fromEntries(out.headers));
      void out.text().then((text) => response.end(text));
    });
    await new Promise<void>((done) => { server.listen(0, "127.0.0.1", done); });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/authorize`;
    return { url, heard, close: () => new Promise((done) => { server.close(done); }) };
  };
  const OVERRIDE = { "Cloudflare-Workers-Version-Overrides": `${DOORS}="v-new"` };

  it("reaches a server with each header as given, where Node's fetch overwrites " +
     "Sec-Fetch-Mode, as the fake world's fetch does", async () => {
    const at = await serving(() => new Response(null, { status: 302,
                                                        headers: { Location: "/next" } }));
    try {
      const init = { headers: { ...NAVIGATE, ...OVERRIDE }, redirect: "manual" as const };
      const [direct, fetched] = [await verbatim(at.url, init), await fetch(at.url, init)];
      // Neither follows the redirect.
      expect([direct.status, direct.headers.get("Location"), fetched.status])
        .toEqual([302, "/next", 302]);
      const [mine, node] = at.heard;
      expect(mine).toMatchObject({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document",
                                   "cloudflare-workers-version-overrides": `${DOORS}="v-new"` });
      expect(node).toMatchObject({ "sec-fetch-mode": "cors", "sec-fetch-dest": "document" });
      // Beside that, the headers fetch sends, but the body encodings it decodes.
      const { "accept-encoding": _, ...rest } = node!;
      expect({ ...mine, "sec-fetch-mode": "cors", connection: rest.connection }).toEqual(rest);
    } finally {
      await at.close();
    }
  });

  it("answers with the server's status, headers and body, a text body sent as given",
     async () => {
    const at = await serving((heard) => Response.json({ heard: heard["content-type"] },
                                                       { status: 404 }));
    try {
      const answer = await verbatim(at.url, { method: "POST", body: '{"a":1}',
                                              headers: { "Content-Type": "application/json" } });
      expect([answer.status, answer.headers.get("Content-Type"), await answer.json()])
        .toEqual([404, "application/json", { heard: "application/json" }]);
      expect(() => verbatim("ftp://example.test/", {})).toThrow(
        "a verbatim request takes an http(s) URL and a text body or none: ftp://example.test/");
    } finally {
      await at.close();
    }
  });
});
