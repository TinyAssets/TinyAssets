# untangle/two-sessions-land as built (2026-12-12)

The founder runs two coordinating sessions on this repo at once, a Claude Code one and a
Codex one, and asked that neither waits on the other and that every found fix lands
(2026-12-12). The untangle skill's "Parallel by default" now says it: each coordinating
session owns a lane, never builds on or pushes to another's branch, and leaves no branch
without a PR: opened, folded into one, or owed. Merging stays where it was: a PR marked
ready is armed by `auto-enroll-merge.yml` and merged by the queue once `review` passes,
and the steward skill's Never still holds (review 6314445290 blocked a first wording, in
the steward skill, that said a session "lands" its PRs and deletes branches).

An owed item may now name a `codex/` branch as its fix (`review_checks.py`
`_NAMES_FIX_RE`): that is the Codex session's branch prefix, as `untangle/` and `fix/` are
this one's.

To fit the skills' byte pin (`check_context_budget.py`), the decision-log example's third
fix lists two fewer of its problems.

## Owed

Every remote branch with no open PR on 2026-12-12. The founder sent the Codex session the
same rule as a prompt: each of its branches is opened as a PR, folded into the PR it
supports, or deleted once its content is proven on `main` (Fact 13).

- [ ] `codex/archived-handoff-reply`: opened as a PR, folded into one, or deleted
  (`codex/archived-handoff-reply`).
- [ ] `codex/archived-handoff-withdrawal`: opened as a PR, folded into one, or deleted
  (`codex/archived-handoff-withdrawal`).
- [ ] `codex/backup-finished-schema`: opened as a PR, folded into one, or deleted
  (`codex/backup-finished-schema`).
- [ ] `codex/converse-retry-receipt`: opened as a PR, folded into one, or deleted
  (`codex/converse-retry-receipt`).
- [ ] `codex/desktop-run-report-evidence`: opened as a PR, folded into one, or deleted
  (`codex/desktop-run-report-evidence`).
- [ ] `codex/device-run-outcome-words`: opened as a PR, folded into one, or deleted
  (`codex/device-run-outcome-words`).
- [ ] `codex/export-control-change`: opened as a PR, folded into one, or deleted
  (`codex/export-control-change`).
- [ ] `codex/export-header-start-time`: opened as a PR, folded into one, or deleted
  (`codex/export-header-start-time`).
- [ ] `codex/export-page-cursor`: opened as a PR, folded into one, or deleted
  (`codex/export-page-cursor`).
- [ ] `codex/recover-copy-generation`: opened as a PR, folded into one, or deleted
  (`codex/recover-copy-generation`).
- [ ] `codex/restore-away-device-receipt`: opened as a PR, folded into one, or deleted
  (`codex/restore-away-device-receipt`).
- [ ] `codex/restore-collected-content`: opened as a PR, folded into one, or deleted
  (`codex/restore-collected-content`).
- [ ] `codex/restore-connection-wake-compatibility`: opened as a PR, folded into one, or deleted
  (`codex/restore-connection-wake-compatibility`).
- [ ] `codex/restore-export-cutoff-time`: opened as a PR, folded into one, or deleted
  (`codex/restore-export-cutoff-time`).
- [ ] `codex/restore-file-feed-cursor`: opened as a PR, folded into one, or deleted
  (`codex/restore-file-feed-cursor`).
- [ ] `codex/restore-file-version-floor`: opened as a PR, folded into one, or deleted
  (`codex/restore-file-version-floor`).
- [ ] `codex/restore-forward-trigger-check`: opened as a PR, folded into one, or deleted
  (`codex/restore-forward-trigger-check`).
- [ ] `codex/restore-generation-fallback`: opened as a PR, folded into one, or deleted
  (`codex/restore-generation-fallback`).
- [ ] `codex/restore-migration-retry-answer`: opened as a PR, folded into one, or deleted
  (`codex/restore-migration-retry-answer`).
- [ ] `codex/restore-owner-start-hold`: opened as a PR, folded into one, or deleted
  (`codex/restore-owner-start-hold`).
- [ ] `codex/restore-pin-choices`: opened as a PR, folded into one, or deleted
  (`codex/restore-pin-choices`).
- [ ] `codex/restore-schedule-due`: opened as a PR, folded into one, or deleted
  (`codex/restore-schedule-due`).
- [ ] `codex/restore-session-place-compatibility`: opened as a PR, folded into one, or deleted
  (`codex/restore-session-place-compatibility`).
- [ ] `codex/run-admission-handoff`: opened as a PR, folded into one, or deleted
  (`codex/run-admission-handoff`).
- [ ] `codex/run-limit-receipt-retention`: opened as a PR, folded into one, or deleted
  (`codex/run-limit-receipt-retention`).
- [ ] `codex/run-refusal-notice-timing`: opened as a PR, folded into one, or deleted
  (`codex/run-refusal-notice-timing`).
- [ ] `codex/sandbox-wait-answer`: opened as a PR, folded into one, or deleted
  (`codex/sandbox-wait-answer`).
- [ ] `codex/untangle-restore-apply-atomic`: opened as a PR, folded into one, or deleted
  (`codex/untangle-restore-apply-atomic`).
- [ ] `hotfix/native-sign-in` (2026-10-20, the old stack's phone apps, 6,198 files apart
  from `main`): nothing of it lands on `platform/`; it goes with the old stack after the
  cutover's hold (live: the 14-day hold ends).
- [ ] `hotfix/app-tester-feedback` (2026-10-20, the same old-stack history): goes with the
  old stack after the cutover's hold (live: the 14-day hold ends).
