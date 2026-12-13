"""The commitments table (`docs/commitments.md`) cites only proofs that exist.

A row's proof names test files, each a backticked path, and test names, each quoted after its
file. Every one must be in the checkout, so the PR that renames or deletes a cited test fails
here until it updates the row. The cutover's dry run runs this file on the manifest's tree, so
a proof the cutover deletes fails before the window opens. A row's state is `proven` (with the
`live:` run that proved it), `proven-by-test-only`, or `owed:` naming what owes it, as the
table's header says.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

REPO_ROOT = next(at for at in Path(__file__).resolve().parents if (at / "AGENTS.md").is_file())
TABLE = "docs/commitments.md"

_CITE_RE = re.compile(r'`((?:[\w.-]+/)+[\w.-]+\.\w+)`|"([^"]+)"')
_OWES_RE = re.compile(r"`(?:untangle|fix|process)/[\w./-]+`|`tasks\.md`")
_PROVEN = ("proven", "proven-by-test-only")


def rows(text: str) -> list[list[str]]:
    """The table's rows, each its cells: id, commitment, proof, state."""
    cells = [[cell.strip() for cell in line.strip().strip("|").split("|")]
             for line in text.splitlines() if line.startswith("|")]
    return [row for row in cells if row[0] != "Id" and not re.fullmatch(r"-+", row[0])]


def problems(text: str, root: Path) -> list[str]:
    """Why the table at `text` does not hold for the tree at `root`; [] when it does."""
    found: list[str] = []
    seen: set[str] = set()
    table = rows(text)
    if not table:
        return ["the table has no rows"]
    for row in table:
        if len(row) != 4:
            found.append(f"{row[0]}: a row has four cells, not {len(row)}")
            continue
        ident, _commitment, proof, state = row
        if ident in seen:
            found.append(f"{ident}: the id is another row's")
        seen.add(ident)
        path, files = None, 0
        for cited, name in _CITE_RE.findall(proof):
            if cited:
                path, files = cited, files + 1
                if not (root / path).is_file():
                    found.append(f"{ident}: {path} is no file")
            elif path is None:
                found.append(f'{ident}: "{name}" follows no file')
            elif (root / path).is_file() and name not in (root / path).read_text("utf-8"):
                found.append(f'{ident}: {path} holds no "{name}"')
        if state in _PROVEN:
            if not files:
                found.append(f"{ident}: {state} cites no file")
            if state == "proven" and "live:" not in proof:
                found.append(f"{ident}: proven names no live: run")
        elif not state.startswith("owed:"):
            found.append(f"{ident}: the state {state!r} is not proven, proven-by-test-only "
                         "or owed:")
        elif not _OWES_RE.search(state):
            found.append(f"{ident}: owed names no branch or tasks.md item")
    return found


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
    ('| a | A again. | `t/a.test.ts` "works" | proven-by-test-only |', "a: the id is another row's"),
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
