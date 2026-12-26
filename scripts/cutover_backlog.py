"""Read the ordered cutover checklist. This inventory grants no release authority."""

import argparse
from difflib import unified_diff
from pathlib import Path

from commitments import PLAN, TABLE, is_owed, rows
from review_checks import owed_items


def boundaries(plan: str) -> tuple[int, int, int, int]:
    lines = plan.splitlines()

    def boundary(prefix: str) -> int:
        matches = [i for i, line in enumerate(lines, 1) if line.startswith(prefix)]
        if len(matches) != 1:
            raise ValueError(f"expected one heading starting with {prefix!r}")
        return matches[0]

    window = boundary("## 9. ")
    start = boundary("## 10. ")
    handoff = boundary("### Steps 10 to 15.")
    hold = boundary("### Step 16.")
    if not window < start < handoff < hold:
        raise ValueError("cutover headings out of order")

    return window, start, handoff, hold


def sections(plan: str) -> dict[str, list[tuple[int, str]]]:
    window, start, handoff, hold = boundaries(plan)
    groups: dict[str, list[tuple[int, str]]] = {
        "§10 through step 9": [], "Window (§9 and steps 10–15)": [], "Earlier references": [],
    }
    for number, done, body in owed_items(plan):
        if done or number >= hold:
            continue
        if number < window:
            title = "Earlier references"
        elif number < start or number >= handoff:
            title = "Window (§9 and steps 10–15)"
        else:
            title = "§10 through step 9"
        groups[title].append((number, body))
    return groups


def changes(before: str, after: str) -> str:
    """Show the whole pre-hold diff, including prerequisites without checkboxes."""
    def scope(plan: str) -> list[str]:
        *_, hold = boundaries(plan)
        return plan.splitlines()[:hold - 1]

    diff = unified_diff(scope(before), scope(after), "approved", "current", n=0, lineterm="")
    return "\n".join(["Plan changes through step 15 (verify removals and completions)", *diff])


def report(plan: str, table: str) -> str:
    output = ["Planning only. Check linked prerequisites, deferrals and founder holds.",
              "Counts include parent and child checkboxes, not independent blockers."]
    for title, items in sections(plan).items():
        output.append(f"{title} ({len(items)})")
        output.extend(f"{PLAN}:{number} {body}" for number, body in items)

    commitments = rows(table)
    if not commitments:
        raise ValueError("missing commitments")
    output.append("Owed commitments (may overlap the plan)")
    for name, _, _, state in commitments:
        if is_owed(state):
            output.append(f"{name} — {state}")
    output.append("Before opening the window, also run python3 scripts/review_checks.py --owed "
                  "and python3 scripts/commitments.py.")
    return "\n".join(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, help="earlier tasks.md for comparison")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    current = (root / PLAN).read_text("utf-8")
    print(report(current, (root / TABLE).read_text("utf-8")))
    if args.baseline:
        print(changes(args.baseline.read_text("utf-8"), current))
