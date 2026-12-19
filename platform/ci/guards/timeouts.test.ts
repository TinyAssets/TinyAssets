/**
 * No test sets its own timeout: each project's budget is its size class's (`ci/classes.ts`).
 *
 * A hand number beside a test was measured once, under one machine's load, and it hides a
 * hang for as long as it says. 132 of them stood here, 7 equal to the leg's whole limit, so
 * they could never fire before the job was killed. A test that needs more than its project's
 * medium budget is a large test: `{ tags: ["large"] }`, run by the sizes leg.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, inject, it, vi } from "vitest";
import type { ViteUserConfig } from "vitest/config";

import { classProblem } from "../class-rule";
import { BUDGETS, budget, calibrate, CLASS_CHECK, derived, LARGE, limit, medium, type ProjectName,
         PROJECTS, reading, RUNNER, SMALL_MS, speedOf } from "../classes";
import { configProblems, type Extra, project, RESOLVE_ONCE } from "../project";
import { largeTests, timeoutLiterals, timerWaits } from "../timeouts";
import { PLATFORM, REPO } from "../paths";
import { json } from "../workflows";

function tracked(...globs: string[]): string[] {
  return execFileSync("git", ["-C", REPO, "ls-files", ...globs], { encoding: "utf8" })
    .split("\n").filter(Boolean);
}

// A config is read as vitest reads it: its default export, loaded. Each one builds its
// auxiliary Workers only when its project runs (`ci/workers.ts`'s `once`).
type Options = Record<string, unknown>;
type Project = { test: Options & { name: string } } & Options;

/** Every workspace's vitest config, loaded, and its projects. */
async function configs(): Promise<{ ws: string; config: ViteUserConfig; projects: Project[] }[]> {
  return Promise.all((json("package.json").workspaces as string[]).map(async (ws) => {
    const config = (await import(join(PLATFORM, ws, "vitest.config.ts"))).default as
      ViteUserConfig;
    return { ws, config, projects: (config.test?.projects ?? []) as Project[] };
  }));
}

/** A config of `projects` alone, as a workspace's holds them. */
const of = (...projects: unknown[]) => ({ test: { projects } }) as ViteUserConfig;

describe("test timeouts", () => {
  it("no platform test sets one", () => {
    const found = tracked("platform/*.test.ts").flatMap((file) =>
      timeoutLiterals(readFileSync(join(REPO, file), "utf8"), file)
        .map((hit) => `${file}:${hit.line}: ${hit.text}`));
    expect(found).toEqual([]);
  });

  it("finds each form of one", () => {
    const hits = (source: string) => timeoutLiterals(source).map((hit) => hit.text);
    expect(hits('it("a", async () => {}, 60_000);')).toEqual(["60_000"]);
    expect(hits('test("a", () => {}, LONG);')).toEqual(["LONG"]);
    expect(hits('it("a", { timeout: 5 }, () => {});')).toEqual(["timeout: 5"]);
    expect(hits('describe("s", { timeout: 9 }, () => {});')).toEqual(["timeout: 9"]);
    expect(hits("beforeAll(async () => {}, 30_000);")).toEqual(["30_000"]);
    expect(hits('it.each([1])("a %s", (n) => {}, 5);')).toEqual(["5"]);
    expect(hits('it.concurrent("a", function () {}, 7);')).toEqual(["7"]);
    expect(hits("vi.setConfig({ testTimeout: 1 });")).toEqual(["vi.setConfig({ testTimeout: 1 })"]);
    expect(hits('it("a", { tags: ["large"] }, () => {}); it("b", () => {});')).toEqual([]);
    // A hook by name, a quoted key, vitest's own namespace, an alias.
    expect(hits("beforeAll(setup, 60_000);")).toEqual(["60_000"]);
    expect(hits("vitest.beforeEach(setup, LONG);")).toEqual(["LONG"]);
    expect(hits('it("a", body, 60_000);')).toEqual(["60_000"]);
    expect(hits('it("a", { "timeout": 5 }, () => {});')).toEqual(['"timeout": 5']);
    expect(hits('vitest.it("a", () => {}, 5);')).toEqual(["5"]);
    expect(hits("const before = beforeAll;")).toEqual(["before = beforeAll"]);
    expect(hits("vitest.setConfig({ testTimeout: 1 });")).toHaveLength(1);
    expect(hits('expect(await f(1, () => 2, 3)).toBe(4);')).toEqual([]);
  });

  it("finds a large test", () => {
    expect(largeTests('it("a", { tags: ["large"] }, () => {});')).toEqual([1]);
    expect(largeTests('describe("s", { tags: "large" }, () => {});')).toEqual([1]);
    expect(largeTests('it("a", { tags: ["db"] }, () => {});')).toEqual([]);
  });
});

