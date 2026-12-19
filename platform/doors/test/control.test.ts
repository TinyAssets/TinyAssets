/**
 * The platform gates at the doors (research §7; checklist 11): the outside kill switch,
 * fail-closed, and the maintenance gate. A malformed record's gates are read on their own,
 * each one it holds unreadable closed; a record that can't be read, or a text that is no
 * record, is served from the doors' kept copy, which admits what it admits; either way only
 * the acts that need a fresh read are refused (`FRESH_ONLY`).
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGIN } from "../../contract/src/identity";

import { writeControl } from "../../ci/fixtures";
import {
  CONTROL_KEY, type Control, CANARY_ONLY, gateClosed, MAINTENANCE, OUTSIDE_OFF, parseControl,
  staleRefusal,
} from "../../contract/src/control";
import { doorsKeeper } from "../src/control";
import type { DoorsEnv } from "../src/env";
import { mintKeyFor } from "./keys";
import {
  appCallback, appPost, authorizeMcp, call, connect, doorsEnv, legacyPost, OPEN, reached,
  registerClient, serveFirstPartyDocument, setControl, signInApp, unseen, url,
} from "./support";

function owner(): string {
  return `user_${crypto.randomUUID().replace(/-/g, "")}`;
}

function listTools(token: string, environment: DoorsEnv = doorsEnv): Promise<Response> {
  return legacyPost(token, { jsonrpc: "2.0", id: 1, method: "tools/call",
                             params: { name: "agents_list", arguments: {} } }, {}, environment);
}

function api(key: string, environment: DoorsEnv = doorsEnv): Promise<Response> {
  return call(new Request(url("/api/tools/agents_list"), {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: "{}" }), environment);
}

/** The doors with the control record unreadable (an outage). */
function unreadable(): DoorsEnv {
  const real = env.CONTROL;
  const failing = {
    get: (name: string, options: never) => name === CONTROL_KEY
      ? Promise.reject(new Error("KV down")) : real.get(name, options),
    put: real.put.bind(real), delete: real.delete.bind(real), list: real.list.bind(real),
  } as unknown as KVNamespace;
  return { ...doorsEnv, CONTROL: failing };
}

/** A record state, set up, and the env the doors then run with. */
type State = readonly [string, () => Promise<DoorsEnv>];

const record = (value: unknown): (() => Promise<DoorsEnv>) => async () => {
  await setControl(value);
  return doorsEnv;
};

/** Its outside gate unreadable, so closed; its maintenance gate readable, and open. */
const MALFORMED: State = ["malformed outside", record({ ...OPEN, outside: true })];
/** A kill flip beside a typo in another part: the kill applies. */
const KILLED_TYPO: State = ["switched off beside a typo",
  record({ ...OPEN, outside: "off", tiers: { free: 5 } })];
const MISSING: State = ["missing", record(null)];

let restore: () => void = () => undefined;

beforeEach(async () => {
  await setControl(OPEN);
  restore();
  restore = serveFirstPartyDocument();
});

