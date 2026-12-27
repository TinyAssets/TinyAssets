"""The planning view must neither hide a window dependency nor pull later work forward."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cutover_backlog import report, changes  # noqa: E402

PLAN = """## 9. Cutover window
- [ ] rehearsal
## 10. The remaining work
### Process first
- [x] complete
  - [ ] still open
    continuation
### Step 4. Recovery
- [ ] recovery
### Steps 10 to 15. The window
§9.
### Step 16. Hold
- [ ] later
"""
TABLE = """| Id | Commitment | Proof | State |
|---|---|---|---|
| limits | promise | test | owed: branch |
| files | promise | test | proven-by-test-only |
"""


class BacklogTest(unittest.TestCase):
    def test_order_and_boundaries(self):
        view = report(PLAN, TABLE)
        self.assertLess(view.index("still open continuation"), view.index("recovery"))
        self.assertLess(view.index("recovery"), view.index("rehearsal"))
        self.assertIn("limits", view)
        self.assertNotIn("later", view)
        self.assertNotIn("complete", view)
        self.assertNotIn("files", view)

    def test_missing_or_ambiguous_boundaries_fail(self):
        for plan in (PLAN.replace("## 9.", "## 8."), PLAN + PLAN,
                     PLAN.replace("### Step 16.", "### Later.")):
            with self.subTest(plan=plan), self.assertRaises(ValueError):
                report(plan, TABLE)

    def test_missing_or_unknown_commitment_state_fails(self):
        for table in ("", TABLE.replace("owed:", "unknown:")):
            with self.subTest(table=table), self.assertRaises(ValueError):
                report(PLAN, table)

    def test_nested_window_requirement_under_an_unchanged_checkbox(self):
        now = PLAN.replace("rehearsal", "rehearsal\n  - Run a second restore rehearsal")
        diff = changes(PLAN, now.replace("later", "after hold"))
        self.assertIn("+  - Run a second restore rehearsal", diff)
        self.assertNotIn("after hold", diff)

    def test_no_growth_hidden_by_a_completion(self):
        now = PLAN.replace("- [ ] recovery", "- [x] recovery\n- [ ] new gate")
        diff = changes(PLAN, now)
        self.assertIn("+- [ ] new gate", diff)
        self.assertIn("-- [ ] recovery", diff)
        self.assertIn("+- [x] recovery", diff)
        self.assertNotIn("later", diff)
        self.assertNotIn("rehearsal", diff)

    def test_window_and_earlier_references_are_visible(self):
        plan = "## 8. Founder\n- [ ] sign in\n" + PLAN.replace("§9.", "§9.\n- [ ] admit")
        view = report(plan, TABLE)
        self.assertLess(view.index("Window ("), view.index("admit"))
        self.assertLess(view.index("admit"), view.index("Earlier references"))
        self.assertLess(view.index("Earlier references"), view.index("sign in"))
        self.assertNotIn("later", view)