describe("test waits", () => {
  // The untangle skill's rule: a test waits on an event it caused or a record it reads, and
  // time that must pass is the fake clock's.
  it("no platform test waits on the host's clock", () => {
    const found = tracked("platform/*.test.ts", "platform/*.test.mjs", "platform/*.e2e.mjs",
                          "platform/*/test/*")
      .filter((file) => /\.(?:ts|mjs|js)$/.test(file))
      .flatMap((file) => timerWaits(readFileSync(join(REPO, file), "utf8"), file)
        .map((hit) => `${file}:${hit.line}: ${hit.text}`));
    expect(found).toEqual([]);
  });

  it("finds each form of one, outside a poll, a hop, a timer's callback and the fake clock",
     () => {
    const hits = (source: string) => timerWaits(source).map((hit) => hit.line);
    const sleep = "const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));\n";
    expect(hits("await new Promise((resolve) => setTimeout(resolve, 100));")).toEqual([1]);
    expect(hits("await new Promise((r) => setTimeout(() => r(), 50));")).toEqual([1]);
    expect(hits("await new Promise<void>((r) => { setTimeout(r, 50); });")).toEqual([1]);
    expect(hits(`${sleep}await sleep(20);`)).toEqual([2]);
    expect(hits("async function pause(ms) { return new Promise((r) => setTimeout(r, ms)); }\n" +
                "await pause(5);")).toEqual([2]);
    expect(hits("await scheduler.wait(100);")).toEqual([1]);
    expect(hits("Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);"))
      .toEqual([1]);
    // A loop that only counts, or only watches the clock, polls nothing.
    expect(hits(`${sleep}for (let i = 0; i < n; i++) {\n  await sleep(10);\n}`)).toEqual([3]);
    expect(hits(`${sleep}while (Date.now() < end) {\n  await sleep(10);\n}`)).toEqual([3]);
    // A poll of what the test caused or reads, by its condition or its exit.
    expect(hits(`${sleep}for (let i = 0; i < 100 && !ready(); i++) { await sleep(10); }`))
      .toEqual([]);
    expect(hits(`${sleep}for (;;) { if (ready()) { return; } await sleep(10); }`)).toEqual([]);
    expect(hits(`${sleep}while (!ready()) { await sleep(10); }`)).toEqual([]);
    expect(hits(`${sleep}do { await sleep(10); } while (pending.size > 0);`)).toEqual([]);
    // A hop of no length, a timer's own callback, and a promise handed on, not waited.
    expect(hits("await new Promise((r) => setTimeout(r, 0));")).toEqual([]);
    expect(hits("const tick = () => new Promise((r) => setTimeout(r, 0));\nawait tick();"))
      .toEqual([]);
    expect(hits("setTimeout(() => unlock(), 150);")).toEqual([]);
    expect(hits("return new Promise((r) => setTimeout(() => r(answer), 10_000));")).toEqual([]);
    // The fake clock: a test that installs it, or a suite whose hook does.
    expect(hits(`${sleep}it("a", async () => {\n  vi.useFakeTimers();\n  await sleep(20);\n});`))
      .toEqual([]);
    // Before it is installed, and once it is turned off, the clock is the host's.
    expect(hits(`${sleep}it("a", async () => {\n  await sleep(20);\n  vi.useFakeTimers();\n` +
                "  vi.useRealTimers();\n  await sleep(20);\n});")).toEqual([3, 6]);
    expect(hits(`${sleep}describe("s", () => {\n  beforeEach(() => {\n    vi.useFakeTimers();\n` +
                "  });\n  it(\"a\", async () => {\n    await sleep(20);\n  });\n});")).toEqual([]);
    expect(hits(`${sleep}describe("s", () => {\n  it("a", () => { vi.useFakeTimers(); });\n` +
                "  it(\"b\", async () => {\n    await sleep(20);\n  });\n});")).toEqual([5]);
  });
});