describe("the control record", () => {
  it("is read exactly", () => {
    expect(parseControl(OPEN)).toEqual({ ...OPEN, sandbox: null, signins: null });
    // Each source's sign-in switch rides the same record.
    expect(parseControl({ ...OPEN, signins: { codex: true, "claude-code": false } }))
      .toMatchObject({ signins: { codex: true, "claude-code": false } });
    for (const signins of [[], "on", { codex: "yes" }, { "No Such": true }]) {
      expect(parseControl({ ...OPEN, signins })).toBeNull();
    }
    // The sandbox's three numbers ride the same record, all or none.
    const S = { sandbox_runtime_ceiling_s: 3600, sandbox_concurrency_ceiling: 20,
                sandbox_renewal_window_s: 600 };
    expect(parseControl({ ...OPEN, ...S })).toEqual({
      ...OPEN, sandbox: { runtime_ceiling_s: 3600, concurrency_ceiling: 20,
                          renewal_window_s: 600 }, signins: null });
    // No bound of the platform's own: any plan's numbers, the window inside the ceiling.
    expect(parseControl({ ...OPEN, ...S, sandbox_runtime_ceiling_s: 30 * 24 * 3600,
                          sandbox_concurrency_ceiling: 1_000_000 })).not.toBeNull();
    for (const bad of [null, [], "on", { ...OPEN, outside: "yes" }, { ...OPEN, ordinary: "most" },
                       { ...OPEN, sandbox_runtime_ceiling_s: 3600 },
                       { ...OPEN, sandbox_concurrency_ceiling: 20 },
                       { ...OPEN, ...S, sandbox_renewal_window_s: undefined },
                       { ...OPEN, ...S, sandbox_renewal_window_s: 3600 },
                       { ...OPEN, ...S, sandbox_renewal_window_s: 0 },
                       { ...OPEN, ...S, sandbox_runtime_ceiling_s: 3600.5 },
                       { ...OPEN, ...S, sandbox_concurrency_ceiling: 0 },
                       { ...OPEN, ...S, sandbox_runtime_ceiling_s: "3600" },
                       // The scratch retention, gone from the record: refused, never dropped.
                       { ...OPEN, scratch_retention_days: 30 },
                       { ...OPEN, inbound: "true" }, { ...OPEN, canary: "alice" },
                       { ...OPEN, canary: [" alice"] }, { ...OPEN, extra: 1 },
                       { outside: "on", ordinary: "all", canary: [] },
                       { ...OPEN, canary: Array.from({ length: 101 }, (_v, i) => `o${i}`) }]) {
      expect(parseControl(bad)).toBeNull();
    }
  });

  it("opens outside work only when read on; the owner's when missing or admitting; each " +
     "closed gate saying why, an owner the canary gate leaves out told so", () => {
    const read = (control: Omit<Control, "sandbox" | "signins">) =>
      ({ kind: "read", control: { ...control, sandbox: null, signins: null },
         text: JSON.stringify(control) }) as const;
    for (const kind of ["missing", "malformed", "unreadable"] as const) {
      expect(gateClosed({ kind }, "a", "outside")).toBe(OUTSIDE_OFF);
    }
    expect(gateClosed(read({ ...OPEN, outside: "off" }), "a", "outside")).toBe(OUTSIDE_OFF);
    expect(gateClosed(read(OPEN), "a", "outside")).toBeNull();
    expect(gateClosed({ kind: "missing" }, "a", "owner")).toBeNull();
    expect(gateClosed({ kind: "malformed" }, "a", "owner")).toBe(MAINTENANCE);
    expect(gateClosed({ kind: "unreadable" }, "a", "owner")).toBe(MAINTENANCE);
    expect(gateClosed(read({ ...OPEN, outside: "off" }), "a", "owner")).toBeNull();
    const none = read({ ...OPEN, ordinary: "none" });
    expect([gateClosed(none, "a", "owner"), gateClosed(none, "a", "outside")])
      .toEqual([MAINTENANCE, MAINTENANCE]);
    // The canary gate: its owners pass both gates; any other is told only they get in.
    const canary = read({ ...OPEN, ordinary: "canary", canary: ["a"] });
    expect([gateClosed(canary, "a", "owner"), gateClosed(canary, "a", "outside")])
      .toEqual([null, null]);
    expect([gateClosed(canary, "b", "owner"), gateClosed(canary, "b", "outside")])
      .toEqual([CANARY_ONLY, CANARY_ONLY]);
    // Naming none, it admits nobody: maintenance.
    expect(gateClosed(read({ ...OPEN, ordinary: "canary", canary: [] }), "b", "owner"))
      .toBe(MAINTENANCE);
  });
});

