/**
 * The platform's CI legs, held where they survive the cutover.
 *
 * `platform-tests` runs every workspace's Vitest tests as parallel legs, `platform-checks`
 * the legs that are not Vitest runs (the typecheck, the owner's and the gateway's memory
 * legs), and `platform-sizes` the large tests, sharded (`ci/classes.ts`). A matrix job's
 * result is every leg's, and `required-tests` (the protected context) fails unless all three,
 * the owner app's browser job, the recorders' shards (`platform-recorders`, `ci/record.ts`)
 * and the `process` leg succeeded. Those six are the gate's lasting shape: the old stack's
 * Python jobs beside them leave at the cutover, and this guard does not read them. `process`
 * runs the process's own tests, `scripts/tests` alone, with plain pytest on the runner and
 * nothing of the old stack installed. Whether every Vitest test ran is read from what ran:
 * `required-tests` checks this run's leg reports against every tracked test file
 * (`ci/coverage.ts`), and this guard holds that step to the gate (`ranGateProblems`) and
 * names the job of each test file Vitest does not run (`elsewhereProblems`). Held here too:
 * every workspace `platform/package.json` lists has a leg for each `npm run` part of its
 * `test` script that is not a Vitest run (the memory legs, the desktop app), or for the
 * whole; every Vitest leg names its shard, `1/1` when whole, and every shard of a command
 * has its leg; the typecheck has its leg; every Vitest leg uploads its report (the input of
 * `ci/budgets.mjs` and `ci/coverage.ts`) and no other leg takes the reporters; no leg is
 * excluded, conditional or allowed to fail; and each leg runs exactly its command. A test
 * that runs on one platform only is run, on that platform's runner, by the job its
 * `runs-in=` names (`guardProblems`).
 *
 * Nothing may change how a command runs: the jobs and their steps carry only the keys listed
 * below, no `shell` (`shell: true {0}` makes every leg a no-op that succeeds), no `env`
 * (`npm_config_script_shell` does the same through npm), no `working-directory` of a step's
 * own; `defaults.run` is exactly the platform folder.
 *
 * A leg's `timeout-minutes` is a watchdog derived from its measured time, recorded beside it
 * in `tests.yml`. No figure is pinned here: a time limit is never a design input.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { describe, expect, it, vi } from "vitest";

import { keyed } from "../../contract/src/checks";
import { ELSEWHERE, REPORTING } from "../coverage";
import { packagesOf } from "../kit/imports";
import {
  DEADLINE_MINUTES, dealt, declared, installs, type Outcome, problems as recordProblems,
  ran as recordRan, compare as recordCompare, RECORDED, shardOf, type Stopped, TAIL_LINES,
  WATCHDOG_MINUTES,
} from "../record";
import { type PlatformGuard, platformGuards } from "../timeouts";
import { PLATFORM, REPO } from "../paths";
import { type Data, json, workflow, workflowNames } from "../workflows";

const SETUP = [
  // Full history, no file contents until read: the migration lock's guard reads its base.
  { uses: "actions/checkout@v4", with: { "fetch-depth": 0, filter: "blob:none" } },
  // The platform's exact Node, which a Node job the platform ships names its image by.
  { uses: "actions/setup-node@v4",
    with: { "node-version-file": "platform/.node-version", cache: "npm",
            "cache-dependency-path": "platform/package-lock.json" } },
  { run: "npm ci" },
];
const COMMAND = "${{ matrix.command }}";
/** A Vitest leg's reporters: Vitest's two on a GitHub runner, and its JSON report. */
const REPORTERS = "--reporter=default --reporter=github-actions --reporter=json " +
  "--outputFile.json=${{ runner.temp }}/report.json";
/**
 * The upload of a Vitest leg's JSON report, the input `ci/budgets.mjs` and `ci/coverage.ts`
 * read, named by `job`'s prefix there and the leg's place in its matrix.
 */
function upload(job: keyof typeof REPORTING): Data {
  return { uses: "actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02",
           with: { name: REPORTING[job].prefix + "${{ strategy.job-index }}",
                   path: "${{ runner.temp }}/report.json", "if-no-files-found": "error",
                   overwrite: true } };
}
/**
 * Each leg job's steps. The Vitest legs also upload their JSON report, once their tests have
 * passed. A Vitest leg's command ends in its shard, after its own `--`, so the step's
 * reporter flags reach Vitest too.
 */
const STEPS: Record<string, Data[]> = {
  "platform-tests": [...SETUP, { run: COMMAND + " " + REPORTERS }, upload("platform-tests")],
  "platform-checks": [...SETUP, { run: COMMAND }],
  "platform-sizes": [...SETUP, { run: COMMAND + " " + REPORTERS }, upload("platform-sizes")],
};
/** The jobs whose legs run, between them, every workspace's tests and the typecheck. */
const LEG_JOBS = ["platform-tests", "platform-checks"];
const JOB_KEYS = ["defaults", "name", "runs-on", "steps", "strategy", "timeout-minutes"];
/** A job's `defaults`: the platform folder, and no shell of its own. */
const DEFAULTS = { run: { "working-directory": "platform" } };
/**
 * The steps a `runs-in=` job takes before its one proving step, whole: a checkout that keeps
 * no credential, Node 22 with the platform's npm cache, and an install that runs no package's
 * script. A step that is not one of these could rewrite what the proving step runs.
 */
const GUARD_SETUP = [
  { uses: "actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09",
    with: { "persist-credentials": false } },
  { uses: "actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444",
    with: { "node-version": "22", cache: "npm",
            "cache-dependency-path": "platform/package-lock.json" } },
  { run: "npm ci --ignore-scripts --no-audit --no-fund" },
];
/** A `runs-in=` job's keys: a leg job's, but no `strategy`, whose matrix could run it never. */
const GUARD_JOB_KEYS = JOB_KEYS.filter((key) => key !== "strategy");
/**
 * A `runs-in=` job's workflow's own keys. No `env` or `defaults` but `DEFAULTS`, which reach
 * every step. Its other jobs cannot reach this one: each runs on its own runner, its `env`
 * and `$GITHUB_ENV` its own, and this job has no `needs` to read their outputs.
 */
const GUARD_WORKFLOW_KEYS = ["concurrency", "defaults", "jobs", "name", "on", "permissions"];

function tests(): Data {
  return workflow("tests.yml");
}

/** Each way a leg job could run something other than its legs' commands, whole. */
export function legJobProblems(job: Data, name: string): string[] {
  const found: string[] = [];
  if (!keyed(job, JOB_KEYS)) {
    found.push(`${name} carries keys that may change its legs: ` +
               Object.keys(job ?? {}).sort().join(", "));
  }
  if (job?.name !== name) {
    found.push(`${name} is named ${job?.name}`);
  }
  if (job?.["runs-on"] !== "ubuntu-latest") {
    found.push(`${name} runs on ${job?.["runs-on"]}`);
  }
  if (!Number.isInteger(job?.["timeout-minutes"]) || job["timeout-minutes"] < 1) {
    found.push(`${name} has no watchdog timeout-minutes`);
  }
  if (JSON.stringify(job?.defaults) !== JSON.stringify(DEFAULTS)) {
    found.push(`${name}'s defaults.run must be the platform folder alone (no shell)`);
  }
  const strategy = job?.strategy ?? {};
  if (!keyed(strategy, [], ["fail-fast", "matrix"])) {
    found.push(`${name}'s strategy carries ${Object.keys(strategy).join(", ")}`);
  }
  if (!keyed(strategy.matrix, ["include"])) {
    found.push(`${name}'s legs are listed whole in include: no axes, no exclude to drop one`);
  }
  const legs: Data[] = strategy.matrix?.include ?? [];
  if (!legs.every((leg) => keyed(leg, ["leg", "command"]))) {
    found.push(`${name}'s legs carry keys other than leg and command`);
  }
  if (new Set(legs.map((leg) => leg.leg)).size !== legs.length) {
    found.push(`${name} names a leg twice`);
  }
  if (new Set(legs.map((leg) => leg.command)).size !== legs.length) {
    found.push(`two of ${name}'s legs run the same command`);
  }
  if (JSON.stringify(job?.steps) !== JSON.stringify(STEPS[name])) {
    found.push(`${name}'s steps are checkout, setup-node, npm ci and the leg's command, ` +
               "each alone, and for the sizes the report's upload");
  }
  return found;
}

function commands(...jobs: Data[]): Set<string> {
  return new Set(jobs.flatMap((job) => (job?.strategy?.matrix?.include ?? [])
    .map((leg: Data) => leg.command)));
}

/**
 * The commands a Vitest job's legs run, each whole across its shards, and each way the legs
 * fall short of that: a leg that names no shard, legs that disagree on a command's shard
 * count, and a shard no leg runs.
 */
export function sharded(job: Data): { whole: Set<string>; found: string[] } {
  const found: string[] = [];
  const shards = new Map<string, { n: number; seen: Set<number> }>();
  for (const command of commands(job)) {
    const match = /^(npm run [\w:-]+ -w [\w-]+) -- --shard=(\d+)\/(\d+)$/.exec(command);
    if (match === null) {
      found.push(`a ${job?.name} leg names no shard (1/1 when whole): ${command}`);
      continue;
    }
    const [, whole, i, n] = match;
    const entry = shards.get(whole!) ?? { n: Number(n), seen: new Set<number>() };
    if (entry.n !== Number(n)) {
      found.push(`${whole}'s legs disagree on their shard count`);
    }
    entry.seen.add(Number(i));
    shards.set(whole!, entry);
  }
  for (const [whole, { n, seen }] of shards) {
    for (let i = 1; i <= n; i++) {
      if (!seen.has(i)) {
        found.push(`${whole}'s shard ${i}/${n} has no leg`);
      }
    }
  }
  return { whole: new Set(shards.keys()), found };
}

