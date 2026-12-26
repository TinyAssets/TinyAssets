/**
 * The sandbox Worker against a fake E2B (`fake-e2b.ts`), in workerd: a start creates
 * (`secure`), resumes or joins the authority's sandbox and launches the run's runner; a run
 * on the vendor's sign-in with none there is `signin_required`; past the concurrency ceiling
 * or behind an owner that waited longer a run waits in the platform's line, never refused,
 * until a freed sandbox rings it; a release pauses an idle sandbox, and one whose pause did
 * not land, or whose released lease's jobs were still ending, is reaped by the look; the look
 * renews a sandbox before its runtime ceiling, at a quiet moment or forced at the edge,
 * resumes one paused while a lease runs in it, and is armed again on every path; an erasure
 * kills every sandbox of the owner, paused and strays included. The runner is the Worker's
 * own, by digest: a create uploads and installs it before its first command, a resume with it there sends
 * nothing more, an absent one is installed and asked again, bytes not their digest launch
 * nothing, and a sandbox on another runner keeps it while anything lives and adopts the
 * Worker's at the first start that finds nothing living, whatever protocol the other speaks;
 * a start or a resume goes on under a runner it keeps only where the Worker speaks its
 * protocol. The look reads any runner by its `state`: it reaps an idle sandbox on a runner of
 * another protocol as any other, runs one a job lives on to the end of its window and kills it
 * there, and looks at each sandbox on its own.
 */
import {
  createExecutionContext, env, evictDurableObject, runDurableObjectAlarm, runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OPEN_GATES, writeControl } from "../../ci/fixtures";
import { madeOf, migratedAfresh, polled } from "../../ci/workerd";
import {
  closedNetwork, EGRESS_HOST, egressTokenOf, GENERATION_HEADER, generationOf, runUrls,
  signinUrls, withEgressToken, withGeneration,
} from "../../contract/src/egress";
import { agentHooks } from "../../contract/src/agent-definition";
import { sha256Hex } from "../../contract/src/digest";
import { LEASE_TTL_S } from "../../contract/src/lease";
import {
  type Migration, MIGRATION_CHANGED, migrate, migrationDigest, type MigrationLock,
} from "../../contract/src/migrate";
import { refusalOf } from "../../contract/src/refusal";
import { CARRY_FILE, inboxCode, inboxDoc, INBOX, INCOMING, LEASE_FILE, PROTOCOL,
         SPEAKS } from "../runner/protocol";
import { shapeProblems, spokenShape } from "../runner/test/state-shape";
import Sandbox from "../src/index";
import { runnerBytes, runnerDigest } from "../src/runner-bytes";
import { CONTROL_MIGRATIONS, SLOTS_MIGRATIONS } from "../src/schema";
import CONTROL_LOCK from "../migrations/SandboxControl.json" with { type: "json" };
import SLOTS_LOCK from "../migrations/SandboxSlots.json" with { type: "json" };
import { SLOTS } from "../src/slots";
import type { SandboxStart } from "../../contract/src/sandbox";

const OPEN = OPEN_GATES;
const CEILING = 3600;
const WINDOW = 600;
const NUMBERS = { sandbox_runtime_ceiling_s: CEILING, sandbox_concurrency_ceiling: 20,
                  sandbox_renewal_window_s: WINDOW };

async function control(value: unknown): Promise<void> {
  if (value === null) {
    await writeControl(env.CONTROL, null);
  } else {
    await writeControl(env.CONTROL, JSON.stringify(value));
  }
}

/**
 * `who`'s object with its control record's namespace down (an outage): every read of it
 * throws. The object's own `env`, as the runtime handed it, is the one way in.
 */
async function outage(who: string): Promise<void> {
  await runInDurableObject(stub(who), (instance) => {
    const object = instance as unknown as { env: Record<string, unknown> };
    object.env = { ...object.env, CONTROL: { get: () => Promise.reject(new Error("KV down")) } };
  });
}

async function e2b(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await env.E2B.fetch(`https://fake.test${path}`, body === undefined ? {}
    : { method: "POST", body: JSON.stringify(body) });
  return response.json();
}

/** The fake E2B begun afresh, its clock the test's. */
async function reset(): Promise<void> {
  await e2b("/reset", { now: Date.now() });
}

/**
 * How far the tests' clock runs ahead of the host's. The objects run in the test's isolate and
 * read its fake `Date`, but the runtime fires an alarm by the host's clock: a look the code arms
 * at once, or a retry's back-off on, lies a day past the host's clock, so every look in a test
 * is the one the test runs (`runDurableObjectAlarm`), and time passes only as the test moves it.
 */
const AHEAD_MS = 24 * 3600_000;

interface Seen {
  sandboxes: { id: string; state: string; timeout: number; network: { allowOut: string[] };
               template: string; metadata: Record<string, string>; secure: boolean;
               runners: string[] }[];
  calls: { method: string; path: string; body: unknown; query: string }[];
  files: Record<string, string>;
  commands: { sandbox: string; argv: string[]; runner: string | null; user: string }[];
  rings: { owner: string }[];
  pages: { title: string; message: string; urgent: boolean }[];
  held: string[];
}

const seen = async (): Promise<Seen> => await e2b("/state") as unknown as Seen;

/** What the fake saw, once `found` holds of it: a call another request makes, awaited. */
async function seenOnce(found: (state: Seen) => boolean, what: string): Promise<Seen> {
  const last = await polled(seen, found);
  if (!found(last)) {
    throw new Error(`the fake never saw ${what} (it saw ${last.pages.length} pages, ` +
                    `${last.rings.length} rings and ${last.commands.length} commands)`);
  }
  return last;
}

/**
 * What a start or a sign-in (`act`) came to: its answer, the code of the refusal it threw, or
 * `thrown` for a plain error; and the cause each `sandbox_start_failed` was logged with (the
 * object runs in this isolate: its log lines are seen here).
 */
async function faulted(act: () => Promise<unknown>):
    Promise<{ got: unknown; causes: unknown[] }> {
  const logged = vi.spyOn(console, "error");
  try {
    const got = await act().then((answer) => answer,
                                 (error: unknown) => refusalOf(error)?.code ?? "thrown");
    return { got, causes: logged.mock.calls
      .filter((call) => String(call[0]).startsWith("sandbox_start_failed"))
      .map((call) => call[1]) };
  } finally {
    logged.mockRestore();
  }
}

async function rung(owner: string): Promise<void> {
  await seenOnce((state) => state.rings.some((ring) => ring.owner === owner),
                 `a ring reach ${owner}`);
}

const hex = (n: number, c = "a") => c.repeat(n);
const RUN = `run_${hex(32, "1")}`;
const LEASE = { lease_id: hex(32, "b"), epoch: 1 };
/** The lease's egress token, a marker: only the network's transform carries it. */
const EGRESS_TOKEN = "egress-token-0f1e2d3c4b5a";
const NETWORK = {
  network: withEgressToken(withGeneration(closedNetwork(["github.com"]), 1), EGRESS_TOKEN),
  mode: "allowlist", unexpressed: [], boundary: false, note: "",
};

/**
 * The vendor hosts the owner hands a start on Claude Code's sign-in (`hosts`), and on
 * Gemini's: names the Worker lets out as it is handed them, whatever any record says.
 */
const CLAUDE_HOSTS = ["claude.ai", "api.anthropic.com"];
const GEMINI = { engine: "gemini", hosts: ["accounts.google.com"] };
/** A run on a key: no vendor hosts. */
const ON_KEY = { credential: "api_key", hosts: [] } as const;
/** The agent's own MCP servers a start's admission kept, one by URL and one by command. */
const AGENT_SERVERS = { docs: { url: "https://mcp.example.com/mcp" },
                        local: { command: "uvx", args: ["some-mcp"], env: { MODE: "ro" } } };
/** The agent's own hooks a start's admission read: one on a tool kind, one on every prompt. */
const AGENT_HOOKS = agentHooks(JSON.stringify({ hooks: {
  pre_tool: [{ match: { kinds: ["shell"] }, run: ["./hooks/guard.sh"], timeout_s: 30 }],
  prompt: [{ run: ["./hooks/context.sh"] }] } })).hooks;

function start(over: Partial<SandboxStart> = {}): SandboxStart {
  return {
    run: RUN, agent: "main", conversation: `cv_${hex(32, "c")}`, engine: "claude-code",
    credential: "vendor_login", model: "model-1", fallbacks: [], session_id: null,
    session_moved: false, prompt: "hello",
    unattended: false, authority: "owner", lease: LEASE,
    route: `v1.k1.${"r".repeat(16)}.${"r".repeat(43)}`,
    tokens: { sync_token: "sync", runner_token: hex(64, "d") },
    network: NETWORK as never, hosts: CLAUDE_HOSTS,
    config: { generation: 1, egress: { mode: "allowlist", destinations: [] },
              env: { HOME: "{home}" }, inherit: ["PATH"] },
    urls: runUrls(RUN, hex(64, "e")), mcp_servers: {}, hooks: agentHooks("{\"hooks\": {}}").hooks,
    ...over,
  };
}

/** Each owner a test made, so it leaves the line after the test. */
const made: string[] = [];
const owner = () => {
  const who = `user_${crypto.randomUUID().replace(/-/g, "")}`;
  made.push(who);
  return who;
};
const stub = (who: string) => env.SANDBOXES.getByName(who);
/** The platform's line, through its gate. */
const slots = () => env.SLOTS.getByName(SLOTS);
/** Whether `who` may try now: the first in line, or no one waits. */
const turn = async (who: string) => (await slots().turn(who)).turn;
/** The slots renewals hold in the line. */
const reserved = async () => (await slots().turn("nobody")).reserved;
/** The line refusing a call, as an unreachable object does. */
const LINE_UNREACHABLE = { code: "line_unreachable", message: "the line is unreachable" };
/** The give-backs the line was asked to take, taken from the gate's record. */
const unreserves = async () => (await env.SLOTS_GATE.seen(SLOTS))
  .filter((call) => call.method === "unreserve");
const alarmOf = (who: string) => runInDurableObject(stub(who), (_instance, state) =>
  state.storage.getAlarm());

/**
 * The retry schedule as the design states it, written here rather than read from the code:
 * the first retry after the slowest full request measured to E2B, 480 ms
 * (`e2b-resume-measurement.md`), doubling after, and never longer than a lease's TTL
 * (a run the owner has not heard from in `LEASE_TTL_S` is settled lost).
 */
const RETRY_SCHEDULE_MS = [480, 960, 1_920, 3_840, 7_680, 15_360, 30_720, 60_000, 60_000] as const;

/**
 * The renewal's wait for its runs' answers as the design states it: two posts within the
 * 252 ms `renewing` measured and the drain's 50 ms look, 79% of it (`sandbox-probe.md`).
 */
const RENEWING_MS = 700;
/** The longest pause measured (`e2b-resume-measurement.md`). */
const PAUSE_MAX_MS = 705;
/** The renewal's edge as the design states it: that wait, then the longest pause. */
const RENEW_EDGE_MS = RENEWING_MS + PAUSE_MAX_MS;
/** A move's `carry-out`, its own share of the move's bound, as the design states it. */
const CARRY_OUT_MS = 3_000;

/**
 * What `act` armed, against the delay the code means: an alarm `delay` on from the moment
 * the code read its clock, which lies between the two reads around `act`. Never a reading
 * of time passed since, which a loaded runner stretches.
 */
async function armedAfter(act: () => Promise<unknown>, read: () => Promise<number | null>,
                          delay: number): Promise<void> {
  const before = Date.now();
  await act();
  const after = Date.now();
  const at = await read();
  expect(at).not.toBeNull();
  expect(at!).toBeGreaterThanOrEqual(before + delay);
  expect(at!).toBeLessThanOrEqual(after + delay);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + AHEAD_MS });
  await reset();
  await control({ ...OPEN, ...NUMBERS });
});

afterEach(async () => {
  vi.useRealTimers();
  // A look of this test's owners that runs on into the next test meets the fake's next reset
  // (`fake-e2b.ts` `born`), so nothing of it lands in that test's record.
  for (const who of made.splice(0)) {
    await slots().leave(who);
  }
  await env.SLOTS_GATE.disarm();
});

