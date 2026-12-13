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
  `afterEach` fails a test that passed; after a failed test its fault is dropped unseen (measured
  on Node 22.23.5; the docs do not say). A test's `t.after` runs past the `afterEach`, and
  `t.passed` there says whether it passed.
  Cypress's advice to clean before rather than after is for its own reloads, and cleaning before
  needs a baseline apart from the story, which this suite has not.
- Other app e2e files: `follow.test.mjs` holds no owner state; the desktop e2e files write no
  policy and already restore in `finally`.

## Decisions

1. **One `beforeEach`/`afterEach` pair beside the suite's `before`/`after`.** What a test
   changes of the owner's saved state is put back after it, pass or fail: the policy as the test
   found it (rewritten only when it differs, the write's 200 asserted); each connection,
   computer, pairing and API key new since the test's start undone, from one table (`UNDO`:
   `connections/revoke`, `devices/revoke`, `devices/answer` refusing, `keys/delete`; ids
   compared with the test's start, each 200 asserted); and each run left `waiting` cancelled
   (each 200 asserted, the list asserted one page). Waiting runs go first: a policy written back
   (a fallback, a place) could start one before the hook read the runs. A new test cannot forget
   it. Each such restore in a `finally`, or a `t.after` per test, was copies a new test could
   forget; only files, which the hook cannot tell apart, are each test's own (decision 8).
2. **What later tests build on is kept by name** (`keep()`: the policy and all `held()`
   returns, the connections, API keys, computers and pairings, as they stand). "the owner makes
   an agent ..." keeps helper's pin after its write; "the sources screen offers ..." keeps the
   Groq key once its table shows it. Code mode, kept until now only because nothing put it back,
   now goes back after "every screen opens ..."; nothing after reads it but the CSRF test, which
   flips whatever it reads. The Test OAuth connection, which no later test reads (M10), now goes
   after its own test.
3. **The hooks act only while the page holds the owner's session** (`signedIn`), the one `api`
   calls with: none before the first test signs in, none after "a screen still loading never
   paints over the signed-out view" signs out. A test that ended on another site (a sign-in's
   page) leaves the page there, so the `afterEach` first goes back to `${ORIGIN}/app` whenever
   the page is off the doors' origin and not the blank page before the first test: that test's
   own changes are put back, and the next `beforeEach` keeps none of them (M21; M16x proves
   only the earlier placement, in the `beforeEach`).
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
7. **Review 6320958511.** #6080 merged first, its own key's revoke and its files' removal in a
   `finally` (`cleanOwnRecord`); merged in here, the hook revokes its key, and its files went to
   `cleanUp` (decision 8), which removed `cleanOwnRecord`. "an agent whose agent.json is refused
   ..." put helper's agent.json and its forged mcp.json back in a `finally` each, also now
   `cleanUp`'s.
8. **Review 6086c.** The files rule held of fewer tests than decision 7 said, and its two
   `finally` blocks told a failed write-back over the test's own failure. Now one helper,
   `cleanUp(t, fn)`, runs a test's own cleanup in `t.after`: its fault fails the test only when
   the test passed (`t.passed`), and past a failure it is logged, so the test's failure is the one
   told (M17). `removeFile` and `putBack` assert what the doors answer, an entry or a count, not
   the status alone: a lost etag check answers 200 with `conflict`. Every test that writes files
   for itself alone uses it: #6080's test (its folder; its inline removal and `cleanOwnRecord`
   go, so no `not_found` is accepted), the refused agent's (agent.json written back, mid-test too
   since its next step sends to helper; mcp.json removed), the agent form's (`subscribed`), every
   screen's (`beat.txt`), the mail test's (`versions.md`) and the payload test's (its two files,
   helper's AGENTS.md written back), and since decision 9 the agents the run tests make. The
   "laptop" API key is the hook's: `keys/list`'s live keys
   join `UNDO`, deleted by `keys/delete` (M18). Files are per test, not the hook's, because
   which files are the story's (helper's) only the test knows. #6080's test now opens the app
   before its first `api` call, so a test failing on another site fails it no more (M16).
9. **Review 6086d.** The run tests' agents stayed: the moves test now removes `drifter` and the
   handed-run test `handed`; `waiter`, which the run-waits test makes and the key test runs on
   too, goes after the key test. A grep of the file for `agents/`, "Make the agent" and every
   file write finds no other write a test leaves: helper is the story's, the leaked-token test's
   writes are refused (403 asserted), and the payload test's markup names are refused (400).
   `cleanUp` keeps each test's steps in one list, run by one `t.after`: every step runs whichever
   fails, then the first fault is thrown when the test passed, the rest logged (M19); node:test
   stops a test's `after` hooks at the first that throws, which one `t.after` per step let skip
   the later steps. The `beforeEach` went back on the app after an off-site failure (now the
   `afterEach`, decision 10).
