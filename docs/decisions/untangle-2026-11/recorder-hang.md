# recorder-hang as built (2026-12-10)

`fix/recorder-hang`: merge-group run 48531091420, job 149098384192, `platform-recorders (2/6)`,
ran into its 30-minute watchdog after `base doors: passed` and `head doors: passed`, with the
owner recordings of both trees still running. Research came first (Fact 14). Read-only: the
Actions REST API (runs, jobs, job logs) and local runs.

## What happened: a slow runner, not a hang

- The job's runner was about 5 times slower than usual from its first step: `npm ci` 46 and
  47 s against a median of 12 (p95 18, max 31), the doors 251 s against a median of 47 (p95
  58, max 64), in the 482 shards that recorded, of the 587 recorder jobs in the 98 Tests runs
  from 2026-12-08 17:15 to 2026-12-10 11:32. It is `budgets-variance.md`'s slow runner.
- The owner phase takes 6.4 to 8.1 times the doors phase on the same runner (p50 6.95, n =
  482), so this one needed about 1,615 to 2,030 s. It had 1,482 s before the cancel. Base and
  head both ran on the slow CPU; they share no port (workerd binds 127.0.0.1:0 and a random
  loopback port), no persisted state (a `miniflare-<hash>` folder each) and no lock.
- No vitest timeout fired because every budget scales with the runner's measured speed
  (`ci/classes.ts` `RUNNER`); the job's watchdog does not.
- 71 of the 587 jobs were cancelled; 70 within 486 s (superseded runs), and this one at the
  watchdog. No other runner was slow (next highest doors ratio 1.37).
- Reproduced on the build host: shard 2/6 as CI runs it passed in 408 s; its two owner runs
  at once, under a load average of 10, passed in 1,061 and 1,063 s: slower, never stuck.

## What the runner hid

Each run's output went to a `.log` in the check's temporary folder, deleted in `finally`; a
cancelled step never reaches `finally`; and vitest's default reporter in a non-TTY prints a
file's tests only when the file ends. So the job showed nothing after the doors.

## What it does

