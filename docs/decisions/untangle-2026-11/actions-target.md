# actions-target as built (2026-12-06)

Since 2026-12-02 GitHub starts a `pull_request_target` workflow in a public repository only
when an Actions setting allows it, and every such run here ended in `startup_failure`. We do
not change that setting, nor depend on it. #5919 moved the required scope guard to
`pull_request`; this PR moves the three left, none required and all broken:
`review.yml`'s path for a new head or an edit, `auto-enroll-merge.yml` and
`queue-handoff.yml`. No workflow starts on `pull_request_target` now, and a guard keeps it so.

1. **Sources.** GitHub's "Events that trigger workflows" (`workflow_run`, `pull_request`),
   "Workflow syntax" (`run-name`, `concurrency`), the REST workflow-run object
   (`display_title`, `event`, `head_branch`, `head_sha`, `head_repository`), and GitHub
   Security Lab's "Preventing pwn requests". What they settle:
   - `workflow_run` runs the default branch's copy of the workflow (it fires only if the file
     is on the default branch; `GITHUB_REF` is the default branch), with secrets and a write
     token even when the run before it had neither. At most three levels chain.
   - `pull_request` runs the PR's merge-ref copy, so the PR's edits to a workflow apply to its
     own run. A fork's run gets no secrets and a read-only token. `enqueued`, `dequeued`,
     `edited`, `labeled`, `unlabeled` and `ready_for_review` are all `pull_request` types.
     No `pull_request` run starts while the PR has a merge conflict. An `opened`,
     `synchronize` or `reopened` caused by `GITHUB_TOKEN` makes a run that waits for
     approval; any other event it causes makes none.
   - A run's `run-name` may use the `github` context, and `workflow_run` hands it on as
     `display_title`, which a job's `if:` can read before any runner starts.
2. **The shape: one signal, three decisions on `workflow_run`.** `review-signal.yml` becomes
   the one signal: on `pull_request` (the union of the actions the decisions take) and, as
   before, on `pull_request_review`, with no permissions, it uploads the PR's
   number and names its run for the event's action. Each decision runs on `workflow_run` of
   `review-signal`, from main's copy, and its first job starts only for the actions it takes
   (`display_title`), so the other actions cost no runner. That job takes the PR from
   `.github/actions/review-signal`, which downloads the artifact and checks it with
   `review_checks.py --signal-pr` against the signal run's own repository and branch, which
   GitHub sets. The decision then reads everything else from GitHub.
   - `review.yml`: `opened`, `reopened`, `synchronize`, `edited`, and every review action.
     A new head still gets a fresh decision, and a retarget (an `edited`) still re-decides.
   - `auto-enroll-merge.yml`: those, `ready_for_review`, `labeled` and `unlabeled`. Its old
     `if:` on the event's `draft`, head repository and base becomes a read of the PR from the
     API in the resolve job, so the `production` job starts only for an eligible PR; the
     checkout is main's tip, not the event's base SHA, which no `workflow_run` carries.
   - `queue-handoff.yml`: `dequeued`. The dequeued head is the signal run's `head_sha`,
     which GitHub sets; `handoff` already stops when the PR has moved past it. Its
     `workflow_dispatch` stays, through the same resolve job.
   - **Concurrency.** A `workflow_run` event names no PR, so each group moved from the
     workflow to the decision job and is keyed on the resolve job's PR: `auto-enroll-<pr>`
     (cancel in progress, the newest signal wins, as before), `queue-handoff-<pr>` (no
     cancel, as before), and `review.yml`'s unchanged `review-<repo>-<kind>-<pr>`. On #6206
     two empty inline replies three seconds apart started two decisions. Overlapping
     submissions of empty COMMENTED reviews now share a signal group per PR, head and
     reviewed commit. The surviving signal reads through the same decision, including
     every review time for late approvals. A cancelled signal decides nothing. Every
     other event has its own run slot, including edits and dismissals.
3. **What the PR's copy of the signal can do.** It names a PR and sets the run's name.
   - Name another PR: refused, since that PR's branch is not the signal run's.
   - Name an action that did not happen: the decision runs and reads GitHub's data, as it
     would on a real one. Each decision is safe to rerun at any time (a fresh `review` run,
     an idempotent enrolment, a handoff keyed by the removal's own timestamp, which counts
     a removal only against the head its branch was at then: `actions-target-env.md`).
   - Send no signal, or drop an action: its own decision does not run. A new head then has
     no `review` check and cannot merge. A retarget's dropped re-decision leaves the old
     head's `review` standing on the PR, but the merge group decides `review` afresh, from
     reviews after the last base change, so it fails there; and the edit to a workflow is
     release-critical, so its reviewer saw it. The same held for `review-signal.yml` before.
4. **Rejected.**
   - Renaming the signal (`pr-signal`): a PR's reviews are decided by main's `review.yml`,
     which matches the signal by its workflow name and artifact name, both `review-signal`.
     Under a new name this PR's own reviews would signal nothing main listens for, and it
     could never get a `review` check. The name stays; the file says why.
   - A signal file per decision: three copies of the same job and artifact. One file whose
     types are the union, and a guard that holds the union to the decisions' own lists
     (`platform/ci/guards/review-signal.test.ts`), puts each change in one place.
   - One signal with the action only in its artifact: every decision would start a runner
     for every action to read it.
   - The decisions themselves on `pull_request`: the run is on the PR's merge ref, which the
     main-only `production` and `review` environments refuse, and the PR's own copy would
     decide.
5. **#5919's trade, recorded here for it.** `pr-scope-guard.yml` starts on `pull_request`:
   a PR's run takes the PR's own copy, so a PR can edit the guard that judges it. That adds
   no way around it: any PR could already add a job of that name in a workflow of its own,
   and the trusted gate is the App-posted `review` check, whose reviewer sees any edit under
   `.github/workflows/` (release-critical). The scripts it runs are still the base's, the
   head is read only as git objects, and the token is read-only. A first-time
   contributor's fork run now waits for approval, holding that PR's check pending: a cost,
   not a hole. This PR also corrects the guard's breadth comment, and the two shared lines
   that named its old trigger (`owed-in-decisions.md`, ADR-004).
6. **Guards.** `review-signal.test.ts` refuses any `pull_request_target` trigger, a signal with
   permissions, a decision that names no action or takes its PR from anywhere but
   `.github/actions/review-signal`, a checkout of the signal run's head, an action a decision
   uses by a tag rather than a commit's SHA, and a signal whose `pull_request` types differ
   from the union its decisions take.
   `required-checks.test.ts` counts `pull_request` alone as a pull request's start.

## Owed

- [x] `untangle/actions-target-env`, once #5917 (which edits the file) merges:
  `platform/ci/guards/environment.test.ts`'s "a pull_request_target job runs none of the
  pull request's code" can no longer fail, since `review-signal.test.ts` refuses the trigger
  and holds `workflow_run` jobs to the same rule. Delete it with the prose that names
  `pull_request_target` there (the header, `GITHUB_TOKEN`'s allowlist line and the
  `PULL_REQUEST_CODE` comment).
- [ ] live: after this merges, on the next PR push, a `review-signal` run named `synchronize`
  is followed by a `review` decision and an `Auto-enroll merge` run for that PR, and on the
  next queue removal a `dequeued` signal starts `Queue handoff`.
