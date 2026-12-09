/**
 * The app's host of the device runner (`app/runner-host.ts`), its Electron utility process a
 * fake: a runner is forked only once the last one's exit is seen, so one runner runs at a
 * time; a stopped runner that does not exit by `END_MS` is sent SIGKILL, and its exit awaited;
 * and a bundle whose bytes are not the ones it was built with (`app/runner-bundle.ts`) is never
 * started, the app told.
 */
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A runner's utility process: its kills counted, its exit the test's to give. */
class Child extends EventEmitter {
  static next = 900_000;
  readonly pid = Child.next++;
  kills = 0;
  postMessage(): void {}
  kill(): boolean {
    this.kills += 1;
    return true;
  }
}

const forked: Child[] = [];
vi.mock("electron", () => ({
  utilityProcess: { fork: () => {
    const child = new Child();
    forked.push(child);
    return child;
  } },
}));

const { END_MS, RunnerHost } = await import("../app/runner-host.ts");
const { digestOf } = await import("../app/runner-bundle.ts");

class Link extends EventEmitter {
  readonly state = { kind: "online" };
  reattach(): void {}
}

class Pairing extends EventEmitter {
  key: string | null = "key";
  link: Link | null = new Link();
}

let dir = "";
let bundle = { bundle: "", digest: "" };
/** Each refusal the host gave the app. */
const refused: Error[] = [];
const refuse = (error: Error) => {
  refused.push(error);
};
beforeEach(() => {
  forked.length = 0;
  refused.length = 0;
  dir = mkdtempSync(join(tmpdir(), "ta-host-"));
  bundle = { bundle: join(dir, "bundle.mjs"), digest: digestOf(join(dir, "bundle.mjs")) };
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
    const host = new RunnerHost(pairing as never, bundle, refuse);
    expect(forked).toHaveLength(1);
    pairing.link = new Link();
    pairing.emit("changed");
    // The old runner is told to stop, and nothing is forked while it runs on.
    expect(forked[0]!.kills).toBe(1);
    expect(forked).toHaveLength(1);
    pairing.emit("changed");
    expect(forked).toHaveLength(1);
    forked[0]!.emit("exit", 0);
    expect(forked).toHaveLength(2);
    host.stop();
    forked[1]!.emit("exit", 0);
    expect(forked).toHaveLength(2);
  });

  it("sends a stopped runner that has not exited by its bound SIGKILL, and still awaits its " +
     "exit", () => {
    const killed = vi.spyOn(process, "kill").mockImplementation(() => true);
    const pairing = new Pairing();
    const host = new RunnerHost(pairing as never, bundle, refuse);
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
    new RunnerHost(unpaired as never, bundle, refuse);
    expect(refused.map((error) => error.message)).toEqual([expect.stringMatching(unfit)]);
    // Refused for good: a later pairing starts nothing.
    unpaired.key = "key";
    unpaired.emit("changed");
    expect(forked).toHaveLength(0);
    // Changed after its first start: the next start is refused.
    writeFileSync(bundle.bundle, "");
    const pairing = new Pairing();
    new RunnerHost(pairing as never, bundle, refuse);
    expect(forked).toHaveLength(1);
    writeFileSync(bundle.bundle, "export {}; // changed after it was started\n");
    forked[0]!.emit("exit", 1);
    vi.runAllTimers();
    expect(forked).toHaveLength(1);
    expect(refused.map((error) => error.message)).toEqual([expect.stringMatching(unfit),
                                                           expect.stringMatching(unfit)]);
    rmSync(bundle.digest);
    new RunnerHost(new Pairing() as never, bundle, refuse);
    expect(forked).toHaveLength(1);
    expect(refused[2]?.message).toMatch(/^the runner's SHA-256 is not at /);
  });
});