describe("size classes", () => {
  it("are derived from the measurement, never under the small class", () => {
    expect(limit(100, 4, 1)).toBe(SMALL_MS);
    expect(limit(3_650, 4, 1)).toBe(15_000);
    expect(LARGE.timeout).toBe(derived(BUDGETS.large));
    expect(() => budget("nowhere/workerd")).toThrow(/no measured budget/);
  });

  // #5635's owner leg ran on a runner about four to five times slower than usual: its
  // admission-caller guard took 10,370 ms against `owner/guards`' 10 s (2,461 ms measured).
  it("scale with a slow runner, so a test within its budget there passes", () => {
    const slow = speedOf(4 * BUDGETS.runner.calibration_ms, BUDGETS.runner);
    expect(10_370).toBeGreaterThan(limit(2_461, 4, 1));
    expect(10_370).toBeLessThan(limit(2_461, 4, slow));
  });

  // #6083's desktop leg ran on a runner whose `npm ci` took 2.7 times its usual: seven of its
  // runner tests, each under 1.25 s measured, timed out at the 5 s floor.
  it("scale the small class's floor with a slow runner as every other budget", () => {
    expect(limit(100, 4, 3)).toBe(3 * SMALL_MS);
    expect(limit(1_000, 4, 2.5)).toBe(13_000);
  });

  // Run 49072081448's `platform-sizes (owner 3/3)` ran on a runner whose `npm ci` took 3.5
  // times its usual, and its least round read 19.1 ms, the usual runners' median: a runner is
  // read by the share of it its rounds get, which its tests get too, not by its best moment.
  it("read a runner by its rounds' median, so a slow runner's spare moment reads it slow", () => {
    expect(reading([19, 80, 81, 19, 82])).toBe(80);
    expect(reading([20, 19, 21])).toBe(20);
  });

  it("calibrate by the median of its timed rounds, its warm-up untimed", () => {
    // Seven 1 ms rounds and eight 100 ms ones: the least reads 1, the median 100.
    const ticks = Array.from({ length: 15 },
                             (_, at) => [at * 1_000, at * 1_000 + (at < 7 ? 1 : 100)]).flat();
    const now = vi.spyOn(performance, "now").mockImplementation(() => ticks.shift()!);
    try {
      expect(calibrate()).toBe(100);
      expect(now).toHaveBeenCalledTimes(30);
    } finally {
      now.mockRestore();
    }
  });

  it("hold a usual or faster runner to the measured budget, so a test twice past it fails",
     () => {
    for (const calibration_ms of [BUDGETS.runner.calibration_ms,
                                  BUDGETS.runner.calibration_ms / 2]) {
      const speed = speedOf(calibration_ms, BUDGETS.runner);
      expect(limit(3_650, 4, speed)).toBe(15_000);
    }
  });

  it("set every project's budget from its class, and the large tag, in every config",
     async () => {
    expect(tracked("platform/*/vitest.config.ts").length)
      .toBe((json("package.json").workspaces as string[]).length);
    for (const { ws, config } of await configs()) {
      expect(configProblems(ws, config), ws).toEqual([]);
    }
  });

  it("are made from one key each, by project()", () => {
    const made = project("ci", "guards") as Project;
    expect(made.test).toEqual({ name: "guards", include: ["guards/**/*.test.ts"], tags: [LARGE],
                                includeTaskLocation: true, environment: "node",
                                ...medium("ci/guards") });
    expect(configProblems("ci", of(made))).toEqual([]);
    const own = project("owner", "workerd", { pool: async () => ({}),
                                                test: { setupFiles: ["./x.ts"] } }) as Project;
    expect(own.test["environment"]).toBeUndefined();
    // The Workers pool's own setup file follows the class check, before the project's.
    expect(own.test["setupFiles"]).toEqual([CLASS_CHECK, RESOLVE_ONCE, "./x.ts"]);
    expect(configProblems("owner", of(own))).toEqual([]);
    const bare = { ...own, test: { ...own.test, setupFiles: [CLASS_CHECK, "./x.ts"] } };
    expect(configProblems("owner", of(bare)))
      .toEqual(["owner/workerd: test.setupFiles is not project()'s"]);
    expect(() => project("nowhere", "guards")).toThrow(/no measured budget/);
  });

  it("see a project that is not its class's", () => {
    const made = project("ci", "guards") as Project;
    const changed = (test: Options) => ({ ...made, test: { ...made.test, ...test } }) as Project;
    for (const test of [{ testTimeout: 60_000 }, { hookTimeout: 1 }, { tags: [] },
                        { setupFiles: [] }, { include: ["test/**/*.test.ts"] },
                        { name: "unit" }, { strictTags: false }, { reporters: ["dot"] },
                        { includeTaskLocation: false }]) {
      expect(configProblems("ci", of(changed(test))), JSON.stringify(test)).not.toEqual([]);
    }
  });

  // Each a way a config could drop a file or a case from its leg, which must be one problem.
  const hide = { name: "hide", config: () => ({ test: { exclude: ["guards/legs.test.ts"] } }) };
  const forged = { ...hide, name: "@cloudflare/vitest-plugin" };
  const made = () => project("ci", "guards") as Project;
  const pooled = () => project("ci", "workerd", { pool: async () => ({}) }) as Project &
    { plugins?: unknown[] };
  const tested =(test: Options) => of({ ...made(), test: { ...made().test, ...test } });
  const hiding: Record<string, ViteUserConfig> = {
    "an exclude": tested({ exclude: ["guards/legs.test.ts"] }),
    "an include negation": tested({ include: ["guards/**/*.test.ts", "!guards/legs.test.ts"] }),
    "a project's passWithNoTests": tested({ passWithNoTests: true }),
    "a name pattern": tested({ testNamePattern: "^$" }),
    "allowOnly": tested({ allowOnly: true }),
    "bail": tested({ bail: 1 }),
    "typecheck alone": tested({ typecheck: { enabled: true, only: true } }),
    "a dir": tested({ dir: "test" }),
    "in-source tests": tested({ includeSource: ["src/**/*.ts"] }),
    "a project's root": of({ ...made(), root: "test" }),
    "extends": of({ ...made(), extends: "./other.config.ts" }),
    "a plugin's config": of({ ...made(), plugins: [hide] }),
    "a plugin forging the pool's name": of({ ...pooled(), plugins: [forged] }),
    "a plugin beside the pool's": of({ ...pooled(), plugins: [...pooled().plugins!, forged] }),
    "a workerd project with no pool": of({ ...pooled(), plugins: [] }),
    "a project from a path": of(made(), "./other.config.ts"),
    "a project twice": of(made(), made()),
    "no project": of(),
    "the config's passWithNoTests": { test: { passWithNoTests: true, projects: [made()] } },
    "the config's root": { root: "test", test: { projects: [made()] } },
  };
  for (const [mutation, config] of Object.entries(hiding)) {
    it(`see ${mutation}`, () => {
      expect(configProblems("ci", config)).toHaveLength(1);
    });
  }

  it("refuse, as a config loads, an extra that project() does not take", () => {
    const extras: Record<string, unknown> = {
      "a test option": { test: { exclude: ["guards/legs.test.ts"] } },
      "a root": { root: "test" },
      "a plugin": { plugins: [forged] },
      "a pool on a Node project": { pool: async () => ({}) },
    };
    for (const [what, extra] of Object.entries(extras)) {
      expect(() => project("ci", "guards", extra as Extra), what).toThrow(/^ci\/guards: a /);
    }
    expect(() => project("ci", "workerd")).toThrow(/^ci\/workerd: a workerd project/);
    expect(configProblems("ci", of(pooled(), made()))).toEqual([]);
  });
});