describe("a start", () => {
  it("creates the authority's sandbox, secure, from the template and launches the run",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    const began = Date.now();
    expect(await stub(who).start(start({ mcp_servers: AGENT_SERVERS, hooks: AGENT_HOOKS })))
      .toEqual({ started: true });
    const state = await seen();
    expect(state.sandboxes).toHaveLength(1);
    const box = state.sandboxes[0]!;
    // envd takes only the sandbox's own token.
    expect(box.secure).toBe(true);
    // The plan's runtime ceiling as its timeout; the template the config names.
    expect(box.timeout).toBe(CEILING);
    expect(box.template).toBe(env.E2B_TEMPLATE);
    // One opaque name, the owner's tag, beside the sealed route.
    expect(Object.keys(box.metadata).sort()).toEqual(["ta_owner", "ta_route"]);
    expect(box.metadata["ta_owner"]).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(box.metadata)).not.toContain(who);
    // A signed-in engine's vendor hosts are let out, the egress door kept last.
    expect(box.network.allowOut.at(-1)).toBe(EGRESS_HOST);
    expect(box.network.allowOut).toEqual(expect.arrayContaining(["claude.ai",
                                                                 "api.anthropic.com"]));
    const create = state.calls.find((call) => call.path === "/v2/sandboxes"
                                    && call.method === "POST")!.body as Record<string, unknown>;
    expect(create).toMatchObject({ secure: true, autoPause: true, autoPauseMemory: true,
                                   autoResume: { enabled: false } });
    // The Worker's runner installed, then prepare, the sign-in check, the launch, each by
    // that runner's digest: as root, in that order.
    const digest = await runnerDigest();
    expect(state.commands.map((command) => command.argv.slice(1, 3))).toEqual([
      ["install", digest], ["prepare", "1.1.1.1"], ["signin-check", "claude-code"],
      ["launch", RUN]]);
    expect(state.commands.slice(1).every((command) => command.runner === digest)).toBe(true);
    expect(state.files[`${box.id}:${INCOMING}/${digest}`])
      .toBe(`sha256:${digest} bytes:${runnerBytes().byteLength}`);
    expect(state.commands.every((command) => command.user === "root")).toBe(true);
    // The lease's secrets in the root-only state directory; the start document without them.
    // Only the two tokens the runner reads: the egress token never enters the VM.
    const leaseFile = state.files[`${box.id}:${LEASE_FILE}`]!;
    const lease = JSON.parse(leaseFile);
    expect(lease.tokens).toEqual({ runner_token: hex(64, "d"), sync_token: "sync" });
    expect(leaseFile).not.toContain(EGRESS_TOKEN);
    const doc = state.files[`${box.id}:${inboxDoc(RUN)}`]!;
    // Both are the documents the runner protocols the Worker speaks record, field for field.
    expect(shapeProblems(lease, spokenShape("lease", SPEAKS))).toEqual([]);
    expect(shapeProblems(JSON.parse(doc), spokenShape("start", SPEAKS))).toEqual([]);
    expect(doc).not.toContain(hex(64, "d"));
    expect(JSON.parse(doc)).not.toHaveProperty("tokens");
    expect(JSON.parse(doc)).not.toHaveProperty("network");
    expect(JSON.parse(doc).prompt).toBe("hello");
    expect(JSON.parse(doc).mcp_servers).toEqual(AGENT_SERVERS);
    expect(JSON.parse(doc).hooks).toEqual(AGENT_HOOKS);
    // A start that hands no fallbacks: the document says none.
    expect(JSON.parse(doc).fallbacks).toEqual([]);
    // A start whose session never moved: the document says not moved.
    expect(JSON.parse(doc).session_moved).toBe(false);
    // The look is armed a lease's TTL on, for the idle reap, before its renewal window.
    const look = await alarmOf(who);
    expect(look!).toBeGreaterThanOrEqual(began + LEASE_TTL_S * 1000);
    expect(look!).toBeLessThanOrEqual(Date.now() + LEASE_TTL_S * 1000);
  });

  it("names the sandbox it made before reading its window: a fault there makes no second one",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true },
                           down: 1 });
    const who = owner();
    expect((await faulted(() => stub(who).start(start()))).got).toBe("sandbox_start_failed");
    expect(await stub(who).start(start({ run: `run_${hex(32, "3")}` })))
      .toEqual({ started: true });
    const state = await seen();
    expect(state.sandboxes).toHaveLength(1);
    expect(state.calls.filter((call) => call.path === "/v2/sandboxes" && call.method === "POST"))
      .toHaveLength(1);
  });

  it("refuses a run whose doors are not https on the egress host, or that names no model",
     async () => {
    const who = owner();
    for (const url of [`http://${EGRESS_HOST}/r/${RUN}/events`,
                       `https://elsewhere.example/r/${RUN}/events`,
                       `https://${EGRESS_HOST}:8443/r/${RUN}/events`]) {
      const { got, causes } = await faulted(() =>
        stub(who).start(start({ urls: { ...start().urls, events: url } })));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/https doors/);
    }
    // Its vendor hosts are a list of names, or nothing starts.
    for (const hosts of [undefined, "claude.ai", [1]]) {
      const { got, causes } = await faulted(() =>
        stub(who).start(start({ hosts: hosts as never })));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/vendor hosts/);
    }
    // It names its model (an owner before #5842 handed null): no engine runs its default.
    for (const model of [null, undefined, ""]) {
      const { got, causes } = await faulted(() =>
        stub(who).start(start({ model: model as never })));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/its model/);
    }
    // Its fallbacks are model ids, and every start hands them; how many is its vendor's.
    for (const fallbacks of [undefined, null, "free/m:free", [""], [1]]) {
      const { got, causes } = await faulted(() =>
        stub(who).start(start({ fallbacks: fallbacks as never })));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/its fallbacks/);
    }
    // Whether its session moved is true or false, and every start says.
    for (const moved of [undefined, null, "true", 1]) {
      const { got, causes } = await faulted(() =>
        stub(who).start(start({ session_moved: moved as never })));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/whether its session moved/);
    }
    expect((await seen()).calls).toEqual([]);
  });

  it("refuses its own fault before the launch by its code, the cause logged: nothing launched",
     async () => {
    const who = owner();
    // The runner's prepare on the create; the sign-in check; the start document's upload to
    // the inbox (a full disk), on a start joining that sandbox, so no install or lease file
    // comes first.
    for (const [fault, each, over] of [[{ broken: "prepare" }, owner(), {}],
                                       [{ broken: "signin-check" }, who, {}],
                                       [{ room: 64 }, who, { tokens: null, network: null }],
                                      ] as const) {
      await e2b("/script", { signin: { "claude-code": 0 }, broken: null, room: null,
                             ...fault });
      const { got, causes } = await faulted(() => stub(each).start(start(over)));
      expect(got).toBe("sandbox_start_failed");
      expect(causes).toHaveLength(1);
      // The sandbox it made or found is looked at, so one no job runs in is reaped idle.
      expect(await alarmOf(each)).not.toBeNull();
    }
    const state = await seen();
    expect(state.commands.map((command) => command.argv[1])).not.toContain("launch");
    expect(Object.keys(state.files).filter((path) => path.includes(`${INBOX}/`))).toEqual([]);
  });

  it("prepares a sandbox a fault left running unprepared before the next start launches in " +
     "it, and only that once", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    const steps = async () => (await seen()).commands.map((command) => command.argv[1])
      .filter((command) => command === "prepare" || command === "launch");
    // Its create's `prepare` fails: the sandbox runs on, unprepared.
    await e2b("/script", { broken: "prepare" });
    expect((await faulted(() => stub(who).start(start()))).got).toBe("sandbox_start_failed");
    await e2b("/script", { broken: null });
    const joining = (n: string) => start({ run: `run_${hex(32, n)}`, tokens: null,
                                           network: null });
    expect(await stub(who).start(joining("4"))).toEqual({ started: true });
    // The start that found it running prepared it before its launch; the next one does not.
    expect(await steps()).toEqual(["prepare", "prepare", "launch"]);
    expect(await stub(who).start(joining("5"))).toEqual({ started: true });
    expect(await steps()).toEqual(["prepare", "prepare", "launch", "launch"]);
    // A resume's `prepare` fails the same way, and the next start prepares it first.
    await reset();
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const resumed = owner();
    expect(await stub(resumed).start(start())).toEqual({ started: true });
    expect(await stub(resumed).release({ lease_id: LEASE.lease_id })).toEqual({ paused: true });
    await e2b("/script", { broken: "prepare" });
    const next = { lease_id: hex(32, "f"), epoch: 2 };
    expect((await faulted(() => stub(resumed).start(start({ run: `run_${hex(32, "6")}`,
                                                           lease: next })))).got)
      .toBe("sandbox_start_failed");
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    await e2b("/script", { broken: null });
    expect(await stub(resumed).start(joining("7"))).toEqual({ started: true });
    expect(await steps()).toEqual(["prepare", "launch", "prepare", "prepare", "launch"]);
  });

  it("leaves a fault from the launch command on a plain error: whether it launched is unknown",
     async () => {
    // Its reply lost after it ran, or its process never started: envd answers both the same.
    for (const fault of [{ lost: "launch" }, { broken: "launch" }]) {
      await e2b("/script", { signin: { "claude-code": 0 }, lost: null, broken: null, ...fault });
      expect(await faulted(() => stub(owner()).start(start())))
        .toEqual({ got: "thrown", causes: [] });
    }
  });

  it("lets out the vendor hosts the start hands, and reads no record for them", async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    expect(await stub(who).start(start({ hosts: ["vendor.example"] })))
      .toEqual({ started: true });
    const allowOut = (await seen()).sandboxes[0]!.network.allowOut;
    expect(allowOut).toEqual(["github.com", "vendor.example", EGRESS_HOST]);
  });

  it("answers signin_required, and launches nothing, where no login is in that sandbox", async () => {
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: false, code: "signin_required" });
    const state = await seen();
    expect(state.commands.map((command) => command.argv[1]))
      .toEqual(["install", "prepare", "signin-check"]);
    // The check comes first: no start document waits in the inbox for a run refused.
    expect(Object.keys(state.files).filter((path) => path.includes(`${INBOX}/`)))
      .toEqual([]);
  });

  it("runs an API-key run with no sign-in check and no vendor hosts", async () => {
    const who = owner();
    const fallbacks = ["free/m-1:free", "free/m-2:free"];
    expect(await stub(who).start(start({ ...ON_KEY, fallbacks, session_id: "sess-1",
                                          session_moved: true })))
      .toEqual({ started: true });
    const state = await seen();
    // Its fallbacks in its document, in their order, and its session moved.
    const doc = JSON.parse(state.files[`${state.sandboxes[0]!.id}:${inboxDoc(RUN)}`]!);
    expect(doc.fallbacks).toEqual(fallbacks);
    expect(doc).toMatchObject({ session_id: "sess-1", session_moved: true });
    expect(state.sandboxes[0]!.network.allowOut).toEqual(["github.com", EGRESS_HOST]);
    expect(state.commands.map((command) => command.argv[1]))
      .toEqual(["install", "prepare", "launch"]);
  });

  it("starts on the copy of the record it last read, by any read, while KV can't be read",
     async () => {
    const [kept, looked] = [owner(), owner()];
    for (const who of [kept, looked]) {
      expect(await stub(who).start(start(ON_KEY))).toEqual({ started: true });
    }
    // A renewal look reads the record as it is now, its numbers taken out: that read is the
    // copy `looked` keeps, while `kept` keeps its start's.
    await control(OPEN);
    const box = (await seen()).sandboxes.at(-1)!;
    await e2b("/age", { id: box.id, s: CEILING - WINDOW + 5 });
    await runDurableObjectAlarm(stub(looked));
    const again = (who: string, n: string) => stub(who).start(start({
      run: `run_${hex(32, n)}`, ...ON_KEY, tokens: null, network: null }));
    for (const who of [kept, looked]) {
      await outage(who);
    }
    expect(await again(kept, "2")).toEqual({ started: true });
    expect(await again(looked, "3")).toEqual({ started: false, code: "sandbox_unconfigured" });
  });

  it("starts nothing while KV can't be read and no copy was ever kept", async () => {
    const who = owner();
    await outage(who);
    expect(await stub(who).start(start())).toEqual({ started: false,
                                                     code: "sandbox_unconfigured" });
    expect((await seen()).sandboxes).toEqual([]);
  });

  it("joins the live sandbox with no create and no lease secrets; another engine's hosts added",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0, gemini: 0 } });
    const who = owner();
    await stub(who).start(start());
    const second = `run_${hex(32, "2")}`;
    expect(await stub(who).start(start({ run: second, ...GEMINI, tokens: null,
                                        network: null }))).toEqual({ started: true });
    const state = await seen();
    expect(state.sandboxes).toHaveLength(1);
    expect(state.calls.filter((call) => call.path === "/v2/sandboxes"
                              && call.method === "POST")).toHaveLength(1);
    expect(Object.keys(state.files).filter((path) => path.endsWith("lease.json"))).toHaveLength(1);
    expect(state.sandboxes[0]!.network.allowOut).toEqual(
      expect.arrayContaining(["accounts.google.com", "claude.ai"]));
    expect(state.commands.at(-1)!.argv.slice(1)).toEqual(["launch", second]);
  });

  it("leaves no call in the next test's record from a look still running after it", async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: true });
    // The next test begins (its reset), and this owner's look still runs.
    await reset();
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).calls).toEqual([]);
  });

  it("answers sandbox_lost when a joining run finds no sandbox to run in", async () => {
    const who = owner();
    expect(await stub(who).start(start({ tokens: null, network: null })))
      .toEqual({ started: false, code: "sandbox_lost" });
    expect((await seen()).sandboxes).toHaveLength(0);
  });

  it("starts nothing when no sandbox numbers were ever read", async () => {
    await control(OPEN);
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: false,
                                                     code: "sandbox_unconfigured" });
    await control(null);
    expect(await stub(who).start(start())).toEqual({ started: false,
                                                     code: "sandbox_unconfigured" });
    expect((await seen()).calls).toEqual([]);
  });

  it("starts nothing new once the founder takes the numbers out, kept numbers or not",
     async () => {
    const who = owner();
    expect(await stub(who).start(start(ON_KEY)))
      .toEqual({ started: true });
    await control(OPEN);
    expect(await stub(who).start(start({ run: `run_${hex(32, "4")}`, ...ON_KEY,
                                        tokens: null, network: null })))
      .toEqual({ started: false, code: "sandbox_unconfigured" });
  });

  it("starts on its copy's numbers when the record reads malformed, and in an outage after",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    await stub(who).start(start());
    // A text that is no record, and a record whose sandbox numbers don't read (one of three).
    for (const [n, bad] of [["5", "not json"],
                            ["6", JSON.stringify({ ...OPEN, sandbox_runtime_ceiling_s: 1 })]]) {
      await writeControl(env.CONTROL, bad!);
      expect(await stub(who).start(start({ run: `run_${hex(32, n!)}`, tokens: null,
                                          network: null })), bad).toEqual({ started: true });
    }
    await outage(who);
    expect(await stub(who).start(start({ run: `run_${hex(32, "7")}`, tokens: null,
                                        network: null })))
      .toEqual({ started: true });
  });

  it("resumes the paused sandbox, its memory kept, and prepares it again", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: true });
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    const next = { lease_id: hex(32, "f"), epoch: 2 };
    expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, lease: next })))
      .toEqual({ started: true });
    const state = await seen();
    expect(state.sandboxes).toHaveLength(1);
    expect(state.sandboxes[0]!.state).toBe("running");
    expect(state.calls.some((call) => call.path.endsWith("/connect"))).toBe(true);
    // The opening start's network applied whole to the resumed sandbox.
    expect(state.calls.some((call) => call.method === "PUT" && call.path.endsWith("/network")))
      .toBe(true);
    // The lockdown re-checked at the resume, not assumed from the boot.
    expect(state.commands.filter((command) => command.argv[1] === "prepare")).toHaveLength(2);
  });

  it("restarts a rebooted sandbox's runs from disk when E2B kept its files only", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true },
                           pauseMode: "filesystem" });
    const who = owner();
    await stub(who).start(start());
    await stub(who).release({ lease_id: LEASE.lease_id });
    await stub(who).start(start({ run: `run_${hex(32, "3")}`,
                                  lease: { lease_id: hex(32, "f"), epoch: 2 } }));
    expect((await seen()).commands.map((command) => command.argv[1]))
      .toContain("recover");
  });
});

