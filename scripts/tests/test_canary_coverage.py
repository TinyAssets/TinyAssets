"""A successful scheduled run can still lack platform coverage."""
import subprocess
from pathlib import Path

import yaml


def test_unarmed_schedule_reports_no_measurement(tmp_path):
    path = Path(__file__).resolve().parents[2] / ".github/workflows/platform-canary.yml"
    steps = yaml.safe_load(path.read_text())["jobs"]["canary"]["steps"]
    report = next(s for s in steps if "steps.canary.outcome ==" in s.get("if", ""))
    assert report["if"] == "always() && steps.canary.outcome == 'skipped'"
    summary = tmp_path / "summary"
    subprocess.run(["bash", "-eo", "pipefail", "-c", report["run"]],
                   env={"GITHUB_STEP_SUMMARY": str(summary)}, check=True)
    assert "UNKNOWN" in summary.read_text() and "skipped" in summary.read_text()
