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
   failed read fails the job, as `fetch_pr`'s does. When the first read lists none of the
   head's removals, or only one already recorded, the dequeue's own removal may not be
   readable yet, so `handoff` reads once more before answering (`fix/handoff-settle`, from
   #5925's second review: a new head's first removal was otherwise never counted).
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
   what it runs where the rule cannot follow, so it is refused (`fix/handoff-settle`).
   Nothing else was unpinned. The release workflow keeps its own rule
   (`release-signing.test.ts`).
3. **One rule refuses `pull_request_target`.** `review-signal.test.ts` refuses the trigger,
   so `environment.test.ts`'s rule for such jobs, its helpers and its prose are deleted.
