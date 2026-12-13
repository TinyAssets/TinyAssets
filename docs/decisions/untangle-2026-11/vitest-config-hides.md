# vitest-config-hides: coverage read from what ran (2026-12-09)

#5988 set out to stop a Vitest config option from hiding a test file from its CI leg. It
ends by deciding coverage from the reports the legs write, not from a model of the legs.

## Why the static model was dropped

Coverage was first decided by reading scripts, configs and folders: which projects each
config makes, which leg's script picks each, and which class runs it. Four review rounds
each found a fifth way past that model:

- a script form;
- a plugin's config hook;
- a large test in a project no sizes leg picks;
- npm's `pre`/`post` scripts;
- a file in a folder no project globs (`contract/test/big.test.ts`).

Each was patched. Fact 14 says patches like these mean a bad shape, so the question went
back to research before a fifth patch. Three shapes were measured at 788c73f01 (Vitest
5.0.5):

- **(a) Another static rule.** This was the review's fix. It closes the folder path and
  nothing else: it is a fifth rule over a model of Vitest's globbing, and every round had
  found the next divergence.
- **(b) `vitest list` per leg.** It is not sound, and the sound form costs too much:
  - `--filesOnly` ignores `--tags-filter`, `--shard` and `-t`. Owner lists its 92 files under
    `!large`, under `large` and under `--shard=1/3` alike.
  - The default static parse fails on files that register tests through a helper.
  - Full collection is sound, but costs about 8 minutes of runner time per run (owner alone
    185 s and 195 s).
  - It still needs the script parse and the pre/post rule.
- **(c) The reports the legs already upload.** This was chosen. A dry run over Tests run
  48231967608's 25 reports found:
  - 254 of 254 tracked files reported;
  - 12 tests that passed in no leg, all the darwin-only `fold.test.ts` tests under their
    `runs-in=` guard;
  - 0 passed only in the other class;
  - 21 test names repeated within a file, so a test is an occurrence, not a name.

  A `-t` matching nothing gives a green leg with every test `skipped`, so the check is per
  test, not per file.

Deleted with the model: `readSpaces`, `Space`/`Spaces`, `unpicked`, the pre/post rule and
their seven mutation rows.

## What the gate reads now

`platform/ci/coverage.ts` runs over the `tests-report-<n>` and `sizes-report-<n>` artifacts
of this workflow run.

It fails, loudly:
- a leg the two matrices list with no report, or one that does not parse;
- a report from no listed leg;
- a tracked `platform/**/*.test.ts` in no report, or a reported file that is not tracked;
- a test occurrence, keyed on (file, titles, index), that passed in no leg of its class.
  Tagged `large` must pass in a sizes leg, anything else in a tests leg.

The one exemption is a test inside a `runs-in=` guard (`timeouts.ts` `platformGuards`, the
parse `guardProblems` holds to its job). It applies only when both hold:
- the test is placed within the guard's span, by the report's `location`, which `project()`
  makes every project give;
- the test is named below the guard's titles.

Either alone lets a test through that runs nowhere:
- **Titles alone** pass a plain suite beside the guard with its titles (review thread
  4852195034).
- **Span alone** passes a test made by a function written inside the guard but registered in
  a suite beside it.

A guard whose titles another test or suite in its file could have (the same literals, or a
computed or `.each` title) is refused by `guardProblems` and exempts nothing. A test a helper
in another file registers is placed at the helper's call, so it is never within a guard it
was not called in.

## Why steps of `required-tests`, not a job

The queue's check timeout is 35 minutes. The legs' watchdog is 29 and `required-tests`' is 5,
so a job between them would leave 1 minute (`required-checks.test.ts`).
Corrected by `budgets-remeasure.md`: the legs' watchdog is 30, the ceiling, so it would leave
none.

So the check is the last four steps of `required-tests`: setup-node, `npm ci`, the download
of this run's `*-report-*` (no `run-id`), then the check. They come after the step that
requires the legs passed. `required-tests` needs `platform-tests` and `platform-sizes`.
`legs.test.ts` `ranGateProblems` holds all of it, step for step.

On d88fb825e (run 48238590537) the steps took 16 s, the check itself 1 s: "25 reports, 255 test
files: every test ran".

## What stays outside, and who holds it

- **A platform-only test (`runs-in=`), run in another workflow.** Held by `guardProblems` and
  `stepMiss` in `legs.test.ts`: the guard's form, its job, the job's steps, and its trigger
  on the file.
- **A test file another runner runs** (`doors/test/follow.test.mjs`, `node --test` in
  `platform-app`). `coverage.ts` `ELSEWHERE` names its job. `legs.test.ts`
  `elsewhereProblems` requires such a job for every test-named file that is not `.test.ts`,
  and requires the job's script to name the file.
- **A leg that is not Vitest's** (the typecheck, the memory legs, the desktop app). Held by
  `coverageProblems` and `reportProblems` in `legs.test.ts`, as before.
- **A test registered only under some condition at collection time.** Nothing sees a test
  that is never registered: it is in no report, and no static shape sees it either. Review
  and the hygiene gate (`scripts/test_hygiene_gate.py`) are where removed or emptied tests
  are caught.
- **A forged report.**
  - `reportProblems` keeps a wrapper out of the uploading jobs.
  - `configProblems` keeps reporter options out of configs.
  - A globalSetup rewriting the report is deliberate sabotage, as is a config replacing a
    made plugin's hooks.
- **Local feedback.** There is none by design: coverage is decided in CI. `node
  ci/coverage.ts <dir>` checks a run's downloaded artifacts locally.
