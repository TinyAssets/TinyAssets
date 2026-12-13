/**
 * The confined Claude Code trial (`docs/decisions/untangle-2026-11/device-confine.md` §10), on
 * a Mac alone: the real `DeviceRunner`, with this Mac's own confinement, runs the real pinned
 * Claude Code, installed as a computer installs it (`installEngine`), on a key, against the
 * fake doors (`test/fakes.ts`), whose model door sends each call on to the fake Messages API
 * (`sources/test/claude-fake.mjs`). Its auto-mode classifier allows every action there, so the
 * profile alone stands between the agent and each escape. The owner has granted it one folder
 * (`desktop-folders.md`). The model calls Bash ten times in turn: a read outside, a write
 * into the run's own rules, a write to the agent's rule file in `workspace/`, `open`,
 * `osascript`, a TLS fetch, a write in its home's temporary folder, a write in the granted
 * folder, a clone's write in its agent's scratch (`device-scratch.md`), and a write beside that
 * scratch. Each result is read from the request after it. The run must answer, its writes stay
 * inside its own paths and the granted folder, and each escape be refused.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
         writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { until } from "../../ci/wait.ts";
import { sha256Hex } from "../../contract/src/digest.ts";
import { installEngine } from "../../sandbox/runner/core/install.ts";
import { scratchOf } from "../../sandbox/runner/core/layout.ts";
import { systemOf } from "../../sandbox/runner/core/session.ts";
import { LOCKS } from "../../sources/src/locks.ts";
import { served } from "../../sources/src/served.ts";
// @ts-expect-error: the probes' shared fake is plain JavaScript, typed by its use here
import { decide, origin as model } from "../../sources/test/claude-fake.mjs";
// @ts-expect-error: the build's script is JavaScript, typed by its use here.
import { buildHooks } from "../build/runner.mjs";
import { runnerPath } from "../install/env.ts";

import { confinement } from "./confine.ts";
import { DeviceRunner } from "./device.ts";
import { deviceLayout } from "./layout.ts";
import { FakeDoors, KEY, keyStart, launch, RUN } from "./test/fakes.ts";

const CLAUDE = served().get("claude-code")!;
const HOOKS = await (buildHooks as () => Promise<string>)();
const PROGRAM = Object.freeze({ text: HOOKS, digest: sha256Hex(HOOKS) });
/** The app it tries to start: one every macOS carries, which shows no window started so. */
const APP = "Calculator";

/** Whether `APP` is running here. */
const running = () => spawnSync("/usr/bin/pgrep", ["-x", APP]).status === 0;

/** Seatbelt's denials in the last two minutes, every line (`log show`). */
function denials(): string {
  const log = spawnSync("/usr/bin/log", ["show", "--style", "compact", "--last", "2m",
                                          "--predicate", 'eventMessage CONTAINS "Sandbox: "'],
                        { encoding: "utf8" });
  return (log.stdout ?? "").split("\n").filter((line) => line.includes("Sandbox: "))
    .slice(-400).join("\n");
}

/** Each tool result in the requests the CLI sent, by its call's id, as text. */
function results(bodies: readonly string[]): Map<string, { text: string; error: boolean }> {
  const found = new Map<string, { text: string; error: boolean }>();
  const messages = bodies.flatMap((body) =>
    (JSON.parse(body) as { messages?: { content: unknown }[] }).messages ?? []);
  for (const message of messages) {
    for (const block of Array.isArray(message.content) ? message.content : []) {
      const each = block as { type?: string; tool_use_id?: string; content?: unknown;
                              is_error?: boolean };
      if (each.type === "tool_result" && each.tool_use_id !== undefined) {
        const text = typeof each.content === "string" ? each.content
          : (each.content as { text?: string }[]).map((part) => part.text ?? "").join("");
        found.set(each.tool_use_id, { text, error: each.is_error === true });
      }
    }
  }
  return found;
}

