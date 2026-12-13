/**
 * The app's host of the device runner (`app/runner-host.ts`), its Electron utility process a
 * fake: a runner is forked only once the last one's exit is seen, so one runner runs at a
 * time; a runner is stopped by its `stop` message, never a signal, and the stop resolves at its
 * exit, at the app's quit and at an unpair alike (`desktop-quit-settles.md`); a stopped runner
 * that does not exit by `END_MS` is sent SIGKILL, and its exit awaited;
 * and a bundle whose bytes are not the ones it was built with (`app/runner-bundle.ts`) is never
 * started, the app told; and a runner runs on the pinned Node's folder first on its PATH, that
 * Node handed it at its open (`device-node.md`); the owner's asks go to the runner, and a
 * sign-in's page is opened only while it waits, and only its record's own (`signinShape`);
 * and the owner's runs at once goes to the runner at each open and at each change, off as
 * null, no limit (`device-capacity.md`), and so do the folders the owner grants, none as none
 * (`desktop-folders.md`); and how many runs are going here follows the running
 * runner's word, and is 0 once it exits, so nothing is kept awake for a runner that is gone
 * (`desktop-keep-awake.md`).
 */
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A runner's utility process: its options and messages kept, its kills counted, its exit the
 * test's to give. */
class Child extends EventEmitter {
  static next = 900_000;
  readonly pid = Child.next++;
  readonly messages: unknown[] = [];
  kills = 0;
  constructor(readonly options: { env?: Record<string, string | undefined> }) {
    super();
  }
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  kill(): boolean {
    this.kills += 1;
    return true;
  }
}

const forked: Child[] = [];
vi.mock("electron", () => ({
  utilityProcess: { fork: (_: string, __: string[], options: Child["options"]) => {
    const child = new Child(options);
    forked.push(child);
    return child;
  } },
}));

const { RunnerHost } = await import("../app/runner-host.ts");
const { END_MS } = await import("./stop.ts");
const { digestOf } = await import("../app/runner-bundle.ts");
const { runnerPath } = await import("../install/env.ts");
const { served } = await import("../../sources/src/served.ts");

class Link extends EventEmitter {
  readonly state = { kind: "online" };
  reattach(): void {}
}

class Pairing extends EventEmitter {
  key: string | null = "key";
  link: Link | null = new Link();
}

/** The owner's runs at once as the app keeps it (`app/capacity.ts`), the test's to set. */
class Capacity extends EventEmitter {
  value: number | null = null;
}

/** The folders the owner grants, as the app keeps them (`app/folders.ts`), the test's to set. */
class Granted extends EventEmitter {
  value: string[] | null = null;
}

