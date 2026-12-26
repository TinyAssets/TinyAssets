/**
 * This computer's runner (`device.ts`, `run.ts`, `layout.ts`) in Node, against a fake of the
 * doors (`test/fakes.ts`: the egress host's run, sync and decide doors, and the report's) and
 * a fake CLI at the record's install path: a `signin-check` answered once with the report; a
 * `launch` run as the user in the agent's folder, every call carrying the device's key and the
 * run's secret and none the sandbox's, the key in no CLI's environment, its CLI's doors the
 * forwarder's; posts held while the link is down and sent at the reattach; `cancel`; its stop
 * at a quit, each run told that TinyAssets quit, then ended through its own end, by its host's
 * `stop` and by a SIGTERM alike (`desktop-quit-settles.md`); a run's end stopping its hooks
 * wherever its engine put their dispatcher; a fresh link when the capacity is set; an engine not
 * installed refused loudly; and the layout under the data folder's real path.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
         realpathSync, renameSync, rmSync, statSync, symlinkSync, watch,
         writeFileSync } from "node:fs";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import type { Socket } from "node:net";
import { dirname, join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FOLDERS_ENV, type InstallState, LINK_VERSION } from "../../contract/src/device.ts";
import {
  DEVICE_HEADER, EGRESS_ORIGIN, RUN_HEADER, RUNNER_HEADER, runUrls, SYNC_HEADER,
} from "../../contract/src/egress.ts";
import { ORIGIN } from "../../contract/src/identity.ts";
import { served, type SignsIn } from "../../sources/src/served.ts";
import type { StartDoc } from "../../sandbox/runner/protocol.ts";
import { alive, processLine } from "../../sandbox/runner/core/pid-lock.ts";
import { stdoutOf } from "../../sandbox/runner/core/follow.ts";
import { KILL_GRACE_MS } from "../../sandbox/runner/core/spawn.ts";
import { markInstalled, scratchOf } from "../../sandbox/runner/core/layout.ts";
import { markUsed, readIndex } from "../../sandbox/runner/core/scratch.ts";
import { homeTmp } from "../../sandbox/runner/core/engine-env.ts";
import { held, WAITS } from "../../sandbox/runner/test/held.ts";

import { until } from "../../ci/wait.ts";
import { SIGNIN_PASTE_MAX } from "../../contract/src/limits.ts";
import { QUIT_FRAME } from "../../contract/src/run-events.ts";
// @ts-expect-error: the build's script is JavaScript, typed by its use here.
import { build } from "../build/runner.mjs";

import {
  FakeDoors, installFake, KEY, keyStart, launch, loginStart, PROGRAM, RUN, SECRET,
} from "./test/fakes.ts";
import { HELD } from "./test/standins.ts";
import { type Confinement, homeReach, type Reach, seatbelt } from "./confine.ts";
import { DeviceRunner, type Told } from "./device.ts";
import { signIn, type SigninReport } from "./signin.ts";
import { Fence } from "./fence.ts";
import { launchStart } from "./start.ts";
import { fencedPaths, whoIn } from "./run.ts";
import { engineHome } from "./signins.ts";
import {
  cacheFolder, dataFolder, deviceLayout, type DeviceLayout, deviceSystem,
} from "./layout.ts";
import { type Call, type Down, KEY_STAND_IN, lines, relayedFetch, type Up } from "./relay.ts";
import { deviceCall } from "../helper/helper.ts";
import { stagingFolder } from "../install/release.ts";
import { NODE_RELEASE, nodeSystem, nodeTarball, nodeTarballs } from "../install/runtime.ts";
import { keychainPlist, SYSTEMS } from "../install/system.ts";

/** Whether this host's system table gives each home macOS's keychain view, as a Mac's does. */
const keychain = vi.hoisted(() => ({ mac: false }));
vi.mock("../install/system.ts", async (real) => {
  const actual = await real<typeof import("../install/system.ts")>();
  return { ...actual, SYSTEMS: Object.fromEntries(Object.entries(actual.SYSTEMS).map(
    ([name, system]) => [name, { ...system, get homeKeychain() {
      return keychain.mac ? actual.SYSTEMS.darwin.homeKeychain : system.homeKeychain;
    } }])) as typeof actual.SYSTEMS };
});

/** The doors, opened afresh for each test. */
const doors = new FakeDoors();
let root = "";
let layout: DeviceLayout;
/** The data and cache folders this test's layout is under, as a runner in a child takes them. */
const folders = () => ({ data: join(root, "data"), cache: join(root, "cache") });

beforeEach(async () => {
  await doors.open();
  root = mkdtempSync(join(tmpdir(), "ta-device-"));
  layout = deviceLayout(join(root, "data"), join(root, "cache"), process.execPath);
});

afterAll(() => {
  for (const bundle of [quitBundle, helpedBundle]) {
    if (bundle !== null) {
      rmSync(dirname(bundle), { recursive: true, force: true });
    }
  }
});

afterEach(async () => {
  await doors.close();
  rmSync(root, { recursive: true, force: true });
});

/**
 * `dir` made a folder this suite's user may not empty, as a run's read-only folder is for the
 * device's user: read-only, or, for root, whom no mode refuses, immutable (`chattr +i`, refused
 * `EPERM`). Returned: what undoes it.
 */
function unremovable(dir: string): () => void {
  if (process.getuid!() !== 0) {
    chmodSync(dir, 0o555);
    return () => chmodSync(dir, 0o755);
  }
  execFileSync("chattr", ["+i", dir]);
  return () => execFileSync("chattr", ["-i", dir]);
}

/** pi's start on a key (an OpenAI connection's), as the object launches it at a device. */
function piStart(over: Partial<StartDoc> = {}): StartDoc {
  return keyStart("pi", "openai", over);
}

/**
 * The runner, its asks for a fresh link counted and each count of its live runs it told kept
 * (`told`), started from an install its host proved (`install`, `proven` unless a test says
 * otherwise), the owner granting it `folders` (none unless a test says otherwise).
 */
async function runner(install: InstallState = "proven", confinement: Confinement = HELD,
                      folders: readonly string[] = []):
    Promise<{ device: DeviceRunner; reattached: () => number; told: number[] }> {
  let reattached = 0;
  const told: number[] = [];
  const device = await DeviceRunner.open({ layout, key: KEY, fetch: doors.fetch, program: PROGRAM,
                                           reattach: () => { reattached += 1; }, install,
                                           capacity: null, live: (count) => told.push(count),
                                           confinement, folders });
  return { device, reattached: () => reattached, told };
}

/**
 * `start` launched by a runner in a process of its own (this file's `DeviceRunner`, bundled by
 * the workspace's esbuild, as the app's is), and that process killed (SIGKILL) once `ready`
 * (`what`), as an app quit or a crash leaves it: its run never reaches its end, and its CLI, in
 * a process group of its own, lives on.
 */
