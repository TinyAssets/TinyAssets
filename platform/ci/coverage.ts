/**
 * Whether every platform test ran, read from what ran: the Vitest JSON reports this workflow
 * run's `platform-tests` and `platform-sizes` legs uploaded (`tests-report-<n>`,
 * `sizes-report-<n>`, one a leg, `<n>` its place in the job's matrix), against every tracked
 * `platform/**\/*.test.ts`. `required-tests` runs it once those legs passed, so no script,
 * flag, config, plugin, wrapper or folder can leave a test out of the legs while the gate
 * stays green: the reports say what Vitest ran, not what a guard reads it should.
 *
 *   node ci/coverage.ts <the run's reports, a folder an artifact>
 *
 * Held: each leg the two jobs' matrices list has its one report, parseable, and there is no
 * other; every tracked test file is in a report; and each test a report names passed in a
 * leg of its class, a test tagged `large` in a sizes leg and any other in a tests leg. A
 * test is each one a report names, in order: two of one name in a file are two. The one
 * test that may pass in none is one inside a guard that runs it on another platform, in
 * the job its `runs-in=` names (`timeouts.ts` `platformGuards`, which `guardProblems` holds
 * to that job): placed within the guard (the report's `location`, which `project()` has every
 * project give) and named below its titles, a guard no other test or suite could share
 * titles with.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { exitDrained } from "../sandbox/runner/core/exit.ts";
import { REPO } from "./paths.ts";
import { type Place, platformGuards } from "./timeouts.ts";
import { type Data, workflow } from "./workflows.ts";

/** The jobs whose legs upload a Vitest report, each by its artifacts' prefix and its class. */
export const REPORTING = Object.freeze({
  "platform-tests": { prefix: "tests-report-", large: false },
  "platform-sizes": { prefix: "sizes-report-", large: true },
});

/** The test files another runner runs, each with the job that runs it (`legs.test.ts`). */
export const ELSEWHERE: Readonly<Record<string, string>> = Object.freeze({
  "platform/doors/test/follow.test.mjs": "platform-app",
});

/** One leg's report: the leg's artifact, its class, and Vitest's JSON report. */
export interface Report {
  readonly leg: string;
  readonly large: boolean;
  readonly json: Data;
}

/**
 * The reports in `dir`, one a leg of `jobs`' reporting jobs, each its artifact's folder
 * holding `report.json`; and each way they fall short: a leg with no report or one that does
 * not parse, and a folder no leg names.
 */
export function readReports(dir: string, jobs: Data): { reports: Report[]; found: string[] } {
  const found: string[] = [];
  const reports: Report[] = [];
  const legs = new Map<string, boolean>();
  for (const [job, { prefix, large }] of Object.entries(REPORTING)) {
    const include: Data[] = jobs[job]?.strategy?.matrix?.include ?? [];
    if (include.length === 0) {
      found.push(`${job} lists no leg`);
    }
    include.forEach((_, index) => legs.set(`${prefix}${index}`, large));
  }
  const present = existsSync(dir) ? readdirSync(dir) : [];
  for (const name of present) {
    if (!legs.has(name)) {
      found.push(`${name} is a report from no leg the matrices list`);
    }
  }
  for (const [leg, large] of legs) {
    const file = join(dir, leg, "report.json");
    if (!existsSync(file)) {
      found.push(`${leg} has no report (${file})`);
      continue;
    }
    try {
      const json = JSON.parse(readFileSync(file, "utf8"));
      if (!Array.isArray(json?.testResults)) {
        throw new Error("no testResults");
      }
      reports.push({ leg, large, json });
    } catch (error) {
      found.push(`${leg}'s report does not parse as Vitest's: ${error}`);
    }
  }
  return { reports, found };
}

/** A report's path for a test file, from the repository root (`platform/...`). */
function fromRepo(name: string): string {
  const path = String(name).split("\\").join("/");
  const at = path.indexOf("/platform/");
  return at === -1 ? path : path.slice(at + 1);
}

/** A guard whose tests run in another job: its titles, and where it is in its file. */
export interface Held {
  readonly titles: readonly string[];
  readonly from: Place;
  readonly to: Place;
}

