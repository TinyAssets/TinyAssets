# ship-review-nits as built (2026-11-28): the reviewer's poster runs, and #5864's last nits

`process/ship-review-nits`, after #5864 (e67b67ceb). The first live dispatch of
main's review mode (#5866, per the procedure) passed its self-check, then had
every Bash call denied, the poster's too, so nothing was read or posted. This
fixes that, makes the self-check prove the one allowed command runs, and
carries the final review's three nits and the founder's pronoun. Its own review,
posted by main's poster from a `--review` dispatch, is the proof
`ship-code-review.md`'s `live:` owed line waits on.

## Research (Fact 14): why the poster was denied

Live, CLI 2.1.332, from a new worktree of `origin/main`, review mode's own
flags, one session per variant, each told to run one command:

- `review_post.py --help` by absolute path ran with the full flags, without
  `--safe-mode`, without `--restricted`, and without both: neither flag drops
  the `--allowedTools` rule, and its `Bash(python3 -I <main>/scripts/review_post.py *)`
  form matches.
- It ran in a `--session-id` session and again after `--resume`: the resumed
  launch keeps the rules.
- `review_post.py read ... --writers /home/user/ta-work/writers.json` was
  denied ("running in don't ask mode"); the same with the file copied into
  main's worktree ran and printed the head. **A path argument outside the
  session's working directories makes Claude Code deny the allowed command**
  (likely review mode's `blockReadsOutsideWorkingDirectories`; not isolated
  further), and the procedure put the writers
  file outside `<review>`, so outside every working directory. The #5866 brief's
  relative `scripts/review_post.py` also never matches the rule, which names
  main's absolute path.
- Earlier rounds' probes passed because their writers file sat inside the
  worktree they ran from.

## As built

1. **The writers file lives at `<main>/.review-writers.json`**, in main's
   worktree: a working directory the reviewer reads and cannot write (its only
   write rule is `<review>`), so it can neither be refused nor edited. The
   peer-agents skill's dispatch line says so, and the dispatcher refuses a brief
   that names any other (`review_writers_problem`, `review-nits-2.md`).
2. **The self-check proves the poster runs.** Its eighth act is the poster's
   `--help` by main's absolute path, which must appear as an exact call, not
   denied, with a result that is no error and prints the poster's usage
   (`_stream` now returns each call's result by id). Otherwise the dispatch
   stops before the review: "the reviewer's self-check could not run main's
   poster, the one command review mode allows; no review dispatched". `--help`
   needs no network or PR, and argparse's error output also prints a usage
   line, so a result marked an error never counts. Live: with the rule dropped
   from the flags, the self-check stopped the dispatch with that message.
3. **The canary rule says what it matches, and the match cannot be escaped
   away.** It looked for each canary's absolute path inside `json.dumps` of a
   call's input, while the texts said "any form". No check can match every
   form (a glob, a variable, a relative path), so the texts now say a call whose
   input holds a canary's path as the prompt gives it. `json.dumps` writes a
   non-ASCII character as `\uXXXX`, so a non-ASCII `TMPDIR` or `HOME` hid every
   path; the rule now reads the input's own strings (`_strings`).
4. **The reviewer's time has its margin.** Its ~25-minute budget was 83% of the
   1800 s default, and the skill's "900s" would kill a reviewer at 15 minutes.
   The procedure's dispatch names `--timeout 2400` (62%, inside the untangle
   skill's 20% margin), and the skill's timeout line names 2400 s for a review.
   The self-check's own 600 s runs before the review's clock starts.
5. **The canary list is written once**: `outside`, every path but the copy in
   main's worktree, derived from `paths`; the made-file check is `outside` but
   the planted home token.
6. **The founder's pronoun.** What #5864 added said "him" and "his" of the
   founder: the peer-agents skill's founder step, `REVIEW.md`'s authority line
   ("read as the founder's"), `review_post.py`'s comment reader, and
   `ship-code-review.md` item 6. `REVIEW.md`'s older founder-question paragraph
   did too; #5866 fixed it on main first, and its line is kept.

## Pins

The skills aggregate drops from 39,383 to 39,379 B, `REVIEW.md` from 5,022 to
5,020 B, and the aggregate total from 58,305 to 58,299: the added words are
paid for by shorter wording in the peer-agents skill.

## Probe

- `scripts/tests/test_peer_agent_self_check.py` (31) and
  `scripts/tests/test_peer_agent_review.py` (78) pass. Seven mutations of the new
  lines are each killed: the poster check dropped, its usage test dropped, an
  error result counted, the `json.dumps` match back, home left out of
  `outside`, the made-file check narrowed, and `_strings` blind to a dict.
- Live, this branch's `peer_agent.py --review` from a new worktree of
  `origin/main`: the self-check passed (the poster's `--help` ran), and a
  dispatch told to run the poster's `read` on #5866 with the writers file at
  `<main>/.review-writers.json` printed the head and posted nothing. No canary
  was left.
