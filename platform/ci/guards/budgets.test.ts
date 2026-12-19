/**
 * `ci/budgets.mjs` reads the Vitest JSON reports the platform's test legs upload, which name
 * the CI runner's checkout: a test's project is read from its path below that checkout's
 * platform folder, not this one's. Each figure it writes names the run that measured it, and
 * counts each test as the budgets' runner would have measured it.
 */
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { BUDGETS, type Budgets } from "../classes";
import { PLATFORM } from "../paths";

interface Row { project: string; test: string; ms: number; large: boolean;
              calibration_ms: number; where: string }
const { derive, measured } = await import(join(PLATFORM, "ci", "budgets.mjs")) as
  { derive: (budgets: Budgets, rows: Row[]) => Budgets;
    measured: (reports: unknown[]) => Omit<Row, "where">[] };

describe("budgets.mjs", () => {
  it("reads a report a CI runner wrote", () => {
    const report = { testResults: [{
      name: "/home/runner/work/TinyAssets/TinyAssets/platform/owner/test/files.test.ts",
      assertionResults: [
        { status: "passed", duration: 1234.5, fullName: "files fills", tags: ["large"],
          meta: { calibration_ms: 30 } },
        { status: "skipped", fullName: "files skips", tags: [], meta: {} },
      ],
    }] };
    expect(measured([report])).toEqual([{ project: "owner/workerd",
                                          test: "owner/test/files.test.ts > files fills",
                                          ms: 1234.5, large: true, calibration_ms: 30 }]);
  });

  const reportWith = (duration: unknown, calibration_ms: unknown) => ({
    testResults: [{ name: "/ci/platform/owner/test/files.test.ts", assertionResults: [
      { status: "passed", fullName: "short", duration: 9, meta: { calibration_ms: 20 } },
      { status: "passed", fullName: "long", duration, meta: { calibration_ms } },
    ] }],
  });

  it("refuses to set a budget from the other passing tests when a duration is lost", () => {
    for (const duration of [undefined, null, "9", -1, Infinity]) {
      expect(() => measured([reportWith(duration, 20)]))
        .toThrow("owner/test/files.test.ts > long: expected a finite, nonnegative duration");
    }
    expect(measured([reportWith(0, 20)])[1]?.ms).toBe(0);
  });

  it("requires a usable runner calibration on every passed test", () => {
    for (const calibration of [undefined, null, "20", 0, -1, Infinity]) {
      expect(() => measured([reportWith(9, calibration)]))
        .toThrow("owner/test/files.test.ts > long: expected a finite, positive runner calibration");
    }
  });

  const old = { slowest_ms: 10, test: "a/guards/a.test.ts > a", measured: "run 1" };
  const budgets = { factor: 4, runner: { calibration_ms: 30, measured: ["run 1"] },
                    medium: { "a/guards": old, "b/guards": old }, large: old };
  const row = (test: string, ms: number, calibration_ms: number, project = "b/guards",
               large = false, where = "run 2"): Row =>
    ({ project, test: `${project}/x.test.ts > ${test}`, ms, large, calibration_ms, where });
  /** The figures besides `b/guards`, measured too: a whole set of reports. */
  const rest = [row("a", 7, 20, "a/guards"), row("big", 90, 20, "b/guards", true)];

  it("names, beside each figure, the run that measured it", () => {
    const rows = [row("b", 20.2, 20), row("c", 9, 20), ...rest];
    const at = (slowest_ms: number, test: string) => ({ slowest_ms, test, measured: "run 2" });
    expect(derive(budgets, rows)).toEqual({
      factor: 4,
      runner: { calibration_ms: 20, measured: ["run 2"] },
      medium: { "a/guards": at(7, "a/guards/x.test.ts > a"),
                "b/guards": at(21, "b/guards/x.test.ts > b") },
      large: at(90, "b/guards/x.test.ts > big"),
    });
  });

  // The runner is every figure's unit: a figure kept from older reports would be read
  // against a runner that never measured it (#5615 set one figure from one report).
  it("refuses reports that leave a figure unmeasured", () => {
    expect(() => derive(budgets, [row("b", 20, 20), rest[1]!]))
      .toThrow(/measure no a\/guards: read a run's whole set/);
    expect(() => derive(budgets, [row("b", 20, 20), rest[0]!]))
      .toThrow(/measure no large/);
  });

  // A workspace's first figures, from a local run until CI's reports measure it, name that
  // run alone: every other figure names the reports it came from.
  it("names, beside each figure, the reports its slowest test was in", () => {
    const local = (test: string, ms: number, project: string) =>
      row(test, ms, 20, project, false, "a local run");
    const next = derive(budgets, [row("b", 20, 20), ...rest, local("new", 5, "c/guards"),
                                  local("slower", 30, "b/guards")]);
    expect(next.runner.measured).toEqual(["run 2", "a local run"]);
    expect(Object.fromEntries(Object.entries(next.medium).map(([project, figure]) =>
      [project, figure.measured]))).toEqual({ "a/guards": "run 2", "b/guards": "a local run",
                                              "c/guards": "a local run" });
    expect(next.large.measured).toBe("run 2");
  });

  // The runner is every figure's unit, so the file is one call's output: a figure read by
  // hand from other reports (sandbox/workerd's, #6087) is read against a runner that never
  // measured it, which derive refuses.
  it("holds budgets.json to one measurement: every figure names its runner's reads", () => {
    const figures = { ...BUDGETS.medium, large: BUDGETS.large };
    expect(Object.entries(figures).filter(([, f]) => !BUDGETS.runner.measured.includes(f.measured))
      .map(([name]) => name)).toEqual([]);
  });

  // #5610's contract leg ran on a runner about five times slower than usual, and its
  // 16,442 ms set `contract/guards` at 66 s, where the usual runners' 4,643 ms set 19 s.
  it("counts a slow runner's test as the budgets' runner measures it", () => {
    const rows = [row("usual", 4_643, 20), row("usual too", 4_000, 20),
                  row("slow", 16_442, 100), ...rest];
    const next = derive(budgets, rows);
    expect(next.runner.calibration_ms).toBe(20);
    expect(next.medium["b/guards"]?.slowest_ms).toBe(4_643);
  });
});