describe.each([
  [...MISSING, OUTSIDE_OFF], [...MALFORMED, OUTSIDE_OFF], [...KILLED_TYPO, OUTSIDE_OFF],
  ["switched off", record({ ...OPEN, outside: "off" }), OUTSIDE_OFF],
  // Outside access on, but the maintenance gate admitting no owner: that is the reason.
  ["in maintenance", record({ ...OPEN, ordinary: "none" }), MAINTENANCE],
] as const)("the outside gate, with the record %s", (_what, state, why) => {
  it("refuses an MCP call 503, before the object", async () => {
    const alice = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    await unseen(alice);
    const response = await listTools(tokens.access_token, await state());
    expect(response.status).toBe(503);
    expect(await reached(alice)).toBe(false);
  });

  it("refuses an /api call 503, its message why and a minute's Retry-After", async () => {
    const { key } = await mintKeyFor(owner());
    const response = await api(key, await state());
    expect([response.status, response.headers.get("Retry-After"), await response.json()])
      .toEqual([503, "60", { error: why }]);
  });

  it("refuses an outside client's authorization", async () => {
    const client = await registerClient();
    await expect(authorizeMcp(client, { owner: owner() }, await state())).rejects.toThrow(
      "temporarily_unavailable");
  });
});

describe.each([
  [MISSING, true],
  [["switched off", record({ ...OPEN, outside: "off" })] as State, true],
  [["in maintenance", record({ ...OPEN, ordinary: "none" })] as State, false],
  [["in maintenance, unreadable", record({ ...OPEN, ordinary: "most" })] as State, false],
] as const)("the owner gate, with the record %s", ([_what, state], open) => {
  it(`${open ? "admits" : "refuses"} the owner's surface`, async () => {
    const app = await signInApp({ owner: owner() });
    const response = await call(new Request(url("/app/api/session/extend"), {
      method: "POST", headers: { "Content-Type": "application/json",
                                 Origin: ORIGIN,
                                 Authorization: `Bearer ${app.access_token}`,
                                 Cookie: `__Host-ta-owner=${app.session}` }, body: "{}" }),
      await state());
    expect(response.status).toBe(open ? 200 : 503);
    if (!open) {
      expect([response.headers.get("Retry-After"), await response.json()])
        .toEqual(["60", { error: MAINTENANCE }]);
    }
  });

  it(`${open ? "admits" : "refuses"} the owner's sign-in`, async () => {
    const { back } = await appCallback({ owner: owner() }, await state());
    const redirect = new URL(back.headers.get("Location")!);
    expect(redirect.searchParams.get("error")).toBe(open ? null : "temporarily_unavailable");
    expect(back.headers.getSetCookie().some((line) => line.startsWith("__Host-ta-owner=")))
      .toBe(open);
  });
});

describe("the canary gate", () => {
  it("admits only the canary owners, outside and in", async () => {
    const canary = owner();
    const other = owner();
    const canaryKey = await mintKeyFor(canary);
    const otherKey = await mintKeyFor(other);
    await setControl({ ...OPEN, ordinary: "canary", canary: [canary] });
    expect((await api(canaryKey.key)).status).toBe(200);
    expect((await api(otherKey.key)).status).toBe(503);
    expect((await appPost("session/extend", canaryKey.token, canaryKey.session, {})).status)
      .toBe(200);
    expect((await appPost("session/extend", otherKey.token, otherKey.session, {})).status)
      .toBe(503);
  });

  it("checks the MCP call's own owner", async () => {
    const canary = owner();
    const other = owner();
    const client = await registerClient();
    const canaryTokens = await connect(client, { owner: canary });
    const otherTokens = await connect(client, { owner: other });
    await setControl({ ...OPEN, ordinary: "canary", canary: [canary] });
    expect((await listTools(canaryTokens.access_token)).status).toBe(200);
    const refused = await listTools(otherTokens.access_token);
    expect([refused.status, await refused.json()]).toEqual([503, { error: CANARY_ONLY }]);
  });

  it("checks the owner's own sign-in", async () => {
    const canary = owner();
    await setControl({ ...OPEN, ordinary: "canary", canary: [canary] });
    const admitted = await appCallback({ owner: canary });
    expect(new URL(admitted.back.headers.get("Location")!).searchParams.get("code")).toBeTruthy();
    // Any other account is told why, naming no account: the return page shows it.
    const refused = new URL((await appCallback({ owner: owner() })).back.headers.get("Location")!)
      .searchParams;
    expect([refused.get("error"), refused.get("error_description")])
      .toEqual(["temporarily_unavailable", CANARY_ONLY]);
  });
});

