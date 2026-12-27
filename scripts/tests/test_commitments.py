"""The commitments table (`docs/commitments.md`) cites only proofs that exist (`commitments.py`)."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = next(at for at in Path(__file__).resolve().parents if (at / "AGENTS.md").is_file())
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from commitments import PLAN, TABLE, problems  # noqa: E402


def test_every_proof_the_table_cites_is_in_the_tree() -> None:
    assert problems((REPO_ROOT / TABLE).read_text("utf-8"), REPO_ROOT) == []


_GOOD = '| a | A promise. | `t/a.test.ts` "works" | proven-by-test-only |'
_HEAD = "| Id | Commitment (source) | Proof | State |\n|---|---|---|---|\n"


@pytest.mark.parametrize(("row", "problem"), [
    ('| b | B. | `t/gone.test.ts` "works" | proven-by-test-only |', "b: t/gone.test.ts is no file"),
    ('| b | B. | `t/a.test.ts` "fails" | proven-by-test-only |', 'b: t/a.test.ts holds no "fails"'),
    ('| b | B. | "works" `t/a.test.ts` | proven-by-test-only |', 'b: "works" follows no file'),
    ("| b | B. | none yet | proven-by-test-only |", "b: proven-by-test-only cites no file"),
    ('| b | B. | `t/a.test.ts` "works" | proven |', "b: proven names no live: run"),
    ('| b | B. | `t/a.test.ts` "works" | done |', "b: the state 'done' is not proven"),
    ("| b | B. | none yet | owed: later |", "b: owed names no branch an open line schedules"),
    ("| b | B. | none yet | owed: the rehearsal (`tasks.md` §9 item 7) |",
     "b: owed names no branch an open line schedules"),
    ("| b | B. | none yet | owed: `untangle/unplanned` |",
     "b: owed names untangle/unplanned, which no open line schedules"),
    ('| a | A again. | `t/a.test.ts` "works" | proven-by-test-only |',
     "a: the id is another row's"),
    ("| b | B. | none yet |", "b: a row has four cells, not 3"),
])
def test_a_row_that_does_not_hold_is_named(tmp_path: Path, row: str, problem: str) -> None:
    _plan(tmp_path)
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "a.test.ts").write_text('it("works", () => {});\n', "utf-8")
    assert problems(_HEAD + _GOOD + "\n", tmp_path) == []
    found = problems(_HEAD + _GOOD + "\n" + row + "\n", tmp_path)
    assert len(found) == 1 and found[0].startswith(problem), found


def test_a_table_owing_nothing_reads_no_plan(tmp_path: Path) -> None:
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "a.test.ts").write_text('it("works", () => {});\n', "utf-8")
    assert problems(_HEAD + _GOOD + "\n", tmp_path) == []
    with pytest.raises(FileNotFoundError):
        problems(_HEAD + _GOOD + "\n| b | B. | none yet | owed: `untangle/b` |\n", tmp_path)


def _plan(root: Path) -> None:
    """A plan and one decision log that schedule `untangle/b`, `untangle/d` and `land/y` alone."""
    (root / PLAN).parent.mkdir(parents=True)
    (root / PLAN).write_text("- [ ] B (`untangle/b-2`), then B (`untangle/b`).\n"
                             "- [x] C, done (`untangle/c`).\n", "utf-8")
    (root / "docs" / "decisions" / "x").mkdir(parents=True)
    (root / "docs" / "decisions" / "x" / "y.md").write_text(
        "## Owed\n\n- [ ] D, its line wrapped\n  onto the next (untangle/d).\n"
        "- [x] X, done (`land/x`).\n- [ ] Y, its pin (`land/y`).\n", "utf-8")


@pytest.mark.parametrize(("state", "unscheduled"), [
    ("owed: `untangle/b` (`tasks.md` Step 5)", []),
    ("owed: `untangle/d`, a log's open line, wrapped", []),
    ("owed: `untangle/b` and `untangle/d`, each on an open line", []),
    ("owed: `untangle/c`, whose line is ticked", ["untangle/c"]),
    ("owed: `untangle/b-2x`, a longer name than the plan's", ["untangle/b-2x"]),
    ("owed: `untangle/b-`, a part of the plan's name", ["untangle/b-"]),
    # One branch still scheduled holds no other: a slice done (its line ticked) or never
    # scheduled leaves the row untrue (#6166, the limits row's doors' branch).
    ("owed: `untangle/e`, then `untangle/d`", ["untangle/e"]),
    ("owed: `untangle/c` and `untangle/d`, the first's line ticked", ["untangle/c"]),
    # A `land/` branch is a fix's name as an owed line's (`review_checks.py` `FIX_BRANCH`).
    ("owed: `untangle/b` and `land/x`, the second's line ticked", ["land/x"]),
    ("owed: `land/y`, a log's open line", []),
])
def test_an_owed_row_holds_only_while_an_open_line_schedules_each_branch(
        tmp_path: Path, state: str, unscheduled: list[str]) -> None:
    _plan(tmp_path)
    found = problems(_HEAD + f"| b | B. | none yet | {state} |\n", tmp_path)
    assert found == [f"b: owed names {branch}, which no open line schedules (an unticked line "
                     "of tasks.md or a decision log)" for branch in unscheduled]


def _command(root: Path, table: str | None) -> subprocess.CompletedProcess[str]:
    """`python3 scripts/commitments.py` run as it stands in a tree at `root` with `table`."""
    (root / "scripts").mkdir()
    for name in ("commitments.py", "review_checks.py"):
        shutil.copy(REPO_ROOT / "scripts" / name, root / "scripts" / name)
    if table is not None:
        (root / TABLE).parent.mkdir(parents=True, exist_ok=True)
        (root / TABLE).write_text(table, "utf-8")
    return subprocess.run([sys.executable, str(root / "scripts" / "commitments.py")],
                          capture_output=True, text=True, check=False)


def test_the_command_names_each_owed_row_when_the_table_holds(tmp_path: Path) -> None:
    _plan(tmp_path)
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "a.test.ts").write_text('it("works", () => {});\n', "utf-8")
    ran = _command(tmp_path, _HEAD + _GOOD + "\n| b | B. | none yet | owed: `untangle/b` |\n"
                   "| d | D. | none yet | owed: `untangle/d` |\n")
    assert (ran.returncode, ran.stdout) == (0, "b\nd\n"), ran.stderr


@pytest.mark.parametrize(("table", "says"), [
    (None, "No such file"),
    (_HEAD, "the table has no rows"),
    (_HEAD + "| b | B. | none yet |\n", "b: a row has four cells, not 3"),
    (_HEAD + "| b | B. | none yet | done |\n", "b: the state 'done' is not proven"),
    (_HEAD + "| b | B. | none yet | owed: `untangle/c` |\n", "b: owed names untangle/c,"),
])
def test_the_command_fails_naming_why_when_the_table_does_not_hold(
        tmp_path: Path, table: str | None, says: str) -> None:
    _plan(tmp_path)
    ran = _command(tmp_path, table)
    assert ran.returncode != 0 and ran.stdout == "" and says in ran.stderr, ran


def test_a_file_an_anchored_edit_sets_aside_is_held_to_its_names(tmp_path: Path) -> None:
    _plan(tmp_path)
    (tmp_path / "platform").mkdir()
    (tmp_path / "platform" / "cutover.json").write_text(json.dumps({"phases": {"hold": {
        "entries": [{"edit": "t/a.test.ts", "names": ["cut case"], "anchors": True},
                    {"edit": "t/gone.test.ts", "names": ["x"], "anchors": True},
                    {"delete": "t/gone.test.ts"}]}}}), "utf-8")
    kept = '| a | A promise. | `t/a.test.ts` "works" | proven-by-test-only |\n'
    assert problems(_HEAD + kept, tmp_path) == []
    cut = '| a | A promise. | `t/a.test.ts` "the cut case" | proven-by-test-only |\n'
    assert problems(_HEAD + cut, tmp_path) == [
        'a: t/a.test.ts\'s anchored edit cuts "the cut case"']
    gone = '| a | A promise. | `t/gone.test.ts` "works" | proven-by-test-only |\n'
    assert problems(_HEAD + gone, tmp_path) == ["a: t/gone.test.ts is no file"]
