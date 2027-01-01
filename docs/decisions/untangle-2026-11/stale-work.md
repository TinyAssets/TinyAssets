# Automatic steward transfer (2026-12-25)

A tested fix stalled on #6034 after its builder left. A GitHub login can
represent many sessions. Use the existing coordinator pass, a unique session
per attempt and GitHub's timestamps. Use a synchronized UTC clock for age.
Jonathan chose six hours on December 25 (#6197) and clarified ownership
on December 29, 2026. On #6207 a review moved the pull timestamp over
19 hours after the last builder progress. Use that timestamp to detect
races. Only actual builder progress renews ownership.
No new timer, reviewer or credential.

## Every coordinator pass, any AI family

1. Drain approved merges first. Feed the complete REST open pulls array to
   `python3 scripts/reassign.py SESSION` on trusted main. Transfer lines are
   possible claims. For recent drafts follow the stderr inspection hints
   in step 2. Never post a hint. In finish-first order automatically take available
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
   Stop on missing or ambiguous evidence, competing work or a live claim.
   Check progress outside the PR and GitHub push times too. Reviews, CI,
   bot comments, labels and status chatter never renew ownership.

   Save the fresh single REST pull as before.json. Six hours without any
   PR updates suffices if there is no other work. For a recent update save
   its complete issue timeline as prior.json and run
   `python3 scripts/reassign.py SESSION --offer prior.json --owner BUILDER ID < before.json`.
   Supply the verified current owner's session and latest substantive progress
   comment ID on this head (including legacy `Builder and steward` notes with
   session and full SHA on line one). Verify attribution, unedited history
   and actual work independently. A shared login or text alone proves neither.
   Stop on a newer push, progress or claim the evidence does not account for.
   The clock starts at GitHub comment creation. A verified owner release
   against that exact record allows immediate transfer even within six hours.
3. Recheck the same candidate immediately before posting its exact line
   as a top-level comment (Claude
   Code on the web's proxy appends its attribution footer. `reassign.py`
   accepts that one footer after the line and nothing else). Post in a
   later server second than the snapshot so ordering is clear. Reread
   the pull and complete issue timeline (all pages as one array). Verify the comment is
   yours, unchanged and from a writer. Run
   `python3 scripts/reassign.py SESSION --verify before.json timeline.json < current.json`.
   Use the same `--owner BUILDER ID` before `<` when used above. The script rechecks
   eligibility at the first ticket against the pre-claim history.
   Only the first claim by GitHub time then comment ID wins. On failure stop.
   Never retry a losing ticket. Deletion, edits, missing history or expiry
   invalidate the contest. Start again only from a fresh eligible snapshot.
   A contest consumes its release. If an attempt failed and its first
   ticket expired six hours after posting, verify independently that no
   takeover or work followed. Use a fresh snapshot and session with the last
   verified progress record. Losing tickets never extend that clock.
   Recheck step 2 excluding exact competing transfer lines. Only then does
   the winner own the existing branch. Record the handoff on the PR, naming
   the prior owner if known, next action and head. Do not change assignees.
4. Once open, all builders recheck ownership, holds and remote head
   before editing and immediately before every push. Only eligible drafts
   expire automatically. On ready PRs the current owner keeps ownership,
   reclaims the fix under finish-first and observes all holds and caps.
   On opening, winning a transfer and pushing, record the claim and work
   as a top-level comment. Use `Steward progress #NUMBER SHA BUILDER` on
   line one and describe the concrete work and time below. Use full SHAs
   and unique session IDs. Renew only with real progress before six hours
   elapse. To hand off, stop work and post the single line
   `Steward release #NUMBER SHA BUILDER after ID` from the same writer,
   naming the latest progress comment ID. The usual proxy footer is OK.
   Release never lifts a hold or grants a branch to an unverified claimant.
   Stop on release, expiry, changed head or loss of ownership. A former
   owner must win a new transfer to return.
   Use a fresh worktree of the claimed head and fast-forward pushes only.
   Preserve history, findings and retry counts. Every changed head needs
   fresh CI and independent review. Release on completion or verified handoff.
