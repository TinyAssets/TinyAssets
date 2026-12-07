# actions-target-env as built (2026-12-07)

The three items #5920's review left (`actions-target.md`).

1. **A removal belongs to the head it removed.** A `dequeued` signal names the PR and the
   signal run's `head_sha`; the PR's own copy of the signal can also name a push `dequeued`.
   `handoff` then took the PR's latest `failed_checks` removal, so an earlier head's removal
   counted against the new one. Neither the REST timeline (`commit_id` null, no reason) nor
   GitHub's removal event says which head a removal removed, and a commit's committer date
   can precede its push. The head repository's activity (`GET /repos/{o}/{r}/activity`,
   `ref=refs/heads/<branch>`) records each push's `after` SHA and time, so a removal
   happened while the branch was at the `after` of the latest push at or before it, and
   `handoff` counts it only when that is the current head. With no push of the head on
   record (a deleted fork) every removal stays, as the script fails closed elsewhere; a
   failed read fails the job, as `fetch_pr`'s does. The timeline can lag the dequeue, so
   when the first read finds no new `failed_checks` removal of the head (none of its
   removals, an earlier one for another reason, or one already recorded), `handoff` reads
   once more after a pause; when that read finds none either, it counts nothing and warns,
   naming the reason of the latest listed removal of the head, that a failure may have gone
   uncounted (`fix/handoff-settle`, from #5925's and #5929's reviews: a new head's first
   removal, and one after a manual removal, were otherwise never counted). The dequeue's
   reason is not passed through the signal: that would widen the signal's contract for a job
   that gates nothing. GitHub also sends `dequeued` when a PR merges from the queue, so a
   merged or closed PR returns at once, on the PR read's `state`, before the activity,
   ledger or second read.
   - Rejected: the committer date. A commit made before the removal and pushed after it
     would still count, and a backdated one passes any check.
   - Rejected (#5925's review): counting only removals after the head's latest push. A
     head dequeued, pushed away and pushed back before the handoff ran would lose its own
     removal.
2. **A decision's actions are pinned.** Each decision holds a write token, so a moved tag
   would run another owner's code with it. The handoff job's `checkout` and `setup-python`
   take the SHAs the repository already pins (`# v4`, `# v5`), and `review-signal.test.ts`
   now refuses anything a decision job runs by tag, beside its other rules for the
   decisions: its steps, a job-level reusable workflow, and, followed through, a local
   composite action's steps (`.github/actions/review-signal` runs in every decision) and a
   local reusable workflow's jobs. A local action of another kind (Docker, JavaScript) names
   what it runs where the rule cannot follow, so it is refused (`fix/handoff-settle`). A
   remote action pinned by a commit's SHA is trusted for whatever it runs: the pin fixes its
   `action.yml`, not a Docker image that file names; no decision uses such an action today.
   Nothing else was unpinned. The release workflow keeps its own rule
   (`release-signing.test.ts`).
3. **One rule refuses `pull_request_target`.** `review-signal.test.ts` refuses the trigger,
   so `environment.test.ts`'s rule for such jobs, its helpers and its prose are deleted.
