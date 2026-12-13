/**
 * The helper's own key (`helper/identity.ts`) made by several processes at once, as the
 * installer and the helper it starts do on a fresh install: none fails, every one holds the same
 * key, the fingerprint file shows that key, and no temporary file is left.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { HELPER_FINGERPRINT_NAME, helperFingerprint } from "../../contract/src/device.ts";

const IDENTITY = join(dirname(fileURLToPath(import.meta.url)), "..", "helper", "identity.ts");
/** Each process prints the key it holds, or the code it failed with. */
const CHILD = `import(${JSON.stringify(IDENTITY)}).then((m) => {` +
  " process.stdout.write(m.publicKeyOf(m.helperIdentity(process.argv[1]))); })" +
  ".catch((e) => { process.stderr.write(String(e.code ?? e.message)); process.exit(1); });";
/** Rounds and processes enough that the shared temporary name failed nearly every run. */
const ROUNDS = 10;
const PROCESSES = 6;

interface Outcome { readonly code: number | null; readonly out: string; readonly err: string }

function made(state: string): Promise<Outcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", CHILD, state]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => { out += String(d); });
    child.stderr.on("data", (d: Buffer) => { err += String(d); });
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("the helper's key, made by processes at once", () => {
  it("is one key, shown by its fingerprint, with no temporary file left", async () => {
    dir = mkdtempSync(join(tmpdir(), "identity-"));
    for (let round = 0; round < ROUNDS; round++) {
      const state = join(dir, String(round));
      const outcomes = await Promise.all(Array.from({ length: PROCESSES }, () => made(state)));
      expect(outcomes.filter((o) => o.code !== 0).map((o) => o.err)).toEqual([]);
      const keys = new Set(outcomes.map((o) => o.out));
      expect(keys.size).toBe(1);
      const [key] = keys;
      expect(readFileSync(join(state, HELPER_FINGERPRINT_NAME), "utf8"))
        .toBe(`${helperFingerprint(key!)}\n`);
      expect(readdirSync(state).filter((name) => name.endsWith(".next"))).toEqual([]);
    }
  });
});