describe("the platform's line", () => {
  it("makes a run wait, never refused, when E2B runs as many as the record says", async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 3 });
    await e2b("/script", { others: 3 });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: false, code: "sandbox_waiting" });
    expect((await seen()).sandboxes).toHaveLength(0);
    expect([await turn(who), await turn("nobody")]).toEqual([true, false]);
    // Raised in the record, no deploy: the same start goes, and leaves the line.
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 4 });
    await e2b("/script", { signin: { "claude-code": 0 } });
    expect(await stub(who).start(start())).toEqual({ started: true });
    expect(await turn("nobody")).toBe(true);
  });

  it("reads E2B's count of running sandboxes however many digits it has", async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 3 });
    await e2b("/script", { others: 10_000_000_000, signin: { "claude-code": 0 } });
    expect(await stub(owner()).start(start())).toEqual({ started: false,
                                                         code: "sandbox_waiting" });
    expect((await seen()).sandboxes).toHaveLength(0);
  });

  it("makes a run wait when E2B itself refuses for room", async () => {
    await e2b("/script", { full: true });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: false, code: "sandbox_waiting" });
    expect([await turn(who), await turn("nobody")]).toEqual([true, false]);
  });

  it("tries the create when E2B gives no count, and waits only on its refusal",
     async () => {
    await e2b("/script", { noCount: true, signin: { "claude-code": 0 } });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: true });
    await e2b("/script", { full: true });
    const other = owner();
    expect(await stub(other).start(start())).toEqual({ started: false,
                                                       code: "sandbox_waiting" });
  });

  it("keeps the order: a newcomer waits behind an owner that waited longer, whatever the room",
     async () => {
    await e2b("/script", { full: true, signin: { "claude-code": 0 } });
    const first = owner();
    const second = owner();
    await stub(first).start(start());
    await e2b("/script", { full: false });
    // Room now, but the first in line has not had its turn.
    expect(await stub(second).start(start())).toEqual({ started: false,
                                                        code: "sandbox_waiting" });
    expect([await turn(first), await turn(second)]).toEqual([true, false]);
    expect(await stub(first).start(start())).toEqual({ started: true });
    // The first took its sandbox and left; the next is rung.
    expect([await turn(second), await turn("nobody")]).toEqual([true, false]);
    await rung(second);
    expect(await stub(second).start(start())).toEqual({ started: true });
    expect(await turn("nobody")).toBe(true);
  });

  it("keeps the retry behind its peer when a status read returns 503 after creation",
     async () => {
    const first = owner();
    const next = owner();
    const wait = { started: false, code: "sandbox_waiting" };
    await e2b("/script", { full: true });
    for (const who of [first, next]) {
      expect(await stub(who).start(start(ON_KEY))).toEqual(wait);
    }
    // On retry the owner has cleared its hold. A ring to it now would see no
    // waiting runs. Deliver the resulting cleanup after the new wait was saved.
    await e2b("/script", { full: false, busyInfo: true });
    expect(await stub(first).start(start(ON_KEY))).toEqual(wait);
    expect(await turn(next)).toBe(true);
    await slots().freed();
    await rung(next);
    const before = (await seen()).rings.filter(r => r.owner === first || r.owner === next);
    for (const ring of before) {
      if (ring.owner === first) {
        await stub(first).unwait();
      }
    }
    expect(await turn(next)).toBe(true);
    expect(await stub(next).start(start(ON_KEY))).toEqual({ started: true });
    expect(await turn("nobody")).toBe(false);
    expect(before.map(r => r.owner)).toEqual([next]);
    await rung(first);
    expect(await stub(first).start(start(ON_KEY))).toEqual({ started: true });
    expect((await seen()).sandboxes).toHaveLength(2);
  });

  it("starts, its sandbox prepared, though the line refuses its leave after the create",
     async () => {
    await e2b("/script", { full: true, signin: { "claude-code": 0 } });
    const who = owner();
    await stub(who).start(start());  // no room: it waits, first in line
    await e2b("/script", { full: false });
    // The line overloaded as the start leaves it: the start goes on, never refused after the
    // create (a start sent again would find a sandbox never prepared).
    await env.SLOTS_GATE.arm({ method: "took", refuse: { code: "object_overloaded",
                                                          message: "the line is busy" } });
    expect(await stub(who).start(start())).toEqual({ started: true });
    expect((await seen()).commands.map((command) => command.argv[1]))
      .toEqual(["install", "prepare", "signin-check", "launch"]);
    // Still first in line, until its ring finds no run waiting and it leaves.
    expect(await turn("nobody")).toBe(false);
  });

  it("rings the first in line when a sandbox of the platform pauses", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const holder = owner();
    await stub(holder).start(start());
    await e2b("/script", { full: true });
    const waiter = owner();
    await stub(waiter).start(start());
    expect((await seen()).rings).toEqual([]);
    expect(await stub(holder).release({ lease_id: LEASE.lease_id }))
      .toEqual({ paused: true });
    await rung(waiter);
  });

  it.each(["wait", "retry"] as const)("keeps the pending wake after %s across later registration",
     async method => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    const next = owner();
    if (method === "retry") {
      await line.wait(next, CEILING);
    }
    await line.wait(first, CEILING);
    if (method === "retry") {
      await line.retry(next, CEILING);
    }
    const alarm = () => runInDurableObject(line, (_i, state) => state.storage.getAlarm());
    const due = await alarm();
    expect(due).not.toBeNull();
    vi.setSystemTime(due! - 1000);
    await line.wait(next, CEILING);
    await evictDurableObject(line);
    const after = await alarm();
    await line.leave(next);
    await line.leave(first);
    expect(after).toBe(due);
  });

  it("still shortens a pending back-off when the runtime ceiling falls", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    const next = owner();
    await line.wait(first, CEILING);
    await runDurableObjectAlarm(line);
    await rung(first);
    await line.wait(next, LEASE_TTL_S);
    await evictDurableObject(line);
    expect(await runInDurableObject(line, (_i, state) => state.storage.getAlarm()))
      .toBe(Date.now() + LEASE_TTL_S * 1000);
    await line.leave(next);
    await line.leave(first);
  });

  async function rejectRings(line: ReturnType<typeof env.LINE.getByName>): Promise<void> {
    await runInDurableObject(line, (instance) => {
      const object = instance as unknown as { env: Record<string, unknown> };
      object.env = { ...object.env, RING: { send: () => Promise.reject(new Error("ring down")) } };
    });
  }

  it("gives the first owner time to act on a successful ring before retrying", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    const next = owner();
    await line.wait(first, CEILING);
    await line.wait(next, CEILING);
    vi.setSystemTime(Date.now() + LEASE_TTL_S * 1000 - 1000);
    await line.freed();
    await rung(first);
    await evictDurableObject(line);
    expect(await runInDurableObject(line, (_i, state) => state.storage.getAlarm()))
      .toBe(Date.now() + LEASE_TTL_S * 1000);
    await line.leave(next);
    await line.leave(first);
  });

  it.each(["freed", "unreserve", "took"] as const)(
    "keeps the first owner's deadline when %s cannot ring it", async (event) => {
      const line = env.LINE.getByName(crypto.randomUUID());
      const first = owner();
      const other = owner();
      await line.wait(first, CEILING);
      await line.wait(other, CEILING);
      await line.reserve("box");
      const alarm = () => runInDurableObject(line, (_i, state) => state.storage.getAlarm());
      const due = await alarm();
      expect(due).not.toBeNull();
      vi.setSystemTime(due! - 1000);
      await rejectRings(line);
      const send = event === "freed" ? line.freed()
        : event === "unreserve" ? line.unreserve("box") : line.took(other);
      expect(await send.catch((error: Error) => error.message)).toContain("ring down");
      await evictDurableObject(line);
      expect(await alarm()).toBe(due);
      await runDurableObjectAlarm(line);
      await rung(first);
      await line.leave(other);
      await line.leave(first);
    });

  it.each(["stays", "rejoins"] as const)(
    "keeps the right deadline when the next owner %s during a delayed handover",
    async (turn) => {
      const line = env.LINE.getByName(crypto.randomUUID());
      const first = owner();
      const next = owner();
      await line.wait(first, CEILING);
      await line.wait(next, CEILING);
      const started = Date.now();
      await runInDurableObject(line, (instance) => {
        const object = instance as unknown as { env: Record<string, unknown> };
        const send = async ({ owner }: { owner: string }) => {
          expect(owner).toBe(next);
          if (turn === "rejoins") {
            await instance.leave(next);
            await instance.wait(next, CEILING);
          }
          vi.setSystemTime(started + LEASE_TTL_S * 1000 - 1000);
        };
        object.env = { ...object.env, RING: { send } };
      });
      await line.leave(first);
      await evictDurableObject(line);
      const from = turn === "stays" ? Date.now() : started;
      expect(await runInDurableObject(line, (_i, state) => state.storage.getAlarm()))
        .toBe(from + LEASE_TTL_S * 1000);
      await line.leave(next);
    });

  it.each(["leave", "took"] as const)(
    "gives the next owner its own retry after %s even when the ring fails", async (event) => {
      const line = env.LINE.getByName(crypto.randomUUID());
      const first = owner();
      const next = owner();
      await line.wait(first, CEILING);
      await line.wait(next, CEILING);
      vi.setSystemTime(Date.now() + LEASE_TTL_S * 1000 - 1000);
      await rejectRings(line);
      expect(await line[event](first).catch((error: Error) => error.message)).toContain("ring down");
      await evictDurableObject(line);
      expect(await runInDurableObject(line, (_i, state) => state.storage.getAlarm()))
        .toBe(Date.now() + LEASE_TTL_S * 1000);
      await runDurableObjectAlarm(line);
      await rung(next);
      await line.leave(next);
    });

  it("leaves a fresh wait intact when the prior owner's notification returns", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    await line.wait(first, CEILING);
    await runInDurableObject(line, instance => {
      const object = instance as unknown as { env: Record<string, unknown> };
      const send = async () => {
        await instance.leave(first);
        await instance.wait(first, CEILING);
      };
      object.env = { ...object.env, RING: { send } };
    });
    await line.took(first);
    await evictDurableObject(line);
    expect((await line.turn("nobody")).turn).toBe(false);
    await line.leave(first);
  });

  it("retains both turns when a free slot cannot notify the peer after a retry", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    const next = owner();
    await line.wait(first, CEILING);
    await line.wait(next, CEILING);
    await rejectRings(line);
    await line.retry(first, CEILING);
    expect(await line.freed().catch((error: Error) => error.message)).toContain("ring down");
    await evictDurableObject(line);
    expect((await line.turn(next)).turn).toBe(true);
    await runDurableObjectAlarm(line);
    await rung(next);
    await line.leave(next);
    await rung(first);
    await line.leave(first);
  });

  it("keeps a retry for the displaced owner if its own ring fails", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    const next = owner();
    await line.wait(first, CEILING);
    await line.wait(next, CEILING);
    await rejectRings(line);
    expect(await line.took(first).catch((error: Error) => error.message)).toContain("ring down");
    await evictDurableObject(line);
    expect((await line.turn(next)).turn).toBe(true);
    await line.leave(next);
    expect((await line.turn("nobody")).turn).toBe(false);
    await runDurableObjectAlarm(line);
    await rung(first);
    await line.leave(first);
  });

  it("keeps the next wake when the ring queue rejects an alarm notification", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const first = owner();
    await line.wait(first, CEILING);
    await rejectRings(line);
    await expect(runDurableObjectAlarm(line)).rejects.toThrow("ring down");
    expect(await runInDurableObject(line, (_i, state) => state.storage.getAlarm()))
      .toBeGreaterThan(Date.now());
    await evictDurableObject(line);
    await runDurableObjectAlarm(line);
    await rung(first);
    await line.leave(first);
  });

  it("rings the first in line again, backing off, while no free is seen", async () => {
    const line = env.LINE.getByName(crypto.randomUUID());
    const waiter = owner();
    const lineAlarm = () => runInDurableObject(line, (_i, state) => state.storage.getAlarm());
    await armedAfter(() => line.wait(waiter, CEILING), lineAlarm,  // LEASE_TTL_S first
                     LEASE_TTL_S * 1000);
    await armedAfter(async () => {  // then doubled
      await runDurableObjectAlarm(line);
      await rung(waiter);
    }, lineAlarm, 2 * LEASE_TTL_S * 1000);
    // The owner with nothing waiting leaves; the line is empty and unarmed.
    await line.leave(waiter);
    expect(await lineAlarm()).toBeNull();
  });

  it("does not count a run that joins a sandbox already running", async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    await stub(who).start(start());
    await e2b("/script", { others: 1000 });
    expect(await stub(who).start(start({ run: `run_${hex(32, "4")}`, tokens: null,
                                        network: null }))).toEqual({ started: true });
  });
});

describe("the founder's pages of the room", () => {
  /** The pages the fake saw whose message names `ceiling` as the record's. */
  const pagesAt = (state: Seen, ceiling: number) => state.pages.filter((page) =>
    page.message.includes(`of the ${ceiling} running sandboxes`)
    || page.message.includes(`record's ${ceiling} taken`));
  /** What every page asks the founder to do. */
  const RAISE = "Upgrade the E2B plan, then raise sandbox_concurrency_ceiling to the new " +
    "plan's limit with the deploy kit's mode control";
  const NEAR = "TinyAssets: E2B sandboxes at 80% of the ceiling";
  const FULL = "TinyAssets: E2B sandboxes at the ceiling";

  it("pages at 80% and at all of the ceiling, once a day each, again once it is raised",
     async () => {
    // Ceilings above every other this file reads: the line is one for the platform, and a
    // told page stands a day against any ceiling at or below its own.
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 105 });
    await e2b("/script", { others: 103, signin: { "claude-code": 0 } });
    expect(await stub(owner()).start(start())).toEqual({ started: true });
    const [near] = pagesAt(await seenOnce((state) => pagesAt(state, 105).length === 1,
                                          "the page at 80%"), 105);
    expect(near).toEqual({ title: NEAR, urgent: false,
                           message: expect.stringMatching(/^104 of the 105 running sandboxes /) });
    expect(near!.message).toContain(RAISE);
    expect(await stub(owner()).start(start())).toEqual({ started: true });
    await seenOnce((state) => pagesAt(state, 105).length === 2, "the page at the ceiling");
    // Full: the next start waits, and its reading tells nothing new the same day.
    const waiter = owner();
    expect(await stub(waiter).start(start())).toEqual({ started: false,
                                                        code: "sandbox_waiting" });
    // Raised in the record (the act each page asks for): told again, at the new ceiling.
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 106 });
    expect(await stub(waiter).start(start())).toEqual({ started: true });
    const state = await seenOnce((each) => pagesAt(each, 106).length === 1,
                                 "the page at the raised ceiling");
    // The waiter's reading at 105 was sent before the page at 106, on the one queue: no page.
    expect([...pagesAt(state, 105), ...pagesAt(state, 106)].map((page) => page.title))
      .toEqual([NEAR, FULL, FULL]);
    expect(pagesAt(state, 106)[0]!.message)
      .toMatch(/^106 of the 106 running sandboxes .*: the next run waits/);
  });

  it("pages at once when E2B refuses one more running sandbox, the run waiting", async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 107 });
    await e2b("/script", { full: true });
    expect(await stub(owner()).start(start())).toEqual({ started: false,
                                                        code: "sandbox_waiting" });
    const [page] = pagesAt(await seenOnce((state) => pagesAt(state, 107).length === 1,
                                          "the refusal's page"), 107);
    expect(page).toEqual({ title: "TinyAssets: E2B refused a sandbox", urgent: false,
                           message: expect.stringMatching(new RegExp(
                             "^E2B refused one more running sandbox at its concurrency limit " +
                             "\\(HTTP 429\\) with 0 of ")) });
    expect(page!.message).toContain(RAISE);
  });

  it("takes E2B's rate-limit 429 (its Retry-After) for no refusal: the run waits, unpaged",
     async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 108 });
    await e2b("/script", { paced: true });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: false, code: "sandbox_waiting" });
    // Then the concurrency refusal, with another count, so the page names which reading sent it.
    await e2b("/script", { paced: false, full: true, others: 1 });
    expect(await stub(who).start(start())).toEqual({ started: false, code: "sandbox_waiting" });
    const state = await seenOnce((each) => pagesAt(each, 108).length > 0, "the refusal's page");
    expect(pagesAt(state, 108).map((page) => page.message.split(" taken")[0])).toEqual([
      "E2B refused one more running sandbox at its concurrency limit (HTTP 429) with 1 of the " +
      "control record's 108"]);
  });

  it("tells a page once however many read it at once, and again a day on while it holds",
     async () => {
    // A line of its own, read directly: the day passes on the fake clock.
    const line = env.LINE.getByName(crypto.randomUUID());
    const full = { taken: 9, ceiling: 9, refused: false };
    await Promise.all(Array.from({ length: 8 }, () => line.read(full)));
    await seenOnce((state) => pagesAt(state, 9).length === 1, "the page at the ceiling");
    await line.read(full);
    vi.setSystemTime(Date.now() + 24 * 3600_000);
    await line.read(full);
    // A last page at another ceiling, sent after every read above on the one queue.
    await line.read({ taken: 10, ceiling: 10, refused: false });
    const state = await seenOnce((each) => pagesAt(each, 10).length === 1, "the last page");
    expect(pagesAt(state, 9).map((page) => page.title)).toEqual([FULL, FULL]);
  });

  it.each([["80% of it", 13, NEAR], ["all of it", 17, FULL]] as const)(
    "tells %s again at once at a raised ceiling, never at a stale lower one",
    async (_what, ceiling, title) => {
      // A line of its own. Just after a raise, starts read the old ceiling and the new one in
      // turn (KV's edge cache): the old one again tells nothing.
      const line = env.LINE.getByName(crypto.randomUUID());
      const at = (each: number) => ({ taken: title === FULL ? each : 13, ceiling: each,
                                      refused: false });
      await line.read(at(ceiling + 1));
      await line.read(at(ceiling + 2));
      await line.read(at(ceiling + 1));
      // A last page at a ceiling raised again, sent after every read above on the one queue.
      await line.read(at(ceiling + 3));
      const state = await seenOnce((each) => pagesAt(each, ceiling + 3).length === 1,
                                   "the last page");
      expect([...pagesAt(state, ceiling + 1), ...pagesAt(state, ceiling + 2)]
        .map((page) => page.title)).toEqual([title, title]);
    });
});

describe("cancel and release", () => {
  it("cancels a run through the runner of the sandbox it was launched in", async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    await stub(who).start(start());
    expect(await stub(who).cancel({ run: RUN })).toEqual({ cancelled: true });
    expect((await seen()).commands.at(-1)!.argv.slice(1)).toEqual(["cancel", RUN]);
    expect(await stub(who).cancel({ run: `run_${hex(32, "9")}` }))
      .toEqual({ cancelled: false });
  });

  it("pauses on release once the runner has no live job, only for its lease, and keeps the " +
     "pause asked while a stopped job of the lease is still ending", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    const releasing = async () => (await runInDurableObject(stub(who), (_i, state) =>
      state.storage.sql.exec<{ releasing: number }>("SELECT releasing FROM sandboxes")
        .toArray()))[0]!.releasing;
    await stub(who).start(start());
    // A job of the released lease still lives (stopped, still ending): not paused now, and
    // the pause stays asked.
    expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: false });
    expect(await releasing()).toBe(1);
    expect(await stub(who).release({ lease_id: hex(32, "0") })).toEqual({ paused: false });
    // A job launched since, under a new lease, ends the ask.
    const second = { lease_id: hex(32, "e"), epoch: 2 };
    await stub(who).start(start({ run: `run_${hex(32, "6")}`, lease: second }));
    expect(await releasing()).toBe(0);
    expect(await stub(who).release({ lease_id: second.lease_id })).toEqual({ paused: false });
    expect(await releasing()).toBe(1);
    // Its job ended: the look the release armed at once pauses it.
    expect(await alarmOf(who)).toBe(Date.now());
    await e2b("/script", { state: { live: 0, quiet: true } });
    await runDurableObjectAlarm(stub(who));
    const pauses = (await seen()).calls.filter((call) => call.path.endsWith("/pause"));
    expect(pauses).toHaveLength(1);
    expect(pauses[0]!.body).toEqual({ memory: true });
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    // Paused and idle: nothing more to look at.
    expect(await alarmOf(who)).toBeNull();
  });

  it("reaps on its own a sandbox idle for a lease's TTL, its release never come", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    // The run ended; its release never reached this Worker.
    await e2b("/script", { state: { live: 0, quiet: true } });
    await armedAfter(() => runDurableObjectAlarm(stub(who)), () => alarmOf(who),
                     LEASE_TTL_S * 1000);
    expect((await seen()).sandboxes[0]!.state).toBe("running");  // the idle clock starts
    await runInDurableObject(stub(who), (_i, state) => state.storage.sql.exec(
      "UPDATE sandboxes SET idle_since = idle_since - 60000"));
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await alarmOf(who)).toBeNull();
  });

  it("reaps an idle sandbox whose release's pause did not land (E2B busy)", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true },
                           busy: 1 });
    const who = owner();
    await stub(who).start(start());
    expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: false });
    // The look comes back at once, not at the renewal window.
    expect(await alarmOf(who)).toBe(Date.now());
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await alarmOf(who)).toBeNull();
  });
});

