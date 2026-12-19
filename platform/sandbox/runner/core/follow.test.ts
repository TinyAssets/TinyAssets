/**
 * An engine's CLI's stdout as a file the runner follows (`follow.ts`), as every place runs it:
 * a Node CLI that ends by `process.exit` with a write past a pipe's buffer loses its tail on a
 * pipe and keeps it whole in its file; each line is handed on as it is written, once whole;
 * the file is made fresh and gone at the end.
 */
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLUSH_MS } from "./frames";
import { follow, spawnFollowed } from "./follow";
import { spawnBounded } from "./spawn";

/** A liveness bound alone: each test waits on what its CLI did, never on this. */
const LIVE_MS = 60_000;
/**
 * An answer well past what a child's `pipe` takes before its exit (a Unix socket pair, whose
 * Node writer had 146176 or 292352 bytes taken of 1 MiB, measured in `cli-stdout-file.md`).
 */
const LONG = 4 * 1024 * 1024;
/** The finished word that ends it, as Gemini's `result` does. */
const RESULT = JSON.stringify({ type: "result", status: "success" });

/**
 * A Node CLI that ends as Gemini's does (`runExitCleanup(); process.exit(0)`): its answer
 * written in one call, then `process.exit` at once.
 */
const EXITS_AT_ONCE = [process.execPath, "-e",
                       `process.stdout.write("x".repeat(${LONG}) + "\\n" + ${JSON.stringify(RESULT)}` +
                       ` + "\\n"); process.exit(0);`];

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ta-follow-"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe("a CLI's stdout", () => {
  it("loses its tail on a pipe at a Node CLI's process.exit, and keeps it whole as a file " +
     "followed", async () => {
    const piped = spawnBounded(EXITS_AT_ONCE, { stdio: ["ignore", "pipe", "ignore"] }, LIVE_MS);
    const read: Buffer[] = [];
    piped.child.stdout!.on("data", (chunk: Buffer) => { read.push(chunk); });
    expect(await piped.exit).toBe(0);
    // Read at once, yet cut: the rest was still queued for the pipe when the CLI exited.
    expect(Buffer.concat(read).length).toBeLessThan(LONG);
    expect(Buffer.concat(read).toString("utf8")).not.toContain(RESULT);

    const out = join(dir, "state", "stdout", "run");
    const lines: string[] = [];
    const filed = spawnFollowed(EXITS_AT_ONCE, { stdin: "ignore" }, LIVE_MS, out,
                                (line) => { lines.push(line); });
    expect(await filed.exit).toBe(0);
    expect(lines.map((line) => line.length)).toEqual([LONG, RESULT.length]);
    expect(lines[1]).toBe(RESULT);
    expect(existsSync(out)).toBe(false);
  });

  it("hands each line on as it is written, while the CLI runs", async () => {
    // A CLI that says one line, then waits for its stdin before its last.
    const cli = [process.execPath, "-e", "console.log('first');" +
                 "process.stdin.once('data', () => { console.log('last'); process.exit(0); });"];
    const lines: string[] = [];
    const first = Promise.withResolvers<void>();
    const run = spawnFollowed(cli, { stdin: "pipe" }, LIVE_MS, join(dir, "out"), (line) => {
      lines.push(line);
      first.resolve();
    });
    await first.promise;
    expect(lines).toEqual(["first"]);
    run.child.stdin!.end("go\n");
    expect(await run.exit).toBe(0);
    expect(lines).toEqual(["first", "last"]);
  });

  it("is made fresh at each start: a file a runner that died left there is not read",
     async () => {
    const out = join(dir, "out");
    writeFileSync(out, "{\"type\":\"result\",\"left\":true}\n");
    const lines: string[] = [];
    const run = spawnFollowed([process.execPath, "-e", "console.log('mine')"],
                              { stdin: "ignore" }, LIVE_MS, out, (line) => { lines.push(line); });
    expect(await run.exit).toBe(0);
    expect(lines).toEqual(["mine"]);
    expect(existsSync(out)).toBe(false);
  });
});

describe("a file followed", () => {
  it("hands a line on once whole, a character cut between reads intact, its CRLF dropped, and " +
     "the last unterminated line at its end", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const path = join(dir, "grows");
    writeFileSync(path, "");
    const lines: string[] = [];
    const followed = follow(path, (line) => { lines.push(line); });
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lines).toEqual([]);
    const euro = Buffer.from("\u20ac");
    appendFileSync(path, Buffer.concat([Buffer.from("{\"a\":\""), euro.subarray(0, 1)]));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lines).toEqual([]);
    appendFileSync(path, Buffer.concat([euro.subarray(1), Buffer.from("\"}\r\n\n{\"b\":")]));
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lines).toEqual(["{\"a\":\"\u20ac\"}", ""]);
    appendFileSync(path, "2}");
    followed.end();
    expect(lines).toEqual(["{\"a\":\"\u20ac\"}", "", "{\"b\":2}"]);
    // Ended, it reads no more.
    appendFileSync(path, "\n{\"c\":3}\n");
    vi.advanceTimersByTime(FLUSH_MS);
    expect(lines).toHaveLength(3);
  });
});
