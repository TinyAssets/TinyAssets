"""main-red's decision: a red main is re-run once, then alarmed, and never reverted."""
from __future__ import annotations

import inspect
import json
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main_red  # noqa: E402


@pytest.mark.parametrize("required,attempt,tip,expected", [
    ("failure", 1, True, "rerun"),
    ("timed_out", 1, False, "rerun"),
    ("failure", 2, True, "alarm"),
    ("failure", 2, False, "alarm"),
    ("timed_out", 3, True, "alarm"),
    ("success", 1, True, "close-alarm"),
    ("success", 2, False, "none"),
    # No verdict about the code: cancelled, skipped, or no required job at all.
    ("cancelled", 2, True, "none"),
    ("skipped", 1, True, "none"),
    (None, 2, True, "none"),
])
def test_a_red_main_is_rerun_once_then_alarmed(required, attempt, tip, expected) -> None:
    assert main_red.decide(attempt=attempt, required=required,
                           head_is_main_tip=tip) == expected


def test_nothing_reverts() -> None:
    # The decision reads no parent and no event, so no merge can be named a cause, and
    # the script holds no way to push a branch or open a pull request.
    assert set(inspect.signature(main_red.decide).parameters) == {
        "attempt", "required", "head_is_main_tip"}
    source = inspect.getsource(main_red)
    for word in ('"revert"', '"checkout"', '"pr"', "REVERT_TOKEN", "x-access-token"):
        assert word not in source, word
    body = main_red.render_body(sha="a" * 40, subject="s", run_url="u", jobs=[])
    assert "nothing is reverted automatically" in body
    workflow = (Path(__file__).resolve().parents[2] / ".github" / "workflows"
                / "main-red.yml").read_text(encoding="utf-8")
    assert "secrets." not in workflow


def _job(name: str, conclusion: str) -> dict:
    return {"name": name, "conclusion": conclusion, "html_url": f"https://x/job/{name}"}


#: A required check (`docs/ops/merge-queue-ruleset.json`): the Tests run's gate.
GATE = "required-tests"
LEG = "platform-tests (owner, npm run test:workerd -w owner)"


@pytest.mark.parametrize("jobs,expected", [
    ([_job(GATE, "failure"), _job(LEG, "failure")], "failure"),
    ([_job(GATE, "timed_out")], "timed_out"),
    ([_job(GATE, "success")], "success"),
    ([_job(GATE, "cancelled")], "cancelled"),
    # A red job that is no required check is no verdict, and neither is a run without one.
    ([_job(GATE, "success"), _job("heavy-tests", "failure")], "success"),
    ([_job(LEG, "failure")], None),
])
def test_only_the_jobs_the_ruleset_requires_give_the_verdict(jobs, expected) -> None:
    assert main_red.required_conclusion(jobs) == expected


def test_the_alarm_names_each_failed_job_with_its_link(monkeypatch, capsys) -> None:
    sha = "a" * 40
    jobs = [_job(GATE, "failure"), _job(LEG, "timed_out"), _job("platform-checks", "success"),
            _job("heavy-tests", "cancelled")]
    answers = {"repos/o/r/actions/runs/7": json.dumps({"run_attempt": 2, "status": "completed"}),
               "repos/o/r/actions/runs/7/attempts/2/jobs": "\n".join(map(json.dumps, jobs))}
    monkeypatch.setattr(main_red, "_gh", lambda *args: answers[
        next(arg.split("?")[0] for arg in args if arg.startswith("repos/"))])
    monkeypatch.setattr(main_red, "_run", lambda *cmd, check=True: subprocess.CompletedProcess(
        cmd, 0, stdout=f"{sha}\trefs/heads/main\n" if "ls-remote" in cmd else "a subject\n"))
    posted: list[str] = []
    monkeypatch.setattr(main_red, "_alarm", lambda repo, body, at: posted.append(body))

    assert main_red.handle("o/r", 7, sha, "push", 2, "https://x/run/7", dry_run=True) == "alarm"
    assert posted == [] and "Failed jobs:" in capsys.readouterr().out
    assert main_red.handle("o/r", 7, sha, "push", 2, "https://x/run/7") == "alarm"
    [body] = posted
    assert f"`{sha[:12]}` (a subject)" in body and "https://x/run/7" in body
    assert body.endswith("Failed jobs:\n"
                         f"- [{GATE}](https://x/job/{GATE})\n"
                         f"- [{LEG}](https://x/job/{LEG})\n")
