# #6089 as built (2026-12-13)

`untangle/sandbox-stall-1005`: #6087's owed line, that `sandbox.test.ts`'s look tests stall to
their timeout on CI after "one failed look logged, then nothing" (`:1005` "renews on the last
numbers read when the record is malformed", job 151041449215, 5 s; `:1023` "is armed again when
a look fails, before the edge", job 151126660159, 11 s). Research first (Fact 14):
`/home/user/ta-work/untangle/sandbox-stall-1005.research.md` on the build host, its runs and
scripts beside it in `untangle/sandbox-stall-1005/`.

## Found

1. **A test's console lines reach the log in batches, mostly at the test's end.** Stamped as
   they came off the pipe, a line the object logged 3 s before its test ended arrived in the
   same millisecond as the test's result. In job 151126660159 each line's time is its test's
   end: `:1023`'s failed-look line came 21.6 s after the test began, as its timeout was
   reported. So the logged line names no step, and the owed line's suspects (a renewing look's
   `quiet-wait`, `renew-wait`, pause, resume and hold) were read off a batch, not a stall.
2. **A report far past the timeout means workerd froze.** A test awaiting what never settles is
   reported at its timeout: a bare never-settling promise at 11,013 ms, a renewing look held at
   the fake at 11,009 ms, both against 11,000. `:1023` was reported at 21,601 ms against 11,000:
   Vitest's own timer, in the same workerd process as the objects and the fake, ran 10.6 s
   late, so the process ran no JavaScript for that long. Stopping the test file's workerd for
   15 s mid-run (SIGSTOP) did the same here: the test then running reported 17,764 ms, the rest
   passed. No promise, lost wake or silent mock in the look can make that timer late, and no
   deadline added to a wait could fire inside the freeze.
3. **The stalls come in windows.** In job 151126660159, beside `:1023`, tests that take 25 to
   100 ms took 989, 2,178, 5,484, 7,837 and 2,030 ms within 40 s, and passed. In job
   150784885011, `:707` ("pages at 80% ...", 5,063 ms against 5,000) stalled beside "keeps the
   order ..." at 4,418 ms.
4. **All three line up with the guards' template files finishing.** The sandbox leg ran its
   `workerd` and `guards` projects in one Vitest run, in parallel; `guards/template.test.ts` and
   `guards/template-workflow.test.ts` build with esbuild, python and `wrangler deploy --dry-run`
   in Node beside the workerd tests. Job 151041449215: stall 11:07:49.2 to 54.8, template-workflow
   reported 11:07:55.0. Job 151126660159: reported 15:40:57.12, stall from 15:40:57.4. Job
   150784885011: reported 20:23:50.59, stall from 20:23:51.6. These are the only sandbox workerd
   stalls in the last 100 failed runs (31 of them "Tests"), and the only three of the 26 failed
   `sandbox` legs, every attempt counted, among the 1,569 that finished from 2026-12-08 23:22
   to 2026-12-13 16:00 whose log says "Test timed out in"; none says "Hook timed out in".
5. **A workerd test can also wait on Vitest's Node process.** Stopping the main Node process
   for 15 s mid-run left one test waiting to its timeout with the timer on time (14,018 ms
   against 14,000), and the test after it failed on what the first left running. A probe of the
   look's own steps (fake fetches, KV writes, both renewing looks, console lines) waited on
   nothing of Node's, so which await reaches Node is not found. A wait on Node leaves the timer
   on time (18 ms late here), so `:1005` in job 151041449215, reported 0.9 s late, is a freeze,
   perhaps during such a wait; `:707` (63 ms late) fits a wait on Node, or a freeze that ended
   before its timer fired.

6. **Against it: the doors leg freezes with no guards beside it.** The retro-check over the same
   failed runs: doors' workerd tests were reported far past their timeouts in jobs 151101364820
   (41,034 ms "records the door's deadline", 38,078, 19,164, 15,398), 151041449177 (14,313 to
   17,205 ms, four tests) and 150737253827 (14,854 ms), all after its guards had finished
   (151101364820: guards done 14:24:03, the stalls from 14:25). Doors runs many workerd files at
   once; the sandbox runs one. So workerd also freezes on these runners with nothing of the
   guards' beside it, and the guards may be only one load that tips the sandbox's.

Ruled out, each run here: an overlapping runtime look (80 probes, the runtime's alarm due 0 to
19 ms after each hand-run look began, unloaded and four times beside 8 CPU hogs: only #6087's
known race); load alone (12 runs of the look describe and 6 of the file beside 8 CPU hogs, 6
more beside two fsync writers: no failure, slowest 1,074 ms); the CI log's pipe falling behind
(a 4 KB pipe unread for 30 s: normal durations).

## Decided