/** `path` of the owner surface, posted as `app` with `body`, the doors run with `environment`. */
function ownerPost(path: string, app: { access_token: string; session: string }, body: unknown,
                   environment: DoorsEnv): Promise<Response> {
  return call(new Request(url(`/app/api/${path}`), {
    method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN,
                               Authorization: `Bearer ${app.access_token}`,
                               Cookie: `__Host-ta-owner=${app.session}` },
    body: JSON.stringify(body) }), environment);
}

/** A refusal's answer at the owner surface: a 503 to retry in a minute, its message why. */
async function refusedFor(response: Response): Promise<unknown> {
  return [response.status, response.headers.get("Retry-After"), await response.json()];
}

describe("the record unreadable, served from the doors' kept copy", () => {
  it("admits the copy's outside calls: an MCP call and an /api call", async () => {
    const alice = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    const { key } = await mintKeyFor(owner());
    expect((await listTools(tokens.access_token, unreadable())).status).toBe(200);
    expect((await api(key, unreadable())).status).toBe(200);
  });

  it("keeps a copy's closed gate closed: a kill flipped before the outage holds", async () => {
    const { key } = await mintKeyFor(owner());
    await setControl({ ...OPEN, outside: "off" });
    expect((await api(key)).status).toBe(503);
    expect((await api(key, unreadable())).status).toBe(503);
  });

  it("refuses an outside client's new authorization, for a while", async () => {
    // The copy is the record read open: the client's earlier authorization read it.
    const client = await registerClient();
    await connect(client, { owner: owner() });
    await expect(authorizeMcp(client, { owner: owner() }, unreadable()))
      .rejects.toThrow("temporarily_unavailable");
  });

  it("signs a known owner in, and refuses a new owner's first sign-in, for a while",
     async () => {
    const known = owner();
    await signInApp({ owner: known });
    const again = await appCallback({ owner: known }, unreadable());
    expect(new URL(again.back.headers.get("Location")!).searchParams.get("code")).toBeTruthy();
    const first = await appCallback({ owner: owner() }, unreadable());
    expect(new URL(first.back.headers.get("Location")!).searchParams.get("error"))
      .toBe("temporarily_unavailable");
  });

  it("serves the owner's surface, and refuses a new API key and a vendor sign-in for a while",
     async () => {
    const app = await signInApp({ owner: owner() });
    expect((await ownerPost("session/extend", app, {}, unreadable())).status).toBe(200);
    expect(await refusedFor(await ownerPost("keys", app, { name: "test" }, unreadable())))
      .toEqual([503, "60", { error: staleRefusal("key").message }]);
    expect(await refusedFor(await ownerPost("signin/start", app, { engine: "codex" },
                                            unreadable())))
      .toEqual([503, "60", { error: staleRefusal("signin").message }]);
  });

  it("serves the copy for a text that is no record, as for an outage", async () => {
    const { key } = await mintKeyFor(owner());
    expect((await api(key)).status).toBe(200);
    await writeControl(env.CONTROL, "{outside");
    expect((await api(key)).status).toBe(200);
    await expect(authorizeMcp(await registerClient(), { owner: owner() }))
      .rejects.toThrow("temporarily_unavailable");
  });

  it("keeps a malformed record's close through an outage after it", async () => {
    const { key } = await mintKeyFor(owner());
    expect((await api(key)).status).toBe(200);
    await KILLED_TYPO[1]();
    expect((await api(key)).status).toBe(503);
    expect((await api(key, unreadable())).status).toBe(503);
  });

  it("offers no vendor sign-in on a record not read fresh, nor with none at all", async () => {
    const app = await signInApp({ owner: owner() });
    const offered = async (environment: DoorsEnv = doorsEnv): Promise<string[]> => {
      const listed = await (await ownerPost("sources", app, {}, environment)).json() as {
        sources: { id: string; signin: { enabled: boolean } | null }[] };
      return listed.sources.filter((source) => source.signin?.enabled).map(({ id }) => id);
    };
    expect(await offered()).toContain("claude-code");
    expect(await offered(unreadable())).toEqual([]);
    await writeControl(env.CONTROL, null);
    expect(await offered()).toEqual([]);
  });
});