describe("the look before the runtime ceiling", () => {
  async function aged(seconds: number, state: { live: number; quiet: boolean }) {
    await e2b("/script", { signin: { "claude-code": 0 }, state });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: seconds });
    const before = (await seen()).calls.length;
    const commandsBefore = (await seen()).commands.length;
    await runDurableObjectAlarm(stub(who));
    const after = await seen();
    return { who, id, calls: after.calls.slice(before),
             commands: after.commands.slice(commandsBefore).map((command) => command.argv[1]),
             box: after.sandboxes[0]! };
  }

  it("does nothing before the window", async () => {
    const { calls, box } = await aged(60, { live: 1, quiet: true });
    expect(calls.filter((call) => call.path.endsWith("/pause"))).toEqual([]);
    expect(box.state).toBe("running");
  });

  it("pauses and resumes the same sandbox at a quiet moment in the window", async () => {
    const began = Date.now();
    const { calls, commands, box, id, who } = await aged(CEILING - WINDOW + 5,
                                                         { live: 1, quiet: true });
    expect(calls.map((call) => call.path).filter((path) => /pause|connect/.test(path)))
      .toEqual([`/sandboxes/${id}/pause`, `/v2/sandboxes/${id}/connect`]);
    expect(box.state).toBe("running");
    expect(box.id).toBe(id);
    expect(commands).toEqual(["quiet-wait", "state", "renew-wait", "prepare", "renewed"]);
    // Its runs' answers waited for: the deadline is the wait's bound past the renewal's clock
    // read, which lies between the two reads here.
    const deadline = Number((await seen()).commands
      .filter((command) => command.argv[1] === "renew-wait").at(-1)!.argv[2]);
    expect(deadline).toBeGreaterThanOrEqual(began + RENEWING_MS);
    expect(deadline).toBeLessThanOrEqual(Date.now() + RENEWING_MS);
    // The window moved to the resume: the next look is the idle one, a lease's TTL on.
    expect(box.timeout).toBe(CEILING);
    expect(await alarmOf(who)).toBeLessThanOrEqual(Date.now() + 60_000);
    const row = await runInDurableObject(stub(who), (_i, state) => state.storage.sql
      .exec<{ end_at: number }>("SELECT end_at FROM sandboxes").one());
    // A whole ceiling on from the resume, which lies between the two clock reads.
    expect(row.end_at).toBeGreaterThanOrEqual(began + CEILING * 1000);
    expect(row.end_at).toBeLessThanOrEqual(Date.now() + CEILING * 1000);
  });

  it("goes on looking for a quiet moment inside the window, the starts going on", async () => {
    const { calls, who, id } = await aged(CEILING - WINDOW + 5, { live: 1, quiet: false });
    expect(calls.filter((call) => call.path.endsWith("/pause"))).toEqual([]);
    // The runner waits for its CLIs to be quiet to the edge at most (the fake answers at
    // once, as one whose look ran out the alarm's wall clock), and the look goes on.
    const look = (await seen()).commands.find((command) => command.argv[1] === "quiet-wait")!;
    const box = (await seen()).sandboxes.find((each) => each.id === id)!;
    expect(Number(look.argv[2])).toBeLessThanOrEqual(Date.now() + WINDOW * 1000);
    expect(box.state).toBe("running");
    expect(await stub(who).start(start({ run: `run_${hex(32, "4")}`, tokens: null,
                                        network: null }))).toEqual({ started: true });
  });

  it("is forced at the ceiling's edge, quiet or not", async () => {
    // 200 ms inside the edge: renewed, however the look's own calls take.
    const { calls, commands } = await aged(CEILING - (RENEW_EDGE_MS - 200) / 1000,
                                           { live: 1, quiet: false });
    expect(calls.filter((call) => call.path.endsWith("/pause"))).toHaveLength(1);
    expect(calls.filter((call) => call.path.endsWith("/connect"))).toHaveLength(1);
    expect(commands.at(-1)).toBe("renewed");
    // Inside the edge, the wait for its runs' answers ends where the longest pause still lands
    // before E2B's `endAt`: the quiet look's end is that `endAt` less the edge.
    const argvOf = async (command: string) => (await seen()).commands
      .filter((each) => each.argv[1] === command).at(-1)!.argv;
    const endAt = Number((await argvOf("quiet-wait"))[2]) + RENEW_EDGE_MS;
    expect(Number((await argvOf("renew-wait"))[2])).toBe(endAt - PAUSE_MAX_MS);
  });

  it("is not forced before the edge, while the CLIs are busy", async () => {
    const { calls, box } = await aged(CEILING - (RENEW_EDGE_MS + 2_000) / 1000,
                                      { live: 1, quiet: false });
    expect(calls.filter((call) => call.path.endsWith("/pause"))).toEqual([]);
    expect(box.state).toBe("running");
  });

  it("pauses a sandbox with no live run instead, and rings the line", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/script", { full: true });
    const waiter = owner();
    await stub(waiter).start(start());
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await runDurableObjectAlarm(stub(who));
    const state = await seen();
    expect(state.calls.filter((call) => call.path.endsWith("/connect"))).toEqual([]);
    expect(state.sandboxes.find((box) => box.id === id)!.state).toBe("paused");
    expect(await alarmOf(who)).toBeNull();
    await rung(waiter);
  });

  it("reads the window from the control record: a raised ceiling moves it", async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_runtime_ceiling_s: 86_400 });
    const { calls, box } = await aged(CEILING - WINDOW + 5, { live: 1, quiet: true });
    expect(box.timeout).toBe(86_400);
    expect(calls.filter((call) => call.path.endsWith("/pause"))).toEqual([]);
  });

  it("renews on the last numbers read when the record is malformed", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await writeControl(env.CONTROL, "not json");
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).calls.filter((call) => call.path.endsWith("/connect")))
      .toHaveLength(1);
    // The founder taking the numbers out stops new starts only: renewals go on.
    await control(OPEN);
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).calls.filter((call) => call.path.endsWith("/connect")))
      .toHaveLength(2);
  });

  it("is armed again when a look fails, before the edge", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { down: 1000 });
    await runDurableObjectAlarm(stub(who));
    const retry = await alarmOf(who);
    expect(retry).not.toBeNull();
    expect(retry!).toBeLessThan(Date.now() + 2_000);
    // E2B back: the next look renews.
    await e2b("/script", { down: 0 });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).calls.filter((call) => call.path.endsWith("/connect")))
      .toHaveLength(1);
  });

  it("resumes a sandbox E2B paused while a lease runs in it, its slot its own",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    // E2B's own timeout paused it (the look was late), and the team is full: other owners
    // wait in line.
    await e2b("/pause", { id });
    await e2b("/script", { others: 1000 });
    const waiter = owner();
    expect(await stub(waiter).start(start())).toEqual({ started: false,
                                                       code: "sandbox_waiting" });
    await runDurableObjectAlarm(stub(who));
    const state = await seen();
    expect(state.sandboxes.find((box) => box.id === id)!.state).toBe("running");
    expect(state.commands.filter((c) => c.sandbox === id).map((c) => c.argv[1]).slice(-1))
      .toEqual(["prepare"]);
  });

  it("asks again while E2B refuses a renewal's resume, never giving up", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { full: true });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await alarmOf(who)).toBeLessThan(Date.now() + 5_000);
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    await e2b("/script", { full: false });
    await runDurableObjectAlarm(stub(who));
    const state = await seen();
    expect(state.sandboxes[0]!.state).toBe("running");
    expect(state.commands.at(-1)!.argv[1]).toBe("renewed");
  });

  it("backs off through an E2B outage past the edge, never at alarm speed", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING + 5 });  // past its edge: E2B's own timeout's now
    await e2b("/script", { down: 1_000_000 });
    // Each try arms the next at the schedule's wait, read against the clock around the
    // alarm, never time passed since.
    for (const wait of RETRY_SCHEDULE_MS) {
      await armedAfter(() => runDurableObjectAlarm(stub(who)), () => alarmOf(who), wait);
    }
    await e2b("/script", { down: 0 });
  });

  it("asks a paused sandbox a lease runs in to resume backing off while E2B refuses",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/pause", { id });
    await e2b("/script", { refuseResume: true });
    // Each try arms the next at the schedule's wait, read against the clock around the
    // alarm, never time passed since.
    for (const wait of RETRY_SCHEDULE_MS) {
      await armedAfter(() => runDurableObjectAlarm(stub(who)), () => alarmOf(who), wait);
    }
    await e2b("/script", { refuseResume: false });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("running");
  });

  it("resumes a paused sandbox for its lease only on its runner's word since it last ran",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    const resumes = async () => (await seen()).calls
      .filter((call) => call.path.endsWith("/connect")).length;
    // Paused by E2B's own timeout: resumed on the launch's word, then on the look's `state`.
    await e2b("/pause", { id });
    await runDurableObjectAlarm(stub(who));
    await runDurableObjectAlarm(stub(who));
    await e2b("/pause", { id });
    await runDurableObjectAlarm(stub(who));
    expect(await resumes()).toBe(2);
    // Its runner answers no more: each look at it fails, and once E2B pauses it, it is left
    // paused, by name, its lease's runs dropped and no look armed for it.
    await e2b("/script", { broken: "state" });
    await runDurableObjectAlarm(stub(who));
    await e2b("/pause", { id });
    const logged = vi.spyOn(console, "error");
    try {
      await runDurableObjectAlarm(stub(who));
      expect(logged.mock.calls.filter((call) =>
        String(call[0]).startsWith(`sandbox_runner_unheard: sandbox ${id}`))).toHaveLength(1);
    } finally {
      logged.mockRestore();
    }
    expect(await resumes()).toBe(2);
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await alarmOf(who)).toBeNull();
    expect(await runInDurableObject(stub(who), (_i, state) => state.storage.sql
      .exec("SELECT 1 FROM launched").toArray().length)).toBe(0);
  });

  it("keeps a renewal's slot across its pause: the first in line cannot take it",
     async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 2 });
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    // The renewal's pause lands, its resume is refused: the slot E2B's count shows free is
    // the renewal's, held in the line.
    await e2b("/script", { others: 1, refuseResume: true });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await reserved()).toBe(1);
    const creates = (await seen()).calls.filter((call) => call.path === "/v2/sandboxes"
                                                && call.method === "POST").length;
    const waiter = owner();
    expect(await stub(waiter).start(start())).toEqual({ started: false,
                                                       code: "sandbox_waiting" });
    expect((await seen()).calls.filter((call) => call.path === "/v2/sandboxes"
                                       && call.method === "POST")).toHaveLength(creates);
    // The resume goes: the slot is given back and the line rung.
    await e2b("/script", { refuseResume: false });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes.find((box) => box.id === id)!.state).toBe("running");
    expect(await reserved()).toBe(0);
    await rung(waiter);
  });

  it("keeps a renewal's fresh hold though a give-back the line refused left its slot owed",
     async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 2 });
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { others: 1 });
    // The renewal's resume lands, and the line refuses its give-back twice: the resume's own,
    // and the look's after it. The sandbox runs, its slot still owed.
    await env.SLOTS_GATE.arm({ method: "unreserve", refuse: LINE_UNREACHABLE, times: 2 });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    expect(await unreserves()).toHaveLength(2);
    expect(await reserved()).toBe(1);
    // Its next renewal holds the slot again, and its resume is refused for room: the hold is
    // the paused sandbox's own, and the slot owed before it is not given back over it.
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { refuseResume: true });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    expect(await reserved()).toBe(1);
    // The resume goes: the slot is given back.
    await e2b("/script", { refuseResume: false });
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    expect(await reserved()).toBe(0);
  });

  it("gives a gone renewal's slot back to the line at the next look when the line failed " +
     "to take it", async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 2 });
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    // The renewal's pause lands and its resume is refused: its slot held in the line.
    await e2b("/script", { others: 1, refuseResume: true });
    await runDurableObjectAlarm(stub(who));
    expect(await reserved()).toBe(1);
    // Its sandbox is gone from E2B, and the line refuses the first give-back.
    await e2b("/gone", { id });
    await env.SLOTS_GATE.arm({ method: "unreserve", refuse: LINE_UNREACHABLE });
    await runDurableObjectAlarm(stub(who));  // the sandbox forgotten; its give-back refused
    expect(await unreserves()).toHaveLength(1);
    expect(await reserved()).toBe(1);
    await runDurableObjectAlarm(stub(who));  // asked again: the line takes it
    expect(await reserved()).toBe(0);
  });

  it("gives a gone renewal's slot back to the line though another sandbox's look fails",
     async () => {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 3 });
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    // A second sandbox of the same owner's, a client's.
    const run = `run_${hex(32, "4")}`;
    await stub(who).start(start({ run, authority: hex(64, "c"),
                                  lease: { lease_id: hex(32, "9"), epoch: 1 },
                                  urls: runUrls(run, hex(64, "e")) }));
    expect((await seen()).sandboxes).toHaveLength(2);
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { others: 1, refuseResume: true });
    await runDurableObjectAlarm(stub(who));
    expect(await reserved()).toBe(1);
    // The renewal's sandbox gone; the other's runner speaks a protocol this Worker does
    // not, so every look fails after it forgets the gone one.
    await e2b("/gone", { id });
    await e2b("/script", { protocol: PROTOCOL + 5 });
    await runDurableObjectAlarm(stub(who));
    await runDurableObjectAlarm(stub(who));
    expect(await reserved()).toBe(0);
  });

  /** A renewal's slot held in the line, its sandbox then gone from E2B unseen. */
  async function heldThenGone(who: string): Promise<void> {
    await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 2 });
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: true } });
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    await e2b("/script", { others: 1, refuseResume: true });
    await runDurableObjectAlarm(stub(who));
    expect(await reserved()).toBe(1);
    await e2b("/gone", { id });
  }

  it("arms the look at once while a slot is owed, so one a release forgot is given back",
     async () => {
    const who = owner();
    await heldThenGone(who);
    // The release finds the sandbox gone: forgotten, its slot owed, and no row left to look at.
    expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: false });
    // The look armed at once takes it to the line.
    expect(await alarmOf(who)).toBe(Date.now());
    await runDurableObjectAlarm(stub(who));
    expect(await reserved()).toBe(0);
  });

  it("gives back every slot owed before an erasure deletes the object's storage", async () => {
    const who = owner();
    await heldThenGone(who);
    await env.SLOTS_GATE.arm({ method: "unreserve", refuse: LINE_UNREACHABLE });
    await runDurableObjectAlarm(stub(who));  // forgotten; its give-back refused, still owed
    expect(await reserved()).toBe(1);
    await stub(who).erase();
    expect(await reserved()).toBe(0);
  });

  it("leaves a paused, idle sandbox alone, with no alarm", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    await stub(who).release({ lease_id: LEASE.lease_id });
    expect(await alarmOf(who)).toBeNull();
  });
});