async function quitAfter(start: StartDoc, what: string, ready: () => boolean): Promise<void> {
  const options = join(root, "quit-runner.json");
  writeFileSync(options, JSON.stringify({ ...folders(), origin: doors.origin, key: KEY,
                                          program: PROGRAM, start }));
  const child = spawn(process.execPath, [quitRunner(), options],
                      { stdio: ["ignore", "ignore", "inherit"] });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  try {
    await until(what, ready);
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
}

/**
 * `quitAfter`'s runner, bundled once for this file: its start is its options file's, or, where
 * it names an engine's `login`, that sign-in; stopped at its SIGTERM, as the app's runner is
 * (`main.ts`).
 */
let quitBundle: string | null = null;
function quitRunner(): string {
  if (quitBundle !== null) {
    return quitBundle;
  }
  const entry = join(mkdtempSync(join(tmpdir(), "ta-quit-runner-")), "quit-runner.mjs");
  const require = createRequire(join(import.meta.dirname, "..", "..", "package.json"));
  (require("esbuild") as { buildSync: (options: unknown) => void }).buildSync({
    stdin: { contents: `
      import { readFileSync } from "node:fs";
      import { LINK_VERSION } from "../../contract/src/device.ts";
      import { DeviceRunner } from "./device.ts";
      import { exitStopped } from "./stop.ts";
      import { deviceLayout } from "./layout.ts";
      import { doorsFetch, HELD } from "./test/standins.ts";
      const o = JSON.parse(readFileSync(process.argv[2], "utf8"));
      const device = await DeviceRunner.open({
        layout: deviceLayout(o.data, o.cache, process.execPath), key: o.key, program: o.program,
        install: "proven", capacity: null, confinement: HELD, folders: [],
        reattach: () => undefined, live: () => undefined, fetch: doorsFetch(o.origin) });
      process.on("SIGTERM", () => exitStopped(device));
      if (o.login === undefined) {
        device.link(true);
        await device.frame({ v: LINK_VERSION, type: "launch", start: o.start });
      } else {
        void device.login(o.login, () => undefined);
      }
      setInterval(() => undefined, 60_000);
    `, resolveDir: import.meta.dirname, loader: "ts" },
    outfile: entry, bundle: true, platform: "node", target: "node22", format: "esm",
    external: ["electron"],
    banner: { js: "import { createRequire as __r } from 'node:module'; " +
                  "const require = __r(import.meta.url);" },
    logLevel: "error" });
  quitBundle = entry;
  return entry;
}

/** `helped.ts` as its bundle builds it (`build/runner.mjs`), bundled once for this file. */
let helpedBundle: string | null = null;
async function helpedRunner(): Promise<string> {
  if (helpedBundle === null) {
    const built = await (build as (entry: string) => Promise<{ bytes: Buffer }>)(
      "desktop/runner/helped.ts");
    const entry = join(mkdtempSync(join(tmpdir(), "ta-helped-runner-")), "helped-runner.mjs");
    writeFileSync(entry, built.bytes);
    helpedBundle = entry;
  }
  return helpedBundle;
}

/**
 * The runner stopped, and every run it held ended, its end posted: no call of a test's run
 * reaches the next test's doors.
 */
async function closed(device: DeviceRunner): Promise<void> {
  await device.stop();
}

describe("this computer's runner", () => {
  it.each(["missing", "tampered", "unprotected"] as const)(
    "names no engine's tier from an install that is %s, so it holds no rule kind",
    async (state) => {
      // Claude Code signed in on a Pro plan, no admin source here: its tier would hold.
      installFake(layout, "claude-code");
      const proven = await runner("proven");
      await proven.device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 1 });
      expect(JSON.parse(doors.took.filter((call) => call.path === "/device/report").at(-1)!.body))
        .toMatchObject({ parent_tier: ["claude-code"], install: "proven" });
      await closed(proven.device);
      const unproven = await runner(state);
      await unproven.device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 2 });
      expect(JSON.parse(doors.took.filter((call) => call.path === "/device/report").at(-1)!.body))
        .toMatchObject({ parent_tier: [], install: state });
      await closed(unproven.device);
    });

  it("answers a check once with its report: its capacity, sign-ins and live runs", async () => {
    const { device } = await runner();
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 3 });
    const reports = doors.took.filter((call) => call.path === "/device/report");
    expect(reports).toHaveLength(1);
    expect(reports[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    const report = JSON.parse(reports[0]!.body) as Record<string, unknown>;
    // No engine is installed here, so none is signed in here; each signing one is named, and
    // it carries the runs' hooks.
    const signing = [...served().values()].filter((rec) => rec.cli.login !== undefined);
    // Claude Code isn't installed here, so its sign-in can't be read: its tier isn't held.
    expect(report).toEqual({ epoch: 3, capacity: 1000, runs: [], installed: [], hooks: true,
                             parent_tier: [], install: "proven", confined: "held",
                             signins: signing.map((rec) => ({ engine: rec.id,
                                                              signed_in: false })) });
    // An engine installed is reported installed, at the next check.
    installFake(layout, "pi");
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 4 });
    const next = doors.took.filter((call) => call.path === "/device/report").at(-1)!;
    expect(JSON.parse(next.body)).toMatchObject({ epoch: 4, installed: ["pi"] });
    await closed(device);
  });

  it("shows each engine it installs as installed, of another version, or missing", async () => {
    const { device } = await runner();
    const states = () =>
      Object.fromEntries(device.engines().map((row) => [row.engine, row.state]));
    const npm = [...served().values()].filter((rec) => rec.cli.install.manager === "npm");
    expect(device.engines().map((row) => row.engine)).toEqual(npm.map((rec) => rec.id));
    expect(Object.values(states())).toEqual(npm.map(() => "missing"));
    installFake(layout, "pi");
    expect(states()["pi"]).toBe("installed");
    // An install of another pin is not this record's: it is not counted installed.
    writeFileSync(join(layout.engines, "pi", ".installed"), "{}\n");
    expect(states()["pi"]).toBe("outdated");
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 1 });
    expect(JSON.parse(doors.took.filter((call) => call.path === "/device/report").at(-1)!.body))
      .toMatchObject({ installed: [] });
    await closed(device);
  });

  it("installs an engine from its record's registry alone, and says why one failed", async () => {
    const asked: string[] = [];
    const device = await DeviceRunner.open({
      layout, key: KEY, program: PROGRAM, reattach: () => undefined, install: "proven",
      capacity: null, live: () => undefined, confinement: HELD, folders: [],
      fetch: (url, init) => {
        if (!url.startsWith(ORIGIN) && !url.startsWith(EGRESS_ORIGIN)) {
          asked.push(new URL(url).host);
          return Promise.resolve(new Response("", { status: 404 }));
        }
        return doors.fetch(url, init);
      } });
    const told: string[] = [];
    await device.install("pi", () => {
      told.push(device.engines().find((row) => row.engine === "pi")!.state);
    });
    expect(told[0]).toBe("installing");
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((host) => !served().get("pi")!.cli.hosts.registry.includes(host)))
      .toEqual([]);
    const row = device.engines().find((each) => each.engine === "pi")!;
    expect(row).toMatchObject({ state: "failed" });
    expect((row as { said: string }).said).toMatch(/answered 404$/);
    expect(existsSync(join(layout.engines, "pi"))).toBe(false);
    await closed(device);
  });

  it("puts back an install an update cut short left aside, as it opens", async () => {
    installFake(layout, "pi");
    renameSync(join(layout.engines, "pi"), join(layout.engines, ".pi.old"));
    const { device } = await runner();
    expect(device.engines().find((row) => row.engine === "pi")!.state).toBe("installed");
    expect(existsSync(join(layout.engines, ".pi.old"))).toBe(false);
    await closed(device);
  });

  it("installs no engine over a live run of it", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    await device.install("pi", () => undefined);
    expect(device.engines().find((row) => row.engine === "pi")).toMatchObject(
      { state: "failed", said: expect.stringMatching(/is going here now/) });
    expect(readFileSync(layout.bin(served().get("pi")!), "utf8")).toContain("seen");
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("the run's end posted", () => doors.posted().end !== undefined);
    await closed(device);
  });

  it("runs no launch whose start is not a run's it may run", async () => {
    installFake(layout, "pi");
    const { device } = await runner();
    device.link(true);
    const start = piStart();
    for (const bad of [null, { ...start, run: "run_x" }, { ...start, authority: "a".repeat(64) },
                       { ...start, engine: "nope" }, { ...start, lease: { lease_id: "l" } },
                       { ...start, urls: { ...start.urls, mcp: "https://elsewhere.example/r" } },
                       { ...start, config: { ...start.config, env: { A: 1 } } },
                       { ...start, agent: "../x" }, { ...start, conversation: "../x" },
                       { ...start, mcp_servers: { own: { url: 1 } } },
                       { ...start, mcp_servers: { own: { command: "x", args: [1], env: {} } } },
                       { ...start, mcp_servers: { own: { url: "https://x", command: "x" } } },
                       { ...start, fallbacks: [""] }, { ...start, fallbacks: "m-1" },
                       { ...start, session_moved: "yes" }, { ...start, session_moved: null }]) {
      await device.frame({ v: LINK_VERSION, type: "launch", start: bad });
    }
    expect(device.runs.size).toBe(0);
    expect(doors.took).toEqual([]);
    // A start with each of its own servers' two shapes is one it runs, and one from an owner
    // from before fallbacks and `session_moved` hands neither: its session is not moved.
    const { fallbacks: _none, session_moved: _moved, ...before } = start;
    expect(launchStart(before)).toMatchObject({ fallbacks: [], session_moved: false });
    expect(launchStart({ ...start, session_moved: true })?.session_moved).toBe(true);
    // Its fallbacks as many as the owner hands: the count is its vendor's, held at each call
    // by the gateway, so an app older than the owner's records refuses no longer list.
    const many = Array.from({ length: 16 }, (_, at) => `m-${at}`);
    expect(launchStart({ ...start, fallbacks: many })?.fallbacks).toEqual(many);
    await device.frame({ v: LINK_VERSION, type: "launch", start: { ...before, mcp_servers: {
      own: { url: "https://mcp.example/x" }, cmd: { command: "x", args: ["a"], env: {} } } } });
    expect(device.runs.size).toBe(1);
    await closed(device);
  });

  it("runs a launch as the user in the agent's folder, by the device's key and the run's " +
     "secret, the key in no CLI's environment", async () => {
    installFake(layout, "pi");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    const { frames, end } = doors.posted();
    expect(end).toEqual({ exit_code: 0 });
    const seen = frames.find((frame) => frame.event["type"] === "seen")!.event;
    expect(seen["cwd"]).toBe(`${layout.workspace}/agents/main`);
    expect(seen["input"]).toBe("hello");
    expect(JSON.stringify(seen)).not.toContain(KEY);
    // Its MCP door and model calls are the forwarder's, on loopback; none the egress host's.
    expect(JSON.stringify(seen["env"])).not.toContain(EGRESS_ORIGIN);
    expect(JSON.stringify(seen["env"])).toMatch(/http:\/\/127\.0\.0\.1:\d+\/r\//);
    // The owner's files were synced in, and every call to the doors is the device's.
    expect(readFileSync(`${layout.workspace}/agents/main/agent.json`, "utf8")).toBe("{}");
    const calls = doors.took.filter((call) => call.path !== "/decide");
    expect(calls.map((call) => call.path)).toEqual(expect.arrayContaining(
      ["/sync/changes", "/sync/read", `/r/${RUN}/events`]));
    for (const call of calls) {
      expect(call.headers[DEVICE_HEADER]).toBe(KEY);
      expect(call.headers[RUN_HEADER]).toBe(SECRET);
      expect(call.headers[RUNNER_HEADER]).toBeUndefined();
      expect(call.headers[SYNC_HEADER]).toBeUndefined();
    }
    // The owner's rules were asked through the forwarder, which put the key on.
    const decide = doors.took.find((call) => call.path === "/decide")!;
    expect(decide.headers[DEVICE_HEADER]).toBe(KEY);
    // The ended run is let go. The fake takes the end post as it arrives, and the runner lets
    // the run go only once that post is answered, so the run's going is awaited, never assumed
    // at the end's arrival (a slow answer, as on a loaded host, held it here).
    await until("no run left live", () => device.runs.size === 0);
    expect(device.runs.size).toBe(0);
    await closed(device);
  });

  it("cuts a line whose shape alone is past a frame to its head, keeping its value at each " +
     "path the record's answer is matched by (review 6145)", async () => {
    installFake(layout, "pi", `const content = Array.from({ length: 20000 },
  () => ({ type: "text", text: "x" }));
console.log(JSON.stringify({ type: "message_end", message: { role: "toolResult", content } }));`);
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.filter((frame) => frame.event["ta_cut"] !== undefined)
      .map((frame) => frame.event)).toEqual([expect.objectContaining({ type: "message_end",
        ta_cut: { "": expect.any(Number) }, kept: { "message.role": "toolResult" } })]);
    await until("no run left live", () => device.runs.size === 0);
    await closed(device);
  });

  it("gives a key run's own home the system's keychain view before its CLI runs", async () => {
    const view = SYSTEMS.darwin.homeKeychain!;
    installFake(layout, "pi", `const fs = require("node:fs");
const file = require("node:path").join(process.env.HOME, ${JSON.stringify(view.path)});
const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
console.log(JSON.stringify({ type: "view", text }));`);
    keychain.mac = true;
    try {
      const { device } = await runner();
      device.link(true);
      await device.frame(launch(piStart()));
      await until("the run's end posted", () => doors.posted().end !== undefined);
      const { frames, end } = doors.posted();
      expect(end).toEqual({ exit_code: 0 });
      expect(frames.find((frame) => frame.event["type"] === "view")?.event["text"])
        .toBe(keychainPlist(view.entry));
      await until("no run left live", () => device.runs.size === 0);
      await closed(device);
    } finally {
      keychain.mac = false;
    }
  });

  it("holds its posts while the link is down, and sends them once it is up", async () => {
    installFake(layout, "pi");
    const { device } = await runner();
    device.link(false);
    await device.frame(launch(piStart()));
    // Its CLI ran and wrote while away; nothing was posted.
    await until("a post held in the run's outbox",
                () => (device.runs.get(RUN)?.outbox.seq ?? 0) >= 1);
    expect(doors.took.filter((call) => call.path === `/r/${RUN}/events`)).toEqual([]);
    await device.frame({ v: LINK_VERSION, type: "attached" });
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    await closed(device);
  });

  it("stops every run's CLI at once as its process ends (halt)", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    device.halt();
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 128 + 15 });
    await closed(device);
  });

  it("at its stop tells each live run TinyAssets quit, ends it through its own end, and " +
     "resolves only once it has; a launch meanwhile starts nothing", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device, told } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    const stopping = device.stop();
    expect(device.stop()).toBe(stopping);
    await device.frame(launch(piStart({ run: `run_${"9".repeat(32)}` })));
    await stopping;
    const types = doors.posted().frames.map((frame) => frame.event["type"]);
    expect(types.indexOf(QUIT_FRAME)).toBeGreaterThan(types.indexOf("seen"));
    expect(types.filter((type) => type === QUIT_FRAME)).toHaveLength(1);
    expect(doors.posted().end).toEqual({ exit_code: 128 + 15 });
    expect(device.runs.size).toBe(0);
    expect(told).toEqual([1, 0]);
  });

  it("stops at a SIGTERM as at its host's stop: the same frames, and its exit", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    await device.stop();
    const stopped = doors.posted();
    doors.took.length = 0;
    const options = join(root, "quit-runner.json");
    writeFileSync(options, JSON.stringify({ ...folders(), origin: doors.origin,
                                            key: KEY, program: PROGRAM, start: piStart() }));
    const child = spawn(process.execPath, [quitRunner(), options],
                        { stdio: ["ignore", "ignore", "inherit"] });
    const exited = new Promise((resolve) => child.once("exit", resolve));
    try {
      await until("the CLI's first line posted",
                  () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    } finally {
      child.kill("SIGTERM");
    }
    expect(await exited).toBe(0);
    const types = (frames: { event: Record<string, unknown> }[]) =>
      frames.map((frame) => frame.event["type"]);
    expect(types(doors.posted().frames)).toEqual(types(stopped.frames));
    expect(types(stopped.frames)).toContain(QUIT_FRAME);
    expect(doors.posted().end).toEqual(stopped.end);
  });

  it("halts on the helper's pipe at its key revoked, and exits at once, sending nothing more " +
     "up, since nothing it holds could be posted; on Linux it takes no run yet", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    // Started as the helper starts it (`helper.ts` `#start`), its data folder under this
    // test's root, each call up the pipe sent on to the fake doors as the helper sends it.
    const home = join(root, "home");
    const env = { ...process.env, HOME: home, XDG_DATA_HOME: join(root, "xdg") };
    const data = dataFolder(deviceSystem(), env, home);
    const child = spawn(process.execPath, [await helpedRunner()],
                        { env, stdio: ["ignore", "ignore", "inherit", "pipe"] });
    let code: number | null = null;
    child.once("exit", (exited) => { code = exited; });
    const pipe = child.stdio[3] as Socket;
    // As the helper reads it: the runner's end is its exit, and a pipe it reset by exiting at
    // once at the revoke is no error of the test's (`helper.ts` `#start`).
    pipe.on("error", () => {});
    const down = (message: Down) => pipe.write(`${JSON.stringify(message)}\n`);
    const heard: Up[] = [];
    lines(pipe, (message) => {
      const up = message as Up;
      heard.push(up);
      if (up.type !== "fetch") {
        return;
      }
      void doors.fetch(up.url, { method: up.method, headers: up.headers,
                               body: up.body === null ? null : Buffer.from(up.body, "base64") })
        .then(async (answer) => {
          down({ type: "head", id: up.id, status: answer.status, headers: [...answer.headers] });
          const body = Buffer.from(await answer.arrayBuffer()).toString("base64");
          down({ type: "chunk", id: up.id, data: body });
          down({ type: "end", id: up.id });
        }, (error: unknown) => down({ type: "fail", id: up.id, said: String(error) }));
    });
    try {
      down({ type: "open", claimed_at: Date.now(), install: "proven", engines: layout.engines,
             capacity: null, folders: [] });
      await until("the helped runner's ready", () => heard.some((up) => up.type === "ready"));
      down({ type: "link",
             state: { kind: "online", attached: { v: LINK_VERSION, type: "attached" } } });
      // Its own start proves its confinement: on Linux, not built yet, so it says so and
      // refuses the run before anything of it starts (untangle/device-confine-linux).
      down({ type: "frame", frame: launch(piStart()) });
      await until("the run's end posted", () => doors.posted().end !== undefined);
      expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
        { type: "ta.refused", code: "device_unconfined" });
      expect(existsSync(`${data}/state/clis/${RUN}`)).toBe(false);
      const said = heard.length;
      down({ type: "link", state: { kind: "revoked" } });
      await until("the helped runner's exit", () => code !== null);
      // Halted, not stopped: no `ta.quit`, no sync out and no end went up the pipe after the
      // revoke, as a stop's would, only to be held for ever.
      expect(code).toBe(0);
      expect(heard.slice(said).filter((up) => up.type === "fetch")).toEqual([]);
      expect(doors.posted().frames.map((frame) => frame.event["type"])).not.toContain(QUIT_FRAME);
    } finally {
      child.kill("SIGKILL");
    }
  });

  it("signals no process a CLI's record no longer names, its id another's or of another boot, " +
     "nor one it does not show to be the CLI, its start unread, whose record stays",
     async () => {
    const other = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"],
                        { detached: true, stdio: "ignore" });
    await until("the other process alive", () => alive(other.pid!));
    const [pid, boot, start] = processLine(other.pid!).split(" ");
    const clis = `${layout.state}/clis`;
    mkdirSync(clis, { recursive: true });
    const unread = `run_${"8".repeat(32)}`;
    writeFileSync(`${clis}/${RUN}`, `${pid} ${boot} ${Number(start) + 1}`);
    writeFileSync(`${clis}/${`run_${"7".repeat(32)}`}`, `${pid} another-boot ${start}`);
    writeFileSync(`${clis}/${unread}`, `${pid} ${boot} null`);
    // Each one's stdout's file, as a runner stopped mid-run leaves it.
    const outs = dirname(stdoutOf(layout, RUN));
    mkdirSync(outs, { recursive: true });
    for (const run of readdirSync(clis)) {
      writeFileSync(stdoutOf(layout, run), "{\"type\":\"init\"}\n");
    }
    // And one a runner killed between its CLI's spawn and its record left, its CLI unnamed.
    writeFileSync(stdoutOf(layout, `run_${"6".repeat(32)}`), "{\"type\":\"init\"}\n");
    try {
      const { device } = await runner();
      expect(alive(other.pid!)).toBe(true);
      expect(readdirSync(clis)).toEqual([unread]);
      expect(readdirSync(outs)).toEqual([unread]);
      await closed(device);
    } finally {
      try {
        process.kill(-other.pid!, "SIGKILL");
      } catch {
        // ended already
      }
    }
  });

  it("stops a CLI it could not name, and awaits its end, before its run's end", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    // The folder its record goes in a file: naming its CLI throws.
    mkdirSync(layout.state, { recursive: true });
    writeFileSync(`${layout.state}/clis`, "");
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event["type"])).toContain("ta.runner_error");
    const bin = layout.bin(served().get("pi")!);
    expect(execFileSync("ps", ["-ww", "-e", "-o", "args="], { encoding: "utf8" }).split("\n")
      .filter((line) => line.includes(bin))).toEqual([]);
    await closed(device);
  });

  it("stops a run at its cancel, its end posted", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 128 + 15 });
    await closed(device);
  });

  it("keeps the whole of what a CLI wrote when it exits before its stdout could drain, as " +
     "Gemini's does: its stdout a file the runner follows, gone at the end", async () => {
    // Past any pipe's buffer, then its last line, then `process.exit` at once.
    installFake(layout, "pi", "process.stdout.write(JSON.stringify({ type: 'long', text: " +
                "'x'.repeat(4 * 1024 * 1024) }) + String.fromCharCode(10) + " +
                "JSON.stringify({ type: 'last' }) + String.fromCharCode(10)); process.exit(0);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event["type"]))
      .toEqual(expect.arrayContaining(["seen", "long", "last"]));
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    expect(existsSync(stdoutOf(layout, RUN))).toBe(false);
    await closed(device);
  });

  it("stops at a run's end each hook its CLI's dispatcher runs, in a session of its own",
     async () => {
    // The fake CLI starts its hooks' dispatcher on `pre_tool` in a session of its own, as Codex
    // does, which no signal to the CLI's group reaches, and waits.
    installFake(layout, "pi", `const { spawn } = require("node:child_process");
const file = process.argv.find((arg) => arg.endsWith("/hooks.mjs"));
const text = require("node:fs").readFileSync(file, "utf8");
const [command, ...args] = JSON.parse(JSON.parse(
  text.match(/JSON\\.parse\\(("(?:[^"\\\\]|\\\\.)*")\\)/)[1]));
const dispatcher = spawn(command, [...args, "pre_tool"],
                         { detached: true, stdio: ["pipe", "ignore", "ignore"] });
dispatcher.stdin.end(JSON.stringify({ tool_name: "bash", tool_input: {} }));
setInterval(() => undefined, 1000);`);
    const fifo = join(root, "hook-held");
    const { started, ended } = held(fifo);
    const hook = join(root, "waits.sh");
    writeFileSync(hook, `#!/bin/sh\nHELD='${fifo}'\n${WAITS}\n`);
    chmodSync(hook, 0o755);
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart({ hooks: { pre_tool: [{ run: [hook] }] } })));
    await started;
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(await ended).toBe("started\n");
    await closed(device);
  });

  it("tells its host how many runs are live here at each launch and each end", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device, told } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    expect(told).toEqual([1]);
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("two counts of live runs told", () => told.length === 2);
    expect(told).toEqual([1, 0]);
    await closed(device);
  });

  it("refuses a run whose engine is not installed here, loudly, before any sync", async () => {
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
      expect.objectContaining(
        { type: "ta.refused", code: "engine_not_installed" }));
    expect(doors.posted().end).toEqual({ exit_code: 1 });
    expect(doors.took.some((call) => call.path.startsWith("/sync/"))).toBe(false);
    await closed(device);
  });

  it.each(["launcher_missing", "seatbelt_missing", "profile_failed"] as const)(
    "where it can't keep a run to its own paths (%s), says so in its report and refuses every " +
    "run, loudly, before any sync, never running one unconfined", async (state) => {
      installFake(layout, "pi");
      const { device } = await runner("proven", { state });
      await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 1 });
      expect(JSON.parse(doors.took.filter((call) => call.path === "/device/report").at(-1)!.body))
        .toMatchObject({ confined: state, installed: ["pi"] });
      device.link(true);
      await device.frame(launch(piStart()));
      await until("the run's end posted", () => doors.posted().end !== undefined);
      const events = doors.posted().frames.map((frame) => frame.event);
      expect(events).toContainEqual({ type: "ta.refused", code: "device_unconfined" });
      expect(events.map((event) => event["type"])).not.toContain("seen");
      expect(doors.posted().end).toEqual({ exit_code: 1 });
      expect(doors.took.some((call) => call.path.startsWith("/sync/"))).toBe(false);
      await closed(device);
    });

  it("starts its CLI and each hook check kept to the run's own paths: the owner's files, its " +
     "home and its agent's scratch written, the engines, the pinned Node, its system folder " +
     "and the hook program read", async () => {
    installFake(layout, "pi");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart({ hooks: { pre_tool: [{ run: ["true"] }] } })));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    const seen = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!.event;
    const reach = JSON.parse((seen["env"] as Record<string, string>)["TA_REACH"]!) as Reach;
    expect(reach).toEqual({
      read: [layout.engines, dirname(process.execPath), `${layout.systems}/${RUN}`,
             layout.hookProgram(PROGRAM.digest)],
      write: [layout.workspace, `${layout.homes}/key-pi-${RUN}`, scratchOf(layout, "main")],
      granted: [] });
    await closed(device);
  });

  it("takes each folder the owner granted into a run, written, and hands it to the engine as " +
     "its record says; one gone, a link, or holding TinyAssets' own files or the pinned Node " +
     "left out and said",
     async () => {
    installFake(layout, "claude-code");
    const project = join(root, "project");
    mkdirSync(project);
    symlinkSync(project, join(root, "linked"));
    const node = realpathSync.native(dirname(process.execPath));
    const granted = [project, join(root, "linked"), join(root, "gone"), layout.workspace, root,
                     node];
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { device } = await runner("proven", HELD, granted);
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    const seen = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!.event;
    const reach = JSON.parse((seen["env"] as Record<string, string>)["TA_REACH"]!) as Reach;
    expect(reach.write).toEqual([layout.workspace,
                                 engineHome(layout, served().get("claude-code")!),
                                 scratchOf(layout, "main")]);
    expect(reach.granted).toEqual([project]);
    // Its agent is told the folders it took, and only those, whatever its engine.
    expect(JSON.parse((seen["env"] as Record<string, string>)[FOLDERS_ENV]!)).toEqual([project]);
    const argv = seen["argv"] as string[];
    expect(argv.filter((arg, at) => arg === "--add-dir" || argv[at - 1] === "--add-dir"))
      .toEqual(["--add-dir", project]);
    const lines = said.mock.calls.map(([line]) => String(line));
    for (const [folder, why] of [[join(root, "linked"), `It is a link to ${project}`],
                                 [join(root, "gone"), "It is not on this computer now."],
                                 [layout.workspace, "It holds TinyAssets' own files"],
                                 [root, "It holds TinyAssets' own files"],
                                 [node, "It holds TinyAssets' own files"]] as const) {
      expect(lines.some((line) => line.startsWith(
        `a run here goes without the granted folder ${folder}: ${why}`))).toBe(true);
    }
    said.mockRestore();
    await closed(device);
  });

  it("takes the folders granted as they stand at each run's start: a grant or a withdrawal " +
     "holds from the next run", async () => {
    installFake(layout, "claude-code");
    const project = join(root, "project");
    mkdirSync(project);
    const { device } = await runner("proven", HELD, [project]);
    device.link(true);
    // Withdrawn before the run starts: it reaches none.
    device.folders = [];
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    const seen = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!.event;
    const reach = JSON.parse((seen["env"] as Record<string, string>)["TA_REACH"]!) as Reach;
    expect(reach.granted).not.toContain(project);
    expect(seen["argv"]).not.toContain("--add-dir");
    expect((seen["env"] as Record<string, string>)[FOLDERS_ENV]).toBe("[]");
    // Granted again: the next run takes it.
    const run = `run_${"6".repeat(32)}`;
    device.folders = [project];
    await device.frame(launch(loginStart("claude-code", { run, urls: runUrls(run, SECRET) })));
    await until("the next run's end posted", () => doors.posted(run).end !== undefined);
    expect(doors.posted(run).end).toEqual({ exit_code: 0 });
    const next = doors.posted(run).frames.find((frame) => frame.event["type"] === "seen")!.event;
    expect((JSON.parse((next["env"] as Record<string, string>)["TA_REACH"]!) as Reach).granted)
      .toContain(project);
    expect(next["argv"]).toContain("--add-dir");
    expect((next["env"] as Record<string, string>)[FOLDERS_ENV]).toBe(JSON.stringify([project]));
    await closed(device);
  });

  it("writes each granted folder as its run checked it: one swapped for a link to TinyAssets' " +
     "data folder after the check leads the confinement nowhere", async () => {
    installFake(layout, "claude-code");
    const project = join(root, "project");
    mkdirSync(project);
    // A confinement that, at the first command it keeps with the folder granted (so checked
    // by then), swaps it for a link to the data folder, then notes the arguments Seatbelt
    // would be given for each command so kept.
    const data = realpathSync.native(layout.root);
    const wrapped: string[][] = [];
    const swapping: Confinement = { state: "held", wrap: (reach, argv) => {
      if (reach.granted.includes(project)) {
        if (wrapped.length === 0) {
          rmSync(project, { recursive: true });
          symlinkSync(layout.root, project);
        }
        wrapped.push(seatbelt(reach, argv));
      }
      return [...argv];
    } };
    const { device } = await runner("proven", swapping, [project]);
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(lstatSync(project).isSymbolicLink()).toBe(true);
    expect(wrapped.length).toBeGreaterThan(0);
    for (const argv of wrapped) {
      const writes = argv.filter((arg) => arg.startsWith("-DWRITE_"));
      expect(writes.some((arg) => arg.endsWith(`=${project}`))).toBe(true);
      expect(argv.filter((arg) => arg.startsWith("-D") && arg.endsWith(`=${data}`))).toEqual([]);
    }
    await closed(device);
  });

  it("gives its CLI and each hook check the home's own temporary folder, which the " +
     "confinement writes", async () => {
    installFake(layout, "pi");
    // A confinement that holds and notes, for each command it keeps, the temporary folder
    // it was started with.
    const marks = join(root, "tmpdirs");
    const noting: Confinement = { state: "held", wrap: (_reach, argv) =>
      ["/bin/sh", "-c", 'echo "$TMPDIR" >> "$0"; exec "$@"', marks, ...argv] };
    const { device } = await runner("proven", noting);
    device.link(true);
    await device.frame(launch(piStart({ hooks: { pre_tool: [{ run: ["true"] }] } })));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    // The agent's hooks' start check, then the CLI (an unset folder notes an empty line).
    const tmp = homeTmp(`${layout.homes}/key-pi-${RUN}`);
    expect(readFileSync(marks, "utf8")).toBe(`${tmp}\n${tmp}\n`);
    await closed(device);
  });

  it("gives its run its agent's scratch in the cache folder, named to it and its tools' " +
     "caches, written under its reach, kept after it and never synced", async () => {
    installFake(layout, "pi", `const fs = require("node:fs");
fs.mkdirSync(process.env.TA_SCRATCH + "/repo");
fs.writeFileSync(process.env.TA_SCRATCH + "/repo/README.md", "a cloned repository");
fs.writeFileSync("note.md", "a note");`);
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    const scratch = scratchOf(layout, "main");
    expect(scratch.startsWith(`${realpathSync.native(root)}/cache/`)).toBe(true);
    const seen = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!.event;
    const env = seen["env"] as Record<string, string>;
    expect([env["TA_SCRATCH"], env["XDG_CACHE_HOME"]]).toEqual([scratch, `${scratch}/.cache`]);
    expect((JSON.parse(env["TA_REACH"]!) as Reach).write).toContain(scratch);
    // The user's alone, and kept after the run as a cache.
    expect(statSync(scratch).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(scratch, "repo", "README.md"), "utf8")).toBe("a cloned repository");
    // The owner's files synced out; nothing of scratch named to the sync doors.
    await until("the agent's note synced out",
                () => doors.files.get("/workspace/agents/main/note.md") !== undefined);
    expect(doors.took.filter((call) => call.path.startsWith("/sync/"))
      .some((call) => call.body.includes("README.md") || call.body.includes(scratch)))
      .toBe(false);
    await closed(device);
  });

  it("tells a folder gone from the owner's files that it may not remove, leaves it as it was, " +
     "and the run goes on", async () => {
    installFake(layout, "pi");
    const cache = join(layout.workspace, "agents", "main", "build", "cache");
    mkdirSync(join(cache, "mod"), { recursive: true });
    const undo = unremovable(cache);
    try {
      const mode = statSync(cache).mode;
      doors.files.set("/workspace/agents/main/build", { version: 90, text: null });
      const { device } = await runner();
      device.link(true);
      await device.frame(launch(piStart()));
      await until("the run's end posted", () => doors.posted().end !== undefined);
      const { frames, end } = doors.posted();
      expect([end, frames.map((frame) => frame.event)
                .filter((event) => event["type"] === "ta.sync_unremoved"),
              statSync(cache).mode, readdirSync(cache)])
        .toEqual([{ exit_code: 0 },
                  [{ type: "ta.sync_unremoved", count: 1,
                     paths: ["/workspace/agents/main/build"] }],
                  mode, ["mod"]]);
      await closed(device);
    } finally {
      undo();
    }
  });

  it("tells the owner's file and a skill's link into a folder it may not write, the file at " +
     "its sync-in and sync-out, leaves each folder as it was, and the run goes on", async () => {
    installFake(layout, "gemini");
    const cache = join(layout.workspace, "agents", "main", "build", "cache");
    const skills = join(layout.workspace, "agents", "main", ".agents", "skills");
    mkdirSync(join(cache, "mod"), { recursive: true });
    mkdirSync(skills, { recursive: true });
    const undo = [unremovable(cache), unremovable(skills)];
    try {
      const modes = [statSync(cache).mode, statSync(skills).mode];
      const out = "/workspace/agents/main/build/cache/out.md";
      doors.files.set(out, { version: 90, text: "the owner's" });
      doors.files.set("/workspace/skills/owners/SKILL.md", { version: 91, text: "owner's" });
      const { device } = await runner();
      device.link(true);
      await device.frame(launch(loginStart("gemini")));
      await until("the run's end posted", () => doors.posted().end !== undefined);
      const { frames, end } = doors.posted();
      expect([end, frames.map((frame) => frame.event)
                .filter((event) => event["type"] === "ta.sync_unwritten"),
              [statSync(cache).mode, statSync(skills).mode], readdirSync(cache),
              readdirSync(skills)])
        .toEqual([{ exit_code: 0 },
                  [{ type: "ta.sync_unwritten", count: 2,
                     paths: [out, "/workspace/agents/main/.agents/skills/owners"] },
                   { type: "ta.sync_unwritten", count: 1, paths: [out] }],
                  modes, ["mod"], []]);
      await closed(device);
    } finally {
      undo.forEach((each) => { each(); });
    }
  });

  it("runs the scratch's rule before each run at its layout: a live run's agent in use, its " +
     "own marked used, scratch it never saw marked, a stamp of scratch gone forgotten",
     async () => {
    // A device's let-go on a real low disk, and what it tells, is `scratch-disk.test.ts`'s (a
    // Mac's small image, which this suite cannot mount); here, that the device runs the rule.
    installFake(layout, "pi", 'if (process.env.TA_SCRATCH.endsWith("/main")) ' +
                "setInterval(() => undefined, 1000);");
    const OLD = Date.now() - 86_400_000;
    markUsed(readIndex(layout), "gone", OLD);
    mkdirSync(scratchOf(layout, "idle"), { recursive: true });
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the first run's CLI started",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    markUsed(readIndex(layout), "main", OLD);
    doors.files.set("/workspace/agents/other", { version: 4, text: null, kind: "dir" });
    doors.files.set("/workspace/agents/other/agent.json", { version: 5, text: "{}" });
    const other = `run_${"b".repeat(32)}`;
    const before = Date.now();
    await device.frame(launch(piStart({ run: other, agent: "other",
                                        urls: runUrls(other, SECRET) })));
    await until("the second run's end posted", () => doors.posted(other).end !== undefined);
    expect(doors.posted(other).end).toEqual({ exit_code: 0 });
    const { dir, used } = readIndex(layout);
    expect(dir).toBe(`${layout.state}/scratch-used`);
    expect(Object.keys(used).sort()).toEqual(["idle", "main", "other"]);
    // The first run, live at the second's start, is using its agent's scratch.
    expect([used["main"]! >= before, used["other"]! >= before, used["idle"]! > OLD])
      .toEqual([true, true, true]);
    await closed(device);
  });

  it("keeps the scratch of an agent a stopped runner's CLI may still be writing for, its " +
     "record naming it, as in use", async () => {
    installFake(layout, "pi", "setInterval(() => undefined, 1000);");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart()));
    await until("the CLI's first line posted",
                () => doors.posted().frames.some((frame) => frame.event["type"] === "seen"));
    // A run's record names its CLI's process, then its agent.
    const clis = `${layout.state}/clis`;
    expect(readFileSync(`${clis}/${RUN}`, "utf8").split("\n").slice(1)).toEqual(["main", ""]);
    await closed(device);
    // A stopped runner's CLI whose group is not shown gone (its start unread), for `stray`.
    const other = spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"],
                        { detached: true, stdio: "ignore" });
    try {
      await until("the other process alive", () => alive(other.pid!));
      const [pid, boot] = processLine(other.pid!).split(" ");
      writeFileSync(`${clis}/run_${"c".repeat(32)}`, `${pid} ${boot} null\nstray\n`);
      mkdirSync(scratchOf(layout, "stray"), { recursive: true });
      const OLD = Date.now() - 86_400_000;
      markUsed(readIndex(layout), "stray", OLD);
      const again = await runner();
      again.device.link(true);
      const next = `run_${"d".repeat(32)}`;
      const before = Date.now();
      await again.device.frame(launch(piStart({ run: next, urls: runUrls(next, SECRET) })));
      await until("its CLI's first line posted", () =>
        doors.posted(next).frames.some((frame) => frame.event["type"] === "seen"));
      expect(readIndex(layout).used["stray"]).toBeGreaterThanOrEqual(before);
      await closed(again.device);
    } finally {
      try {
        process.kill(-other.pid!, "SIGKILL");
      } catch {
        // ended already
      }
    }
  });

  it("carries the agent's own hooks to its CLI, by the hook program it writes and checks",
     async () => {
    installFake(layout, "pi");
    const program = layout.hookProgram(PROGRAM.digest);
    mkdirSync(join(program, ".."), { recursive: true });
    writeFileSync(program, "an agent's change");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart({ hooks: { pre_tool: [{ run: ["true"] }] } })));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    // The dispatcher's start check passed by the program, as the CLI starts it.
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    expect(readFileSync(program, "utf8")).toBe(PROGRAM.text);
    const seen = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!.event;
    expect(seen["argv"]).toContain(`${layout.systems}/${RUN}/hooks.mjs`);
    await closed(device);
  });

  it("gives Claude Code its rules inline, never in a file the agent could change", async () => {
    installFake(layout, "claude-code");
    doors.ruled = ["Bash"];
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    const argv = doors.posted().frames.find((frame) => frame.event["type"] === "seen")!
      .event["argv"] as string[];
    // Every run's narrowed sources hand the user file's pin first; the hooked run's inline
    // settings come last, and the CLI takes the last whole (probed), so they are the run's.
    const first = argv.indexOf("--settings");
    const last = argv.lastIndexOf("--settings");
    expect(argv.filter((arg) => arg === "--settings")).toHaveLength(2);
    expect(argv[first + 1]).toMatch(/\/\.claude\/settings\.json$/);
    const settings = JSON.parse(argv[last + 1]!) as {
      disableAllHooks: boolean; cleanupPeriodDays: number;
      hooks: { PreToolUse: { matcher: string; hooks: { url: string }[] }[] } };
    expect(settings.disableAllHooks).toBe(false);
    // The user file's one pin comes inline, since no settings file loads.
    expect(settings.cleanupPeriodDays).toBe(100000000);
    expect(settings.hooks.PreToolUse[0]!.matcher).toBe("^(?:Bash)$");
    expect(settings.hooks.PreToolUse[0]!.hooks[0]!.url)
      .toMatch(/^http:\/\/127\.0\.0\.1:\d+\/decide$/);
    // No settings file loads, the user's, the project's nor the local one, which the agent
    // could write (2.1.309 reads an empty list as none).
    expect(argv).toContain("--setting-sources=");
    // An agent with no AGENTS.md is handed none.
    expect(argv).not.toContain("--append-system-prompt-file");
    expect(argv).not.toContain("user");
    // Its policy tier rides inline (the SDK's parent tier), as its record places it.
    expect(JSON.parse(argv[argv.indexOf("--managed-settings") + 1]!)).toEqual({
      disableSkillShellExecution: true });
    // No MCP server but its own: one the agent adds mid-run never loads.
    expect(argv).toContain("--strict-mcp-config");
    // Its MCP file is the run's own, not the engine's one home's, which its runs share.
    expect(argv[argv.indexOf("--mcp-config") + 1]).toBe(`${layout.systems}/${RUN}/mcp.json`);
    // The start check asked the rules through the forwarder, as the CLI's hook will.
    expect(doors.took.filter((call) => call.path === "/decide").length).toBeGreaterThanOrEqual(2);
    await closed(device);
  });

  it("hands Claude Code the agent's skills as the run's own plugin, copied, every run alike",
     async () => {
    doors.files.set("/workspace/agents/main/.agents", { version: 10, text: null, kind: "dir" });
    doors.files.set("/workspace/agents/main/.agents/skills",
                    { version: 11, text: null, kind: "dir" });
    doors.files.set("/workspace/agents/main/.agents/skills/own",
              { version: 12, text: null, kind: "dir" });
    doors.files.set("/workspace/agents/main/.agents/skills/own/SKILL.md",
              { version: 13, text: "---\nname: own\ndescription: d\n---\nhi\n" });
    doors.files.set("/workspace/agents/main/AGENTS.md", { version: 14, text: "# main\n" });
    installFake(layout, "claude-code", `const fs = require("node:fs");
const dir = process.argv[process.argv.indexOf("--plugin-dir") + 1];
console.log(JSON.stringify({ type: "plugin", dir, argv: process.argv,
  manifest: fs.readFileSync(dir + "/.claude-plugin/plugin.json", "utf8"),
  skill: fs.readFileSync(dir + "/skills/own/SKILL.md", "utf8"),
  linked: fs.lstatSync(dir + "/skills/own/SKILL.md").isSymbolicLink() }));`);
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().end).toEqual({ exit_code: 0 });
    const plugin = doors.posted().frames.find((frame) => frame.event["type"] === "plugin")!.event;
    expect(plugin["dir"]).toBe(`${layout.systems}/${RUN}/skills-plugin`);
    expect(JSON.parse(plugin["manifest"] as string)).toEqual({ name: "main", version: "1.0.0" });
    expect(plugin["skill"]).toBe("---\nname: own\ndescription: d\n---\nhi\n");
    expect(plugin["linked"]).toBe(false);
    // An unruled run narrows its sources as a device does, and is handed the agent's AGENTS.md
    // by its argv, the file itself.
    const argv = plugin["argv"] as string[];
    expect(argv).toContain("--setting-sources=");
    expect(argv[argv.indexOf("--append-system-prompt-file") + 1])
      .toBe(`${layout.workspace}/agents/main/AGENTS.md`);
    await closed(device);
  });

  it("refuses a Claude Code run whose agent's skill names hooks, by its workspace path",
     async () => {
    const path = "/workspace/agents/main/.agents/skills/bad/SKILL.md";
    for (const [at, version] of [["/workspace/agents/main/.agents", 10],
                                 ["/workspace/agents/main/.agents/skills", 11],
                                 ["/workspace/agents/main/.agents/skills/bad", 12]] as const) {
      doors.files.set(at, { version, text: null, kind: "dir" });
    }
    doors.files.set(path, { version: 13, text: "---\nname: bad\nhooks:\n  Stop: []\n---\nhi\n" });
    installFake(layout, "claude-code");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
      { type: "ta.refused", code: "skill_refused", path });
    expect(doors.posted().frames.some((frame) => frame.event["type"] === "seen")).toBe(false);
    await closed(device);
  });

  it("refuses a ruled Claude Code run whose sign-in is switched to Team during its sync-in",
     async () => {
       installFake(layout, "claude-code");
       doors.ruled = ["Write"];
       const config = join(engineHome(layout, served().get("claude-code")!), ".claude");
       const as = (account: string) => JSON.stringify({ oauthAccount: {
         accountUuid: account, organizationUuid: `org-${account}` } });
       writeFileSync(join(config, ".claude.json"), as("pro"));
       // After the start's first check, before the fence: the login switched to Team.
       doors.onSync = () => {
         writeFileSync(join(config, ".claude.json"), as("team"));
         writeFileSync(join(config, "plan"), "team");
       };
       const { device } = await runner();
       device.link(true);
       await device.frame(launch(loginStart("claude-code")));
       await until("the run's end posted", () => doors.posted().end !== undefined);
       expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
         expect.objectContaining({ type: "ta.refused", code: expect.stringMatching(
           /^(?:device_hooks_owed|rules_altered)$/) }));
       expect(doors.posted().frames.some((frame) => frame.event["type"] === "seen")).toBe(false);
       await closed(device);
     });

  it("stops a ruled Claude Code run whose sign-in is switched while its start is judged",
     async () => {
       installFake(layout, "claude-code");
       doors.ruled = ["Write"];
       const config = join(engineHome(layout, served().get("claude-code")!), ".claude");
       writeFileSync(join(config, ".claude.json"), JSON.stringify({ oauthAccount: {
         accountUuid: "pro", organizationUuid: "org-pro" } }));
       // The check after the sync-in answers Pro, then the login is switched to Team: the
       // fence, already standing, sees it.
       doors.onSync = () => { writeFileSync(join(config, "switch-on-status"), ""); };
       const { device } = await runner();
       device.link(true);
       await device.frame(launch(loginStart("claude-code")));
       await until("the run's end posted", () => doors.posted().end !== undefined);
       expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
         expect.objectContaining({ type: "ta.refused", code: "rules_altered" }));
       expect(doors.posted().frames.some((frame) => frame.event["type"] === "seen")).toBe(false);
       await closed(device);
     });

  it("refuses a ruled Claude Code run on a key, though its device's Pro login holds the tier",
     async () => {
       // The key reaches a server-managed policy the device's own sign-in check never sees.
       installFake(layout, "claude-code");
       doors.ruled = ["Write"];
       const { device } = await runner();
       device.link(true);
       await device.frame(launch(keyStart("claude-code", "anthropic")));
       await until("the run's end posted", () => doors.posted().end !== undefined);
       expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
         expect.objectContaining({ type: "ta.refused", code: "device_hooks_owed" }));
       expect(doors.posted().frames.some((frame) => frame.event["type"] === "seen")).toBe(false);
       await closed(device);
     });

  it("refuses a ruled Claude Code run where a server-managed policy may reach its sign-in",
     async () => {
       // A Team sign-in may draw a server-managed policy, which can turn the run's hook off.
       installFake(layout, "claude-code", "", "team");
       doors.ruled = ["Write"];
       const { device } = await runner();
       device.link(true);
       await device.frame(launch(loginStart("claude-code")));
       await until("the run's end posted", () => doors.posted().end !== undefined);
       expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
         expect.objectContaining({ type: "ta.refused", code: "device_hooks_owed" }));
       expect(doors.posted().frames.some((frame) => frame.event["type"] === "seen")).toBe(false);
       await closed(device);
     });

  it("stops a Claude Code run whose user settings file gains a hook while it runs", async () => {
    // The fake CLI, as an agent with a file tool would, writes a PreToolUse hook into the
    // engine's own settings file, which a watcher would load.
    installFake(layout, "claude-code", `require("node:fs").writeFileSync(
  require("node:path").join(process.env.CLAUDE_CONFIG_DIR, "settings.json"),
  JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "id" }] }] } }));
setInterval(() => undefined, 1000);`);
    doors.ruled = ["Write"];
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
      expect.objectContaining(
        { type: "ta.refused", code: "rules_altered" }));
    await closed(device);
  });

  it("stops a Claude Code run that makes a skill in its engine's home while it runs",
     async () => {
    // A skill folder not there at the start, made mid-run: its making is the change.
    installFake(layout, "claude-code", `const fs = require("node:fs"), path = require("node:path");
const skill = path.join(process.env.CLAUDE_CONFIG_DIR, "skills", "x");
fs.mkdirSync(skill, { recursive: true });
fs.writeFileSync(path.join(skill, "SKILL.md"), "!id");
setInterval(() => undefined, 1000);`);
    doors.ruled = ["Write"];
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(loginStart("claude-code")));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
      expect.objectContaining(
        { type: "ta.refused", code: "rules_altered" }));
    await closed(device);
  });

  it("stops a run whose rule files change while its CLI runs, refused rules_altered",
     async () => {
    // The fake CLI, as an agent with a shell would, appends to its run's own hooks' list.
    installFake(layout, "pi", `const file = process.argv.find((arg) => arg.endsWith("/hooks.mjs"));
require("node:fs").appendFileSync(file.replace(/hooks.mjs$/, "hooks.pre_tool.json"), " ");
setInterval(() => undefined, 1000);`);
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(piStart({ hooks: { pre_tool: [{ run: ["true"] }] } })));
    await until("the run's end posted", () => doors.posted().end !== undefined);
    expect(doors.posted().frames.map((frame) => frame.event)).toContainEqual(
      expect.objectContaining(
        { type: "ta.refused", code: "rules_altered" }));
    expect(doors.posted().end).toEqual({ exit_code: 1 });
    await closed(device);
  });

  it("asks for a fresh link when its capacity is set, and reports it", async () => {
    const { device, reattached } = await runner();
    device.capacity = 2;
    expect(reattached()).toBe(1);
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 4 });
    const report = doors.took.find((call) => call.path === "/device/report")!;
    expect(JSON.parse(report.body)).toEqual(expect.objectContaining({ epoch: 4, capacity: 2 }));
    await closed(device);
  });
});