/**
 * Workspaces whose `test` script no leg of `jobs`' leg jobs runs, whole or each `npm run` part
 * of it, or legs no workspace's tests are. Whether the Vitest legs ran every test is not read
 * here, from scripts and configs, but from the legs' reports (`ci/coverage.ts`).
 */
export function coverageProblems(jobs: Data): string[] {
  const tests = sharded(jobs["platform-tests"]);
  const found: string[] = [...tests.found];
  const manifest = json("package.json");
  const root = manifest.scripts;
  const have = new Set([...tests.whole, ...commands(jobs["platform-checks"])]);
  if (root.typecheck !== "tsc --noEmit" || !have.has("npm run typecheck")) {
    found.push("the typecheck has no leg");
  }
  if (root.test !== "npm run test --workspaces") {
    found.push("platform's test script is not every workspace's");
  }
  const covered = new Set(["npm run typecheck"]);
  for (const ws of manifest.workspaces as string[]) {
    const scripts = json(`${ws}/package.json`).scripts;
    if (have.has(`npm run test -w ${ws}`)) {
      covered.add(`npm run test -w ${ws}`);
      continue;
    }
    const parts = String(scripts.test).split("&&").map((part) => part.trim());
    if (!parts.every((part) => /^npm run [\w:-]+$/.test(part))) {
      found.push(`${ws}'s tests have no leg: its test script is not run by a leg, nor only ` +
                 `npm run parts each a leg could run: ${scripts.test}`);
      continue;
    }
    for (const part of parts) {
      const command = `${part} -w ${ws}`;
      if (!have.has(command)) {
        found.push(`${ws}'s ${part} has no leg`);
      }
      covered.add(command);
    }
  }
  for (const command of have) {
    if (!covered.has(command)) {
      found.push(`a leg runs what no workspace's tests are: ${command}`);
    }
  }
  return found;
}

/** The script an `npm run <script>[ -w <workspace>]` leg runs. */
function script(command: string): string {
  const match = /^npm run ([\w:-]+)(?: -w ([\w-]+))?$/.exec(command);
  const manifest = match?.[2] === undefined ? "package.json" : `${match[2]}/package.json`;
  return String(match === null ? "" : json(manifest).scripts[match[1]!]);
}

/**
 * Every Vitest leg (`vitestRun`'s form) is in `platform-tests`, which uploads its report, and
 * no other leg is there: a Vitest leg among the checks would measure nothing, and the
 * reporters break any other leg.
 */
export function reportProblems(jobs: Data): string[] {
  const found: string[] = [];
  for (const command of sharded(jobs["platform-tests"]).whole) {
    if (vitestRun(script(command)) === null) {
      found.push(`a platform-tests leg is not a Vitest run, so takes no reporter: ${command}`);
    }
  }
  for (const command of commands(jobs["platform-checks"])) {
    if (vitestRun(script(command)) !== null) {
      found.push(`a Vitest leg uploads no report from platform-checks: ${command}`);
    }
  }
  return found;
}

/**
 * Each sizes leg runs every shard of a workspace script of `vitestRun`'s form running the
 * large tests, nothing else. Whether they ran every large test is `ci/coverage.ts`'s.
 */
export function sizesProblems(job: Data): string[] {
  const { whole, found } = sharded(job);
  for (const command of whole) {
    if (vitestRun(script(command))?.tags !== "large") {
      found.push(`a sizes leg is not vitest run, its projects and --tags-filter=large: ${command}`);
    }
  }
  return found;
}

/** Where `required-tests` puts this run's leg reports. */
const REPORTS = "${{ runner.temp }}/reports";
/**
 * The gate's steps that decide whether every platform test ran, after its step that requires
 * the legs: the platform's Node, its install, this run's reports, and the check.
 */
const RAN: Data[] = [
  SETUP[1]!,
  { run: "npm ci", "working-directory": "platform" },
  { uses: "actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093",
    with: { pattern: "*-report-*", path: REPORTS } },
  { name: "Require every platform test to have run", "working-directory": "platform",
    run: `node ci/coverage.ts "${REPORTS}"` },
];

/**
 * Why `required-tests` does not decide, once the legs passed, that every platform test ran:
 * it must need each job whose reports `ci/coverage.ts` reads, and run `RAN` (each step
 * exactly, so with no `if` and no failure allowed) in a row after requiring the legs, so
 * only once they passed.
 */
export function ranGateProblems(jobs: Data): string[] {
  const gate = jobs["required-tests"] ?? {};
  const found: string[] = [];
  for (const job of Object.keys(REPORTING)) {
    if (!(gate.needs ?? []).includes(job)) {
      found.push(`required-tests does not need ${job}, whose reports it reads`);
    }
  }
  const steps: Data[] = gate.steps ?? [];
  const legs = steps.findIndex((step) => String(step.name).startsWith("Require the platform's"));
  const ran = steps.findIndex((_, at) => isDeepStrictEqual(steps.slice(at, at + RAN.length), RAN));
  if (legs === -1 || ran <= legs) {
    found.push("required-tests does not run ci/coverage.ts on this run's reports, each step " +
               "unconditional, after requiring the legs");
  }
  return found;
}

/** A file Vitest would take for a test by its name (its default `include`'s names). */
const TEST_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/;

/**
 * Each test file in `files` (paths from the repository root) that `ci/coverage.ts` does not
 * hold (it holds `*.test.ts`) and `ELSEWHERE` does not name with a job of `jobs` that runs a
 * workspace script naming it; and each file `ELSEWHERE` names that is not in `files`.
 */
export function elsewhereProblems(files: readonly string[], jobs: Data): string[] {
  const found: string[] = [];
  for (const file of files.filter((each) => TEST_NAME.test(each) && !each.endsWith(".test.ts"))) {
    const job = ELSEWHERE[file];
    const [, ws, path] = /^platform\/([\w-]+)\/(.+)$/.exec(file) ?? [];
    const runs = (jobs[job ?? ""]?.steps ?? []).some((step: Data) => {
      const run = /^npm run ([\w:-]+) -w ([\w-]+)$/.exec(String(step.run ?? ""));
      return run !== null && run[2] === ws
        && String(json(`${ws}/package.json`).scripts?.[run[1]!]).split(/\s+/).includes(path!);
    });
    if (!runs) {
      found.push(`${file} is a test file Vitest does not run, and no job named for it runs it`);
    }
  }
  for (const file of Object.keys(ELSEWHERE).filter((each) => !files.includes(each))) {
    found.push(`${file} is named to run elsewhere, but is no tracked file`);
  }
  return found;
}

/** A Vitest script, read: what starts it, the projects it picks (none: every one), its class. */
export interface VitestRun {
  readonly command: "vitest run" | "node root-tests.mjs";
  readonly projects: readonly string[];
  readonly tags: "large" | "!large";
}

/** The project the runner's root wrapper (`sandbox/root-tests.mjs`) passes Vitest itself. */
const ROOT_PROJECT = "runner";

/**
 * A Vitest script read, when it is `vitest run` (or the runner's root wrapper, which picks
 * `ROOT_PROJECT`), the projects it picks and one class filter alone; null otherwise, since
 * any other script, flag or filter could drop a file or a case (its config is held by
 * `configProblems`). Coverage counts only these (`coverageProblems`).
 */
export function vitestRun(script: string): VitestRun | null {
  const run = /^(vitest run|node root-tests\.mjs)((?: --project \w+)*) --tags-filter=(!?large)$/
    .exec(script);
  if (run === null) {
    return null;
  }
  const projects = run[2]!.split(" --project ").filter(Boolean);
  return { command: run[1] as VitestRun["command"],
           projects: run[1] === "vitest run" ? projects : [ROOT_PROJECT, ...projects],
           tags: run[3] as VitestRun["tags"] };
}

/** A guarded platform's runners: the `runs-on` a job proving its tests names, by its family. */
const RUNNERS: Readonly<Record<string, RegExp>> = {
  darwin: /^macos-/, linux: /^ubuntu-/, win32: /^windows-/,
};

/** A platform guard found in a file, by the file's path from the repository's root. */
export type FoundGuard = PlatformGuard & { readonly file: string };

/** Every platform guard in a tracked platform source, read as `platformGuards` reads one. */
export function treeGuards(): FoundGuard[] {
  const files = execFileSync("git", ["-C", REPO, "ls-files", "platform"], { encoding: "utf8" })
    .split("\n").filter((file) => /\.(?:ts|mts|mjs|js)$/.test(file));
  return files.flatMap((file) => {
    const source = readFileSync(join(REPO, file), "utf8");
    return /\b(?:skipIf|runIf)\b/.test(source)
      ? platformGuards(source, file).map((guard) => ({ ...guard, file })) : [];
  });
}

/**
 * Whether a workflow's pull requests run on a change to `file` (GitHub's `paths` filter). A
 * `pull_request` that names `branches`, `branches-ignore` or `types` is not read, so it fails.
 */
function triggeredBy(on: Data, file: string): boolean {
  if (on === "pull_request" || (Array.isArray(on) && on.includes("pull_request"))) {
    return true;
  }
  if (on === null || typeof on !== "object" || !("pull_request" in on)
      || !(on.pull_request === null || keyed(on.pull_request, [], ["paths", "paths-ignore"]))) {
    return false;
  }
  const paths: string[] | undefined = on.pull_request?.paths;
  const ignored: string[] = on.pull_request?.["paths-ignore"] ?? [];
  if (ignored.some((glob) => matchesGlob(file, glob))) {
    return false;
  }
  let runs = paths === undefined;
  for (const glob of paths ?? []) {
    if (glob.startsWith("!") ? matchesGlob(file, glob.slice(1)) : matchesGlob(file, glob)) {
      runs = !glob.startsWith("!");
    }
  }
  return runs;
}

