"""The queue-attempt cap counts a removal only when its run failed a test the diff selected.

`scripts/queue_attempts.py` (drift audit F3): vitest ids against whether the diff touches
`platform/`; anything it cannot read counts.
The old suite's pytest ids count against the run's own selection.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

# The checkout's root, wherever the file sits.
_ROOT = next(at for at in Path(__file__).resolve().parents if (at / "AGENTS.md").is_file())
sys.path.insert(0, str(_ROOT / "scripts"))

import queue_attempts as qa  # noqa: E402


def test_vitest_failures_are_read_from_a_jobs_log() -> None:
    owner = "\n".join([
        "2026-11-04T18:06:59.3960436Z \x1b[31m⎯⎯ Failed Tests 2 ⎯⎯\x1b[39m",
        "2026-11-04T18:06:59.3962713Z \x1b[41m\x1b[1m FAIL \x1b[22m\x1b[49m \x1b[30m\x1b[45m"
        " workerd \x1b[49m\x1b[39m test/archive-mail.test.ts\x1b[2m > \x1b[22msegments"
        "\x1b[2m > \x1b[22mare streamed (review N5)",
        "2026-11-04T18:06:59.3962800Z  FAIL  test/boot.test.ts [ test/boot.test.ts ]",
    ])
    assert qa.job_failures("platform-tests (owner, npm run test:workerd -w owner)", owner) == [
        "platform/owner/test/archive-mail.test.ts > segments > are streamed (review N5)",
        "platform/owner/test/boot.test.ts",
    ]


VITEST = "platform/owner/test/a.test.ts > s > n"
LEG = "platform-tests (owner, npm run test:workerd -w owner)"
#: A required check (`docs/ops/merge-queue-ruleset.json`): the Tests run's gate.
GATE = "required-tests"


@pytest.mark.parametrize("jobs, changed, counts", [
    # A vitest failure counts only when the diff touches platform/.
    ({LEG: [VITEST], GATE: []}, ["docs/a.md"], False),
    ({LEG: [VITEST], GATE: []}, ["platform/doors/x.ts"], True),
    # Fail closed: a failed job that names no test, only the gate, unreadable data.
    ({LEG: [VITEST], "platform-app": []}, ["docs/a.md"], True),
    ({GATE: []}, ["docs/a.md"], True),
    ({LEG: [VITEST]}, None, True),
])
def test_a_removal_counts_only_when_it_failed_a_test_the_diff_selected(
        jobs, changed, counts) -> None:
    assert qa.attempt_counts(jobs, stopped=set(),
                             selection=None,
                             changed=changed)[0] is counts


def test_the_old_suites_pytest_ids_count_by_the_runs_selection(monkeypatch) -> None:
    shard = "\n".join([
        "2026-11-04T11:53:17.5136093Z ",
        "2026-11-04T11:53:17.5136100Z **Not this PR's (1):** retried with the patch",
        "2026-11-04T11:53:17.5136200Z - `tests/test_router.py::test_flaky`: a flake",
        "2026-11-04T11:53:17.5138336Z **FAILED — this PR introduces test failures that "
        "`main` does not have.**",
        "2026-11-04T11:53:17.5138589Z ",
        "2026-11-04T11:53:17.5138876Z - `tests/test_owner_router.py::test_box[False]`",
        "2026-11-04T11:53:17.5138900Z ",
        "2026-11-04T11:53:17.5138950Z **FAILED — quarantined tests are passing now. Delete:**",
        "2026-11-04T11:53:17.5139000Z - `tests/test_stale.py::test_passing`",
    ])
    assert qa.job_failures("required-tests shard 4/6", shard) == [
        "tests/test_owner_router.py::test_box[False]"]
    pytest_id, shard_job = "tests/test_router.py::test_x", "required-tests shard 4/6"
    for jobs, changed, selection, counts in [
        # A pytest failure counts when its file is in the run's selection, or that is ALL.
        ({shard_job: [pytest_id]}, ["platform/x.ts"], ["tests/test_other.py"], False),
        ({shard_job: [pytest_id]}, ["platform/x.ts"], ["tests/test_router.py"], True),
        ({shard_job: [pytest_id]}, ["tinyassets/x.py"], None, True),
        # One selected failure among unselected ones counts.
        ({LEG: [VITEST], shard_job: [pytest_id]}, ["platform/x.ts"], ["tests/test_other.py"],
         True),
    ]:
        assert qa.attempt_counts(jobs, stopped=set(), selection=selection,
                                 changed=changed)[0] is counts, (jobs, changed, selection)

    def bad_selection(repo, run):
        raise UnicodeDecodeError("utf-8", bytes([255]), 0, 1, "not utf-8")

    # An unreadable selection counts.
    _evidence(monkeypatch)
    monkeypatch.setattr(qa, "_selection", bad_selection)
    assert qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")[0] is True


def _run_44079286405(monkeypatch, shard_step: str, shard_log: str):
    """Merge group run 44079286405 as the API answers: shard 5/6 failed, then the gate."""
    listing = "\n".join([
        '{"id": 134025918203, "name": "required-tests shard 5/6", '
        f'"failed_step": "{shard_step}"}}',
        '{"id": 134028557126, "name": "required-tests", '
        '"failed_step": "Decide the gate over this entry\'s selection"}',
    ])
    logs = {
        "134025918203": shard_log,
        "134028557126": "2026-11-17T12:08:10.9604694Z - missing shard(s) [5] of 6: "
                        "no manifest uploaded\n",
    }
    monkeypatch.setattr(qa, "_gh", lambda *args: (
        logs[args[1].split("/")[-2]] if args[1].endswith("/logs") else listing))
    jobs, stopped = qa._failed_jobs("o/r", 44079286405)
    return qa.attempt_counts(jobs, stopped=stopped,
                             selection=None,
                             changed=["platform/owner/src/a.ts"])


def test_a_job_whose_first_failed_step_is_githubs_own_failed_no_test(monkeypatch) -> None:
    # The shard, stopped in GitHub's own checkout step, failed no test.
    assert _run_44079286405(monkeypatch, "Run actions/checkout@v4", "")[0] is False
    # It still counts when nothing shows the tests never started: a step of the
    # workflow's own failed, and the runner's log names no test.
    assert _run_44079286405(monkeypatch, "Install", "")[0] is True


def test_a_shard_whose_image_build_was_refused_failed_no_test(monkeypatch) -> None:
    # #5678's removal counted for this run: the registry's 429, before any test ran.
    refused = "\n".join([
        "2026-11-17T12:03:19.0956616Z #2 ERROR: unexpected status from HEAD request to "
        "https://mirror.gcr.io/v2/library/python/manifests/3.11-slim: 429 Too Many Requests",
        f"2026-11-17T12:04:59.1442447Z {qa.NO_TEST_RAN} mirror.gcr.io was still busy "
        "after 4 attempts: 429 Too Many Requests",
        "2026-11-17T12:04:59.1542537Z ##[error]Process completed with exit code 1.",
    ])
    counts, failing, why = _run_44079286405(monkeypatch, "Run this shard of the selection",
                                            refused)
    assert (counts, failing) == (False, []) and "stopped before any test ran" in why
    # Without the oracle's line, the runner's log names no test, and it counts.
    assert _run_44079286405(monkeypatch, "Run this shard of the selection",
                            refused.replace(qa.NO_TEST_RAN, "[oracle]"))[0] is True


def test_the_removals_own_run_is_this_queue_entrys_newest_failed_one() -> None:
    runs = [
        # The previous queue entry's failure: before this enqueue, never read (S2).
        {"id": 1, "head_branch": "gh-readonly-queue/main/pr-7-aaa", "conclusion": "failure",
         "created_at": "2026-11-04T10:00:00Z"},
        {"id": 2, "head_branch": "gh-readonly-queue/main/pr-7-bbb", "conclusion": "failure",
         "created_at": "2026-11-04T11:00:00Z"},
        {"id": 3, "head_branch": "gh-readonly-queue/main/pr-7-ccc", "conclusion": "failure",
         "created_at": "2026-11-04T13:00:00Z"},
        {"id": 4, "head_branch": "gh-readonly-queue/main/pr-8-bbb", "conclusion": "failure",
         "created_at": "2026-11-04T11:30:00Z"},
        {"id": 5, "head_branch": "gh-readonly-queue/main/pr-7-ddd", "conclusion": "success",
         "created_at": "2026-11-04T11:40:00Z"},
    ]
    events = [{"event": "added_to_merge_queue", "created_at": "2026-11-04T09:59:00Z"},
              {"event": "added_to_merge_queue", "created_at": "2026-11-04T10:50:00Z"},
              {"event": "added_to_merge_queue", "created_at": "2026-11-04T12:30:00Z"}]
    queued = qa.queued_at(events, "2026-11-04T12:00:00Z")
    assert queued == "2026-11-04T10:50:00Z"
    assert qa.removal_run(runs, 7, queued, "2026-11-04T12:00:00Z") == 2
    assert qa.removal_run(runs, 9, queued, "2026-11-04T12:00:00Z") is None
    # Removed by another check, or before Tests concluded: this entry has no failed
    # Tests run, and the previous entry's run 1 is not read in its place.
    assert qa.removal_run(runs[:1] + runs[4:], 7, queued, "2026-11-04T12:00:00Z") is None
    assert qa.queued_at(events, "2026-11-04T09:00:00Z") is None


def _evidence(monkeypatch) -> None:
    """A removal's evidence, read in full: one queue entry's run failed one vitest test."""
    monkeypatch.setattr(qa, "_timeline", lambda repo, number: [
        {"event": "added_to_merge_queue", "created_at": "2026-11-04T11:00:00Z"}])
    monkeypatch.setattr(qa, "_runs", lambda repo, since: [
        {"id": 3, "head_branch": "gh-readonly-queue/main/pr-7-c", "conclusion": "failure",
         "created_at": "2026-11-04T11:01:00Z"}])
    monkeypatch.setattr(qa, "_failed_jobs", lambda repo, run: ({
        "platform-tests (owner, x -w owner)": ["platform/owner/a.test.ts > s"]}, set()))
    monkeypatch.setattr(qa, "_changed", lambda repo, number: ["docs/a.md"])


def test_a_removal_whose_evidence_cannot_be_read_counts(monkeypatch) -> None:
    def boom(*args):
        raise subprocess.CalledProcessError(1, ["gh"], stderr="HTTP 502")

    monkeypatch.setattr(qa, "_gh", boom)
    counts, run, _, why = qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")
    assert counts is True and run is None and "could not be read" in why

    _evidence(monkeypatch)
    monkeypatch.setattr(qa, "_selection", lambda repo, run: None)
    # Read in full, the removal does not count: the vitest test is unselected.
    assert qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")[0] is False
    # The PR's files list may be cut at the API's 3000: the diff is unknown, so it counts.
    monkeypatch.setattr(qa, "_changed", lambda repo, number: qa.changed_paths(
        [{"filename": f"docs/f{i}.md"} for i in range(qa.FILES_API_CAP)]))
    assert qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")[0] is True
    monkeypatch.setattr(qa, "_changed", lambda repo, number: ["docs/a.md"])
    # No enqueue before the removal: counts.
    monkeypatch.setattr(qa, "_timeline", lambda repo, number: [])
    assert qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")[0] is True
    monkeypatch.setattr(qa, "_timeline", lambda repo, number: [
        {"event": "added_to_merge_queue", "created_at": "2026-11-04T11:00:00Z"}])
    # No run at all, or only an earlier entry's run: counts.
    for runs in ([], [{"id": 2, "head_branch": "gh-readonly-queue/main/pr-7-b",
                       "conclusion": "failure", "created_at": "2026-11-04T10:30:00Z"}]):
        monkeypatch.setattr(qa, "_runs", lambda repo, since, runs=runs: runs)
        assert qa.classify_removal("o/r", 7, "2026-11-04T12:00:00Z")[0] is True


def test_the_files_list_names_old_and_new_paths_and_refuses_a_full_page() -> None:
    files = [{"filename": "platform/x.ts", "previous_filename": "tinyassets/x.py"},
             {"filename": "docs/a.md", "previous_filename": None}]
    assert qa.changed_paths(files) == ["docs/a.md", "platform/x.ts", "tinyassets/x.py"]
    assert qa.changed_paths([{"filename": "a"}] * (qa.FILES_API_CAP - 1)) == ["a"]
    assert qa.changed_paths([{"filename": "a"}] * qa.FILES_API_CAP) is None


def test_a_not_counted_removal_never_moves_the_head_toward_the_cap(monkeypatch) -> None:
    head = "a" * 40
    removals = iter(["2026-11-04T10:00:00Z", "2026-11-04T11:00:00Z", "2026-11-04T12:00:00Z"])
    verdicts = iter([False, True, True])
    state = {"removal": None, "comments": [], "calls": []}

    def fetch(repo, number):
        return {"state": "OPEN", "headRefOid": head, "labels": {"nodes": []},
                "timelineItems": {"nodes": [{"createdAt": state["removal"],
                                             "reason": "failed_checks"}]}}

    def gh(*args):
        state["calls"].append(args)
        if args[:2] == ("pr", "comment"):
            state["comments"].append({"id": len(state["comments"]), "body": args[-1]})
        elif args[:3] == ("api", "-X", "PATCH"):
            state["comments"][int(args[3].rsplit("/", 1)[1])]["body"] = args[-1][len("body="):]
        return ""

    monkeypatch.setattr(qa, "fetch_pr", fetch)
    monkeypatch.setattr(qa, "_comments", lambda repo, number: list(state["comments"]))
    monkeypatch.setattr(qa, "_gh", gh)
    def classify(repo, number, at):
        # The removal is in the ledger, as counted, before any evidence is read (S1).
        assert f"<!-- attempt {head} {at} -->" in state["comments"][0]["body"]
        return next(verdicts), 41, ["platform/owner/test/a.test.ts > s > n"], "why"

    monkeypatch.setattr(qa, "classify_removal", classify)

    def dequeue() -> bool:
        state["removal"] = next(removals)
        state["calls"].clear()
        qa.handoff("o/r", 7, head, settle_seconds=0)
        return any(call[:2] == ("pr", "edit") for call in state["calls"])

    assert dequeue() is False  # not counted
    assert dequeue() is False  # counted: 1 of 2
    ledger = qa.parse_ledger(state["comments"][0]["body"])
    assert {k: len(v) for k, v in ledger[head].items()} == {"attempt": 1, "not-counted": 1}
    assert dequeue() is True   # counted: 2 of 2, handed off
    assert any(qa.RECORD_MARKER.format(head=head) in c["body"] for c in state["comments"])


class _Branch:
    """A PR on branch `feature/x`: its pushes (repository activity), its removals, its ledger."""

    def __init__(self, monkeypatch, head: str) -> None:
        self.head, self.removals, self.comments, self.pushes = head, [], [], []
        self.state = "OPEN"
        monkeypatch.setattr(qa, "fetch_pr", self.fetch)
        monkeypatch.setattr(qa, "_comments", lambda repo, number: list(self.comments))
        monkeypatch.setattr(qa, "_gh", self.gh)
        monkeypatch.setattr(qa, "classify_removal", lambda repo, number, at: (True, 1, [], "why"))

    def push(self, head: str, at: str) -> None:
        self.head = head
        self.pushes.append({"after": head, "timestamp": at})

    def fetch(self, repo, number):
        return {"state": self.state, "headRefOid": self.head, "headRefName": "feature/x",
                "headRepository": {"nameWithOwner": "o/r"}, "labels": {"nodes": []},
                "timelineItems": {"nodes": [{"createdAt": at, "reason": "failed_checks"}
                                            for at in self.removals]}}

    def gh(self, *args):
        if args[0] == "api" and "/activity?ref=refs/heads/feature/x&" in args[2]:
            return "\n".join(f'{{"after": "{p["after"]}", "timestamp": "{p["timestamp"]}"}}'
                             for p in reversed(self.pushes))
        if args[:2] == ("pr", "comment"):
            self.comments.append({"id": len(self.comments), "body": args[-1]})
        elif args[:3] == ("api", "-X", "PATCH"):
            self.comments[int(args[3].rsplit("/", 1)[1])]["body"] = args[-1][len("body="):]
        return ""

    def handoff(self) -> dict:
        qa.handoff("o/r", 7, self.head, settle_seconds=0)
        return {sha: sorted(entry["attempt"]) for sha, entry in qa.parse_ledger(
            self.comments[0]["body"] if self.comments else "").items()}


def test_a_removal_before_the_heads_push_never_counts_against_it(monkeypatch) -> None:
    # #5920's review: H1 fails the queue once; H2 is pushed; a signal for H2 that is not a
    # real dequeue must not count H1's removal against H2.
    h1, h2 = "1" * 40, "2" * 40
    branch = _Branch(monkeypatch, h1)
    branch.push(h1, "2026-11-04T09:00:00Z")
    branch.removals.append("2026-11-04T10:00:00Z")
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"]}

    branch.push(h2, "2026-11-04T11:00:00Z")
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"]}

    branch.removals.append("2026-11-04T12:00:00Z")
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"], h2: ["2026-11-04T12:00:00Z"]}


def test_a_removal_of_a_head_pushed_away_and_back_still_counts_against_it(monkeypatch) -> None:
    # #5925's review: H1 is dequeued for failed checks, then H2 and H1 again are pushed
    # before the handoff runs. The removal happened while the branch was at H1, so it is H1's.
    h1, h2 = "1" * 40, "2" * 40
    branch = _Branch(monkeypatch, h1)
    branch.push(h1, "2026-11-04T09:00:00Z")
    branch.removals.append("2026-11-04T10:00:00Z")
    branch.push(h2, "2026-11-04T10:05:00Z")
    branch.push(h1, "2026-11-04T10:06:00Z")
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"]}


def test_with_no_push_of_the_head_on_record_every_removal_counts(monkeypatch, capsys) -> None:
    head = "1" * 40
    branch = _Branch(monkeypatch, head)
    branch.push("2" * 40, "2026-11-04T11:00:00Z")
    branch.removals.append("2026-11-04T10:00:00Z")
    branch.head = head
    assert branch.handoff() == {head: ["2026-11-04T10:00:00Z"]}
    branch.removals.clear()
    branch.handoff()
    assert "(no push of it on record)" in capsys.readouterr().out


def test_a_new_heads_first_removal_not_listed_yet_is_read_again(monkeypatch) -> None:
    # #5925's review: H2's first removal is missing from the first read, whose latest
    # removal is H1's. One more read finds it, as for a removal already recorded.
    h1, h2 = "1" * 40, "2" * 40
    branch = _Branch(monkeypatch, h1)
    branch.push(h1, "2026-11-04T09:00:00Z")
    branch.removals.append("2026-11-04T10:00:00Z")
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"]}
    branch.push(h2, "2026-11-04T11:00:00Z")
    branch.removals.append("2026-11-04T12:00:00Z")
    listed = branch.fetch("o/r", 7)["timelineItems"]["nodes"]
    reads = _reads(monkeypatch, branch, listed[:-1], listed)
    assert branch.handoff() == {h1: ["2026-11-04T10:00:00Z"], h2: ["2026-11-04T12:00:00Z"]}
    assert len(reads) == 2


def _reads(monkeypatch, branch: _Branch, *timelines: list[dict]) -> list[int]:
    """Serve `branch` with each read's timeline in turn; the reads made, by number."""
    reads: list[int] = []

    def fetch(repo, number):
        reads.append(len(reads))
        return {**branch.fetch(repo, number),
                "timelineItems": {"nodes": timelines[min(len(reads), len(timelines)) - 1]}}

    monkeypatch.setattr(qa, "fetch_pr", fetch)
    return reads