/** Whether `at` is from `from` to `to`, each a line and a column. */
const within = (at: Place, from: Place, to: Place): boolean =>
  (at[0] > from[0] || (at[0] === from[0] && at[1] >= from[1]))
  && (at[0] < to[0] || (at[0] === to[0] && at[1] <= to[1]));

/**
 * Why `reports` do not show every test of `tracked` (paths from the repository root) run in
 * a leg of its class; `exempt(file)` gives the `runs-in=` guards in a file.
 */
export function ranProblems(reports: readonly Report[], tracked: readonly string[],
                            exempt: (file: string) => readonly Held[]): string[] {
  const found: string[] = [];
  const files = new Set<string>();
  const tests = new Map<string,
    { file: string; titles: string[]; at: Place | null; ran: boolean }>();
  for (const { large, json } of reports) {
    for (const result of json.testResults as Data[]) {
      const file = fromRepo(result.name);
      files.add(file);
      const seen = new Map<string, number>();
      for (const test of (result.assertionResults ?? []) as Data[]) {
        const titles = [...(test.ancestorTitles ?? []), test.title].map(String);
        const name = JSON.stringify([file, ...titles]);
        const index = seen.get(name) ?? 0;
        seen.set(name, index + 1);
        const key = `${name}#${index}`;
        const entry = tests.get(key) ?? { file, titles, at: null, ran: false };
        const { line, column } = test.location ?? {};
        entry.at ??= Number.isInteger(line) && Number.isInteger(column) ? [line, column] : null;
        entry.ran ||= test.status === "passed"
          && (test.tags ?? []).includes("large") === large;
        tests.set(key, entry);
      }
    }
  }
  const all = new Set(tracked);
  for (const file of tracked) {
    if (!files.has(file)) {
      found.push(`${file} is in no leg's report`);
    }
  }
  for (const file of files) {
    if (!all.has(file)) {
      found.push(`${file} is in a report, but is no tracked test file`);
    }
  }
  const guards = new Map<string, readonly Held[]>();
  /**
   * Whether a guard in `file` that runs in another job holds the test placed at `at` and
   * named `titles`: placed within it (so not a test of a suite beside it) and named below it
   * (so not one a function made within it registered elsewhere).
   */
  const held = (file: string, titles: string[], at: Place | null): boolean => {
    if (!guards.has(file)) {
      guards.set(file, exempt(file));
    }
    return at !== null && guards.get(file)!.some((guard) => within(at, guard.from, guard.to)
      && guard.titles.every((title, i) => titles[i] === title));
  };
  for (const { file, titles, at, ran } of tests.values()) {
    if (!ran && !held(file, titles, at)) {
      found.push(`${file}: "${titles.join(" > ")}" passed in no leg of its class`);
    }
  }
  return found;
}

/** Every tracked platform test file Vitest runs, from the repository root. */
export function trackedTests(): string[] {
  return execFileSync("git", ["-C", REPO, "ls-files", "--", "platform/*.test.ts"],
                      { encoding: "utf8" }).split("\n").filter(Boolean);
}

/**
 * Each guard in `source` (test file `file`) that runs its tests in another job (`runs-in=`),
 * with titles a report names its tests by and no other test or suite could share
 * (`guardProblems` refuses one).
 */
export function heldBy(source: string, file: string): Held[] {
  return platformGuards(source, file)
    .filter((guard) => guard.runsIn !== null && guard.titles !== null && guard.shares === null)
    .map((guard) => ({ titles: guard.titles!, ...guard.span }));
}

/** `heldBy` of tracked test file `file`, from the repository root. */
export const runsIn = (file: string): Held[] =>
  heldBy(readFileSync(join(REPO, file), "utf8"), file);

if (import.meta.main) {
  const [dir] = process.argv.slice(2);
  if (dir === undefined) {
    console.error("usage: node ci/coverage.ts <the run's reports, a folder an artifact>");
    exitDrained(2);
  } else {
    const { reports, found } = readReports(dir, workflow("tests.yml").jobs);
    const tracked = trackedTests();
    found.push(...ranProblems(reports, tracked, runsIn));
    for (const problem of found) {
      console.error(`::error::${problem}`);
    }
    console.log(`${reports.length} reports, ${tracked.length} test files: ` +
                `${found.length === 0 ? "every test ran" : `${found.length} problems`}`);
    exitDrained(found.length === 0 ? 0 : 1);
  }
}
