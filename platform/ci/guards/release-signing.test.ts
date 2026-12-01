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
 * - its job runs no code a dependency ships before the key is in scope, nor leaves the job's
 *   token where such code could take it, as `desktop-chat-release.yml` holds its own: every
 *   action pinned by its commit's SHA, the checkout keeping no token (`persist-credentials:
 *   false`), and every `npm ci` with `--ignore-scripts`;
 * - no other workflow runs the signer or publishes a `desktop-v` release. The root trials sign
 *   with throwaway keys on every pull request, and publish nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { type Data, workflow, workflowNames, WORKFLOWS } from "../workflows";

const RELEASE = "platform-desktop-release.yml";
const SIGNER = "desktop/install/sign-release.mjs";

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
