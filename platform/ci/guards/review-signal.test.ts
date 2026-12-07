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
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { REPO } from "../paths";
import { actionFiles, type Data, workflow, workflowNames } from "../workflows";

const SIGNAL = "review-signal.yml";
const VERIFY = "./.github/actions/review-signal";
const TITLE = String.raw`github\.event\.workflow_run\.display_title`;
// `contains(fromJSON('[...]'), <title>)` and `<title> == '...'`, in a job's `if:`.
const ACTION_LIST = new RegExp(String.raw`fromJSON\('(\[[^']*\])'\),\s*${TITLE}`, "g");
const ACTION_ONE = new RegExp(String.raw`${TITLE}\s*==\s*'([a-z_]+)'`, "g");
const RUN_CODE = /github\.event\.workflow_run\.head_(?:sha|branch|repository)/;
// `owner/repo@sha`, or with a path: an action in a folder, or a reusable workflow.
const PINNED = /^[\w.-]+(?:\/[\w.-]+)+@[0-9a-f]{40}$/;
const LOCAL_WORKFLOW = "./.github/workflows/";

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

/** The repository's composite actions, parsed, by the path a step `uses:` them at. */
export function localActions(): Record<string, Data> {
  return Object.fromEntries(actionFiles().map((file) =>
    [`./${dirname(file)}`, parse(readFileSync(join(REPO, file), "utf8"))]));
}

/**
 * What a job runs by a tag that can move, or cannot find: its own `uses:` and its steps',
 * followed into a local composite action's steps and a local reusable workflow's jobs. A
 * local action of another kind (Docker, JavaScript) names what it runs where this cannot
 * hold it, so it is refused.
 */
function unpinned(job: Data, workflows: Record<string, Data>, composites: Record<string, Data>,
                  seen = new Set<string>()): string[] {
  const follow = (uses: string): string[] => {
    if (seen.has(uses)) return [];
    seen.add(uses);
    if (uses.startsWith(LOCAL_WORKFLOW)) {
      const called = workflows[uses.slice(LOCAL_WORKFLOW.length)];
      return called
        ? jobs(called).flatMap(([, each]) => unpinned(each, workflows, composites, seen))
        : [`${uses}, which does not exist`];
    }
    if (uses.startsWith("./")) {
      const action = composites[uses];
      if (!action) return [`${uses}, which does not exist`];
      if (action.runs?.using !== "composite") {
        return [`${uses}, a ${action.runs?.using} action, not a composite one`];
      }
      return (action.runs.steps ?? []).flatMap((step: Data) =>
        step.uses ? follow(String(step.uses)) : []);
    }
    return PINNED.test(uses) ? [] : [`${uses}, not a commit's SHA`];
  };
  return [job.uses, ...(job.steps ?? []).map((step: Data) => step.uses)]
    .filter((uses) => uses).flatMap((uses) => follow(String(uses)));
}

/** Every way the decisions and the signal fail the rule above. */
export function signalProblems(workflows: Record<string, Data>,
                               composites: Record<string, Data>): string[] {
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
    for (const [key, job] of jobs(data)) {
      for (const what of unpinned(job, workflows, composites)) {
        problems.push(`${file} job \`${key}\` runs ${what}`);
      }
    }
    for (const { key, index, step } of steps) {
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
  const actions = localActions();

  it("run after the signal, on main's copy, for exactly the actions it sends", () => {
    expect(decisions(workflows)).toEqual(
      ["auto-enroll-merge.yml", "queue-handoff.yml", "review.yml"]);
    expect(signalProblems(workflows, actions)).toEqual([]);
  });

  it("fail pull_request_target, a missed or surplus action, an unverified PR, the run's code, " +
     "a moving tag", () => {
    const changed = (change: (each: Record<string, Data>, action: Record<string, Data>) => void):
      string[] => {
      const copy = structuredClone(workflows);
      const actionsCopy = structuredClone(actions);
      change(copy, actionsCopy);
      return signalProblems(copy, actionsCopy);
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
    // Inside the composite action every decision's resolving job uses.
    expect(changed((each, action) => {
      action[VERIFY].runs.steps[0].uses = "actions/download-artifact@v4";
    })).toHaveLength(3);
    // A local Docker action names its image where the rule cannot follow it.
    expect(changed((each, action) => {
      action[VERIFY].runs = { using: "docker", image: "docker://alpine:latest" };
    })).toContain("queue-handoff.yml job `resolve` runs ./.github/actions/review-signal, " +
                  "a docker action, not a composite one");
    // A job-level reusable workflow: by a commit's SHA, by a tag, and a local one's own steps.
    const calls = (uses: string) => changed((each) => {
      each["queue-handoff.yml"].jobs.called = { needs: "resolve", uses };
    });
    expect(calls(`o/r/.github/workflows/x.yml@${"a".repeat(40)}`)).toEqual([]);
    expect(calls("o/r/.github/workflows/x.yml@v1")).toHaveLength(1);
    expect(changed((each) => {
      each["queue-handoff.yml"].jobs.called = { uses: "./.github/workflows/called.yml" };
      each["called.yml"] = { on: { workflow_call: null },
                             jobs: { run: { steps: [{ uses: "actions/checkout@v4" }] } } };
    })).toEqual(["queue-handoff.yml job `called` runs actions/checkout@v4, not a commit's SHA"]);
    expect(changed((each) => { delete each["auto-enroll-merge.yml"].jobs.resolve.if; }))
      .not.toEqual([]);
  });
});
