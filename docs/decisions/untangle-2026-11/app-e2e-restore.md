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
   found it (rewritten only when it differs, the write's 200 asserted); each connection,
   computer and pairing new since the test's start undone, from one table (`UNDO`:
   `connections/revoke`, `devices/revoke`, `devices/answer` refusing; ids compared with the
   test's start, each 200 asserted); and each run left `waiting` cancelled (each 200 asserted,
   the list asserted one page). A new test cannot forget it. Each restore in a `finally`, or a `t.after` per test, was copies a new test
   could forget.
2. **What later tests build on is kept by name** (`keep()`, the policy and the connections as
   they stand). "the owner makes an agent ..." keeps helper's pin after its write; "the sources
   screen offers ..." keeps the Groq key once its table shows it. Code mode, kept until now only
   because nothing put it back, now goes back after "every screen opens ..."; nothing after
   reads it but the CSRF test, which flips whatever it reads. The Test OAuth connection, which no
   later test reads (M10), now goes after its own test.
3. **The hooks act only while the page holds the owner's session** (`signedIn`), the one `api`
   calls with: none before the first test signs in, none after "a screen still loading never
   paints over the signed-out view" signs out.
4. **The inline restores go**, with the `before` reads only they used. The moves test keeps its
   assertion that drifter's run still waits, and the handed-run test (#6082, merged in) its own
   that its run waits; the hook stops both. The no-credit test's unasserted Disconnect click
   goes. The key test's disconnect of the MCP server's key stays: it is the step the test asserts
   (disconnected where it is shown, under its own heading), and the hook revokes the key only
   when a step before it failed.
5. **Review 6320531920's nit** (the two keys a failing step left connected) is decision 1's
   connections half, rather than a `finally` in each test.
6. **Review 6320744628's Important** (a device test failing mid-way left its computer paired
   and its pairing pending, failing two later device tests) is decision 1's computers and
   pairings half. The protected copy's last-line removal and the stacked name's, which assert
   nothing of their own, go. The asserted removal of Studio Mac ("Removed Studio Mac.") stays,
   as do the mid-test removal of the forged name and the quick answers' "Not mine" clicks, which
   are what their tests check.

## Mutations

| # | Mutation | Without the hook (main) | With it |
|---|---|---|---|
| M1 | "the default places ..." expects `default_places` `["mutated"]` | 4 fail: 14, 15, 19, 31 | 1 fails: 14 |
| M2 | the moves test expects its move to `["mutated"]` | 4 fail: 9, 16, 17, 18 | 1 fails: 9 |
| M3 | the hook cancels runs in state `"mutated"`, not `"waiting"` | - | 3 fail: 16, 17, 18 |
| M4 | the hook never writes the policy back | - | 4 fail: 11, 15, 19, 31 |
| M5 | the pin test skips its keep | - | 5 fail: 11, 13, 14, 19, 31 |
| M6+M7 | the no-credit test waits for "mutated"; the key test expects its server's key among the keys (one run) | 5 and 11 fail; OpenRouter and the server's key stay active through every later test | 5 and 11 fail; after each, Groq alone is active |
| M8 | the hook revokes nothing | - | none fail; OpenRouter stays active through every later test (probe) |
| M9 | the Groq test skips its keep | - | 36 of 47 fail, from 7 on |
| M10 | the Test OAuth test skips the keep it then had | - | none fail, so that keep went |
| M11 | "a protected copy's pairing ..." expects its row to say "This is its protected copy" (after Laptop pairs, before its replacement does) | 3 fail: 27, 28, 43 | 1 fails: 27 |
| M12 | "of two quick answers ..." fails before its "Not mine" clicks | 3 fail: 26, 28, 43 | 1 fails: 26 |
| M13 | the hook undoes connections alone, no computers or pairings | - | 1 fails: 28 |

Test numbers are this head's, where #6082's handed-run test is 10. M1 to M5 and M8 to M10 ran
before #6082 merged in, with one test fewer; M6+M7's "with it", and M11 to M13, ran at this
head. M6 to M8 read the active connections after each test with a probe copy of the suite (an
extra `afterEach` logging `connections/list`, run after the hook's). No test reads a stray key,
so M8 fails none; the probe is its proof. Unmutated: `npm run test:app -w doors` 48 of 48
(`app.e2e.mjs`'s 45 and `follow.test.mjs`'s 3).

## Left, and why

- A timed-out test's body is abandoned by node:test, not stopped, so it could still act after
  the hook runs. None does today: the suite's Playwright waits (30 s) end before each test's
  budget (60 s or more), so a failed step throws first. Nothing to fix until a test's own wait
  outlasts its budget.
- Files are story state most tests keep, so the hook does not hold them; a test that writes
  files for itself alone puts them back in a `finally`. Policy, connections, computers,
  pairings and waiting runs are the hook's.

## Owed

- [x] ~~#6082 (`untangle/place-app-names`) drops its new test's inline cancel ("so no later test
  finds it"), keeping its `waiting` assertion, when it merges `origin/main` after this.~~ #6082
  merged first, so this PR merged it in and dropped the cancel, keeping the assertion.
- [x] ~~#6080 (`untangle/custom-source-app`) puts its new test's `/workspace/sources` removal and
  its key's disconnect in a `finally`, when it merges `origin/main` after this.~~ The hook now
  revokes a connection a test opened, so only the files are #6080's.
- [ ] #6080 (`untangle/custom-source-app`) puts its new test's `/workspace/sources` removal in a
  `finally` when it merges `origin/main` after this; its key's disconnect is the hook's on a
  failure.
