"""A stale draft is a candidate. A competing or stale claim cannot win."""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from reassign import FOOTER, offer, won  # noqa: E402

NOW = datetime(2026, 12, 25, 18, tzinfo=timezone.utc)
SHA = "a" * 40
REPO = {"full_name": "TinyAssets/TinyAssets"}
PR = dict(state="open", draft=True, number=4, body="", labels=[],
          head=dict(repo=REPO, sha=SHA, ref="untangle/example"),
          base=dict(repo=REPO, ref="main"), updated_at="2026-12-25T12:00:00Z")


class Transfer(unittest.TestCase):
    def test_quiet_period_and_scope(self):
        for branch in ("codex/x", "untangle/x", "other/x"):
            self.assertIn(SHA, offer(dict(PR, head=dict(PR["head"], ref=branch)), "s", NOW))
        for change in (dict(state="closed"), dict(draft=False),
                       dict(updated_at="2026-12-25T12:00:01Z"),
                       dict(updated_at="2026-12-18T18:00:00Z"),
                       dict(head=dict(PR["head"], repo={"full_name": "fork/name"})),
                       dict(base=dict(PR["base"], ref="other")),
                       dict(body="## Review hold\nAwait coordinator"),
                       dict(body="first\n<!-- steward-disable -->")):
            with self.subTest(change=change):
                self.assertIsNone(offer(dict(PR, **change), "s", NOW))

    def test_six_hours_for_both_inactivity_and_claim_expiry(self):
        self.assertIsNone(offer(dict(PR, updated_at="2026-12-25T16:00:00Z"), "s", NOW))
        ticket = offer(PR, "s", NOW)
        self.assertIsNotNone(ticket)
        first = dict(event="commented", id=10, body=ticket, created_at=NOW.isoformat(),
                     updated_at=NOW.isoformat())
        current = dict(PR, updated_at=NOW.isoformat(), comments=1)
        expiry = NOW + timedelta(hours=6)
        self.assertTrue(won(PR, current, "s", [first], expiry - timedelta(seconds=1)))
        self.assertFalse(won(PR, current, "s", [first], expiry))

    def test_only_first_writer_on_unchanged_head(self):
        ticket = offer(PR, "s", NOW)
        first = dict(event="commented", id=10, body=ticket, created_at=NOW.isoformat(), updated_at=NOW.isoformat())
        second = dict(first, id=11, body=offer(PR, "other", NOW))
        current = dict(PR, updated_at=NOW.isoformat(), comments=2)
        self.assertTrue(won(PR, current, "s", [second, first], NOW))
        self.assertFalse(won(PR, current, "other", [second, first], NOW))
        self.assertFalse(won(PR, current, "s", [], NOW))
        edited = dict(first, updated_at="2026-12-25T18:00:01Z")
        self.assertFalse(won(PR, current, "s", [edited, second], NOW))
        self.assertFalse(won(PR, current, "s", [first], NOW))
        self.assertFalse(won(PR, current, "s", [first, first], NOW))
        self.assertFalse(won(PR, current, "s", [first, dict(second, body="/steward stop")], NOW))
        spoof = dict(second, body=second["body"] + "\n/steward stop")
        self.assertFalse(won(PR, current, "s", [first, spoof], NOW))
        deleted = dict(event="comment_deleted", created_at=NOW.isoformat())
        self.assertFalse(won(PR, dict(current, comments=1), "other", [deleted, second], NOW))
        for change in (dict(draft=False), dict(head=dict(PR["head"], sha="f" * 40)),
                       dict(number=5), dict(body="<!-- steward-disable -->")):
            self.assertFalse(won(PR, dict(current, **change), "s", [first, second], NOW))

    def test_a_claim_with_the_claude_footer(self):
        ticket = offer(PR, "s", NOW)
        footed = dict(event="commented", id=10, body=ticket + FOOTER,
                      created_at=NOW.isoformat(), updated_at=NOW.isoformat())
        current = dict(PR, updated_at=NOW.isoformat(), comments=1)
        self.assertTrue(won(PR, current, "s", [footed], NOW))
        for body in (ticket + FOOTER + "\n/steward stop", ticket + "\n/steward stop" + FOOTER,
                     ticket + FOOTER + FOOTER):
            with self.subTest(body=body):
                self.assertFalse(won(PR, current, "s", [dict(footed, body=body)], NOW))

    def test_recent_activity_before_claim(self):
        first = dict(event="commented", id=10, body=offer(PR, "s", NOW), created_at=NOW.isoformat(),
                     updated_at=NOW.isoformat())
        earlier = dict(first, id=9, body="I am still working")
        self.assertFalse(won(PR, dict(PR, comments=2), "s", [first, earlier], NOW))

    def test_losing_session_cannot_inherit_an_expired_claim(self):
        first = dict(event="commented", id=10, body=offer(PR, "s", NOW), created_at=NOW.isoformat(),
                     updated_at=NOW.isoformat())
        later = (NOW + timedelta(seconds=1)).isoformat()
        second = dict(event="commented", id=11, body=offer(PR, "other", NOW), created_at=later, updated_at=later)
        self.assertFalse(won(PR, dict(PR, comments=2), "other", [first, second],
                             NOW + timedelta(hours=6)))

    def test_only_the_current_head_record_and_label_cap_a_transfer(self):
        labeled = dict(PR, labels=[dict(name="queue-handoff")])
        ticket = offer(labeled, "s", NOW)
        self.assertIsNotNone(ticket)
        claim = dict(event="commented", id=10, body=ticket, created_at=NOW.isoformat(),
                     updated_at=NOW.isoformat())
        for sha, labels, wins in (("f" * 40, labeled["labels"], True),
                                  (SHA, [], True), (SHA, labeled["labels"], False)):
            with self.subTest(sha=sha, labels=labels):
                record = dict(event="commented", id=8, body=f"<!-- queue-handoff:{sha} -->",
                              created_at=PR["updated_at"], updated_at=PR["updated_at"])
                self.assertEqual(won(labeled, dict(PR, labels=labels, comments=2),
                                     "s", [record, claim], NOW), wins)
