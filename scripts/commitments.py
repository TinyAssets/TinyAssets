"""The commitments table (`docs/commitments.md`): its rows, and why it does not hold.

A row's proof names test files, each a backticked path, and test names, each quoted after its
file. Every one must be in the checkout, so the PR that renames or deletes a cited test fails
until it updates the row (`scripts/tests/test_commitments.py`). The cutover's dry run runs that
test on the manifest's tree, so a proof the cutover deletes fails before the window opens. A
row's state is `proven` (with the `live:` run that proved it), `proven-by-test-only`, or
`owed:` naming each branch that owes it, each one an unticked line of `tasks.md` (`PLAN`) or
of a decision log schedules, as the table's header says.

Run as a command, it prints each owed row's id, a line each, or, when the table does not hold,
why, and fails: the window's gate, run by hand to open the window and then by the real census,
refuses while it names a row or fails.

A file an anchored manifest entry cuts by hand is set aside on the dry run's tree, so a cited
one is held to that entry's names instead: a cited name it cuts fails on either tree
(`set_aside`). The manifest's edit of this file takes that out with the manifest, since no
entry may be anchored when the window opens.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

from review_checks import open_items, owed_items

TABLE = "docs/commitments.md"
PLAN = "openspec/changes/clean-sheet-platform/tasks.md"

_CITE_RE = re.compile(r'`((?:[\w.-]+/)+[\w.-]+\.\w+)`|"([^"]+)"')
_BRANCH_RE = re.compile(r"`((?:untangle|fix|process)/[\w./-]+)`")
_PROVEN = ("proven", "proven-by-test-only")


def is_owed(state: str) -> bool:
    if state in _PROVEN:
        return False
    if state.startswith("owed:"):
        return True
    raise ValueError(f"the state {state!r} is not {', '.join(_PROVEN)} or owed:")


def rows(text: str) -> list[list[str]]:
    """The table's rows, each its cells: id, commitment, proof, state."""
    cells = [[cell.strip() for cell in line.strip().strip("|").split("|")]
             for line in text.splitlines() if line.startswith("|")]
    return [row for row in cells if row[0] != "Id" and not re.fullmatch(r"-+", row[0])]


def set_aside(root: Path) -> dict[str, list[str]]:
    """Each file an anchored manifest edit or move cuts and keeps, with the names it cuts.

    The manifest is read from the tree, or from `HEAD` on the dry run's tree, which deletes it.
    """
    manifest = root / "platform" / "cutover.json"
    if manifest.is_file():
        text = manifest.read_text("utf-8")
    else:
        shown = subprocess.run(["git", "show", "HEAD:platform/cutover.json"], cwd=root,
                               capture_output=True, text=True, check=False)
        text = shown.stdout if shown.returncode == 0 else ""
    if not text:
        return {}
    entries = [entry for phase in json.loads(text)["phases"].values()
               for entry in phase["entries"]]
    gone = [entry["delete"].rstrip("/") for entry in entries if "delete" in entry]
    cut: dict[str, list[str]] = {}
    for entry in entries:
        path = entry.get("edit", entry.get("move"))
        if (entry.get("anchors") and path
                and not any(path == each or path.startswith(each + "/") for each in gone)):
            cut.setdefault(path, []).extend(entry.get("names", []))
    return cut


def scheduled(root: Path) -> list[str]:
    """Each unticked line's text, of `tasks.md` and of every decision log, in the tree at `root`.

    The table's owed rule reads these files until no row is owed, so neither `tasks.md` (a keep
    pending IQ2) nor the logs (`untangle/manifest-history`) may become a delete before then.
    """
    return [text for _, ticked, text in owed_items((root / PLAN).read_text("utf-8"))
            if not ticked] + [text for *_, text in open_items(root)]


def problems(text: str, root: Path) -> list[str]:
    """Why the table at `text` does not hold for the tree at `root`; [] when it does."""
    found: list[str] = []
    seen: set[str] = set()
    aside = set_aside(root)
    lines: list[str] | None = None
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
                if not (root / path).is_file() and path not in aside:
                    found.append(f"{ident}: {path} is no file")
            elif path is None:
                found.append(f'{ident}: "{name}" follows no file')
            elif any(each in name or name in each for each in aside.get(path, [])):
                found.append(f'{ident}: {path}\'s anchored edit cuts "{name}"')
            elif (root / path).is_file() and name not in (root / path).read_text("utf-8"):
                found.append(f'{ident}: {path} holds no "{name}"')
        try:
            owed = is_owed(state)
        except ValueError as exc:
            found.append(f"{ident}: {exc}")
            continue
        if not owed:
            if not files:
                found.append(f"{ident}: {state} cites no file")
            if state == "proven" and "live:" not in proof:
                found.append(f"{ident}: proven names no live: run")
        else:
            # Read only when a row is owed: once none is, `tasks.md` and the logs may go.
            lines = scheduled(root) if lines is None else lines
            branches = _BRANCH_RE.findall(state)
            if not branches:
                found.append(f"{ident}: owed names no branch an open line schedules (an "
                             "unticked line of tasks.md or a decision log)")
            found += [f"{ident}: owed names {branch}, which no open line schedules (an "
                      "unticked line of tasks.md or a decision log): done, or owed elsewhere"
                      for branch in branches
                      if not any(re.search(rf"(?<![\w./-]){re.escape(branch)}(?![\w-]|[./]\w)",
                                           line) for line in lines)]
    return found


def main() -> int:
    """Each owed row's id on stdout, a line each; or why the table does not hold, and 1."""
    root = Path(__file__).resolve().parent.parent
    text = (root / TABLE).read_text("utf-8")
    found = problems(text, root)
    if found:
        print("\n".join(found), file=sys.stderr)
        return 1
    for ident, *_, state in rows(text):
        if state.startswith("owed:"):
            print(ident)
    return 0


if __name__ == "__main__":
    sys.exit(main())
