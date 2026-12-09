/**
 * One vitest project of a workspace, made from one key, `<workspace>/<name>`: its name, the
 * folder its tests are in (`PROJECTS`), its size class's budget and the setup file that
 * holds each test to it (`medium()`), and the large tag. Static projects (every one but
 * `workerd`) run in Node. What a project adds of its own (its pool's plugin, setup files after
 * the class check, a global setup) is `extra`, and nothing else is: a project runs every file
 * its folder holds, so a leg's tests are its `include` (`configProblems`). Each refuses an
 * install that is not the lockfile's first (`deps.ts`).
 */
import { isDeepStrictEqual } from "node:util";

import type { TestProjectInlineConfiguration, ViteUserConfig } from "vitest/config";

import { keyed } from "../contract/src/checks.ts";

import { CLASS_CHECK, LARGE, medium, type ProjectName, PROJECTS } from "./classes.ts";
import { installed } from "./deps.ts";

type Inline = TestProjectInlineConfiguration;
type Test = NonNullable<Inline["test"]>;
type Options = Record<string, unknown>;

export interface Extra {
  readonly plugins?: Inline["plugins"];
  readonly test?: Pick<Test, "setupFiles" | "globalSetup">;
}

/**
 * The one plugin a project may carry: the Workers pool's (`@cloudflare/vitest-plugin`). Any
 * other plugin's config hook could set an option that drops a file.
 */
const POOL_PLUGIN = "@cloudflare/vitest-plugin";

/** Why `extra` is not one `project()` takes whole, or null. */
function extraProblem(extra: Extra): string | null {
  const stray = [
    ...Object.keys(extra).filter((key) => key !== "plugins" && key !== "test"),
    ...Object.keys(extra.test ?? {}).filter((key) => key !== "setupFiles" && key !== "globalSetup")
      .map((key) => `test.${key}`),
  ];
  if (stray.length > 0) {
    return `a project adds only plugins, test.setupFiles and test.globalSetup, not ${stray}`;
  }
  const flat = (value: unknown): unknown[] =>
    (Array.isArray(value) ? value.flatMap(flat) : [value]);
  const foreign = flat(extra.plugins ?? [])
    .map((each) => (each as { name?: unknown } | null)?.name ?? String(each))
    .filter((name) => name !== POOL_PLUGIN);
  return foreign.length === 0 ? null
    : `a project's one plugin is ${POOL_PLUGIN}'s, not ${foreign.join(", ")}`;
}

export function project(workspace: string, name: ProjectName, extra: Extra = {}): Inline {
  installed();
  const problem = extraProblem(extra);
  if (problem !== null) {
    throw new Error(`${workspace}/${name}: ${problem}`);
  }
  const { test: own = {}, plugins } = extra;
  const options = medium(`${workspace}/${name}`);
  const setup = own.setupFiles === undefined ? [] : [own.setupFiles].flat();
  return {
    ...(plugins === undefined ? {} : { plugins }),
    test: {
      name,
      include: [`${PROJECTS[name]}/**/*.test.ts`],
      tags: [LARGE],
      ...(name === "workerd" ? {} : { environment: "node" }),
      ...(own.globalSetup === undefined ? {} : { globalSetup: own.globalSetup }),
      ...options,
      setupFiles: [CLASS_CHECK, ...setup.filter((file) => file !== CLASS_CHECK)],
    },
  };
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
    const setupFiles = [own["setupFiles"] ?? []].flat().filter((file) => file !== CLASS_CHECK);
    const extra = { ...(plugins === undefined ? {} : { plugins }),
                    test: { setupFiles, ...(own["globalSetup"] === undefined ? {}
                      : { globalSetup: own["globalSetup"] }) } } as Extra;
    let want: Options;
    try {
      want = project(workspace, name as ProjectName, extra).test as Options;
    } catch (error) {
      found.push(`${key}: ${(error as Error).message}`);
      continue;
    }
    for (const option of Object.keys(rest)) {
      found.push(`${key}: sets ${option}`);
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
 * A workspace's recorders' folder (`record.ts`): its `*.record.ts`, which no
 * project's `include` names, and the config that runs them, `record.config.ts`.
 */
export const RECORDS = "test/record";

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