10. **Review 6086e.** Past a failed test node:test drops an `afterEach` fault unseen, so a
   refused policy write-back left later tests failing with no word why. The `afterEach` now
   takes its test and runs `restore()`: a fault fails a test that passed, and past a failed one
   it is logged, as `cleanUp` does (M20). The off-site `goto` moved from the `beforeEach` to the
   start of `restore()`, so a test that wrote state and ended on another site has its own
   changes put back (M21). The no-credit test's poll had its own 50 s deadline inside a 60 s
   budget, after a wait of up to 30 s: it now polls until its budget ends (`t.signal`), as the
   mail test's poll also stops on it (decision 11 moved both checks after each read). The
   malformed-hash and framing tests (33, 34) had 30 s budgets, no more than one Playwright
   wait; now 60 s, as the rest.
11. **Review 6086f.** Both polls checked `t.signal` before each read, so a read that answered
   after the budget ended could still leave the loop, and the body went on to reload or click
   on the page the hooks and the next test use. Each poll now checks the signal after each read,
   so a body past its budget leaves only by throwing (M22). A step added to `cleanUp` once the
   test's budget ended or its cleanup began would never run (the mail test's versions.md, made
   after its hooks): `cleanUp` now throws instead, so the body stops before writing what the
   step undoes (M23).

## Mutations