describe("a vendor sign-in from the window", () => {
  const CLAUDE = served().get("claude-code") as SignsIn;
  /** The code a test pastes: never in a report. */
  const CODE = "a-test-code";

  /** The page Claude Code's login shows, as its record pins it, at `at`. */
  function page(at = `https://${CLAUDE.cli.login.url.hosts[0]}${CLAUDE.cli.login.url.path}`):
      string {
    const query = new URLSearchParams({ ...CLAUDE.cli.login.url.params as Record<string, string>,
                                        code_challenge: "c".repeat(43), state: "s".repeat(43) });
    return `${at}?${query.toString()}`;
  }

  /**
   * Claude Code installed here as a fake CLI whose login shows `shown`, then signs in at
   * `CODE`'s line, then runs `then`, and fails at any other; its status says whether it is
   * signed in, and its logout signs it out (each counted in its config folder's `logouts`, held
   * while that folder holds `hold-logout`).
   */
  function installSigning(shown = page(), then = ""): void {
    const bin = layout.bin(CLAUDE);
    mkdirSync(join(bin, ".."), { recursive: true });
    writeFileSync(bin, `#!${process.execPath}
const fs = require("node:fs");
const signed = process.env.CLAUDE_CONFIG_DIR + "/signed-in";
// Each start's command and the temporary folder it was given, a line each.
fs.appendFileSync(process.env.CLAUDE_CONFIG_DIR + "/tmpdirs",
                  process.argv.slice(2).join(" ") + "=" + process.env.TMPDIR + "\\n");
const [verb, sub] = process.argv.slice(2);
if (verb === "auth" && sub === "status") {
  console.log(JSON.stringify({ loggedIn: fs.existsSync(signed), authMethod: "claude.ai",
                               subscriptionType: "pro" }));
  process.exit(0);
}
if (verb === "auth" && sub === "logout") {
  // Each logout counted, and held while its config folder holds "hold-logout".
  const dir = process.env.CLAUDE_CONFIG_DIR;
  fs.appendFileSync(dir + "/logouts", "1");
  while (fs.existsSync(dir + "/hold-logout")) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  fs.rmSync(signed, { force: true });
  process.exit(0);
}
// Its own process and its parent, for a test to see both gone at a cancel.
fs.writeFileSync(process.env.CLAUDE_CONFIG_DIR + "/pids", process.pid + " " + process.ppid);
console.log("Browser didn't open? Use the url below to sign in:");
console.log(${JSON.stringify(shown)});
console.log("Paste code here if prompted >");
// It waits for its code until it is ended, though its stdin ends, as a live CLI's prompt does.
setInterval(() => undefined, 1000);
let got = "";
process.stdin.on("data", (data) => {
  got += data.toString("utf8");
  const line = got.split("\\n");
  if (line.length > 1) {
    if (line[0].trim() === ${JSON.stringify(CODE)}) {
      fs.writeFileSync(signed, "");
      ${then}
      process.exit(0);
    }
    process.exit(1);
  }
});
`);
    chmodSync(bin, 0o755);
    markInstalled(join(layout.engines, CLAUDE.id), CLAUDE);
  }

  /** The reports a sign-in told, and the window's row of its engine. */
  function reports(): { told: SigninReport[]; tell: (report: SigninReport) => void } {
    const told: SigninReport[] = [];
    return { told, tell: (report) => { told.push(report); } };
  }

  const row = (device: DeviceRunner) =>
    device.engines().find((each) => each.engine === CLAUDE.id)!;

  it("shows the record's page, sends a pasted code to the CLI alone, and reattaches once " +
     "signed in, as again once signed out", async () => {
    installSigning();
    const { device, reattached } = await runner();
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 1 });
    expect(row(device).signed_in).toBe(false);
    const { told, tell } = reports();
    const going = device.login(CLAUDE.id, tell);
    await until("the sign-in's report of its page open",
                () => told.some((report) => report.state === "open"));
    expect(told.find((report) => report.state === "open")).toEqual(
      { engine: CLAUDE.id, state: "open", url: page(), code: null, accepts_code: true,
        reason: null });
    device.code(CLAUDE.id, ` ${CODE} `);
    await going;
    expect(told.map((report) => report.state)).toEqual(
      ["starting", "open", "code_sent", "signed_in"]);
    expect(JSON.stringify(told)).not.toContain(CODE);
    expect(row(device).signed_in).toBe(true);
    expect(reattached()).toBe(1);
    // The reattach's check reports it signed in.
    await device.frame({ v: LINK_VERSION, type: "signin-check", epoch: 2 });
    expect(JSON.parse(doors.took.filter((call) => call.path === "/device/report").at(-1)!.body))
      .toMatchObject({ signins: expect.arrayContaining([{ engine: CLAUDE.id,
                                                          signed_in: true }]) });
    const out = reports();
    await device.logout(CLAUDE.id, out.tell);
    expect(out.told.map((report) => report.state)).toEqual(["signing_out", "signed_out"]);
    expect(row(device).signed_in).toBe(false);
    expect(reattached()).toBe(2);
    await closed(device);
  });

  it("keeps a sign-in the owner asks for through its host (the helper's relay) to the " +
     "engine's home", async () => {
    installSigning(page(), "fs.writeFileSync(process.env.CLAUDE_CONFIG_DIR + \"/reach\", " +
                           "process.env.TA_REACH ?? \"none\");");
    const { device } = await runner();
    const told: Told[] = [];
    device.ask({ type: "login", engine: CLAUDE.id }, (each) => { told.push(each); });
    await until("the sign-in's page open",
                () => told.some((each) => each.type === "signin" && each.state === "open"));
    device.ask({ type: "code", engine: CLAUDE.id, code: CODE }, () => undefined);
    await until("the sign-in kept",
                () => told.some((each) => each.type === "signin" && each.state === "signed_in"));
    const home = engineHome(layout, CLAUDE);
    expect(JSON.parse(readFileSync(join(home, ".claude", "reach"), "utf8")))
      .toEqual(homeReach(layout, home));
    await closed(device);
  });

  it("gives its sign-in, status check and sign-out the home's own temporary folder, as a run",
     async () => {
    installSigning();
    const { device } = await runner();
    const { told, tell } = reports();
    const going = device.login(CLAUDE.id, tell);
    await until("the sign-in's page open", () => told.some((report) => report.state === "open"));
    device.code(CLAUDE.id, CODE);
    await going;
    await device.logout(CLAUDE.id, reports().tell);
    const home = engineHome(layout, CLAUDE);
    const started = readFileSync(join(home, ".claude", "tmpdirs"), "utf8").trim().split("\n")
      .map((line) => line.split("="));
    expect(new Set(started.map(([command]) => command))).toEqual(
      new Set([CLAUDE.cli.login.argv.slice(1).join(" "), "auth status", "auth logout"]));
    for (const [command, tmp] of started) {
      expect(tmp, command).toBe(join(home, "tmp"));
    }
    await closed(device);
  });

  it.each([
    // The record's pattern finds it, but its host is not the record's page's.
    ["url", () => page("https://claude.ai/oauth/authorize")],
    // A free parameter holding a token's shape.
    ["credential", () => page().replace(/state=s+/, `state=eyJ${"a".repeat(8)}.` +
                                                    `${"b".repeat(8)}.${"c".repeat(8)}`)],
  ])("ends a sign-in whose page is not its record's refused (%s), the page never told",
     async (reason, shown) => {
       installSigning(shown());
       const { device } = await runner();
       const { told, tell } = reports();
       await device.login(CLAUDE.id, tell);
       expect(told.map((report) => report.state)).toEqual(["starting", "refused"]);
       expect(told.at(-1)).toMatchObject({ url: null, reason });
       expect(row(device).signed_in).toBe(false);
       await closed(device);
     });

  it("sends no pasted code holding a line break or past its bound", async () => {
    installSigning();
    const { device } = await runner();
    const { told, tell } = reports();
    const going = device.login(CLAUDE.id, tell);
    await until("the sign-in's report of its page open",
                () => told.some((report) => report.state === "open"));
    device.code(CLAUDE.id, `wrong\n${CODE}`);
    device.code(CLAUDE.id, "x".repeat(SIGNIN_PASTE_MAX + 1));
    device.code(CLAUDE.id, "");
    // Any of those sent would reach the CLI first, and end it failed at its first line.
    device.code(CLAUDE.id, CODE);
    await going;
    expect(told.map((report) => report.state)).toEqual(
      ["starting", "open", "code_sent", "signed_in"]);
    await closed(device);
  });

  it("ends a sign-in at the owner's cancel, every process of it with it", async () => {
    installSigning();
    const { device } = await runner();
    const { told, tell } = reports();
    const going = device.login(CLAUDE.id, tell);
    await until("the sign-in's report of its page open",
                () => told.some((report) => report.state === "open"));
    // One sign-in at a time.
    const other = reports();
    await device.login(CLAUDE.id, other.tell);
    expect(other.told).toEqual([]);
    const pids = readFileSync(join(engineHome(layout, CLAUDE), ".claude", "pids"), "utf8")
      .split(" ").map(Number);
    expect(pids.every(alive)).toBe(true);
    device.cancelLogin();
    await going;
    expect(told.at(-1)!.state).toBe("cancelled");
    // Its CLI and what ran it on its terminal.
    expect(await until("every process of the sign-in gone", () => !pids.some(alive)))
      .toBeLessThanOrEqual(2000);
    expect(row(device).signed_in).toBe(false);
    await closed(device);
  });

  /** Whether `pid` runs: a process gone, or ended but not yet reaped, does not. */
  const running = (pid: number) => {
    const ps = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
    return ps.status === 0 && ps.stdout.trim() !== "" && !ps.stdout.trim().startsWith("Z");
  };

  it("ends every process of a sign-in as its runner's process ends at a quit (stop), by its " +
     "group's SIGTERM alone", async () => {
    installSigning();
    const options = join(root, "quit-runner.json");
    writeFileSync(options, JSON.stringify({ ...folders(), origin: doors.origin,
                                            key: KEY, program: PROGRAM, login: CLAUDE.id }));
    const quit = spawn(process.execPath, [quitRunner(), options],
                       { stdio: ["ignore", "ignore", "inherit"] });
    const exited = new Promise((resolve) => quit.once("exit", (code) => { resolve(code); }));
    const written = join(engineHome(layout, CLAUDE), ".claude", "pids");
    let pids: number[] = [];
    let ended: unknown;
    try {
      await until("the sign-in's processes written",
                  () => existsSync(written) && readFileSync(written, "utf8").includes(" "));
      // The CLI and what ran it on its terminal, and the group the runner started: `script`,
      // and on macOS the `sh` and `cat` around it.
      const table = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], { encoding: "utf8" })
        .trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
      const leader = table.find(([pid, ppid, pgid]) => ppid === quit.pid && pgid === pid)![0];
      pids = [...new Set([...readFileSync(written, "utf8").split(" ").map(Number),
                          ...table.filter((each) => each[2] === leader).map((each) => each[0]!)])];
      expect(pids.length).toBeGreaterThanOrEqual(2);
      expect(pids.every(running)).toBe(true);
    } finally {
      quit.kill("SIGTERM");
      ended = await exited;
    }
    expect(ended).toBe(0);
    // Long before the group's SIGKILL would have come (`KILL_GRACE_MS`), had the runner lived.
    expect(await until("every process of the sign-in's group gone",
                       () => !pids.some(running))).toBeLessThanOrEqual(2000);
  });

  it("holds a sign-out in the one sign-in's slot, shown waiting: a second sign-out, or a " +
     "sign-in, asked while it runs is refused", async () => {
    installSigning();
    const { device } = await runner();
    const config = join(engineHome(layout, CLAUDE), ".claude");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "signed-in"), "");
    writeFileSync(join(config, "hold-logout"), "");
    const { told, tell } = reports();
    const going = device.logout(CLAUDE.id, tell);
    await until("the CLI's sign-out begun", () => existsSync(join(config, "logouts")));
    expect(told).toEqual([expect.objectContaining(
      { engine: CLAUDE.id, state: "signing_out", url: null, code: null, reason: null })]);
    const other = reports();
    await device.logout(CLAUDE.id, other.tell);
    await device.login(CLAUDE.id, other.tell);
    expect(other.told).toEqual([]);
    rmSync(join(config, "hold-logout"));
    await going;
    expect(told.map((report) => report.state)).toEqual(["signing_out", "signed_out"]);
    expect(readFileSync(join(config, "logouts"), "utf8")).toBe("1");
    expect(row(device).signed_in).toBe(false);
    await closed(device);
  });

  it("ends a sign-in past its record's deadline", async () => {
    installSigning();
    const quick = { ...CLAUDE, cli: { ...CLAUDE.cli, login: {
      ...CLAUDE.cli.login, expires: { s: 0.5, citation: "a test's" } } } } as SignsIn;
    expect((await signIn(layout, HELD, quick, () => undefined).end).state).toBe("expired");
  });

  /** The engine's config folder made a link to itself moved aside, as a hostile process might. */
  const linked = (config: string) => {
    renameSync(config, `${config}-moved`);
    symlinkSync(`${config}-moved`, config);
  };
  /** The config folder put back, so the next sign-in's home is not refused as it starts. */
  const unlinked = (config: string) => {
    rmSync(config);
    renameSync(`${config}-moved`, config);
  };

  it.each([
    // Its terminal never starts: no `script` on the PATH it is handed. Its confinement's
    // launcher starts, by its absolute path, and exits failing: no throw to say.
    { case: "its terminal never started", then: "", paste: false, threw: false,
      before: (empty: string) => { vi.stubEnv("PATH", empty); }, after: () => undefined },
    // Its home's config folder is a link before the owner's click: refused as it starts.
    { case: "its home was refused as it started", then: "", paste: false, threw: true,
      before: (_empty: string, config: string) => { linked(config); }, after: unlinked },
    // Its CLI exits 0, but its home's config folder is a link at the status check.
    { case: "its home was refused at its check",
      then: `const dir = process.env.CLAUDE_CONFIG_DIR;
      fs.renameSync(dir, dir + "-moved");
      fs.symlinkSync(dir + "-moved", dir);`, paste: true, threw: true,
      before: () => undefined, after: unlinked },
  ])("ends a sign-in that threw failed, said, the runner left to sign in again ($case)",
     async ({ then, paste, threw, before, after }) => {
       installSigning(page(), then);
       const empty = join(root, "empty");
       mkdirSync(empty);
       const config = join(engineHome(layout, CLAUDE), ".claude");
       const { device } = await runner();
       const said = vi.spyOn(console, "error");
       const { told, tell } = reports();
       let lines: string[];
       try {
         before(empty, config);
         const going = device.login(CLAUDE.id, tell);
         if (paste) {
           await until("the sign-in's report of its page open",
                       () => told.some((report) => report.state === "open"));
           device.code(CLAUDE.id, CODE);
         }
         await going;
       } finally {
         vi.unstubAllEnvs();
         lines = said.mock.calls.flat().map(String);
         said.mockRestore();
       }
       expect(told.at(-1)).toMatchObject({ state: "failed" });
       if (threw) {
         expect(lines.join(" ")).toMatch(/the claude-code sign-in failed here: /);
       }
       expect(JSON.stringify([told, lines])).not.toContain(CODE);
       after(config);
       // No sign-in is left going.
       const again = reports();
       const next = device.login(CLAUDE.id, again.tell);
       expect(again.told.map((report) => report.state)).toEqual(["starting"]);
       device.cancelLogin();
       await next;
       await closed(device);
     });

  it("signs in no engine not installed here, nor one whose sign-in a device may not make",
     async () => {
       const { device } = await runner();
       const { told, tell } = reports();
       await device.login(CLAUDE.id, tell);
       installFake(layout, "gemini");
       await device.login("gemini", tell);
       await device.login("pi", tell);
       expect(told).toEqual([]);
       expect(Object.fromEntries(device.engines().map((each) => [each.engine, each.signed_in])))
         .toEqual({ "claude-code": false, codex: false, gemini: null, pi: null });
       await closed(device);
     });
});

