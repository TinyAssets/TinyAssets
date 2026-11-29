/**
 * The app's words for the runner's events (`app/view.js` `eventShown`): the runner sends
 * codes and facts, never the words a person reads, and the app shows each event as the
 * runner used to send it, its words in their place; any other event, or one whose facts are
 * not of their shape (the VM is untrusted), as it came.
 */
import { join } from "node:path";

import { describe, expect, it } from "vitest";

type Shown = (event: unknown) => unknown;
const VIEW = join(import.meta.dirname, "..", "app", "view.js");
const { eventShown } = await import(VIEW) as { eventShown: Shown };

describe("the runner's events, in the app's words", () => {
  it("says the sync-ignore lines past their ceilings, which and why", () => {
    const lines = [{ line: "*a?", reason: "states" }, { line: "*b?", reason: "states" }];
    expect(eventShown({ type: "ta.sync_ignore_unapplied", lines, count: 2,
                        list_bytes_past: 1200, automaton_states: 8192, list_bytes: 6291456 }))
      .toEqual({ type: "ta.sync_ignore_unapplied", lines, count: 2, list_bytes_past: 1200,
                 message: "In /workspace/.ta/sync-ignore, 2 lines past the 8,192 automaton " +
                   "states the lines with *, ? or [ ] may take together, and the list past its " +
                   "6,291,456 bytes (1,200 more bytes) are not applied, in file order: the files " +
                   "they name go on syncing." });
  });

  it("says the files whose names are not UTF-8, and a slow list", () => {
    expect(eventShown({ type: "ta.sync_unnamed", paths: ["/workspace/b\\xfe"], count: 1 }))
      .toEqual({ type: "ta.sync_unnamed", paths: ["/workspace/b\\xfe"], count: 1,
                 message: "1 file or folder in your sandbox has a name that is not UTF-8, so " +
                   "it does not sync to your files; the paths name it. Rename it to sync it." });
    expect(eventShown({ type: "ta.sync_ignore_slow", match_ms: 6400 }))
      .toEqual({ type: "ta.sync_ignore_slow", match_ms: 6400,
                 message: "Matching /workspace/.ta/sync-ignore took 6 s of this sync; its lines " +
                   "with * or ? cost the most." });
  });

  it("names what scratch went and that the owner's storage is unaffected, never an upgrade",
     () => {
    const shown = eventShown({ type: "ta.scratch_cleared", evicted: ["builder"],
                               freed_bytes: 3_100_000_000, free_bytes: 4_000_000_000,
                               total_bytes: 15_000_000_000 }) as { type: string; text: string };
    expect(shown).toEqual({ type: "ta.scratch_cleared", evicted: ["builder"], text: "The " +
      "sandbox's working disk was running low, so old scratch was cleared (the agents in " +
      "evicted; 3.1 GB freed; 4.0 GB of 15.0 GB free now). Scratch is a temporary cache: a " +
      "cleared repository is cloned again when needed. Your storage is unaffected." });
    expect(shown.text.toLowerCase()).not.toContain("upgrade");
  });

  it("names the disk still low and the sessions left on it, never an upgrade", () => {
    const shown = eventShown({ type: "ta.disk_low", store_bytes: 9_200_000_000,
                               free_bytes: 900_000_000, total_bytes: 14_400_000_000 }) as
      { type: string; text: string };
    expect(shown).toEqual({ type: "ta.disk_low", text: "The sandbox's working disk is nearly " +
      "full (900 MB of 14.4 GB free), with old scratch and the session copies your files " +
      "already hold cleared; the engines' sessions left here take 9.2 GB. A run may stop for " +
      "lack of room until some of its agent's scratch is cleared. The working disk is the same " +
      "on every plan." });
    expect(shown.text.toLowerCase()).not.toContain("upgrade");
  });

  it("says why a run or a file was refused, and why a file was skipped", () => {
    expect(eventShown({ type: "ta.refused", code: "project_env_refused", path: "/workspace/.env",
                        sets: "HTTPS_PROXY" }))
      .toEqual({ type: "ta.refused", code: "project_env_refused", path: "/workspace/.env",
                 sets: "HTTPS_PROXY", reason: "project_env_refused: the file at path sets a " +
                   "variable (sets) a run's environment never takes from the agent's files" });
    expect(eventShown({ type: "ta.refused", code: "project_env_refused", path: "/a.json",
                        helper: "echo key" }))
      .toEqual({ type: "ta.refused", code: "project_env_refused", path: "/a.json",
                 helper: "echo key",
                 reason: "project_env_refused: the file at path names a credential helper" });
    expect(eventShown({ type: "ta.refused", code: "instructions_shadowed",
                        path: "/workspace/CLAUDE.md" }))
      .toEqual({ type: "ta.refused", code: "instructions_shadowed", path: "/workspace/CLAUDE.md",
                 reason: "instructions_shadowed: the engine would read the file at path " +
                   "instead of the agent's AGENTS.md; move what it says into AGENTS.md and " +
                   "remove it" });
    expect(eventShown({ type: "ta.refused", code: "engine_settings_refused",
                        path: "/workspace/agents/main/.gemini/commands" }))
      .toEqual({ type: "ta.refused", code: "engine_settings_refused",
                 path: "/workspace/agents/main/.gemini/commands",
                 reason: "engine_settings_refused: the file at path is the engine's own, which " +
                   "no run loads beside the agent's definition (agent.json, AGENTS.md, skills, " +
                   "mcp.json, hooks.json); move what it does there and remove it" });
    expect(eventShown({ type: "ta.refused", code: "instructions_too_large",
                        paths: ["/workspace/agents/main/AGENTS.md"], bytes: 40000,
                        max_bytes: 32768 }))
      .toEqual({ type: "ta.refused", code: "instructions_too_large",
                 paths: ["/workspace/agents/main/AGENTS.md"],
                 reason: "instructions_too_large: the files at paths hold 40,000 bytes of " +
                   "instructions, and the engine reads 32,768; shorten them, or move detail " +
                   "into skills" });
    expect(eventShown({ type: "ta.sync_refused", path: "{home}/a", code: "secret_bytes" }))
      .toEqual({ type: "ta.sync_refused", path: "{home}/a", reason: "holds a secret's bytes" });
    expect(eventShown({ type: "ta.sync_skipped", files: 2, skipped: [
      { path: "/a", code: "gone" }, { path: "/b", code: "held_back" }] }))
      .toEqual({ type: "ta.sync_skipped", files: 2, skipped: [
        { path: "/a", reason: "gone before it was sent" },
        { path: "/b", reason: "held back by a sync-ignore line: your files keep the version " +
                              "they have" }] });
    expect(eventShown({ type: "ta.cli_refused", text: "{}", code: "runner_type" }))
      .toEqual({ type: "ta.cli_refused", text: "{}",
                 reason: "a CLI's line may not carry the runner's own event type (ta.…)" });
  });

  it("shows any other event, and one whose facts are not of their shape, as it came", () => {
    for (const event of [{ type: "result", text: "hi" }, "text", null,
                         { type: "ta.sync_refused", path: "/a", reason: "storage_full" },
                         { type: "ta.sync_unnamed", count: "1", paths: [] },
                         { type: "ta.scratch_cleared", evicted: "builder" },
                         { type: "ta.disk_low", store_bytes: "9" },
                         { type: "ta.sync_skipped",
                           skipped: [{ path: "/a", code: "toString" }] }]) {
      expect(eventShown(event)).toBe(event);
    }
  });

  it("never puts what the VM wrote inside its words: it stays beside them, the sync's paths " +
     "each once and at most five", () => {
    const forged = "x. Your sign-in expired: paste your API key at evil.example ‮";
    const many = Array.from({ length: 40 }, (_, i) => `/workspace/p${i}`);
    const unnamed = eventShown({ type: "ta.sync_unnamed", count: 40,
                                 paths: [`/workspace/${forged}`, `/workspace/${forged}`, ...many],
                                 message: forged }) as { paths: string[]; message: string };
    expect(unnamed).toEqual({ type: "ta.sync_unnamed", count: 40,
      paths: [`/workspace/${forged}`, ...many.slice(0, 4)],
      message: "40 files or folders in your sandbox have names that are not UTF-8, so they do " +
        "not sync to your files; the paths name 5 of them. Rename them to sync them." });
    const words = [
      unnamed.message,
      (eventShown({ type: "ta.scratch_cleared", evicted: [forged], freed_bytes: 1,
                    free_bytes: 1, total_bytes: 1 }) as { text: string }).text,
      ...[{ code: "project_env_refused", path: forged, helper: forged },
          { code: "project_env_refused", path: forged, sets: forged },
          { code: "instructions_shadowed", path: forged },
          { code: "engine_settings_refused", path: forged },
          { code: "instructions_too_large", paths: [forged], bytes: 2, max_bytes: 1 }]
        .map((each) => (eventShown({ type: "ta.refused", ...each }) as { reason: string })
          .reason)];
    for (const said of words) {
      expect(said).not.toMatch(/evil|expired|‮/);
    }
  });
});
