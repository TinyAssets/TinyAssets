/**
 * The desktop's signed release (`docs/decisions/untangle-2026-11/device-root-install.md` §13)
 * is signed and published by one workflow alone, by the founder's hand, and its signing can't
 * be skipped:
 * - `platform-desktop-release.yml` runs only by `workflow_dispatch` (publishing is outward:
 *   the files are public), in the main-only `production` environment that holds
 *   `TA_RELEASE_SIGNING_KEY`;
 * - its signing step runs `sign-release.mjs` with no `if:` and no `continue-on-error`, neither
 *   on the step nor on its job, and names none of the trials' overrides (another public half,
 *   base or Node base), so the committed `release-signing.pub.pem` is what it checks against;
 * - the release's files are built by `build-release.mjs` (esbuild) in a step of their own,
 *   and the key is in that signing step's environment alone, whose code loads no build tool:
 *   `sign-release.mjs` and what it imports reach neither esbuild nor the desktop's build;
 * - its job runs no code a dependency ships before the key is in scope, nor leaves the job's
 *   token where such code could take it, as `desktop-chat-release.yml` holds its own: every
 *   action pinned by its commit's SHA, the checkout keeping no token (`persist-credentials:
 *   false`), and every `npm ci` with `--ignore-scripts`;
 * - no other workflow runs the signer or publishes a `desktop-v` release. The root trials sign
 *   with throwaway keys on every pull request, and publish nothing.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { PLATFORM } from "../paths";
import { type Data, workflow, workflowNames, WORKFLOWS } from "../workflows";

const RELEASE = "platform-desktop-release.yml";
const SIGNER = "desktop/install/sign-release.mjs";
const BUILDER = "desktop/install/build-release.mjs";

/**
 * A module's imports: `import … from`, `export … from`, a bare `import`, `import()` and
 * `require()`.
 */
const IMPORTS = new RegExp(String.raw`^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']` +
  String.raw`|^\s*import\s+["']([^"']+)["']|\b(?:import|require)\(\s*["']([^"']+)["']\s*\)`,
                           "gm");

/**
 * Every module `entry` (a path from `platform/`) loads, by its path from `platform/`, and every
 * package it names: its own imports and theirs, followed through the repository's files.
 */
function loaded(entry: string): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) {
      return;
    }
    files.add(file);
    const text = readFileSync(join(PLATFORM, file), "utf8");
    for (const [, from, bare, called] of text.matchAll(IMPORTS)) {
      const named = from ?? bare ?? called!;
      if (named.startsWith(".")) {
        visit(resolve("/", dirname(file), named).slice(1));
      } else {
        packages.add(named);
      }
    }
  };
  visit(entry);
  return { files: [...files].sort(), packages: [...packages].sort() };
}

/** The steps of every job of `data` whose `run` holds `text`, with their job. */
function stepsRunning(data: Data, text: string): { job: Data; step: Data }[] {
  return Object.values(data.jobs as Record<string, Data>).flatMap((job) =>
    ((job.steps ?? []) as Data[]).filter((step) => String(step.run ?? "").includes(text))
      .map((step) => ({ job, step })));
}

describe("the desktop's signed release", () => {
  it("is signed by one dispatched workflow, in production, by a step nothing skips", () => {
    const data = workflow(RELEASE);
    expect(Object.keys(data.on)).toEqual(["workflow_dispatch"]);
    const signing = stepsRunning(data, SIGNER);
    expect(signing).toHaveLength(1);
    const { job, step } = signing[0]!;
    expect(job.environment).toBe("production");
    expect([job["continue-on-error"], step["continue-on-error"], step.if])
      .toEqual([undefined, undefined, undefined]);
    expect(String(step.run)).not.toMatch(/--public-key|--base|--node-base/);
    expect(step.env?.TA_RELEASE_SIGNING_KEY).toBe("${{ secrets.TA_RELEASE_SIGNING_KEY }}");
  });

  it("is built in a step of its own, and the key is in the signing step alone, which loads no " +
     "build tool", () => {
    const data = workflow(RELEASE);
    const building = stepsRunning(data, BUILDER);
    expect(building).toHaveLength(1);
    expect(String(building[0]!.step.run)).not.toMatch(/--public-key|--base|--node-base/);
    // The secret is named by the signing step's environment, and nowhere else in the file.
    const signing = stepsRunning(data, SIGNER)[0]!.step;
    const named = (value: unknown) =>
      JSON.stringify(value ?? null).includes("TA_RELEASE_SIGNING_KEY");
    expect(named(data.env)).toBe(false);
    for (const job of Object.values(data.jobs as Record<string, Data>)) {
      expect(named(job.env)).toBe(false);
      for (const step of job.steps as Data[]) {
        expect(named(step), step.name ?? step.uses).toBe(step === signing);
      }
    }
    const { files, packages } = loaded(SIGNER);
    expect(files).toContain("desktop/install/release.ts");
    expect(files.filter((file) => file.startsWith("desktop/build/"))).toEqual([]);
    expect(packages.filter((name) => /esbuild/.test(name))).toEqual([]);
    expect(packages.every((name) => name.startsWith("node:"))).toBe(true);
    // The builder does reach esbuild, through the desktop's build: the walk finds it.
    const built = loaded(BUILDER);
    expect(built.files).toContain("desktop/build/runner.mjs");
    expect(built.packages).toContain("esbuild");
  });

  it("is signed by a job that runs no dependency's scripts and keeps no token in its checkout",
     () => {
    const job = workflow(RELEASE).jobs.release;
    const steps = job.steps as Data[];
    const actions = steps.filter((step) => step.uses !== undefined);
    expect(actions.length).toBeGreaterThan(0);
    for (const step of actions) {
      expect(String(step.uses), "an action pinned by its commit's SHA")
        .toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
    const checkouts = actions.filter((step) => String(step.uses).startsWith("actions/checkout@"));
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0]!.with?.["persist-credentials"]).toBe(false);
    const installs = steps.filter((step) => /\bnpm (ci|install|i)\b/.test(String(step.run ?? "")));
    expect(installs.length).toBeGreaterThan(0);
    for (const step of installs) {
      expect(String(step.run), "an install with no scripts").toMatch(/--ignore-scripts\b/);
    }
  });

  it("is signed and published by no other workflow", () => {
    const others = workflowNames().filter((name) => name !== RELEASE)
      .filter((name) => {
        const text = readFileSync(join(WORKFLOWS, name), "utf8");
        return text.includes("sign-release") || /desktop-v/.test(text)
          || text.includes("TA_RELEASE_SIGNING_KEY");
      });
    expect(others).toEqual([]);
  });
});