1. **Every run is bounded and named** (`ci/record.ts`).
   - `DEADLINE_MINUTES`: every process the check starts has ended 26 minutes after it starts,
     the watchdog (`WATCHDOG_MINUTES`, held equal to `tests.yml`'s by `legs.test.ts`) less 4
     minutes for the job around the check: at most 27 s before it and 32 s after its last
     recording in the 482 shards, about 30 s and 175 s on a 5x runner. A SIGINT or SIGTERM
     stops the runs the same way, and each later one (npm forwards a Ctrl-C again) is taken
     until the check has ended (`stopping`, which `record:check` runs it under), its `finally`
     removing its base worktree and its `::error::` lines printed.
   - `ran()` starts each run in a process group of its own and kills the group when its
     command exits and when the check stops it, so nothing it started holds its output open.
   - A run that does not pass prints its log's last 400 lines (`TAIL_LINES`), and how many
     were cut, to the job's log, between `::stop-commands::<token>` and `::<token>::` so a
     line that reads as a workflow command shows as text; its outcome (`failed`, `timed
     out`, `interrupted`) is in the `::error::` line.
   - The job's token reads the PR's body in its own step (`tests.yml`), by the runner's own
     `gh`, so no code from the checkout runs with it (the merge group's PR comes from its ref
     by `review_checks.py` `queued_pr`'s pattern, and a 5xx answer is asked again as its
     `_gh_read` does: bash copies of `_QUEUE_REF_RE` and `_GH_READ_WAITS`, `_GH_READ_RETRIED`
     and `_GH_READ_SECONDS`, which the guard holds equal to them). The checkout keeps no
     credential, so no run of the check, whose logs it prints, holds one; `ran()` no longer
     removes `CLOUDSDK_AUTH_ACCESS_TOKEN`, a host's variable, by name.
   - That step writes `compare=false` for a run that is not a PR's, and otherwise a base that
     is a 40-hex SHA or it fails; the comparison skips only on `compare=false`, so a base
     never set reaches the check, which fails on it.
   - A stopped check starts no run: `ran()` returns null for one asked after the stop, so the
     `::error::` lines name only the runs it cut off, and one more says that it compared no
     recorder (`problems`' `stopped`): `compare`, which the check calls, records and then
     compares only when it was not stopped.
   - Both trees' installs run to their end (`installs`, `Promise.allSettled`) before the
     check goes on or removes the base tree, and each that failed is its own `::error::`.
   - The recording runs with vitest's `verbose` reporter, one line per test as it ends, with
     its time: a cut-off run's log shows whether every test was slow or one never ended.
2. **The count: 6 to 9.** `recorder-shards.md` item 9 raises it past 7 minutes a shard; 223
   of the 482 shards were past it (mean 408 s, p50 406, max 528). By its model, mean shard
   = F + W/n (F about 79 s, W about 1,960 s a side), times the factor from the mean to the
   max shard. That factor is this data's own max over mean, 528 / 408 = 1.30 (its max/p50,
   528 / 406, is the same), not the model's 1.43: the model measured max/p50 on shards split
   by hash, whose counts ran from 125 to 156 of 561, and dealt shards are even by count. By
   1.30, 8 gives about 421 s and 9 about 386 s. Checked at nine: the 37 shards this PR's own
   runs recorded took a mean of 300 s (the model: 297) and a max of 388 (the model: 386), a
   max over mean of 1.29. So nine holds, and ten would add one more F, about 79
   runner-seconds a run, for a max already 30 s under 7 minutes. Nine costs about 240
   runner-seconds a run more than six. A median shard on a 5x runner then ends inside the
   deadline; the slowest still does not, and fails as `timed out` with its log.

## Proof

Each test in `ci/guards/legs.test.ts` (`platform-recorders`) fails under its mutation, run
once and restored:

| Mutation | Fails |
|---|---|
| a failed run's log not printed | the failed-log test, the deadline test |
| the whole log printed, uncut | the failed-log test |
| the deadline kills nothing | the deadline test |
| a run's exit leaves what it started | the exit test |
| runs share the check's process group | the deadline test, the exit test |
| a stopped run reported by its exit code | the deadline test |
| the guard takes any watchdog | its mutation "a watchdog the check's deadline is not under" |
| the log's tail not wrapped in `::stop-commands::` | the workflow-command test |
| the log's trailing newline counted as a line | the failed-log test |
| the installs `Promise.all`, not `allSettled` | the installs test |
| the token back in the comparison's environment | the guard (`legs.test.ts` `platform-recorders`) |
| the checkout keeping its credentials | the guard |
| the guard taking any comparison environment | its token and secret mutations |
| the body read through the checkout's `review_checks.py --gh-read` again | the guard |
| the merge group's PR from the checkout's `queued_pr` again | the guard |
| the guard taking checkout code in the body's read | its mutation, one whose failure is ignored |
| an empty base that passes (the old `-z "$BASE"` skip) | the guard |
| the base not checked before it is written | the guard |
| a run not a PR's that writes no `compare=false` | the guard |
| a 5xx answer not asked again | the guard |
| the signal handlers removed on the first signal | the second-SIGINT test |
| `stopping` releasing before the check's work ends (no `await`) | the second-SIGINT test |
| `stopping` releasing before the check's work starts | the second-SIGINT test |
| the merge-group ref pattern changed in `review_checks.py` alone | the guard |
| a wait added to `_GH_READ_WAITS` alone | the guard |
| `_GH_READ_RETRIED` changed alone | the guard |
| `_GH_READ_SECONDS` changed alone | the guard |
| the guard taking any copy | its mutations of the ref pattern and the read's time in the copy |
| a run started after the check stopped (`ran()`'s early return gone) | the stopped-check test |
| a run not started still writes and prints its lines | the stopped-check test |
| a run not started named as failed | the stopped-check test |
| a stopped check's problem dropped | the problems test |
| a stopped check still compares (`compare`'s plain `problems()`) | the stopped-check test |

## Left

- [x] ~~The recordings' weight: W rose from about 1,150 s a side (2026-11-23,
  `recorder-shards.md`) to about 1,960 s while the tests rose from 561 to 625, so at nine
  the slowest shard passes 7 minutes again in about five days. Research where an rv test's
  time goes (`gated()` and `callers()` per door against the calls), then cut it or change the
  count by measure: `untangle/recorder-weight`.~~ Researched (`recorder-weight.md`): no
  quadratic in the owner; per call, the recorder's `asked()` read the whole door table
  (about 1.7 ms of each of about 97,000 calls a side), now read once, every line the same
  (about 8 % of a side); per test, each of the 1,092 fresh owners a side replays every
  migration, about 1 s and 45 % of a side, owed there as `untangle/fresh-schema`. The count
  stays nine.
