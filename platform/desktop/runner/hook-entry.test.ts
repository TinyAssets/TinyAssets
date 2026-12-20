/**
 * The hook program as a CLI runs it: the device's own (`hook-entry.ts`, built as the runner
 * carries it), a process its CLI reads through a pipe, whose answer is whole however long, and
 * whose exit says so (`core/exit.ts`).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agentHooks } from "../../contract/src/agent-definition.ts";
import type { Decide } from "../../sources/src/schema.ts";
import { served } from "../../sources/src/served.ts";
import { hooksFile, runHooks } from "../../sandbox/runner/core/engine.ts";
import { HOOK_ANSWER_BYTES, holdRun } from "../../sandbox/runner/core/hooks.ts";

import { hookProgramAt, systemsOf } from "./layout.ts";
import { PROGRAM } from "./test/fakes.ts";

/**
 * A hook's context near the most it may answer (1000 KiB of `HOOK_ANSWER_BYTES`' 1024), far
 * past what a socket's buffer takes at once (146176 or 292352 bytes here, by the host's
 * `wmem`): a reader gone after its first chunk leaves most of it unwritten on any host.
 */
const CONTEXT = "x".repeat(HOOK_ANSWER_BYTES - 24 * 1024);
const PROMPT = { session_id: "s-1", hook_event_name: "UserPromptSubmit", prompt: "ship it" };

let root = "";
let run = "";
let release: () => void = () => undefined;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ta-hook-entry-"));
  const program = hookProgramAt(root, PROGRAM.digest);
  mkdirSync(join(program, ".."), { recursive: true });
  writeFileSync(program, PROGRAM.text);
  run = join(systemsOf(program), "r-1");
  mkdirSync(run, { recursive: true });
  const names = served().get("claude-code")!.cli.decide as Exclude<Decide, { unsupported: string }>;
  const context = join(root, "context.mjs");
  writeFileSync(context, `process.stdout.write(${JSON.stringify(JSON.stringify({
    context: CONTEXT }))});\n`);
  const hook = [process.execPath, context];
  const file = runHooks("claude-code", names, null, run,
                        agentHooks(JSON.stringify({ hooks: { prompt: [{ run: hook }] } })).hooks)
    .prompt!;
  writeFileSync(join(run, hooksFile("prompt")), JSON.stringify(file));
  release = await holdRun(run, null);
});

afterAll(() => {
  release();
  rmSync(root, { recursive: true, force: true });
});

/** The program run on the prompt event as a CLI runs its hook, read through a pipe. */
function hooked() {
  const child = spawn(process.execPath, [hookProgramAt(root, PROGRAM.digest), "hooks", run,
                                         "prompt"],
                      { env: { PATH: process.env["PATH"] }, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end(JSON.stringify(PROMPT));
  let err = "";
  child.stderr.on("data", (chunk: Buffer) => { err += String(chunk); });
  const closed = new Promise<[number | null, string]>((done) => {
    child.on("close", (code) => done([code, err]));
  });
  return { child, closed };
}

describe("the hook program's answer", () => {
  it("arrives whole through a pipe, past what its buffer takes, before the program exits",
     async () => {
    const { child, closed } = hooked();
    const out: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => { out.push(chunk); });
    expect(await closed).toEqual([0, ""]);
    const answer = Buffer.concat(out).toString("utf8");
    expect(answer.length).toBe(`${JSON.stringify({ hookSpecificOutput: {
      hookEventName: "UserPromptSubmit", additionalContext: CONTEXT } })}\n`.length);
    expect(JSON.parse(answer)).toEqual({ hookSpecificOutput: {
      hookEventName: "UserPromptSubmit", additionalContext: CONTEXT } });
  });

  it("fails, never a success, when its reader is gone before the answer is whole", async () => {
    const { child, closed } = hooked();
    child.stdout.once("data", () => { child.stdout.destroy(); });
    expect((await closed)[0]).toBe(1);
  });
});
