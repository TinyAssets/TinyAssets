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
supports, or deleted once its content is proven on `main` (Fact 13). This session ticks each
line on `process/codex-branch-triage` as its branch is settled.

- [ ] `codex/archived-handoff-reply`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/archived-handoff-withdrawal`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/backup-finished-schema`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/converse-retry-receipt`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/desktop-run-report-evidence`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/device-run-outcome-words`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/export-control-change`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/export-header-start-time`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/export-page-cursor`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/recover-copy-generation`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-away-device-receipt`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-collected-content`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-connection-wake-compatibility`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-export-cutoff-time`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-file-feed-cursor`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-file-version-floor`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-forward-trigger-check`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-generation-fallback`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-migration-retry-answer`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-owner-start-hold`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-pin-choices`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-schedule-due`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/restore-session-place-compatibility`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/run-admission-handoff`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/run-limit-receipt-retention`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/run-refusal-notice-timing`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/sandbox-wait-answer`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `codex/untangle-restore-apply-atomic`: opened as a PR, folded into one, or deleted
  (`process/codex-branch-triage`).
- [ ] `hotfix/native-sign-in` (2026-10-20, the old stack's phone apps, 6,198 files apart
  from `main`): nothing of it lands on `platform/`; it goes with the old stack after the
  cutover's hold (live: the 14-day hold ends).
- [ ] `hotfix/app-tester-feedback` (2026-10-20, the same old-stack history): goes with the
  old stack after the cutover's hold (live: the 14-day hold ends).
