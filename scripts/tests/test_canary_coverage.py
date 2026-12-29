"""Exercise both canary workflows offline, including the actual incident threshold."""
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]


def steps(workflow, job):
    path = ROOT / ".github" / "workflows" / f"{workflow}-canary.yml"
    return yaml.safe_load(path.read_text())["jobs"][job]["steps"]


def test_unarmed_schedule_reports_no_measurement(tmp_path):
    report = next(s for s in steps("platform", "canary") if "steps.canary.outcome ==" in s.get("if", ""))
    assert report["if"] == "always() && steps.canary.outcome == 'skipped'"
    summary = tmp_path / "summary"
    subprocess.run(["bash", "-eo", "pipefail", "-c", report["run"]],
                   env={"GITHUB_STEP_SUMMARY": str(summary)}, check=True)
    assert "UNKNOWN" in summary.read_text() and "skipped" in summary.read_text()


@pytest.mark.parametrize("current,prior,gap,opens", [
    ("green", "overdue", True, False), ("green", "skipped", True, False),
    ("green", "green", False, False), ("red", "skipped", True, False),
    ("red", "overdue", True, False), ("red", "green", False, False),
    ("red", "open-overdue", True, False), ("red", "ambiguous", True, False), ("red", "rerun", True, False),
    ("green", "delayed", True, False), ("green", "unavailable", True, False), ("red", "red", False, True), ("unknown", "red", False, False),
])
def test_coverage_is_separate_from_incidents(current, prior, gap, opens):
    gate = next(s for s in steps("uptime", "alarm-sink") if s.get("id") == "gate")
    fixture = """
    const prior = process.argv[1];
    const run = {id: 1, run_attempt: 1, head_sha: 'a', head_branch: 'main',
      path: '.github/workflows/uptime-canary.yml', status: 'completed',
      updated_at: new Date(Date.now() - (prior.endsWith('overdue') ? 3600000 : 1000)).toISOString()};
    const steps = ['red','green'].map(color => ({name: 'Layer-1 measured '+color+' v1',
      completed_at: prior === 'delayed' ? new Date(Date.now()-3600000).toISOString() : run.updated_at,
      status:'completed', conclusion: (color === prior || prior === 'delayed' && color === 'green' || prior === 'ambiguous' || prior === 'rerun' && color === 'red') ? (color === 'red' ? 'failure' : 'success') : 'skipped'}));
    const context = {repo:{owner:'org',repo:'repo'}};
    const github = {rest:{actions:{
      listWorkflowRuns: async () => {
        if (prior === 'unavailable') throw Error('history unavailable');
        return {data:{workflow_runs:[run]}};
      },
      listJobsForWorkflowRunAttempt: async () => ({data:{total_count:1,
        jobs:[{...run, run_id:run.id, name:'probe', steps}]}}),
      getWorkflowRun: async () => ({data:prior === 'rerun' ? {...run, run_attempt:2} : run}),
    },issues:{
      createComment: async () => console.log('commented'),
      listForRepo: async () => ({data:prior === 'open-overdue' ? [{number:1, title:'down'}] : []}), getLabel: async () => ({}),
      create: async () => { console.log('opened'); return {data:{number:1}}; },
    }}};
    const core = {setOutput(){}, warning:console.log, summary:{addRaw(){return this},async write(){}}};
    """
    result = subprocess.run([shutil.which("node"), "-e", fixture + "\n(async()=>{\n" + gate["with"]["script"]
                             + "\n})();", prior], cwd=ROOT, check=True, text=True, capture_output=True,
                            env={"OVERALL": current, "LABEL": "p0-outage", "THRESHOLD": "2",
                                 "GITHUB_WORKSPACE": str(ROOT), "GITHUB_RUN_ID": "2"})
    assert ("commented" in result.stdout.splitlines()) == (prior == "open-overdue")
    assert ("coverage gap" in result.stdout) == gap
    assert ("opened" in result.stdout.splitlines()) == opens
