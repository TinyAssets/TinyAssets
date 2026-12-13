/**
 * The helper's own key (`helper/identity.ts`) made by several processes at once. The install
 * makes the key before the helper starts, but the installer's later call and the started
 * helper's each write the fingerprint at once, and the key's make is held to the same rule:
 * none fails, every one holds the same key, the fingerprint file shows that key, and no
 * temporary file is left. A temporary file a
 * killed process left, or an older install's with no pid, is removed by the next, and a running
 * process's is not.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { HELPER_FINGERPRINT_NAME, helperFingerprint } from "../../contract/src/device.ts";
import { helperIdentity, publicKeyOf } from "../helper/identity.ts";

const IDENTITY = join(dirname(fileURLToPath(import.meta.url)), "..", "helper", "identity.ts");
/**
 * Each process loads the module, says `ready`, and waits for its go on stdin, so a round's
 * processes all make the key at one moment; then it prints the key it holds, or the code it
 * failed with.
 */
const CHILD = `import(${JSON.stringify(IDENTITY)}).then((m) => {` +
  ' process.stdout.write("ready"); process.stdin.once("data", () => {' +
  " try { process.stdout.write(m.publicKeyOf(m.helperIdentity(process.argv[1]))); }" +
  " catch (e) { process.stderr.write(String(e.code ?? e.message)); process.exitCode = 1; }" +
  " process.stdin.destroy(); }); });";
/** Rounds and processes enough that the shared temporary name failed nearly every run. */
const ROUNDS = 4;
const PROCESSES = 6;

interface Outcome {
  readonly code: number | null; readonly out: string; readonly err: string;
  readonly pid: number;
}

function ran(args: string[]): Promise<Outcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args);
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => { out += String(d); });
    child.stderr.on("data", (d: Buffer) => { err += String(d); });
    child.on("close", (code) => resolve({ code, out, err, pid: child.pid! }));
  });
}

/** `count` processes making the key in `state`, each told to go once every one is ready. */
async function raced(state: string, count: number): Promise<Outcome[]> {
  const children = Array.from({ length: count }, () =>
    spawn(process.execPath, ["-e", CHILD, state]));
  const outcomes = children.map((child) => new Promise<Outcome>((resolve) => {
    let out = "";
    let err = "";
    child.stdout.on("data", (d: Buffer) => { out += String(d); });
    child.stderr.on("data", (d: Buffer) => { err += String(d); });
    child.on("close", (code) =>
      resolve({ code, out: out.replace(/^ready/, ""), err, pid: child.pid! }));
  }));
  await Promise.all(children.map((child) => new Promise<void>((resolve) => {
    child.stdout.once("data", () => resolve());
    child.once("close", () => resolve());
  })));
  for (const child of children) {
    child.stdin.end("go");
  }
  return Promise.all(outcomes);
}

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe("the helper's key, made by processes at once", () => {
  it("is one key, shown by its fingerprint, with no temporary file left", async () => {
    dir = mkdtempSync(join(tmpdir(), "identity-"));
    for (let round = 0; round < ROUNDS; round++) {
      const state = join(dir, String(round));
      const outcomes = await raced(state, PROCESSES);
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

describe("a killed process's temporary files", () => {
  it("are removed by the next, an older install's with no pid among them, and another " +
     "running process's are kept", async () => {
    dir = mkdtempSync(join(tmpdir(), "identity-"));
    const state = join(dir, "state");
    mkdirSync(state);
    const gone = (await ran(["-e", ""])).pid;
    const live = process.ppid;
    const left = [`identity.pem.${gone}.next`, `${HELPER_FINGERPRINT_NAME}.${gone}.next`,
                  "identity.pem.next", `${HELPER_FINGERPRINT_NAME}.next`];
    const kept = [`identity.pem.${live}.next`, `${HELPER_FINGERPRINT_NAME}.${live}.next`,
                  `identity.pem.${gone}.next.other`];
    for (const name of [...left, ...kept]) writeFileSync(join(state, name), "x");
    const identity = helperIdentity(state);
    expect(left.filter((name) => existsSync(join(state, name)))).toEqual([]);
    expect(kept.filter((name) => existsSync(join(state, name)))).toEqual(kept);
    expect(readFileSync(join(state, HELPER_FINGERPRINT_NAME), "utf8"))
      .toBe(`${helperFingerprint(publicKeyOf(identity))}\n`);
  });

  it("with its own pid are a dead process's, removed though the key is already there", () => {
    dir = mkdtempSync(join(tmpdir(), "identity-"));
    const state = join(dir, "state");
    mkdirSync(state);
    const identity = helperIdentity(state);
    const own = join(state, `identity.pem.${process.pid}.next`);
    writeFileSync(own, "x");
    expect(publicKeyOf(helperIdentity(state))).toBe(publicKeyOf(identity));
    expect(existsSync(own)).toBe(false);
  });
});