describe("the meter's log", () => {
  it("logs the create, the pause and the resume, and drops what a read's cursor passed",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    const before = Date.now();
    await stub(who).start(start());
    await stub(who).release({ lease_id: LEASE.lease_id });
    await stub(who).start(start({ run: `run_${hex(32, "3")}`,
                                  lease: { lease_id: hex(32, "f"), epoch: 2 } }));
    const read = await stub(who).meter({ after: 0 });
    expect(read.events.map((event) => [event.authority, event.kind]))
      .toEqual([["owner", "start"], ["owner", "pause"], ["owner", "resume"]]);
    expect(read.events.every((event) => event.at >= before && event.at <= Date.now()))
      .toBe(true);
    expect(read.next).toBe(read.events.at(-1)!.seq);
    // Read past: dropped, and nothing new.
    expect(await stub(who).meter({ after: read.next }))
      .toEqual({ events: [], next: read.next });
  });
});

describe("the runner, by digest", () => {
  /** A sandbox made by a start, then its runner marked an older Worker's (`old`). */
  async function bornUnder(who: string, old: string): Promise<string> {
    await e2b("/script", { signin: { "claude-code": 0 } });
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/runners", { id, runners: [old] });
    await runInDurableObject(stub(who), (_instance, state) => {
      state.storage.sql.exec("UPDATE sandboxes SET runner = ?", old);
    });
    return id;
  }

  it("is the Worker's own bytes, named by their SHA-256", async () => {
    const hash = await crypto.subtle.digest("SHA-256", runnerBytes());
    expect(await runnerDigest()).toBe([...new Uint8Array(hash)]
      .map((byte) => byte.toString(16).padStart(2, "0")).join(""));
    expect(runnerBytes().byteLength).toBeGreaterThan(100_000);
  });

  it("sends nothing more to a resumed sandbox that has it", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await stub(who).release({ lease_id: LEASE.lease_id });
    const before = await seen();
    expect(before.sandboxes[0]!.state).toBe("paused");
    await stub(who).start(start({ run: `run_${hex(32, "2")}` }));
    const after = await seen();
    const commands = after.commands.slice(before.commands.length);
    expect(commands.map((command) => command.argv[1]))
      .toEqual(["prepare", "signin-check", "launch"]);
    expect(Object.keys(after.files).filter((path) => path.startsWith(`${id}:${INCOMING}`)))
      .toHaveLength(1);  // the create's upload alone
  });

  it("is installed and asked again when the sandbox has it no more", async () => {
    const who = owner();
    await e2b("/script", { signin: { "claude-code": 0 } });
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/runners", { id, runners: [] });
    const before = (await seen()).commands.length;
    expect(await stub(who).cancel({ run: RUN })).toEqual({ cancelled: true });
    expect((await seen()).commands.slice(before).map((command) => command.argv[1]))
      .toEqual(["cancel", "install", "cancel"]);
  });

  it("whose bytes are not their digest is refused loudly, and nothing launches", async () => {
    const who = owner();
    await e2b("/script", { signin: { "claude-code": 0 }, tampered: await runnerDigest() });
    const refused = await stub(who).start(start()).then(() => null,
                                                         (error: unknown) => error);
    expect(String(refused)).toMatch(/not its digest/);
    expect((await seen()).commands.map((command) => command.argv[1]))
      .toEqual(["install", "prepare"]);
  });

  it("of an older Worker is kept while a run lives, then the Worker's is adopted", async () => {
    const who = owner();
    const old = "0".repeat(64);
    const id = await bornUnder(who, old);
    // A run lives on the old runner: a joining run, and a cancel, keep it.
    await e2b("/script", { state: { live: 1, quiet: false } });
    let before = (await seen()).commands.length;
    await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null, network: null }));
    let commands = (await seen()).commands.slice(before);
    expect(commands.map((command) => [command.argv[1], command.runner])).toEqual([
      ["state", old], ["signin-check", old], ["launch", old]]);
    // Nothing lives: the next start installs the Worker's and adopts it, then runs on it.
    await e2b("/script", { state: { live: 0, quiet: true } });
    before = (await seen()).commands.length;
    await stub(who).start(start({ run: `run_${hex(32, "4")}`, tokens: null, network: null }));
    const digest = await runnerDigest();
    commands = (await seen()).commands.slice(before);
    // Installed, adopted, the row committed, then the adopted runner's own `prepare`.
    expect(commands.map((command) => [command.argv[1], command.runner])).toEqual([
      ["state", old], ["install", null], ["adopt", digest], ["prepare", digest],
      ["signin-check", digest], ["launch", digest]]);
    // Its `prepare` dropped the old runner's bytes; the Worker's alone stay.
    expect((await seen()).sandboxes.find((box) => box.id === id)!.runners).toEqual([digest]);
    // Adopted once: the next start asks nothing more.
    before = (await seen()).commands.length;
    await stub(who).start(start({ run: `run_${hex(32, "5")}`, tokens: null, network: null }));
    expect((await seen()).commands.slice(before).map((command) => command.argv[1]))
      .toEqual(["signin-check", "launch"]);
  });

  it("converges back on a rolled-back Worker's, the same way", async () => {
    // A sandbox on a newer runner than this Worker's (the Worker rolled back): adopted at
    // the first idle start, as any other.
    const who = owner();
    const newer = "f".repeat(64);
    await bornUnder(who, newer);
    await e2b("/script", { state: { live: 0, quiet: true } });
    const before = (await seen()).commands.length;
    await stub(who).start(start({ run: `run_${hex(32, "6")}`, tokens: null, network: null }));
    expect((await seen()).commands.slice(before).map((command) => command.runner))
      .toEqual([newer, null, ...Array(4).fill(await runnerDigest())]);
  });

  const rowRunner = (who: string) => runInDurableObject(stub(who), (_instance, state) =>
    state.storage.sql.exec<{ runner: string }>("SELECT runner FROM sandboxes").one().runner);

  it("never leaves the row naming bytes that are gone when an adoption's reply is lost",
     async () => {
    const who = owner();
    const old = "0".repeat(64);
    const id = await bornUnder(who, old);
    // `adopt` runs in the sandbox, but its answer never reaches the Worker.
    await e2b("/script", { state: { live: 0, quiet: true }, lost: "adopt" });
    expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null,
                                          network: null }))).toEqual({ started: true });
    // The row still names the old runner, whose bytes are all still there.
    expect(await rowRunner(who)).toBe(old);
    expect((await seen()).sandboxes.find((box) => box.id === id)!.runners)
      .toContain(old);
    expect((await seen()).commands.at(-1)!.runner).toBe(old);
    // The next start adopts it.
    await e2b("/script", { lost: null });
    await stub(who).start(start({ run: `run_${hex(32, "4")}`, tokens: null, network: null }));
    expect(await rowRunner(who)).toBe(await runnerDigest());
  });

  it("adopts the Worker's when the row's runner is gone from the sandbox", async () => {
    // The disk lost the row's runner (whatever did it): nothing can live on it.
    const who = owner();
    const id = await bornUnder(who, "0".repeat(64));
    await e2b("/runners", { id, runners: [] });
    await e2b("/script", { state: { live: 0, quiet: true } });
    expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null,
                                          network: null }))).toEqual({ started: true });
    expect(await rowRunner(who)).toBe(await runnerDigest());
  });

  it("starts on the runner it has when the Worker's cannot be installed, and tries again",
     async () => {
    const who = owner();
    const old = "0".repeat(64);
    await bornUnder(who, old);
    for (const fault of [{ room: 64 * 1024 }, { broken: "install" }, { broken: "adopt" }]) {
      await e2b("/script", { state: { live: 0, quiet: true }, room: null, broken: null,
                             ...fault });
      const before = (await seen()).commands.length;
      expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null,
                                            network: null }))).toEqual({ started: true });
      expect((await seen()).commands.slice(before).filter((command) =>
        command.argv[1] === "launch").map((command) => command.runner)).toEqual([old]);
      expect(await rowRunner(who)).toBe(old);
    }
    await e2b("/script", { room: null, broken: null });
    await stub(who).start(start({ run: `run_${hex(32, "4")}`, tokens: null, network: null }));
    expect(await rowRunner(who)).toBe(await runnerDigest());
  });

  it("runs the adopted runner's prepare, and only it, at a resume", async () => {
    const who = owner();
    const old = "0".repeat(64);
    await bornUnder(who, old);
    await e2b("/script", { state: { live: 0, quiet: true } });
    await stub(who).release({ lease_id: LEASE.lease_id });
    expect((await seen()).sandboxes[0]!.state).toBe("paused");
    const before = (await seen()).commands.length;
    await stub(who).start(start({ run: `run_${hex(32, "3")}` }));
    const digest = await runnerDigest();
    expect((await seen()).commands.slice(before).map((command) =>
      [command.argv[1], command.runner])).toEqual([
      ["state", old], ["install", null], ["adopt", digest], ["prepare", digest],
      ["signin-check", digest], ["launch", digest]]);
  });

  it("refuses a runner speaking a protocol this Worker does not, loudly", async () => {
    const who = owner();
    await bornUnder(who, "0".repeat(64));
    for (const protocol of [PROTOCOL - 1, PROTOCOL + 1, PROTOCOL + 5]) {
      await e2b("/script", { state: { live: 1, quiet: false }, protocol });
      const answer = await stub(who).start(start({ run: `run_${hex(32, "3")}`,
                                                   tokens: null, network: null }))
        .then((started) => started, (error: unknown) => refusalOf(error)?.code);
      expect(answer).toEqual(SPEAKS.includes(protocol) ? { started: true }
        : "sandbox_runner_protocol");
    }
  });

  for (const protocol of [PROTOCOL - 1, PROTOCOL + 5]) {
    it(`adopts its own over a runner nothing lives on, speaking protocol ${protocol}`,
       async () => {
      const who = owner();
      const old = "0".repeat(64);
      await bornUnder(who, old);
      await e2b("/script", { state: { live: 0, quiet: true }, protocol });
      const before = (await seen()).commands.length;
      expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null,
                                            network: null }))).toEqual({ started: true });
      const digest = await runnerDigest();
      expect((await seen()).commands.slice(before).map((command) =>
        [command.argv[1], command.runner])).toEqual([
        ["state", old], ["install", null], ["adopt", digest], ["prepare", digest],
        ["signin-check", digest], ["launch", digest]]);
    });
  }

  for (const protocol of [PROTOCOL, PROTOCOL - 1]) {
    it(`restarts a rebooted sandbox's runs under their runner only where it speaks its ${
      ""}protocol (${protocol})`, async () => {
      const who = owner();
      const old = "0".repeat(64);
      await bornUnder(who, old);
      await e2b("/script", { state: { live: 0, quiet: true }, pauseMode: "filesystem" });
      await stub(who).release({ lease_id: LEASE.lease_id });
      await e2b("/script", { protocol });
      const before = (await seen()).commands.length;
      const answer = await stub(who).start(start({ run: `run_${hex(32, "3")}`,
                                                   lease: { lease_id: hex(32, "f"), epoch: 2 } }))
        .then((started) => started, (error: unknown) => refusalOf(error)?.code);
      const commands = (await seen()).commands.slice(before).map((command) =>
        [command.argv[1], command.runner]);
      // Never adopted over: its runs restart under the runner that launched them, or, where
      // this Worker does not speak its protocol, nothing more is sent to it.
      if (SPEAKS.includes(protocol)) {
        expect(answer).toEqual({ started: true });
        expect(commands).toEqual([["state", old], ["prepare", old], ["recover", old],
                                  ["signin-check", old], ["launch", old]]);
      } else {
        expect(answer).toBe("sandbox_runner_protocol");
        expect(commands).toEqual([["state", old]]);
        // Resumed, so its row says it runs, and the look is armed for it: at once (its
        // resume's give-back owed).
        expect((await seen()).sandboxes[0]!.state).toBe("running");
        expect(await runInDurableObject(stub(who), (_instance, state) =>
          state.storage.sql.exec("SELECT paused FROM sandboxes").one().paused)).toBe(0);
        expect(await alarmOf(who)).toBe(Date.now());
      }
    });
  }

  for (const protocol of [PROTOCOL, PROTOCOL - 1]) {
    it(`goes on under a renewal's runner only where it speaks its protocol (${protocol})`,
       async () => {
      await control({ ...OPEN, ...NUMBERS, sandbox_concurrency_ceiling: 2 });
      const who = owner();
      const old = "0".repeat(64);
      const id = await bornUnder(who, old);
      await e2b("/script", { state: { live: 1, quiet: true } });
      await e2b("/age", { id, s: CEILING - WINDOW + 5 });
      // The renewal's pause lands and its resume is refused: a lease's run lives in it.
      await e2b("/script", { others: 1, refuseResume: true });
      await runDurableObjectAlarm(stub(who));
      expect((await seen()).sandboxes[0]!.state).toBe("paused");
      await e2b("/script", { refuseResume: false, protocol });
      const before = (await seen()).commands.length;
      const answer = await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null,
                                                   network: null }))
        .then((started) => started, (error: unknown) => refusalOf(error)?.code);
      const commands = (await seen()).commands.slice(before).map((command) =>
        [command.argv[1], command.runner]);
      if (SPEAKS.includes(protocol)) {
        expect(answer).toEqual({ started: true });
        expect(commands).toEqual([["state", old], ["prepare", old], ["renewed", old],
                                  ["signin-check", old], ["launch", old]]);
      } else {
        expect(answer).toBe("sandbox_runner_protocol");
        expect(commands).toEqual([["state", old]]);
        // Nothing more goes to it: no renewal is pending on it now.
        expect(await runInDurableObject(stub(who), (_instance, state) =>
          state.storage.sql.exec("SELECT renewing FROM sandboxes").one().renewing)).toBe(0);
      }
    });
  }

  /** Protocols this Worker does not speak: an older runner's, and a newer one's. */
  const FOREIGN = [PROTOCOL - 1, PROTOCOL + 5].filter((protocol) => !SPEAKS.includes(protocol));
  const rowOf = (who: string) => runInDurableObject(stub(who), (_instance, state) =>
    state.storage.sql.exec<{ kill_at: number | null }>("SELECT * FROM sandboxes").toArray());
  const failuresOf = (who: string) => runInDurableObject(stub(who), (_instance, state) =>
    state.storage.sql.exec<{ failures: number }>("SELECT failures FROM known").one().failures);
  const commandsSince = async (before: number) => (await seen()).commands.slice(before)
    .map((command) => [command.argv[1], command.runner]);

  for (const protocol of FOREIGN) {
    it(`reaps an idle sandbox whose runner speaks protocol ${protocol}, as any other`,
       async () => {
      const who = owner();
      const old = "0".repeat(64);
      const id = await bornUnder(who, old);
      await e2b("/script", { state: { live: 0, quiet: true }, protocol });
      await e2b("/age", { id, s: CEILING - WINDOW + 5 });
      const before = (await seen()).commands.length;
      await runDurableObjectAlarm(stub(who));
      // Asked `state` alone, outside the chain and on it: no quiet-wait, nothing renewed.
      expect(await commandsSince(before)).toEqual([["state", old], ["state", old]]);
      expect((await seen()).sandboxes[0]!.state).toBe("paused");
      expect(await failuresOf(who)).toBe(0);
      expect(await alarmOf(who)).toBeNull();
    });

    it(`pauses on release a sandbox nothing lives in on a runner speaking ${protocol}`,
       async () => {
      const who = owner();
      await bornUnder(who, "0".repeat(64));
      await e2b("/script", { state: { live: 0, quiet: true }, protocol });
      expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: true });
    });

    it(`runs a job living on a runner speaking protocol ${protocol} to its window's end, ${
      ""}then kills it`, async () => {
      const who = owner();
      const old = "0".repeat(64);
      const id = await bornUnder(who, old);
      await e2b("/script", { state: { live: 1, quiet: true }, protocol });
      await e2b("/age", { id, s: CEILING - WINDOW + 5 });
      const box = (await seen()).sandboxes[0]! as unknown as { startedAt: number };
      const endAt = box.startedAt + CEILING * 1000;
      let before = (await seen()).commands.length;
      // Busy: looked at again a lease's TTL on, as one before its window is, never at once.
      await armedAfter(() => runDurableObjectAlarm(stub(who)), () => alarmOf(who),
                       LEASE_TTL_S * 1000);
      // Asked `state` alone, never renewed nor paused, and killed at its window's end.
      expect(await commandsSince(before)).toEqual([["state", old], ["state", old]]);
      expect((await seen()).calls.filter((call) => /pause|connect/.test(call.path)))
        .toEqual([]);
      expect((await rowOf(who))[0]!.kill_at).toBe(endAt);
      // Looked at again inside its window: left running, never killed before its end.
      before = (await seen()).commands.length;
      await runDurableObjectAlarm(stub(who));
      expect(await commandsSince(before)).toEqual([["state", old], ["state", old]]);
      expect((await seen()).sandboxes[0]!.state).toBe("running");
      // E2B's own timeout pauses it at its end, its job with it, and the owner, its run's
      // heartbeat lapsed, releases the lease: the look, armed at once, kills it by its id.
      await e2b("/pause", { id });
      expect(await stub(who).release({ lease_id: LEASE.lease_id })).toEqual({ paused: true });
      expect(await alarmOf(who)).toBe(Date.now());
      await runDurableObjectAlarm(stub(who));
      const killed = await seen();
      expect(killed.sandboxes).toEqual([]);
      expect(killed.calls.filter((call) => call.method === "DELETE").map((call) => call.path))
        .toEqual([`/sandboxes/${id}`]);
      expect(await rowOf(who)).toEqual([]);
      expect(await failuresOf(who)).toBe(0);
      expect(await alarmOf(who)).toBeNull();
    });
  }

  it("kills one still running past its window's end, its time logged", async () => {
    const who = owner();
    const id = await bornUnder(who, "0".repeat(64));
    await e2b("/script", { state: { live: 1, quiet: true }, protocol: PROTOCOL + 5 });
    await runDurableObjectAlarm(stub(who));
    expect((await rowOf(who))[0]!.kill_at).not.toBeNull();
    // Its window's end passed, and E2B's own pause is not seen yet: time passing.
    await runInDurableObject(stub(who), (_instance, state) => state.storage.sql.exec(
      "UPDATE sandboxes SET kill_at = ?", Date.now() - 1));
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes.map((box) => box.id)).not.toContain(id);
    expect((await stub(who).meter({ after: 0 })).events.map((event) => event.kind))
      .toEqual(["start", "kill"]);
  });

  it("kills no sandbox a start made in place of a gone one for the gone one's window",
     async () => {
    const who = owner();
    const id = await bornUnder(who, "0".repeat(64));
    await e2b("/script", { state: { live: 1, quiet: true }, protocol: PROTOCOL + 5 });
    await runDurableObjectAlarm(stub(who));
    expect((await rowOf(who))[0]!.kill_at).not.toBeNull();
    // Gone from E2B unseen; a start makes another on this Worker's runner, and E2B's own
    // timeout pauses it, a lease's run in it, before any look reads it (E2B unreachable).
    await e2b("/gone", { id });
    await e2b("/script", { protocol: PROTOCOL, hold: "launch" });
    const started = stub(who).start(start({ run: `run_${hex(32, "2")}`,
                                            lease: { lease_id: hex(32, "e"), epoch: 2 } }));
    await seenOnce((state) => state.held.includes("launch"), "the start's launch");
    await e2b("/script", { down: 1_000_000 });
    await e2b("/release", {});
    expect(await started).toEqual({ started: true });
    const made = (await seen()).sandboxes[0]!.id;
    await e2b("/pause", { id: made });
    await e2b("/script", { down: 0 });
    await runDurableObjectAlarm(stub(who));
    // Resumed, its run going on.
    expect((await seen()).sandboxes.map((box) => [box.id, box.state])).toEqual([[made, "running"]]);
  });

  it("asks a paused sandbox's runner before its runs go on, and kills one it does not speak",
     async () => {
    // Paused by E2B's own timeout past its end, before any look read its runner: a lease's
    // run lives in it, so the look resumes it.
    const who = owner();
    const old = "0".repeat(64);
    const id = await bornUnder(who, old);
    await e2b("/script", { state: { live: 1, quiet: false }, protocol: PROTOCOL + 5 });
    await e2b("/age", { id, s: CEILING + 5 });
    await e2b("/pause", { id });
    const before = (await seen()).commands.length;
    const held = await reserved();  // the platform's line: other tests' sandboxes hold slots
    await runDurableObjectAlarm(stub(who));
    // Asked `state` and sent nothing more: no `prepare`, no `renewed`. The refusal is the
    // look's failure, logged.
    expect(await commandsSince(before)).toEqual([["state", old]]);
    expect(await failuresOf(who)).toBe(1);
    // The slot its resume held went back once it ran. The window it was found in is over: the
    // next look kills it.
    expect(await reserved()).toBe(held);
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes).toEqual([]);
    expect(await alarmOf(who)).toBeNull();
  });

  for (const failing of ["before its window", "in its window"]) {
    it(`looks at each sandbox on its own: one failing ${failing} stops no other's look`,
       async () => {
      await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
      const who = owner();
      await stub(who).start(start());
      await stub(who).start(start({ run: `run_${hex(32, "2")}`, authority: hex(64, "c"),
                                    lease: { lease_id: hex(32, "e"), epoch: 2 } }));
      const [broken, idle] = (await seen()).sandboxes;
      // The first sandbox's look fails (its runner's bytes are not their digest), on the chain
      // or, in its window, at its quiet look; the second's, idle in its window, pauses it.
      const old = "0".repeat(64);
      await e2b("/runners", { id: broken!.id, runners: [old] });
      await runInDurableObject(stub(who), (_instance, state) => state.storage.sql.exec(
        "UPDATE sandboxes SET runner = ? WHERE authority = 'owner'", old));
      await e2b("/script", { tampered: old });
      await e2b("/age", { id: idle!.id, s: CEILING - WINDOW + 5 });
      if (failing === "in its window") {
        await e2b("/age", { id: broken!.id, s: CEILING - WINDOW + 5 });
      }
      await armedAfter(() => runDurableObjectAlarm(stub(who)), () => alarmOf(who),
                       RETRY_SCHEDULE_MS[0]);
      const boxes = new Map((await seen()).sandboxes.map((box) => [box.id, box.state]));
      expect([boxes.get(broken!.id), boxes.get(idle!.id)]).toEqual(["running", "paused"]);
      expect(await failuresOf(who)).toBe(1);
    });
  }

  it("names a runner whose bytes are not their digest for the founder", async () => {
    const who = owner();
    await e2b("/script", { signin: { "claude-code": 0 }, tampered: await runnerDigest() });
    const refused = await stub(who).start(start()).then(() => null,
                                                         (error: unknown) => error);
    expect(refusalOf(refused)?.code).toBe("sandbox_runner_mismatch");
  });

  it("looks on when a start adopted another runner under its quiet look", async () => {
    const who = owner();
    const old = "0".repeat(64);
    const id = await bornUnder(who, old);
    await e2b("/age", { id, s: CEILING - WINDOW + 5 });
    // The look's quiet-wait is held, and answered once a start adopted and dropped the old.
    await e2b("/script", { state: { live: 0, quiet: true }, hold: "quiet-wait" });
    const look = runDurableObjectAlarm(stub(who));
    await seenOnce((state) => state.held.includes("quiet-wait"), "the look's quiet-wait");
    await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null, network: null }));
    await e2b("/release", {});
    await look;
    expect((await seen()).commands.some((command) => command.argv[1] === "quiet-wait"
                                        && command.runner === old)).toBe(true);
    // No failed look counted: nothing was unreachable.
    expect(await runInDurableObject(stub(who), (_instance, state) => state.storage.sql
      .exec<{ failures: number }>("SELECT failures FROM known").one().failures)).toBe(0);
  });
});