def test_a_listed_removal_for_another_reason_is_read_again(monkeypatch) -> None:
    # #5929's review: removed by hand at 10:00, queued again unchanged, removed for failed
    # checks at 11:00; a lagging first read lists only the 10:00 removal.
    head = "1" * 40
    branch = _Branch(monkeypatch, head)
    branch.push(head, "2026-11-04T09:00:00Z")
    manual = {"createdAt": "2026-11-04T10:00:00Z", "reason": "manually_removed"}
    failed = {"createdAt": "2026-11-04T11:00:00Z", "reason": "failed_checks"}
    reads = _reads(monkeypatch, branch, [manual], [manual, failed])
    assert branch.handoff() == {head: ["2026-11-04T11:00:00Z"]}
    assert len(reads) == 2


def test_a_dequeue_for_another_reason_counts_nothing_and_warns(monkeypatch, capsys) -> None:
    head = "1" * 40
    branch = _Branch(monkeypatch, head)
    branch.push(head, "2026-11-04T09:00:00Z")
    conflict = [{"createdAt": "2026-11-04T10:00:00Z", "reason": "merge_conflict"}]
    reads = _reads(monkeypatch, branch, conflict, conflict)
    assert branch.handoff() == {}
    assert len(reads) == 2
    out = capsys.readouterr().out
    assert "::warning::" in out
    assert "(2026-11-04T10:00:00Z) was for merge_conflict" in out


