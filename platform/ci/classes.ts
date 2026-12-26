/**
 * Test size classes, and each project's one time budget (Google's and Bazel's test sizes).
 *
 * A test's timeout is its class's, never a number beside the test
 * (`guards/timeouts.test.ts` refuses one):
 * - **medium** is every project's own class: its `testTimeout` (and `hookTimeout`, never under
 *   Vitest's own 10 s on the budgets' runners, since a report measures no `beforeAll`) is
 *   the factor times the slowest test that project's measurement (`budgets.json`) found, never
 *   under Vitest's own 5 s (the small class: pure logic, one process), times the runner's
 *   speed, rounded up to the second. A test slow enough to need more is a large test.
 * - **large** is a tag (`{ tags: ["large"] }`): production sizes, real-size data, and
 *   anything slower than its project's medium budget. Its timeout is the factor times the
 *   slowest large test measured. The workspace legs run `--tags-filter='!large'`; the
 *   `sizes` leg runs `--tags-filter=large`, sharded (`.github/workflows/tests.yml`).
 *
 * Every project's tests are held to this at run time by a setup file (`class-check.ts`), so
 * no CLI flag can drop the check; a measuring run with `--reporter=json` keeps it.
 *
 * The budgets are derived, never chosen: `node ci/budgets.mjs` recomputes `budgets.json` from
 * whole runs' sets of Vitest JSON reports, and the factor (`budgets.json`) covers a usual
 * runner's own variance with a fifth to spare (`untangle-2026-11/budgets-remeasure.md`), so a
 * budget is as tight as it can be without flaking. They are measured on CI's usual runners, and a
 * runner whose CPU is slower than those has every budget scaled by how much slower it reads as
 * the config loads (`RUNNER`; `docs/decisions/untangle-2026-11/budgets-variance.md`). Two things
 * are not scaled: a runner whose disk is slow, which the calibration (CPU alone) reads as
 * usual, so the tests' storage and temp files are kept off the disk instead (`temp.ts`
 * `tempFolder`); and a CPU slowdown that starts after the config loads, seen in no run read
 * (`untangle-2026-11/ci-runner-drift.md`).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ClassTimeouts, Runner } from "./class-rule.ts";

/** One measurement: the slowest test found, and where and when it was measured. */
export interface Slowest {
  readonly slowest_ms: number;
  readonly test: string;
  readonly measured: string;
}

/**
 * The calibration (`reading`) on the runners the budgets were measured on, and where and when
 * each set of reports it read was measured.
 */
export interface Reference {
  readonly calibration_ms: number;
  readonly measured: readonly string[];
}

export interface Budgets {
  readonly factor: number;
  readonly runner: Reference;
  readonly medium: Readonly<Record<string, Slowest>>;
  readonly large: Slowest;
}

/**
 * Each project a workspace may hold, by its name, and the folder its tests are in: a
 * project's budget is `<workspace>/<name>` (`project.ts` makes every project from it, and
 * `budgets.mjs` reads a test's project from its folder).
 */
export const PROJECTS = Object.freeze({ workerd: "test", guards: "guards", runner: "runner" });
export type ProjectName = keyof typeof PROJECTS;

/** Vitest's default timeout: the small class's, and every budget's floor. */
export const SMALL_MS = 5_000;

export const BUDGETS: Budgets = JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "budgets.json"), "utf8")) as Budgets;

/**
 * What a runner's rounds read: their median, the time a test's work takes on it as it is
 * shared, never their least, which is its best moment. A slow runner's least round reads as a
 * usual one's (19.1 ms on a runner whose `npm ci` took 3.5 times its usual, the usual median
 * being about 19.5), since a spare moment of a core now and then finishes one round at full
 * speed while the tests get the share the runner has (`untangle-2026-11/ci-timeouts.md`).
 */
