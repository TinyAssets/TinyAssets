#!/usr/bin/env python3
"""React to a red Tests run on main: re-run once, then alarm.

The merge gate runs only what a diff can reach, so the whole surface runs on main
(every push, and the hourly schedule). A red main is acted on at once, so this runs
after every Tests run on main (.github/workflows/main-red.yml):

* Every job counts but `heavy-tests`, a known red baseline: most block no merge, so here is
  where their break is seen. A run with no gate (its one job a required check names,
  `docs/ops/merge-queue-ruleset.json`), or several, fails this loudly.
* First red attempt: re-run the failed jobs once. A flake costs one re-run.
* Still red: raise the alarm, naming the gate's job, then the run's other jobs that
  did not pass, each with its link.
  Nothing is reverted: it is fixed forward, or reverted by a person who has read
  the failure.
* Green on main's current head: close the alarm.

The alarm is one open issue labelled `main-red`, with a plain comment per event:
no @-mentions (every PR here is the founder's account).
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from ruleset_drift import REQUIRED_CHECKS

REPO_ROOT = Path(__file__).resolve().parent.parent
LABEL = "main-red"
GH_TIMEOUT = 120
#: The conclusions that say the code is red.
RED = ("failure", "timed_out")
#: The conclusions of a job that did not fail its run. Every other one, cancelled included
#: (GitHub's word for a job that hit its time limit), is a break the alarm names. This is the
#: set `queue_attempts.py`'s `_failed_jobs` reads as passed.
PASSED = ("success", "skipped", "neutral")
#: The job whose red is a known baseline, not news.
BASELINE = "heavy-tests"


# ---- the decision (pure) -----------------------------------------------------


def decide(*, attempt: int, required: str | None, head_is_main_tip: bool) -> str:
    """One of: none, close-alarm, rerun, alarm."""
    if required == "success":
        return "close-alarm" if head_is_main_tip else "none"
    if required not in RED:
        # cancelled / skipped / missing: no verdict about the code. A cancelled
        # required check is the re-run workflow's business, not a red main.
        return "none"
    return "rerun" if attempt < 2 else "alarm"


def verdict(gate: dict, jobs: list[dict]) -> str | None:
    """The gate's own unless it is green; then red if any job but the baseline did not pass.
    A run cancelled whole ends with its gate not green."""
    if gate["conclusion"] != "success":
        return gate["conclusion"]
    passed = all(job["conclusion"] in PASSED for job in jobs if job["name"] != BASELINE)
    return "success" if passed else "failure"


def render_body(*, sha: str, subject: str, run_url: str, gate: dict, jobs: list[dict]) -> str:
    """The alarm: the gate's job first, then the run's other jobs that did not pass."""
    others = [f"- [{job['name']}]({job['html_url']}): {job['conclusion']}" for job in jobs
              if job["conclusion"] not in PASSED and job is not gate]
    return "\n".join([
        f"<!-- main-red:{sha} -->",
        f"Tests went red on main at `{sha[:12]}` ({subject}) and stayed red "
        f"after one re-run: {run_url}",
        "",
        "The cause is not established, and nothing is reverted automatically. Fix it "
        "forward, or revert by hand once the failure has been read.",
        "",
        f"The gate: [{gate['name']}]({gate['html_url']}): {gate['conclusion']}",
        "",
        "The run's other jobs that did not pass:",
        *(others or ["- none"]),
    ]) + "\n"


# ---- I/O ---------------------------------------------------------------------


def _run(*cmd: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=REPO_ROOT, capture_output=True, text=True,
                          encoding="utf-8", errors="replace", check=check,
                          timeout=GH_TIMEOUT)


def _gh(*args: str) -> str:
    return _run("gh", *args).stdout


def attempt_jobs(repo: str, run_id: int, attempt: int) -> tuple[dict, list[dict]]:
    """The attempt's gate, its one job a required check names, and all its jobs.

    Raises unless exactly one job is the gate: a run with none, or several, has no verdict
    this reads, and must not pass for green or for no news.
    """
    out = _gh("api", "--paginate",
              f"repos/{repo}/actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100",
              "--jq", ".jobs[] | {name, conclusion, html_url}")
    jobs = [json.loads(line) for line in out.splitlines() if line.strip()]
    gate = [job for job in jobs if job["name"] in REQUIRED_CHECKS]
    if len(gate) != 1:
        raise RuntimeError(
            f"run {run_id}, attempt {attempt}, of {repo} has {len(gate)} jobs the required "
            f"checks {sorted(REQUIRED_CHECKS)} name, not one: "
            f"{[job['name'] for job in gate]} (docs/ops/merge-queue-ruleset.json)")
    return gate[0], jobs


def tip_conclusion(repo: str, tip: str) -> str | None:
    """The verdict on the newest completed main run (push/schedule) of ``tip``."""
    runs = json.loads(_gh(
        "api", f"repos/{repo}/actions/workflows/tests.yml/runs?head_sha={tip}"
        "&status=completed&per_page=20", "--jq",
        '[.workflow_runs[] | select(.head_branch == "main" and '
        '(.event == "push" or .event == "schedule")) | {id, run_attempt}]'))
    for run in sorted(runs, key=lambda run: run["id"], reverse=True):
        conclusion = verdict(*attempt_jobs(repo, run["id"], run["run_attempt"]))
        if conclusion == "success" or conclusion in RED:
            return conclusion
    return None


def _alarm(repo: str, body: str, sha: str) -> None:
    issues = json.loads(_gh("issue", "list", "-R", repo, "--label", LABEL, "--state", "open",
                            "--json", "number,body", "--limit", "5"))
    marker = f"<!-- main-red:{sha} -->"
    if issues:
        number = str(issues[0]["number"])
        if marker in (issues[0].get("body") or ""):
            return
        comments = _gh("api", "--paginate", f"repos/{repo}/issues/{number}/comments",
                       "--jq", ".[].body")
        if marker not in comments:
            _gh("issue", "comment", number, "-R", repo, "--body", body)
        return
    _gh("label", "create", LABEL, "-R", repo, "--force", "--color", "B60205",
        "--description", "Tests are red on main")
    _gh("issue", "create", "-R", repo, "--title", "Main is red",
        "--label", LABEL, "--body", body)


def _close_alarm(repo: str, sha: str, run_url: str) -> None:
    issues = json.loads(_gh("issue", "list", "-R", repo, "--label", LABEL, "--state", "open",
                            "--json", "number", "--limit", "5"))
    for issue in issues:
        _gh("issue", "close", str(issue["number"]), "-R", repo, "--comment",
            f"Tests are green on main again at `{sha[:12]}`: {run_url}")


def handle(repo: str, run_id: int, sha: str, event: str, attempt: int, run_url: str,
           dry_run: bool = False) -> str:
    latest = json.loads(_gh("api", f"repos/{repo}/actions/runs/{run_id}"))
    if latest["run_attempt"] > attempt:
        # The newer completion will deliver its own event. Do not rerun again
        # or interpret a pending attempt's missing conclusion as a verdict.
        return "defer" if latest["status"] != "completed" else "none"
    gate, jobs = attempt_jobs(repo, run_id, attempt)
    required = verdict(gate, jobs)
    main_tip = _run("git", "ls-remote", "origin", "refs/heads/main").stdout.split()[0]
    if sha != main_tip and tip_conclusion(repo, main_tip) == "success":
        return "none"
    action = decide(attempt=attempt, required=required, head_is_main_tip=(sha == main_tip))
    print(f"run {run_id} ({event}, attempt {attempt}) on {sha[:12]}: required={required} "
          f"-> {action}")
    if dry_run and action != "alarm":
        return action
    if action == "close-alarm":
        _close_alarm(repo, sha, run_url)
    elif action == "rerun":
        _gh("run", "rerun", str(run_id), "-R", repo, "--failed")
    elif action == "alarm":
        subject = _run("git", "log", "-1", "--format=%s", sha, check=False).stdout.strip() or sha
        body = render_body(sha=sha, subject=subject, run_url=run_url, gate=gate, jobs=jobs)
        if dry_run:
            print(body)
        else:
            _alarm(repo, body, sha)
    return action


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--repo", required=True)
    ap.add_argument("--run-id", type=int, required=True)
    ap.add_argument("--sha", required=True)
    ap.add_argument("--event", required=True)
    ap.add_argument("--attempt", type=int, required=True)
    ap.add_argument("--run-url", required=True)
    ap.add_argument("--dry-run", action="store_true",
                    help="decide and print, the alarm's body included; act on nothing")
    args = ap.parse_args()
    handle(args.repo, args.run_id, args.sha, args.event, args.attempt, args.run_url,
           args.dry_run)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