/**
 * Why a step does not run `file` (a path from its workspace's folder) of workspace `ws`, or
 * null when it does: `npm run <script> -w <ws>` or `npm test -w <ws>` in the platform folder,
 * the script a `vitest run` (`vitestRun`) whose projects include the file and whose tags keep it,
 * any filters after `--` plain path words, one a substring of the file's path (no flag, and no
 * shell syntax such as `|| true` that could keep a failure from failing the step). The step carries
 * nothing that could skip it or keep it from failing (`shell`, `env`, `if`,
 * `continue-on-error`), and a `!large` filter drops none of the guard's tests.
 */
async function stepMiss(step: Data, folder: string | undefined, ws: string, file: string,
                        guard: PlatformGuard): Promise<string | null> {
  const run = /^npm (?:run ([\w:-]+)|test) -w ([\w-]+)(?: -- (.+))?$/.exec(String(step.run));
  if (run === null || (step["working-directory"] ?? folder) !== "platform" || run[2] !== ws) {
    return "no step is npm run <script> -w " + ws + " in the platform folder";
  }
  if (!keyed(step, ["run"], ["name", "working-directory"])) {
    return `the step carries keys that may skip it or keep it from failing: ${step.run}`;
  }
  const name = run[1] ?? "test";
  const script = String(json(`${ws}/package.json`).scripts?.[name]);
  const vitest = vitestRun(script);
  if (vitest?.command !== "vitest run") {
    return `${ws}'s ${name} is not a vitest run of its projects and class alone: ${script}`;
  }
  const { projects: chosen, tags } = vitest;
  if (tags === "!large" ? guard.large || guard.holdsLarge : !guard.large) {
    return `${ws}'s ${name} filters the guard out by its tags: ${tags}`;
  }
  const config = (await import(join(PLATFORM, ws, "vitest.config.ts"))).default;
  const projects: Data[] = config.test?.projects ?? [];
  if (!projects.some((each) => (chosen.length === 0 || chosen.includes(each.test?.name))
      && (each.test?.include ?? []).some((glob: string) => matchesGlob(file, glob)))) {
    return `no project ${ws}'s ${name} runs includes ${file}`;
  }
  const filters = run[3]?.split(" ").filter(Boolean) ?? [];
  if (filters.some((each) => !/^[\w./][\w./-]*$/.test(each))) {
    return `the step passes the shell or Vitest what this guard does not read: ${run[3]}`;
  }
  return filters.length === 0 || filters.some((each) => file.includes(each)) ? null
    : `the step's filters leave ${file} out: ${run[3]}`;
}

/**
 * Each way a platform guard's tests could go unrun: a guard not of the one exact form the
 * tamper check counts apart (so it holds everything the check stops counting), no `runs-in=`
 * job that exists, a guard inside a guard of another platform, a job on another platform's
 * runner, a workflow or job carrying a key beyond the allowed ones (which could skip the job or
 * keep it from failing), steps other than `GUARD_SETUP` and one last step that runs the file,
 * a pull request changing the file that would not run the job, and another test or suite in
 * the file that could have its titles (so `ci/coverage.ts` could not tell their tests apart).
 */
export async function guardProblems(guards: readonly FoundGuard[],
                                    workflows: Readonly<Record<string, Data>>):
    Promise<string[]> {
  const found: string[] = [];
  for (const guard of guards) {
    const at = `${guard.file}:${guard.line}`;
    if (guard.shares !== null) {
      found.push(`${at}: line ${guard.shares}'s test or suite could have its titles, so a ` +
                 "report could name that one's tests as this one's");
    }
    const runner = guard.platform === null ? undefined : RUNNERS[guard.platform];
    if (runner === undefined) {
      found.push(`${at}: not exactly describe|it|test.skipIf(process.platform !== "<p>") or ` +
                 `.runIf(process.platform === "<p>"), <p> one of ${Object.keys(RUNNERS)}`);
    }
    const flow = guard.runsIn === null ? undefined : workflows[guard.runsIn.workflow];
    const job: Data = flow?.jobs?.[guard.runsIn?.job ?? ""];
    if (job === undefined) {
      found.push(`${at}: names no runs-in=<workflow>:<job> that exists: ` +
                 `${guard.runsIn?.workflow}:${guard.runsIn?.job}`);
      continue;
    }
    if (guard.within.some((outer) => outer !== guard.platform)) {
      found.push(`${at}: inside a guard of another platform, so no runner runs it`);
    }
    if (runner !== undefined
        && (typeof job["runs-on"] !== "string" || !runner.test(job["runs-on"]))) {
      found.push(`${at}: ${guard.runsIn!.job} runs on ${job["runs-on"]}, not ${runner}`);
    }
    const defaulted = (each: Data) =>
      each.defaults === undefined || JSON.stringify(each.defaults) === JSON.stringify(DEFAULTS);
    if (!keyed(flow, ["jobs", "on"], GUARD_WORKFLOW_KEYS) || !defaulted(flow)) {
      found.push(`${at}: ${guard.runsIn!.workflow} carries keys that may change every step ` +
                 `(only ${GUARD_WORKFLOW_KEYS}, defaults.run the platform folder alone): ` +
                 Object.keys(flow).sort().join(", "));
    }
    if (!keyed(job, ["runs-on", "steps"], GUARD_JOB_KEYS) || !defaulted(job)) {
      found.push(`${at}: ${guard.runsIn!.job} carries keys that may skip it or keep it from ` +
                 `failing (only ${GUARD_JOB_KEYS}; defaults.run the platform folder alone): ` +
                 Object.keys(job).sort().join(", "));
    }
    const steps: Data[] = Array.isArray(job.steps) ? job.steps : [];
    if (steps.length !== GUARD_SETUP.length + 1
        || JSON.stringify(steps.slice(0, -1)) !== JSON.stringify(GUARD_SETUP)) {
      found.push(`${at}: ${guard.runsIn!.job}'s steps are not the setup (checkout, setup-node, ` +
                 "npm ci --ignore-scripts --no-audit --no-fund), each whole, then one step");
    } else {
      const [, ws, ...rest] = guard.file.split("/");
      const miss = await stepMiss(steps.at(-1), job.defaults?.run?.["working-directory"], ws!,
                                  rest.join("/"), guard);
      if (miss !== null) {
        found.push(`${at}: ${guard.runsIn!.job}'s last step does not run it: ${miss}`);
      }
    }
    if (!triggeredBy(flow.on, guard.file)) {
      found.push(`${at}: a pull request changing it does not run ${guard.runsIn!.workflow}`);
    }
  }
  return found;
}

