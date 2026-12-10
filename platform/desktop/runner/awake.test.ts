/**
 * The owner's "Keep this computer awake" (`app/awake.ts`), in a temporary `userData`, the
 * keychain a stand-in for Electron's `safeStorage` (as `capacity.test.ts`) and its
 * `powerSaveBlocker` one that records each hold: off by default, so nothing is held; kept across
 * a restart, off as no file, one the keychain cannot open or that is neither on nor off
 * forgotten or refused and said, and none kept where no keychain is; and while on, this
 * computer held awake (`prevent-app-suspension`, never the display) only while a run is going
 * here, one hold however many, let go at the last run's end, at the setting's off and at the
 * quit, and never for a runner that does not say how many it holds (`desktop-keep-awake.md`).
 */
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The stand-in keychain's seal: plain text after a mark, which alone opens. */
const SEAL = "test-keychain:";
const keychain = { available: true };
/** Each hold started and stopped, in order, by its kind or its id. */
const holds: (readonly [string, string | number])[] = [];
let nextHold = 0;
vi.mock("electron", () => ({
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
  powerSaveBlocker: {
    start: (kind: string) => {
      holds.push(["start", kind]);
      return nextHold++;
    },
    stop: (id: number) => {
      holds.push(["stop", id]);
    },
  },
}));

const { FORGOTTEN, KeepAwake, REFUSED } = await import("../app/awake.ts");

/** How many runs are going here, as a runner's host or the helper says them; the test's. */
class Runs extends EventEmitter<{ changed: [] }> {
  live: number | null = 0;
  set(live: number | null): void {
    this.live = live;
    this.emit("changed");
  }
}

let userData = "";
let file = "";
let runs = new Runs();
beforeEach(() => {
  keychain.available = true;
  holds.length = 0;
  nextHold = 0;
  runs = new Runs();
  userData = mkdtempSync(join(tmpdir(), "ta-awake-"));
  file = join(userData, "awake.bin");
});
afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

/** The app started again on the same `userData`: its keep awake as it reads it back. */
const restart = () => KeepAwake.open(file, runs);

describe("the owner's keep awake, kept", () => {
  it("is off where none is kept, and holds nothing however many runs go", async () => {
    const awake = await restart();
    runs.set(2);
    expect(awake.view()).toEqual({ value: null, kept: true, said: null, live: 2, held: false });
    expect(holds).toEqual([]);
  });

  it("is kept across a restart, and off as no file at all", async () => {
    const awake = await restart();
    await awake.set(true);
    expect(readFileSync(file, "utf8")).toBe(`${SEAL}true`);
    expect((await restart()).value).toBe(true);
    await awake.set(null);
    expect(existsSync(file)).toBe(false);
    expect((await restart()).value).toBeNull();
  });

  it.each([false, 1, "true", undefined])("refuses %j where it is set, and nothing changes",
                                         async (value) => {
    const awake = await restart();
    await awake.set(true);
    await expect(awake.set(value)).rejects.toThrow("keep this computer awake is on or off");
    expect([awake.value, readFileSync(file, "utf8")]).toEqual([true, `${SEAL}true`]);
  });

  it.each(["false", "1", "\"true\"", "on", ""])(
    "refuses a kept %j at the start, says so, and stays off until set again", async (kept) => {
      writeFileSync(file, `${SEAL}${kept}`);
      const awake = await restart();
      runs.set(1);
      expect(awake.view()).toMatchObject({ value: null, said: REFUSED, held: false });
      await awake.set(true);
      expect(awake.view().said).toBeNull();
      expect((await restart()).value).toBe(true);
    });

  it("forgets a kept setting the keychain cannot open, and says so", async () => {
    writeFileSync(file, "not a seal");
    const awake = await restart();
    expect(awake.view()).toMatchObject({ value: null, kept: true, said: FORGOTTEN });
    expect(existsSync(file)).toBe(false);
  });

  it("lasts until the app quits where no keychain keeps it, and says so", async () => {
    keychain.available = false;
    const awake = await restart();
    await awake.set(true);
    expect(awake.view()).toMatchObject({ value: true, kept: false, said: null });
    expect(existsSync(file)).toBe(false);
  });
});

describe("the owner's keep awake, held", () => {
  it("holds this computer awake only while it is on and a run is going here", async () => {
    const awake = await restart();
    await awake.set(true);
    // On with no run: nothing held.
    expect(holds).toEqual([]);
    expect(awake.view()).toMatchObject({ value: true, live: 0, held: false });
    runs.set(1);
    expect(holds).toEqual([["start", "prevent-app-suspension"]]);
    expect(awake.view()).toMatchObject({ live: 1, held: true });
    // Two runs, one hold.
    runs.set(2);
    expect(holds).toHaveLength(1);
    runs.set(0);
    expect(holds).toEqual([["start", "prevent-app-suspension"], ["stop", 0]]);
    expect(awake.view().held).toBe(false);
  });

  it("lets go at the setting's off, and holds again once on with a run going", async () => {
    const awake = await restart();
    runs.set(1);
    expect(holds).toEqual([]);
    await awake.set(true);
    await awake.set(null);
    await awake.set(true);
    expect(holds).toEqual([["start", "prevent-app-suspension"], ["stop", 0],
                           ["start", "prevent-app-suspension"]]);
  });

  it("holds at once at a start that finds it kept on and a run going, and lets go at the " +
     "quit for good", async () => {
    writeFileSync(file, `${SEAL}true`);
    runs.set(1);
    const awake = await restart();
    expect(holds).toEqual([["start", "prevent-app-suspension"]]);
    awake.stop();
    expect(holds).toEqual([["start", "prevent-app-suspension"], ["stop", 0]]);
    runs.set(2);
    await awake.set(true);
    expect(holds).toHaveLength(2);
  });

  it("holds nothing for a runner that does not say how many runs it holds", async () => {
    const awake = await restart();
    await awake.set(true);
    runs.set(null);
    expect(awake.view()).toMatchObject({ value: true, live: null, held: false });
    expect(holds).toEqual([]);
  });

  it("tells the window each change of the runs going here", async () => {
    const awake = await restart();
    let told = 0;
    awake.on("changed", () => { told += 1; });
    runs.set(1);
    runs.set(0);
    expect(told).toBe(2);
  });
});
