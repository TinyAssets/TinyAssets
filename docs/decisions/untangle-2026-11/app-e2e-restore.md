# app-e2e-restore as built (2026-12-13)

Review 6320112606 of #6076, nit 4904337942: the app browser test's overrides tests put the
owner's policy back only on their last lines, so one failing step failed later tests on its
knock-on. No line of `tasks.md`, `docs/commitments.md` or a decision log names this branch, nor
owes the nit, so this PR ticks none and adds none. Tests only; no behaviour changes.

## Research, in short

- `platform/doors/test/app.e2e.mjs` is one story in one tab: later tests build on earlier ones.
  Five tests put the policy back on their last lines (the run-waits test, the key test, an
  agent's places, the default places and orders, the stale screen), and the moves test cancels
  its waiting run on its last line. Restores already in a `finally` (routes, the sign-in script,
  the viewport, held answers) were right and stay.
- Shown on main: one failing assertion in "the default places and the owner's orders ..."
  failed four tests (its own, the stale screen as the nit said, the talk drop and the payload
  test); one inside the moves test's `try` left drifter's run waiting, and three sign-in tests
  after it failed.
- A probe logging the policy and unsettled runs after every test: the policy changes after only
  the sign-in, helper's pin and code mode, and no run waits at any test's end.
- node:test runs a top-level `afterEach` after a failed or timed-out test, and a failing
  `afterEach` fails the test it ran after (measured on Node 22.23.5; the docs do not say).
  Cypress's advice to clean before rather than after is for its own reloads, and cleaning before
  needs a baseline apart from the story, which this suite has not.
- Other app e2e files: `follow.test.mjs` holds no owner state; the desktop e2e files write no
  policy and already restore in `finally`.

## Decisions

1. **One `beforeEach`/`afterEach` pair beside the suite's `before`/`after`.** What a test
   changes of the owner's saved state is put back after it, pass or fail: the policy as the test
   found it (rewritten only when it differs, the write's 200 asserted), and each run left
   `waiting` cancelled (each 200 asserted, the list asserted one page). A new test cannot forget
   it. Each restore in a `finally`, or a `t.after` per test, was six copies a new test could
   forget.
2. **The pin is kept by name.** "the owner makes an agent ..." writes helper's pin, which later
   tests run on; it calls `keepPolicy()` after the write. Code mode, kept until now only because
   nothing put it back, now goes back after "every screen opens ..."; nothing after reads it but
   the CSRF test, which flips whatever it reads.
3. **The hooks act only while the page holds the owner's session** (`signedIn`), the one `api`
   calls with: none before the first test signs in, none after "a screen still loading never
   paints over the signed-out view" signs out.
4. **The inline restores go**, with the `before` reads only they used. The moves test keeps its
   assertion that drifter's run still waits; the hook stops it.

## Mutations

| # | Mutation | Without the hook (main) | With it |
|---|---|---|---|
| M1 | "the default places ..." expects `default_places` `["mutated"]` | 4 fail: 13, 14, 18, 30 | 1 fails: 13 |
| M2 | the moves test expects its move to `["mutated"]` | 4 fail: 9, 15, 16, 17 | 1 fails: 9 |
| M3 | the hook cancels runs in state `"mutated"`, not `"waiting"` | - | 3 fail: 15, 16, 17 |
| M4 | the hook never writes the policy back | - | 4 fail: 10, 14, 18, 30 |
| M5 | the pin test skips `keepPolicy()` | - | 5 fail: 10, 12, 13, 18, 30 |

Unmutated: `npm run test:app -w doors` 47 of 47.

## Left, and why

- A timed-out test's body is abandoned by node:test, not stopped, so it could still act after
  the hook runs. None does today: the suite's Playwright waits (30 s) end before each test's
  budget (60 s or more), so a failed step throws first. Nothing to fix until a test's own wait
  outlasts its budget.
- Files and connections are story state most tests keep, so the hook holds neither; a test that
  writes either for itself alone puts it back in a `finally`.

## Owed

- [ ] #6082 (`untangle/place-app-names`) drops its new test's inline cancel ("so no later test
  finds it"), keeping its `waiting` assertion, when it merges `origin/main` after this.
- [ ] #6080 (`untangle/custom-source-app`) puts its new test's `/workspace/sources` removal and
  its key's disconnect in a `finally`, when it merges `origin/main` after this.