def test_a_merged_pr_reads_no_timeline_and_warns_nothing(monkeypatch, capsys) -> None:
    # GitHub sends `dequeued` when a PR merges from the queue too.
    head = "1" * 40
    branch = _Branch(monkeypatch, head)
    branch.push(head, "2026-11-04T09:00:00Z")
    branch.state = "MERGED"
    merged = [{"createdAt": "2026-11-04T10:00:00Z", "reason": "merged"}]
    reads = _reads(monkeypatch, branch, merged, merged)
    calls: list[tuple] = []
    monkeypatch.setattr(qa, "_gh", lambda *args: calls.append(args) or branch.gh(*args))
    monkeypatch.setattr(qa, "_comments", lambda repo, number: calls.append(("comments",)) or [])
    assert branch.handoff() == {}
    assert len(reads) == 1
    assert calls == []
    out = capsys.readouterr().out
    assert "::warning::" not in out
    assert "PR #7 is merged; there is nothing to count." in out


def test_a_ledger_written_before_this_change_still_reads() -> None:
    sha = "b" * 40
    old = f"{qa.LEDGER_MARKER}\n<!-- attempt {sha} 2026-11-01T00:00:00Z -->\n"
    ledger = qa.parse_ledger(old)
    assert ledger == {sha: {"attempt": {"2026-11-01T00:00:00Z"}, "not-counted": set()}}
    assert qa.parse_ledger(qa.render_ledger(ledger)) == ledger
