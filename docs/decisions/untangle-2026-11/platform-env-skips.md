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
   `runs-in=<workflow>:<job>`, whose job's `runs-on` is not that platform's runner family,
   whose job runs no step that takes the file (project `include`, `--tags-filter`, filters),
   or whose workflow's `pull_request` paths leave the file out.
3. **The review covers the run.** The `runs-in=` job is path-filtered and not a required
   check, so `REVIEW.md` counts a red or absent run of it as Important.

Not built: a `guards` count on `Counts` (nothing but a test would read it).

## Unproven

- That the review sees non-required check results.
- The import closure: rule 5 reads the test file's path, not what it imports.
- Run steps outside `npm run <script> -w <ws>` and `npm test -w <ws>` fail the guard loudly
  until their form is added.
- node:test's `{ skip }` stays a counted skip (none exist).
