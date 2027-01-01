#!/usr/bin/env python3
"""What is live, what is finished and waiting, and the lock that stops new work meanwhile.

    python scripts/go_live.py                       # the status: is it done, what is left
    python scripts/go_live.py --gate --body <file>  # `Diff scope declared`, on a pull request

Finished work is a commit on main that touches `platform/`. It is live once a deploy of it
succeeded on the public address. Until the switch (`platform/contract/identity.json` `host`
still names the stage) none of it is live, and what is left is `docs/launch.md`.

When finished work has waited past `LIMIT_DAYS`, the gate refuses every pull request but one
that gets it live, which says how on a line of its body: `Launch: <item>`, an item of
`docs/launch.md` (until the switch) or a few words (after it). The launch list is frozen: the
gate refuses a pull request that adds an item to it.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIMIT_DAYS = 2
LIST = "docs/launch.md"
IDENTITY = "platform/contract/identity.json"
HOST = "tinyassets.io"
#: The deploy modes that put main's code on the public address (`platform-deploy.yml`'s run name).
DEPLOYS = ("Platform deploy: dark", "Platform deploy: routes")
_ITEM = re.compile(r"^- \[([ x])\] `([a-z-]+)`: (.+)$", re.M)
_LINE = re.compile(r"^Launch:[ \t]*(\S.*?)[ \t]*$", re.M)


def items(text: str) -> dict[str, tuple[bool, str]]:
    """The launch list: each item's id, whether it is done, and its words."""
    return {name: (done == "x", words) for done, name, words in _ITEM.findall(text)}


def refusal(*, body: str, waited: float, switched: bool, listed: dict, base: dict) -> str | None:
    """Why a pull request may not merge now, or None."""
    added = sorted(set(listed) - set(base)) if base else []
    if added:
        return f"{LIST} is frozen: this adds {', '.join(added)}"
    if waited <= LIMIT_DAYS:
        return None
    named = _LINE.search(body.replace("\r\n", "\n"))
    if named and (switched or named[1] in listed):
        return None
    how = "what it gets live" if switched else f"an item of {LIST}: {', '.join(listed)}"
    return (f"finished work has waited {waited:.0f} days to go live (the limit is {LIMIT_DAYS}), "
            f"so only work that gets it live merges. If this does, add a line to the body: "
            f"`Launch: <{how}>`")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True,
                          text=True).stdout


def show(ref: str, path: str) -> str:
    """A file at a commit, empty when the commit has none."""
    return git("show", f"{ref}:{path}") if git("ls-tree", ref, "--", path).strip() else ""


def live_sha(repo: str) -> str:
    """The commit of the newest deploy that succeeded."""
    runs = json.loads(subprocess.run(
        ["gh", "api", f"repos/{repo}/actions/workflows/platform-deploy.yml/runs"
                      "?branch=main&status=success&per_page=100"],
        check=True, capture_output=True, text=True, timeout=60).stdout)["workflow_runs"]
    for run in runs:
        if run["display_title"] in DEPLOYS:
            return run["head_sha"]
    raise SystemExit("go_live: no successful deploy among the newest 100 runs")


def waiting(ref: str, live: str | None) -> list[tuple[int, str]]:
    """The commits of `platform/` on `ref` that are not live, oldest first: time and subject."""
    span = f"{live}..{ref}" if live else ref
    lines = git("log", "--first-parent", "--reverse", "--format=%ct %s", span, "--", "platform")
    return [(int(line.split(" ", 1)[0]), line.split(" ", 1)[1]) for line in lines.splitlines()]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--repo", default="TinyAssets/TinyAssets")
    parser.add_argument("--base", default="origin/main", help="the commit main is at")
    parser.add_argument("--gate", action="store_true")
    parser.add_argument("--body", type=Path)
    args = parser.parse_args(argv)
    switched = json.loads(show(args.base, IDENTITY))["host"] == HOST
    left = waiting(args.base, live_sha(args.repo) if switched else None)
    days = (time.time() - left[0][0]) / 86400 if left else 0.0
    listed = items((ROOT / LIST).read_text(encoding="utf-8")) if (ROOT / LIST).exists() else {}
    if args.gate:
        why = refusal(body=args.body.read_text(encoding="utf-8"), waited=days, switched=switched,
                      listed=listed, base=items(show(args.base, LIST)))
        print(why or "go-live gate: may merge")
        return 1 if why else 0
    print(f"The new app is {'live' if switched else 'NOT live'} on {HOST}.")
    print(f"Finished and waiting: {len(left)} changes, the oldest for {days:.0f} days.")
    for name, (done, words) in listed.items():
        print(f"  {'done' if done else 'LEFT'}  {name}: {words}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