describe("a template move", () => {
  const OLD = "an-older-template:t1";
  const CLIENT = "c".repeat(64);
  /** Each start that opens a lease, on a lease of its own. */
  let opened = 4;
  const leaseOf = () => opened.toString(16).padStart(32, "0");
  const opening = (over: Partial<SandboxStart> = {}) => {
    opened += 1;
    return start({ run: `run_${leaseOf()}`, lease: { lease_id: leaseOf(), epoch: opened },
                   ...over });
  };
  /** The authority's row, as kept. */
  const rowOf = (who: string, authority = "owner") => runInDurableObject(stub(who),
    (_instance, state) => state.storage.sql.exec("SELECT * FROM sandboxes WHERE authority = ?",
                                                 authority).toArray()[0] as Record<string, unknown>);
  /** Rows' columns set, as time or an older Worker would have left them. */
  const setRow = (who: string, set: string, ...values: unknown[]) =>
    runInDurableObject(stub(who), (_instance, state) => {
      state.storage.sql.exec(`UPDATE sandboxes SET ${set}`, ...values as SqlStorageValue[]);
    });
  /** The look run now, and the moves due after it. */
  const look = async (who: string) => {
    await runInDurableObject(stub(who), (_instance, state) =>
      state.storage.setAlarm(Date.now() + 3_600_000));
    return runDurableObjectAlarm(stub(who));
  };

  /**
   * A sandbox made by a start and released, paused with nothing living in it past its quiet
   * window, its row then marked made from `from` (null: before rows named a template): its id.
   */
  async function madeFrom(who: string, from: string | null): Promise<string> {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    await stub(who).start(start());
    await stub(who).release({ lease_id: LEASE.lease_id });
    await setRow(who, "template = ?, move_after = 0", from);
    return (await seen()).sandboxes[0]!.id;
  }

  /** What the fake ran in `id` from `after` on: each command's name. */
  const ranIn = (state: Seen, id: string, after = 0) => state.commands.slice(after)
    .filter((command) => command.sandbox === id).map((command) => command.argv[1]);

  /** The console's errors while `act` runs, each its first part. */
  async function errorsOf(act: () => Promise<unknown>): Promise<string[]> {
    const logged = vi.spyOn(console, "error");
    try {
      await act();
      return logged.mock.calls.map((call) => String(call[0]));
    } finally {
      logged.mockRestore();
    }
  }

  it("never moves in a start: the run goes on at once in the sandbox it finds, and the look " +
     "moves that sandbox once it has been paused with nothing in it for its quiet window, one " +
     "sandbox running at a time", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    let before = (await seen()).commands.length;
    expect(await stub(who).start(opening())).toEqual({ started: true });
    let state = await seen();
    expect(state.sandboxes.map((box) => box.id)).toEqual([old]);
    expect(ranIn(state, old, before)).not.toContain("carry-out");
    await stub(who).release({ lease_id: leaseOf() });
    // Paused a moment ago: no move inside its quiet window, half an hour, and the look armed
    // for its end.
    before = (await seen()).commands.length;
    await look(who);
    expect(ranIn(await seen(), old, before)).not.toContain("carry-out");
    expect(await alarmOf(who)).toBeGreaterThan(Date.now() + 29 * 60_000);
    await setRow(who, "move_after = 0");
    expect(await look(who)).toBe(true);
    state = await seen();
    // The old one is gone; the new one, from the pin, holds the carry, paused, idle.
    expect(state.sandboxes).toHaveLength(1);
    const made = state.sandboxes[0]!;
    expect(made.id).not.toBe(old);
    expect(made).toMatchObject({ state: "paused", template: env.E2B_TEMPLATE, secure: true });
    expect(state.files[`${made.id}:carried`]).toBe(`carry of ${old}`);
    // The old one woken, carried out and its archive dropped, never prepared: nothing of the
    // owner's runs in it, and whatever next resumes it prepares it. The new one given the
    // carry, never prepared here either: its next resume prepares it. Never two of them
    // running (the old one paused before the create).
    expect(ranIn(state, old, before)).toEqual(["carry-out", "carry-drop"]);
    expect(await rowOf(who)).toMatchObject({ prepared: 0 });
    expect(ranIn(state, made.id, before)).toEqual(["install", "carry-in"]);
    const order = state.calls.filter((call) => call.method === "POST"
      && (call.path === "/v2/sandboxes" || call.path.endsWith("/pause")))
      .map((call) => call.path).slice(-3);
    expect(order).toEqual([`/sandboxes/${old}/pause`, "/v2/sandboxes",
                           `/sandboxes/${made.id}/pause`]);
    expect(state.files[`${old}:${CARRY_FILE}`]).toBeUndefined();
    expect(made.network.allowOut.at(-1)).toBe(EGRESS_HOST);
    expect(await rowOf(who)).toMatchObject({ sandbox_id: made.id, template: env.E2B_TEMPLATE,
                                              prepared: 0, move_to: null });
    // The meter: the old one resumed and paused, the new one started and paused; the old one's
    // kill adds no time, its time having ended at its pause.
    const read = await stub(who).meter({ after: 0 });
    expect(read.events.map((event) => event.kind).slice(-4))
      .toEqual(["resume", "pause", "start", "pause"]);
    // The next start resumes the new one, prepares it and runs in it; nothing moves again.
    before = (await seen()).commands.length;
    expect(await stub(who).start(opening())).toEqual({ started: true });
    await stub(who).release({ lease_id: leaseOf() });
    await setRow(who, "move_after = 0");
    await look(who);
    state = await seen();
    expect(state.sandboxes.map((box) => box.id)).toEqual([made.id]);
    const ran = ranIn(state, made.id, before);
    expect(ran.indexOf("prepare")).toBeGreaterThanOrEqual(0);
    expect(ran.indexOf("prepare")).toBeLessThan(ran.indexOf("launch"));
    expect(ran).not.toContain("carry-out");
  });

  it("hands its steps a bound that holds their measured worst, and that bound and two " +
     "resuming starts' own steps after it inside a start's lease", async () => {
    // The measurements as they state them, written here rather than read from the code: the old
    // sandbox's resume (895 ms, `e2b-resume-measurement.md`), two pauses (705 ms each), the new
    // one's create (1,078 ms, `sandbox-probe.md`), the walk of 100,000 workspace files (1,050
    // ms) and a carry's pack at its cap (50 ms, the decision file), and 20 other calls at the
    // slowest full request (480 ms); a failed move's finish (three pauses, six calls: 4,995 ms);
    // a resuming start's own steps (a resume, a `prepare` of 7 s, twelve calls: 13,655 ms).
    const STEPS_MS = 895 + 2 * 705 + 1_078 + 1_050 + 50 + 20 * 480;
    const FINISH_MS = 3 * 705 + 6 * 480;
    const START_MS = 895 + 7_000 + 12 * 480;
    const TRANSIT_MS = 480;
    const who = owner();
    await madeFrom(who, OLD);
    const before = Date.now();
    await look(who);
    const commands = (await seen()).commands;
    const carryOut = commands.find((command) => command.argv[1] === "carry-out")!;
    const carryIn = commands.find((command) => command.argv[1] === "carry-in")!;
    // Each carry command's budget is its step's deadline less a request's transit.
    const steps = Number(carryIn.argv[3]) + TRANSIT_MS;
    // Every step fits before the steps' deadline, with a fifth to spare.
    expect(steps).toBeGreaterThanOrEqual(STEPS_MS * 1.25);
    // `carry-out`'s own budget holds twice the measured walk, and the pack.
    expect(Number(carryOut.argv[3])).toBeGreaterThanOrEqual(2 * 1_050 + 50);
    // And two resuming starts that wait for the whole move, finish and all, still start in a
    // lease.
    expect(steps + FINISH_MS + 2 * START_MS).toBeLessThanOrEqual(LEASE_TTL_S * 1000);
  });

  it("moves a sandbox made before rows named a template, once", async () => {
    const who = owner();
    const old = await madeFrom(who, null);
    await look(who);
    const made = (await seen()).sandboxes;
    expect(made.map((box) => box.id)).not.toContain(old);
    const before = (await seen()).commands.length;
    await look(who);
    expect((await seen()).sandboxes.map((box) => box.id)).toEqual([made[0]!.id]);
    expect((await seen()).commands.slice(before).map((command) => command.argv[1]))
      .not.toContain("carry-out");
  });

  it("holds a start that comes mid-move on the chain, then runs it in the sandbox the move " +
     "made, prepared first: no run meets a sandbox being moved", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { hold: "carry-out" });
    const moving = look(who);
    await seenOnce((state) => state.held.includes("carry-out"), "the move's carry-out held");
    const starting = stub(who).start(opening());
    await e2b("/release", {});
    await moving;
    expect(await starting).toEqual({ started: true });
    const state = await seen();
    const made = state.sandboxes.find((box) => box.id !== old)!;
    expect(state.sandboxes.map((box) => box.id)).not.toContain(old);
    const ran = ranIn(state, made.id);
    expect(ran.indexOf("prepare")).toBeGreaterThan(ran.indexOf("carry-in"));
    expect(ran.indexOf("prepare")).toBeLessThan(ran.indexOf("launch"));
  });

  it("marks a sandbox unprepared before its resume is sent: one whose resume's answer is lost " +
     "is prepared by the start that next finds it running, before anything launches", async () => {
    const who = owner();
    await madeFrom(who, env.E2B_TEMPLATE);
    // E2B resumes it, and its answer is lost (as one cut at a deadline is).
    await e2b("/script", { connectLost: true });
    const { got } = await faulted(() => stub(who).start(opening()));
    expect(got).toBe("sandbox_start_failed");
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    expect(await rowOf(who)).toMatchObject({ prepared: 0 });
    const before = (await seen()).commands.length;
    expect(await stub(who).start(opening())).toEqual({ started: true });
    const ran = (await seen()).commands.slice(before).map((command) => command.argv[1]);
    expect(ran.indexOf("prepare")).toBeGreaterThanOrEqual(0);
    expect(ran.indexOf("prepare")).toBeLessThan(ran.indexOf("launch"));
  });

  it("pauses the old sandbox again when its resume's answer is lost mid-move, and counts the " +
     "try", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { connectLost: true });
    await look(who);
    const state = await seen();
    expect(state.sandboxes.map((box) => [box.id, box.state])).toEqual([[old, "paused"]]);
    expect(await rowOf(who)).toMatchObject({ sandbox_id: old, paused: 1, prepared: 0,
                                              move_tries: 1 });
  });

  for (const fault of [{ broken: "carry-out" }, { lost: "carry-out" }, { broken: "carry-in" },
                       { lost: "carry-in" }, { broken: "install" }]) {
    it(`leaves the old sandbox paused and whole when the move fails (${JSON.stringify(fault)}), ` +
       "the new one killed and the archive dropped, and backs off", async () => {
      const who = owner();
      const old = await madeFrom(who, OLD);
      await e2b("/script", fault);
      expect((await errorsOf(() => look(who))).some((line) => line.startsWith(
        "sandbox_move_failed: the owner sandbox stays where it is, paused with everything it " +
        "had (try 1)"))).toBe(true);
      let state = await seen();
      expect(state.sandboxes.map((box) => [box.id, box.state])).toEqual([[old, "paused"]]);
      expect(state.files[`${old}:${CARRY_FILE}`]).toBeUndefined();
      expect(await rowOf(who)).toMatchObject({ sandbox_id: old, move_to: null, paused: 1 });
      // Backing off: the next look moves nothing, and carries nothing out.
      await e2b("/script", { broken: null, lost: null });
      const before = state.commands.length;
      await look(who);
      state = await seen();
      expect(state.sandboxes.map((box) => box.id)).toEqual([old]);
      expect(state.commands.slice(before).map((command) => command.argv[1]))
        .not.toContain("carry-out");
      // Past it (and past its token's window), the next look moves it.
      await setRow(who, "move_after = 0, move_tag_until = 0");
      await look(who);
      expect((await seen()).sandboxes.map((box) => box.id)).not.toContain(old);
    });
  }

  it("counts every try that ends short of the move, each backing off past its quiet window, " +
     "and names it stuck from its third", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { carryBytes: 64 * 1024 * 1024 });
    const resumes = async () => (await stub(who).meter({ after: 0 })).events
      .filter((event) => event.kind === "resume").length;
    const before = await resumes();
    for (const tries of [1, 2, 3]) {
      const errors = await errorsOf(() => look(who));
      expect(errors.some((line) => line.startsWith(
        `sandbox_move_failed: the owner sandbox stays where it is, paused with everything it had ${
          ""}(try ${tries}): its carry is`))).toBe(true);
      expect(errors.some((line) => line.startsWith("sandbox_move_stuck:"))).toBe(tries >= 3);
      // Its back-off kept: the old one paused, whole, nothing made, one resume a try, and the
      // next try no sooner than the quiet window from its pause.
      const row = await rowOf(who);
      expect(row).toMatchObject({ sandbox_id: old, move_tries: tries, paused: 1 });
      expect(row["move_after"] as number).toBeGreaterThan(Date.now() + 29 * 60_000);
      expect(await resumes()).toBe(before + tries);
      await look(who);
      expect(await resumes()).toBe(before + tries);
      await setRow(who, "move_after = 0");
    }
    expect((await seen()).sandboxes.map((box) => box.id)).toEqual([old]);
  });

  it("counts a carry-out past its own share as a failed try", async () => {
    // The Worker's deadlines run on the test's timers, so its share passes as the test says.
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: Date.now() });
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { hold: "carry-out" });
    const moving = look(who);
    await seenOnce((state) => state.held.includes("carry-out"), "the move's carry-out held");
    // Held past its share: the Worker's call is cut there, and the try ends short, its finish
    // dropping the archive while the carry-out is still held.
    vi.advanceTimersByTime(CARRY_OUT_MS);
    await seenOnce((state) => state.commands.some((command) => command.sandbox === old
      && command.argv[1] === "carry-drop"), "the finish's carry-drop");
    await e2b("/release", {});
    await moving;
    expect(await rowOf(who)).toMatchObject({ sandbox_id: old, move_tries: 1, paused: 1 });
    expect((await seen()).sandboxes.map((box) => [box.id, box.state])).toEqual([[old, "paused"]]);
  });

  it("leaves no sandbox unnamed when the create's reply never comes", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    // E2B makes the sandbox, and its answer is lost (as a create cut at the deadline is).
    await e2b("/script", { createLost: true });
    await look(who);
    const state = await seen();
    expect(state.sandboxes.map((box) => box.id)).toEqual([old]);
    // Its token kept for its create's window, so one E2B places late is found too; past it, a
    // list that finds nothing lets it go.
    const row = await rowOf(who);
    expect(row).toMatchObject({ sandbox_id: old, move_to: null });
    expect(row["move_tag"]).toMatch(/^[0-9a-f]{32}$/);
    // The slot its wake owed is given back within the move, so nothing arms a look at once:
    // the one look armed is the token's, past its create's window.
    expect(await runInDurableObject(stub(who), (_instance, state) =>
      state.storage.sql.exec("SELECT sandbox_id FROM owed").toArray())).toEqual([]);
    expect(await alarmOf(who)).toBeGreaterThan(Date.now() + LEASE_TTL_S * 1000 / 2);
    await setRow(who, "move_tag_until = 0, move_after = ?", Date.now() + 3_600_000);
    await look(who);
    expect(await rowOf(who)).toMatchObject({ move_tag: null, move_tag_until: null });
  });

  it("keeps the new sandbox, never the old, when the old one's kill answers lost", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { killLost: true });
    await look(who);
    const state = await seen();
    expect(state.sandboxes).toHaveLength(1);
    const made = state.sandboxes[0]!;
    expect(made.id).not.toBe(old);
    expect(state.files[`${made.id}:carried`]).toBe(`carry of ${old}`);
    expect(await rowOf(who)).toMatchObject({ sandbox_id: made.id });
    await look(who);
    expect(await runInDurableObject(stub(who), (_instance, s) =>
      s.storage.sql.exec("SELECT sandbox_id FROM retiring").toArray())).toEqual([]);
  });

  it("kills a sandbox a move made that no row names yet, its object having ended under it",
     async () => {
    const who = owner();
    await madeFrom(who, OLD);
    const { id: made } = await e2b("/stray", { metadata: { ta_owner: "x" } }) as { id: string };
    await setRow(who, "move_to = ?, move_after = ?", made, Date.now() + 3_600_000);
    await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null, network: null }));
    expect((await seen()).sandboxes.map((box) => box.id)).not.toContain(made);
    expect(await rowOf(who)).toMatchObject({ move_to: null });
  });

  it("makes no move without its turn and room in the platform's line, renewals' held slots " +
     "counted, and counts the try", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    await e2b("/script", { others: NUMBERS.sandbox_concurrency_ceiling - 1 });
    await slots().reserve("sbx-renewing");
    try {
      await look(who);
    } finally {
      await slots().unreserve("sbx-renewing");
    }
    const state = await seen();
    expect(state.sandboxes.map((box) => [box.id, box.state])).toEqual([[old, "paused"]]);
    expect(state.calls.filter((call) => call.path.endsWith("/connect"))).toHaveLength(0);
    expect(await rowOf(who)).toMatchObject({ move_tries: 1 });
  });

  it("arms no look for a sandbox a lease runs in, and moves nothing a lease runs in",
     async () => {
    const who = owner();
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    await stub(who).start(start());
    await setRow(who, "template = ?", OLD);
    await stub(who).start(start({ run: `run_${hex(32, "3")}`, tokens: null, network: null }));
    // The look is armed for the run's idle reap, a lease's TTL on, never at alarm speed.
    expect(await alarmOf(who)).toBeGreaterThan(Date.now() + LEASE_TTL_S * 1000 / 2);
    await look(who);
    expect((await seen()).commands.map((command) => command.argv[1])).not.toContain("carry-out");
  });

  it("makes no move while another sandbox of the owner's needs the look within its bound",
     async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    // A client's sandbox, live, its renewal window ten seconds off.
    await e2b("/script", { state: { live: 1, quiet: false } });
    await stub(who).start(opening({ authority: CLIENT }));
    const client = (await rowOf(who, CLIENT))["sandbox_id"] as string;
    await e2b("/age", { id: client, s: CEILING - WINDOW - 10 });
    await look(who);
    expect(ranIn(await seen(), old)).not.toContain("carry-out");
    expect(await rowOf(who)).toMatchObject({ sandbox_id: old });
  });

  it("makes no move after a look that failed", async () => {
    const who = owner();
    const old = await madeFrom(who, OLD);
    // A client's sandbox, live, far from its window, whose runner's `state` fails: the look at
    // it fails, and no move follows that look.
    await e2b("/script", { state: { live: 1, quiet: false } });
    await stub(who).start(opening({ authority: CLIENT }));
    await e2b("/script", { broken: "state" });
    await look(who);
    await e2b("/script", { broken: null });
    expect(ranIn(await seen(), old)).not.toContain("carry-out");
  });
});

