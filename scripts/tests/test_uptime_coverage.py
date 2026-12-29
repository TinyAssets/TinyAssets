"""Exercise public uptime coverage and the incident threshold offline."""
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("current,prior,gap,opens", [
    ("green", "overdue", True, False), ("green", "skipped", True, False),
    ("green", "green", False, False), ("red", "skipped", True, False),
    ("red", "overdue", True, False), ("red", "green", False, False),
    ("red", "open-disk", False, False), ("red", "open-stalled", False, False), ("red", "open-overdue", True, False), ("red", "ambiguous", True, False), ("red", "rerun", True, False),
    ("green", "delayed", True, False), ("green", "unavailable", True, False), ("red", "red", False, True), ("unknown", "red", False, False),
])
def test_coverage_is_separate_from_incidents(current, prior, gap, opens):
    path = ROOT / ".github/workflows/uptime-canary.yml"
    steps = yaml.safe_load(path.read_text())["jobs"]["alarm-sink"]["steps"]
    gate = next(s for s in steps if s.get("id") == "gate")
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
        console.log('history');
        if (prior === 'open-stalled') return new Promise(() => {});
        if (prior === 'unavailable') throw Error('history unavailable');
        return {data:{workflow_runs:[run]}};
      },
      listJobsForWorkflowRunAttempt: async () => ({data:{total_count:1,
        jobs:[{...run, run_id:run.id, name:'probe', steps}]}}),
      getWorkflowRun: async () => ({data:prior === 'rerun' ? {...run, run_attempt:2} : run}),
    },issues:{
      createComment: async () => console.log('commented'),
      listForRepo: async () => ({data:prior.startsWith('open-') ? [{number:1, title:'down'}] : []}), getLabel: async () => ({}),
      create: async () => { console.log('opened'); return {data:{number:1}}; },
    }}};
    const outputs = {};
    const core = {setOutput(k,v){outputs[k]=v}, warning:console.log, summary:{addRaw(){return this},async write(){}}};
    """
    after = next(s for s in steps if s.get("id") == "coverage")
    diagnostic = after["with"]["script"]
    disk = prior == "open-disk"
    result = subprocess.run([shutil.which("node"), "-e", fixture + "\n(async()=>{\n" + gate["with"]["script"]
                             + """
    })().then(async () => {
      console.log('gate complete', outputs.page_eligible, outputs.issue_number, outputs.is_first_alarm);
      if (outputs.check_coverage !== 'true') return;
    """ + diagnostic + "\n});", prior], cwd=ROOT, check=True, timeout=10, text=True, capture_output=True,
                            env={"OVERALL": current, "PAGE_NEEDED": "true", "LABEL": "disk-pressure" if disk else "p0-outage", "THRESHOLD": "2",
                                 "GITHUB_WORKSPACE": str(ROOT), "GITHUB_RUN_ID": "2"})
    lines = result.stdout.splitlines()
    assert ("commented" in lines) == prior.startswith("open-")
    if prior.startswith("open-"):
        assert "gate complete true 1 false" in lines
        if not disk:
            assert lines.index("gate complete true 1 false") < lines.index("history")
        marker = next(s for s in steps if s.get("name", "").startswith("Post PAGED"))
        page = next(s for s in steps if s.get("id") == "page")
        assert steps.index(page) < steps.index(marker) < steps.index(after)
        assert after["if"] == "always() && steps.gate.outputs.check_coverage == 'true'"
    assert lines.count("history") == int(current != "unknown" and not disk)
    assert ("coverage gap" in result.stdout) == gap
    assert ("opened" in result.stdout.splitlines()) == opens