describe("a malformed record whose gates read, as after a schema move (place-shapes)", () => {
  // Tiers that count runs, as the stage's record held: the gates read, the tiers don't.
  const MOVED = { ...OPEN, tiers: { free: { runs: 5, storage_bytes: 1 },
                                    paid: { runs: 10, storage_bytes: 1 } } };

  it("admits the outside calls and the owner's surface its gates admit", async () => {
    const alice = owner();
    const tokens = await connect(await registerClient(), { owner: alice });
    const app = await signInApp({ owner: owner() });
    await setControl(MOVED);
    expect((await listTools(tokens.access_token)).status).toBe(200);
    expect((await ownerPost("session/extend", app, {}, doorsEnv)).status).toBe(200);
  });

  it("refuses the acts that need it fresh: a first sign-in, a new API key, a vendor sign-in",
     async () => {
    const app = await signInApp({ owner: owner() });
    await setControl(MOVED);
    const first = await appCallback({ owner: owner() });
    expect(new URL(first.back.headers.get("Location")!).searchParams.get("error"))
      .toBe("temporarily_unavailable");
    expect(await refusedFor(await ownerPost("keys", app, { name: "test" }, doorsEnv)))
      .toEqual([503, "60", { error: staleRefusal("key").message }]);
    expect(await refusedFor(await ownerPost("signin/start", app, { engine: "codex" },
                                            doorsEnv)))
      .toEqual([503, "60", { error: staleRefusal("signin").message }]);
  });
});

describe("the doors' keeper", () => {
  it("writes only what is not the copy kept, the location's too: a fresh isolate keeping the " +
     "text its location holds writes nothing, nor one dropping a copy none holds", async () => {
    const text = JSON.stringify({ keeper: crypto.randomUUID() });
    // A first isolate keeps a text in the location's cache, then a second, fresh one is
    // handed the same text: the copy keeps its first read's time.
    expect(await doorsKeeper().keep(text, 1)).toBe(true);
    expect(await doorsKeeper().keep(text, 2)).toBe(false);
    expect(await doorsKeeper().kept()).toEqual({ text, read_at: 1 });
    // Dropped by one isolate; a fresh one dropping it again finds none to drop.
    expect(await doorsKeeper().keep(null, 3)).toBe(true);
    expect(await doorsKeeper().keep(null, 4)).toBe(false);
    expect(await doorsKeeper().kept()).toBe(null);
  });

  it("looks in the location's cache once while no copy is held anywhere", async () => {
    // A record missing from KV and no copy cached: the first drop looks, every later one not.
    await doorsKeeper().keep(null, 0);  // whatever copy an earlier test left, dropped
    const keeper = doorsKeeper();
    expect(await keeper.keep(null, 1)).toBe(false);
    const looks = vi.spyOn(caches.default, "match");
    try {
      expect(await keeper.keep(null, 2)).toBe(false);
      expect(await keeper.kept()).toBe(null);
      expect(looks).not.toHaveBeenCalled();
    } finally {
      looks.mockRestore();
    }
  });
});