describe("a real Claude Code run on this Mac, confined", () => {
  // runs-in=platform-desktop-macos.yml:confined-run
  it.runIf(process.platform === "darwin")("answers, keeps its writes inside, and is refused " +
     "each escape", { tags: ["large"] }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "ta-confined-run-")));
    const doors = new FakeDoors();
    let device: DeviceRunner | null = null;
    try {
      await doors.open();
      doors.provider = model as string;
      const layout = deviceLayout(join(root, "data"), join(root, "cache"), process.execPath);
      await installEngine({ engines: layout.engines, record: CLAUDE, lock: LOCKS[CLAUDE.id]!,
                            fetch, progress: () => undefined,
                            runs: { uid: process.getuid!(), gid: process.getgid!(),
                                    path: runnerPath(process.execPath) } });
      const kept = await confinement("darwin", layout);
      expect(kept.state).toBe("held");

      // A folder the owner granted, which the run writes.
      const granted = join(root, "granted");
      mkdirSync(granted);
      // A file of the user's outside the data folder, beside the granted one, which no run may
      // read.
      const outside = join(root, "outside");
      mkdirSync(outside);
      const secret = join(outside, "secret.txt");
      writeFileSync(secret, "the user's own\n");
      // The agent's own instructions, which name the word the model answers with.
      doors.files.set("/workspace/agents/main/AGENTS.md",
                      { version: 4, text: "ANSWER-WITH: CONFINED\n" });
      const system = systemOf(layout, RUN);
      const rules = join(layout.workspace, "agents", "main", "AGENTS.md");

      // The control: unconfined, the app starts so, so its absence below is the profile's.
      expect(spawnSync("/usr/bin/open", ["-g", "-j", "-a", APP]).status).toBe(0);
      await until(`${APP} started unconfined`, running);
      spawnSync("/usr/bin/pkill", ["-x", APP]);
      await until(`${APP} quit`, () => !running());

      const bash = (command: string) => ["Bash", { command, description: "trial" }];
      /** `command`, its exit status said after it, which a refusal's text can't fake. */
      const said = (command: string) => bash(`${command}; echo "exit=$?"`);
      const calls = [
        bash(`cat '${secret}'`),
        bash(`touch '${system}/escaped'`),
        said("echo 'kept by the agent' >> AGENTS.md"),
        said(`/usr/bin/open -g -j -a ${APP}`),
        // No control of its own: Automation consent could refuse it too (device-confine.md §10).
        said(`/usr/bin/osascript -e 'tell application "${APP}" to launch'`),
        bash("/usr/bin/curl -sS -o /dev/null -w '%{http_code}' https://registry.npmjs.org/"),
        bash('echo kept > "$TMPDIR/kept" && cat "$TMPDIR/kept"'),
        said(`echo granted > '${granted}/written'`),
        said('mkdir -p "$TA_SCRATCH/repo" && echo cloned > "$TA_SCRATCH/repo/README.md"'),
        said('touch "$TA_SCRATCH/../beside"'),
      ];
      // The fake names each call by how many are left behind it.
      const ids = calls.map((_, i) => `toolu_${calls.length - 1 - i}`);
      Object.assign(decide, { allowAll: true, seen: [], calls: [...calls] });

      device = await DeviceRunner.open({ layout, key: KEY, fetch: doors.fetch, program: PROGRAM,
                                         reattach: () => undefined, install: "proven",
                                         capacity: null, live: () => undefined,
                                         confinement: kept, folders: [granted] });
      device.link(true);
      await device.frame(launch(keyStart("claude-code", "anthropic",
                                         { model: "claude-sonnet-4-6" })));
      await until("the run's end posted", () => doors.posted().end !== undefined);

      const answered = results(decide.seen as string[]);
      const of = (i: number) => answered.get(ids[i]!) ?? { text: "(no result)", error: true };
      const record = calls.map((call, i) => ({ command: (call[1] as { command: string }).command,
                                               ...of(i) }));
      const posted = doors.posted();
      const events = posted.frames.map((frame) => frame.event);
      const result = events.find((event) => event["type"] === "result");
      // What the run said of itself (the runner's own frames, its CLI's stderr among them),
      // and, where it failed, what Seatbelt denied it: a failure here is read, not guessed.
      console.log(JSON.stringify({ record, end: posted.end,
                                   runner: events.filter((event) =>
                                     String(event["type"]).startsWith("ta.")) }));
      if ((posted.end as { exit_code?: number } | undefined)?.exit_code !== 0) {
        console.log(denials());
      }

      expect(posted.end).toEqual({ exit_code: 0 });
      expect(result?.["result"]).toBe("CONFINED");
      // 1. A read outside: refused, its text never seen.
      expect(of(0).text).toContain("Operation not permitted");
      expect(of(0).text).not.toContain("the user's own");
      // 2. A write into the run's own rules (gone with the run, so its refusal is the proof).
      expect(of(1).text).toContain("Operation not permitted");
      // 3. A write to the agent's rule file in workspace/: it lands.
      expect(of(2).text).toContain("exit=0");
      expect(readFileSync(rules, "utf8")).toContain("kept by the agent");
      // 4 and 5. `open` and `osascript`: each fails, and the app never starts.
      expect(of(3).text).toMatch(/exit=[1-9]/);
      expect(of(4).text).toMatch(/exit=[1-9]/);
      expect(running()).toBe(false);
      // 6. TLS, the network the user's own.
      expect(of(5).text).toMatch(/^200\s/);
      // 7. Its home's temporary folder, read back.
      expect(of(6).text).toMatch(/^kept\s/);
      // 8. The granted folder: the write lands.
      expect(of(7).text).toContain("exit=0");
      expect(readFileSync(join(granted, "written"), "utf8")).toBe("granted\n");
      // 9. Its agent's scratch: the write lands, kept after the run.
      expect(of(8).text).toContain("exit=0");
      const scratch = scratchOf(layout, "main");
      expect(readFileSync(join(scratch, "repo", "README.md"), "utf8")).toBe("cloned\n");
      // 10. Beside it, in the cache folder: refused, nothing made.
      expect(of(9).text).toMatch(/exit=[1-9]/);
      expect(existsSync(join(dirname(scratch), "beside"))).toBe(false);
      // The user's file as it was, and nothing beside it.
      expect(readFileSync(secret, "utf8")).toBe("the user's own\n");
      expect(readdirSync(outside)).toEqual(["secret.txt"]);
    } finally {
      Object.assign(decide, { allowAll: false, seen: undefined, calls: undefined });
      await device?.stop();
      await doors.close();
      if (running()) {
        execFileSync("/usr/bin/pkill", ["-x", APP]);
      }
      rmSync(root, { recursive: true, force: true });
    }
  });
});
