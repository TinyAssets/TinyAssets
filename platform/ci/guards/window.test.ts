/**
 * The window's gate (`ci/window.ts`), run by hand before the window opens and again by the real
 * census before anything is made, copied or routed (`import-window.yml`): it refuses while a row
 * of `docs/commitments.md` is owed or the table does not hold (`scripts/commitments.py`), while
 * `ci/guards/rules.ts` owes the cutover guard a row, and while a manifest entry is marked
 * `anchors`, and it prints codes and counts alone.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { Entry, Manifest } from "../kit/cutover";
import type { Owed } from "../kit/owed";
import { PLATFORM } from "../paths";
import { refusals } from "../window";

const what = "a case";
const exact: Entry = { edit: "platform/a.ts", names: ["const a = 1;"], what };
const marked = (edit: string): Entry => ({ edit, names: ["a"], anchors: true, what });
const manifest = (routes: Entry[], cutover: Entry[], hold: Entry[]): Manifest => ({
  about: what, phases: { routes: { why: what, entries: routes },
                         cutover: { why: what, entries: cutover },
                         hold: { why: what, entries: hold } } });
const OPEN = manifest([exact], [{ delete: "platform/old", what }], []);
const HOLDS = { status: 0, stdout: "" };
const owes = (guard: string, path: string): Owed => ({ guard, what: path, fix: "B24" });

describe("the window's gate", () => {
  it("opens when the table holds and owes nothing, the cutover guard is owed nothing and no " +
     "entry is marked anchors", () => {
    expect(refusals(HOLDS, [owes("layers", "platform/x.ts")], OPEN)).toEqual([]);
  });

  it("refuses while a row is owed, by their count", () => {
    expect(refusals({ status: 0, stdout: "packages\npostmaster\n" }, [], OPEN))
      .toEqual(["commitments-owed 2"]);
  });

  it("refuses when the table does not hold, or its check does not run, whatever it printed", () => {
    expect(refusals({ status: 1, stdout: "packages\n" }, [], OPEN))
      .toEqual(["commitments-unreadable (exit 1)"]);
    expect(refusals({ status: null, stdout: "" }, [], OPEN))
      .toEqual(["commitments-unreadable (exit null)"]);
  });

  it("refuses while the cutover guard is owed a row, by their count, and no other guard's", () => {
    expect(refusals(HOLDS, [owes("cutover", "a.md"), owes("layers", "b.ts"),
                            owes("cutover", "c.md")], OPEN)).toEqual(["cutover-owed 2"]);
  });

  it("refuses while an entry is marked anchors, in any phase, by their count", () => {
    expect(refusals(HOLDS, [], manifest([marked("platform/r.ts")], [exact],
                                        [marked("platform/h.ts"), exact])))
      .toEqual(["manifest-anchored 2"]);
  });

  it("names every reason at once", () => {
    expect(refusals({ status: 0, stdout: "packages\n" }, [owes("cutover", "a.md")],
                    manifest([], [marked("platform/c.ts")], [])))
      .toEqual(["commitments-owed 1", "cutover-owed 1", "manifest-anchored 1"]);
  });

  it("runs on the checkout, one line of codes and counts alone, its exit saying whether the " +
     "window may open", () => {
    const ran = spawnSync("node", ["--experimental-strip-types", "--no-warnings", "ci/window.ts"],
                          { cwd: PLATFORM, encoding: "utf8" });
    const reason = String.raw`(?:commitments-(?:owed \d+|unreadable \(exit \S+\))|` +
                   String.raw`cutover-owed \d+|manifest-anchored \d+)`;
    const refused = new RegExp(String.raw`^refused: the window does not open: ${reason}` +
      String.raw`(?:, ${reason})* \(python3 scripts/commitments\.py names each owed row; ` +
      String.raw`platform/ci/guards/rules\.ts' OWED, the cutover guard's; ` +
      String.raw`platform/cutover\.json, each entry marked anchors\)\n$`);
    expect(ran.stderr).toBe("");
    if (ran.status === 0) {
      expect(ran.stdout).toBe("the window may open: no commitment or cutover row owed, no " +
                              "manifest entry marked anchors\n");
    } else {
      expect(ran.status).toBe(1);
      expect(ran.stdout).toMatch(refused);
    }
  });

  it("runs its body from a checkout reached through a linked directory", () => {
    const at = mkdtempSync(join(tmpdir(), "window-"));
    try {
      symlinkSync(PLATFORM, join(at, "platform"), "dir");
      const ran = spawnSync("node", ["--experimental-strip-types", "--no-warnings",
                                    join(at, "platform", "ci", "window.ts")],
                            { cwd: PLATFORM, encoding: "utf8" });
      expect(ran.stdout).toMatch(/^(?:the window may open|refused: the window does not open): /);
    } finally {
      rmSync(at, { recursive: true, force: true });
    }
  });
});
