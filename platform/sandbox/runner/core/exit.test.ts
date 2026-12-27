/**
 * How a command ends (`exit.ts`): with the code it chose, once its writes are done or have
 * failed, never Node's own exit 1 for an `'error'` no one heard. The ci kit and the memory
 * legs end by it too (`ci-exit-drained.md`), and are held to it by the exits guard alone.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
let dir = "";
let entry = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-exit-"));
  entry = join(dir, "command.mjs");
  // A command whose answer and log each pass a socket's buffer, ending as ours end.
  const require = createRequire(join(HERE, "..", "..", "..", "package.json"));
  (require("esbuild") as { buildSync: (options: unknown) => void }).buildSync({
    stdin: { contents: `
      import { exitDrained } from ${JSON.stringify(join(HERE, "exit.ts"))};
      process.stderr.write("e".repeat(1 << 20));
      process.stdout.write("o".repeat(1 << 20));
      exitDrained(3);
    `, resolveDir: HERE, loader: "ts" },
    outfile: entry, bundle: true, platform: "node", target: "node22", format: "esm",
    logLevel: "error" });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("a command's end", () => {
  it("comes once its whole answer and log are through their pipes", async () => {
    const run = spawn(process.execPath, [entry], { stdio: ["ignore", "pipe", "pipe"] });
    const read = { stdout: 0, stderr: 0 };
    run.stdout.on("data", (chunk: Buffer) => { read.stdout += chunk.length; });
    run.stderr.on("data", (chunk: Buffer) => { read.stderr += chunk.length; });
    const code = await new Promise((done) => run.on("close", done));
    expect([code, read.stdout, read.stderr]).toEqual([3, 1 << 20, 1 << 20]);
  });

  it("exits with its own failing code when both its readers are gone mid-answer", async () => {
    const run = spawn(process.execPath, [entry], { stdio: ["ignore", "pipe", "pipe"] });
    // Both writes wait on their readers; both readers go, so both writes fail.
    run.stdout.once("data", () => {
      run.stdout.destroy();
      run.stderr.destroy();
    });
    expect(await new Promise((done) => run.on("exit", done))).toBe(3);
  });
});