| # | Mutation | Without (main, or the half under test) | With it |
|---|---|---|---|
| M1 | "the default places ..." expects `default_places` `["mutated"]` | main: 4 fail: 15, 16, 20, 32 | 1 fails: 15 |
| M2 | the moves test expects its move to `["mutated"]` | main: 4 fail: 10, 17, 18, 19 | 1 fails: 10 |
| M3 | the hook cancels runs in state `"mutated"`, not `"waiting"` | - | 3 fail: 17, 18, 19 |
| M4 | the hook never writes the policy back | - | 4 fail: 12, 16, 20, 32 |
| M5 | the pin test skips its keep | - | 5 fail: 12, 14, 15, 20, 32 |
| M6+M7 | the no-credit test waits for "mutated"; the key test expects its server's key among the keys (one run) | the hook without its connections half: 5 and 12 fail; OpenRouter and the server's key stay active through every later test | 5 and 12 fail; after each, Groq alone is active |
| M8 | the hook revokes nothing | - | none fail; OpenRouter stays active through every later test (probe) |
| M9 | the Groq test skips its keep | - | 36 of that tree's then 47 fail, from what is now test 8 on |
| M10 | the Test OAuth test skips the keep it then had | - | none fail, so that keep went |
| M11 | "a protected copy's pairing ..." expects its row to say "This is its protected copy" (after Laptop pairs, before its replacement does) | the hook without its devices half: 3 fail: 28, 29, 44 | 1 fails: 28 |
| M12 | "of two quick answers ..." fails before its "Not mine" clicks | the hook without its devices half: 3 fail: 27, 29, 44 | 1 fails: 27 |
| M13 | the hook undoes connections alone, no computers or pairings | - | 1 fails: 29 |
| M14 | #6080's test expects "Mutated" among the pin's sources (its key connected, not yet disconnected) | the hook without its connections half: 1 fails: 7 | 1 fails: 7 |
| M15 | the refused agent's test expects its line to end in "mutated" (helper's agent.json broken) | - | 1 fails: 39; its `finally` wrote agent.json back (200 asserted) |
| M16 | test 6's sign-in page is answered "stuck" by a route, so it fails at its `waitForURL` (5 s) on that site | dc9eb25e8: 2 fail: 6, and 7 (`null.access_token`) | 1 fails: 6 |
| M16x | M16, and #6080's test then fails after connecting My LLM (M14's mutation); a probe at test 33 finds no My LLM key active | 432b4f7e9: 3 fail: 6, 7, and 33 ("a My LLM key is still active": the `beforeEach` found the page off-site, so nothing was put back) | 2 fail: 6 and 7 |
| M17 | M15's body failure, and `putBack` writes with etag `""` (the file there, so `conflict`) | dc9eb25e8, its write-back's assert made to fail: 1 fails: 39, telling the write-back's answer, not the body's | 2 fail: 39 telling `'fact' !== 'mutated'`, its cleanup's fault logged; 32 (body passed) telling its cleanup's |
| M18 | a probe after the payload test: the tests' own files and agents gone (`drifter`, `handed`, `waiter` since decision 9), helper's AGENTS.md not the payload, no API key live | dc9eb25e8: 1 fails: 33, `beat.txt` still there | none fail |
| M19 | the payload test's two file removals fault (their paths made wrong), so its third step, helper's AGENTS.md written back, must still run; a probe at test 33 reads it | 432b4f7e9: 2 fail: 32 (the first removal's fault), and 33 ("helper's AGENTS.md is still the payload") | 1 fails: 32, telling the first removal's fault, the second logged |
| M20 | "the default places ..." fails with its places written (M1's mutation), and the hook's policy write-back sends a stale generation, so it is refused | 34a00f3b7: 8 fail (9, 12, 14, 15, 16, 20, 21, 32); 15 tells only its body, and its refused write-back is told nowhere | the same 8 fail; 15's refused write-back is logged under its name ("policy generation changed") |
| M21 | #6080's test connects My LLM, then ends failing on auth.test's 404 page; a probe at test 33 finds no My LLM key active | the `goto` put back in the `beforeEach`: 3 fail: 7, 33 ("a My LLM key is still active"), and 46 (the mutation's own request to `auth.test/elsewhere`) | 2 fail: 7, and 46 (that request) |
| M22 | test 5's first read answers `false` 61 s after it starts, past its 60 s budget; a probe before its reload says whether the body went on | cdcd2f5e3: 5 times out, and the probe prints: the body reloaded the page past its budget | 5 times out; no probe line: the body threw after the read |
| M23 | the mail test sleeps 125 s, past its 120 s budget, just before its `cleanUp` step; a probe after the step says whether the body went on to make versions.md | cdcd2f5e3: 25 times out, and the probe prints: the step was added, never to run, and the body went on | 25 times out; no probe line: `cleanUp` threw |

Test numbers are this head's, where #6080's test is 7, the moves test 10 and #6082's handed-run
test 11. M1 to M5 and M8 to M10 ran before either merged in, with two tests fewer; M6+M7's "with
it" and M11 to M13 ran with #6082 in; M14 and M15 at dc9eb25e8; M16 at 8d5c6d99f; M16x and
M17 to M19 at the fix 13ba96716 (their "without" at 432b4f7e9 or dc9eb25e8, as each says); M20
at the fix d8ca7c60e; M21 to M23 at the fix 97f50bb86. M6 to M8 read the active connections
after each test with a probe copy of the suite (an extra `afterEach` logging `connections/list`,
run after the hook's). No test reads a stray key, so M8 and M14 fail none past their own; the
probe is M8's proof, as M18 is for the files and the API key. No test removes a fallback while
its run waits, so the runs-first order has no mutation of its own. node:test counts a timed-out
test as cancelled, not failed, so M22 and M23 read `# fail 0` beside their `not ok`. Unmutated:
`npm run test:app -w doors` 49 of 49 (`app.e2e.mjs`'s 46 and `follow.test.mjs`'s 3).

## Left, and why

- A timed-out test's body is abandoned by node:test, not stopped, so it could still act after
  the hooks run. Each budget is 60 s or more, past any one Playwright wait (30 s), so a stuck
  step throws first; tests 33 and 34 had 30 s and now have 60 s. The two polls that could
  outlast a budget (the no-credit test's, the mail test's) check `t.signal` after each read and
  throw past it, and a `cleanUp` step added past it throws. A test whose many steps together
  outrun its budget could still take one more step late; none comes near it today.
- Files are story state most tests keep (helper and its files), so the hook does not hold them;
  a test that writes files for itself alone removes them, or writes them back, in `cleanUp`.
  Policy, connections, API keys, computers, pairings and waiting runs are the hook's.
- Not taken back, since no door does: posts in the owner's room (mail, once sent; "every screen
  opens ...", the mail test and the payload test post), past runs, and the older versions the
  saves leave (the mail test removes its own; "a save re-lists ..." saves helper's AGENTS.md
  unchanged). The mail test's check takes its own post or the earlier "good morning".

## Owed

- [x] ~~#6082 (`untangle/place-app-names`) drops its new test's inline cancel ("so no later test
  finds it"), keeping its `waiting` assertion, when it merges `origin/main` after this.~~ #6082
  merged first, so this PR merged it in and dropped the cancel, keeping the assertion.
- [x] ~~#6080 (`untangle/custom-source-app`) puts its new test's `/workspace/sources` removal and
  its key's disconnect in a `finally`, when it merges `origin/main` after this.~~ #6080 merged
  first with both in a `finally` (`cleanOwnRecord`); this PR merged it in, the hook revoking its
  key and `cleanUp` removing its folder (decisions 7 and 8).
