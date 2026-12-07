/**
 * Every decision about a pull request runs on `workflow_run`, after review-signal.yml names the
 * PR (docs/decisions/untangle-2026-11/actions-target.md). Since 2026-12-02 GitHub starts a
 * `pull_request_target` run in a public repository only when an Actions setting allows it,
 * and every such run here ended in `startup_failure`; `pull_request` runs the PR's own copy
 * of a workflow, so only `workflow_run` runs main's copy with a token or environment that
 * can act. The signal is the PR's own copy, so a decision takes from it only a PR number,
 * checked against the signal run's own branch (`.github/actions/review-signal`), and it never
 * runs the PR's code, nor an action by a tag its owner can move: each holds a write token.
 */
import { describe, expect, it } from "vitest";

import { type Data, workflow, workflowNames } from "../workflows";

const SIGNAL = "review-signal.yml";
const VERIFY = "./.github/actions/review-signal";
const TITLE = String.raw`github\.event\.workflow_run\.display_title`;
// `contains(fromJSON('[...]'), <title>)` and `<title> == '...'`, in a job's `if:`.
const ACTION_LIST = new RegExp(String.raw`fromJSON\('(\[[^']*\])'\),\s*${TITLE}`, "g");
const ACTION_ONE = new RegExp(String.raw`${TITLE}\s*==\s*'([a-z_]+)'`, "g");
const RUN_CODE = /github\.event\.workflow_run\.head_(?:sha|branch|repository)/;
const PINNED = /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/;

function triggers(data: Data): Record<string, Data> {
  const on = data.on;
  if (typeof on === "string") return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((event) => [event, null]));
  return on ?? {};
}

function jobs(data: Data): [string, Data][] {
  return Object.entries<Data>(data.jobs ?? {});
}

/** The pull request actions a decision's jobs start for, read from their `if:`s. */
export function actionsTaken(data: Data): string[] {
  const found = new Set<string>();
  for (const [, job] of jobs(data)) {
    const text = String(job.if ?? "");
    for (const match of text.matchAll(ACTION_LIST)) {
      for (const action of JSON.parse(match[1]!)) found.add(action);
    }
    for (const match of text.matchAll(ACTION_ONE)) found.add(match[1]!);
  }
  return [...found].sort();
}

/** The workflows (by file) that run after the signal. */
export function decisions(workflows: Record<string, Data>): string[] {
  const name = workflows[SIGNAL]?.name;
  return Object.keys(workflows).filter((file) =>
    (triggers(workflows[file]).workflow_run?.workflows ?? []).includes(name)).sort();
}

/** Every way the decisions and the signal fail the rule above. */
export function signalProblems(workflows: Record<string, Data>): string[] {
  const problems: string[] = [];
  for (const [file, data] of Object.entries(workflows)) {
    if ("pull_request_target" in triggers(data)) {
      problems.push(`${file} starts on pull_request_target, which GitHub does not start here`);
    }
  }
  const signal = workflows[SIGNAL];
  if (!signal) return [...problems, `${SIGNAL} is missing`];
  if (JSON.stringify(signal.permissions) !== "{}"
      || jobs(signal).some(([, job]) => "permissions" in job)) {
    problems.push(`${SIGNAL} runs the PR's own copy, so it holds no permissions`);
  }
  const taken = new Set<string>();
  for (const file of decisions(workflows)) {
    const data = workflows[file];
    const actions = actionsTaken(data);
    actions.forEach((action) => taken.add(action));
    if (actions.length === 0) {
      problems.push(`${file} names no pull request action it starts for`);
    }
    const steps = jobs(data).flatMap(([key, job]) =>
      (job.steps ?? []).map((step: Data, index: number) => ({ key, index, step })));
    if (!steps.some(({ step }) => step.uses === VERIFY)) {
      problems.push(`${file} takes no PR from ${VERIFY}, which checks the signal`);
    }
    for (const { key, index, step } of steps) {
      const uses = String(step.uses ?? "");
      if (uses && !uses.startsWith("./") && !PINNED.test(uses)) {
        problems.push(`${file} job \`${key}\` step ${index + 1} uses ${uses}, not a commit's SHA`);
      }
      const from = JSON.stringify({ ref: step.with?.ref, repo: step.with?.repository });
      if (String(step.uses ?? "").startsWith("actions/checkout@") && RUN_CODE.test(from)) {
        problems.push(`${file} job \`${key}\` step ${index + 1} checks out the signal run's code`);
      }
    }
  }
  const sent = [...(triggers(signal).pull_request?.types ?? [])].sort();
  const takenList = [...taken].sort();
  if (JSON.stringify(sent) !== JSON.stringify(takenList)) {
    problems.push(`${SIGNAL} sends ${sent.join(", ")}; its decisions take ${takenList.join(", ")}`);
  }
  return problems;
}

describe("decisions about a pull request", () => {
  const workflows = Object.fromEntries(workflowNames().map((file) => [file, workflow(file)]));

  it("run after the signal, on main's copy, for exactly the actions it sends", () => {
    expect(decisions(workflows)).toEqual(
      ["auto-enroll-merge.yml", "queue-handoff.yml", "review.yml"]);
    expect(signalProblems(workflows)).toEqual([]);
  });

  it("fail pull_request_target, a missed or surplus action, an unverified PR, the run's code, " +
     "a moving tag", () => {
    const changed = (change: (each: Record<string, Data>) => void): string[] => {
      const copy = structuredClone(workflows);
      change(copy);
      return signalProblems(copy);
    };
    expect(changed((each) => {
      triggers(each["tests.yml"]).pull_request_target = { types: ["opened"] };
    })).toHaveLength(1);
    expect(changed((each) => {
      each[SIGNAL].on.pull_request.types.push("closed");
    })).toHaveLength(1);
    expect(changed((each) => {
      each[SIGNAL].on.pull_request.types = each[SIGNAL].on.pull_request.types
        .filter((type: string) => type !== "dequeued");
    })).toHaveLength(1);
    expect(changed((each) => { each[SIGNAL].permissions = { contents: "read" }; }))
      .toHaveLength(1);
    expect(changed((each) => {
      for (const [, job] of jobs(each["queue-handoff.yml"])) {
        job.steps = (job.steps ?? []).filter((step: Data) => step.uses !== VERIFY);
      }
    })).toHaveLength(1);
    expect(changed((each) => {
      each["review.yml"].jobs.decide.steps[0].with.ref =
        "${{ github.event.workflow_run.head_sha }}";
    })).toHaveLength(1);
    expect(changed((each) => {
      each["queue-handoff.yml"].jobs.handoff.steps[1].uses = "actions/setup-python@v5";
    })).toHaveLength(1);
    expect(changed((each) => { delete each["auto-enroll-merge.yml"].jobs.resolve.if; }))
      .not.toEqual([]);
  });
});