export function reading(rounds: readonly number[]): number {
  const sorted = [...rounds].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * A fixed workload of the kind the tests do (V8's strings, maps, sorts and JSON), in fifteen
 * rounds after one warm-up, about half a second on CI, read by `reading`: the runner's CPU as
 * the config loads, and no I/O.
 */
export function calibrate(): number {
  const round = (): number => {
    const words = new Map<string, number>();
    let text = "";
    for (let i = 0; i < 120_000; i++) {
      const word = `w${((i * 7_919) % 10_007).toString(36)}`;
      words.set(word, (words.get(word) ?? 0) + 1);
      text += `${word} `;
    }
    const rows = [...words].map(([word, n]) => ({ word, n, key: [...word].reverse().join("") }));
    rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.n - b.n));
    return (JSON.parse(JSON.stringify(rows)) as unknown[]).length + text.length;
  };
  round();
  const rounds: number[] = [];
  for (let at = 0; at < 15; at++) {
    const start = performance.now();
    round();
    rounds.push(performance.now() - start);
  }
  return reading(rounds);
}

/**
 * How many times slower a runner whose calibration took `calibration_ms` is than the runners
 * the budgets were measured on, and never under 1: a faster host keeps the measured budgets,
 * so a test that passes on CI's usual runner passes on any faster one.
 */
export function speedOf(calibration_ms: number, reference: Reference): number {
  return Math.max(1, calibration_ms / reference.calibration_ms);
}

/** This runner: its calibration, measured once as this module loads, and its speed. */
export const RUNNER: Runner = (() => {
  const calibration_ms = calibrate();
  return { calibration_ms, speed: speedOf(calibration_ms, BUDGETS.runner) };
})();

/**
 * A budget: `factor` times the slowest measured, at least `SMALL_MS`, times the runner's
 * `speed`, up to the second.
 */
export function limit(slowest_ms: number, factor: number, speed: number): number {
  return Math.ceil((Math.max(SMALL_MS, factor * slowest_ms) * speed) / 1000) * 1000;
}

/** A measurement's budget on this runner. */
export function derived(slowest: Slowest): number {
  return limit(slowest.slowest_ms, BUDGETS.factor, RUNNER.speed);
}

/**
 * A project's medium budget, by its `<workspace>/<project>` name. A project with no
 * measurement fails here, at config load, rather than running under a guessed number.
 */
export function budget(project: string): number {
  const slowest = BUDGETS.medium[project];
  if (slowest === undefined) {
    throw new Error(`no measured budget for ${project}: run node ci/budgets.mjs`);
  }
  return derived(slowest);
}

/**
 * Vitest's default hook timeout: a hook's floor on the budgets' runners, since a report
 * measures no `beforeAll` (a test's duration includes its `beforeEach`).
 */
const HOOK_FLOOR_MS = 10_000;

/** The setup file that holds each test to its class at run time (`class-check.ts`). */
export const CLASS_CHECK = join(dirname(fileURLToPath(import.meta.url)), "class-check.ts");

/**
 * A project's test options for its class: its budget for its tests and its hooks, the
 * figures its tests are held to at run time and the runner they were scaled for, and the
 * setup file that holds them. A project with setup files of its own lists `CLASS_CHECK`
 * first among them.
 */
export function medium(project: string): {
  testTimeout: number; hookTimeout: number; setupFiles: string[];
  provide: { classTimeouts: ClassTimeouts };
} {
  const ms = budget(project);
  return { testTimeout: ms, hookTimeout: Math.max(ms, Math.ceil(HOOK_FLOOR_MS * RUNNER.speed)),
           setupFiles: [CLASS_CHECK],
           provide: { classTimeouts: { project, medium: ms, large: derived(BUDGETS.large),
                                       runner: RUNNER } } };
}

/** The large tag, carried by every project (`project.ts`; `strictTags` stays on). */
export const LARGE = Object.freeze({
  name: "large",
  description: "production sizes and anything slower than its project's medium budget; " +
    "the sizes leg runs these",
  timeout: derived(BUDGETS.large),
});