describe("platform-tests, platform-checks and platform-sizes", () => {
  it("run every workspace's tests, whole, each leg its command alone", () => {
    const jobs = tests().jobs;
    for (const name of [...LEG_JOBS, "platform-sizes"]) {
      expect(legJobProblems(jobs[name], name)).toEqual([]);
    }
    expect(coverageProblems(jobs)).toEqual([]);
    expect(reportProblems(jobs)).toEqual([]);
    expect(sizesProblems(jobs["platform-sizes"])).toEqual([]);
  });

  it("decide in required-tests, once the legs passed, that every platform test ran", () => {
    expect(ranGateProblems(tests().jobs)).toEqual([]);
    const ran = (jobs: Data): Data => jobs["required-tests"].steps.find(
      (step: Data) => step.name === "Require every platform test to have run");
    for (const [name, change] of Object.entries<(jobs: Data) => void>({
      "the check dropped": (jobs) => {
        jobs["required-tests"].steps = jobs["required-tests"].steps
          .filter((step: Data) => step !== ran(jobs));
      },
      "the check made conditional": (jobs) => { ran(jobs).if = "false"; },
      "the check allowed to fail": (jobs) => { ran(jobs)["continue-on-error"] = true; },
      "the check swallowed": (jobs) => { ran(jobs).run += " || true"; },
      "the reports from another run": (jobs) => {
        jobs["required-tests"].steps.find((step: Data) => String(step.uses)
          .startsWith("actions/download-artifact") && step.with?.pattern === "*-report-*")
          .with["run-id"] = "1";
      },
      "the sizes legs not needed": (jobs) => {
        jobs["required-tests"].needs = jobs["required-tests"].needs
          .filter((need: string) => need !== "platform-sizes");
      },
      "the check run before the legs are required": (jobs) => {
        const steps: Data[] = jobs["required-tests"].steps;
        const at = steps.indexOf(ran(jobs));
        steps.unshift(...steps.splice(at - 3, 4));
      },
    })) {
      const jobs = structuredClone(tests().jobs);
      change(jobs);
      expect(ranGateProblems(jobs), name).not.toEqual([]);
    }
  });

  it("name the job of every test file Vitest does not run", () => {
    const files = execFileSync("git", ["-C", REPO, "ls-files", "--", "platform/*"],
                               { encoding: "utf8" }).split("\n").filter(Boolean);
    const jobs = tests().jobs;
    expect(elsewhereProblems(files, jobs)).toEqual([]);
    expect(elsewhereProblems([...files, "platform/doors/test/x.spec.ts"], jobs)).not.toEqual([]);
    const app = structuredClone(jobs);
    app["platform-app"].steps.at(-1).run = "npm run test -w doors";
    expect(elsewhereProblems(files, app)).not.toEqual([]);
    expect(elsewhereProblems(files.filter((file) => !(file in ELSEWHERE)), jobs))
      .not.toEqual([]);
  });

  it("run the owner's and the gateway's workerd memory legs, each with its control", () => {
    // ADR-037: the differential workerd checks that each chunk-wise path is O(1) in its
    // data's size, and the egress door's and the gateway's, each with a control that must
    // read as growing. Each leg's own run fails without its `--expose-gc` (its `gc()` throws).
    const legs = tests().jobs["platform-checks"].strategy.matrix.include;
    for (const [ws, script, control] of [["owner", "leg.mjs", "the control kept"],
                                         ["gateway", "egress.mjs", "control held"]]) {
      expect(legs).toContainEqual({ leg: `${ws} memory`,
                                    command: `npm run test:memory -w ${ws}` });
      expect(json(`${ws}/package.json`).scripts["test:memory"]).toBe(`node memory/${script}`);
      const leg = readFileSync(join(PLATFORM, ws!, "memory", script!), "utf8");
      expect(leg).toContain(control);
    }
  });

  type Mutation = (job: Data) => void;
  const step = (index: number, extra: object): Mutation => (job) => {
    Object.assign(job.steps[index], extra);
  };
  const legs = (job: Data): Data[] => job.strategy.matrix.include;
  const drop = (name: string): Mutation => (job) => {
    job.strategy.matrix.include = legs(job).filter((leg) => leg.leg !== name);
  };
  const command = (name: string, text: string): Mutation => (job) => {
    for (const leg of legs(job)) {
      if (leg.leg === name) {
        leg.command = text;
      }
    }
  };
  const move = (name: string, to: string): ((jobs: Data) => void) => (jobs) => {
    const from = LEG_JOBS.find((job) => legs(jobs[job]).some((leg) => leg.leg === name))!;
    legs(jobs[to]).push(...legs(jobs[from]).filter((leg) => leg.leg === name));
    drop(name)(jobs[from]);
  };
  // Each a job that must fail, in each leg job.
  const mutations: Record<string, Mutation> = {
    "job continue-on-error": (job) => { job["continue-on-error"] = true; },
    "job if": (job) => { job.if = "github.event_name != 'pull_request'"; },
    "job env makes npm scripts no-ops": (job) => { job.env = { npm_config_script_shell: "true" }; },
    "step if skips runner": step(3, { if: "matrix.leg != 'runner'" }),
    "step continue-on-error": step(3, { "continue-on-error": true }),
    "step shell that swallows failure": step(3, { shell: "bash {0}" }),
    "step shell that runs nothing (true {0})": step(3, { shell: "true {0}" }),
    "npm ci step shell that runs nothing": step(2, { shell: "true {0}" }),
    "step env makes npm scripts no-ops": step(3, { env: { npm_config_script_shell: "true" } }),
    "step working-directory elsewhere": step(3, { "working-directory": "platform/owner" }),
    "job default shell that runs nothing": (job) => { job.defaults.run.shell = "true {0}"; },
    "job default working-directory elsewhere": (job) => {
      job.defaults.run["working-directory"] = ".";
    },
    "an extra step after the command": (job) => { job.steps.push({ run: "true" }); },
    "a shallow checkout": (job) => { job.steps[0].with["fetch-depth"] = 1; },
    "no watchdog": (job) => { delete job["timeout-minutes"]; },
    "an exclude": (job) => { job.strategy.matrix.exclude = [{ leg: "runner" }]; },
  };
  // Each a leg dropped, changed or moved to the wrong job, which must fail.
  const legMutations: Record<string, (jobs: Data) => void> = {
    "drop codemode leg": (jobs) => drop("codemode")(jobs["platform-tests"]),
    "drop runner leg": (jobs) => drop("runner")(jobs["platform-tests"]),
    "drop ci leg": (jobs) => drop("ci")(jobs["platform-tests"]),
    "drop typecheck leg": (jobs) => drop("typecheck")(jobs["platform-checks"]),
    "drop the owner's memory leg": (jobs) => drop("owner memory")(jobs["platform-checks"]),
    "drop the gateway's memory leg": (jobs) =>
      drop("gateway memory")(jobs["platform-checks"]),
    "runner leg runs workerd twice": (jobs) =>
      command("runner", "npm run test:workerd -w sandbox --silent")(jobs["platform-tests"]),
    "a leg's command swallowed": (jobs) =>
      command("doors", "npm run test -w doors -- --shard=1/1 || true")(jobs["platform-tests"]),
    "drop an owner shard": (jobs) => drop("owner 2/2")(jobs["platform-tests"]),
    "a leg that names no shard": (jobs) =>
      command("doors", "npm run test -w doors")(jobs["platform-tests"]),
    "the typecheck given the reporters": move("typecheck", "platform-tests"),
    "the memory leg given the reporters": move("gateway memory", "platform-tests"),
    "a Vitest leg that uploads no report": move("doors", "platform-checks"),
  };
  const problems = (jobs: Data): string[] => [
    ...LEG_JOBS.flatMap((name) => legJobProblems(jobs[name], name)),
    ...coverageProblems(jobs), ...reportProblems(jobs), ...sizesProblems(jobs["platform-sizes"])];
  for (const job of LEG_JOBS) {
    for (const [name, mutate] of Object.entries(mutations)) {
      it(`catch the mutation in ${job}: ${name}`, () => {
        const jobs = structuredClone(tests().jobs);
        mutate(jobs[job]);
        expect(problems(jobs)).not.toEqual([]);
      });
    }
  }
  for (const [name, mutate] of Object.entries(legMutations)) {
    it(`catch the mutation: ${name}`, () => {
      const jobs = structuredClone(tests().jobs);
      mutate(jobs);
      expect(problems(jobs)).not.toEqual([]);
    });
  }

  it("catch a dropped or stray sizes shard", () => {
    const job = structuredClone(tests().jobs["platform-sizes"]);
    const dropped = structuredClone(job);
    dropped.strategy.matrix.include = legs(dropped).slice(1);
    expect(sizesProblems(dropped)).not.toEqual([]);
    const stray = structuredClone(job);
    legs(stray)[0].command = "npm run test -w owner -- --shard=1/3";
    expect(sizesProblems(stray)).not.toEqual([]);
  });

  it("read a Vitest script's projects and class, and nothing else as one", () => {
    expect(vitestRun("vitest run --tags-filter=!large"))
      .toEqual({ command: "vitest run", projects: [], tags: "!large" });
    expect(vitestRun("vitest run --project workerd --project guards --tags-filter=large"))
      .toEqual({ command: "vitest run", projects: ["workerd", "guards"], tags: "large" });
    expect(vitestRun("node root-tests.mjs --tags-filter=!large"))
      .toEqual({ command: "node root-tests.mjs", projects: [ROOT_PROJECT], tags: "!large" });
    // The project the root wrapper picks is its own, read here.
    expect(readFileSync(join(PLATFORM, "sandbox", "root-tests.mjs"), "utf8"))
      .toContain(`[vitest, "run", "--project", "${ROOT_PROJECT}", ...process.argv.slice(2)]`);
    for (const flags of ["--exclude=guards/legs.test.ts", "-t ^$", "--passWithNoTests",
                         "guards", "--bail=1", "--allowOnly", "--dir test", "--root test",
                         "--config other.config.ts", "--typecheck.only"]) {
      const script = `vitest run ${flags} --tags-filter=!large`;
      expect(vitestRun(script), script).toBeNull();
    }
    for (const script of ["vitest run", "vitest run --tags-filter=!large || true",
                          "vitest --exclude test/some.test.ts --tags-filter=!large",
                          "npx vitest --tags-filter=!large", "node run.mjs",
                          "node ../node_modules/vitest/vitest.mjs run --tags-filter=!large"]) {
      expect(vitestRun(script), script).toBeNull();
    }
  });
});