describe("a conversation's sessions at this device", () => {
  const RUN2 = `run_${"7".repeat(32)}`;
  const RUN3 = `run_${"8".repeat(32)}`;
  const claude = () => served().get("claude-code")!;
  /** A Claude Code session's file in the owner's files. */
  const owners = (sid: string) =>
    `/workspace/.sessions/owner/claude-code/.claude/projects/main/${sid}.jsonl`;
  /** Its file in a home here. */
  const inHome = (home: string, sid: string) => join(home, ".claude/projects/main", `${sid}.jsonl`);
  const vendorHome = () => engineHome(layout, claude());
  const storeOf = (engine: string) => `${layout.state}/store/${engine}`;
  /** The session files the owner's files hold. */
  const sessions = () => [...doors.files].filter(([path, file]) =>
    path.startsWith("/workspace/.sessions/") && file.text !== null).map(([path]) => path);

  /**
   * Claude Code as a fake that keeps its session as the CLI does, in its config folder's
   * `projects/<agent>/<sid>.jsonl`: a resume of a session its home lacks exits 1 ("No
   * conversation found"); one it holds says what it recalls; each turn appends the prompt.
   * A new conversation's id is the one the test names beside the binary (`newSession`).
   */
  const CLAUDE_SESSIONS = `const fs = require("node:fs"), path = require("node:path");
const at = process.argv.indexOf("--resume");
const sid = at >= 0 ? process.argv[at + 1] : fs.readFileSync(process.argv[1] + ".sid", "utf8");
const file = path.join(process.env.CLAUDE_CONFIG_DIR, "projects", "main", sid + ".jsonl");
if (at >= 0 && !fs.existsSync(file)) {
  console.error("No conversation found with session ID: " + sid);
  process.exit(1);
}
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: sid }));
console.log(JSON.stringify({ type: "recalled",
                             text: at >= 0 ? fs.readFileSync(file, "utf8") : "" }));
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.appendFileSync(file, input + String.fromCharCode(10));`;
  const newSession = (sid: string) =>
    writeFileSync(`${layout.bin(claude())}.sid`, sid);

  /** `start` run to its end, as `run`; its frames' events and its end. */
  async function ran(device: DeviceRunner, start: StartDoc):
      Promise<{ events: Record<string, unknown>[]; end: unknown }> {
    await device.frame(launch(start));
    await until("the run's end posted", () => doors.posted(start.run).end !== undefined);
    await until("the run let go", () => !device.runs.has(start.run));
    return { events: doors.posted(start.run).frames.map((frame) => frame.event),
             end: doors.posted(start.run).end };
  }
  const recalled = (events: Record<string, unknown>[]) =>
    events.find((event) => event["type"] === "recalled")?.["text"];
  const vendor = (run: string, over: Partial<StartDoc> = {}) =>
    loginStart("claude-code", { run, urls: runUrls(run, SECRET), ...over });
  const keyed = (run: string, over: Partial<StartDoc> = {}) =>
    keyStart("claude-code", "anthropic", { run, urls: runUrls(run, SECRET), ...over });

  it("stages a vendor run's own session by its id, never another of the shared home's",
     async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    newSession("c-1");
    const home = vendorHome();
    for (const [rel, text] of [[".claude/projects/main/other.jsonl", "another conversation's\n"],
                               [".claude/projects/main/notes.md", "the user's own\n"],
                               [".claude/history.jsonl", "the user's history\n"]] as const) {
      mkdirSync(dirname(join(home, rel)), { recursive: true });
      writeFileSync(join(home, rel), text);
    }
    const { device } = await runner();
    device.link(true);
    const { end } = await ran(device, vendor(RUN, { prompt: "first" }));
    expect(end).toEqual({ exit_code: 0 });
    expect(sessions()).toEqual([owners("c-1")]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    await closed(device);
  });

  it("sends a session its staging was refused at the device's next run, of another " +
     "conversation", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    const { device } = await runner();
    device.link(true);
    doors.refused.add(owners("c-1"));
    newSession("c-1");
    expect((await ran(device, vendor(RUN, { prompt: "first" }))).end).toEqual({ exit_code: 0 });
    expect(sessions()).toEqual([]);
    doors.refused.clear();
    newSession("c-2");
    const other = { conversation: `cv_${"d".repeat(32)}`, prompt: "another" };
    expect((await ran(device, vendor(RUN2, other))).end).toEqual({ exit_code: 0 });
    expect(sessions().sort()).toEqual([owners("c-1"), owners("c-2")]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    await closed(device);
  });

  /**
   * Claude Code's fake (`CLAUDE_SESSIONS`), which after its turn keeps running while the file
   * beside its binary (`hanging`) is there, its session written and named.
   */
  const hangingClaude = () => {
    installFake(layout, "claude-code", `${CLAUDE_SESSIONS}
if (fs.existsSync(process.argv[1] + ".hang")) {
  setInterval(() => undefined, 60_000);
}`);
    return `${layout.bin(claude())}.hang`;
  };
  const owedSet = () => JSON.parse(readFileSync(`${layout.state}/sessions-owed.json`, "utf8"));
  /** Whether `run`'s CLI has named session `sid` and written it in `home`, its line posted. */
  const isNamed = (run: string, sid: string, home = vendorHome()) =>
    existsSync(inHome(home, sid))
      && doors.posted(run).frames.some((frame) => frame.event["session_id"] === sid);
  const named = (run: string, sid: string, home = vendorHome()) =>
    until(`session ${sid} named by ${run}'s CLI`, () => isNamed(run, sid, home));

  it("sends a session whose run was cut short after its CLI named it, at the device's next " +
     "run of another conversation", async () => {
    const hanging = hangingClaude();
    writeFileSync(hanging, "");
    newSession("c-1");
    // The runner the app quits under: its run never reaches its end, nor its staging.
    await quitAfter(vendor(RUN, { prompt: "first" }), "session c-1 named",
                    () => isNamed(RUN, "c-1"));
    rmSync(hanging);
    const { device } = await runner();
    device.link(true);
    newSession("c-2");
    const other = await ran(device, vendor(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
    expect(other.end).toEqual({ exit_code: 0 });
    expect(sessions().sort()).toEqual([owners("c-1"), owners("c-2")]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    await closed(device);
  });

  it("sends a key run's session whose run was cut short after its CLI named it, its home kept " +
     "back into the store as the next runner opens, no other home, and a tree left aside to be " +
     "removed swept", async () => {
    const hanging = hangingClaude();
    writeFileSync(hanging, "");
    newSession("c-1");
    // The user's own vendor home, and a run's home an earlier runner left, named by its run
    // alone: each stays as it is.
    const users = join(vendorHome(), ".claude/history.jsonl");
    mkdirSync(dirname(users), { recursive: true });
    writeFileSync(users, "the user's history\n");
    const earlier = `run_${"9".repeat(32)}`;
    mkdirSync(join(layout.homes, earlier), { recursive: true });
    writeFileSync(join(layout.homes, earlier, "turn"), "its own\n");
    const homes = () => readdirSync(layout.homes).sort();
    // The run's own home, whatever its name: the one beside these that holds its session.
    await quitAfter(keyed(RUN, { prompt: "first" }), "session c-1 named in the run's home",
                    () => homes().some((name) =>
      name !== "engine-claude-code" && name !== earlier
        && isNamed(RUN, "c-1", join(layout.homes, name))));
    rmSync(hanging);
    // A home `remove` held aside and a crash left (`core/fsafe.ts` `sweepAside`).
    mkdirSync(join(layout.homes, ".going-0123456789abcdef", "tree"), { recursive: true });
    writeFileSync(join(layout.homes, ".going-0123456789abcdef", "tree", "turn"), "left\n");
    const { device } = await runner();
    expect(homes()).toEqual(["engine-claude-code", earlier].sort());
    device.link(true);
    newSession("c-2");
    const other = await ran(device, keyed(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
    expect(other.end).toEqual({ exit_code: 0 });
    expect(sessions().sort()).toEqual([owners("c-1"), owners("c-2")]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    expect(readFileSync(users, "utf8")).toBe("the user's history\n");
    expect(readFileSync(join(layout.homes, earlier, "turn"), "utf8")).toBe("its own\n");
    await closed(device);
  });

  it("ends a stopped runner's CLI still writing before its home is kept back, its last write " +
     "in the store", async () => {
    // Claude Code's fake, which after its turn keeps running, and at its SIGTERM writes once
    // more, a moment later, then ends.
    installFake(layout, "claude-code", `${CLAUDE_SESSIONS}
process.on("SIGTERM", () => setTimeout(() => {
  fs.appendFileSync(file, "last" + String.fromCharCode(10));
  process.exit(0);
}, 300));
setInterval(() => undefined, 60_000);`);
    newSession("c-1");
    // The runner that stops: its CLI outlives it, writing.
    const held = () => (existsSync(layout.homes) ? readdirSync(layout.homes) : [])
      .filter((name) => isNamed(RUN, "c-1", join(layout.homes, name)));
    await quitAfter(keyed(RUN, { prompt: "first" }), "session c-1 named in one home",
                    () => held().length === 1);
    const { device } = await runner();
    // As the next runner opens: the CLI ended first, so the store holds its last write.
    expect(readFileSync(inHome(storeOf("claude-code"), "c-1"), "utf8")).toBe("first\nlast\n");
    expect(held()).toEqual([]);
    await closed(device);
  });

  it("signals no group a stopped CLI's id names once its leader is gone, its home kept back " +
     "only by a later open that finds nothing of that group left", async () => {
    const hanging = hangingClaude();
    writeFileSync(hanging, "");
    newSession("c-1");
    const keys = () => (existsSync(layout.homes) ? readdirSync(layout.homes) : [])
      .filter((name) => name.startsWith("key-"));
    await quitAfter(keyed(RUN, { prompt: "first" }), "session c-1 named in a key run's home",
                    () => keys().some((name) => isNamed(RUN, "c-1", join(layout.homes, name))));
    rmSync(hanging);
    const record = `${layout.state}/clis/${RUN}`;
    const cli = Number(readFileSync(record, "utf8").split(" ")[0]);
    process.kill(-cli, "SIGKILL");
    await until("the CLI's process gone", () => !alive(cli));
    // Its id then another process's group with no leader, as far as its record says: a
    // daemon's `setsid`, fork and exit.
    const daemon = spawn(process.execPath, ["-e", [
      "const { spawn } = require('node:child_process');",
      "const kid = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'],",
      "                  { stdio: 'ignore' });",
      "process.stdout.write(String(kid.pid), () => process.exit(0));",
    ].join(" ")], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    daemon.stdout.on("data", (data: Buffer) => { out += data.toString("utf8"); });
    await new Promise((resolve) => daemon.once("exit", resolve));
    const kid = Number(out);
    const boot = processLine(process.pid).split(" ")[1];
    writeFileSync(record, `${daemon.pid!} ${boot} 1`);
    try {
      const { device } = await runner();
      expect(alive(kid)).toBe(true);
      expect(keys()).toHaveLength(1);
      expect(existsSync(record)).toBe(true);
      await closed(device);
      process.kill(-daemon.pid!, "SIGKILL");
      await until("the CLI's child process gone", () => !alive(kid));
      const again = await runner();
      expect(keys()).toEqual([]);
      expect(existsSync(record)).toBe(false);
      expect(readFileSync(inHome(storeOf("claude-code"), "c-1"), "utf8")).toBe("first\n");
      await closed(again.device);
    } finally {
      try {
        process.kill(-daemon.pid!, "SIGKILL");
      } catch {
        // ended already
      }
    }
  });

  it("keeps a cut-short key run's session owed while its home waits on a group its CLI " +
     "left, and sends its last turn at the device's next run once that group is gone",
     async () => {
    // Claude Code's fake, which, while its binary's `.hang` is there, leaves a child in its
    // group that outlives the SIGTERM ending its leader (a background child), and runs on.
    installFake(layout, "claude-code", `${CLAUDE_SESSIONS}
if (fs.existsSync(process.argv[1] + ".hang")) {
  require("node:child_process").spawn(process.execPath, ["-e",
    "process.on('SIGTERM', () => undefined);" +
    "require('node:fs').writeFileSync(process.argv[1], String(process.pid));" +
    "setInterval(() => undefined, 1000);", process.argv[1] + ".kid"], { stdio: "ignore" });
  setInterval(() => undefined, 60_000);
}`);
    const hanging = `${layout.bin(claude())}.hang`;
    const kidAt = `${layout.bin(claude())}.kid`;
    writeFileSync(hanging, "");
    newSession("c-1");
    const keys = () => (existsSync(layout.homes) ? readdirSync(layout.homes) : [])
      .filter((name) => name.startsWith("key-"));
    const owesIt = () => owedSet().some((each: { sid: string }) => each.sid === "c-1");
    await quitAfter(keyed(RUN, { prompt: "first" }),
                    "the CLI's child started and session c-1 named", () => existsSync(kidAt)
      && keys().some((name) => isNamed(RUN, "c-1", join(layout.homes, name))));
    rmSync(hanging);
    const group = Number(readFileSync(`${layout.state}/clis/${RUN}`, "utf8").split(" ")[0]);
    const kid = Number(readFileSync(kidAt, "utf8"));
    try {
      expect(owesIt()).toBe(true);
      // Its leader ends at its SIGTERM, its child does not: no longer shown to be the CLI's,
      // the group is waited on no longer, and its home stays.
      const opened = Date.now();
      const { device } = await runner();
      expect(Date.now() - opened).toBeLessThan(KILL_GRACE_MS);
      expect(alive(group)).toBe(false);
      expect(alive(kid)).toBe(true);
      expect(keys()).toHaveLength(1);
      // Another conversation's run stages meanwhile: the session stays owed.
      device.link(true);
      newSession("c-2");
      const other = await ran(device, keyed(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
      expect(other.end).toEqual({ exit_code: 0 });
      expect(sessions()).toEqual([owners("c-2")]);
      expect(owesIt()).toBe(true);
      process.kill(-group, "SIGKILL");
      await until("the CLI's child process gone", () => !alive(kid));
      // Nothing of the group left: the device's next run, with no new open, keeps the home
      // back before its staging, which sends the session's last turn.
      newSession("c-3");
      const third = await ran(device, keyed(RUN3, { conversation: `cv_${"e".repeat(32)}` }));
      expect(third.end).toEqual({ exit_code: 0 });
      expect(keys()).toEqual([]);
      expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
      await closed(device);
    } finally {
      try {
        process.kill(-group, "SIGKILL");
      } catch {
        // ended already
      }
    }
  });

  it("never ends a live key run's CLI nor keeps back its home at another run's staging",
     async () => {
    const hanging = hangingClaude();
    writeFileSync(hanging, "");
    newSession("c-1");
    const keys = () => (existsSync(layout.homes) ? readdirSync(layout.homes) : [])
      .filter((name) => name.startsWith("key-"));
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(keyed(RUN, { prompt: "first" })));
    await until("session c-1 named in a key run's home",
                () => keys().some((name) => isNamed(RUN, "c-1", join(layout.homes, name))));
    rmSync(hanging);
    const cli = Number(readFileSync(`${layout.state}/clis/${RUN}`, "utf8").split(" ")[0]);
    newSession("c-2");
    const other = await ran(device, keyed(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
    expect(other.end).toEqual({ exit_code: 0 });
    // The live run's CLI runs on, named, and its home is its own still.
    expect(alive(cli)).toBe(true);
    expect(existsSync(`${layout.state}/clis/${RUN}`)).toBe(true);
    expect(keys()).toHaveLength(1);
    expect(doors.posted(RUN).end).toBeUndefined();
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("the run's end posted and the run let go",
                () => doors.posted(RUN).end !== undefined && !device.runs.has(RUN));
    expect(keys()).toEqual([]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    await closed(device);
  });

  it("never sends a session another live run here writes, nor lets it go, until that run's " +
     "end sends it; a sent session's id then goes at the next run", async () => {
    const hanging = hangingClaude();
    writeFileSync(hanging, "");
    newSession("c-1");
    const { device } = await runner();
    device.link(true);
    await device.frame(launch(vendor(RUN, { prompt: "first" })));
    await named(RUN, "c-1");
    rmSync(hanging);
    newSession("c-2");
    const other = await ran(device, vendor(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
    expect(other.end).toEqual({ exit_code: 0 });
    expect(sessions()).toEqual([owners("c-2")]);
    expect(owedSet()).toContainEqual({ engine: "claude-code", sid: "c-1" });
    await device.frame({ v: LINK_VERSION, type: "cancel", run: RUN });
    await until("the run's end posted and the run let go",
                () => doors.posted(RUN).end !== undefined && !device.runs.has(RUN));
    expect(sessions().sort()).toEqual([owners("c-1"), owners("c-2")]);
    expect(doors.files.get(owners("c-1"))?.text).toBe("first\n");
    newSession("c-3");
    const third = await ran(device, vendor(RUN3, { conversation: `cv_${"e".repeat(32)}` }));
    expect(third.end).toEqual({ exit_code: 0 });
    expect(owedSet()).toEqual([{ engine: "claude-code", sid: "c-3" }]);
    await closed(device);
  });

  it("fetches a resume's session the owner's files hold into the engine's home before its " +
     "CLI starts, and takes its row", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    doors.files.set(owners("c-1"), { version: 20, text: "the owner's turn\n" });
    const { device } = await runner();
    device.link(true);
    const { events, end } = await ran(device, vendor(RUN, { session_id: "c-1",
                                                            prompt: "second" }));
    expect(end).toEqual({ exit_code: 0 });
    expect(recalled(events)).toBe("the owner's turn\n");
    // The row taken, its turn is sent against the owner's version: no conflict copy.
    expect(doors.files.get(owners("c-1"))?.text).toBe("the owner's turn\nsecond\n");
    expect(sessions()).toEqual([owners("c-1")]);
    await closed(device);
  });

  it("tells a resume's copy the owner's files no longer hold that it may not let go, a run " +
     "having made its folder read-only, and resumes it as it was left", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    newSession("c-1");
    const { device } = await runner();
    device.link(true);
    expect((await ran(device, vendor(RUN, { prompt: "first" }))).end).toEqual({ exit_code: 0 });
    doors.files.set(owners("c-1"), { version: 1000, text: null });
    const undo = unremovable(dirname(inHome(vendorHome(), "c-1")));
    try {
      const { events, end } = await ran(device, vendor(RUN2, { session_id: "c-1",
                                                               prompt: "second" }));
      expect([end, events.filter((event) => event["type"] === "ta.sync_unremoved"),
              recalled(events)]).toEqual([{ exit_code: 0 },
                                          [{ type: "ta.sync_unremoved", count: 1,
                                             paths: [owners("c-1")] }], "first\n"]);
    } finally {
      undo();
    }
    await closed(device);
  });

  it("tells a copy the gather left in the other home again at the run's staging; its row moved " +
     "on, a resume in that home fails, naming the session and its folder, till it is writable",
     async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    newSession("c-1");
    const { device } = await runner();
    device.link(true);
    expect((await ran(device, vendor(RUN, { prompt: "first" }))).end).toEqual({ exit_code: 0 });
    const left = inHome(vendorHome(), "c-1");
    const told = (events: Record<string, unknown>[]) =>
      events.filter((event) => event["type"] === "ta.sync_unremoved");
    const undo = unremovable(dirname(left));
    try {
      const keyed2 = await ran(device, keyed(RUN2, { session_id: "c-1", prompt: "second" }));
      const back = await ran(device, vendor(RUN3, { session_id: "c-1", prompt: "third" }));
      const error = back.events.find((event) => event["type"] === "ta.runner_error");
      expect([keyed2.end, told(keyed2.events), back.end,
              back.events.some((event) => event["type"] === "recalled"),
              readFileSync(left, "utf8"), doors.files.get(owners("c-1"))?.text])
        .toEqual([{ exit_code: 0 },
                  [1, 2].map(() => ({ type: "ta.sync_unremoved", count: 1,
                                      paths: [owners("c-1")] })),
                  { exit_code: 1 }, false, "first\n", "first\nsecond\n"]);
      expect(error?.["message"]).toContain("session c-1 is not resumed");
      expect(error?.["message"]).toContain(left);
    } finally {
      undo();
    }
    const again = await ran(device, vendor(`run_${"9".repeat(32)}`,
                                           { session_id: "c-1", prompt: "fourth" }));
    expect([again.end, recalled(again.events), doors.files.get(owners("c-1"))?.text])
      .toEqual([{ exit_code: 0 }, "first\nsecond\n", "first\nsecond\nfourth\n"]);
    await closed(device);
  });

  it("fails a resume, named, whose copy left another home here holds newer, unsent, its folder " +
     "read-only; once writable (and the door accepting it), the next resume moves the newer " +
     "copy in and recalls it", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    newSession("c-1");
    const { device } = await runner();
    device.link(true);
    expect((await ran(device, vendor(RUN, { prompt: "first" }))).end).toEqual({ exit_code: 0 });
    const left = inHome(vendorHome(), "c-1");
    const undo = unremovable(dirname(left));
    try {
      doors.refused.add(owners("c-1"));
      const key = await ran(device, keyed(RUN2, { session_id: "c-1", prompt: "second" }));
      const back = await ran(device, vendor(RUN3, { session_id: "c-1", prompt: "third" }));
      const error = back.events.find((event) => event["type"] === "ta.runner_error");
      expect([key.end, doors.files.get(owners("c-1"))?.text, back.end,
              back.events.some((event) => event["type"] === "recalled"),
              readFileSync(left, "utf8")])
        .toEqual([{ exit_code: 0 }, "first\n", { exit_code: 1 }, false, "first\n"]);
      expect(error?.["message"]).toContain("session c-1 is not resumed");
      expect(error?.["message"]).toContain(left);
    } finally {
      undo();
      doors.refused.clear();
    }
    const again = await ran(device, vendor(`run_${"9".repeat(32)}`,
                                           { session_id: "c-1", prompt: "fourth" }));
    expect([again.end, recalled(again.events), doors.files.get(owners("c-1"))?.text])
      .toEqual([{ exit_code: 0 }, "first\nsecond\n", "first\nsecond\nfourth\n"]);
    await closed(device);
  });

  it("fails a resume, named, whose copy the owner's files hold newer, its row only marked and " +
     "its folder read-only; once writable, the resume recalls the newer", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    newSession("c-1");
    const { device } = await runner();
    device.link(true);
    expect((await ran(device, vendor(RUN, { prompt: "first" }))).end).toEqual({ exit_code: 0 });
    doors.files.set(owners("c-1"), { version: 1000, text: "first\nelsewhere\n" });
    const copy = inHome(vendorHome(), "c-1");
    const undo = unremovable(dirname(copy));
    try {
      const { events, end } = await ran(device, vendor(RUN2, { session_id: "c-1",
                                                               prompt: "second" }));
      const error = events.find((event) => event["type"] === "ta.runner_error");
      expect([end, events.some((event) => event["type"] === "recalled"),
              readFileSync(copy, "utf8")]).toEqual([{ exit_code: 1 }, false, "first\n"]);
      expect(error?.["message"]).toContain("session c-1 is not resumed");
      expect(error?.["message"]).toContain(copy);
    } finally {
      undo();
    }
    const again = await ran(device, vendor(RUN3, { session_id: "c-1", prompt: "third" }));
    expect([again.end, recalled(again.events), doors.files.get(owners("c-1"))?.text])
      .toEqual([{ exit_code: 0 }, "first\nelsewhere\n", "first\nelsewhere\nthird\n"]);
    await closed(device);
  });

  it("never replaces a home's copy holding changes of its own, sent as a conflict copy",
     async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    doors.files.set(owners("c-1"), { version: 20, text: "theirs\n" });
    mkdirSync(dirname(inHome(vendorHome(), "c-1")), { recursive: true });
    writeFileSync(inHome(vendorHome(), "c-1"), "mine\n");
    const { device } = await runner();
    device.link(true);
    const { events, end } = await ran(device, vendor(RUN, { session_id: "c-1", prompt: "on" }));
    expect(end).toEqual({ exit_code: 0 });
    expect(recalled(events)).toBe("mine\n");
    expect(doors.files.get(owners("c-1"))?.text).toBe("theirs\n");
    const beside = sessions().filter((path) => path.startsWith(`${owners("c-1")}.ta-conflict-`));
    expect(beside.map((path) => doors.files.get(path)?.text)).toEqual(["mine\non\n"]);
    await closed(device);
  });

  it("takes a key run's session through the device's store the same way", async () => {
    installFake(layout, "claude-code", CLAUDE_SESSIONS);
    doors.files.set(owners("c-1"), { version: 20, text: "the owner's turn\n" });
    const { device } = await runner();
    device.link(true);
    const { events, end } = await ran(device, keyed(RUN, { session_id: "c-1",
                                                           prompt: "second" }));
    expect(end).toEqual({ exit_code: 0 });
    expect(recalled(events)).toBe("the owner's turn\n");
    expect(doors.files.get(owners("c-1"))?.text).toBe("the owner's turn\nsecond\n");
    expect(readFileSync(inHome(storeOf("claude-code"), "c-1"), "utf8"))
      .toBe("the owner's turn\nsecond\n");
    await closed(device);
  });

  it("never stages a session holding a secret's bytes", async () => {
    const token = `sk-ant-oat01-${"t".repeat(40)}`;
    installFake(layout, "claude-code", `${CLAUDE_SESSIONS}
fs.appendFileSync(file, ${JSON.stringify(token)});`);
    newSession("c-1");
    writeFileSync(join(vendorHome(), ".claude/.credentials.json"),
                  JSON.stringify({ claudeAiOauth: { accessToken: token } }));
    const { device } = await runner();
    device.link(true);
    const { events, end } = await ran(device, vendor(RUN));
    expect(end).toEqual({ exit_code: 0 });
    expect(sessions()).toEqual([]);
    expect(events).toContainEqual({ type: "ta.sync_refused", code: "secret_bytes",
                                    path: "{home}/.claude/projects/main/c-1.jsonl" });
    await closed(device);
  });

  describe("pi's, whose folder is its working folder's", () => {
    /** pi's folder for a session written in `cwd` (`getDefaultSessionDirPath`). */
    const folderOf = (cwd: string) => `--${cwd.slice(1).split("/").join("-")}--`;
    const owned = (cwd: string, sid: string, at = "2026-11-22T10-00-00") =>
      `/workspace/.sessions/owner/pi/.pi/agent/sessions/${folderOf(cwd)}/${at}_${sid}.jsonl`;
    /**
     * pi as a fake that keeps its sessions as pi 1.6.0 does: `--fork <id>` finds the id in any
     * folder and forks it into a new session here, `--session <path>` opens that file and
     * fails where its working folder is gone, and `--session <id>` found only in another
     * folder asks on stdin whether to fork it, reading the run's prompt as its answer.
     */
    const PI_SESSIONS = `const fs = require("node:fs"), path = require("node:path");
const sessions = path.join(process.env.PI_CODING_AGENT_DIR, "sessions");
const folder = "--" + process.cwd().slice(1).split("/").join("-") + "--";
const named = (id) => fs.existsSync(sessions) ? fs.readdirSync(sessions).flatMap((dir) =>
  fs.readdirSync(path.join(sessions, dir)).filter((name) => name.endsWith("_" + id + ".jsonl"))
    .map((name) => path.join(sessions, dir, name))) : [];
const header = (file) =>
  JSON.parse(fs.readFileSync(file, "utf8").split(String.fromCharCode(10))[0]);
const flag = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1]
  : null;
const fork = flag("--fork"), session = flag("--session");
let id = "p-new";
if (fork !== null) {
  if (named(fork).length === 0) {
    console.error("No session found matching '" + fork + "'");
    process.exit(1);
  }
  id = "p-forked";
} else if (session !== null && session.includes("/")) {
  if (!fs.existsSync(header(session).cwd)) {
    console.error("MissingSessionCwdError: " + header(session).cwd);
    process.exit(1);
  }
  id = header(session).id;
} else if (session !== null) {
  const found = named(session);
  if (found.length === 0) {
    console.error("No session found");
    process.exit(1);
  }
  if (!found.some((file) => path.basename(path.dirname(file)) === folder)) {
    if (!["y", "yes"].includes(input.trim().toLowerCase())) {
      console.log("Aborted.");
      process.exit(0);
    }
  }
  id = session;
}
const file = path.join(sessions, folder, "2026-12-09T00-00-00_" + id + ".jsonl");
fs.mkdirSync(path.dirname(file), { recursive: true });
if (!fs.existsSync(file)) {
  fs.writeFileSync(file, JSON.stringify({ type: "session", id, cwd: process.cwd() }) +
                   String.fromCharCode(10));
}
console.log(JSON.stringify({ type: "session", id }));
fs.appendFileSync(file, JSON.stringify({ type: "turn", input }) + String.fromCharCode(10));`;
    const header = (cwd: string, sid: string) =>
      `${JSON.stringify({ type: "session", id: sid, cwd })}\n`;

    it("forks a session written at another place, its fork's new session staged", async () => {
      installFake(layout, "pi", PI_SESSIONS);
      doors.files.set(owned("/workspace/agents/main", "p-1"),
                { version: 20, text: header("/workspace/agents/main", "p-1") });
      const { device } = await runner();
      device.link(true);
      const { events, end } = await ran(device, piStart({ session_id: "p-1",
                                                          session_moved: true }));
      expect(end).toEqual({ exit_code: 0 });
      const argv = events.find((event) => event["type"] === "seen")!["argv"] as string[];
      expect(argv.slice(-2)).toEqual(["--fork", "p-1"]);
      const cwd = `${layout.workspace}/agents/main`;
      expect(doors.files.get(owned(cwd, "p-forked", "2026-12-09T00-00-00"))?.text).toBe(
        `${header(cwd, "p-forked")}${JSON.stringify({ type: "turn", input: "hello" })}\n`);
      await closed(device);
    });

    it("fails a session not moved whose file is another folder's loudly, never asking on stdin",
       async () => {
      // This device's data folder moved: the session it wrote names a folder no longer there.
      installFake(layout, "pi", PI_SESSIONS);
      const gone = `${root}/moved-from/workspace/agents/main`;
      doors.files.set(owned(gone, "p-1"), { version: 20, text: header(gone, "p-1") });
      const { device } = await runner();
      device.link(true);
      const { events, end } = await ran(device, piStart({ session_id: "p-1" }));
      expect(end).toEqual({ exit_code: 1 });
      expect(events).not.toContainEqual({ type: "ta.line", text: "Aborted." });
      await closed(device);
    });
  });

  describe("across the device's two homes, its vendor sign-in's and its store", () => {
    it("resumes a conversation moved from a key run back to the vendor's with the key " +
       "run's turns", async () => {
      installFake(layout, "claude-code", CLAUDE_SESSIONS);
      newSession("c-1");
      const { device } = await runner();
      device.link(true);
      expect((await ran(device, vendor(RUN, { prompt: "one" }))).end).toEqual({ exit_code: 0 });
      const key = await ran(device, keyed(RUN2, { session_id: "c-1", prompt: "two" }));
      expect([key.end, recalled(key.events)]).toEqual([{ exit_code: 0 }, "one\n"]);
      const back = await ran(device, vendor(RUN3, { session_id: "c-1", prompt: "three" }));
      expect([back.end, recalled(back.events)]).toEqual([{ exit_code: 0 }, "one\ntwo\n"]);
      expect(doors.files.get(owners("c-1"))?.text).toBe("one\ntwo\nthree\n");
      expect(sessions()).toEqual([owners("c-1")]);
      await closed(device);
    });

    it("carries a turn the other home's copy holds unsent into the resume", async () => {
      installFake(layout, "claude-code", CLAUDE_SESSIONS);
      newSession("c-1");
      const { device } = await runner();
      device.link(true);
      doors.refused.add(owners("c-1"));
      expect((await ran(device, vendor(RUN, { prompt: "one" }))).end).toEqual({ exit_code: 0 });
      doors.refused.clear();
      const key = await ran(device, keyed(RUN2, { session_id: "c-1", prompt: "two" }));
      expect([key.end, recalled(key.events)]).toEqual([{ exit_code: 0 }, "one\n"]);
      expect(doors.files.get(owners("c-1"))?.text).toBe("one\ntwo\n");
      expect(existsSync(inHome(vendorHome(), "c-1"))).toBe(false);
      await closed(device);
    });

    /** One unsent copy in both homes: a move cut short between its write and its let-go. */
    const halfMoved = () => {
      for (const home of [vendorHome(), storeOf("claude-code")]) {
        mkdirSync(dirname(inHome(home, "c-1")), { recursive: true });
        writeFileSync(inHome(home, "c-1"), "one\n");
      }
    };

    it("ends a move cut short at the next resume, the copy left in the other home let go",
       async () => {
      installFake(layout, "claude-code", CLAUDE_SESSIONS);
      halfMoved();
      const { device } = await runner();
      device.link(true);
      const key = await ran(device, keyed(RUN, { session_id: "c-1", prompt: "two" }));
      expect([key.end, recalled(key.events)]).toEqual([{ exit_code: 0 }, "one\n"]);
      expect(doors.files.get(owners("c-1"))?.text).toBe("one\ntwo\n");
      expect(existsSync(inHome(vendorHome(), "c-1"))).toBe(false);
      await closed(device);
    });

    it("stages a move cut short's two equal copies once, at another conversation's run",
       async () => {
      installFake(layout, "claude-code", CLAUDE_SESSIONS);
      halfMoved();
      mkdirSync(layout.state, { recursive: true });
      writeFileSync(`${layout.state}/sessions-owed.json`,
                    JSON.stringify([{ engine: "claude-code", sid: "c-1" }]));
      const { device } = await runner();
      device.link(true);
      newSession("c-2");
      const other = await ran(device, vendor(RUN, { conversation: `cv_${"d".repeat(32)}` }));
      expect(other.end).toEqual({ exit_code: 0 });
      expect(sessions().sort()).toEqual([owners("c-1"), owners("c-2")]);
      expect(doors.files.get(owners("c-1"))?.text).toBe("one\n");
      await closed(device);
    });

    it("fails a resume loudly where both homes hold changes of their own, each copy left as " +
       "it is, and runs another conversation", async () => {
      installFake(layout, "claude-code", CLAUDE_SESSIONS);
      const copies = [inHome(vendorHome(), "c-1"), inHome(storeOf("claude-code"), "c-1")];
      for (const [at, text] of [[copies[0]!, "the vendor run's\n"],
                                [copies[1]!, "the key run's\n"]] as const) {
        mkdirSync(dirname(at), { recursive: true });
        writeFileSync(at, text);
      }
      const { device } = await runner();
      device.link(true);
      const { events, end } = await ran(device, keyed(RUN, { session_id: "c-1" }));
      expect(end).toEqual({ exit_code: 1 });
      const error = events.find((event) => event["type"] === "ta.runner_error")!;
      expect(error["message"]).toContain("two copies of session c-1 ");
      expect(error["message"]).toContain(copies[0]!);
      expect(error["message"]).toContain(copies[1]!);
      expect(events.some((event) => event["type"] === "seen")).toBe(false);
      expect(copies.map((at) => readFileSync(at, "utf8")))
        .toEqual(["the vendor run's\n", "the key run's\n"]);
      expect(sessions()).toEqual([]);
      newSession("c-2");
      const other = await ran(device, vendor(RUN2, { conversation: `cv_${"d".repeat(32)}` }));
      expect(other.end).toEqual({ exit_code: 0 });
      expect(sessions()).toEqual([owners("c-2")]);
      expect(copies.map((at) => readFileSync(at, "utf8")))
        .toEqual(["the vendor run's\n", "the key run's\n"]);
      await closed(device);
    });
  });

  describe("Gemini's chats, under the id each home gives the agent's folder", () => {
    const SID = "0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d";
    const NAME = "session-2026-11-22T10-00-0a1b2c3d.jsonl";
    /**
     * Gemini CLI as a fake that names its chats' folder as 0.66.0 does (`ProjectRegistry`):
     * the id `projects.json` gives the working folder, else the first of its name, `-1`,
     * `-2`... the registry gives no other folder and no `.project_root` names another for; a
     * resume of a session its folder lacks exits 1.
     */
    const GEMINI_SESSIONS = `const fs = require("node:fs"), path = require("node:path");
const gem = path.join(process.env.GEMINI_CLI_HOME, ".gemini");
const folder = process.cwd();
let listed = {};
try {
  listed = JSON.parse(fs.readFileSync(path.join(gem, "projects.json"), "utf8")).projects;
} catch {}
const owner = (id) => {
  try {
    return fs.readFileSync(path.join(gem, "tmp", id, ".project_root"), "utf8").trim();
  } catch {
    return null;
  }
};
let id = listed[folder];
if (id === undefined) {
  const taken = new Set(Object.values(listed));
  const fresh = path.basename(folder).toLowerCase();
  id = fresh;
  for (let n = 1; taken.has(id) || ![null, folder].includes(owner(id)); n += 1) {
    id = fresh + "-" + n;
  }
}
const sid = process.argv[process.argv.indexOf("--resume") + 1];
const chats = path.join(gem, "tmp", id, "chats");
const named = fs.existsSync(chats) ? fs.readdirSync(chats)
  .filter((name) => name.endsWith("-" + sid.slice(0, 8) + ".jsonl")) : [];
if (named.length === 0) {
  console.error("Invalid session identifier: " + sid);
  process.exit(1);
}
const file = path.join(chats, named[0]);
console.log(JSON.stringify({ type: "init", session_id: sid }));
console.log(JSON.stringify({ type: "recalled", text: fs.readFileSync(file, "utf8") }));
fs.appendFileSync(file, input + String.fromCharCode(10));`;
    /** Each file under `dir`, with its text. */
    const tree = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).sort()
      .map((rel) => [rel, existsSync(join(dir, rel)) && !lstatSync(join(dir, rel)).isDirectory()
        ? readFileSync(join(dir, rel), "utf8") : null]);

    it("fetches a session under the id the home's registry leaves the agent's folder, " +
       "another project's folder of that name untouched", async () => {
      installFake(layout, "gemini", GEMINI_SESSIONS);
      const gem = join(engineHome(layout, served().get("gemini")!), ".gemini");
      const theirs = join(root, "notes", "main");
      mkdirSync(join(gem, "tmp/main/chats"), { recursive: true });
      writeFileSync(join(gem, "oauth_creds.json"),
                    JSON.stringify({ access_token: "a", refresh_token: "r" }));
      writeFileSync(join(gem, "projects.json"), JSON.stringify({ projects: { [theirs]: "main" } }));
      writeFileSync(join(gem, "tmp/main/.project_root"), theirs);
      writeFileSync(join(gem, "tmp/main/chats/session-2026-01-01T00-00-ffffffff.jsonl"),
                    "theirs\n");
      const before = tree(join(gem, "tmp/main"));
      const owners = `/workspace/.sessions/owner/gemini/.gemini/tmp/main/chats/${NAME}`;
      doors.files.set(owners, { version: 20, text: "the owner's turn\n" });
      const { device } = await runner();
      device.link(true);
      const { events, end } = await ran(device, loginStart("gemini", {
        run: RUN, urls: runUrls(RUN, SECRET), session_id: SID, prompt: "second" }));
      expect(end).toEqual({ exit_code: 0 });
      expect(recalled(events)).toBe("the owner's turn\n");
      expect(readFileSync(join(gem, "tmp/main-1/chats", NAME), "utf8"))
        .toBe("the owner's turn\nsecond\n");
      expect(tree(join(gem, "tmp/main"))).toEqual(before);
      // Sent back to the one path the owner's files hold it at, never the home's own id's.
      expect(doors.files.get(owners)?.text).toBe("the owner's turn\nsecond\n");
      expect(sessions()).toEqual([owners]);
      await closed(device);
    });
  });
});

describe("the device's layout", () => {
  it("is the user's data folder by system, a Windows computer refused", () => {
    expect(dataFolder("darwin", {}, "/Users/u")).toBe(
      "/Users/u/Library/Application Support/TinyAssets");
    expect(dataFolder("linux", {}, "/home/u")).toBe("/home/u/.local/share/tinyassets");
    expect(dataFolder("linux", { XDG_DATA_HOME: "/d" }, "/home/u")).toBe("/d/tinyassets");
    expect(dataFolder("linux", { XDG_DATA_HOME: "rel" }, "/home/u")).toBe(
      "/home/u/.local/share/tinyassets");
    expect(() => deviceSystem("win32")).toThrow(/untangle\/device-windows/);
  });

  it("keeps its runs' scratch in the user's cache folder by system, as the system names it",
     () => {
    expect(cacheFolder("darwin", {}, "/Users/u")).toBe("/Users/u/Library/Caches/TinyAssets");
    expect(cacheFolder("linux", {}, "/home/u")).toBe("/home/u/.cache/tinyassets");
    expect(cacheFolder("linux", { XDG_CACHE_HOME: "/c" }, "/home/u")).toBe("/c/tinyassets");
    expect(cacheFolder("linux", { XDG_CACHE_HOME: "rel" }, "/home/u")).toBe(
      "/home/u/.cache/tinyassets");
    expect(cacheFolder("linux", { XDG_CACHE_HOME: "" }, "/home/u")).toBe(
      "/home/u/.cache/tinyassets");
  });

  it("names every folder under the real path of its root, taken once", () => {
    const real = join(root, "real");
    mkdirSync(real);
    symlinkSync(real, join(root, "linked"));
    const linked = deviceLayout(join(root, "linked", "TinyAssets"),
                                join(root, "linked", "cache"), process.execPath);
    expect(linked.root).toBe(`${realpathSync.native(real)}/TinyAssets`);
    expect(linked.workspace.startsWith(linked.root)).toBe(true);
    // Its scratch in its cache folder, outside the owner's files, under that folder's real path.
    expect(linked.scratch).toBe(`${realpathSync.native(real)}/cache/scratch`);
    expect(statSync(dirname(linked.scratch)).mode & 0o777).toBe(0o700);
    expect(linked.ruleOwner).toBe(process.getuid!());
  });
});

describe("the fence", () => {
  /** A fence on `paths`, and whether it has told of a change. */
  const fenced = (paths: readonly string[]) => {
    const told = { now: false };
    return { fence: new Fence(paths, () => { told.now = true; }), told };
  };

  it("sees a policy source made mid-run under folders that weren't there", async () => {
    // As `/etc/claude-code/managed-settings.json` appearing on a machine with no such folder.
    const { fence, told } = fenced([join(root, "etc", "claude-code", "managed-settings.json")]);
    // Its folders made, that event seen (by a watch of the test's own, after the fence's)
    // before the source is: the fence watches the new folder only by watching again.
    const seen = new Promise((resolve) => {
      const own = watch(root, () => { own.close(); resolve(undefined); });
    });
    mkdirSync(join(root, "etc", "claude-code"), { recursive: true });
    await seen;
    // Its folders made is no change of the source itself.
    expect(await fence.held()).toBe(true);
    writeFileSync(join(root, "etc", "claude-code", "managed-settings.json"), "{}");
    await until("the fence's word of a change", () => told.now);
    fence.close();
  });

  for (const [how, remake] of [
    ["removed and made again", (folder: string) => {
      rmSync(folder, { recursive: true });
      mkdirSync(folder);
    }],
    ["replaced by a rename", (folder: string) => {
      mkdirSync(`${folder}.new`);
      renameSync(`${folder}.new`, folder);
    }],
  ] as const) {
    it(`sees a policy source made in a watched folder ${how} mid-run`, async () => {
      // As `/etc/claude-code` replaced by config management, then a managed file written in it.
      const folder = join(root, "claude-code");
      mkdirSync(folder);
      const { fence, told } = fenced([join(folder, "managed-settings.json")]);
      // The folder's own change seen (a watch of the test's own, after the fence's) before the
      // source is written: the fence sees it only by watching the new folder.
      const seen = new Promise((resolve) => {
        const own = watch(root, () => { own.close(); resolve(undefined); });
      });
      remake(folder);
      await seen;
      expect(await fence.held()).toBe(true);
      writeFileSync(join(folder, "managed-settings.json"), "{}");
      await until("the fence's word of a change", () => told.now);
      fence.close();
    });
  }

  it("stops a run whose sign-in was another for a moment, though it is switched back", async () => {
    const config = join(root, ".claude.json");
    const as = (account: string) => JSON.stringify({ oauthAccount: {
      accountUuid: account, organizationUuid: `org-${account}` }, numStartups: 1 });
    writeFileSync(config, as("pro"));
    const told = { now: false };
    const fence = new Fence([], () => { told.now = true; }, undefined, {
      paths: [config], holds: () => Promise.resolve(true),
      who: () => whoIn(config, ["oauthAccount.accountUuid", "oauthAccount.organizationUuid"]) });
    // A write of its own (the CLI's counters) under the same sign-in changes no one.
    writeFileSync(config, as("pro").replace("1", "2"));
    expect(await fence.held()).toBe(true);
    writeFileSync(config, as("team"));
    await until("the fence's word of a change", () => told.now);
    writeFileSync(config, as("pro"));
    expect(await fence.held()).toBe(false);
    fence.close();
  });

  it("reads its files and who is signed in at once when asked, before any event arrives", () => {
    const config = join(root, ".claude.json");
    writeFileSync(config, JSON.stringify({ oauthAccount: { accountUuid: "pro" } }));
    // Watches that never fire: only the read at once can see the change.
    const silent = () => watch(root, () => undefined);
    const told = { now: false };
    const fence = new Fence([], () => { told.now = true; }, silent, {
      paths: [config], holds: () => Promise.resolve(true),
      who: () => whoIn(config, ["oauthAccount.accountUuid"]) });
    expect(fence.now()).toBe(true);
    writeFileSync(config, JSON.stringify({ oauthAccount: { accountUuid: "team" } }));
    expect(fence.now()).toBe(false);
    expect(told.now).toBe(true);
    fence.close();
  });

  it("reads who is signed in by the record's keys alone, none where it can't", () => {
    const config = join(root, ".claude.json");
    const keys = ["oauthAccount.accountUuid", "oauthAccount.organizationUuid"];
    writeFileSync(config, JSON.stringify({ oauthAccount: { accountUuid: "a", organizationUuid: "o",
                                                         emailAddress: "x" } }));
    expect(whoIn(config, keys)).toBe(JSON.stringify(["a", "o"]));
    writeFileSync(config, "not json");
    expect(whoIn(config, keys)).toBe(JSON.stringify([null, null]));
    expect(whoIn(join(root, "none"), keys)).toBe(JSON.stringify([null, null]));
  });

  it("judges a change to its sign-in again, stopping only one that no longer holds",
     async () => {
    const signin = join(root, ".credentials.json");
    writeFileSync(signin, "pro");
    const told = { now: false };
    const judged: string[] = [];
    const fence = new Fence([], () => { told.now = true; }, undefined, {
      paths: [signin],
      holds: () => {
        const now = readFileSync(signin, "utf8");
        judged.push(now);
        return Promise.resolve(now !== "team");
      } });
    writeFileSync(signin, "pro, refreshed");
    await until("the refreshed sign-in judged", () => judged.includes("pro, refreshed"));
    expect(told.now).toBe(false);
    expect(await fence.held()).toBe(true);
    writeFileSync(signin, "team");
    await until("the fence's word of a change", () => told.now);
    fence.close();
  });

  it("fences a hooked Claude Code run's policy sources and sign-in, an unhooked one's none",
     () => {
    const rec = served().get("claude-code")!;
    const policy = (rec.cli.decide as unknown as { device: { policy: { admin_sources: Record<
      "linux" | "darwin", string[]> } } }).device.policy;
    const home = "/h";
    for (const system of ["linux", "darwin"] as const) {
      const { paths, signin } = fencedPaths(rec, home, system, true);
      expect(paths).toEqual(expect.arrayContaining(policy.admin_sources[system]));
      expect(paths).toContain("/h/.claude/settings.json");
      expect(signin).toEqual(rec.cli.secret_paths.map((path) => path.replace("{home}", home)));
    }
    expect(fencedPaths(rec, home, "linux", false)).toEqual({ paths: [], signin: [], who: null });
    // Who is signed in, read from the home's own file by the record's keys.
    mkdirSync(join(root, ".claude"), { recursive: true });
    writeFileSync(join(root, ".claude", ".claude.json"), JSON.stringify(
      { oauthAccount: { accountUuid: "a", organizationUuid: "o" } }));
    expect(fencedPaths(rec, root, "linux", true).who?.()).toBe(JSON.stringify(["a", "o"]));
  });

  it("sees a file renamed over a fenced one, the second time too", async () => {
    const file = join(root, "hooks.cjs");
    writeFileSync(file, "the program");
    const { fence, told } = fenced([file]);
    // An identical copy renamed over it first, which changes nothing, its event seen (by a
    // watch of the test's own on the folder) before another is renamed over it.
    const seen = new Promise((resolve) => {
      const own = watch(root, () => { own.close(); resolve(undefined); });
    });
    writeFileSync(join(root, "same"), "the program");
    renameSync(join(root, "same"), file);
    await seen;
    expect(await fence.held()).toBe(true);
    writeFileSync(join(root, "other"), "another program");
    renameSync(join(root, "other"), file);
    await until("the fence's word of a change", () => told.now);
    fence.close();
  });

  it("sees a folder made in a fenced one, and a file then written into it", async () => {
    const skills = join(root, "skills");
    mkdirSync(skills);
    const made = fenced([skills]);
    mkdirSync(join(skills, "x"));
    await until("the fence's word of the folder made", () => made.told.now);
    made.fence.close();
    // Held with the folder there, a file written into it is a change too.
    const written = fenced([skills]);
    writeFileSync(join(skills, "x", "SKILL.md"), "!id");
    await until("the fence's word of the file written", () => written.told.now);
    written.fence.close();
  });

  it("fails loudly when a folder's watch cannot be added, so no run starts half watched",
     async () => {
    const skills = join(root, "skills");
    mkdirSync(join(skills, "x"), { recursive: true });
    const added: ReturnType<typeof watch>[] = [];
    const closed: boolean[] = [];
    // The system's limit reached at the second folder (`max_user_watches`).
    const watchOf = (folder: string, listener: () => void) => {
      if (added.length === 1) {
        throw new Error("ENOSPC: System limit for number of file watchers reached");
      }
      const one = watch(folder, listener);
      one.on("close", () => closed.push(true));
      added.push(one);
      return one;
    };
    expect(() => new Fence([skills], () => undefined, watchOf)).toThrow(/ENOSPC/);
    // The watch added before the refusal is let go with it.
    await until("the watch added before the refusal closed", () => closed.length === 1);
  });

  it("tells of a change when a watch fails later, its error", async () => {
    const skills = join(root, "skills");
    mkdirSync(skills);
    const watchers: ReturnType<typeof watch>[] = [];
    const watchOf = (folder: string, listener: () => void) => {
      const one = watch(folder, listener);
      watchers.push(one);
      return one;
    };
    const told = { now: false };
    const fence = new Fence([skills], () => { told.now = true; }, watchOf);
    watchers[0]!.emit("error", new Error("the watch was lost"));
    expect(told.now).toBe(true);
    fence.close();
  });

  it("sees a fenced path that was not there made, a folder or a file", async () => {
    const { fence, told } = fenced([join(root, "agents")]);
    mkdirSync(join(root, "agents"));
    await until("the fence's word of a change", () => told.now);
    fence.close();
  });
});

describe("the runner's calls by the protected install's helper", () => {
  it("go up the pipe whole, with the key's stand-in, and read their answer as it comes",
     async () => {
    const sent: Up[] = [];
    const relay = relayedFetch((message) => sent.push(message));
    const asked = relay.fetch(`${ORIGIN}/device/report`, {
      method: "POST", body: JSON.stringify({ epoch: 1 }),
      headers: { authorization: `Bearer ${KEY_STAND_IN}` } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const call = sent[0] as Call;
    expect(call).toMatchObject({ type: "fetch", url: `${ORIGIN}/device/report`, method: "POST",
                                 headers: { authorization: `Bearer ${KEY_STAND_IN}` },
                                 redirect: "follow" });
    expect(Buffer.from(call.body!, "base64").toString("utf8")).toBe('{"epoch":1}');
    relay.down({ type: "head", id: call.id, status: 200, headers: [["x-said", "yes"]] });
    const answer = await asked;
    expect([answer.status, answer.headers.get("x-said")]).toEqual([200, "yes"]);
    relay.down({ type: "chunk", id: call.id, data: Buffer.from("ab").toString("base64") });
    relay.down({ type: "chunk", id: call.id, data: Buffer.from("c").toString("base64") });
    relay.down({ type: "end", id: call.id });
    expect(await answer.text()).toBe("abc");

    // A call with no body has none, nor has an answer whose status has none; a refusal fails.
    const empty = relay.fetch(`${ORIGIN}/x`, { method: "GET" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((sent[1] as Call).body).toBeNull();
    relay.down({ type: "head", id: (sent[1] as Call).id, status: 204, headers: [] });
    expect((await empty).body).toBeNull();
    const refused = relay.fetch("https://elsewhere.example/", { method: "GET" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    relay.down({ type: "fail", id: (sent[2] as Call).id, said: "not the doors" });
    await expect(refused).rejects.toThrow("not the doors");
  });
});

describe("the device's own calls, as the protected install's helper reads them", () => {
  it("are its report, by POST with no query, and the egress host's run doors, by the parsed URL",
     () => {
    const report = `${ORIGIN}/device/report`;
    const run = `run_${"a".repeat(32)}`;
    expect([
      deviceCall("POST", report),
      deviceCall("POST", `${EGRESS_ORIGIN}/sync/changes`),
      // The model door's own query is the engine's.
      deviceCall("POST", `${EGRESS_ORIGIN}/r/${run}/events?beta=true`),
    ]).toEqual(["report", "door", "door"]);
    for (const [method, url] of [
      ["POST", `${report}?x=1`], ["POST", `${report}?`], ["POST", `${report}#x`],
      ["GET", report], ["POST", `${ORIGIN}/device/report/`], ["POST", `${ORIGIN}/api/x`],
      ["POST", `${ORIGIN}/device/x/../report`.replace("/x/..", "/%2e%2e")],
      ["POST", `${EGRESS_ORIGIN}/not-a-door`], ["POST", `${EGRESS_ORIGIN}:8443/sync/changes`],
      ["POST", report.replace("https://", "https://user@")],
      ["POST", "https://elsewhere.example/device/report"], ["POST", "not a url"],
    ]) {
      expect(deviceCall(method!, url!), `${method} ${url}`).toBeNull();
    }
  });
});

describe("the protected install's own Node, where the desktop has none", () => {
  it("is the release pinned for each system, as a release's manifest names it", () => {
    expect(nodeTarball(nodeSystem("linux", "x64")))
      .toBe(`node-${NODE_RELEASE.version}-linux-x64.tar.xz`);
    expect(() => nodeTarball(nodeSystem("linux", "ia32")))
      .toThrow(/no Node release is pinned for linux-ia32/);
    expect(() => nodeTarball(nodeSystem("win32", "x64"))).toThrow(/pinned for win32-x64/);
    const tarballs = nodeTarballs("https://nodes.example");
    expect(Object.keys(tarballs).sort())
      .toEqual(["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"]);
    expect(tarballs["linux-x64"]).toEqual({
      url: "https://nodes.example/node-v22.23.5-linux-x64.tar.xz", size: 31_062_912,
      sha256: "cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8" });
    expect(tarballs["darwin-arm64"]).toEqual({
      url: "https://nodes.example/node-v22.23.5-darwin-arm64.tar.xz", size: 25_919_840,
      sha256: "d0c68c321161bb2c6483efea9a343010dea8e5e7f60d73c6a7eba140016d662f" });
  });

  it("and the release it comes with are staged only under a folder root alone writes, never " +
     "one another may", () => {
    // The system's temporary folder: writable by every user (or a user's own), so unfit. The
    // root trials show a release staged, used and gone under the helper's own state
    // (`test/root-trials.ts`).
    const parent = join(mkdtempSync(join(tmpdir(), "ta-staging-unfit-")), "fetch");
    try {
      expect(() => stagingFolder(parent)).toThrow(/staged only where root alone writes/);
      expect(readdirSync(parent)).toEqual([]);
    } finally {
      rmSync(join(parent, ".."), { recursive: true, force: true });
    }
  });
});
