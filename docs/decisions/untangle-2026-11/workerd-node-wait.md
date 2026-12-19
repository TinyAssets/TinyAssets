# #6103 as built (2026-12-13)

`untangle/workerd-node-wait`: `sandbox-stall-1005.md`'s owed line, that a workerd test waits on
Vitest's main Node process (its finding 5: a 15 s stop of that process held a test to its
timeout, the timer on time). Research first (Fact 14):
`/home/user/ta-work/untangle/workerd-node-wait.research.md` on the build host, its scripts, runs
and the published packages read beside it in `untangle/workerd-node-wait/`.

## Found

1. **Every call into a test Worker's own Durable Object waits for Node.** The Workers pool
   (`@cloudflare/vitest-plugin` 1.4.9) reaches a test Worker's objects through a wrapper that
   imports the Worker's main module again at every call (`kEnsureInstance`, which refuses an
   object whose class changed), and Vitest 5.0.5's module runner resolves every import over
   RPC to its main process (`rpc().resolve`), an evaluated module too; only the fetch after it
   is answered in the isolate. So a stub call, `runInDurableObject` and
   `runDurableObjectAlarm` each wait for one answer from Node. The latest plugin (1.11.3) and
   Vitest (5.1.2) do the same.
2. **Bisected by stopping Node in cycles** (1.5 s stopped, 0.7 s running, three runs): calls
   into the test Worker's own object took 1,509 to 1,646 ms, the whole stop; a timer, the fake
   E2B's fetch, KV, an auxiliary Worker's object through the gate and `console.error`, at most
   56 ms. Counted per test, `sandbox.test.ts` makes one resolve per own-object call, 640 in a
   run, none of them fetches.
3. **Finding 5 reproduced**: one 15 s stop during "the runner, by digest" held three tests to
   their timeout each (5,005 to 6,010 ms, the timer on time), and others failed on what they
   left, in both runs. Finding 5's own probe of the look's steps was started by a console line,
   which reaches the log only at the test's end (its finding 1), so its stop came after the
   probe: it showed nothing about which await.
4. **Whether a CI timeout was one is not known.** `:1005` and `:1023` are freezes by their
   lateness, a wait on Node under either adding nothing. `:707` (63 ms late) makes four
   own-object calls: a Node side that took about 5 s to answer them would hold it, as would a
   freeze that ended before its timer; CI's log stamps nothing inside a test to tell them apart.
5. **The round trip hid a race in an owner test.** "the object's schedule > is a fixed set of
   lane jobs, armed at the earliest" failed three runs of three with the change, passed three of
   three without. Its post makes a wake due at once, so the wakes lane's job is due, and a
   door's sync leaves a due job be (`owner/src/schedule.ts`, "its pass may be running"). It
   passed only because the runtime's own alarm fired during the slow own-object calls and ran
   the pass, which set the job to the claim's lease; with the calls fast the job stayed overdue
   and Lifecycle armed the alarm at now plus 1 ms (agents 0.34.0, `nextAlarmTime`).
6. **And one in the reviewer's recorder.** `rv`'s `probeState` lines for the platform caller
   show the connection's models read (`due`, `tried_now`), which the connections lane's first
   pass after `connect` makes. The recorder never ran that pass: its answer was whether the
   runtime's alarm finished it during setup's own-object calls. CI's base recorded it done in
   the doors' run and under `abuse`, not under `billing`, `both` or `pending`; this machine's
   base, done under all four; the change, done under none (run 49173700350, shards 3 and 8).
