"""The commitments table (`docs/commitments.md`) cites only proofs that exist (`commitments.py`)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = next(at for at in Path(__file__).resolve().parents if (at / "AGENTS.md").is_file())
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from commitments import TABLE, problems  # noqa: E402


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
    ("| b | B. | none yet | owed: later |", "b: owed names no branch or tasks.md item"),
    ('| a | A again. | `t/a.test.ts` "works" | proven-by-test-only |',
     "a: the id is another row's"),
    ("| b | B. | none yet |", "b: a row has four cells, not 3"),
])
def test_a_row_that_does_not_hold_is_named(tmp_path: Path, row: str, problem: str) -> None:
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "a.test.ts").write_text('it("works", () => {});\n', "utf-8")
    assert problems(_HEAD + _GOOD + "\n", tmp_path) == []
    found = problems(_HEAD + _GOOD + "\n" + row + "\n", tmp_path)
    assert len(found) == 1 and found[0].startswith(problem), found


def test_an_owed_row_naming_its_branch_or_tasks_item_holds(tmp_path: Path) -> None:
    owed = ("| b | B. | none yet | owed: `untangle/b` |\n"
            "| c | C. | none yet | owed: the rehearsal (`tasks.md` §9 item 7) |\n")
    assert problems(_HEAD + owed, tmp_path) == []


def test_a_file_an_anchored_edit_sets_aside_is_held_to_its_names(tmp_path: Path) -> None:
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
