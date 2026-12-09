# P6d as built (2026-12-09)

`untangle/p6-queue-helpers` is the last of P6's four PRs, with `untangle/aggregate-name`
folded in. Its design is `old-suite-split` research's §4 (`test_queue_attempts.py`), §5 and
§7 item 3 (2026-12-08, read on `37ef073ae`), built on `86bcfd3da`.

1. **Main-red reads the jobs, not the old suite.** `new_failures` is gone, with its read of
   the `junit-required-tests` artifact and its import of `ci_required_tests`' quarantine. The
   alarm names the attempt's failed jobs, each with its link, from the one jobs read that
   also gives the verdict, so the alarm's own fallible read and its swallowed exception go
   too. `--dry-run` prints the alarm's body. The manifest's `main_red.py` edit goes: its
   names no longer exist.
2. **The gate's name is read from the ruleset, once.** `ruleset_drift.py`, the one reader of
   `docs/ops/merge-queue-ruleset.json`, gives `REQUIRED_CHECKS`. A Tests run's jobs among
   them are its gate: main-red's verdict, and the job `queue_attempts.py` reads no test from.
   `REQUIRED_JOB` and `AGGREGATE_JOB` go. Not filtered to GitHub Actions' App id (15368):
   `required-checks.test.ts` already holds that no job takes another App's check's name, so
   the filter would only copy that id into Python. No YAML is parsed: neither workflow
   installs PyYAML, and the run's own jobs are `tests.yml`'s.
3. **Several required jobs in one run** give one verdict: red if one is red, else theirs
   when they agree, else none. Today a Tests run has one, `required-tests`.
4. **`queue_attempts.py`'s old-suite half is whole lines,** so its edit takes it exactly: the
   oracle's `NO_TEST_RAN` check (now beside GitHub's own step in `_failed_jobs`;
   `STOPPED_LINES` and `stopped_before_tests` go), the pytest ids (`_python_ids`), the run's
   selection (`_selection`, its parameter, its argument and its branch of the count, which
   absorbs `is_selected`), their imports and their docstring lines. A scratch apply of the
   edit with `ci/kit/cutover.ts` `edited` leaves a module that, beside the edited test file,
   passes its 19 tests.
5. **`test_queue_attempts.py` gets an edit of its own.** The refused-image case is its own
   test, named whole; the GitHub-step and `Install` cases stay as a new test. The pytest-id
   cases (the `tests/test_owner_router.py` replay, the selection cases, an unreadable
   selection) are one test, named whole. The two `selection=None,` lines and the one
   `_selection` patch left in tests that stay are whole lines.
6. **Two `ci/guards/rules.ts` rows go**, as the ratchet asks: `scripts/main_red.py` and
   `scripts/tests/test_queue_attempts.py`.
7. **Left:** `main-red.yml`'s header still says the test ids a red run names are the old
   stack's, and that the quarantine never triggers it. Both still hold until the cutover,
   whose edit takes the first; no workflow changes here.