describe("the run-time check", () => {
  const want = { project: "ci/guards", medium: medium("ci/guards").testTimeout,
                 large: LARGE.timeout, runner: RUNNER };

  it("passes tests at their class's timeout", () => {
    expect(classProblem({ name: "a", timeout: want.medium, tags: [] }, want)).toBeNull();
    expect(classProblem({ name: "b", timeout: LARGE.timeout, tags: ["large"] }, want)).toBeNull();
  });

  it("refuses any other timeout, and a project that provides none", () => {
    expect(classProblem({ name: "a", timeout: 60_000, tags: [] }, want)).toMatch(/60000 ms/);
    expect(classProblem({ name: "b", timeout: want.medium, tags: ["large"] }, want))
      .toMatch(/large/);
    expect(classProblem({ name: "c", timeout: want.medium }, undefined)).toMatch(/provides no/);
  });

  it("records each test's runner calibration, which its report keeps", ({ task }) => {
    expect(task.meta.calibration_ms).toBe(inject("classTimeouts").runner.calibration_ms);
  });

  it("is every project's setup file, carried by medium()", async () => {
    expect(medium("ci/guards").setupFiles).toEqual([CLASS_CHECK]);
    expect(medium("ci/guards").provide.classTimeouts).toEqual(want);
    const owner = (await configs()).find(({ ws }) => ws === "owner")!.projects
      .find((each) => each.test.name === "workerd")!;
    // A project's own setup files are kept, after the class check.
    const setup = owner.test["setupFiles"] as string[];
    expect(setup[0]).toBe(CLASS_CHECK);
    expect(setup.slice(1).length).toBeGreaterThan(0);
    for (const { ws, projects } of await configs()) {
      for (const each of projects) {
        expect((each.test["setupFiles"] as string[])[0], `${ws}/${each.test.name}`)
          .toBe(CLASS_CHECK);
      }
    }
  });
});