7. **The waits on Node left.** With the change (Decided 1), a test file's first call into a
   test Worker's own object still resolves the Worker's module over RPC, and a module's first
   load in an isolate is resolved and fetched from Node, as Vitest serves every test's code
   (`resolve-once.test.ts`'s second and third cases show both). A near-timer timeout at such
   an await may be Node answering late or a freeze, which CI's log cannot tell apart;
   `sandbox-stall-1005.md`'s `live:` window sends it to one next step (Owed).

## Decided

1. **Each workerd project resolves a module once in a run request.** `ci/resolve-once.ts`, a
   setup file `project()` adds to every workerd project after the class check (`kitSetup`),
   keeps the module runner's resolutions by id and importer for the run request they were
   asked in (Vitest's `ctx`, one a test file), so an own-object call after the first of its
   file asks Node nothing (Found 7 names the waits left). That rests on what the published
   Vitest 5.0.5 is seen to do, not on a contract it states: its worker invalidates modules as
   a request begins and at no other point (`chunks/base.CzXt2BO_.js:214-223`), the span it
   keeps its own warm modules for (`chunks/index.CK-t0WMg.js:700-712`). Its comment that an
   invalidated module recreates the worker (`:782`) does not hold under `isolate: false`. A
   watch rerun waits for the run before it (`chunks/cli-api.De07GUeT.js:12855`, `:13146`),
   whose pool workers, and so the plugin's Miniflare (its `stop`), are stopped once no task of
   that run is queued for them (`chunks/index.1TqnEahn.js:5931-5941`): no isolate outlives a
   watch change. One serves many files of a run under `isolate: false`, keeping one module
   runner (`base.CzXt2BO_.js:118`) and evaluating the setup files again for each
   (`chunks/index.aTZaPVhf.js:8464-8466`): the cache is dropped as each request begins and
   the transport wrapped once. A later Vitest that kept one `ctx` and changed its files in
   place would fail the next call, by name. It wraps
   `vitestOptions.transport.resolveId`, the one call that leaves, not `import`; the mocker keeps
   the unwrapped resolver. Another Vitest without that field, or without `ctx` and its files'
   `filepath`s, fails every workerd project at setup, naming what to find (Fact 8). Any Vitest
   but 5.0.5, the one read, fails `ci/guards/vitest-read.test.ts`, which holds every `vitest`
   entry in `package-lock.json`, nested ones too, and every workspace's pin to `READ`, naming
   `resolve-once.ts`. `deps.ts` holds the install to the lockfile, so no other copy runs; a
   check at setup could not do it: the import it reads resolves from `ci/` to the hoisted copy,
   not a workspace's nested one, and the Vitest that runs is the one the pool finds by its
   `distPath`, past any hook a bump could rename. With it, the
   same cycles leave own-object calls at most 65 ms, and the 15 s stop, landing 1.2 s and
   0.6 s into the file, left all 27 tests passing, the slowest 120 ms.
   Weighed: naming the wait in a timeout's message instead, which needs the same internal field
   and leaves the stall; running the Workers under test as auxiliary Workers, which loses
   `runInDurableObject` and `runDurableObjectAlarm` in five workspaces; an upgrade, which does
   not change it; reporting it upstream, an outward act outside this lane (Fact 4), left to the
   founder.
2. **Its test is the kit's own.** The kit's workerd project gains a test Worker
   (`ci/test/own-worker.ts`, one object, OWN), and `ci/test/resolve-once.test.ts` reads from the
   worker's RPC to Node what four own-object calls after the file's first ask of it: nothing.
   A record, no timer; a second case shows the record sees a module new to the isolate asked
   of Node, so the first cannot pass with the record blind; a third, that a new run request
   asks again, once; a fourth, that a request whose files change in place fails the call by
   name; a fifth, that one whose files are bare paths fails it by name; a sixth, that
   evaluating the setup file again leaves one wrap. `timeouts.test.ts` pins the setup files and
   shows `configProblems` sees a workerd project without it.
3. **That owner test runs the due pass itself** (`drainDue`, the suite's helper) before its
   door, so the job it reads is the pass's, whichever of it and the runtime's alarm runs it:
   three of three with the change, two of two without.
4. **The recorder runs the due work once its setup ends** (`drainDue`, in the doors' setup and
   after each admission change), so it records an owner at rest. On this machine its whole
   recording with the change is the base's line for line (83,267 lines), and so was CI's in
   all nine shards at 5591ce2ef. CI's base still races, so it can differ under `billing`,
   `both` or `pending`, and the PR names `rv` in `Recorders-Differ:` for that alone. The
   rpc recorder's runs also connect without a pass, but none of
   its lines reads one: it recorded the same under both timings.
5. **Nothing in the sandbox's tests changes**, nor `budgets.json` or the watchdog timeouts.

## Owed

None. Whether `:707` was a wait on Node stays unknown (Found 4) and needs no branch: the wait
is gone from own-object calls past each file's first, so a repeat of that shape is a freeze
that ended before its timer, a wait left at a file's first such call or a module's first load
(Found 7), or one not yet known, which CI's log cannot tell apart. The `live:` window in
`sandbox-stall-1005.md` sends every such timeout, its await named, to one next step, `tasks.md`'s
item re-opened by its undo: the runner's memory and CPU steal beside the legs, and a stamp on
each side of the await to tell a freeze from a wait on Node ("What one decides"); this branch
no longer.
