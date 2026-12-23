# Independent review as built (2026-12-20)

The founder authorized either subscription to finish a change. A separate
reviewer starts without the author's conversation and reports on the exact
commit. CI, the GitHub review gate and manual holds still apply. This
supersedes the reviewer choice in claude-ship.md. Native reviewer limits
are procedural. The isolated Claude CLI keeps its enforced allowlist.
Connector reviews use the existing verdict builder on first review only.
Prior entries need the full reader because edit history matters.

In the trial, an independent Codex session approved #6110, which merged
through the queue. Another blocked #6106 for delaying an imminent retry.
The 24 waiting drafts and 153 unchanged diffs across 164 main updates
motivated finishing existing reviews before starting more work. Keep
heads stable for queue integration. Track release obligations in the
existing tasks and commitments, and evidence on each PR.

Only auto-enroll-merge.yml arms a ready PR. Direct enrollment skips the
live ruleset comparison and the retry cap for that head. Follow-up reviews
need the full timeline even when the connector supplies the API responses.

- [ ] live: At the approved site release, update the developers page
  (`WebSite/site-react/app/developers/page.tsx`) to describe independent
  review without requiring a second model family.
