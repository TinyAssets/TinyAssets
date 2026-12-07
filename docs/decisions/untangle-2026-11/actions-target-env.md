# actions-target-env as built (2026-12-07)

The three items #5920's review left (`actions-target.md`).

1. **A removal belongs to the head it removed.** A `dequeued` signal names the PR and the
   signal run's `head_sha`; the PR's own copy of the signal can also name a push `dequeued`.
   `handoff` then took the PR's latest `failed_checks` removal, so an earlier head's removal
   counted against the new one. Neither the REST timeline (`commit_id` null, no reason) nor
   GitHub's removal event says which head a removal removed, and a commit's committer date
   can precede its push. The head repository's activity (`GET /repos/{o}/{r}/activity`,
   `ref=refs/heads/<branch>`) records each push's `after` SHA and time, so the head arrived
   at the latest push whose `after` is the head, and `handoff` counts only a removal after
   it. With no such push on record (a deleted fork) every removal stays, as the script fails
   closed elsewhere; a failed read fails the job, as `fetch_pr`'s does.
   - Rejected: the committer date. A commit made before the removal and pushed after it
     would still count, and a backdated one passes any check.
2. **A decision's actions are pinned.** Each decision holds a write token, so a moved tag
   would run another owner's code with it. The handoff job's `checkout` and `setup-python`
   take the SHAs the repository already pins (`# v4`, `# v5`), and `review-signal.test.ts`
   now refuses any decision step that uses an action by tag, beside its other rules for the
   decisions. The release workflow keeps its own rule (`release-signing.test.ts`).
3. **One rule refuses `pull_request_target`.** `review-signal.test.ts` refuses the trigger,
   so `environment.test.ts`'s rule for such jobs, its helpers and its prose are deleted.
