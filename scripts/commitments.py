"""The commitments table (`docs/commitments.md`): its rows, and why it does not hold.

A row's proof names test files, each a backticked path, and test names, each quoted after its
file. Every one must be in the checkout, so the PR that renames or deletes a cited test fails
until it updates the row (`scripts/tests/test_commitments.py`). The cutover's dry run runs that
test on the manifest's tree, so a proof the cutover deletes fails before the window opens. A
row's state is `proven` (with the `live:` run that proved it), `proven-by-test-only`, or
`owed:` naming what owes it, as the table's header says.

A file an anchored manifest entry cuts by hand is set aside on the dry run's tree, so a cited
one is held to that entry's names instead: a cited name it cuts fails on either tree
(`set_aside`). The manifest's edit of this file takes that out with the manifest, since no
entry may be anchored when the window opens.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

TABLE = "docs/commitments.md"

_CITE_RE = re.compile(r'`((?:[\w.-]+/)+[\w.-]+\.\w+)`|"([^"]+)"')
_OWES_RE = re.compile(r"`(?:untangle|fix|process)/[\w./-]+`|`tasks\.md`")
_PROVEN = ("proven", "proven-by-test-only")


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


def problems(text: str, root: Path) -> list[str]:
    """Why the table at `text` does not hold for the tree at `root`; [] when it does."""
    found: list[str] = []
    seen: set[str] = set()
    aside = set_aside(root)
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
