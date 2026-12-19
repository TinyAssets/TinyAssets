# hook-timeout-setting as built (2026-12-19)

`untangle/hook-timeout-setting`, owed by `limits-guard.md` (its decision on `HOOK_TIMEOUT_S` and
its Owed) after the founder's answer of 2026-12-19: each of the five caps of no Fact 15 kind
removed or made an owner setting, off by default. A hook's `timeout_s` is already the owner's
own setting, in the agent's `hooks.json`; only its 60 s default was a platform cap. Read at main
94b08afa8 (#6069).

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
reachable from Node, nor on macOS. The research in full:
`/home/user/ta-work/untangle/hook-timeout-setting.research.md`.

## Decisions

1. **`timeout_s` absent is none.** `HOOK_TIMEOUT_S` and its `limits-audit.md` row are gone; the
   run's hooks file carries `timeout_s: null` (`engine.ts` `runHooks`, `RunHook`), and
   `hooks.ts` `runOne` starts a timer only for a number. A hook with none runs until it ends, its
   engine ends the dispatcher past the engine's own hook timeout (each record's dispatcher entry),
   or the run ends.
2. **The dispatcher's hooks end with it, however it is ended** (`hooks.ts` `watchHooks`). Each
   dispatch starts a watcher, a `/bin/sh` in a group of its own (`spawnBounded`), told
   `+ <group>` as each hook starts and `- <group>` as each closes. Its stdin ends when the
   dispatcher ends it (every hook closed: it exits, stopping nothing) or when the dispatcher dies
   by any signal (the kernel closes the pipe); then it stops each group still open as
   `spawnBounded` stops one, SIGTERM and SIGKILL after `KILL_GRACE_MS`. One mechanism for every
   engine and both places; no engine named, no copy of an engine's timeout, no handler, no poll.
   POSIX shell builtins and `sleep` only (`kill -s TERM -- -<group>` checked on dash and bash
   `--posix`, macOS's `sh`).
3. **What the watcher does not reach**, each said in place: a hook started in the microseconds
   between its spawn and the dispatcher's `+` line when the dispatcher is killed in them (its
   input is written after that line, so a hook that reads its input is never in that window);
   a group whose id is reused between its close and the `-` line; a hook's child that leaves its
   group (`setsid`). In the sandbox the run's end kills every process of the run's user
   (`run-user.ts` `killAll`) whatever its group.
4. **Tests.** `hooks.test.ts` "stops each hook's process group once it is ended" runs the
   dispatcher in a process of its own and ends it as Gemini does (SIGTERM to it) and as Codex does
   (SIGKILL to its group), and waits on a FIFO that the hook and its child hold open, so it ends
   only once both are gone; the hook reads its input first (decision 3). `runner.test.ts` holds
   the run's file to `timeout_s: null` for a hook naming none.

Each change proven by a mutation, run once and restored by `sed`:

- `runHooks`' `?? null` made `?? 60`: `runner.test.ts` "writes each run the dispatcher's own
  file of the agent's hooks ..." fails (`timeout_s` 60, not null).
- `watch.started(group)` dropped: both "stops each hook's process group once it is ended" cases
  fail (they time out; the hook outlives its dispatcher).
- A hook with no `timeout_s` given a 0 s timer: seven `hooks.test.ts` tests fail (each hook "ran
  past") and the SIGTERM end case times out.

## Found while building (Fact 17)

- The first form of the new test killed the dispatcher as soon as the hook wrote, and failed
  about half its runs on a loaded host: the hook had run before the dispatcher's `+` line. The
  hook now reads its input first, which the dispatcher writes after that line (decision 3).
- On a device, a Codex run the runner ends (SIGTERM to the CLI's group, `desktop/runner/run.ts`
  `endGroup`) ends Codex with no drop of its hooks (it handles only `ctrl_c`), and the
  dispatcher, in the session Codex gave it, is outside that group: it and its hooks run on until
  they end themselves. A hook stopped at 60 s before this change; the dispatcher was never
  reached. Owed below, in the device runner's files.

## Owed

- [ ] `untangle/device-hook-sessions`: a device run's end reaches the hook dispatchers its engine
  put in sessions of their own (Codex's, `desktop/runner/run.ts` `endGroup`, `device.ts` `halt`),
  research first: SIGINT before SIGTERM, on which Codex shuts down and drops its hooks, or the
  run's own record of its dispatchers.
