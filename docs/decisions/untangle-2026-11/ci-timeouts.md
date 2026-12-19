# ci-timeouts as built (2026-12-13)

`untangle/ci-timeouts`: tests timed out in suites the PR at hand does not touch, on the PR and
merge-queue runners. Research first (Fact 14), read-only: the Actions REST API (45 Tests runs,
2,970 jobs, their logs and reports) and local runs.

## What timed out, and why

1. **Every slow runner failed, and only they, but one.** Of 1,886 legs, three had an `npm ci`
   over twice the median (11 s, p95 14 s): dry-run doors in #6076's run (`npm ci` 33 s, test
   step 406 s against 91, `egress.test.ts:315` and four more at 14000 ms), dry-run desktop in
   #6073's merge group (47 s; 95 s against 33; five at 5000 ms), and one superseded. #6083's
   `platform-tests (desktop)` was the fourth (30 s; 135 s against 34; `device.test.ts:333` and
   six more, `identity.test.ts:79`). Every other leg of those runs was 0.7 to 1.3 times its
   median. The tests are not slow on a usual runner: the doors' slowest is 3,235 ms against its
   14 s, and none waits on the host's clock (`timeouts.test.ts` holds that).
2. **The runner's speed never scaled their budgets.** `classes.ts` read a runner by the least
   of fifteen rounds, its best moment. Three slow runners that passed and uploaded a report
   read as usual ones: run 49072081448's `platform-sizes (owner 3/3)`, `npm ci` 39 s, 19.1 ms;
   run 49085007766's `platform-sizes (ci)`, 23 s, 19.3 ms; run 49033266462's
   `platform-tests (sources)`, 28 s, 20.0 ms; the usual median is about
   19.5 (13.4 to 26.7 in 49 reports). Locally, with the host 100% busy, the least round read
   17.6 to 19.8 ms (unloaded, 18.7), while the desktop leg timed out `identity.test.ts:79`;
   its median round reads the share: 24 to 42 ms loaded, 116 to 168 beside 8 CPU hogs, and
   21, 44 to 63, 81 to 94 on one core shared with 0, 1, 3 busy loops.
3. **Against a reference never measured.** `budgets.json`'s runner, 34 ms, was an estimate
   (`budgets-variance.md` item 4) whose replacement, owed as prose in its item 7 and never as a
   `- [ ]` line, never came: a runner had to read 1.75 times the usual calibration before any
   budget grew. The `desktop/guards` and `desktop/runner` figures (100 and 500 ms) were
   estimates too: `desktop/runner`'s usual slowest is 2,505 ms (`device.test.ts:1248`, merge
   group 49101163231), so its 5 s budget was twice its slowest, not four times.
4. **And the 5 s floor did not scale.** `limit()` took `max(5 s, 4 x slowest x speed)`, so every
   project whose four times was under 5 s kept 5 s on any runner: both desktop failures.
5. **The sandbox's one is not this.** `sandbox.test.ts:1005` ran 5,893 ms on a usual runner
   (`npm ci` 12 s; leg 1.26 times), its neighbours 30 to 300 ms. It did not recur in six local
   runs, but its describe's neighbours (`:1148`, `:1177`, `:1207`) failed assertions under
   load, and `:2144` once on the loaded host: owed below.

## What it does

1. **The calibration reads the median round** (`classes.ts` `reading`, which `calibrate`
   returns): what a test's work takes on this runner as it is shared. `RUNNER`, every budget,
   the hook floor, `owner/guards/cpu.ts` `onThisRunner` and the memory leg's beat all read it,
   so they follow too.
2. **Every budget scales, the floor too**: `limit()` is `ceil(max(5 s, 4 x slowest) x speed)`.
   At speed 1 every budget is what it was.
   Corrected by `ci-runner-drift.md`: the speed is the CPU's alone. The slow `npm ci` that
   item 1 read is the disk, and two disk-slow runners after this merged read as usual (their
   timeouts unscaled, their CPU work at its usual speed); their tests' storage is now kept in
   memory instead.
3. **The reference and every figure are measured**: `node ci/budgets.mjs` over this PR's
   first CI run (49109885491, at `943e2b10f`, all 25 legs passed), whose reports carry the
   median round. One PR run stands in for `budgets-variance.md` item 7's three merge-group
   runs, since no merge-group run carries the median round until this merges; their re-measure
   and item 7's second half, the factor, are owed below. Its legs read 14.7 to 27.8 ms,
   so the reference is 22.6 ms (34 before). Every figure moved (ms, before to after). Rose:
   `sandbox/guards` 3,822 to 7,326 (`answer-reads.test.ts`), `sandbox/workerd` 192 to 2,678
   (a carry-out test that sat on the floor), `desktop/runner` 500 to 2,507 and `desktop/guards`
   100 to 401 (both estimates before), `deploy/guards` 383 to 2,000, `sources/guards` 231 to
   571, `large` 62,004 to 70,375, `ci/guards` 3,883 to 4,739, `contract/guards` 4,643 to 5,503,
   `owner/guards` 2,461 to 2,996, `gateway/workerd` 4,139 to 4,687, `gateway/guards` 564 to
   653, `owner/workerd` 21,334 to 21,571, `files/guards` 1,227 to 1,238, `codemode/guards` 93
   to 96, `starter/guards` 5 to 6. Fell: `import/guards` 9,694 to 8,427, `sandbox/runner`
   11,563 to 10,892, `ci/workerd` 1,033 to 205, `codemode/workerd` 972 to 829, `doors/guards`
   1,858 to 1,771, `files/workerd` 212 to 192, `doors/workerd` 3,388 to 3,382. At speed 1 the
   doors' budget stays 14 s. The re-measure names `ci/guards/cutover.test.ts` as the ci
   guards' slowest, a file the cutover deletes, so `cutover.json`'s `budgets.json` edit now
   cuts that line too.
