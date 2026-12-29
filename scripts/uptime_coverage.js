'use strict';

module.exports = async function checkCoverage(github, context, core) {
  // Only an exact-attempt measured Layer-1 receipt proves prior red.
  // Unknown/skipped observations break the chain; never search past
  // them for an older red. Unrelated job failures prove nothing.
  const freshness = 30 * 60 * 1000;
  async function previousMeasurement() {
    try {
      const branch = process.env.PRODUCTION_BRANCH || 'main';
      const prior = await github.rest.actions.listWorkflowRuns({
        owner: context.repo.owner, repo: context.repo.repo,
        workflow_id: 'uptime-canary.yml', branch,
        status: 'completed', per_page: 5,
      });
      const runs = (prior.data.workflow_runs || []).filter(
        r => String(r.id) !== process.env.GITHUB_RUN_ID,
      );
      // This bounded read never stitches across an unknown result.
      const run = runs[0];
      if (!run) return;
      const age = Date.now() - Date.parse(run.updated_at);
      if (run.head_branch !== branch || run.status !== 'completed' ||
          run.path !== '.github/workflows/uptime-canary.yml' ||
          !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1 ||
          !Number.isFinite(age) || age < 0 || age > freshness) {
        return;
      }
      const response = await github.rest.actions.listJobsForWorkflowRunAttempt({
        owner: context.repo.owner, repo: context.repo.repo,
        run_id: run.id, attempt_number: run.run_attempt, per_page: 100,
      });
      const jobs = response.data.jobs || [];
      if (response.data.total_count > jobs.length) return;
      const probeJobs = jobs.filter(j => j.name === 'probe');
      if (probeJobs.length !== 1) return;
      const job = probeJobs[0];
      if (job.run_id !== run.id || job.run_attempt !== run.run_attempt ||
          job.status !== 'completed' || job.head_sha !== run.head_sha) return;
      const steps = job.steps || [];
      const red = steps.filter(s => s.name === 'Layer-1 measured red v1');
      const green = steps.filter(s => s.name === 'Layer-1 measured green v1');
      if (red.length !== 1 || green.length > 1) return;
      const failed = red[0].status === 'completed' && red[0].conclusion === 'failure';
      const passed = green[0]?.status === 'completed' && green[0].conclusion === 'success';
      if (failed === passed) return;
      // Do not count a receipt from an attempt superseded during the read.
      const latest = await github.rest.actions.getWorkflowRun({
        owner: context.repo.owner, repo: context.repo.repo, run_id: run.id,
      });
      if (latest.data.run_attempt !== run.run_attempt ||
          latest.data.status !== 'completed' || latest.data.head_sha !== run.head_sha) return;
      const receipt = failed ? red[0] : green[0];
      return {color: failed ? 'red' : 'green', measured: Date.parse(receipt.completed_at)};
    } catch {
      return;
    }
  }

  const prior = await previousMeasurement();
  // A slow sibling job may finish long after the probe. Warn on the
  // measurement's age without changing the alarm's run-age policy.
  const elapsed = Date.now() - prior?.measured;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > freshness) {
    core.warning('Layer-1 coverage gap. No verified measurement in the previous run inside the freshness window. This is not an outage verdict.');
  }
  return prior?.color;
};
