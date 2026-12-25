# Automatic steward transfer (2026-12-25)

A tested fix stalled on #6034 after its builder left. A GitHub login can
represent many sessions. Use the existing coordinator pass, a unique session
per attempt and GitHub's timestamps. Use a synchronized UTC clock for age. Two quiet hours cover two hourly passes and
exceed a peer's ordinary task budget. No new timer, reviewer or credential.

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
   steward watch rules. A never-watched draft may enter its first watch.
   Never restart a stopped or expired watch. Skip drafts quiet for seven days. Stop on missing or ambiguous
   evidence, competing work, a live claim or any activity in the last two
   hours, including work absent from the PR's update time.
3. Save the fresh single REST pull as before.json. Recheck the same candidate
   immediately before posting its exact line as a top-level comment. Reread
   the pull and complete issue timeline (all pages as one array). Verify the comment is
   yours, unchanged and from a writer. Run
   `python3 scripts/reassign.py SESSION --verify before.json timeline.json < current.json`.
   Only the first claim by GitHub time then comment ID wins. On failure stop.
   Never retry a losing ticket. Deletion, edits, missing history or expiry
   invalidate the contest. Start again only from a fresh quiet snapshot.
   Recheck step 2 excluding exact competing transfer lines. Only then does
   the winner own the existing branch. Record the handoff on the PR, naming
   the prior owner if known, next action and head. Do not change assignees.
4. All builders, including returning authors, recheck ownership, holds and
   remote head before editing and immediately before every push. Renew a
   continuing build claim by a new dated progress comment with session and
   current SHA before two quiet hours elapse. After two hours without a
   builder signal the claim expires. Stop on expiry, changed head or loss of
   ownership. A former owner must win a new transfer to return. Use a fresh
   worktree of the claimed head and ordinary fast-forward pushes only.
   Preserve history, findings and retry counts. Every changed head needs
   fresh CI and independent review. Release on completion or verified handoff.