describe("a sign-in", () => {
  const SI = `si_${"5".repeat(32)}`;
  const ROUTE = `v1.k1.${"s".repeat(16)}.${"s".repeat(43)}`;
  function signin(over: Record<string, unknown> = {}) {
    return { id: SI, engine: "codex", mode: "in" as const, authority: "owner",
             lease: LEASE, tokens: start().tokens, network: NETWORK as never,
             hosts: ["auth.openai.com", "api.openai.com"], route: ROUTE, urls: signinUrls(SI),
             ...over };
  }

  it("retains the retry when a sign-in peer can leave before the wait reply", async () => {
    const first = owner();
    const peer = owner();
    const wait = { started: false, code: "sandbox_waiting" };
    await e2b("/script", { full: true });
    expect(await stub(first).start(start(ON_KEY))).toEqual(wait);
    expect(await stub(peer).signin(signin() as never)).toEqual(wait);
    await e2b("/script", { full: false, busyInfo: true });
    await env.SLOTS_GATE.arm({ method: "retry", hold: "after" });
    const reply = stub(first).start(start(ON_KEY));
    try {
      expect(await polled(() => env.SLOTS_GATE.held(), held => held.length > 0)).toHaveLength(1);
      // Neither owner has a held run until the answer lands. Drain any handoff now.
      if ((await seen()).rings.some(r => r.owner === peer)) {
        await stub(peer).unwait();
        await rung(first);
      }
      if ((await seen()).rings.some(r => r.owner === first)) {
        await stub(first).unwait();
      }
    } finally {
      await env.SLOTS_GATE.release();
      expect(await reply).toEqual(wait);
    }
    expect(await turn("nobody")).toBe(false);
    await slots().freed();
    await rung(peer);
    await stub(peer).unwait();
    await rung(first);
    expect(await stub(first).start(start(ON_KEY))).toEqual({ started: true });
  });

  it("wakes both waiting runs when a separate sign-in takes the first turn then fails",
     async () => {
    const first = owner();
    const next = owner();
    await e2b("/script", { full: true });
    const wait = { started: false, code: "sandbox_waiting" };
    for (const who of [first, next]) {
      expect(await stub(who).start(start(ON_KEY))).toEqual(wait);
    }
    await e2b("/script", { full: false, down: 1 });
    const { got } = await faulted(() => stub(first).signin(signin() as never));
    expect(got).toBe("sandbox_start_failed");
    expect(await turn(next)).toBe(true);
    // Drive admission from the queue deliveries alone, without retrying the sign-in.
    await rung(next);
    await rung(first);
    const rings = (await seen()).rings.filter(r => r.owner === first || r.owner === next);
    expect(rings.map(r => r.owner).sort()).toEqual([first, next].sort());
    for (const ring of rings) {
      expect(await stub(ring.owner).start(start(ON_KEY))).toEqual({ started: true });
    }
    expect((await seen()).sandboxes).toHaveLength(2);
  });

  it("starts the record's login in the authority's sandbox, the hosts it hands let out",
     async () => {
    const who = owner();
    expect(await stub(who).signin(signin() as never)).toEqual({ started: true });
    const state = await seen();
    const box = state.sandboxes[0]!;
    expect(box.network.allowOut).toEqual(["api.openai.com", "auth.openai.com", "github.com",
                                          EGRESS_HOST]);
    // The sandbox a sign-in first makes carries its route, so its lifecycle events reach the
    // owner's object as a run's sandbox's do.
    expect(box.metadata["ta_route"]).toBe(ROUTE);
    expect(state.commands.map((command) => command.argv.slice(1, 3))).toEqual([
      ["install", await runnerDigest()], ["prepare", "1.1.1.1"], ["login-launch", SI]]);
    const doc = JSON.parse(state.files[`${box.id}:${inboxDoc(SI)}`]!);
    expect(doc).toEqual({ id: SI, engine: "codex", mode: "in",
                          authority: "owner", urls: signin().urls });
    expect(shapeProblems(doc, spokenShape("signin", SPEAKS))).toEqual([]);
    // A sign-in's start that opens the lease hands the runner the same two tokens, no more.
    const leaseFile = state.files[`${box.id}:${LEASE_FILE}`]!;
    expect(JSON.parse(leaseFile).tokens).toEqual({ runner_token: "d".repeat(64),
                                                   sync_token: "sync" });
    expect(leaseFile).not.toContain(EGRESS_TOKEN);
    // A sign-in in progress keeps the sandbox leased: its look is the idle one, not a reap.
    expect(await alarmOf(who)).not.toBeNull();
  });

  it("hands a pasted code to the live sign-in, and stops it", async () => {
    const who = owner();
    await stub(who).signin(signin({ engine: "claude-code" }) as never);
    expect(await stub(who).signinInput({ authority: "owner", id: SI, code: "abc#d" }))
      .toEqual({ delivered: true });
    const state = await seen();
    const box = state.sandboxes[0]!;
    expect(state.files[`${box.id}:${inboxCode(SI)}`]).toBe("abc#d");
    expect(state.commands.at(-1)!.argv.slice(1)).toEqual(["login-input", SI]);
    expect(await stub(who).signinCancel({ authority: "owner", id: SI }))
      .toEqual({ cancelled: true });
    expect((await seen()).commands.at(-1)!.argv.slice(1)).toEqual(["login-cancel", SI]);
    // No sandbox running in a client's name: nothing to hand a code to.
    expect(await stub(who).signinInput({ authority: "c".repeat(64), id: SI, code: "x" }))
      .toEqual({ delivered: false });
  });

  it("drops a pasted code whose hand-over failed: it never rests on disk",
     async () => {
    const who = owner();
    await stub(who).signin(signin({ engine: "claude-code" }) as never);
    await e2b("/script", { broken: "login-input" });
    const failed = await stub(who).signinInput({ authority: "owner", id: SI, code: "abc#d" })
      .then(() => null, (error: unknown) => error);
    expect(failed).toBeInstanceOf(Error);
    expect((await seen()).commands.slice(-2).map((command) => command.argv.slice(1)))
      .toEqual([["login-input", SI], ["login-drop", SI]]);
  });

  it("waits its turn in the line as a start does", async () => {
    await e2b("/script", { full: true });
    const who = owner();
    expect(await stub(who).signin(signin() as never)).toEqual({ started: false,
                                                                code: "sandbox_waiting" });
    expect([await turn(who), await turn("nobody")]).toEqual([true, false]);
  });

  it("refuses a sign-in that is not one: its id, its hosts, plain HTTP", async () => {
    const who = owner();
    for (const bad of [signin({ id: "run_x" }), signin({ hosts: undefined }),
                       signin({ route: undefined }), signin({ route: "a route" }),
                       signin({ urls: { events: `http://${EGRESS_HOST}/x`,
                                        signin: start().urls.signin } })]) {
      const { got, causes } = await faulted(() => stub(who).signin(bad as never));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/a sign-in names its id/);
    }
    expect((await seen()).sandboxes).toEqual([]);
  });
});

