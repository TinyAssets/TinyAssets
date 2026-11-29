# test-races as built (2026-11-29)

`fix/test-races`: two tests that failed under load though nothing they check was wrong. Each
had a cause in what the test does, found before anything was changed (Fact 14), and is fixed
there; neither is a flake. Branch first named `fix/answer-reads-guard`, renamed before its
first push when the second was added.

## 1. `doors/guards/answer-reads.test.ts`: the compiler's work, in a medium test

Its first test took about 5.5 s of the doors guards' 8 s medium budget (`ci/budgets.json`
`doors/guards`, 4 x 1,858 ms, measured 2026-11-15, before #5847 added this guard), and timed
out under parallel load on four builders' hosts on 2026-11-29. On CI it ran 4,791 and 4,756 ms
(main runs 46255285237 and 46259603677, `tests-report-2`): 60% of its budget, past the third
the untangle skill counts as near a ceiling.

### Research: where the time goes (the build host, alone, `node` on the kit)

- **Building the readers' program** (`ci/kit/answer-reads.ts` `readerProgram`, in the
  `beforeAll`): 417 files, 6.07 MB of source, 307 of them in `node_modules` (the platform
  tsconfig's `types`: `@cloudflare/workers-types` 623 KB, `@types/node`, the MCP SDK's
  schemas); 1.5 to 1.8 s.
- **Binding it** (`getTypeChecker`, which the first test is the first to call): 0.5 to 0.8 s.
- **Typing every expression of `doors/src`** (`answerReads`): 3.9 to 5.1 s on a fresh program.
  Of that, the checker is nearly all of it: `getTypeAtLocation` alone over the same 20,759
  nodes took 3.6 to 4.0 s, the full semantic check of the readers 4.2 s, and the walk itself,
  once the checker has typed them, 0.5 to 1.3 s. `tsc --extendedDiagnostics` over `doors/src`
  agrees: check 4.18 s, 49,925 types, 150,866 instantiations. No one place dominates
  (`--generateTrace`: `contract/src/doors.ts` and its 71 KB `doors.json` literal 0.45 s,
  `doors/src/mcp.ts` 0.31 s with one 0.24 s variance check in the MCP SDK's types,
  `inbound.ts` 0.24 s, then a long tail); per reader file, `app.ts` 0.71 s, `egress.ts` 0.49,
  `api.ts` 0.41, and 33 more.
- **The second test** built a second program of its own (`doors/test/answers.ts` and
  `owner/src/owner-do.ts`): 1,007 files, 2.5 s to build, 1.5 s to answer, parsing again the
  ~400 files the first had and checking the contract again.
- The table's declared fields (`declared()`) were recomputed for each field read, twice: 0.6
  ms a call, so not the cost, but a copy of one value computed once.

So the guard's work is the compiler typing the doors' whole source and the owner's answers:
that is what it reads (a read is found by its type), and none of it can go without weakening
it. Typing every expression costs what a full check costs, so no narrower walk is cheaper,
and the cost grows with every line of the doors, the contract and the owner. Moving the
compile into the `beforeAll` only hides it: a report measures no hook, and the hook's 10 s
floor would then hold 5 to 9 s of it.

### Built

- **One program for the three tests**, compiled by the first that asks (`readers()`; a test
  run alone compiles it itself): the readers, the probes, the doors' tests' types and the
  owner. The second compile and its second parse of the shared files are gone; the owner's
  answers are read from the program the doors' reads were (no module of either declares
  anything global, so neither types the other). `declared()` is read once.
- **The guard is a large test** (`ci/classes.ts`: production sizes, real-size data): its input
  is the production source, and its time is the compiler's over it. Its timeout is the large
  class's, derived from the slowest large test measured (`budgets.json` `large`, 4 x 62,004
  ms), never a number beside it. The doors now have a `test:sizes` (`--tags-filter=large`)
  and `platform-sizes` runs it as its `doors` leg (`legs.test.ts` holds both), on every event,
  required as the other sizes legs are. The doors' `test` leaves it out (`--tags-filter=!large`,
  already).

