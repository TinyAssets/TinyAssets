/**
 * `ci/coverage.ts`, the gate's check that every platform test ran, over small report sets:
 * each way a test was left out that review has found so far (a file in no leg, a test only
 * skipped, a large test run in the wrong class, a leg's report missing, one of two tests of a
 * name skipped, a test beside a runs-in guard taken for one of its own), each a row that
 * must fail, beside a set that passes.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { type Held, heldBy, ranProblems, readReports, type Report } from "../coverage";
import { type Place } from "../timeouts";
import { type Data } from "../workflows";

type Row = [file: string, titles: string[], status: string, tags?: string[], at?: Place];

/** A leg's report of `rows`, its files named as a runner's checkout names them. */
function report(leg: string, large: boolean, rows: Row[]): Report {
  const files = new Map<string, Data[]>();
  for (const [file, titles, status, tags = [], at] of rows) {
    files.set(file, [...files.get(file) ?? [], {
      ancestorTitles: titles.slice(0, -1), title: titles.at(-1), status, tags,
      ...at === undefined ? {} : { location: { line: at[0], column: at[1] } } }]);
  }
  return { leg, large, json: { testResults: [...files].map(([file, assertionResults]) => ({
    name: `/home/runner/work/TinyAssets/TinyAssets/${file}`, assertionResults })) } };
}

const X = "platform/a/test/x.test.ts";
const BIG = "platform/a/guards/big.test.ts";
const FOLD = "platform/d/runner/fold.test.ts";
const TRACKED = [X, BIG, FOLD];
/** A tests leg and a sizes leg that ran everything: `x`'s two `dup`s, `big`'s large test. */
const tests = (): Row[] => [
  [X, ["s", "one"], "passed"], [X, ["s", "dup"], "passed"], [X, ["s", "dup"], "passed"],
  [BIG, ["big"], "skipped", ["large"]],
  [FOLD, ["on a Mac", "folds"], "skipped", [], [3, 5]],
];
const sizes = (): Row[] => [
  [X, ["s", "one"], "skipped"], [X, ["s", "dup"], "skipped"], [X, ["s", "dup"], "skipped"],
  [BIG, ["big"], "passed", ["large"]],
  [FOLD, ["on a Mac", "folds"], "skipped", [], [3, 5]],
];
/** `fold`'s one guard runs its suite, lines 2 to 9, in a job of its own (`runs-in=`). */
const guards = (file: string): Held[] =>
  file === FOLD ? [{ titles: ["on a Mac"], from: [2, 1], to: [9, 3] }] : [];
const problems = (rows: { tests?: Row[]; sizes?: Row[]; tracked?: string[] } = {}) =>
  ranProblems([report("tests-report-0", false, rows.tests ?? tests()),
               report("sizes-report-0", true, rows.sizes ?? sizes())],
              rows.tracked ?? TRACKED, guards);
const at = (rows: Row[], file: string, title: string, status: string, n = 0): Row[] => {
  let seen = 0;
  return rows.map((row) => row[0] === file && row[1].at(-1) === title && seen++ === n
    ? Object.assign([...row], { 2: status }) as Row : row);
};

