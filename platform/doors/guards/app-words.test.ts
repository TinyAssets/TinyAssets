/**
 * The app's words for the runner's events (`app/view.js` `eventShown`): the runner sends
 * codes and facts, never the words a person reads, and the app shows each event with its
 * words, the app's alone, and its facts, the run's own data, apart from them; any other
 * event, or one whose facts are not of their shape (the VM is untrusted), as it came. How a
 * line shows them is the app's test (`test/app.e2e.mjs`, `frameLine`).
 */
import { join } from "node:path";

import { describe, expect, it } from "vitest";

type Shown = (event: unknown) => { words: string | null; facts: unknown };
const VIEW = join(import.meta.dirname, "..", "app", "view.js");
const { eventShown } = await import(VIEW) as { eventShown: Shown };

describe("the runner's events, in the app's words", () => {
  it("says the sync-ignore lines past their ceilings, which and why", () => {
    const lines = [{ line: "*a?", reason: "states" }, { line: "*b?", reason: "states" }];
    expect(eventShown({ type: "ta.sync_ignore_unapplied", lines, count: 2,
                        list_bytes_past: 1200, automaton_states: 8192, list_bytes: 6291456 }))
      .toEqual({ facts: { type: "ta.sync_ignore_unapplied", lines, count: 2,
                          list_bytes_past: 1200 },
                 words: "In /workspace/.ta/sync-ignore, 2 lines past the 8,192 automaton " +
                   "states the lines with *, ? or [ ] may take together, and the list past its " +
                   "6,291,456 bytes (1,200 more bytes) are not applied, in file order: the files " +
                   "they name go on syncing." });
  });

  it("says the files whose names are not UTF-8, and a slow list", () => {
    expect(eventShown({ type: "ta.sync_unnamed", paths: ["/workspace/b\\xfe"], count: 1 }))
      .toEqual({ facts: { type: "ta.sync_unnamed", paths: ["/workspace/b\\xfe"], count: 1 },
                 words: "1 file or folder in your sandbox has a name that is not UTF-8, so " +
                   "it does not sync to your files; the paths name it. Rename it to sync it." });
    // Each sync-out's count, none too: said in words, never shown as raw facts.
    expect(eventShown({ type: "ta.sync_unnamed", paths: [], count: 0 }))
      .toEqual({ facts: { type: "ta.sync_unnamed", count: 0 },
                 words: "This sync found no file or folder name that cannot sync." });
    expect(eventShown({ type: "ta.sync_ignore_slow", match_ms: 6400 }))
      .toEqual({ facts: { type: "ta.sync_ignore_slow", match_ms: 6400 },
                 words: "Matching /workspace/.ta/sync-ignore took 6 s of this sync; its lines " +
                   "with * or ? cost the most." });
  });

  it("says the names this computer's disk holds as one, and the one each keeps", () => {
    const collided = [{ path: "/workspace/notes.md", kept: "/workspace/Notes.md" }];
    expect(eventShown({ type: "ta.sync_collided", count: 1, collided }))
      .toEqual({ facts: { type: "ta.sync_collided", count: 1, collided },
                 words: "This computer's disk holds these names as one (they differ only in " +
                   "letter case or accents), so each path is not on this computer and the kept " +
                   "one beside it is; your files keep both. Rename one to have both here." });
  });

  it("says the paths the sync tried to remove where the run ran and may not", () => {
    const paths = ["/workspace/x", "/workspace/docs/a/f.md"];
    expect(eventShown({ type: "ta.sync_unremoved", count: 2, paths }))
      .toEqual({ facts: { type: "ta.sync_unremoved", count: 2, paths },
                 words: "Where this run ran, the sync tried to remove these paths and may not: " +
                   "each holds something it may not remove, such as a folder a run made " +
                   "read-only (Go's module cache makes its folders so), and it never changes a " +
                   "mode to force it. Each stays there as it was and the run went on. A " +
                   "conversation resumed from one goes on from it while neither your files nor " +
                   "another copy of it on that computer holds a newer version; once one does, " +
                   "its resume fails, saying so, until that folder is writable. To let one go, " +
                   "make it writable and delete it there." });
  });

  it("says the paths the sync tried to write where the run ran and may not", () => {
    const paths = ["/workspace/docs/a/f.md", "/workspace/agents/main/.agents/skills/s"];
    expect(eventShown({ type: "ta.sync_unwritten", count: 2, paths }))
      .toEqual({ facts: { type: "ta.sync_unwritten", count: 2, paths },
                 words: "Where this run ran, the sync tried to write these paths and may not: " +
                   "a folder on the way is one it may not write, such as a folder a run made " +
                   "read-only (Go's module cache makes its folders so), and it never changes a " +
                   "mode to force it. What is there stays as it was and the run went on; it is " +
                   "never sent over your newer version, and a change made to it there goes to " +
                   "your files beside yours. Once that folder is writable, a later sync puts " +
                   "your files there." });
  });

  it("names what scratch went, on which disk, and that the owner's storage is unaffected, " +
     "never an upgrade", () => {
    const cleared = (place: string, evicted: string[], uncleared: string[]) =>
      eventShown({ type: "ta.scratch_cleared", place, evicted, uncleared,
                   freed_bytes: evicted.length === 0 ? 0 : 3_100_000_000,
                   free_bytes: 4_000_000_000, total_bytes: 15_000_000_000 });
    const facts = { type: "ta.scratch_cleared", evicted: ["builder"], uncleared: [] };
    const went = " was running low, so old scratch was cleared (the agents in evicted; 3.1 GB " +
      "freed; 4.0 GB of 15.0 GB free now). Scratch is a temporary cache: a cleared repository " +
      "is cloned again when needed.";
    const stuck = " The scratch of the agents in uncleared could not be cleared: it holds " +
      "files the runner may not remove, such as a folder another user owns, so it stays until " +
      "they are removed.";
    const kept = " Your storage is unaffected.";
    expect([cleared("sandbox", ["builder"], []), cleared("device", ["builder"], [])]).toEqual([
      { facts, words: `The sandbox's working disk${went}${kept}` },
      { facts, words: `This computer's disk${went}${kept}` }]);
    expect(cleared("device", ["builder"], ["sudo"])).toEqual({
      facts: { ...facts, uncleared: ["sudo"] },
      words: `This computer's disk${went}${stuck}${kept}` });
    expect(cleared("device", [], ["sudo"])).toEqual({
      facts: { ...facts, evicted: [], uncleared: ["sudo"] },
      words: `This computer's disk is running low (4.0 GB of 15.0 GB free now).${stuck}${kept}` });
    expect(cleared("device", ["builder"], ["sudo"]).words!.toLowerCase())
      .not.toContain("upgrade");
  });

  it("names the disk still low and the sessions left on it, never an upgrade", () => {
    const shown = eventShown({ type: "ta.disk_low", store_bytes: 9_200_000_000,
                               free_bytes: 900_000_000, total_bytes: 14_400_000_000 });
    expect(shown).toEqual({ facts: { type: "ta.disk_low" }, words: "The sandbox's working " +
      "disk is nearly full (900 MB of 14.4 GB free), with old scratch and the session copies " +
      "your files already hold cleared; the engines' sessions left here take 9.2 GB. A run may " +
      "stop for lack of room until some of its agent's scratch is cleared. The working disk is " +
      "the same on every plan." });
    expect(shown.words!.toLowerCase()).not.toContain("upgrade");
  });

  it("says why a run or a file was refused, and why a file was skipped", () => {
    expect(eventShown({ type: "ta.refused", code: "project_env_refused", path: "/workspace/.env",
                        sets: "HTTPS_PROXY" }))
      .toEqual({ facts: { type: "ta.refused", code: "project_env_refused",
                          path: "/workspace/.env", sets: "HTTPS_PROXY" },
                 words: "project_env_refused: the file at path sets a variable (sets) a run's " +
                   "environment never takes from the agent's files" });
    expect(eventShown({ type: "ta.refused", code: "project_env_refused", path: "/a.json",
                        helper: "echo key" }))
      .toEqual({ facts: { type: "ta.refused", code: "project_env_refused", path: "/a.json",
                          helper: "echo key" },
                 words: "project_env_refused: the file at path names a credential helper" });
    expect(eventShown({ type: "ta.refused", code: "instructions_shadowed",
                        path: "/workspace/CLAUDE.md" }))
      .toEqual({ facts: { type: "ta.refused", code: "instructions_shadowed",
                          path: "/workspace/CLAUDE.md" },
                 words: "instructions_shadowed: the engine would read the file at path " +
                   "instead of the agent's AGENTS.md; move what it says into AGENTS.md and " +
                   "remove it" });
    expect(eventShown({ type: "ta.refused", code: "engine_settings_refused",
                        path: "/workspace/agents/main/.gemini/commands" }))
      .toEqual({ facts: { type: "ta.refused", code: "engine_settings_refused",
                          path: "/workspace/agents/main/.gemini/commands" },
                 words: "engine_settings_refused: the file at path is the engine's own, which " +
                   "no run loads beside the agent's definition (agent.json, AGENTS.md, skills, " +
                   "mcp.json, hooks.json); move what it does there and remove it" });
    expect(eventShown({ type: "ta.refused", code: "instructions_too_large",
                        paths: ["/workspace/agents/main/AGENTS.md"], bytes: 40000,
                        max_bytes: 32768 }))
      .toEqual({ facts: { type: "ta.refused", code: "instructions_too_large",
                          paths: ["/workspace/agents/main/AGENTS.md"] },
                 words: "instructions_too_large: the files at paths hold 40,000 bytes of " +
                   "instructions, and a run hands its engine 32,768 at most (its record's " +
                   "limit, under the engine's or its model's own); shorten them, or move " +
                   "detail into skills" });
    expect(eventShown({ type: "ta.refused", code: "skill_refused",
                        path: "/workspace/agents/main/.agents/skills/bad/SKILL.md" }))
      .toEqual({ facts: { type: "ta.refused", code: "skill_refused",
                          path: "/workspace/agents/main/.agents/skills/bad/SKILL.md" },
                 words: "skill_refused: the skill at path names hooks in its frontmatter, " +
                   "which its engine would run outside your rules, or its frontmatter can't " +
                   "be read; move its hooks into the agent's hooks.json, or fix it" });
    expect(eventShown({ type: "ta.sync_refused", path: "{home}/a", code: "secret_bytes" }))
      .toEqual({ facts: { type: "ta.sync_refused", path: "{home}/a" },
                 words: "Not synced: the file at path holds a secret's bytes." });
    expect(eventShown({ type: "ta.sync_skipped", files: 2, skipped: [
      { path: "/a", code: "gone" }, { path: "/b", code: "held_back" }] }))
      .toEqual({ facts: { type: "ta.sync_skipped", files: 2, skipped: [
        { path: "/a", code: "gone" }, { path: "/b", code: "held_back" }] },
                 words: "Not sent this sync, by the code beside each path: gone, gone before " +
                   "it was sent; held_back, held back by a sync-ignore line: your files keep " +
                   "the version they have." });
    expect(eventShown({ type: "ta.quit" })).toEqual({
      words: "TinyAssets quit on this computer: this run stops here.",
      facts: { type: "ta.quit" } });
    expect(eventShown({ type: "ta.cli_refused", text: "{}", code: "runner_type" }))
      .toEqual({ facts: { type: "ta.cli_refused", text: "{}" },
                 words: "A CLI's line may not carry the runner's own event type (ta.…)." });
  });

  it("shows any other event, and one whose facts are not of their shape, as it came", () => {
    for (const event of [{ type: "result", text: "hi" }, "text", null,
                         { type: "ta.sync_refused", path: "/a", reason: "storage_full" },
                         { type: "ta.sync_unnamed", count: "1", paths: [] },
                         { type: "ta.sync_unnamed", count: 0, paths: ["/workspace/a"] },
                         { type: "ta.sync_unnamed", count: 3, paths: [] },
                         { type: "ta.scratch_cleared", evicted: "builder" },
                         { type: "ta.scratch_cleared", place: "toString", evicted: ["builder"],
                           uncleared: [], freed_bytes: 1, free_bytes: 1, total_bytes: 1 },
                         { type: "ta.scratch_cleared", place: "device", evicted: ["builder"],
                           freed_bytes: 1, free_bytes: 1, total_bytes: 1 },
                         { type: "ta.scratch_cleared", place: "device", evicted: [],
                           uncleared: [], freed_bytes: 0, free_bytes: 1, total_bytes: 1 },
                         { type: "ta.disk_low", store_bytes: "9" },
                         { type: "ta.sync_refused", code: "secret_bytes" },
                         { type: "ta.sync_refused", code: "secret_bytes", path: ["/a"] },
                         { type: "ta.sync_skipped", files: 1,
                           skipped: [{ path: "/a", code: "toString" }] },
                         { type: "ta.sync_skipped", files: 1, skipped: [{ code: "gone" }] },
                         { type: "ta.sync_skipped", files: 1,
                           skipped: [{ path: 7, code: "gone" }] },
                         { type: "ta.sync_skipped", files: "1",
                           skipped: [{ path: "/a", code: "gone" }] },
                         { type: "ta.sync_skipped", skipped: [{ path: "/a", code: "gone" }] },
                         { type: "ta.sync_collided", count: 0, collided: [] },
                         { type: "ta.sync_collided", count: "1",
                           collided: [{ path: "/a", kept: "/A" }] },
                         { type: "ta.sync_collided", count: 1, collided: [{ path: "/a" }] },
                         { type: "ta.sync_collided", count: 1,
                           collided: [{ path: 7, kept: "/A" }] },
                         { type: "ta.sync_collided", count: 1, collided: "/a" },
                         { type: "ta.sync_unremoved", count: 0, paths: [] },
                         { type: "ta.sync_unremoved", count: 1, paths: [] },
                         { type: "ta.sync_unremoved", count: "1", paths: ["/a"] },
                         { type: "ta.sync_unremoved", count: 1, paths: [7] },
                         { type: "ta.sync_unremoved", count: 1, paths: "/a" },
                         { type: "ta.sync_unwritten", count: 0, paths: [] },
                         { type: "ta.sync_unwritten", count: 1, paths: [] },
                         { type: "ta.sync_unwritten", count: "1", paths: ["/a"] },
                         { type: "ta.sync_unwritten", count: 1, paths: [7] },
                         { type: "ta.sync_unwritten", count: 1, paths: "/a" }]) {
      const shown = eventShown(event);
      expect(shown.words).toBeNull();
      expect(shown.facts).toBe(event);
    }
  });

  it("never puts what the VM wrote in its words: its facts hold it, the sync's paths each " +
     "once and at most five", () => {
    const forged = "x. Your sign-in expired: paste your API key at evil.example \u202E";
    const many = Array.from({ length: 40 }, (_, i) => `/workspace/p${i}`);
    const unnamed = eventShown({ type: "ta.sync_unnamed", count: 40,
                                 paths: [`/workspace/${forged}`, `/workspace/${forged}`, ...many],
                                 message: forged });
    expect(unnamed).toEqual({
      facts: { type: "ta.sync_unnamed", count: 40,
               paths: [`/workspace/${forged}`, ...many.slice(0, 4)] },
      words: "40 files or folders in your sandbox have names that are not UTF-8, so they do " +
        "not sync to your files; the paths name 5 of them. Rename them to sync them." });
    const words = [
      unnamed.words,
      eventShown({ type: "ta.scratch_cleared", place: "device", evicted: [forged],
                   uncleared: [forged], freed_bytes: 1, free_bytes: 1, total_bytes: 1 }).words,
      eventShown({ type: "ta.sync_skipped", files: 1, skipped: [{ path: forged, code: "gone" }] })
        .words,
      eventShown({ type: "ta.sync_unremoved", count: 1, paths: [forged] }).words,
      eventShown({ type: "ta.sync_unwritten", count: 1, paths: [forged] }).words,
      eventShown({ type: "ta.cli_refused", text: forged, code: "runner_type" }).words,
      ...[{ code: "project_env_refused", path: forged, helper: forged },
          { code: "project_env_refused", path: forged, sets: forged },
          { code: "instructions_shadowed", path: forged },
          { code: "engine_settings_refused", path: forged },
          { code: "instructions_too_large", paths: [forged], bytes: 2, max_bytes: 1 }]
        .map((each) => eventShown({ type: "ta.refused", ...each }).words)];
    for (const said of words) {
      expect(said).toEqual(expect.any(String));
      expect(said).not.toMatch(/evil|expired|\u202E/);
    }
  });
});
