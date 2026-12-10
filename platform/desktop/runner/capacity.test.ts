/**
 * The owner's runs at once as the app keeps it (`app/capacity.ts`), in a temporary `userData`,
 * the keychain a stand-in for Electron's `safeStorage` (as `test/keychain.cjs`): off where
 * none is kept; kept across a restart, and off as no file; a value off the range refused where
 * it is set, changing nothing; a kept value off the range, or one the keychain cannot open,
 * refused and said at the start, so none is sent, never clamped; where no keychain keeps
 * it, held until the app quits, and said so; and one the protected install's helper refuses
 * (`app/store.ts`, a stand-in helper on its socket), at the app's connect or at a change,
 * said the same way and standing off, the helper told off too. That store also reads how many
 * runs the helper's runner holds from its status, and no count from an older helper's; and
 * none once the helper stops that runner, at a forget or once its socket closes, so keep awake
 * (`app/awake.ts`) lets go; and, once that socket closes, every ask refused by name, never
 * left waiting.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RUNS_CEILING } from "../../contract/src/control.ts";

/** The stand-in keychain's seal: plain text after a mark, which alone opens. */
const SEAL = "test-keychain:";
const keychain = { available: true };
/** Each hold of this computer awake, started and stopped, as `app/awake.ts` asks it. */
const holds: unknown[][] = [];
let nextHold = 1;
vi.mock("electron", () => ({
  powerSaveBlocker: {
    start: (kind: string) => {
      holds.push(["start", kind]);
      return nextHold++;
    },
    stop: (id: number) => {
      holds.push(["stop", id]);
    },
  },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => keychain.available,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptStringAsync: async (text: string) => Buffer.from(`${SEAL}${text}`),
    decryptStringAsync: async (sealed: Buffer) => {
      const text = sealed.toString("utf8");
      if (!text.startsWith(SEAL)) {
        throw new Error("Error while decrypting the ciphertext provided to " +
                        "safeStorage.decryptString.");
      }
      return { result: text.slice(SEAL.length), shouldReEncrypt: false };
    },
  },
}));

/** Where the stand-in helper listens: this system's own run folder, a test's here. */
const helperRun = { at: "" };
vi.mock("../install/system.ts", async (real) => ({
  ...await real<typeof import("../install/system.ts")>(),
  systemOf: () => ({ run: helperRun.at }),
}));

const { FORGOTTEN, helperRefused, REFUSED, RunsAtOnce } = await import("../app/capacity.ts");
const { HelperGone, HelperStore } = await import("../app/store.ts");
const { KeepAwake } = await import("../app/awake.ts");

let userData = "";
let file = "";
beforeEach(() => {
  keychain.available = true;
  userData = mkdtempSync(join(tmpdir(), "ta-capacity-"));
  file = join(userData, "capacity.bin");
});
afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

/** The app started again on the same `userData`: its runs at once as it reads it back. */
const restart = () => RunsAtOnce.open(file);

describe("the owner's runs at once", () => {
  it("is off where none is kept, so each runner is handed no limit", async () => {
    const runs = await restart();
    expect(runs.value).toBeNull();
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true, said: null });
  });

  it("is kept across a restart, and off as no file at all", async () => {
    const runs = await restart();
    let told = 0;
    runs.on("changed", () => { told += 1; });
    await runs.set(3);
    expect([runs.value, told]).toEqual([3, 1]);
    expect(readFileSync(file, "utf8")).toBe(`${SEAL}3`);
    expect((await restart()).view()).toEqual({ value: 3, most: RUNS_CEILING, kept: true,
                                               said: null });
    await runs.set(RUNS_CEILING);
    expect((await restart()).value).toBe(RUNS_CEILING);
    await runs.set(null);
    expect([runs.value, told, existsSync(file)]).toEqual([null, 3, false]);
    expect((await restart()).value).toBeNull();
  });

  it.each([0, RUNS_CEILING + 1, 2.5, -1, "3", undefined, Number.NaN])(
    "refuses %s where it is set, and nothing changes", async (value) => {
      const runs = await restart();
      await runs.set(4);
      let told = 0;
      runs.on("changed", () => { told += 1; });
      await expect(runs.set(value)).rejects.toThrow(
        `runs at once is off, or a whole number from 1 to ${RUNS_CEILING}`);
      expect([runs.value, told, readFileSync(file, "utf8")]).toEqual([4, 0, `${SEAL}4`]);
    });

  it.each(["0", String(RUNS_CEILING + 1), "2.5", "-3", "\"3\"", "three", ""])(
    "refuses a kept %j at the start, says so, and sends none: never clamped", async (kept) => {
      writeFileSync(file, `${SEAL}${kept}`);
      const runs = await restart();
      expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                    said: REFUSED });
      // Left as it was, so each start says so until the owner sets one again.
      expect(readFileSync(file, "utf8")).toBe(`${SEAL}${kept}`);
      await runs.set(2);
      expect(runs.view().said).toBeNull();
      expect((await restart()).value).toBe(2);
    });

  it("forgets a kept value the keychain cannot open, says so, and sends none", async () => {
    writeFileSync(file, "not a seal");
    const runs = await restart();
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                  said: FORGOTTEN });
    expect(existsSync(file)).toBe(false);
  });

  it("holds a value until the app quits where no keychain keeps it, and says so", async () => {
    keychain.available = false;
    const runs = await restart();
    await runs.set(6);
    expect(runs.view()).toEqual({ value: 6, most: RUNS_CEILING, kept: false, said: null });
    expect(existsSync(file)).toBe(false);
  });
});

