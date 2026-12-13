/**
 * One vitest project of a workspace, made from one key, `<workspace>/<name>`: its name, the
 * folder its tests are in (`PROJECTS`), its size class's budget and the setup file that
 * holds each test to it (`medium()`), and the large tag. Static projects (every one but
 * `workerd`) run in Node; a `workerd` project runs in the Workers pool, whose plugin this
 * makes from its Workers' options, checked (`pool()`) and built once, when it first runs.
 * What a project adds of its own (its pool's Workers, setup files after the class check, a
 * global setup) is `extra`, and nothing else is: a project runs every file its folder holds,
 * so a leg's tests are its `include` (`configProblems`). Each refuses an install that is not
 * the lockfile's first (`deps.ts`).
 */
import { isDeepStrictEqual } from "node:util";

import { cloudflareTest } from "@cloudflare/vitest-plugin";
import type { TestProjectInlineConfiguration, ViteUserConfig } from "vitest/config";

import { keyed } from "../contract/src/checks.ts";

import { CLASS_CHECK, LARGE, medium, type ProjectName, PROJECTS } from "./classes.ts";
import { installed } from "./deps.ts";
import { RECORDS } from "./record.ts";
import { once, pool } from "./workers.ts";

type Inline = TestProjectInlineConfiguration;
type Test = NonNullable<Inline["test"]>;
type Options = Record<string, unknown>;
type Own = Pick<Test, "setupFiles" | "globalSetup">;
/** The Workers pool's options: its Workers, their bindings and the Miniflare they run in. */
type PoolOptions = Exclude<Parameters<typeof cloudflareTest>[0], (...args: never[]) => unknown>;

export interface Extra {
  /** A `workerd` project's Workers, made when it first runs: the pool's options. */
  readonly pool?: () => Promise<PoolOptions>;
  readonly test?: Own;
}

/**
 * The pool plugins `project()` made. A project's plugin is one of these, never a config's own,
 * whose config hook could set any option, one that drops a file among them.
 */
const MADE = new WeakSet<object>();

/** Why `extra` is not one `project()` takes for project `name`, or null. */
function extraProblem(name: ProjectName, extra: Extra): string | null {
  const stray = [
    ...Object.keys(extra).filter((key) => key !== "pool" && key !== "test"),
    ...Object.keys(extra.test ?? {}).filter((key) => key !== "setupFiles" && key !== "globalSetup")
      .map((key) => `test.${key}`),
  ];
  if (stray.length > 0) {
    return `a project adds only pool, test.setupFiles and test.globalSetup, not ${stray}`;
  }
  return (name === "workerd") === (extra.pool !== undefined) ? null
    : "a workerd project, and it alone, runs in the Workers pool (its pool)";
}

/** A project's test options, from its key and its own setup. */
function options(workspace: string, name: ProjectName, own: Own): Test {
  const setup = own.setupFiles === undefined ? [] : [own.setupFiles].flat();
  return {
    name,
    include: [`${PROJECTS[name]}/**/*.test.ts`],
    tags: [LARGE],
    // Each test's place in its file, in its report: `ci/coverage.ts` exempts a `runs-in=`
    // guard's tests by it.
    includeTaskLocation: true,
    ...(name === "workerd" ? {} : { environment: "node" }),
    ...(own.globalSetup === undefined ? {} : { globalSetup: own.globalSetup }),
    ...medium(`${workspace}/${name}`),
    setupFiles: [CLASS_CHECK, ...setup.filter((file) => file !== CLASS_CHECK)],
  };
}

/** Linux's memory-backed folder (tmpfs), which every Linux host mounts. */
export const MEMORY = "/dev/shm";

/**
 * Puts this Vitest process's temp folder in memory, on Linux, as its config makes its
 * projects, before any pool or test worker starts, so each inherits it. A Workers pool's
 * miniflare keeps every Durable Object, KV namespace, R2 bucket and cache as SQLite files in a
 * folder it makes under `os.tmpdir()`, and takes no other (the pool sets its persist options);
 * the tests make their own temp folders there too. On a runner's disk they are as slow as its
 * busiest neighbour, which the calibration (`classes.ts`, CPU alone) never reads
 * (`untangle-2026-11/ci-runner-drift.md`). macOS and Windows mount no memory folder by default,
 * and keep theirs.
 */