let dir = "";
let bundle = { bundle: "", digest: "", node: "" };
let capacity = new Capacity();
let folders = new Granted();
/** Each refusal the host gave the app. */
const refused: Error[] = [];
const refuse = (error: Error) => {
  refused.push(error);
};
beforeEach(() => {
  forked.length = 0;
  refused.length = 0;
  capacity = new Capacity();
  folders = new Granted();
  dir = mkdtempSync(join(tmpdir(), "ta-host-"));
  bundle = { bundle: join(dir, "bundle.mjs"), digest: digestOf(join(dir, "bundle.mjs")),
             node: join(dir, "bin", "node") };
  mkdirSync(join(dir, "bin"));
  writeFileSync(bundle.node, "");
  writeFileSync(bundle.bundle, "");
  writeFileSync(bundle.digest, `${createHash("sha256").update("").digest("hex")}\n`);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("the runner's host", () => {
  it("forks a new link's runner only once the old one's exit is seen", () => {
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never,
                                folders as never, refuse);
    expect(forked).toHaveLength(1);
    pairing.link = new Link();
    pairing.emit("changed");
    // The old runner is told to stop, and nothing is forked while it runs on.
    expect(forked[0]!.messages.at(-1)).toEqual({ type: "stop" });
    expect(forked).toHaveLength(1);
    pairing.emit("changed");
    expect(forked).toHaveLength(1);
    forked[0]!.emit("exit", 0);
    expect(forked).toHaveLength(2);
    host.stop();
    forked[1]!.emit("exit", 0);
    expect(forked).toHaveLength(2);
  });

  it("runs the runner on the pinned Node's folder first on its PATH, and hands it that Node",
     () => {
    const host = new RunnerHost(new Pairing() as never, bundle, capacity as never,
                                folders as never, refuse);
    const [child] = forked;
    expect(child!.options.env?.["PATH"]).toBe(runnerPath(bundle.node));
    expect(child!.messages[0]).toEqual({ type: "open", key: "key", node: bundle.node,
                                         capacity: null, folders: [] });
    host.stop();
  });

  it("starts no runner while its Node is not there, and says so", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    rmSync(bundle.node);
    new RunnerHost(new Pairing() as never, bundle, capacity as never, folders as never, refuse);
    expect(forked).toHaveLength(0);
    expect(said).toHaveBeenCalledWith(expect.stringContaining(bundle.node));
  });

  it("starts no runner whose Node's folder no PATH can name, says why, and throws nothing", () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    mkdirSync(join(dir, "a:b"));
    const node = join(dir, "a:b", "node");
    writeFileSync(node, "");
    new RunnerHost(new Pairing() as never, { ...bundle, node }, capacity as never,
                   folders as never, refuse);
    expect(forked).toHaveLength(0);
    expect(refused).toHaveLength(0);
    expect(said).toHaveBeenCalledWith(expect.stringContaining("which no PATH can name"));
  });

  it("stops a runner by its stop message, never a signal, the stop resolving only at its exit, " +
     "at the quit and at an unpair alike", async () => {
    const said = vi.spyOn(console, "log").mockImplementation(() => {});
    const settled = (promise: Promise<void>) => {
      let done = false;
      void promise.then(() => { done = true; });
      return async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return done;
      };
    };
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never,
                                folders as never, refuse);
    // Unpaired: told to stop, not killed.
    pairing.key = null;
    pairing.link = null;
    pairing.emit("changed");
    expect(forked[0]!.messages.at(-1)).toEqual({ type: "stop" });
    // The quit meanwhile awaits that same runner's exit.
    const quit = settled(host.stop());
    expect(await quit()).toBe(false);
    forked[0]!.emit("exit", 0);
    expect(await quit()).toBe(true);
    expect(said).toHaveBeenCalledWith(expect.stringMatching(
      /^this computer's runner stopped \d+ ms after it was asked \(exit 0\)$/));
    // A runner running at the quit: told to stop, and the quit waits for its exit.
    const again = new RunnerHost(new Pairing() as never, bundle, capacity as never,
                                 folders as never, refuse);
    const stopped = settled(again.stop());
    expect(forked[1]!.messages.at(-1)).toEqual({ type: "stop" });
    expect(await stopped()).toBe(false);
    forked[1]!.emit("exit", 0);
    expect(await stopped()).toBe(true);
    expect(forked.map((child) => child.kills)).toEqual([0, 0]);
  });

  it("sends a stopped runner that has not exited by its bound SIGKILL, and still awaits its " +
     "exit", () => {
    const killed = vi.spyOn(process, "kill").mockImplementation(() => true);
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never,
                                folders as never, refuse);
    pairing.link = new Link();
    pairing.emit("changed");
    vi.advanceTimersByTime(END_MS - 1);
    expect(killed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(killed).toHaveBeenCalledWith(forked[0]!.pid, "SIGKILL");
    expect(forked).toHaveLength(1);
    forked[0]!.emit("exit", null);
    expect(forked).toHaveLength(2);
    host.stop();
  });

  it("starts no runner whose bytes are not the ones it was built with, nor one with no " +
     "SHA-256, and tells the app, paired or not", () => {
    const unfit = /^the runner at .+bundle\.mjs is not the one this app was built with \(its /;
    writeFileSync(bundle.bundle, "export {}; // changed after it was built\n");
    // Not paired: refused as the host is made, so the app stops at its start.
    const unpaired = new Pairing();
    unpaired.key = null;
    new RunnerHost(unpaired as never, bundle, capacity as never, folders as never, refuse);
    expect(refused.map((error) => error.message)).toEqual([expect.stringMatching(unfit)]);
    // Refused for good: a later pairing starts nothing.
    unpaired.key = "key";
    unpaired.emit("changed");
    expect(forked).toHaveLength(0);
    // Changed after its first start: the next start is refused.
    writeFileSync(bundle.bundle, "");
    const pairing = new Pairing();
    new RunnerHost(pairing as never, bundle, capacity as never, folders as never, refuse);
    expect(forked).toHaveLength(1);
    writeFileSync(bundle.bundle, "export {}; // changed after it was started\n");
    forked[0]!.emit("exit", 1);
    vi.runAllTimers();
    expect(forked).toHaveLength(1);
    expect(refused.map((error) => error.message)).toEqual([expect.stringMatching(unfit),
                                                           expect.stringMatching(unfit)]);
    rmSync(bundle.digest);
    new RunnerHost(new Pairing() as never, bundle, capacity as never, folders as never, refuse);
    expect(forked).toHaveLength(1);
    expect(refused[2]?.message).toMatch(/^the runner's SHA-256 is not at /);
  });

  it("hands the runner the owner's runs at once at each open and at each change, off as " +
     "no limit", () => {
    const set = (value: number | null) => {
      capacity.value = value;
      capacity.emit("changed");
    };
    const sent = (child: Child) => child.messages.filter((message) =>
      (message as { type: string }).type === "capacity");
    capacity.value = 3;
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never,
                                folders as never, refuse);
    expect(forked[0]!.messages[0]).toEqual({ type: "open", key: "key", node: bundle.node,
                                             capacity: 3, folders: [] });
    set(7);
    set(null);
    expect(sent(forked[0]!)).toEqual([{ type: "capacity", capacity: 7 },
                                      { type: "capacity", capacity: null }]);
    // The next runner is opened with it as it stands then: off, no limit.
    pairing.link = new Link();
    pairing.emit("changed");
    forked[0]!.emit("exit", 0);
    expect(forked[1]!.messages[0]).toEqual({ type: "open", key: "key", node: bundle.node,
                                             capacity: null, folders: [] });
    host.stop();
    set(5);
    expect(sent(forked[1]!)).toEqual([]);
  });

  it("hands the runner the folders the owner grants at each open and at each change, none as " +
     "none", () => {
    const grant = (value: string[] | null) => {
      folders.value = value;
      folders.emit("changed");
    };
    const sent = (child: Child) => child.messages.filter((message) =>
      (message as { type: string }).type === "folders");
    folders.value = ["/Users/me/project"];
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never, folders as never,
                                refuse);
    expect(forked[0]!.messages[0]).toEqual({ type: "open", key: "key", node: bundle.node,
                                             capacity: null, folders: ["/Users/me/project"] });
    grant(["/Users/me/project", "/Volumes/Disk/x"]);
    grant(null);
    expect(sent(forked[0]!)).toEqual([
      { type: "folders", folders: ["/Users/me/project", "/Volumes/Disk/x"] },
      { type: "folders", folders: [] }]);
    // The next runner is opened with them as they stand then: none.
    pairing.link = new Link();
    pairing.emit("changed");
    forked[0]!.emit("exit", 0);
    expect(forked[1]!.messages[0]).toEqual({ type: "open", key: "key", node: bundle.node,
                                             capacity: null, folders: [] });
    host.stop();
    grant(["/Users/me/project"]);
    expect(sent(forked[1]!)).toEqual([]);
  });

  it("counts the runs going here as the running runner tells them, and none once it exits " +
     "or once this computer is unpaired",
     () => {
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, capacity as never,
                                folders as never, refuse);
    let told = 0;
    host.on("changed", () => { told += 1; });
    expect(host.live).toBe(0);
    forked[0]!.emit("message", { type: "runs", live: 2 });
    expect([host.live, told]).toEqual([2, 1]);
    // A runner that crashes holds no run: its count goes with it.
    forked[0]!.emit("exit", 1);
    expect([host.live, told]).toEqual([0, 2]);
    vi.runAllTimers();
    // A new link's runner: the old one's word is not counted once it is told to stop.
    forked[1]!.emit("message", { type: "runs", live: 1 });
    pairing.link = new Link();
    pairing.emit("changed");
    expect(host.live).toBe(0);
    forked[1]!.emit("message", { type: "runs", live: 3 });
    expect(host.live).toBe(0);
    // Unpaired (Unpair, or a removal in the owner's app): the runner told to stop, and its
    // count gone at once, not at its exit.
    forked[1]!.emit("exit", 0);
    forked[2]!.emit("message", { type: "runs", live: 2 });
    expect(host.live).toBe(2);
    pairing.key = null;
    pairing.link = null;
    pairing.emit("changed");
    expect(host.live).toBe(0);
    host.stop();
  });

  it("hands the owner's asks to the runner, and opens only a waiting sign-in's page held to " +
     "its record", () => {
    const host = new RunnerHost(new Pairing() as never, bundle, capacity as never,
                                folders as never, refuse);
    const [child] = forked;
    host.askRunner({ type: "login", engine: "claude-code" });
    expect(child!.messages.at(-1)).toEqual({ type: "login", engine: "claude-code" });
    const login = served().get("claude-code")!.cli.login!.url;
    const page = `https://${login.hosts[0]}${login.path}?${new URLSearchParams({
      ...login.params as Record<string, string>, code_challenge: "c".repeat(43),
      state: "s".repeat(43) }).toString()}`;
    const told = (report: Record<string, unknown>) => child!.emit("message", {
      type: "signin", engine: "claude-code", state: "open", url: page, code: null,
      accepts_code: true, reason: null, ...report });
    expect(() => host.signinPage()).toThrow(/no sign-in here shows/);
    told({});
    expect(host.signinPage()).toBe(page);
    told({ state: "code_sent" });
    expect(host.signinPage()).toBe(page);
    // Off its record's page, or no longer waiting: never opened.
    for (const report of [{ url: page.replace("claude.com/cai", "claude.ai") },
                          { url: `${page}&extra=1` }, { engine: "codex" }, { engine: "pi" },
                          { state: "signed_in" }, { state: "cancelled" }]) {
      told(report);
      expect(() => host.signinPage()).toThrow(/no sign-in here shows/);
    }
    host.stop();
  });
});
