/**
 * The protected install's helper (`helper/helper.ts`) stopping its user's runner, on the fake
 * clock: asked by `stop` down its pipe, never a signal; sent SIGKILL only once `END_MS` has
 * passed and it has not exited, as the app's host is (`host.test.ts`). The runner is a fake
 * child and the install's proof is taken as proven, since only root starts a real one from a
 * proven install (`test/root-trials.ts`, which holds the kill's `(SIGKILL)` record).
 */
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A runner's process: what was sent down its pipe, and the signals it was sent. */
class Child extends EventEmitter {
  readonly written: string[] = [];
  readonly signals: string[] = [];
  readonly stdio = [null, null, null, new Duplex({
    read() {},
    write: (chunk: Buffer, _encoding, done: () => void) => {
      this.written.push(String(chunk));
      this.emit("written");
      done();
    },
  })];
  kill(signal: string): boolean {
    this.signals.push(signal);
    return true;
  }
}

const spawned: Child[] = [];
vi.mock("node:child_process", async (actual) => ({
  ...await actual<typeof import("node:child_process")>(),
  spawn: () => {
    const child = new Child();
    spawned.push(child);
    return child;
  },
}));
vi.mock("../install/proof.ts", async (actual) => ({
  ...await actual<typeof import("../install/proof.ts")>(),
  proveInstall: () => ({ state: "proven", why: null }),
}));

const { Helper } = await import("../helper/helper.ts");
const { helperSocket } = await import("../helper/paths.ts");
const { END_MS } = await import("./stop.ts");

const UID = process.getuid!();
let dir = "";
let helper: InstanceType<typeof Helper>;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "ta-helper-stop-"));
  const user = join(dir, "state", "users", String(UID));
  mkdirSync(user, { recursive: true });
  writeFileSync(join(user, "device.json"), JSON.stringify({
    device_key: "ta_key_trial", device_id: "dev_trial", name: "trial", claimed_at: 1 }));
  helper = new Helper({ root: join(dir, "root"), state: join(dir, "state"), run: join(dir, "run"),
                        account: (uid) => uid === UID ? { uid, gid: process.getgid!(), home: dir,
                                                          name: "owner" } : null });
  await helper.listen();
});
afterEach(async () => {
  vi.useRealTimers();
  for (const child of spawned.splice(0)) {
    child.emit("exit", null, "SIGKILL");
  }
  await helper.close();
  rmSync(dir, { recursive: true, force: true });
});

/** This user's session at the helper, its `run` answered; held open until the test closes it. */
async function session(): Promise<Socket> {
  const socket = createConnection(helperSocket(join(dir, "run"), UID));
  socket.setEncoding("utf8");
  socket.write(`${JSON.stringify({ id: 1, op: "run" })}\n`);
  const answer = await new Promise<string>((resolve) => socket.once("data", resolve));
  expect(JSON.parse(answer)).toEqual({ id: 1, ok: true });
  return socket;
}

describe("the helper's stop of its user's runner", () => {
  it("asks it by `stop`, and sends SIGKILL only once END_MS has passed with no exit",
     async () => {
    const socket = await session();
    const [child] = spawned;
    const asked = new Promise((resolve) => child!.on("written", () => {
      if (child!.written.some((line) => line.includes('"type":"stop"'))) {
        resolve(null);
      }
    }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // Its session closed: the helper stops its runner.
    socket.destroy();
    await asked;
    vi.advanceTimersByTime(END_MS - 1);
    expect(child!.signals).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(child!.signals).toEqual(["SIGKILL"]);
  });

  it("sends no SIGKILL to a runner that exits within END_MS", async () => {
    const socket = await session();
    const [child] = spawned;
    const asked = new Promise((resolve) => child!.on("written", () => {
      if (child!.written.some((line) => line.includes('"type":"stop"'))) {
        resolve(null);
      }
    }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    socket.destroy();
    await asked;
    vi.advanceTimersByTime(END_MS - 1);
    spawned.splice(0);
    child!.emit("exit", 0, null);
    await vi.advanceTimersByTimeAsync(END_MS);
    expect(child!.signals).toEqual([]);
  });
});
