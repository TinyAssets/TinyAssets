/**
 * A probe's temporary folders (`test/temporary.mjs`) are gone when its process ends, however it
 * ends: at the end of its work, at `process.exit`, at an uncaught throw, and at a signal, which
 * still ends it, or which another listener of the probe's own takes and ends it by. The policy
 * probe left a copy of the pinned CLI behind at every run, and a shared host's disk filled with
 * them.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HELPER = pathToFileURL(join(import.meta.dirname, "..", "test", "temporary.mjs")).href;

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-temporary-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * A process, its temporary folder in `dir`, that ends by `ending` once it has said the folder
 * is made: what it left in `dir`, and how it ended.
 */
async function ended(ending: string):
    Promise<{ left: string[]; code: number | null; signal: string | null }> {
  const script = `const { temporaryFolder } = await import(${JSON.stringify(HELPER)});
const made = temporaryFolder("ta-probe-");
(await import("node:fs")).writeFileSync(made + "/file", "x");
console.log("made");
${ending}`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script],
                      { env: { PATH: process.env["PATH"] ?? "", TMPDIR: dir },
                        stdio: ["ignore", "pipe", "ignore"] });
  child.stdout.on("data", (chunk: Buffer) => {
    if (String(chunk).includes("made") && ending.includes("setInterval")) {
      child.kill("SIGTERM");
    }
  });
  const [code, signal] = await new Promise<[number | null, string | null]>((resolve) =>
    child.once("close", (c, s) => resolve([c, s])));
  return { left: readdirSync(dir), code, signal };
}

describe("a probe's temporary folder", () => {
  it("is gone at the end of its work, at its exit and at an uncaught throw", async () => {
    expect(await ended("")).toEqual({ left: [], code: 0, signal: null });
    expect(await ended("process.exit(3);")).toEqual({ left: [], code: 3, signal: null });
    expect(await ended('throw new Error("probe failed");'))
      .toEqual({ left: [], code: 1, signal: null });
  });

  it("is gone at a signal, which still ends the probe", async () => {
    expect(await ended("setInterval(() => {}, 1000);"))
      .toEqual({ left: [], code: null, signal: "SIGTERM" });
  });

  it("is gone at a signal another listener takes, which ends the probe its own way, once",
     async () => {
    // That listener ends the probe once every signal raised before its own SIGUSR2 is handled,
    // its exit code how often it was called: a SIGTERM raised again would call it twice.
    expect(await ended(`let calls = 0;
process.on("SIGUSR2", () => process.exit(calls));
process.on("SIGTERM", () => { calls += 1; process.kill(process.pid, "SIGUSR2"); });
setInterval(() => {}, 1000);`)).toEqual({ left: [], code: 1, signal: null });
  });
});
