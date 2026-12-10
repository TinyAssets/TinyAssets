/**
 * The owner's runs at once as the app keeps it (`app/capacity.ts`), in a temporary `userData`,
 * the keychain a stand-in for Electron's `safeStorage` (as `test/keychain.cjs`): off where
 * none is kept; kept across a restart, and off as no file; a value off the range refused where
 * it is set, changing nothing; a kept value off the range, or one the keychain cannot open,
 * refused and said at the start, so none is sent, never clamped; and where no keychain keeps
 * it, held until the app quits, and said so.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RUNS_CEILING } from "../../contract/src/control.ts";

/** The stand-in keychain's seal: plain text after a mark, which alone opens. */
const SEAL = "test-keychain:";
const keychain = { available: true };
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
}));

const { FORGOTTEN, REFUSED, RunsAtOnce } = await import("../app/capacity.ts");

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