describe("the owner's runs at once at the protected install's helper", () => {
  /**
   * The helper's answer to its `capacity` op of `value`, a test's; null holds it back until the
   * next op is asked, and answered just before that op's.
   */
  let answer: (value: unknown) => Record<string, unknown> | null;
  /** Each op the helper was asked, in order, a `capacity` op with its value. */
  let asked: unknown[][];
  /** The helper's status, a test's: an older helper's, with no count of runs, unless set. */
  let status: Record<string, unknown>;
  let server: Server;
  const sockets: Socket[] = [];
  beforeEach(async () => {
    asked = [];
    status = { paired: null };
    helperRun.at = userData;
    server = createServer((socket) => {
      sockets.push(socket);
      let buffered = "";
      let held = "";
      socket.on("data", (chunk) => {
        buffered += chunk.toString("utf8");
        for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
          const ask = JSON.parse(buffered.slice(0, at)) as { id: number; op: string;
                                                             capacity?: unknown };
          buffered = buffered.slice(at + 1);
          asked.push(ask.op === "capacity" ? [ask.op, ask.capacity] : [ask.op]);
          const said = ask.op === "capacity" ? answer(ask.capacity)
            : { ok: true, status };
          if (said === null) {
            held = `${JSON.stringify({ id: ask.id, ok: false, said: "past 5" })}\n`;
            continue;
          }
          socket.write(`${held}${JSON.stringify({ id: ask.id, ...said })}\n`);
          held = "";
        }
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(join(userData, `${process.getuid!()}.sock`), resolve);
    });
  });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  });

  /** The ops the helper was asked once `count` were. */
  async function heard(count: number): Promise<unknown[][]> {
    for (const deadline = Date.now() + 5000; asked.length < count;) {
      expect(Date.now()).toBeLessThan(deadline);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return asked;
  }

  it("says a limit an older helper refuses at the app's connect, before its runner runs, " +
     "and stands off, the helper told off", async () => {
    // A helper from before the op: it knows no such request.
    answer = () => ({ ok: false, said: "the helper does not know that request" });
    await (await restart()).set(3);
    const runs = await restart();
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = await HelperStore.connect(runs);
    expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                  said: helperRefused("the helper does not know that request") });
    expect(await heard(4)).toEqual([["status"], ["capacity", 3], ["capacity", null], ["run"]]);
    store!.close();
    said.mockRestore();
    // The owner's kept value stays theirs.
    expect((await restart()).value).toBe(3);
  });

  it("says a limit the helper refuses at a change, and stands off, the helper told off",
     async () => {
       // A helper of another range, refusing past 5.
       answer = (value) => typeof value === "number" && value > 5
         ? { ok: false, said: "runs at once is off, or a whole number from 1 to 5" }
         : { ok: true };
       const runs = await restart();
       const store = await HelperStore.connect(runs);
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       await runs.set(7);
       expect(await heard(5)).toEqual([["status"], ["capacity", null], ["run"],
                                       ["capacity", 7], ["capacity", null]]);
       expect(runs.view()).toEqual({ value: null, most: RUNS_CEILING, kept: true,
                                     said: helperRefused("runs at once is off, or a whole " +
                                                         "number from 1 to 5") });
       store!.close();
       said.mockRestore();
     });

  it("keeps a later limit the helper took when an earlier one's refusal comes after it",
     async () => {
       // A helper refusing past 5, its refusal of 7 answered only once 3 is asked.
       answer = (value) => typeof value === "number" && value > 5 ? null : { ok: true };
       const runs = await restart();
       const store = await HelperStore.connect(runs);
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       await runs.set(7);
       await heard(4);
       await runs.set(3);
       expect(await heard(5)).toEqual([["status"], ["capacity", null], ["run"],
                                       ["capacity", 7], ["capacity", 3]]);
       // The refusal of 7 read, and said in the log alone.
       for (const deadline = Date.now() + 5000; said.mock.calls.length === 0;) {
         expect(Date.now()).toBeLessThan(deadline);
         await new Promise((resolve) => setTimeout(resolve, 10));
       }
       expect(runs.view()).toEqual({ value: 3, most: RUNS_CEILING, kept: true, said: null });
       expect(asked).toHaveLength(5);
       store!.close();
       said.mockRestore();
     });

  it("reads how many runs the helper's runner holds from its status, and no count at all, " +
     "never 0, from an older helper's that does not say", async () => {
       answer = () => ({ ok: true });
       const store = await HelperStore.connect(await restart());
       expect(store!.live).toBeNull();
       let told = 0;
       store!.on("changed", () => told++);
       status = { paired: null, runs: 2 };
       await store!.open();
       expect([store!.live, told]).toEqual([2, 1]);
       status = { paired: null, runs: 0 };
       await store!.open();
       expect([store!.live, told]).toEqual([0, 2]);
       status = { paired: null, runs: -1 };
       await store!.open();
       expect([store!.live, told]).toEqual([null, 3]);
       store!.close();
     });

  it("counts no run of the helper's runner once the helper stops it, at a forget and once its " +
     "socket closes, so keep awake lets go", async () => {
       answer = () => ({ ok: true });
       holds.length = 0;
       nextHold = 1;
       const store = (await HelperStore.connect(await restart()))!;
       const awake = await KeepAwake.open(join(userData, "awake.bin"), store);
       await awake.set(true);
       status = { paired: null, runs: 1 };
       await store.open();
       expect([store.live, awake.view().held]).toEqual([1, true]);
       // Unpaired, or removed in the owner's app: the helper stops its runner at the forget,
       // and the pairing's poll of its status ends.
       await store.forget();
       expect([store.live, awake.view().held]).toEqual([0, false]);
       await store.open();
       expect([store.live, awake.view().held]).toEqual([1, true]);
       // The helper gone, or restarted: it stops its runner once the app's socket closes.
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       for (const socket of sockets) {
         socket.destroy();
       }
       for (const deadline = Date.now() + 5000; store.live !== 0;) {
         expect(Date.now()).toBeLessThan(deadline);
         await new Promise((resolve) => setTimeout(resolve, 10));
       }
       expect(awake.view().held).toBe(false);
       expect(holds).toEqual([["start", "prevent-app-suspension"], ["stop", 1],
                              ["start", "prevent-app-suspension"], ["stop", 2]]);
       awake.stop();
       said.mockRestore();
     });

  it("refuses an ask waiting at its socket's close, and every later one at once, by name, " +
     "saying so in the log, its link offline", async () => {
       answer = () => ({ ok: true });
       const runs = await restart();
       const store = (await HelperStore.connect(runs))!;
       // A helper that holds its answer to the next limit, then goes.
       answer = () => null;
       const waiting = store.ask("capacity", { capacity: 3 });
       await heard(4);
       const link = store.link();
       const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
       for (const socket of sockets) {
         socket.destroy();
       }
       await expect(waiting).rejects.toThrow(HelperGone);
       await expect(store.ask("status")).rejects.toThrow(HelperGone);
       await expect(store.open()).rejects.toThrow(new HelperGone().message);
       expect(asked).toHaveLength(4);
       // Its link, read from its status, is offline in that refusal's words.
       expect(await new Promise((resolve) => link.once("state", resolve)))
         .toEqual({ kind: "offline", said: new HelperGone().message });
       link.close();
       expect(said).toHaveBeenCalledWith("the protected copy's helper closed the app's " +
                                         `connection: ${new HelperGone().message}`);
       // A later limit is refused the same way, and said in the log, not left waiting.
       await runs.set(2);
       for (const deadline = Date.now() + 5000; said.mock.calls.length < 2;) {
         expect(Date.now()).toBeLessThan(deadline);
         await new Promise((resolve) => setTimeout(resolve, 10));
       }
       expect(said).toHaveBeenLastCalledWith("the runs at once was not handed to the " +
                                             `protected copy's helper: ${
                                               new HelperGone().message}`);
       said.mockRestore();
     });
});