function inMemory(): void {
  if (process.platform === "linux") {
    process.env["TMPDIR"] = MEMORY;
  }
}

export function project(workspace: string, name: ProjectName, extra: Extra = {}): Inline {
  installed();
  inMemory();
  const problem = extraProblem(name, extra);
  if (problem !== null) {
    throw new Error(`${workspace}/${name}: ${problem}`);
  }
  const workers = extra.pool;
  const test = options(workspace, name, extra.test ?? {});
  if (workers === undefined) {
    return { test };
  }
  const plugin = cloudflareTest(once(async () => pool(await workers())));
  MADE.add(plugin);
  return { plugins: [plugin], test };
}

/**
 * Each way a workspace's loaded config is other than its projects, each exactly what
 * `project()` makes from its key and its own extras: so no option (an `exclude`, a
 * `passWithNoTests`, a name pattern, a `root` or `dir`, a plugin's config) drops a file or a
 * case from the leg that runs it, and a project's `include` is every file it runs.
 */
export function configProblems(workspace: string, config: ViteUserConfig): string[] {
  const found: string[] = [];
  if (!keyed(config, ["test"]) || !keyed(config.test, ["projects"])) {
    found.push(`${workspace}: its config holds more than test.projects: ` +
               [...Object.keys(config ?? {}), ...Object.keys(config?.test ?? {})].join(", "));
  }
  const projects: unknown[] = config?.test?.projects ?? [];
  if (projects.length === 0) {
    found.push(`${workspace}: no project`);
  }
  const names = new Set<string>();
  for (const each of projects) {
    const { plugins, test, ...rest } = (typeof each === "object" ? each : {}) as Options;
    const own = (test ?? {}) as Options;
    const name = own["name"];
    if (typeof name !== "string" || !Object.hasOwn(PROJECTS, name)) {
      found.push(`${workspace}: a project not made by project(): ${JSON.stringify(name ?? each)}`);
      continue;
    }
    const key = `${workspace}/${name}`;
    if (names.has(name)) {
      found.push(`${key}: twice`);
    }
    names.add(name);
    const made = Array.isArray(plugins) && plugins.length === 1
      && typeof plugins[0] === "object" && plugins[0] !== null && MADE.has(plugins[0]);
    if (name === "workerd" ? !made : plugins !== undefined) {
      found.push(`${key}: its plugins are not the one project() makes for its pool`);
    }
    for (const option of Object.keys(rest)) {
      found.push(`${key}: sets ${option}`);
    }
    const setupFiles = ([own["setupFiles"] ?? []].flat() as string[])
      .filter((file) => file !== CLASS_CHECK);
    const globalSetup = own["globalSetup"] as Own["globalSetup"];
    const setup: Own = globalSetup === undefined ? { setupFiles } : { setupFiles, globalSetup };
    let want: Options;
    try {
      want = options(workspace, name as ProjectName, setup) as Options;
    } catch (error) {
      found.push(`${key}: ${(error as Error).message}`);
      continue;
    }
    for (const option of new Set([...Object.keys(own), ...Object.keys(want)])) {
      if (!isDeepStrictEqual(own[option], want[option])) {
        found.push(`${key}: test.${option} is not project()'s`);
      }
    }
  }
  return found;
}

/**
 * The config that runs a workspace's recorders: its own config's workerd project, its pool,
 * class and setup files as they are, running its recorders (`RECORDS`) instead of its tests.
 */
export function recording(config: ViteUserConfig): ViteUserConfig {
  const workerd = config.test?.projects?.find((each): each is Inline =>
    typeof each === "object" && "test" in each && each.test?.name === "workerd");
  if (workerd === undefined) {
    throw new Error("a workspace's recorders run on its workerd project, and it has none");
  }
  const include = [`${RECORDS}/*.record.ts`];
  return { test: { projects: [{ ...workerd, test: { ...workerd.test, include } }] } };
}
