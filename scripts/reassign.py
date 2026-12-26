"""Generate transfer comments, then check priority against GitHub server times.

Run on trusted main. The coordinator checks authority, holds and the full
timeline separately (docs/decisions/untangle-2026-11/stale-work.md).
"""
import argparse
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from queue_attempts import is_capped

QUIET = timedelta(hours=6)


def _time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _draft(pr):
    return (pr["state"] == "open" and pr["draft"] is True
            and pr["base"]["ref"] == "main"
            and pr["base"]["repo"]["full_name"] == "TinyAssets/TinyAssets"
            and pr["head"]["repo"] is not None
            and pr["head"]["repo"]["full_name"] == pr["base"]["repo"]["full_name"]
            and "<!-- steward-disable -->" not in (pr["body"] or "")
            and not re.search(r"(?im)^#+[ \t]+(?:review[ \t]+)?hold\b", pr["body"] or ""))


def offer(pr, session, now):
    if not _draft(pr) or not QUIET <= now - _time(pr["updated_at"]) < timedelta(days=7):
        return None
    if not re.fullmatch(r"[\w.-]+", session):
        raise ValueError("expected a unique session identifier")
    return (f"Steward transfer #{pr['number']} {pr['head']['sha']} "
            f"{session} after {pr['updated_at']}")


def won(before, pr, session, timeline, now):
    snapshot = _time(before["updated_at"])
    if any(e["event"] == "comment_deleted" and _time(e["created_at"]) >= snapshot
           for e in timeline):
        return False
    comments = [e for e in timeline if e["event"] == "commented"]
    if (not _draft(pr) or len(comments) != len({c["id"] for c in comments})
            or len(comments) != pr["comments"] or before["number"] != pr["number"]
            or any(before["head"][k] != pr["head"][k] for k in ("ref", "sha"))):
        return False
    if is_capped(pr["head"]["sha"], {label["name"] for label in pr["labels"]},
                 [c["body"] for c in comments]):
        return False
    # Anchor the contest to the snapshot, not the moving expiry. A runner-up
    # must never become owner when the first claimant times out.
    recent = [c for c in comments if _time(c["updated_at"]) > snapshot]
    prefix = f"Steward transfer #{before['number']} {before['head']['sha']} "
    pattern = re.escape(prefix) + r"[\w.-]+ after " + re.escape(before["updated_at"])
    if not recent or any(c["created_at"] != c["updated_at"]
                         or not re.fullmatch(pattern, c["body"]) for c in recent):
        return False
    first = min(recent, key=lambda c: (_time(c["created_at"]), c["id"]))
    created = _time(first["created_at"])
    ticket = offer(before, session, created)
    return bool(ticket and first["body"] == ticket and created <= now < created + QUIET)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("session")
    parser.add_argument("--verify", nargs=2, type=Path, metavar=("BEFORE", "TIMELINE"))
    args = parser.parse_args()
    data = json.load(sys.stdin)
    clock = datetime.now(timezone.utc)
    if args.verify:
        before, timeline = (json.loads(path.read_text("utf-8")) for path in args.verify)
        if not won(before, data, args.session, timeline, clock):
            sys.exit("Stop: transfer unconfirmed")
        print("First claim confirmed. Recheck the timeline and all holds before writing.")
    else:
        for pull in data:
            if candidate := offer(pull, args.session, clock):
                print(candidate)