### Measured, before (main `0a7e87631`) and after, on the build host (4 cores)

Each figure is the three tests' Vitest durations in ms (first, second, probe); `beforeAll`
is not in them. Alone: `npx vitest run --root doors guards/answer-reads.test.ts`; in the doors
guards: `npx vitest run --root doors guards/`, its 22 files in parallel. Three runs each.

| | alone | in the doors guards |
| --- | --- | --- |
| before | 6,055 / 4,362 / 34; 5,657 / 3,792 / 54; 4,892 / 3,652 / 34 | 6,190 / 3,466 / 50; 7,150 / 4,202 / 37; 6,061 / 3,773 / 162 |
| after | 9,243 / 279 / 10; 9,020 / 307 / 15; 9,288 / 257 / 12 | 11,299 / 401 / 12; 10,880 / 237 / 13; 11,766 / 244 / 11 |

Before, the first test reached 7,150 ms of its 8,000 (89%) in the doors guards, and the file's
whole work (with its ~1.5 s hook) was about 11 to 13 s. After, the compile is in the first
test, measured, and the file's work is 9.5 to 12.5 s; the first test's worst, 11,766 ms, is
under 5% of the large class's 249 s here (4 x 62,004 ms, at this host's speed of 1). The doors'
sizes leg, as CI runs it (`npm run test:sizes -w doors -- --shard=1/1`): its 3 tests passed,
863 skipped, 68.6 s, most of it Vitest loading the workerd project's 38 files to skip them.

### Checked beside it (Fact 17)

- `sandbox/guards/answer-reads.test.ts` runs the same kit over the runner's modules: 5,618 and
  5,579 ms on CI (`tests-report-7`), 35% of `sandbox/guards`' 16 s; its program is 1,024 files,
  the runner's closure (6.5 MB of the OpenAI SDK's declarations among them). Here it is 3,502
  and 3,605 ms alone, 22% of that budget: inside a third locally, so it stays medium; it is the
  one to move to large the same way if it passes a third.

## 2. `owner/test/devices.test.ts`: a live run under no lease

"a device's revoke settles its live runs unknown, and no other place's, and fences its key"
failed once on CI (job 141345823951, `cutover-dry-run (owner 1/2)`, an unrelated PR's head
789070f4a): the run at the other device, `there`, read `unknown`/`lost` where it should still
be `running`.

### Research

- The test made its two live runs by inserting rows, each with a random `lease_id` at epoch 1:
  a lease the object never issued. `sandbox_leases` held none.
- The runs lane settles `unknown` with `lost` each live run whose lease is not among the live
  leases, or whose own heartbeat is `LEASE_TTL_S` old (`owner/src/runs.ts` `lost`), at the
  start of each pass (`launch.ts` `#pass`). And it is due again at once while any live run's
  lease is unknown (`runs.ts` `next`: `leases.get(...) ?? now`). So once the revoke's unit
  ended, the lane was due at once, and its pass settled `there` `lost`: a race between the
  object's schedule and the test's next read, which the test won when the host was idle.
- Reproduced on demand: the same test with a 300 ms wait after the revoke fails every time,
  exactly as CI did (`- "code": null, + "code": "lost"`).

### Built

The test's runs are held as a runner holds them: under a lease the object issued
(`files.leaseAcquire`, as `files-lease.test.ts` takes one), at its epoch, just heartbeated.
The lane's pass leaves them be until the lease's 60 s, so the revoke is the only thing that can
settle a run, and the test still reads that it settles the device's run alone. With a 2 s wait
after the revoke (a scratch copy, not kept), both tests pass.

Under load (the doors guards running in a loop beside it), `npm run test:workerd -w owner --
test/devices.test.ts`, eight runs: the revoke test 1,178, 1,273, 1,417, 1,359, 1,543, 1,761,
1,706 and 1,770 ms, every one passed. Its mutation, the revoke settling every place's live runs
(`endPlace` reading `place = ? OR` live), fails it.

The only other test that inserts runs by hand (`sandbox-time.test.ts` `settledRun`) inserts
settled ones, which the lane does not reap.