describe("platform guards", () => {
  const FILE = "platform/desktop/runner/fold.test.ts";
  const FLOW = "platform-desktop-macos.yml";
  const FOLD = [
    'import { describe, expect, it } from "vitest";',
    "",
    `// runs-in=${FLOW}:fold-disk`,
    'describe.skipIf(process.platform !== "darwin")("on folding disks", () => {',
    '  it("folds", () => { expect(1).toBe(1); });',
    "});",
  ].join("\n");
  /** The fold-disk job's shape (#5977): a Mac runner running the one file. */
  const MAC: Data = {
    on: { pull_request: { paths: [FILE, `.github/workflows/${FLOW}`] } },
    jobs: { "fold-disk": {
      "runs-on": "macos-15", defaults: { run: { "working-directory": "platform" } },
      steps: [...structuredClone(GUARD_SETUP),
              { run: "npm run test:guards -w desktop -- runner/fold.test.ts" }] } },
  };
  const problems = (source: string, flow: Data): Promise<string[]> => guardProblems(
    platformGuards(source, FILE).map((guard) => ({ ...guard, file: FILE })), { [FLOW]: flow });

  it("reads a guard's platform and job, from its title or the comment above it", () => {
    expect(platformGuards(FOLD, FILE)).toEqual([{
      line: 4, platform: "darwin", large: false, holdsLarge: false, within: [],
      titles: ["on folding disks"], span: { from: [4, 1], to: [6, 2] }, shares: null,
      runsIn: { workflow: FLOW, job: "fold-disk" } }]);
    const titled = 'it.runIf(process.platform === "linux")("l runs-in=w.yml:j", () => {});';
    expect(platformGuards(titled)).toEqual([{
      line: 1, platform: "linux", large: false, holdsLarge: false, within: [],
      titles: ["l runs-in=w.yml:j"], span: { from: [1, 1], to: [1, titled.length - 1] },
      shares: null, runsIn: { workflow: "w.yml", job: "j" } }]);
    // Its titles, as a report names the tests it holds: the suites it is in, then its own,
    // literals joined by `+` as one; null when a title is computed or formatted per row.
    expect(platformGuards('describe("out", () => { describe.skipIf(process.platform !== ' +
                          '"darwin")("a " + "b", () => {}); });')).toMatchObject([{
      titles: ["out", "a b"] }]);
    expect(platformGuards('describe(name, () => { it.skipIf(process.platform !== ' +
                          '"darwin")("a", () => {}); });')).toMatchObject([{ titles: null }]);
    expect(platformGuards('describe.each([1])("a", () => { it.skipIf(process.platform !== ' +
                          '"darwin")("b", () => {}); });')).toMatchObject([{ titles: null }]);
    // Another test or suite that could have its titles: the same literals (the review's case,
    // thread 4852195034), or a computed title; not one inside it, around it, or named apart.
    const guard = 'describe.skipIf(process.platform !== "darwin")("folds", () => {\n' +
      '  it("x", () => {});\n});\n';
    for (const [beside, shares] of [['describe("folds", () => { it.todo("y"); });', 4],
                                    ['describe(name, () => { it.todo("y"); });', 4],
                                    ['it.todo("folds");', 4],
                                    ['describe("other", () => { it.todo("folds"); });', null],
                                    ['describe.each(["folds"])("%s", () => {});', 4]] as const) {
      expect(platformGuards(guard + beside), beside).toMatchObject([{ shares }]);
    }
    expect(platformGuards(`describe("folds", () => {\n${guard}});`)).toMatchObject([{
      titles: ["folds", "folds"], shares: null }]);
    for (const loose of ['describe.runIf(os.platform() === "darwin")("x", () => {});',
                         'describe.runIf(process.platform !== "darwin")("x", () => {});',
                         'vitest.it.skipIf(process.platform !== "darwin")("x", () => {});',
                         'it.skipIf(process.platform !== "darwin" || ci)("x", () => {});']) {
      expect(platformGuards(loose), loose).toMatchObject([{ platform: null }]);
    }
    expect(platformGuards('it.skipIf(!process.env.X)("x", () => {});')).toEqual([]);
  });

  it("pass the fold-disk shape", async () => {
    expect(await problems(FOLD, MAC)).toEqual([]);
  });

  const at = (from: string, to: string) => (source: string) => source.replace(from, to);
  const proving = (flow: Data): Data => flow.jobs["fold-disk"].steps.at(-1);
  // Each one rule broken, which must give one problem.
  const mutations: Record<string, [(source: string) => string, (flow: Data) => void]> = {
    "a suite beside it with its titles": [
      (source) => `${source}\ndescribe("on folding disks", () => { it.todo("y"); });`, () => {}],
    "an os.platform() condition": [at("process.platform", "os.platform()"), () => {}],
    "no runs-in=": [at(`// runs-in=${FLOW}:fold-disk`, "// on a Mac"), () => {}],
    "a job that does not exist": [at(":fold-disk", ":fold"), () => {}],
    "the job on ubuntu-latest": [(source) => source, (flow) => {
      flow.jobs["fold-disk"]["runs-on"] = "ubuntu-latest";
    }],
    "no run step": [(source) => source, (flow) => { flow.jobs["fold-disk"].steps.pop(); }],
    "a filter naming another file": [(source) => source, (flow) => {
      proving(flow).run = "npm run test:guards -w desktop -- runner/x.test.ts";
    }],
    "a filter flag": [(source) => source, (flow) => { proving(flow).run += " --passWithNoTests"; }],
    "a step that swallows its failure (||)": [(source) => source, (flow) => {
      proving(flow).run += " || true";
    }],
    "a step that swallows its failure (;)": [(source) => source, (flow) => {
      proving(flow).run += " ; true";
    }],
    "a step that pipes its failure away": [(source) => source, (flow) => {
      proving(flow).run += " | cat";
    }],
    "a step that exits 0 after": [(source) => source, (flow) => {
      proving(flow).run += " && exit 0";
    }],
    "tagged large, under a leg that leaves large out": [
      at('disks", ', 'disks", { tags: ["large"] }, '), () => {}],
    "a path filter missing the file": [(source) => source, (flow) => {
      flow.on.pull_request.paths = ["platform/desktop/install/**"];
    }],
    "a pull_request trigger on other branches": [(source) => source, (flow) => {
      flow.on.pull_request.branches = ["release"];
    }],
    "a step shell that runs nothing": [(source) => source, (flow) => {
      proving(flow).shell = "true {0}";
    }],
    "a step allowed to fail": [(source) => source, (flow) => {
      proving(flow)["continue-on-error"] = true;
    }],
    "a job that never runs": [(source) => source, (flow) => {
      flow.jobs["fold-disk"].if = false;
    }],
    "a setup step that writes GITHUB_ENV": [(source) => source, (flow) => {
      flow.jobs["fold-disk"].steps.splice(-1, 0,
        { run: 'echo npm_config_script_shell=true >> "$GITHUB_ENV"' });
    }],
    "a changed npm ci step": [(source) => source, (flow) => {
      flow.jobs["fold-disk"].steps[2].run = "npm pkg set scripts.test:guards=true -w desktop";
    }],
    "a workflow default shell that runs nothing": [(source) => source, (flow) => {
      flow.defaults = { run: { shell: "true {0}" } };
    }],
    "a workflow env that makes npm scripts no-ops": [(source) => source, (flow) => {
      flow.env = { npm_config_script_shell: "true" };
    }],
    "a matrix that may run the job never": [(source) => source, (flow) => {
      flow.jobs["fold-disk"].strategy = { matrix: { never: [] } };
    }],
    "a case inside tagged large, under a leg that leaves large out": [
      at('it("folds", ', 'it("folds", { tags: ["large"] }, '), () => {}],
    "a guard inside a guard of another platform": [
      at('  it("folds", () => { expect(1).toBe(1); });',
         '  describe.skipIf(process.platform !== "linux")(' +
         `"on Linux runs-in=${FLOW}:fold-linux", () => {\n` +
         '    it("folds", () => { expect(1).toBe(1); });\n  });'),
      (flow) => {
        flow.jobs["fold-linux"] = { ...structuredClone(flow.jobs["fold-disk"]),
                                    "runs-on": "ubuntu-latest" };
      }],
  };
  for (const [name, [source, flow]] of Object.entries(mutations)) {
    it(`catch the mutation: ${name}`, async () => {
      const mutated = structuredClone(MAC);
      flow(mutated);
      expect(await problems(source(FOLD), mutated)).toHaveLength(1);
    });
  }

  it("each run by the job its runs-in= names, in this tree", async () => {
    const workflows = Object.fromEntries(workflowNames().map((name) => [name, workflow(name)]));
    expect(await guardProblems(treeGuards(), workflows)).toEqual([]);
  });
});