1. **The sandbox's guards run in their own leg.** `test:workerd` runs the `workerd` project
   alone, the new `test:guards` the `guards` project, `test` both and the runner, and
   `tests.yml` gives `test:guards` its leg (`sandbox-guards`), as `coverageProblems` asks of
   each `npm run` part. The template builds then run on another runner, never beside the
   workerd tests. **Unproven**: chosen from finding 4's correlation, not from a reproduced
   cause, and finding 6 says workerd freezes without the guards too; its proof, and what undoes
   it (this item's every part, with `test`, `tests.yml`'s comment and the struck lines that
   name the split), are owed below.
   Weighed: ordering the projects in one run (Vitest's `groupOrder`), which `project()` does not
   let one workspace add, for one workspace's need; two commands in one leg, which a leg's
   exactly-its-command rule refuses; the template files in a project of their own, a special
   case by file. The cost is one more matrix job's setup, in parallel; no budget
   moves (`budgets.json` keys by project).
2. **The cutover guard reads the import leg's place.** Its case for `tests.yml`'s edit named
   the leg as `include[14]`, which the new leg moved to 15. The guard reports a list item by its
   1-based place in the text it is given (`cutInside` maps each kept item back to it), so the
   case now reads that place from the same text, and a leg added before `import` is its
   mutation.
3. **Nothing changes in the look.** No wait in it is shown to hang (findings 1 and 2), so none
   gets a deadline or a named failure here. `:1005` and `:1023` are freezes by their lateness
   (findings 2 and 5); a wait on Node under either, or under `:707`, is not shown, and an own
   object's call waits on Node now only as its test file's first (`workerd-node-wait.md`).

## Owed

- [ ] live: no sandbox workerd test or hook timed out in the next 1,500 `sandbox` legs
  (`platform-tests` and `cutover-dry-run`, any event, every attempt) of runs that have the
  split, which a `sandbox-guards` job in the run marks (`untangle/sandbox-stall-1005`).
  - **How it is counted**, as the base rate was: list the "Tests" runs since the merge
    (`actions/workflows/tests.yml/runs?created=>=<t>` through `gh api`), every attempt's jobs
    (`actions/runs/<id>/jobs?filter=all`, so a timeout re-run green still counts), keep the runs
    with a `sandbox-guards` job, count their finished (success or failure) jobs named
    `… (sandbox, …)` to 1,500, and read each failed one's log (`actions/jobs/<id>/logs`) for
    Vitest's "Test timed out in" or "Hook timed out in" (a freeze in `sandbox.test.ts`'s async
    `beforeEach` or `afterEach`, which await the objects, shows as the second, as doors'
    workerd timeouts on #6089's own CI did, in `platform-recorders` job 151172004505).
  - **The base rate** (finding 4): three such legs in 1,569 finished, one in about 523, all
    three "Test timed out in"; no failed leg's log carries "Hook timed out in". The
    "Tests" runs created 2026-12-08 23:22 to 2026-12-13 16:00 are 811: 775 with a finished
    `sandbox` leg (797 `platform-tests` and 772 `cutover-dry-run`, 22 runs re-run once), 33
    whose `sandbox` legs were all cancelled, and 3 cancelled before any job. All 26 failed legs'
    logs were read. Without the split, 1,500 legs would expect about 2.9 such timeouts and show
    none about 6% of the time (e^-2.87), where ten merge-group runs' 20 legs would show one only
    about 4% of the time. At about 334 legs a day the window is about four and a half days.
  - **What one decides**: the split did not stop the sandbox's timeouts, of either shape. Both
    shapes lined up with the guards finishing (finding 4; by lateness, findings 2 and 5:
    `:707`, 63 ms late, fits a wait on Node or a freeze that ended in time; `:1005`, 0.9 s,
    and `:1023`, 10.6 s, are freezes), and the guards ran in the same Vitest run as the
    workerd tests, whose main Node process those tests then waited on at every call into a
    test Worker's own object (finding 5; since, only at a test file's first such call and at
    a module's first load, `workerd-node-wait.md`). So the split was the fix chosen for both,
    and any timeout in the window undoes it. Every such timeout goes to one next step, its
    await named: `tasks.md`'s item, re-opened by the undo below, records the runner's memory
    and CPU steal beside the sandbox and doors legs, which would cover finding 6's freezes
    too. Later than 100 ms past its timeout is workerd's timer running late, a freeze. Within
    100 ms (an on-time timer: 9 to 18 ms late in findings 2 and 5), CI's log cannot tell a
    freeze that ended before the timer fired from a wait on Node, the one left at a test
    file's first call into a test Worker's own object or at a module's first load
    (`workerd-node-wait.md`, Found 7) or one not yet known, and does not rule the wait out. A
    stamp on each side of the timed-out await, read beside the steal, would: a freeze holds
    the stamps and the timer alike, a wait on Node only the await. The stamp is that step's
    work too. A hook timeout is read the same way.
  - **The undo**: `test:workerd` back to `--project workerd --project guards`; `test` back to
    `npm run test:workerd && npm run test:root`; `test:guards` and the `sandbox-guards` leg
    removed; `tests.yml`'s comment back to "split in two"; the struck lines that say the guards
    run in their own leg corrected (`ci-timeouts.md`'s and `sandbox-look-clock.md`'s), and
    `tasks.md`'s item re-opened on the next step above. The cutover case reads its index, so
    it needs nothing.
- [x] ~~A workerd test waits on Vitest's main Node process (finding 5: a 15 s stop of it held one
  test to its timeout, the timer on time); find the await that reaches Node and end the
  dependence, or name it where a busy Node side stalls a test. Unknown: which await it is, and
  whether any CI timeout was one. `:707` (63 ms late) is the only one that fits; `:1005` (0.9 s)
  and `:1023` (10.6 s) are freezes, either perhaps during one (`untangle/workerd-node-wait`).~~
  Found, and ended past each file's first call (`workerd-node-wait.md`): every call into a
  test Worker's own object resolved
  the Worker's module over RPC to Node; each workerd project now resolves it once in each run
  request, a test file (`ci/resolve-once.ts`), so only a file's first such call and a module's
  first load still wait on Node, and a 15 s stop of Node landing after a file's first calls
  held none of its tests. Whether `:707` was one stays
  unknown: its four such calls fit a stalled Node side or a freeze, and CI's log cannot tell.
