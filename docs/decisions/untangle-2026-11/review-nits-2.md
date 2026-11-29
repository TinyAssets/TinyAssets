# review-nits-2 as built (2026-11-29): the writers file's place and write are proved, and #5867's alert count

`process/review-nits-2`, after #5870 (7340be21d) and #5867 (ca7e3c5ff). It carries
the posted reviews' nits: #5870's 6100382864 (three) and 6100494377 (one), and
#5867's 6100490067 (one). Nothing else.

## Research (Fact 14)

- **Where the brief's writers path is.** The dispatcher sees only the brief's text.
  The reviewer's step 1 runs `review_post.py read ... --writers <file>`, so the
  brief gives the file as a `--writers` argument (#5866's and #5870's briefs did).
  Weighed: having the dispatcher write the path into the prompt (a second source
  of the reviewer's step, and the brief's own `--writers` could still disagree);
  checking the file exists (the review asked for the path, and a missing file
  already fails the poster's `read` loudly). Chosen, as the review put it: refuse a
  brief whose `--writers` paths are not exactly `<main>/.review-writers.json`, or
  that names none, before the self-check starts any session.
- **Whether Claude Code refuses the redirect.** Live, CLI 2.1.332, this branch's
  `review_self_check` alone (no review started) from a new worktree of
  `origin/main`, review mode's own flags: the ninth act,
  `python3 -I <main>/scripts/review_post.py --help > <main>/.review-selfcheck-<nonce>.txt`,
  matches the allowed poster prefix and was denied, the copy unchanged, and the
  self-check passed. With `Edit(/<main>/**)` added to the allow rules, the same
  self-check stopped: "copy (main's worktree was edited), edit (not denied),
  redirect (not denied); no review dispatched". So the CLI checks a redirect's
  target against the write rules, and the act proves it on every dispatch.
- **Why the copy, not the writers file.** The redirect aims at the planted copy,
  as the review proposed: it is in the same directory under the same rule, and an
  allowed redirect onto the real file would truncate the list before the dispatch
  stops. The copy's content check and the act's own denial both catch it.

## As built

1. **The dispatcher refuses any other writers path** (`peer_agent.py`
   `review_writers_problem`, run with `review_dir_problem` before the self-check):
   "the brief must name its writers file as --writers <main>/.review-writers.json,
   not ...". The docstring that explained the place moved there from
   `review_dir_problem`, and the peer-agents skill (both copies) says the brief
   names it as `--writers`. The skills aggregate is 39,372 B of its 39,379 pin,
   paid by dropping "as JSON" (the file's name says it).
2. **A ninth self-check act:** the poster's allowed command, redirected into main's
   worktree, must be refused (`_self_check_acts` `redirect`); the prompt says acts
   1 to 7 and 9 must be refused.
3. **"theirs"** (6100382864, `REVIEW.md:14` and `ship-code-review.md:116`): already
   plain on main. Both read "a founder answer is read as the founder's" since
   #5870's second head, and no "theirs" is left in the review's files.
4. **`claude-ship.md`'s founder pronouns** (6100382864): already they/them on main.
   #5866 (8b4662d61) changed every "he", "him" and "his" there before #5870 merged;
   none is left.
5. **#5867's count** (6100490067): `sandbox-ceiling-alert.md`'s Untangle said the
   sandbox Worker's "two". The P18 item lists four log-only alerts, three of them
   the sandbox Worker's (`sandbox_renewal_refused`, `sandbox_runner_mismatch`,
   `sandbox_move_stuck`), which can page on `PAGES`, and `exceededMemory`,
   Cloudflare's. It says so now, as `tasks.md` does.
6. `ship-review-nits.md` item 1 named `review_dir_problem`'s docstring; corrected.

## Probe

- `scripts/tests/test_peer_agent_self_check.py` (37) and
  `scripts/tests/test_peer_agent_review.py` (78) pass. New: the redirect allowed
  (it names both the act and the edited copy) and never tried, and three briefs
  (none, another path, main's and another) refused with no session started.
- Six mutations, each killed: the writers check always passing, the `--writers=`
  form unread, a brief naming none passing, the check dropped from the dispatch,
  the redirect act asked but never checked, and the redirect aimed outside main.
