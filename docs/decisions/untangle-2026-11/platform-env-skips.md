# Platform environment guards: counted apart, proved by their job

`process/platform-env-skips`, as built. The research (coordinator-only) is summarised here.

## The problem

A platform test that can run on one platform only, such as `fold.test.ts`'s
`describe.skipIf(process.platform !== "darwin")(...)` run by `platform-desktop-macos.yml`'s
`fold-disk` job on a Mac, counted as a new skip in `scripts/platform_tests.py`. Its PR had to
borrow `Test-Removal: wrong`. Python's gate already has environment guards (`runs-in=`).

## The decision

One keyword, two halves, each where it can see what it checks:

1. **The gate counts it apart** (`scripts/platform_tests.py`, base against head, as text).
   Only the exact form `describe|it|test.skipIf(process.platform !== "<p>")(...)` or
   `.runIf(process.platform === "<p>")(...)`, `<p>` one of `darwin`, `linux`, `win32`, stops
   counting as a skip. Cases and expectations are compared in total and outside guards, so
   wrapping an existing case in a guard is a removal. Every other `skipIf`/`runIf` stays a
   skip. The gate never reads `runs-in=` and executes nothing.
2. **The proof** (`platform/ci/guards/legs.test.ts`, in the required `platform-tests` leg).
   `platformGuards()` beside `largeTests()` in `platform/ci/timeouts.ts` reads every guard
   on `platform`; `guardProblems()` fails one that is not the exact form, names no existing
   `runs-in=<workflow>:<job>`, sits inside a guard of another platform, whose job's `runs-on`
   is not that platform's runner family, or that is not held by an allow-list, the way the
   legs' `STEPS` hold theirs: the workflow's keys (`GUARD_WORKFLOW_KEYS`, no `env`, `defaults`
   only `DEFAULTS`), the job's (`JOB_KEYS` but `strategy`), and its steps exactly
   `GUARD_SETUP` then one proving step carrying only `run`, `name` and `working-directory`.
   The proving step must take the file (project `include`, `--tags-filter` against the guard
   and the cases in it, filters that are plain path words with no shell syntax, one a
   substring of the file's path), and the workflow's `pull_request` paths must take it and
   name no `branches`, `branches-ignore` or `types`, which the guard does not read. The
   workflow's other jobs cannot reach this one: each runs on its own runner with its own
   `env` and `$GITHUB_ENV`, and this job has no `needs`.
3. **The review covers the run.** The `runs-in=` job is path-filtered and not a required
   check, so `REVIEW.md` counts a red or absent run of it, on a PR the job's paths trigger,
   as Important, and the reviewer posts once every other check settles: a run never started
   or cancelled is absent.

Not built: a `guards` count on `Counts` (nothing but a test would read it).

## Unproven

- A case moved into a guard beside a new unguarded one holds both counts: the gate cannot
  see it, so the review reads a newly guarded block against what left the unguarded part.
- The import closure: rule 5 reads the test file's path, not what it imports.
- Run steps outside `npm run <script> -w <ws>` and `npm test -w <ws>` fail the guard loudly
  until their form is added.
- node:test's `{ skip }` stays a counted skip (none exist).