Weighed: a higher factor or floor (a 5-times runner needs about 20 times, losing what 4 times
catches on every usual run: `budgets-variance.md` item 3); a smaller pool (the slow runners
are slow from `npm ci` on, before a test; fewer workers slow every leg); the workload on all
cores at once (reads 52 to 67 ms on the loaded host with no hogs, past the suites' 1.8 to 2.5
times there, and costs threads at each config load); a failed leg uploading its report too,
so a slow runner's reading is on record (`legs.test.ts` holds every step of a required job
unconditional, and a slow runner whose leg passes records it, as three did here); a retry,
quarantine or raised timeout (not fixes).

## Proof

Mutations, each run once against `ci/guards/timeouts.test.ts` and restored by sed:

| Mutation | Result |
|---|---|
| `reading` returns the least round | fails "read a runner by its rounds' median, ..." |
| `limit` keeps an unscaled floor | fails "scale the small class's floor with a slow runner ..." |
| `calibrate` returns the least round, not `reading` | fails "calibrate by the median of its ..." |

Under load: each leg as CI runs it, beside 8 CPU hogs started before it (`hogs.sh`), on the
build host (4 cores, load average 10 to 38 from other sessions), its calibration as read:

- sandbox (`test:workerd`): main 54.3 ms, `answer-reads.test.ts:33` and `template.test.ts:299`
  timed out at 25 s; this change 242.0 ms, 193 passed; `calibrate` back to the least round
  37.0 ms, 12 failed.
- desktop (`test:guards`): main 43.7 ms, 5 of 245 timed out at 5 s; this change 103.6 ms, 245
  passed.
- doors (`test`): main's reading and floor put back by sed 32.1 ms, `binder.test.ts` and
  `config.test.ts` timed out at 8 s; this change 521.0 ms, 766 passed and none timed out, but
  three files' workerd pools did not start within Vitest's own start timeout ("Timeout starting
  cloudflare-pool runner") at a load average of 38 with the hogs. Kept: that bound is Vitest's,
  hit only at about ten runnable threads a core, and in none of the CI logs read.

## Owed

- [x] ~~`sandbox.test.ts`'s look before the runtime ceiling hangs on real time: `:1005` ran
  5,893 ms on a usual runner (job 151041449215), `:1148`, `:1177` and `:1207` failed their
  assertions beside 8 CPU hogs, `:2144` once on the loaded host, and `:2048` takes 3,055 ms of
  every run. Research which wait is the host's clock (the fake's `/age` against `Date.now`,
  `#pause`'s 705 ms doubling) and move it to a fake clock or an awaited event
  (`untangle/sandbox-look-clock`).~~ Done in part (#6087,
  `untangle-2026-11/sandbox-look-clock.md`): the runtime fired the looks the code armed beside
  the test's own (`:1148`, `:1177`, `:1207`, `:2144`); the tests' clock now runs a day ahead of
  the host's, the fake E2B keeps it, and the Worker's deadlines run on `setTimeout`, so `:2048`
  advances its share (3,055 ms to about 100). `:1005`'s stall is not shown to be that race,
  and is owed anew below.
- [x] ~~`sandbox.test.ts`'s look tests stall to their timeout on CI after a first look that
  logged: `:1005` ("renews on the last numbers read when the record is malformed", job
  151041449215, 5 s) and `:1023` ("is armed again when a look fails, before the edge", job
  151126660159 on #6072's tree, 11 s), each in or after a look that renews (`:1005`'s first look renews too, so start from
  after the logged line). Not shown to be
  the runtime's race: `:1005` arms no look before a minute on, and neither stalled with
  `AHEAD_MS` 0, beside 8 CPU hogs or with the test's second look run at the moment the
  runtime's retry came due. Find what the renewing look waits on (`quiet-wait`, `renew-wait`,
  the pause, the resume, the line's hold) and fix it before a repeat fails `sandbox/workerd`'s
  budget, now its 5 s floor (`untangle/sandbox-stall-1005`).~~ No wait in the look is shown to
  hang: both stalls are workerd frozen (`:1005` reported 0.9 s past its timeout, `:1023` 10.6 s;
  a wait on Node under either is not shown, and none is left in an own object's call
  past its test file's first, `workerd-node-wait.md`), beside the
  guards' template files, which now run in their own leg, unproven, its proof owed in
  `untangle-2026-11/sandbox-stall-1005.md` (#6089).
- [x] ~~`budgets-variance.md` item 7, whole: re-measure `budgets.json` over the next three
  merge-group runs after this merges (`live:` three merge-group runs after #6085), then set the
  factor from their usual runners' own variance (4 now; about 2.2 times measured would cover
  it). Re-measure again right after the cutover's run: its `budgets.json` edit leaves
  `ci/guards` at 4,739 ms from the deleted `cutover.test.ts`, with no `test` key, though
  `Slowest` declares one; nothing reads `test`, and the file is cast, so nothing breaks
  meanwhile (`untangle/budgets-remeasure`).~~ Done in part
  (`untangle-2026-11/budgets-remeasure.md`): one `node ci/budgets.mjs` call over merge-group
  runs 49151118460, 49156156727 and 49158478547 re-measured every figure (reference 21.37 ms),
  and the factor is 2.75, 2.2 with a fifth to spare. The re-measure after the cutover's run
  is owed anew there (`untangle/budgets-after-cutover`).
