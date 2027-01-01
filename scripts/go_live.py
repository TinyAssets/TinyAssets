#!/usr/bin/env python3
"""What is live, what is finished and waiting, and the lock that stops new work meanwhile.

    python scripts/go_live.py                       # the status: is it done, what is left
    python scripts/go_live.py --gate --body <file>  # `Diff scope declared`, on a pull request

Finished work is a commit on main that touches `platform/`. It is live once a deploy of it
succeeded on the public address. Until the switch (the first `routes` deploy of a commit whose
`platform/contract/identity.json` `host` is the zone) none of it is live, and what is left is
`docs/launch.md`.

When finished work has waited past `LIMIT_DAYS`, the gate refuses every pull request but one
that gets it live, which says how on a line of its body: `Launch: <item>`, an open item of
`docs/launch.md`, or a few words once none is open or the switch is made. Until the switch the
launch list is frozen: the gate refuses a pull request that adds an item or takes one away.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIMIT_DAYS = 2
LIST = "docs/launch.md"
IDENTITY = "platform/contract/identity.json"
HOST = "tinyassets.io"
ROUTES = "Platform deploy: routes"
#: Gives the address back to the old app.
HANDBACK = "Platform deploy: handback"
#: The deploy modes that put main's code on the public address (`platform-deploy.yml`'s run name).
DEPLOYS = ("Platform deploy: dark", ROUTES)
_ITEM = re.compile(r"^- \[([ x])\] `([a-z-]+)`: (.+)$", re.M)
_LINE = re.compile(r"^Launch:[ \t]*(\S.*?)[ \t]*$", re.M)


def items(text: str) -> dict[str, tuple[bool, str]]:
    """The launch list: each item's id, whether it is done, and its words."""
    return {name: (done == "x", words) for done, name, words in _ITEM.findall(text)}


def refusal(*, body: str, waited: float, switched: bool, listed: dict, base: dict) -> str | None:
    """Why a pull request may not merge now, or None."""
    moved = sorted(set(listed) ^ set(base)) if base and not switched else []
    if moved:
        return f"{LIST} is frozen: this adds or takes away {', '.join(moved)}"
    if waited <= LIMIT_DAYS:
        return None
    named = _LINE.search(body.replace("\r\n", "\n"))
    # Main's list says what is open: a pull request that ticks an item still names it.
    still = [name for name, (done, _) in base.items() if not done] if base else list(listed)
    free = switched or not still
    if named and (free or named[1] in still):
        return None
    how = "what it gets live" if free else f"an open item of {LIST}: {', '.join(still)}"
    return (f"finished work has waited {waited:.0f} days to go live (the limit is {LIMIT_DAYS}), "
            f"so only work that gets it live merges. If this does, add a line to the body: "
            f"`Launch: <{how}>`")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True,
                          text=True).stdout


def show(ref: str, path: str) -> str:
    """A file at a commit, empty when the commit has none."""
    return git("show", f"{ref}:{path}") if git("ls-tree", ref, "--", path).strip() else ""


def host(ref: str) -> str:
    return json.loads(show(ref, IDENTITY))["host"]


def deploys(repo: str) -> Iterator[dict]:
    """The deploys and handbacks that succeeded, newest first."""
    for page in range(1, 11):  # GitHub serves a search's newest 1,000 runs
        runs = json.loads(subprocess.run(
            ["gh", "api", f"repos/{repo}/actions/workflows/platform-deploy.yml/runs"
                          f"?branch=main&status=success&per_page=100&page={page}"],
            check=True, capture_output=True, text=True, timeout=60).stdout)["workflow_runs"]
        yield from (run for run in runs if run["display_title"] in (*DEPLOYS, HANDBACK))
        if len(runs) < 100:
            return


def live_sha(runs: Iterable[dict], host_at: Callable[[str], str]) -> str | None:
    """The commit live on the public address: the newest deploy's, once a `routes` deploy has
    handed that address to the new app; None before, and after a handback."""
    newest = None
    for run in runs:
        if run["display_title"] == HANDBACK:
            return None
        newest = newest or run["head_sha"]
        if run["display_title"] == ROUTES and host_at(run["head_sha"]) == HOST:
            return newest
    return None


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
    live = live_sha(deploys(args.repo), host) if host(args.base) == HOST else None
    switched = live is not None
    left = waiting(args.base, live)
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