describe("every platform test ran (ci/coverage.ts)", () => {
  it("passes a run whose legs ran every test in its class, but the guard's", () => {
    expect(problems()).toEqual([]);
  });

  it("fails a tracked file in no leg's report", () => {
    expect(problems({ tracked: [...TRACKED, "platform/c/test/new.test.ts"] }))
      .toEqual(["platform/c/test/new.test.ts is in no leg's report"]);
  });

  it("fails a test only skipped", () => {
    expect(problems({ tests: at(tests(), X, "one", "skipped") }))
      .toEqual([`${X}: "s > one" passed in no leg of its class`]);
  });

  it("fails a large test passed only in a tests leg", () => {
    expect(problems({ tests: at(tests(), BIG, "big", "passed"),
                      sizes: at(sizes(), BIG, "big", "skipped") }))
      .toEqual([`${BIG}: "big" passed in no leg of its class`]);
  });

  it("fails one of two tests of one name skipped: each is a test", () => {
    expect(problems({ tests: at(tests(), X, "dup", "skipped", 1) }))
      .toEqual([`${X}: "s > dup" passed in no leg of its class`]);
  });

  it("exempts only the tests placed within a runs-in guard and named below it", () => {
    for (const [name, row] of Object.entries<Row>({
      // Review thread 4852195034: a suite beside the guard, named as it is.
      "a suite beside it with its titles": [FOLD, ["on a Mac", "y"], "todo", [], [12, 3]],
      "a test made within it, registered in a suite beside it": [
        FOLD, ["on a Mac too", "y"], "todo", [], [5, 22]],
      "a test the report does not place": [FOLD, ["on a Mac", "y"], "todo"],
    })) {
      expect(problems({ tests: [...tests(), row], sizes: [...sizes(), row] }), name)
        .toEqual([`${FOLD}: "${row[1].join(" > ")}" passed in no leg of its class`]);
    }
  });

  it("exempts by a runs-in guard only when no other test or suite could have its titles", () => {
    const guard = "// runs-in=w.yml:mac\n" +
      'describe.skipIf(process.platform !== "darwin")("on a Mac", () => {\n' +
      '  it("folds", () => {});\n});\n';
    expect(heldBy(guard, FOLD)).toEqual([
      { titles: ["on a Mac"], from: [2, 1], to: [4, 2] }]);
    // Review thread 4852195034's case, which `guardProblems` also refuses.
    expect(heldBy(`${guard}describe("on a Mac", () => { it.todo("y"); });\n`, FOLD)).toEqual([]);
    expect(heldBy(guard.replace("runs-in=w.yml:mac", "on a Mac"), FOLD)).toEqual([]);
  });

  it("fails a reported file that is not tracked", () => {
    expect(problems({ tracked: [X, BIG] }))
      .toEqual([`${FOLD} is in a report, but is no tracked test file`]);
  });
});

describe("this run's reports, one a leg (ci/coverage.ts readReports)", () => {
  /** Two tests legs and a sizes leg. */
  const jobs: Data = {
    "platform-tests": { strategy: { matrix: { include: [{ leg: "a" }, { leg: "b" }] } } },
    "platform-sizes": { strategy: { matrix: { include: [{ leg: "s" }] } } },
  };
  const read = (legs: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "coverage-"));
    try {
      for (const [leg, text] of Object.entries(legs)) {
        mkdirSync(join(dir, leg));
        writeFileSync(join(dir, leg, "report.json"), text);
      }
      const { reports, found } = readReports(dir, jobs);
      return { legs: reports.map((each) => `${each.leg}:${each.large}`), found };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const ok = JSON.stringify({ testResults: [] });

  it("reads each leg's report, in its class", () => {
    expect(read({ "tests-report-0": ok, "tests-report-1": ok, "sizes-report-0": ok }))
      .toEqual({ legs: ["tests-report-0:false", "tests-report-1:false", "sizes-report-0:true"],
                 found: [] });
  });

  it("fails a leg with no report", () => {
    expect(read({ "tests-report-0": ok, "sizes-report-0": ok }).found)
      .toEqual([expect.stringMatching(/^tests-report-1 has no report/)]);
  });

  it("fails a report that does not parse as Vitest's", () => {
    expect(read({ "tests-report-0": ok, "tests-report-1": "{", "sizes-report-0": ok }).found)
      .toEqual([expect.stringMatching(/^tests-report-1's report does not parse/)]);
    expect(read({ "tests-report-0": ok, "tests-report-1": "{}", "sizes-report-0": ok }).found)
      .toEqual([expect.stringMatching(/^tests-report-1's report does not parse/)]);
  });

  it("fails a report from a leg the matrices do not list", () => {
    expect(read({ "tests-report-0": ok, "tests-report-1": ok, "tests-report-2": ok,
                  "sizes-report-0": ok }).found)
      .toEqual(["tests-report-2 is a report from no leg the matrices list"]);
  });
});