describe("an erasure", () => {
  it("kills every sandbox of the owner, paused and strays included, and forgets the owner",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 0, quiet: true } });
    const who = owner();
    await stub(who).start(start());
    const client = hex(64, "c");
    await stub(who).start(start({ run: `run_${hex(32, "7")}`, authority: client,
                                  lease: { lease_id: hex(32, "7"), epoch: 1 } }));
    await stub(who).release({ lease_id: LEASE.lease_id });
    // Both authorities' sandboxes carry the owner's one tag, and a stray under it is theirs.
    const tags = new Set((await seen()).sandboxes.map((box) => box.metadata["ta_owner"]));
    expect(tags.size).toBe(1);
    const stray = await e2b("/stray", { metadata: { ta_owner: [...tags][0]! } });
    const other = owner();
    await stub(other).start(start());
    await e2b("/script", { full: true });
    await stub(who).start(start({ run: `run_${hex(32, "8")}`, tokens: null,
                                  network: null, authority: hex(64, "9") }));
    expect(await env.SANDBOXES.get(env.SANDBOXES.idFromName(who)).erase())
      .toEqual({ killed: 3 });
    const left = (await seen()).sandboxes;
    expect(left.map((box) => box.id)).not.toContain(stray["id"]);
    expect(left).toHaveLength(1);  // the other owner's alone
    expect(await turn("nobody")).toBe(true);  // it left the line; the other never waited
    expect(await runInDurableObject(stub(who), (_i, state) => state.storage.sql
      .exec("SELECT COUNT(*) AS n FROM sandboxes").one().n)).toBe(0);
    expect(await alarmOf(who)).toBeNull();
  });
});

describe("whose sandboxes a call reaches", () => {
  const entry = () => new Sandbox(createExecutionContext(), env as never);
  const rows = (who: string) => runInDurableObject(stub(who), (_i, state) => state.storage.sql
    .exec("SELECT COUNT(*) AS n FROM sandboxes").one().n);

  it("is the call's owner's alone: the entry reaches that owner's control, which acts for " +
     "the owner it is named by", async () => {
    await e2b("/script", { signin: { "claude-code": 0 } });
    const who = owner();
    const other = owner();
    expect(await entry().start(who, start())).toEqual({ started: true });
    const [box] = (await seen()).sandboxes;
    expect(box!.metadata["ta_owner"]).toBe(sha256Hex(`ta_owner\n${who}`).slice(0, 32));
    expect([await rows(who), await rows(other)]).toEqual([1, 0]);
    expect(await entry().erase(other)).toEqual({ killed: 0 });
    expect((await seen()).sandboxes.map((each) => each.state)).toEqual(["running"]);
    // Out of the line: the one waiting leaves it, and the other never joined it.
    await e2b("/script", { full: true });
    expect(await entry().start(who, start({ run: `run_${hex(32, "2")}`,
                                            authority: hex(64, "c") })))
      .toEqual({ started: false, code: "sandbox_waiting" });
    await entry().unwait(other);
    expect(await turn("nobody")).toBe(false);
    await entry().unwait(who);
    expect(await turn("nobody")).toBe(true);
  });

  it("is none from a control reached by no owner's name", async () => {
    const who = owner();
    const nameless = [env.SANDBOXES.newUniqueId(),
                      env.SANDBOXES.idFromString(env.SANDBOXES.idFromName(who).toString())];
    const refused = (call: Promise<unknown>) => call.then(() => null, (error: unknown) => error);
    for (const id of nameless) {
      const { got, causes } = await faulted(() => env.SANDBOXES.get(id).start(start()));
      expect(got).toBe("sandbox_start_failed");
      expect(String(causes)).toMatch(/not named by an owner/);
      expect(String(await refused(env.SANDBOXES.get(id).erase())))
        .toMatch(/not named by an owner/);
    }
    expect((await seen()).sandboxes).toEqual([]);
  });
});

describe("the schema", () => {
  it("is each object's migrations, applied once, each one's digest kept: an applied one " +
     "changed since stops the object", async () => {
    const who = owner();
    await stub(who).start(start());
    const kept = (state: DurableObjectState) => state.storage.sql
      .exec("SELECT version, sha256 FROM schema_digests").toArray();
    const digests = (migrations: readonly (readonly string[])[]) =>
      migrations.map((each, i) => ({ version: i + 1, sha256: migrationDigest(each) }));
    await runInDurableObject(stub(who), (_instance, state) => {
      expect(kept(state)).toEqual(digests(CONTROL_MIGRATIONS));
      const edited = [[...CONTROL_MIGRATIONS[0]!, "CREATE TABLE probe (n INTEGER)"],
                      ...CONTROL_MIGRATIONS.slice(1)];
      expect(() => migrate(state.storage, edited, CONTROL_LOCK)).toThrow(MIGRATION_CHANGED);
    });
    const line = env.LINE.getByName(SLOTS);
    await line.turn("nobody");
    await runInDurableObject(line, (_instance, state) => {
      expect(kept(state)).toEqual(digests(SLOTS_MIGRATIONS));
    });
    // An erasure deletes the storage whole, and the schema is made again from its migrations.
    await stub(who).erase();
    await runInDurableObject(stub(who), (_instance, state) => {
      expect(kept(state)).toEqual(digests(CONTROL_MIGRATIONS));
    });
  });

  it("is each object's born at its lock as one of migration 1 is migrated: the same schema in " +
     "rowid order, rows, sequence, version and digests", async () => {
    // Both in one object, so nothing its start writes tells them apart (`madeOf`).
    const same = (state: DurableObjectState, migrations: readonly Migration[],
                  lock: MigrationLock) => {
      migratedAfresh(state.storage, migrations, lock);
      const born = madeOf(state.storage.sql);
      expect(born.rows["schema_digests"]).toHaveLength(migrations.length);
      migratedAfresh(state.storage, migrations.slice(0, 1), { deployed: [], born: [] });
      expect(migrate(state.storage, migrations, lock)).toBe(migrations.length);
      expect(madeOf(state.storage.sql)).toEqual(born);
    };
    await runInDurableObject(stub(owner()), (_instance, state) =>
      same(state, CONTROL_MIGRATIONS, CONTROL_LOCK));
    await runInDurableObject(env.LINE.getByName(`line-${crypto.randomUUID()}`),
                             (_instance, state) => same(state, SLOTS_MIGRATIONS, SLOTS_LOCK));
  });
});

describe("the network", () => {
  const updates = async () => (await seen()).calls
    .filter((call) => call.method === "PUT" && call.path.endsWith("/network")).length;

  it("is widened to vendor hosts only when it lists names, the egress door last", async () => {
    await e2b("/script", { signin: { "claude-code": 0, gemini: 0 } });
    const who = owner();
    expect(await stub(who).start(start())).toEqual({ started: true });
    const hosts = (await seen()).sandboxes[0]!.network.allowOut;
    expect(hosts.at(-1)).toBe(EGRESS_HOST);
    expect(hosts).toEqual(expect.arrayContaining(["claude.ai", "github.com"]));
    // A joining run whose vendor's hosts are listed already leaves the network as it is.
    expect(await stub(who).start(start({ run: `run_${hex(32, "2")}`, tokens: null,
                                        network: null }))).toEqual({ started: true });
    expect(await updates()).toBe(0);
  });

  it("is left as it is when it lets every name out", async () => {
    await e2b("/script", { signin: { "claude-code": 0, gemini: 0 } });
    const open = { ...NETWORK, network: { ...NETWORK.network, allowOut: ["*", EGRESS_HOST] } };
    const who = owner();
    expect(await stub(who).start(start({ network: open as never })))
      .toEqual({ started: true });
    expect((await seen()).sandboxes[0]!.network.allowOut)
      .toEqual(["*", EGRESS_HOST]);
    expect(await stub(who).start(start({ run: `run_${hex(32, "2")}`, ...GEMINI,
                                        tokens: null, network: null })))
      .toEqual({ started: true });
    expect(await updates()).toBe(0);
  });

  it("hands prepare the network's own resolvers, and none it made up", async () => {
    const who = owner();
    const none = { ...NETWORK, network: { ...NETWORK.network, dnsServers: [] } };
    await stub(who).start(start({ ...ON_KEY, network: none as never }));
    const prepare = (await seen()).commands.find((command) => command.argv[1] === "prepare")!;
    expect(prepare.argv.slice(1)).toEqual(["prepare"]);
  });
});

describe("a live lease's network re-applied", () => {
  /** A re-apply's plan under `generation`: the policy's `hosts`, its generation, no token. */
  const at = (generation: number, hosts: string[] = []) =>
    ({ ...NETWORK, network: withGeneration(closedNetwork(hosts), generation) });
  const PLAN = at(2);
  const reapply = (over: Record<string, unknown> = {}) =>
    ({ authority: "owner", lease: LEASE, network: PLAN, ...over }) as never;
  /** A sandbox's network as the fake E2B holds it: its names, its token and its generation. */
  const networkOf = async (index = 0) => {
    const { network } = (await seen()).sandboxes[index]!;
    return { allowOut: network.allowOut, token: egressTokenOf(network),
             generation: generationOf(network) };
  };

  it("replaces a running sandbox's network whole, keeping its live egress token and every " +
     "launched job's vendor hosts", async () => {
    await e2b("/script", { signin: { "claude-code": 0, gemini: 0 } });
    const who = owner();
    await stub(who).start(start());
    // A run joins on another engine's sign-in: its vendor's hosts are let out.
    await stub(who).start(start({ run: `run_${hex(32, "2")}`, ...GEMINI,
                                  tokens: null, network: null }));
    expect(await stub(who).network(reapply())).toEqual({ state: "applied" });
    const network = await networkOf();
    expect([network.token, network.generation]).toEqual([EGRESS_TOKEN, 2]);
    // The policy's own names are the plan's (`github.com` is gone); the jobs' vendors stay.
    expect(network.allowOut).not.toContain("github.com");
    expect(network.allowOut).toEqual(expect.arrayContaining(["claude.ai", "accounts.google.com"]));
    expect(network.allowOut.at(-1)).toBe(EGRESS_HOST);
  });

  it("answers lost for a lease it has no sandbox of, and refuses a plan with a token or " +
     "no generation", async () => {
    const who = owner();
    expect(await stub(who).network(reapply())).toEqual({ state: "lost" });
    await stub(who).start(start(ON_KEY));
    expect(await stub(who).network(reapply({ lease: { lease_id: hex(32, "9"), epoch: 2 } })))
      .toEqual({ state: "lost" });
    const tokened = { ...PLAN, network: withEgressToken(PLAN.network, "forged") };
    const refused = await stub(who).network(reapply({ network: tokened }))
      .then(() => null, (error: unknown) => error);
    expect(String(refused)).toMatch(/no token/);
    // A plan whose transform names no generation is refused, never applied as "not newer".
    const unnamed = { ...PLAN, network: { ...PLAN.network, rules: { [EGRESS_HOST]: [
      { transform: { headers: { [GENERATION_HEADER]: "x" } } }] } } };
    expect(String(await stub(who).network(reapply({ network: unnamed }))
      .then(() => null, (error: unknown) => error))).toMatch(/generation header/);
    expect((await networkOf()).generation).toBe(1);
  });

  it("fails loudly on a live network that carries no generation", async () => {
    const who = owner();
    const bare = { ...NETWORK, network: withEgressToken(closedNetwork(["github.com"]),
                                                        EGRESS_TOKEN) };
    await stub(who).start(start({ ...ON_KEY, network: bare as never }));
    expect(String(await stub(who).network(reapply()).then(() => null, (error: unknown) => error)))
      .toMatch(/the egress generation it was made under/);
    expect((await networkOf()).generation).toBeNull();
  });

  it("applies a pending restriction before a resumed start waits on the line", async () => {
    const who = owner();
    await stub(who).start(start(ON_KEY));
    await e2b("/pause", { id: (await seen()).sandboxes[0]!.id });
    expect(await stub(who).network(reapply())).toEqual({ state: "at_resume" });
    await env.SLOTS_GATE.arm({ method: "took", hold: "before" });
    const joined = stub(who).start(start({ ...ON_KEY, run: `run_${hex(32, "2")}`,
                                           tokens: null, network: null }));
    try {
      expect(await polled(() => env.SLOTS_GATE.held(), held => held.length > 0)).toHaveLength(1);
      const network = await networkOf();
      expect(network.generation).toBe(2);
      expect(network.allowOut).not.toContain("github.com");
    } finally {
      await env.SLOTS_GATE.release();
      await joined;
    }
  });

  it("keeps it for a paused sandbox, applied as the sandbox resumes", async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/pause", { id });
    expect(await stub(who).network(reapply())).toEqual({ state: "at_resume" });
    // Nothing is sent to a paused sandbox: E2B holds its old network until it resumes.
    expect((await networkOf()).generation).toBe(1);
    await runDurableObjectAlarm(stub(who));
    expect((await seen()).sandboxes[0]!.state).toBe("running");
    const network = await networkOf();
    expect([network.token, network.generation]).toEqual([EGRESS_TOKEN, 2]);
    expect(network.allowOut).toEqual(expect.arrayContaining(["claude.ai"]));
    expect(network.allowOut).not.toContain("github.com");
  });

  it("keeps a joining job's vendor hosts when the start that opened its lease runs after it",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0, gemini: 0 } });
    const who = owner();
    // The sandbox runs under an older lease; then a new lease's joining job (gemini, on its
    // own sign-in) reaches the Worker before the start that opened that lease.
    await stub(who).start(start(ON_KEY));
    const next = { lease_id: hex(32, "c"), epoch: 2 };
    expect(await stub(who).start(start({ run: `run_${hex(32, "2")}`, ...GEMINI,
                                        lease: next, tokens: null, network: null })))
      .toEqual({ started: true });
    expect((await networkOf()).allowOut).toEqual(expect.arrayContaining(["accounts.google.com"]));
    // The opener's network replaces the live one whole, and keeps the joiner's vendor.
    expect(await stub(who).start(start({ run: `run_${hex(32, "3")}`, lease: next,
                                        ...ON_KEY })))
      .toEqual({ started: true });
    expect((await networkOf()).allowOut).toEqual(expect.arrayContaining(["accounts.google.com"]));
  });

  it("never puts an older generation's network over a newer one's, running or paused",
     async () => {
    await e2b("/script", { signin: { "claude-code": 0 }, state: { live: 1, quiet: false } });
    const who = owner();
    await stub(who).start(start());
    // Generation 3's re-apply lands first; generation 2's, sent before it, arrives after.
    expect(await stub(who).network(reapply({ network: at(3) })))
      .toEqual({ state: "applied" });
    expect(await stub(who).network(reapply({
      network: at(2, ["old.example"]) }))).toEqual({ state: "applied" });
    expect((await networkOf()).generation).toBe(3);
    expect((await networkOf()).allowOut).not.toContain("old.example");
    // Paused: the newer kept plan stays kept.
    const id = (await seen()).sandboxes[0]!.id;
    await e2b("/pause", { id });
    expect(await stub(who).network(reapply({ network: at(4) })))
      .toEqual({ state: "at_resume" });
    expect(await stub(who).network(reapply({
      network: at(2, ["old.example"]) }))).toEqual({ state: "applied" });
    await runDurableObjectAlarm(stub(who));
    expect((await networkOf()).generation).toBe(4);
    expect((await networkOf()).allowOut).not.toContain("old.example");
  });
});