describe("platform-recorders", () => {
  const CHECK = "npm --prefix platform run record:check -- " +
    '"$BASE" "$SHARD" "$RUNNER_TEMP/body.md"';
  /** The platform's checkout, keeping no credential in the tree's git config. */
  const CHECKOUT = { ...SETUP[0], with: { ...SETUP[0]!.with, "persist-credentials": false } };
  /** What in a step's script runs code from the checkout, which the body's read must not. */
  const CHECKOUT_CODE = new RegExp("\\b(?:python3?|node|npm|npx|make|bash|sh|source)\\b|" +
    "\\.{1,2}/|\\b(?:scripts|platform)/|GITHUB_WORKSPACE|(?:^|[;&|])\\s*\\.\\s", "m");
  const SHA = "0123456789abcdef0123456789abcdef01234567";
  const QUEUED = `gh-readonly-queue/main/pr-6029-${SHA}`;

  /**
   * `script`, a step's, run by bash as the runner runs it, in a directory that holds no
   * checkout, with `gh` (giving `answers` in turn), `sleep` and `npm` stood in for: what it did.
   */
  function stepRun(script: string, env: Record<string, string>, answers: string[] = []) {
    const dir = mkdtempSync(join(tmpdir(), "recorders-step-"));
    try {
      const stub = (name: string, text: string) => {
        writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${text}\n`);
        chmodSync(join(dir, name), 0o755);
      };
      writeFileSync(join(dir, "gh.answers"), answers.join("\n") + "\n");
      stub("gh", 'echo "$*" >> "$STUB/gh.calls"; n=$(wc -l < "$STUB/gh.calls"); ' +
                 'answer=$(sed -n "${n}p" "$STUB/gh.answers"); ' +
                 'if [ "$answer" = ok ]; then echo "the body"; ' +
                 'else echo "gh: an error (HTTP $answer)" >&2; exit 1; fi');
      stub("sleep", 'echo "$1" >> "$STUB/slept"');
      stub("npm", 'echo "$*" >> "$STUB/npm.calls"');
      writeFileSync(join(dir, "step.sh"), script);
      const { status } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail",
                                            "step.sh"], {
        cwd: dir, encoding: "utf8",
        env: { PATH: `${dir}:${process.env["PATH"]}`, STUB: dir, RUNNER_TEMP: dir,
               GITHUB_OUTPUT: join(dir, "output"), REPO: "o/r", ...env },
      });
      const of = (name: string) => existsSync(join(dir, name))
        ? readFileSync(join(dir, name), "utf8") : "";
      return { status, output: of("output"), body: of("body.md"), gh: of("gh.calls"),
               slept: of("slept"), npm: of("npm.calls") };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * The body's read's bash copies of review_checks.py's merge-group ref pattern and its
   * read's retries, each against its original: the read runs no checkout code with the token.
   */
  function copiesProblems(read: string, review: string): string[] {
    const one = (text: string, pattern: RegExp) => pattern.exec(text)?.[1];
    const original = {
      queued: one(review, /^_QUEUE_REF_RE = re\.compile\(\s*r"([^"]+)"\s*\)$/m)
        ?.replaceAll("(?:", "("),
      waits: one(review, /^_GH_READ_WAITS = \(([0-9, ]+)\)$/m)?.split(", ").concat("0").join(" "),
      retried: one(review, /^_GH_READ_RETRIED = r"([^"]+)"$/m)?.replaceAll("\\d", "[0-9]"),
      seconds: one(review, /^_GH_READ_SECONDS = ([0-9]+)$/m),
    };
    const copy = {
      queued: one(read, /^ *QUEUED='([^']+)'$/m),
      waits: one(read, /^ *for wait in ([0-9 ]+); do$/m),
      retried: one(read, /grep -q '([^']+)'/),
      seconds: one(read, /timeout ([0-9]+) gh api/),
    };
    return Object.values(original).every(Boolean) && isDeepStrictEqual(copy, original) ? []
      : ["platform-recorders' body read repeats review_checks.py's merge-group ref pattern " +
         `and read retries: ${JSON.stringify(copy)}, not ${JSON.stringify(original)}`];
  }

  /** Each way the body's read or the comparison could pass a shard it did not compare. */
  function stepsProblems(read: string, compare: string): string[] {
    const found: string[] = [];
    const outputs = (text: string) => Object.fromEntries(text.split("\n").filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf("=")).toUpperCase(),
            line.slice(line.indexOf("=") + 1)]));
    const compared = (env: Record<string, string>) =>
      stepRun(compare, { COMPARE: "", BASE: "", SHARD: "2/9", ...env });
    const group = (base: string, ref: string, answers: string[]) =>
      stepRun(read, { EVENT: "merge_group", GROUP_BASE: base, GROUP_REF: ref }, answers);
    const passed = group(SHA, `refs/heads/${QUEUED}`, ["ok"]);
    const check = compared(outputs(passed.output)).npm;
    if (passed.status !== 0 || passed.output !== `compare=true\nbase=${SHA}\n` ||
        passed.body !== "the body\n" ||
        passed.gh !== 'api repos/o/r/pulls/6029 --jq .body // ""\n' ||
        !check.startsWith(`--prefix platform run record:check -- ${SHA} 2/9 `)) {
      found.push("platform-recorders reads a merge group's PR's body and compares its base");
    }
    const retried = group(SHA, QUEUED, ["502", "503", "ok"]);
    if (retried.status !== 0 || retried.slept !== "5\n10\n" ||
        group(SHA, QUEUED, ["404", "ok"]).status === 0 ||
        group(SHA, QUEUED, ["502", "502", "502", "ok"]).status === 0) {
      found.push("platform-recorders asks for the body again after a 5xx answer, twice, " +
                 "as review_checks.py's _gh_read does, and fails on any other");
    }
    for (const [base, ref] of [["", QUEUED], ["abc", QUEUED], [SHA, ""],
                               [SHA, `gh-readonly-queue/main/pr-0-${SHA}`],
                               [SHA, `x/${QUEUED}`]] as const) {
      if (group(base, ref, ["ok"]).status === 0) {
        found.push(`platform-recorders passes a merge group with base '${base}', ref '${ref}'`);
      }
    }
    const other = stepRun(read, { EVENT: "push" });
    if (other.status !== 0 || other.output !== "compare=false\n" || other.gh !== "" ||
        compared(outputs(other.output)).npm !== "") {
      found.push("platform-recorders compares no change on an event that is not a PR's");
    }
    if (compared({}).npm === "") {
      found.push("platform-recorders passes a shard the body's read set no base for: the " +
                 "check, given none, fails");
    }
    return found;
  }

  /** Each way the job could compare less than every recorder, base against head, whole. */
  function recordersProblems(job: Data): string[] {
    const found: string[] = [];
    if (!keyed(job, ["name", "permissions", "runs-on", "steps", "strategy",
                     "timeout-minutes"])) {
      found.push("platform-recorders carries keys that may change what it runs: " +
                 Object.keys(job ?? {}).sort().join(", "));
    }
    if (job?.name !== "platform-recorders" || job?.["runs-on"] !== "ubuntu-latest" ||
        job?.["timeout-minutes"] !== WATCHDOG_MINUTES) {
      found.push("platform-recorders is one job of that name, on the plain runner, watched " +
                 "by the watchdog its check's deadline is under (record.ts WATCHDOG_MINUTES)");
    }
    if (JSON.stringify(job?.permissions) !==
        JSON.stringify({ contents: "read", "pull-requests": "read" })) {
      found.push("platform-recorders reads the code and the PR's body, and writes nothing");
    }
    const strategy = job?.strategy ?? {};
    const shards: unknown[] = strategy.matrix?.shard ?? [];
    if (!keyed(strategy, [], ["fail-fast", "matrix"]) || !keyed(strategy.matrix, ["shard"])) {
      found.push("platform-recorders' legs are its shards alone, listed whole");
    }
    if (shards.length === 0 ||
        shards.some((shard, at) => shard !== `${at + 1}/${shards.length}`)) {
      found.push(`platform-recorders runs every shard of one count once: ${shards.join(", ")}`);
    }
    const steps: Data[] = job?.steps ?? [];
    const [checkout, node, body, compare] = [0, 1, 2, 3].map((at) => steps[at] ?? {});
    if (steps.length !== 4 || !isDeepStrictEqual(checkout, CHECKOUT) ||
        !isDeepStrictEqual(node, SETUP[1]) ||
        body.id !== "body" || !keyed(body, ["name", "id", "env", "run"]) ||
        !isDeepStrictEqual(compare.env, { COMPARE: "${{ steps.body.outputs.compare }}",
                                          BASE: "${{ steps.body.outputs.base }}",
                                          SHARD: "${{ matrix.shard }}" }) ||
        String(compare.run).trimEnd().split("\n").at(-1) !== CHECK ||
        !keyed(compare, ["name", "env", "run"])) {
      found.push("platform-recorders' steps are a checkout that keeps no credential, " +
                 "setup-node, the body's read, the one step the token reaches, and the " +
                 "comparison, whose environment holds no credential, since the check prints " +
                 `its runs' logs; it ends in the check, whole: ${CHECK}`);
    }
    if (CHECKOUT_CODE.test(String(body.run))) {
      found.push("platform-recorders' body read runs no code from the checkout, which would " +
                 "hold the token");
    }
    found.push(...stepsProblems(String(body.run), String(compare.run)));
    found.push(...copiesProblems(String(body.run),
                                 readFileSync(join(REPO, "scripts", "review_checks.py"), "utf8")));
    if (json("package.json").scripts["record:check"] !== "node ci/record.ts check") {
      found.push("record:check is not ci/record.ts's check");
    }
    return found;
  }

  it("compares every shard of the recorders on every event, its check run whole", () => {
    expect(recordersProblems(tests().jobs["platform-recorders"])).toEqual([]);
  });

  const mutations: Record<string, (job: Data) => void> = {
    "job if": (job) => { job.if = "github.event_name == 'merge_group'"; },
    "job continue-on-error": (job) => { job["continue-on-error"] = true; },
    "a shard dropped": (job) => { job.strategy.matrix.shard.pop(); },
    "a shard twice": (job) => { job.strategy.matrix.shard[1] = job.strategy.matrix.shard[0]; },
    "a shard excluded": (job) => {
      job.strategy.matrix.exclude = [{ shard: job.strategy.matrix.shard[0] }];
    },
    "the check swallowed": (job) => { job.steps[3].run += " || true"; },
    "the check's step skipped": (job) => { job.steps[3].if = "false"; },
    "the check's step allowed to fail": (job) => { job.steps[3]["continue-on-error"] = true; },
    "a shell that runs nothing": (job) => { job.steps[3].shell = "true {0}"; },
    "a default shell that runs nothing": (job) => { job.defaults = { run: { shell: "true {0}" } }; },
    "another shard's check": (job) => {
      job.steps[3].env.SHARD = job.strategy.matrix.shard[0];
    },
    "a step after the check": (job) => { job.steps.push({ run: "true" }); },
    "a write permission": (job) => { job.permissions.contents = "write"; },
    "the token in the check's environment": (job) => {
      job.steps[3].env.GH_TOKEN = "${{ github.token }}";
    },
    "a secret in the check's environment": (job) => {
      job.steps[3].env.NPM_TOKEN = "${{ secrets.NPM_TOKEN }}";
    },
    "the checkout keeping its credentials": (job) => {
      delete job.steps[0].with["persist-credentials"];
    },
    "the body read in the check's step": (job) => { job.steps.splice(2, 1); },
    "a watchdog the check's deadline is not under": (job) => {
      job["timeout-minutes"] = DEADLINE_MINUTES;
    },
    "a checkout script in the body's read, its failure ignored": (job) => {
      job.steps[2].run = `python3 scripts/review_checks.py --owed || true\n${job.steps[2].run}`;
    },
    "an empty base that passes": (job) => {
      job.steps[3].run = job.steps[3].run.replace('[ "$COMPARE" = false ]', '[ -z "$BASE" ]');
    },
    "the base not checked": (job) => {
      job.steps[2].run = job.steps[2].run.replace("{40}$ ]]; then", "{40}$ ]] && false; then");
    },
    "a run not a PR's that leaves the comparison on": (job) => {
      job.steps[2].run = job.steps[2].run.replace('echo "compare=false"', "true");
    },
    "the merge-group ref pattern changed in the copy alone": (job) => {
      job.steps[2].run = job.steps[2].run.replace("queue/[^/]+/pr-", "queue/[^/]*/pr-");
    },
    "the read's time changed in the copy alone": (job) => {
      job.steps[2].run = job.steps[2].run.replace("timeout 120 gh api", "timeout 60 gh api");
    },
    "a 5xx answer not asked again": (job) => {
      job.steps[2].run = job.steps[2].run.replace("for wait in 5 10 0", "for wait in 0");
    },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    it(`catches the mutation: ${name}`, () => {
      const job = structuredClone(tests().jobs["platform-recorders"]);
      mutate(job);
      expect(recordersProblems(job)).not.toEqual([]);
    });
  }

  it("fails a recorder that differs undeclared and a failed run, and nothing declared", () => {
    expect(recordProblems(["rpc", "rv"], [], declared("Recorders-Differ: rpc, rv -- a door")))
      .toEqual([]);
    expect(recordProblems(["wire"], [], declared("Recorders-Differ: rpc\r\n"))).toHaveLength(1);
    expect(recordProblems([], [{ run: "head owner", outcome: "timed out" }],
                          declared("Recorders-Differ: rv"))).toHaveLength(1);
    expect(recordProblems(["tools"], [], declared("> Recorders-Differ: tools"))).toHaveLength(1);
    expect(recordProblems([], [], new Set(), "interrupted"))
      .toEqual(["the check interrupted, so it compared no recorder"]);
    for (const body of ["Recorders-Differ: rcp", "Recorders-Differ:",
                        "Recorders-Differ: rpc\nRecorders-Differ: rv"]) {
      expect(() => declared(body), body).toThrow();
    }
  });

  /**
   * `script` run by `ran`: how it ended, every line it printed, and what `ran` printed to the
   * job's output. The check stops it, as its deadline does, once it prints a line `stopAt`
   * names.
   */
  async function runOf(script: string, stopAt?: string):
      Promise<{ outcome: Outcome | null; printed: string[]; shown: string }> {
    const dir = mkdtempSync(join(tmpdir(), "ran-"));
    const stop = new AbortController();
    const shown: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((text) => { shown.push(text); });
    try {
      const printed: string[] = [];
      const outcome = await recordRan("a script's run", [process.execPath, "-e", script], dir,
                                      join(dir, "run.log"), stop.signal, (text) => {
        printed.push(text);
        if (stopAt !== undefined && text.startsWith(stopAt)) {
          stop.abort("timed out" satisfies Stopped);
        }
        return false;
      });
      return { outcome, printed, shown: shown.join("\n") };
    } finally {
      log.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** The flag Linux sets on a process once it has begun to exit (`include/linux/sched.h`). */
  const PF_EXITING = 0x4;

  /**
   * Whether process `pid` still runs: its record is there, and is neither a zombie's nor one
   * the kernel has begun ending (`PF_EXITING` in its flags). A killed process closes its files,
   * and so the run's output, before it is a zombie, so a run can end while one it started is
   * still exiting. A record read as the process is reaped answers ESRCH, so that is gone too.
   */
  function running(pid: number): boolean {
    expect(Number.isInteger(pid) && pid > 0, `a pid, not ${pid}`).toBe(true);
    try {
      const [state, , , , , , flags] = readFileSync(`/proc/${pid}/stat`, "utf8")
        .replace(/^.*\) /s, "").split(" ");
      return state !== "Z" && (Number(flags) & PF_EXITING) === 0;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ESRCH") {
        return false;
      }
      throw error;
    }
  }

  /**
   * A script that prints to its log, starts a child that holds its output open, prints the
   * child's pid, then runs `then`.
   */
  const parent = (then: string) =>
    "console.error('started'); " +
    "const child = require('node:child_process').spawn(process.execPath, " +
    "['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); " +
    `console.log('child ' + child.pid); ${then}`;
  const pidOf = (printed: string[]) => Number(printed.find((text) => text.startsWith("child "))
    ?.slice("child ".length));

  it("prints a failed run's log to the job's output, its last lines when long", async () => {
    const { outcome, shown } = await runOf(
      "for (let i = 0; i < 1000; i++) console.error('line ' + i); process.exitCode = 3");
    expect(outcome).toBe("failed");
    expect(shown).toContain("::group::a script's run failed");
    expect(shown).toContain(`its last ${TAIL_LINES} lines, ${1000 - TAIL_LINES} cut`);
    expect(shown).toContain("line 999");
    expect(shown).toContain(`line ${1000 - TAIL_LINES}\n`);
    expect(shown).not.toContain(`line ${999 - TAIL_LINES}\n`);
    expect((await runOf("console.error('quiet')")).shown).toBe("");
  });

  it("shows a failed run's log line that reads as a workflow command as text", async () => {
    const { shown } = await runOf("console.error('::error::planted'); process.exitCode = 1");
    const lines = shown.split("\n");
    const token = /^::stop-commands::(.+)$/.exec(lines.find((text) =>
      text.startsWith("::stop-commands::")) ?? "")?.[1];
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    const at = (text: string) => lines.indexOf(text);
    expect(at(`::stop-commands::${token}`)).toBeGreaterThan(-1);
    expect(at("::error::planted")).toBeGreaterThan(at(`::stop-commands::${token}`));
    expect(at(`::${token}::`)).toBeGreaterThan(at("::error::planted"));
  });

  it("installs every side to its end, and names each install that failed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "installs-"));
    try {
      const side = (label: string) => {
        const platform = join(dir, label);
        const out = join(dir, `${label}-rec`);
        mkdirSync(platform);
        mkdirSync(out);
        writeFileSync(join(platform, ".npmrc"), "audit=false\nfund=false\nupdate-notifier=false\n");
        return { platform, out, label };
      };
      // `a` has no lockfile, so its `npm ci` fails at once; `b`'s ends only once `a`'s log
      // holds its failure.
      const [a, b] = [side("a"), side("b")];
      writeFileSync(join(a.platform, "package.json"),
                    JSON.stringify({ name: "a", version: "1.0.0" }));
      writeFileSync(join(b.platform, "wait.js"),
                    "const fs = require('node:fs'); const timer = setInterval(() => { " +
                    "if (fs.existsSync(process.argv[2]) && " +
                    "fs.readFileSync(process.argv[2], 'utf8').includes('npm error')) { " +
                    "clearInterval(timer); fs.writeFileSync('finished', ''); } }, 50);");
      writeFileSync(join(b.platform, "package.json"), JSON.stringify({
        name: "b", version: "1.0.0",
        scripts: { preinstall: `node wait.js ${JSON.stringify(join(a.out, "install.log"))}` } }));
      writeFileSync(join(b.platform, "package-lock.json"), JSON.stringify({
        name: "b", version: "1.0.0", lockfileVersion: 3, requires: true,
        packages: { "": { name: "b", version: "1.0.0" } } }));
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        expect(await installs([a, b], new AbortController().signal))
          .toEqual(["the a tree's npm ci failed"]);
      } finally {
        log.mockRestore();
      }
      expect(existsSync(join(b.platform, "finished"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("kills a run at its deadline with all it started, and prints its log as timed out",
     async () => {
    const { outcome, printed, shown } = await runOf(parent("setInterval(() => {}, 1000)"),
                                                    "child ");
    expect(outcome).toBe("timed out");
    expect(shown).toContain("::group::a script's run timed out");
    expect(shown).toContain("started");
    expect(running(pidOf(printed))).toBe(false);
  });

  it("ends a run when it exits, with what it started that still holds its output", async () => {
    const { outcome, printed } = await runOf(parent("child.unref()"));
    expect(outcome).toBe("passed");
    expect(running(pidOf(printed))).toBe(false);
  });

  it("takes a second SIGINT, as npm sends one, until the check has removed what it made",
     async () => {
    // The check's work, as `record:check` runs it under `stopping`: it stops on the first
    // SIGINT, then removes what it made only once the test has sent the second.
    const child = spawn(process.execPath, ["--input-type=module", "-e",
      `import { stopping } from ${JSON.stringify(join(PLATFORM, "ci", "record.ts"))}; ` +
      "import { createInterface } from 'node:readline'; " +
      "const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator](); " +
      "await stopping(60_000, async (stop) => { try { console.log('ready'); " +
      "await new Promise((done) => stop.addEventListener('abort', done)); " +
      "console.log('stopping'); await lines.next(); " +
      "} finally { console.log('removed, ' + stop.reason); } });"],
      { stdio: ["pipe", "pipe", "inherit"] });
    let printed = "";
    let closed = false;
    let look = () => {};
    const ended = new Promise<[number | null, string | null]>((done) => {
      child.on("close", (code, signal) => {
        closed = true;
        look();
        done([code, signal]);
      });
    });
    child.stdout.on("data", (chunk: Buffer) => {
      printed += chunk.toString();
      look();
    });
    // A child already ended reads no more; how it ended is what the test checks.
    child.stdin.on("error", () => {});
    const seen = (text: string) => new Promise<void>((done) => {
      look = () => (printed.includes(text) || closed) && done();
      look();
    });
    await seen("ready");
    child.kill("SIGINT");
    await seen("stopping");
    child.kill("SIGINT");
    child.stdin.end("removed\n");
    expect(await ended).toEqual([0, null]);
    expect(printed).toContain("removed, interrupted");
  });

  it("starts and compares nothing once the check stops, naming only the runs it cut off",
     async () => {
    const dir = mkdtempSync(join(tmpdir(), "record-"));
    const shown: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((text) => { shown.push(text); });
    try {
      const stopped = new AbortController();
      stopped.abort("timed out" satisfies Stopped);
      expect(await recordRan("a run", [process.execPath, "-e", ""], dir, join(dir, "run.log"),
                             stopped.signal)).toBeNull();
      expect(existsSync(join(dir, "run.log"))).toBe(false);
      // Each side's vitest lists one test and runs it, but its doors run never ends.
      const sides = ["base", "head"].map((label) => {
        const platform = join(dir, label);
        for (const folder of ["doors", "owner", "node_modules/.bin", "out"]) {
          mkdirSync(join(platform, folder), { recursive: true });
        }
        writeFileSync(join(platform, "package.json"), JSON.stringify({ name: label }));
        writeFileSync(join(platform, "node_modules/.bin/vitest"), [
          "#!/usr/bin/env node",
          "const fs = require('node:fs'); const path = require('node:path');",
          "const step = `${path.basename(process.cwd())} ${process.argv[2]}`;",
          "fs.appendFileSync(path.join(process.cwd(), '..', 'started'), step + '\\n');",
          "if (step === 'doors run') { setInterval(() => {}, 1000); }",
          "else if (process.argv[2] === 'list') {",
          "  const json = process.argv.find((arg) => arg.startsWith('--json='));",
          "  fs.writeFileSync(json.slice('--json='.length), JSON.stringify([{ name: 'a door' }]));",
          "}",
        ].join("\n"));
        chmodSync(join(platform, "node_modules/.bin/vitest"), 0o755);
        return { platform, out: join(platform, "out"), label };
      });
      const started = (side: { platform: string }) => existsSync(join(side.platform, "started"))
        ? readFileSync(join(side.platform, "started"), "utf8") : "";
      const stop = new AbortController();
      const watchers = sides.map((side) => watch(side.platform, () => {
        if (sides.every((each) => started(each).includes("doors run"))) {
          stop.abort("timed out" satisfies Stopped);
        }
      }));
      try {
        expect(await recordCompare(sides[0]!, sides[1]!, shardOf("1/1"), new Set(), stop.signal))
          .toEqual(["the base doors recorders' run timed out (its log is above)",
                    "the head doors recorders' run timed out (its log is above)",
                    "the check timed out, so it compared no recorder"]);
      } finally {
        watchers.forEach((watcher) => watcher.close());
      }
      expect(sides.map(started)).toEqual(["doors list\ndoors run\n", "doors list\ndoors run\n"]);
      expect(shown.filter((text) => /\b(?:owner|rpc|rv)\b/.test(text))).toEqual([]);
    } finally {
      log.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("loads on the bare checkout its job runs it on: its check imports no package", () => {
    // The job installs nothing before `record:check`; the check installs each tree itself.
    expect(packagesOf("ci/record.ts")).toEqual([]);
    expect(packagesOf("ci/project.ts")).toContain("@cloudflare/vitest-plugin");
  });

  it("records a diff that touches any platform file but prose", () => {
    for (const path of ["platform/contract/doors.json", "platform/doors/wrangler.jsonc",
                        "platform/ci/workerd.ts", "platform/package-lock.json",
                        "platform/owner/test/support.ts", "platform/owner/src/owner-do.ts"]) {
      expect(RECORDED.test(path), path).toBe(true);
    }
    for (const path of ["platform/README.md", "docs/architecture.md", "scripts/x.py"]) {
      expect(RECORDED.test(path), path).toBe(false);
    }
  });

  it("deals each test either side lists to one shard, as many to each, of each block", () => {
    const block = (name: string, size: number) =>
      Array.from({ length: size }, (_, i) => `${name} > door d${i}`);
    const base = [...block("rpc: every door", 90), ...block("rv rpc: admission", 41)];
    const head = [...base.slice(3), ...block("rv rpc: the table's doors", 57), "rpc: a new door"];
    const every = new Set([...base, ...head]);
    for (const count of [1, 4, 6, 7]) {
      const shards = Array.from({ length: count }, (_, i) => shardOf(`${i + 1}/${count}`));
      const dealtTo = shards.map((shard) => dealt([...base, ...head], shard));
      expect(dealtTo.flat().sort()).toEqual([...every].sort());
      expect(shards.map((shard) => dealt([...head].reverse().concat(base), shard)))
        .toEqual(dealtTo);
      for (const prefix of ["", "rpc: every door >", "rv rpc: admission >"]) {
        const per = dealtTo.map((names) => names.filter((name) => name.startsWith(prefix)).length);
        expect(Math.max(...per) - Math.min(...per), `${count} shards of ${prefix}: ${per}`)
          .toBeLessThanOrEqual(1);
      }
    }
    for (const bad of ["0/4", "5/4", "4", "a/b"]) {
      expect(() => shardOf(bad), bad).toThrow();
    }
  });
});

describe("required-tests", () => {
  const RESULTS = { PLATFORM_RESULT: "${{ needs.platform-tests.result }}",
                    CHECKS_RESULT: "${{ needs.platform-checks.result }}",
                    APP_RESULT: "${{ needs.platform-app.result }}",
                    SIZES_RESULT: "${{ needs.platform-sizes.result }}",
                    RECORDERS_RESULT: "${{ needs.platform-recorders.result }}",
                    PROCESS_RESULT: "${{ needs.process.result }}",
                    SITE_RESULT: "${{ needs.site.result }}" };

  it("needs the platform's jobs, the process leg and the site, each run on every event and never " +
     "allowed to fail", () => {
    const jobs = tests().jobs;
    const agg = jobs["required-tests"];
    expect(agg.if).toBe("always()");
    expect(agg["continue-on-error"]).toBeUndefined();
    for (const name of [...LEG_JOBS, "platform-app", "platform-sizes", "platform-recorders",
                        "process", "site"]) {
      expect(agg.needs).toContain(name);
      expect(jobs[name].if, `${name} must run on every event`).toBeUndefined();
      expect(jobs[name].needs, `${name} must wait on no other job`).toBeUndefined();
      expect(jobs[name]["continue-on-error"]).toBeUndefined();
      for (const each of jobs[name].steps) {
        expect(each.if, `a step of ${name} is conditional`).toBeUndefined();
        expect(each["continue-on-error"]).toBeUndefined();
      }
    }
  });

  it("fails unless every one of them succeeded, by running the gate step's own script", () => {
    const steps: Data[] = tests().jobs["required-tests"].steps;
    const gate = steps.filter((each) => "PLATFORM_RESULT" in (each.env ?? {}));
    expect(gate).toHaveLength(1);
    expect(gate[0].if).toBeUndefined();
    expect(gate[0]["continue-on-error"]).toBeUndefined();
    expect(gate[0].env).toEqual(RESULTS);
    const names = Object.keys(RESULTS);
    const results = ["success", "failure", "skipped", "cancelled", ""];
    const status = (values: string[]): number | null => spawnSync("bash", ["-s"], {
      input: names.map((name, i) => `${name}=${values[i]}\n`).join("") + gate[0].run,
    }).status;
    // Every pair of results at every value, the rest succeeding: 525 runs of the script.
    for (let a = 0; a < names.length; a++) {
      for (let b = a + 1; b < names.length; b++) {
        for (const first of results) {
          for (const second of results) {
            const values = names.map((_, i) => (i === a ? first : i === b ? second : "success"));
            const passed = first === "success" && second === "success";
            expect(status(values), `${names[a]}=${first} ${names[b]}=${second}`)
              .toBe(passed ? 0 : 1);
          }
        }
      }
    }
    expect(status(names.map(() => "failure"))).toBe(1);
  });
});

describe("process", () => {
  const INSTALL = "pip install -r scripts/process-requirements.txt";
  const PYTEST = "python -m pytest --noconftest -q -p no:cacheprovider";

  /** Each way the leg could run something other than the process's tests, whole. */
  function processProblems(job: Data): string[] {
    const found: string[] = [];
    if (!keyed(job, ["name", "runs-on", "steps", "timeout-minutes"])) {
      found.push("process carries keys that may change what it runs: " +
                 Object.keys(job ?? {}).sort().join(", "));
    }
    if (job?.name !== "process" || job?.["runs-on"] !== "ubuntu-latest") {
      found.push("process is one job named process, on the plain runner");
    }
    const steps: Data[] = job?.steps ?? [];
    const shapes = [["uses"], ["uses", "with"], ["run"], ["run"]];
    if (steps.length !== shapes.length || !shapes.every((shape, at) => keyed(steps[at], shape))) {
      found.push("process's steps are checkout, setup-python, the install and pytest, each " +
                 `alone: ${steps.map((each) => Object.keys(each).sort().join(",")).join(" | ")}`);
      return found;
    }
    if (steps[2].run !== INSTALL) {
      found.push(`process installs its own requirements and nothing else: ${steps[2].run}`);
    }
    const words = String(steps[3].run).trim().split(/\s+/);
    const flags = PYTEST.split(" ").length;
    if (words.slice(0, flags).join(" ") !== PYTEST) {
      found.push(`process runs plain pytest with no conftest: ${words.slice(0, flags).join(" ")}`);
    }
    const targets = words.slice(flags).join(" ");
    if (targets !== "scripts/tests") {
      found.push(`process runs scripts/tests alone: ${targets}`);
    }
    return found;
  }

  it("runs the process's own tests with plain pytest and nothing of the old stack", () => {
    expect(processProblems(tests().jobs.process)).toEqual([]);
    // pytest and a YAML reader: nothing that installs the old stack's package.
    const wanted = readFileSync(join(REPO, "scripts", "process-requirements.txt"), "utf8")
      .split("\n").filter((line) => line.trim() !== "" && !line.startsWith("#"));
    expect(wanted.map((line) => line.split(/[<>=!~ ]/)[0])).toEqual(["pytest", "pyyaml"]);
  });

  type Mutation = (job: Data) => void;
  const mutations: Record<string, Mutation> = {
    "job if": (job) => { job.if = "github.event_name != 'pull_request'"; },
    "job continue-on-error": (job) => { job["continue-on-error"] = true; },
    "waits on the selection": (job) => { job.needs = "select"; },
    "installs the old stack": (job) => { job.steps[2].run = "pip install -e '.[dev]'"; },
    "pytest swallowed": (job) => { job.steps[3].run += " || true"; },
    "loads the old stack's conftest": (job) => {
      job.steps[3].run = job.steps[3].run.replace("--noconftest ", "");
    },
    "a step shell that runs nothing": (job) => { job.steps[3].shell = "true {0}"; },
    "a test from elsewhere": (job) => { job.steps[3].run += " scripts/other_test.py"; },
    "no test of its own": (job) => { job.steps[3].run = PYTEST; },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    it(`catch the mutation: ${name}`, () => {
      const job = structuredClone(tests().jobs.process);
      mutate(job);
      expect(processProblems(job)).not.toEqual([]);
    });
  }
});
