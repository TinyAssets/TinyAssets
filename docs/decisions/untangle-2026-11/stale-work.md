# Automatic steward transfer (2026-12-25)

A tested fix stalled on #6034 after its builder left. A GitHub login can
represent many sessions. Use the existing coordinator pass, a unique session
per attempt and GitHub's timestamps. Use a synchronized UTC clock for age.
Jonathan chose six hours of inactivity on December 25, 2026 (#6197).
No new timer, reviewer or credential.

## Every coordinator pass, any AI family

1. Drain approved merges first. Feed the complete REST open pulls array to
   `python3 scripts/reassign.py SESSION` on trusted main. Each output line
   is a possible claim. In finish-first order automatically take available
   eligible work before starting new work, even at capacity. A transfer uses
   the same PR slot and needs a free build or fix slot. If only review is
   needed, follow peer-agents without moving ownership.
2. Only take a known agent draft in authorized scope with a concrete next
   edit. Check the complete timeline, edits, comments, reviews, threads,
   head, CI, dependencies and active sessions. Verify writers per REVIEW.md.
   Preserve explicit assignments and exclusions, upload denials, manual and
   live holds, founder questions, coordinator stops, retry ceilings and the
   steward watch rules. Before claiming, apply `queue_attempts.is_capped`
   to current SHA, labels and all issue comment bodies. The label alone
   does not cap a new head. A never-watched draft may enter its first watch.
   Never restart a stopped or expired watch. Skip drafts quiet for seven days.
   Stop on missing or ambiguous evidence, competing work, a live claim or
   activity in the last six hours, including work outside the PR.
3. Save the fresh single REST pull as before.json. Recheck the same candidate
   immediately before posting its exact line as a top-level comment (Claude
   Code on the web's proxy appends its attribution footer; `reassign.py`
   accepts that one footer after the line and nothing else). Reread
   the pull and complete issue timeline (all pages as one array). Verify the comment is
   yours, unchanged and from a writer. Run
   `python3 scripts/reassign.py SESSION --verify before.json timeline.json < current.json`.
   Only the first claim by GitHub time then comment ID wins. On failure stop.
   Never retry a losing ticket. Deletion, edits, missing history or expiry
   invalidate the contest. Start again only from a fresh quiet snapshot.
   Recheck step 2 excluding exact competing transfer lines. Only then does
   the winner own the existing branch. Record the handoff on the PR, naming
   the prior owner if known, next action and head. Do not change assignees.
4. Once open, all builders recheck ownership, holds and remote head
   before editing and immediately before every push. Only eligible drafts
   expire automatically. On ready PRs the current owner keeps ownership,
   reclaims the fix under finish-first and observes all holds and caps.
   Renew a draft build claim by a dated progress comment with session and
   current SHA before six quiet hours elapse. Stop on expiry, changed head
   or loss of ownership. A former owner must win a new transfer to return.
   Use a fresh worktree of the claimed head and fast-forward pushes only.
   Preserve history, findings and retry counts. Every changed head needs
   fresh CI and independent review. Release on completion or verified handoff.
