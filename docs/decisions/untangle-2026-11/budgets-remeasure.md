# budgets-remeasure as built (2026-12-13)

`untangle/budgets-remeasure`: `ci-timeouts.md`'s owed `budgets-variance.md` item 7, whole:
`budgets.json` re-measured over three merge-group runs, and the factor set from their usual
runners' own variance. Research first (Fact 14), read-only: the Actions REST API (four
merge-group runs' and three open PRs' reports, 182 in all, and the runs' job times) and local
reads through `budgets.mjs`'s and `classes.ts`'s own functions.

## The runs and the call

1. **The runs.** The merge-group `Tests` runs after #6088 (18:44:11Z), all successful on their
   first attempt: 49148839798 (#6089), 49151118460 (#6092), 49156156727 (#6086) and
   49158478547 (#6094, the legs' storage in memory). The latest three are measured; the first
   is read as a check. Each has `tests-report-0` to `-15` (the sandbox's guards have their own
   leg since #6089) and `sizes-report-0` to `-9`.
2. **One call** over the three runs' 78 reports, from `platform/`:
   `node ci/budgets.mjs --measured "CI merge-group runs 49151118460 (#6092 at 469e0fd81), ..."`
   and the reports. Every figure is re-measured, none kept from a local or by-hand read:
   `sandbox/workerd`'s by-hand note (`sandbox-look-clock.md` decision 5) is gone. The runner
   is 21.37 ms (22.58 before, one PR run). The legs read 14.5 to 29.5 ms in two clusters (the
   two CPU types `budgets-variance.md` item 1 saw); none is a slow runner (the highest reads a
   speed of 1.38), so no figure's slow runner is past the factor.

| Figure | Slowest (ms) | Budget at speed 1 (s) |
|---|---|---|
| `ci/guards` | 4,739 to 4,943 | 19 to 14 |
| `ci/workerd` | 205 to 164 | 5 to 5 |
| `codemode/guards` | 96 to 81 | 5 to 5 |
| `codemode/workerd` | 829 to 754 | 5 to 5 |
| `contract/guards` | 5,503 to 6,434 | 23 to 18 |
| `deploy/guards` | 2,000 to 2,017 | 8 to 6 |
| `desktop/guards` | 401 to 523 | 5 to 5 |
| `desktop/runner` | 2,507 to 2,432 | 11 to 7 |
| `doors/guards` | 1,771 to 1,902 | 8 to 6 |
| `doors/workerd` | 3,382 to 3,221 | 14 to 9 |
| `files/guards` | 1,238 to 1,554 | 5 to 5 |
| `files/workerd` | 192 to 260 | 5 to 5 |
| `gateway/guards` | 653 to 745 | 5 to 5 |
| `gateway/workerd` | 4,687 to 4,720 | 19 to 13 |
| `import/guards` | 8,427 to 7,597 | 34 to 21 |
| `owner/guards` | 2,996 to 2,033 | 12 to 6 |
| `owner/workerd` | 21,571 to 24,170 | 87 to 67 |
| `sandbox/guards` | 7,326 to 6,690 | 30 to 19 |
| `sandbox/runner` | 10,892 to 10,475 | 44 to 29 |
| `sandbox/workerd` | 207 to 72 | 5 to 5 |
| `sources/guards` | 571 to 445 | 5 to 5 |
| `starter/guards` | 6 to 6 | 5 to 5 |
| `large` | 70,375 to 83,870 | 282 to 231 |

Every slowest test is the one named before but `sandbox/workerd`'s (now "a template move never
moves in a start ..."). Three rose over 25%, all under the 5 s floor before and after:
`desktop/guards` (30%), `files/guards` (26%) and `files/workerd` (35%). Their old figures were
one PR run's draw, on runners reading faster than the reference (16.5 and 20.8 ms, so counted
at a speed of 1); here 49156156727's desktop leg and 49151118460's files leg drew 28.1 and
27.6 ms runners whose tests still read 1.25 to 1.35 times the other runs' after scaling. The
large figure (`owner.test.ts`'s migration from each version) rose 19%, as it grows with each
migration.

## The factor: 2.75 (4 before)

It lives in `budgets.json` alone (`classes.ts` `derived` reads it; `derive` copies it).

- **The usual runners' own variance is about 2.2 times**: `budgets-variance.md` item 1, 300
  runs, leg times over their neighbours' median, the highest but one 2.13 and 2.24, unscaled.
- **These runs sit inside it.** Each test's time over its runner's speed, against the three
  runs' reference: of the 1,036 tests whose median is 250 ms or more, each run over the test's
  own median is p99 1.43, at most 1.94 (unscaled p99 1.49, at most 3.30: the scaling halves the
  spread). Held out, figures derived from three of the four runs and the fourth's every test
  against them: the worst is 1.30 times its figure (`owner/guards/alarm.test.ts`, 3,516 ms in
  49148839798), then 1.29, 1.13 and 1.11.
- **The factor gives 2.2 a fifth to spare**, the measured-limits rule's margin, as
  `budgets-variance.md` item 5 gave the watchdogs: 2.2 / 0.8 = 2.75. The floor stays Vitest's
  5 s, so the factor moves only projects whose slowest passes 1,818 ms. Bazel's rule is the
  same aim: a timeout "as tight as you can without incurring any flakiness"
  (https://bazel.build/reference/test-encyclopedia, read 2026-12-13).
- **No figure is within 20% of its budget in any run.** Every passed test of the four runs
  against the committed file, at its own runner's speed: the fullest is 44% (`owner/guards`,
  3,516 of 8,000 ms, 49148839798); in the three measured, 36% (`desktop/runner`,
  `owner/workerd`, the large). The three open PRs' latest runs (#6093, #6078, #6069): 46%, 41%
  and 43%.
- **Hooks.** A report's test duration includes its `beforeEach` (probed: a 100 ms
  `beforeEach` and a 50 ms test report 152 ms), and leaves `beforeAll` out, so the hook budget,
  `max(budget, 10 s x speed)`, still bounds an unmeasured `beforeAll`. It moves only where 2.75
  times the slowest passes 10 s (seven projects, 13 s at least); their `beforeAll` hooks are an
  esbuild bundle (`import/guards/runner.test.ts`) and a local HTTP server.

Weighed: 2 (covers the held-out 1.30 with a fifth to spare, but a usual runner at the 300 runs'
2.13 would fail); 3 (a rounder figure, slack no measurement asks for); 4 kept (catches a
regression only past four times its slowest, the reason item 7 was owed).

## The guard

`budgets.json` is one measurement: `ci/guards/budgets.test.ts` holds every figure's `measured`
to the runner's. The runner is every figure's unit, so a figure read by hand from other reports
(`sandbox/workerd`'s, #6087) is read against a runner that never measured it, which `derive`
already refuses for a call. The cutover's edit (`cutover.json`) cuts a `test` line and a whole
block, never a `measured`, so it holds after the cutover too. `classes.ts`'s header names
`budgets.json`'s factor, where it said `FACTOR`, and the runs' sets, where it said one run's.

## Watchdogs: 30, the ceiling (29, 26 and 28 before)

The rule, as `dry-run-timeout.md` item 1 (2026-11-23) last set it: "each required check's job
reports, by its chain of watchdogs, within the queue's check timeout"; under it, "about 6 x the
slowest measured time. Where 6 x would be past the ceiling, the job is at the ceiling." The 6 x
is `budgets-variance.md` item 5's, which replaced `budgets-ci-2.md` item 4's 3 x so that a
five-times runner's whole leg fits. The queue's check timeout is 35
(`docs/ops/merge-queue-ruleset.json`); each of these jobs has no `needs`, and `required-tests`
(5) needs it, so the ceiling is 30. Each figure lives once, its job's `timeout-minutes` in
`tests.yml`; `required-checks.test.ts` holds the chains to the ceiling.

| Job | Slowest in the three runs | 6 x | Set |
|---|---|---|---|
| `platform-tests` | 345 s, the sandbox's runner, 49158478547 | 35 | 29 to 30 |
| `platform-checks` | 343 s, the desktop app, 49151118460 | 35 | 26 to 30 |
| `platform-sizes` | 378 s, the sandbox's runner, 49151118460 | 38 | 28 to 30 |

The old figures came from November's owner shards (290, 251 and 280 s); the sandbox's runner
legs and the desktop app are the slowest now. At 30 a five-times runner's whole leg fits up to
360 s: these three legs at 5 x would take 28.6 to 31.5 minutes. That is the ceiling's own
cost, which `dry-run-timeout.md` item 1 accepts ("Where 6 x would be past the ceiling, the job
is at the ceiling"), as its items 3 and 4 already do at 3.7 x and 3.5 x. `tests.yml`'s gate comment
(the legs' 29 and the gate's 5 left a minute) and `vitest-config-hides.md` now read 30 and
none; `dry-run-timeout.md` item 6, `budgets-variance.md` item 5 and `budgets-ci-2.md` item 4
are corrected.

## Proof

Mutations, each run once (`npx vitest run --root ci guards/<test>`) and restored by sed:

| Mutation | Test | Result |
|---|---|---|
| `sandbox/workerd`'s `measured` to main's note | `budgets.test.ts` | fails "one measurement" |
| `platform-sizes`' watchdog 30 to 31 | `required-checks.test.ts` | 2 fail: a 36-minute chain |

The figures and the factor are data, with no test of their values (one would restate the file);
their proof is the reads above, by `budgets.mjs`'s `measured` and `derive` and `classes.ts`'s
`speedOf` and `limit`, over the runs' reports.

## Owed

- [ ] Re-measure `budgets.json` right after the cutover's run: the cutover's edit leaves
  `ci/guards` at 4,943 ms from the deleted `cutover.test.ts`, with no `test` key, though
  `Slowest` declares one; nothing reads `test`, and the file is cast, so nothing breaks
  meanwhile (`untangle/budgets-after-cutover`).
