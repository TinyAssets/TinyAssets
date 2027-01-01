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


class BuilderClock(unittest.TestCase):
    owner = ("builder-2", 1)
    writer = dict(type="User", login="shared")
    recent = dict(PR, updated_at="2026-12-25T17:59:00Z", comments=1,
                  issue_url="https://api.github.com/repos/TinyAssets/TinyAssets/issues/4")

    def note(self, ident, body, stamp, **changes):
        return dict(dict(event="commented", id=ident, user=self.writer, body=body,
                         issue_url=self.recent["issue_url"],
                         created_at=stamp, updated_at=stamp), **changes)

    def progress(self, stamp=PR["updated_at"]):
        return self.note(1, f"Builder and steward builder-2 continues on {SHA}. Fixed retry.", stamp)

    def release(self):
        return self.note(2, f"Steward release #4 {SHA} builder-2 after 1", self.recent["updated_at"])

    def test_review_and_automation_do_not_renew_progress(self):
        # #6207: a review changed updated_at long after the last builder update.
        review = dict(event="reviewed", submitted_at=self.recent["updated_at"], user=self.writer)
        bot = self.note(2, "CI update", self.recent["updated_at"], user=dict(type="Bot"))
        before = dict(self.recent, comments=2)
        prior = [self.progress(), review, bot]
        ticket = offer(before, "fix", NOW, owner=self.owner, timeline=prior)
        self.assertIsNotNone(ticket)
        self.assertIn("after " + before["updated_at"], ticket)
        first = self.note(3, ticket, NOW.isoformat())
        current = dict(before, comments=3, updated_at=NOW.isoformat())
        self.assertTrue(won(before, current, "fix", prior + [first], NOW, owner=self.owner))
        during = dict(bot, id=4, created_at=NOW.isoformat(), updated_at=NOW.isoformat())
        self.assertTrue(won(before, dict(current, comments=4), "fix", prior + [during, first],
                            NOW, owner=self.owner))
        self.assertIsNone(offer(before, "fix", NOW, owner=self.owner,
                                timeline=[self.progress("2026-12-25T12:00:01Z"), review, bot]))
        self.assertIsNone(offer(current, "late", NOW, owner=self.owner, timeline=prior + [first]))

    def test_explicit_release_and_competing_sessions(self):
        before = dict(self.recent, comments=2)
        prior = [self.progress("2026-12-25T17:50:00Z"), self.release()]
        a, b = [offer(before, s, NOW, owner=self.owner, timeline=prior) for s in ("A", "B")]
        self.assertIsNotNone(a)
        timeline = prior + [self.note(4, b, NOW.isoformat()), self.note(3, a + FOOTER, NOW.isoformat())]
        current = dict(before, comments=4, updated_at=NOW.isoformat())
        self.assertTrue(won(before, current, "A", timeline, NOW, owner=self.owner))
        self.assertFalse(won(before, current, "B", timeline, NOW, owner=self.owner))
        self.assertFalse(won(before, current, "A", timeline, NOW + timedelta(hours=6), owner=self.owner))
        self.assertIsNone(offer(current, "C", NOW, owner=self.owner, timeline=timeline))
        self.assertFalse(won(before, current, "A", timeline[1:], NOW, owner=self.owner))
        for bad in (dict(user=dict(type="User", login="other")), dict(user=dict(type="Bot")),
                    dict(updated_at=NOW.isoformat()), dict(body=self.release()["body"] + "\n/steward stop"),
                    *(dict(body=self.release()["body"].replace(old, "wrong"))
                      for old in ("#4", SHA, "builder-2", "after 1"))):
            with self.subTest(bad=bad):
                changed = [prior[0], dict(prior[1], **bad)] + timeline[2:]
                self.assertFalse(won(before, current, "A", changed, NOW, owner=self.owner))

    def test_stale_missing_or_untrusted_evidence_fails_closed(self):
        p = self.progress()
        for bad in ([], [p, p], [dict(p, issue_url=p["issue_url"] + "2")],
                    [dict(p, user=dict(type="Bot"))],
                    [dict(p, updated_at=self.recent["updated_at"])],
                    [dict(p, body=p["body"].replace(SHA, "b"*40))],
                    [dict(p, body=p["body"].replace("builder-2", "builder-22"))]):
            self.assertIsNone(offer(self.recent, "fix", NOW, owner=self.owner, timeline=bad))
        renewed = self.note(2, f"Steward progress #4 {SHA} builder-2\nFixed tests.", self.recent["updated_at"])
        before = dict(self.recent, comments=2)
        for owner in (self.owner, ("builder-2", 2)):
            self.assertIsNone(offer(before, "fix", NOW, owner=owner, timeline=[p, renewed]))

    def test_progress_record_and_release_are_bound_to_one_snapshot(self):
        progress = self.note(1, f"Steward progress #4 {SHA} builder-2\nFixed retry.",
                             "2026-12-25T17:45:00Z")
        release = dict(self.release(), body=self.release()["body"] + FOOTER)
        before = dict(self.recent, comments=2)
        prior = [progress, release]
        ticket = offer(before, "fix", NOW, owner=self.owner, timeline=prior)
        self.assertIsNotNone(ticket)
        attempt = self.note(3, ticket, NOW.isoformat())
        current = dict(before, comments=3, updated_at=NOW.isoformat())
        self.assertTrue(won(before, current, "fix", prior + [attempt], NOW, owner=self.owner))
        self.assertFalse(won(before, current, "fix", prior + [attempt], NOW))
        for body in (progress["body"], "/steward stop", f"<!-- queue-handoff:{SHA} -->"):
            changed = dict(current, comments=4, labels=[dict(name="queue-handoff")])
            self.assertFalse(won(before, changed, "fix", prior + [attempt, self.note(4, body, NOW.isoformat())],
                                 NOW, owner=self.owner))
        for body in (progress["body"].splitlines()[0], progress["body"].replace("#4", "#41")):
            self.assertIsNone(offer(before, "fix", NOW, owner=self.owner,
                                    timeline=[dict(progress, body=body), release]))

    def test_abandoned_attempt_expires_despite_bot_activity(self):
        progress = self.progress("2026-12-25T05:58:00Z")
        before = dict(PR, updated_at="2026-12-25T11:58:00Z", comments=1,
                      issue_url=self.recent["issue_url"])
        first = self.note(2, offer(before, "gone", NOW - timedelta(hours=6, minutes=1),
                                   owner=self.owner, timeline=[progress]), "2026-12-25T11:59:00Z")
        bot = self.note(3, "CI update", "2026-12-25T17:58:00Z", user=dict(type="Bot"))
        prior = [progress, first, bot]
        updated = dict(self.recent, comments=3, updated_at=bot["updated_at"])
        expiry = NOW - timedelta(minutes=1)
        self.assertIsNone(offer(updated, "fresh", expiry - timedelta(seconds=1),
                                owner=self.owner, timeline=prior))
        ticket = offer(updated, "fresh", NOW, owner=self.owner, timeline=prior)
        self.assertIsNotNone(ticket)
        attempt = self.note(4, ticket, NOW.isoformat())
        self.assertTrue(won(updated, dict(updated, comments=4, updated_at=NOW.isoformat()),
                            "fresh", prior + [attempt], NOW, owner=self.owner))
        # A later loser on the original snapshot cannot extend that contest.
        loser = self.note(5, first["body"].replace("gone", "late"), "2026-12-25T12:30:00Z")
        self.assertEqual(ticket, offer(dict(updated, comments=4), "fresh", expiry,
                                       owner=self.owner, timeline=[loser] + prior))

    def test_status_prose_does_not_claim_work(self):
        for prefix in ("Steward transfer ", "Steward progress ", "Builder and steward ",
                       f"Steward transfer #4 {SHA} fix after "):
            note = self.note(2, prefix + "pending", self.recent["updated_at"])
            self.assertIsNotNone(offer(dict(self.recent, comments=2), "fix", NOW,
                                       owner=self.owner, timeline=[self.progress(), note]))

    def test_delayed_loser_cannot_consume_new_owners_release(self):
        old = dict(PR, updated_at="2026-12-25T10:00:00Z")
        winner = self.note(1, offer(old, "A", NOW), "2026-12-25T17:00:00Z")
        progress = self.note(2, f"Steward progress #4 {SHA} A\nReproduced the failure.",
                             "2026-12-25T17:01:00Z")
        loser = self.note(3, offer(old, "B", NOW), "2026-12-25T17:02:00Z")
        release = self.note(4, f"Steward release #4 {SHA} A after 2", self.recent["updated_at"])
        prior = [winner, progress, loser, release]
        before = dict(self.recent, comments=4)
        owner = ("A", 2)
        ticket = offer(before, "C", NOW, owner=owner, timeline=prior)
        self.assertIsNotNone(ticket)
        claim = self.note(5, ticket, NOW.isoformat())
        current = dict(before, comments=5, updated_at=NOW.isoformat())
        self.assertTrue(won(before, current, "C", prior + [claim], NOW, owner=owner))
        self.assertIsNone(offer(current, "D", NOW, owner=owner, timeline=prior + [claim]))
        # A ticket on A's progress snapshot before A releases is premature.
        premature = dict(loser, body=loser["body"].replace(old["updated_at"], progress["created_at"]))
        self.assertEqual(ticket, offer(before, "C", NOW, owner=owner,
                                       timeline=[winner, progress, premature, release]))
        # Even a loser arriving after A's six hours cannot start a fresh contest.
        later = NOW + timedelta(hours=6)
        delayed = dict(loser, created_at=later.isoformat(), updated_at=later.isoformat())
        stale = dict(before, comments=3, updated_at=later.isoformat())
        self.assertIsNotNone(offer(stale, "C", later, owner=owner, timeline=[winner, progress, delayed]))

    def test_prior_loser_during_verification_does_not_veto_fresh_winner(self):
        old = dict(PR, updated_at="2026-12-25T10:00:00Z")
        winner = self.note(1, offer(old, "A", NOW), "2026-12-25T17:00:00Z")
        progress = self.note(2, f"Steward progress #4 {SHA} A\nFixed the race.",
                             "2026-12-25T17:01:00Z")
        release = self.note(3, f"Steward release #4 {SHA} A after 2", self.recent["updated_at"])
        prior = [winner, progress, release]
        before = dict(self.recent, comments=3)
        owner = ("A", 2)
        ticket = offer(before, "C", NOW, owner=owner, timeline=prior)
        claim = self.note(4, ticket, NOW.isoformat())
        later = NOW + timedelta(seconds=1)
        loser = self.note(5, offer(old, "B", NOW), later.isoformat())
        current = dict(before, comments=5, updated_at=later.isoformat())
        self.assertTrue(won(before, current, "C", prior + [loser, claim], later, owner=owner))
        for bad in (dict(loser, created_at=NOW.isoformat()),
                    dict(loser, body=loser["body"].replace("10:00", "11:00")),
                    dict(loser, body=loser["body"] + "\n/steward stop"),
                    dict(loser, body=ticket.replace(" C after", " B after"), id=0,
                         created_at=NOW.isoformat(), updated_at=NOW.isoformat())):
            self.assertFalse(won(before, current, "C", prior + [claim, bad], later, owner=owner))
