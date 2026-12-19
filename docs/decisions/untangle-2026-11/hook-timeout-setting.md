# hook-timeout-setting as built (2026-12-19)

`untangle/hook-timeout-setting`, owed by `limits-guard.md` (its decision on `HOOK_TIMEOUT_S` and
its Owed) after the founder's answer of 2026-12-19: each of the five caps of no Fact 15 kind
removed or made an owner setting, off by default. A hook's `timeout_s` is already the owner's
own setting, in the agent's `hooks.json`; only its 60 s default was a platform cap. Read at main
94b08afa8 (#6069); review 6421981344 of #6119 answered at main 1d8a37e2f (#6115), review
6119a at 080d62a71.

## Research (Fact 14), in short

How each engine ends a hook past its own timeout, which ends our dispatcher:

- **Claude Code**: SIGTERM to every process of the hook's tree, its own sessions' too, then
  SIGKILL about 2 s later; the same at its own SIGTERM. Probed on 2.1.353 with no model reached
  (the record pins 2.1.309); the docs say only that it "cancels it"
  (code.claude.com/docs/en/hooks, read 2026-12-19).
- **Codex 0.166.0**: SIGKILL to the hook's process group, a session of its own
  (`ProcessTreeGuard`, `kill_process_group`); no drop when Codex itself gets SIGTERM
  (`codex-rs/hooks/src/engine/command_runner.rs`, `utils/pty/src/process_group.rs`,
  `exec/src/lib.rs` at `rust-v0.166.0`).
- **Gemini CLI 0.66.0**: SIGTERM to the hook's pid alone; its SIGKILL is never sent
  (`if (!child.killed)`, and `killed` is true once a signal was sent;
  `packages/core/src/hooks/hookRunner.ts` at `v0.66.0`, Node's `subprocess.killed`).
- **pi 1.6.0**: never; our extension awaits the dispatcher, and the run's end ends it
  (`sources/records/pi.json`).

Each of our hooks runs in a process group of its own (`spawnBounded`), so only Claude Code's tree
kill reached them: under Codex's SIGKILL and Gemini's SIGTERM the dispatcher died and its hooks ran
on, bounded only by `HOOK_TIMEOUT_S`. A handler for SIGTERM misses Codex's SIGKILL; keeping hooks
in the dispatcher's group misses Gemini and pi (there the dispatcher shares the CLI's group, so it
could stop a hook only by its pid, leaving its children). Linux's parent-death signal is not
reachable from Node, nor on macOS.

How a run's end reaches a dispatcher: in the sandbox, `killAll` ends every process of the run's
user (`run-user.ts`). On a device the runner signals the CLI's process group alone
(`desktop/runner/run.ts` `endGroup`, `device.ts` `halt`); a Codex dispatcher is in the session
Codex gave it, and `codex exec` drops its hooks only at `ctrl_c`, so a device Codex run's end
reached neither the dispatcher nor its hooks (before this change a hook stopped at 60 s). Weighed
for that: SIGINT before SIGTERM (Codex's own shutdown drops its hooks) is one engine's behaviour
and fails open when the runner dies; the run's own record of its dispatchers (a pid file each)
needs the dispatcher to write where the run's user may not (the sandbox's root-owned `{system}`)
or where the device's fence would see a change, has a pid's reuse, and a dead runner signals
nothing. A FIFO the place holds open for the run's life needs neither: its readers see its end
when the place closes it, or when the kernel does, however the place's process dies. Probed on
Linux: a reader opened while it is held reads nothing yet (`EAGAIN`), then its end at the close;
a reader opened with no writer is told nothing by a poll, so it reads once at its open (0 bytes:
ended). POSIX says the same of macOS; not run on a Mac here.

What each engine makes of a hook entry that runs past its cut (review 6119a), so a call the
agent's hook would block:

- **Claude Code**: cancels it; with `onFailure: "block"`, which the record sets on a blocking
  event, it does what exit 2 does, so the call is held (code.claude.com/docs/en/hooks, read
  2026-12-19). Its `timeout` has no documented maximum; 2.1.353 took 2147483 and 99999999999 s
  and ran a 3 s hook whole under each, and cut it at 1 s (probed 2026-12-19, no model reached).
- **Codex 0.166.0**: an outcome `timeout`, no exit code and no output, which blocks nothing:
  the call goes through (`command_runner.rs`). `timeout_sec` is any `u64`, `unwrap_or(600).max(1)`,
  but SessionEnd's capped at 3 s (`discovery.rs` `normalize_command_hook`).
- **Gemini CLI 0.66.0**: `success: false` with an error, no decision, so the call goes through.
  `timeout ?? 60000` ms, not checked, into Node's `setTimeout` (`hookRunner.ts`), which fires at
  once past 2^31 - 1 ms (nodejs.org/api/timers.html, read 2026-12-19): no larger cut can be set.
- **pi 1.6.0**: no cut; our extension awaits the dispatcher.

So with no default of ours, a hung hook on `pre_tool` or `prompt` let the call through on Codex
and Gemini CLI at the records' 600 s (Fact 8), where main had stopped it at 60 s and held.
Weighed: no cut short of the run, where the engine allows it, cannot hold on Gemini CLI (its
largest is about 24.8 days, and a run has no limit) and rests on undocumented behaviour on the
others; the dispatcher answering before its entry's cut, read as data, holds on every engine
whatever it makes of a timeout. Both together: each entry's cut the most every engine and the
dispatcher's own Node timer take, and the dispatcher answers before it.

## Decisions

1. **`timeout_s` absent is none.** `HOOK_TIMEOUT_S` and its `limits-audit.md` row are gone; the
   run's hooks file carries `timeout_s: null` (`engine.ts` `runHooks`, `RunHook`), and
   `hooks.ts` `runOne` starts a timer only for a number. A hook with none runs until it ends,
   the run ends, or its engine's cut of the dispatcher nears; at either end the dispatcher
   stops each hook still running and fails, so a blocking event holds on every engine
   (`dispatch`), and answers at once, its watcher left to finish the stopping. On
   `session_end`, which blocks nothing, its engine's own shorter hold ends the dispatcher first
   (Codex's 3 s, Claude Code's 60 s): Claude Code's tree kill ends its hooks and the watcher
   with it, and under Codex the watcher ends them (decision 2). An owner's `timeout_s` is
   whole seconds up to `CUT_MOST_S` (`agentHooks`), since a longer timer fires at once:
   `TIMER_MOST_MS` (`contract/src/deadline.ts`, code mode's deadline too) in whole seconds.
   - **The run's end**: the place holds the run's `held` FIFO (`RUN_HELD`) open for the run's
     life (`holdRun`: `run-user.ts`, `desktop/runner/run.ts` `#runCli`), and each dispatcher
     reads it (`runHeld`), wherever its engine put it. A run with no such FIFO, the rule
     owner's, fails the dispatch loudly; one opened after the run's end stops its hooks at once;
     a byte written to it ends the run as the dispatcher sees it, so it holds.
   - **The engine's cut**: each record's `definition.hooks.cut_s` is its dispatcher entry's
     timeout, set by `each` (`{cut_s}`, `{cut_ms}`, `sources/src/check.ts`), and the run's hooks
     file carries it (`RunHooks.cut_s`); the dispatcher answers `CUT_MARGIN_MS` (10 s) before
     it, so a `cut_s` is longer than that margin. Claude Code's, Codex's and Gemini CLI's are
     2,147,483 s (about 24.8 days), the most Node's timer takes (`CUT_MOST_S`), Gemini CLI's and
     the dispatcher's own; pi has none. Both bounds are one constant each
     (`contract/src/agent-definition.ts`), read by the dispatcher, `agentHooks` and `check.ts`.
     Both numbers have their `limits-audit.md` rows (technical ceilings). No engine is named:
     the engines differ only in their records.
2. **The dispatcher's hooks end with it, however it is ended** (`hooks.ts` `watchHooks`). Each
   dispatch with a hook to run starts a watcher, a `/bin/sh` in a group of its own
   (`spawnBounded`), told `+ <group>` as each hook starts and `- <group>` as each closes. Its
   stdin ends when the dispatcher ends it (every hook closed: it exits 0, stopping nothing) or
   when the dispatcher dies by any signal (the kernel closes the pipe); then it stops each group
   still open as `spawnBounded` stops one: SIGTERM, and SIGKILL after `KILL_GRACE_MS` to those
   still there, each second of the grace dropping the groups it finds gone (`kill -s 0`), so it
   ends once they are. A watcher that fails (cannot start, its input refused, an exit but 0, as
   at a kill) is a failed outcome of the dispatch, which holds on a blocking event (Fact 8). One
   mechanism for every engine and both places; no engine named, no copy of an engine's timeout,
   no handler. POSIX shell builtins and `sleep` only (`kill -s TERM -- -<group>` checked on dash
   and bash `--posix`, macOS's `sh`).
3. **What the watcher does not reach**, each said in place (`WATCHER`): a hook started in the
   microseconds between its spawn and the dispatcher's `+` line when the dispatcher is killed in
   them (its input is written after that line, so a hook that reads its input is never in that
   window); a group whose id is reused between its close and the `-` line, or within the second
   between the watcher's check and its SIGKILL; a hook's child that leaves its group (`setsid`).
   In the sandbox the run's end kills every process of the run's user (`run-user.ts` `killAll`)
   whatever its group.
4. **Tests.** `hooks.test.ts`: "stops each hook's process group once it is ended" runs the
   dispatcher in a process of its own and ends it as Gemini does (SIGTERM to it) and as Codex does
   (SIGKILL to its group); "holds on a watcher that fails" ends the watcher from a hook; "the
   hooks' watcher" holds its grace to the groups still there and leaves a group told closed;
   "the run's end" (`dispatch`'s race on `ended`) stops a waiting hook at the FIFO's close and
   holds, holds on a run that no one holds or that has no FIFO, and holds once a byte is
   written to it; "starts nothing on a call none of its hooks match" counts the
   processes started. `device.test.ts` "stops at a run's end each hook its CLI's dispatcher runs,
   in a session of its own" runs a fake CLI that starts the dispatcher in a session of its own, as
   Codex does, and cancels the run. Each waits on a FIFO that the hook and its child hold open, so
   it ends only once both are gone. "holds a call whose hook runs on ... before <engine>'s cut"
   runs a hung hook with no `timeout_s` on each engine with a cut, at a cut just past the margin,
   and "holds once its run's FIFO is written to" writes a byte. `runner.test.ts` holds the run's
   file to `timeout_s: null` and to its record's `cut_s`, and each engine's entry to that cut in
   its own unit; `sources.test.ts` refuses a `cut_s` no entry sets, an entry cut by none, one
   past Node's timer, one of no whole seconds and one within the dispatcher's margin, and takes
   one just past that margin and one at `CUT_MOST_S`; `agent-definition.test.ts` refuses a
   `timeout_s` one past `CUT_MOST_S` and reads one at it. Each figure is read from its constant.

Each change proven by a mutation. Each was run once at the commit it names and restored, and names
the test it is there to prove, "and others" where more failed.

- `runHooks`' `?? null` made `?? 60`: run at dfa6d2735, `runner.test.ts` "writes each run the
  dispatcher's own file of the agent's hooks ..." fails.
- `watch.started(group)` dropped: run at dfa6d2735, both "stops each hook's process group once it is
  ended" cases fail, and others.
- A hook with no `timeout_s` given a 0 s timer: run at 004dca23f, the three "holds a call whose hook
  runs on, its own timeout none, before <engine>'s cut" cases fail, and others (which of the hooks
  that end at once fail varies by run, as they race a 0 ms timer).
- The device run's `release()` dropped (`run.ts` `#runCli`): run at dfa6d2735, `device.test.ts`
  "stops at a run's end each hook its CLI's dispatcher runs, in a session of its own" fails.
- The sandbox run's `holdRun` dropped (`run-user.ts`): run at dfa6d2735, `runner.test.ts` "starts
  the dispatcher from a file every run shares ..." fails.
- `dispatch`'s race on `ended` dropped (the run's end): run at dfa6d2735, "stops each hook at its
  run's end, wherever it is, and holds" fails, and others.
- The watcher's old tail (a `sleep` of the whole grace whenever a group is left, then SIGKILL to
  each): run at dfa6d2735, "stops each group still open, and ends once each is gone, not at its
  grace" fails.
- `if (hooks.length === 0)` dropped: run at dfa6d2735, "starts nothing on a call none of its hooks
  match, not even their watcher" fails.
- The watcher's exit code unread: run at dfa6d2735, "holds on a watcher that fails, its hooks
  unwatched" fails.
- The engine's cut never raced (`dispatch`): run at dfa6d2735, the three "holds a call whose hook
  runs on, its own timeout none, before <engine>'s cut" cases fail.
- `runHeld`'s `data` listener dropped: run at dfa6d2735, "holds once its run's FIFO is written to,
  its hooks stopped" fails.
- `check.ts`'s `cut_s` rule silenced: run at dfa6d2735, `sources.test.ts` "refuses an entry cut by
  no cut_s" and "refuses a cut_s no entry sets" fail, and others.
- `runHooks` writing `cut_s: null`: run at dfa6d2735, `runner.test.ts` "writes each run the
  dispatcher's own file of the agent's hooks ..." fails.
- `{cut_ms}` filled in seconds: run at dfa6d2735, `runner.test.ts` "puts the dispatcher in a run's
  own file ..." (Gemini CLI's entry) fails.
- `check.ts`'s margin floor's `<=` made `<`: run at dfa6d2735, `sources.test.ts` "refuses a cut_s
  within the dispatcher's margin" fails.
- `agentHooks`' bound made `CUT_MOST_S + 1`: run at dfa6d2735, `agent-definition.test.ts` "refuses a
  timeout past Node's timer" fails.
- Not proven by a test: the watcher's stdin `error` listener. Its EPIPE needs a `- <group>` write
  after the watcher died but before its exit is read, which no test can order; the listener
  stays, as Node ends a process at an `error` event no one hears.

## Found while building (Fact 17)

- The first form of the end test killed the dispatcher as soon as the hook wrote, and failed
  about half its runs on a loaded host: the hook had run before the dispatcher's `+` line. The
  hook now reads its input first, which the dispatcher writes after that line (decision 3).
- Review 6421981344: the device Codex gap above, once left owed, is fixed here (decision 1);
  the watcher's SIGKILL reached groups already gone (decision 2); a dispatch with no hook started
  a watcher; and a watcher's death crashed the dispatcher (decision 2).
- Linux tells a FIFO's reader opened with no writer nothing at all (no end), so `runHeld` reads it
  once at its open: no bytes, its end, at once.
- The guards: every process starts in the starter, so `holdRun`'s `mkfifo` runs through
  `spawnBounded`; the hook program loads only the modules it starts on, and `node:net` (the
  FIFO's reader) is one `node:child_process` loads itself, so the list and the core's layer
  (`ci/kit/layers.ts`) gain it. The tests' FIFO reader is one helper (`sandbox/runner/test/
  held.ts`), the device runner's tests let to import it.
- Review 6119a: a hung hook failed open on Codex and Gemini CLI once the default was gone
  (decision 1, the engine's cut); `runHeld` ignored a byte written after its open (decision 1);
  and this log pointed at a host's scratch file for its research, now here in full.
- Review 6119b: a `cut_s` of 10 s or less made the dispatcher's timer fire at once, and an
  owner's `timeout_s` past Node's timer (pre-existing) stopped its hook at once, each holding
  every call it matched; both bounds now refuse them (decision 1). `agent-hooks.md` item 8 and
  its Departures, and `limits-guard.md`'s line on `HOOK_TIMEOUT_S`, now say what holds.
- Review 6119c: the tests copied both bounds' figures, and now read them, at each bound and one
  past it; `session_end`'s shorter hold is said in each place that says how long a hook runs
  (`agent-definition.ts` `timeout_s`, `hooks.ts`, decision 1, `agent-hooks.md` item 1,
  `limits-guard.md`), with which engine ends its hooks; and `CUT_MOST_S` restated main's
  codemode `TIMER_MOST_MS`, now one bound in `contract/src/deadline.ts` that both read, one
  `limits-audit.md` row giving Node's timer its reason. In `deadline.ts`, beside the Workers'
  timeouts, not `limits.ts`: the image's install bundle carries `limits.ts` whole, so a line
  there is a new image (`template.test.ts` "is the recipe"), a paid build for no change in it.
- Reviews 6119e to 6119g: the mutations' counts went stale as tests were added, and the 0 s
  timer's was wrong: its hooks that end at once race a 0 ms timer, so which fail varies by run
  (at dfa6d2735 "runs a tool event's hook only on the calls its match names" failed and "reads
  the hooks of the run's directory it is handed" passed; at 004dca23f the reverse). Each
  mutation now names its commit and the test it is there to prove, and no count.
