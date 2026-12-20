# cli-stdout-file as built (2026-12-19)

`run-answer-length.md` owes it: Gemini's CLI ends by `process.exit(0)` with its stdout's tail
still queued for a pipe, so a long answer loses its end and the run fails `unfinished`. This
branch gives every engine's CLI a file for its stdout, which the runner follows, so the whole
answer is kept for every engine, one mechanism at every place a CLI runs.

## Research

### Node and pipes

- **Node's own words** (https://nodejs.org/api/process.html#a-note-on-process-io, v26.15.1):
  `process.stdout` writes "may be synchronous depending on what the stream is connected to":
  "Files: *synchronous* on Windows and POSIX", "Pipes (and sockets): *synchronous* on
  Windows, *asynchronous* on POSIX"; synchronous writes avoid output "not written at all if
  `process.exit()` is called before an asynchronous write completes". `process.exit()`
  (same page) "will force the process to exit as quickly as possible even if there are still
  asynchronous operations pending ... including I/O operations to `process.stdout`".
- **Why a file never queues**: a regular file's `write(2)` never answers `EAGAIN`
  (https://man7.org/linux/man-pages/man2/open.2.html, `O_NONBLOCK`: "this flag has no effect
  for regular files and block devices"), so what Node's synchronous write returned is in the
  file, whoever reads it and however late. A pipe or socket takes what its buffer holds; the
  rest waits in Node's queue for a later loop turn, which `process.exit` never gives it.
- **Measured** (local Node 22.23.5, 2026-12-19): `process.stdout.write` of 1 MiB + 1 byte then
  `process.exit(0)` delivers 65536, 81920 and 65536 bytes to a shell's pipe read at once
  (`wc -c`), so the loss needs no slow reader, only a write past the buffer; 65536 to a reader
  2 s late; all 1048577 to a file; all 1048577 to a pipe when the write `""`'s callback exits
  (the drain the test harness's fake CLI did, `runner/test/harness.ts`). The runner's own
  `stdio: "pipe"` is no `pipe(2)` but a Unix socket pair (libuv's; the child's `fstat` says
  socket): of one write then `process.exit`, read at once, 100001 bytes arrive whole, 200001
  half the time (146176 or all), and of 300001, 1 MiB and 4 MiB only 146176 or 292352
  (`net.core.wmem_default` 212992 here). So an answer past about 140 KiB can lose its tail,
  and one past about 300 KiB always does.
- **Which engines are Node.** Gemini CLI 0.66.0 and pi 1.6.0 are Node programs, their npm
  package's `bin` (Gemini ends by `runExitCleanup(); process.exit(0)`,
  `packages/cli/src/gemini.tsx` 1000-1002; pi drains, `run-answer-length.md`). Codex 0.166.0's
  npm `bin` is a Node launcher that writes nothing and starts the native Rust binary with
  `stdio: "inherit"` (https://unpkg.com/@openai/codex@0.166.0/bin/codex.js), so its stdout is
  Rust's `println!`, a line written whole each time. Claude Code 2.1.309 is a native binary
  its postinstall places (the record's `install.placed`), not Node; it drained all 1311638
  bytes to a reader 3 s behind (`run-answer-length.md`). A file costs none of them anything:
  each one's writes land whole.

### Following a file

- **No byte missed or read twice**: one read position, kept by the reader; each read takes
  what lies between it and the file's end, so a byte is read once, in order, however the
  writes were cut. Reading a file another process appends to is coherent on one host: a byte
  `write(2)` returned is visible to every later `read(2)`.
- **When to read.** `fs.watch` (https://nodejs.org/api/fs.html, "Availability") rests on each
  system's notices: inotify on Linux, kqueue on macOS, `ReadDirectoryChangesW` on Windows, and
  "can be unreliable, and in some cases impossible, on network file systems ... or host file
  systems when using virtualization software". On Windows a growing file's notice comes "only
  when the file is written to the disk ... when the cache is sufficiently flushed"
  (https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-readdirectorychangesw,
  `FILE_NOTIFY_CHANGE_SIZE`). So a notice is no promise of when bytes are read, only a hint.
  The runner already has its cadence for what its CLI writes: `FLUSH_MS` (250 ms,
  `core/frames.ts`, "How often the runner flushes what its CLI wrote"), on which the outbox
  posts. Reading the file on that cadence reads on every system alike, a read past the end
  costs one `read(2)` of 0 bytes, and a line waits at most one flush more than on a pipe before
  it reaches the object. `fs.watchFile` is stat polling, slower and no surer
  (the same page).
- **When the CLI has finished**: its `close` (`spawnBounded`'s `exit`): it exited and every
  pipe it was given closed. The file is no pipe, so `close` waits on stdin and stderr alone;
  every byte the CLI wrote is in the file by then, and one last read takes it. A descendant
  holding only the CLI's stdout no longer keeps the run open: whatever it writes after its
  CLI's close is not read. No engine's CLI hands its stdout on but Codex's launcher, which
  waits for its Rust child and exits with its code. The test harness's `heir` (a child left
  holding its output) now holds stderr too, as a real child inheriting its parent's output
  does, so its test still proves a stop reaches the CLI's group.
- **Partial lines**: bytes after the last newline wait for the rest of their line; a line is
  decoded as UTF-8 only once whole, so a character cut between reads is never mangled. At the
  end, the bytes after the last newline are a line of their own, as `readline` handed a last
  unterminated line at its input's end. A `\r` before a newline is dropped (`readline`'s
  CRLF); a lone `\r` no longer splits a line, which no engine's JSON line holds raw.
- **Size**: the file keeps the whole stream until the CLI's end, where a pipe held its buffer.
  The stream is the engine's conversation as the transcript it writes in its home holds it
  (the largest measured 86 MB, `scratch.ts` `RESERVE_BYTES`), so a run takes about twice its
  transcript on the disk while its CLI runs: a disk too full for the file is too full for the
  transcript the CLI writes beside it, and the CLI fails either way. No portable way frees a
  file's read head while its writer appends (Linux's `FALLOC_FL_PUNCH_HOLE` has no Node API;
  a truncate races the writer's next write). The runner's ballast (`RESERVE_BYTES`) is
  unchanged: it is room for the runner's own writes and the sessions it stages, let go on
  `ENOSPC`, and the CLI writes this file, not the runner.

### Where it lives

- The sync walks the place's `workspace` alone (`core/sync.ts`: "every regular file under
  `/workspace`"; the agents' scratch "outside the place's `workspace`, the one folder the sync
  walks, so never synced at any place"); nothing outside it is synced, so no sync-ignore line
  is needed or read. The agent's scratch (`$TA_SCRATCH`) is outside it but is the agent's own,
  kept between runs, and its run user's to read and write.
- The runner's own state (`Layout.state`: `/var/lib/ta` in the sandbox, root's; the device's
  data folder's `state`, the user's, where `cliRecord` names a CLI) is outside `workspace` and
  outside every run's reach. The runner opens the file there and hands the CLI the open
  descriptor as its stdout, so the CLI writes it without reaching its path; `setpriv` and
  `strace` exec with their descriptors as given. One file a run (`stdoutOf`:
  `<state>/stdout/<name>`, by the run's id, or the probe's turn by its own name), made fresh at
  each start of the CLI (any left there removed first) and removed once read to its end. A
  sandbox runner that died leaves its CLI's file; `recover`, which takes up each such run
  beside its home, removes it before starting the run again, as that start may end before it
  starts a CLI (`recover_unresumable`, a refused env file, a failed hook check, a stop). A
  device runner that stopped leaves its CLI's file; `reclaimHomes`, which ends that CLI and
  removes its record, removes it with them, and removes a file no record names (a runner
  killed between its CLI's spawn and its record) as it keeps that CLI's home back (review
  6148d). A route probe's turn runs in the check plan's own
  throwaway sandbox, so what it leaves goes with that sandbox, as its homes do.
- **Seatbelt**: a device run's CLI is held by its profile (`desktop/runner/confine.ts`), which
  allows no write to the device's state. The descriptor is opened by the runner, outside the
  profile, before `sandbox-exec`. Seatbelt's rules name paths, judged where a path is resolved
  (an open); whether it also judges a write to a descriptor the process inherited is not
  documented by Apple, and no Mac is here to try it. The macOS `confined-run` leg runs the
  real Claude Code confined through `DeviceRun#spawn`, so it proves this on this branch
  (`platform-desktop-macos.yml`, which `run.ts` and the new module trigger); a refusal there
  would show as no answer from the run.

### The runner before this branch

- Three places started an engine's CLI and read its stdout, each the same way: the sandbox run
  (`runner.ts` `runCommand`), the route probe's turn (`probes.ts` `routeProbe`'s `turn`) and
  the device run (`desktop/runner/run.ts` `DeviceRun#spawn`). Each started it by
  `spawnBounded` (`core/spawn.ts`) with stdout a pipe, read it with `readline` to its
  `close`, and handed each non-empty line on (`lineEvent`, `readEvent` by the record's
  `cli.engine.events`). The records (`sources/records/*.json`) say nothing of stdout: every
  engine's CLI prints its events one JSON object a line there.
- Other children whose stdout the runner reads (a status check, the sync agent, a sign-in's
  prompt on a terminal) are not an engine's answer: a sign-in reads a terminal, and the rest
  are the runner's own Node, which is the next point.
- **The runner's own commands** exit the same way: `main(...).then((code) =>
  process.exit(code))` after `process.stdout.write` of their answer (`runner.ts`, its
  closing `main(...)` call, whose sync agent's report a run's runner reads over a pipe,
  "whole, however many paths"; `probes.ts`, its closing `main(...)` call; both
  `hook-entry.ts`; `template/checks.ts`; `pause-probe.ts`; `deploy/canary.ts`), so an answer
  past what its reader's pipe or socket holds loses its tail as Gemini's does. Not an
  engine's stdout: owed on its own branch below.

### The design

One mechanism in the core, `core/follow.ts`, which every place runs:

- `follow(path, line)`: a file another process writes, made before its writer starts and
  opened at once (a missing one throws), read on `FLUSH_MS` from one position, each whole line
  handed on as it is read; `end()` reads to the end, hands on the last line, and closes. It
  knows nothing of stdout, so a second file an engine writes by a path is followed the same
  way, the runner making it first.
- `spawnFollowed(argv, opts, ms, out, line)`: `spawnBounded` with its stdout the file `out`,
  made fresh and followed; its `exit` comes once the CLI closed, the file was read to its end
  and removed.
- The three places call it in place of a piped stdout and `readline`; none keeps a stdout of
  its own. The records gain nothing: stdout is the same for every engine. A record names a
  file only where its engine writes events somewhere else (`untangle/gemini-cap-signal`).

Checked against the intent: every engine's whole answer is kept (Node's synchronous file
writes; the rest write whole lines), the run fails `unfinished` only when its engine truly
never said it finished, no engine is named in code, and the follower is the one piece a
second event file reuses.

## Decided

1. **Every engine's CLI writes its stdout to a file the runner follows** (`core/follow.ts`
   `spawnFollowed`), at the sandbox's run, the route probe's turn and the device's run alike;
   none of the three reads a pipe or `readline` any more. Its file is `stdoutOf(layout, name)`
   in the runner's own state, made fresh, read on `FLUSH_MS` and to its end at the CLI's
   close, then removed; a sandbox runner that died has it removed by `recover`, beside its
   home, and a device runner that stopped has it removed with its CLI's record
   (`reclaimHomes`).
2. **No record data**: stdout is the same for every engine, so the records gain no field. A
   record names a file only for events its engine writes elsewhere (decision 4).
3. **A CLI's close is its exit and its stdin's and stderr's close.** A descendant that holds
   only the CLI's stdout no longer keeps a run open (no engine's CLI leaves one). The test
   harness's `heir` holds stderr too, so its test still holds a run open by a child of the CLI.
   The harness's fake CLI exits at once after its lines with no drain, as Gemini's does, so
   every runner test that prints a line past a socket's buffer reads it through the file.
4. **The shape `untangle/gemini-cap-signal` takes**: its engine's record names the second file
   as data, by the environment variable its CLI writes it at (Gemini's
   `GEMINI_TELEMETRY_OUTFILE`, with `GEMINI_TELEMETRY_TARGET=local` and
   `GEMINI_TELEMETRY_ENABLED`), and the matchers that read its events, as `cli.engine.events`
   reads stdout's. The runner makes the file before the CLI starts (`follow` opens it at once),
   names it in that variable, follows it by `follow` beside the stdout, and ends it at the
   same close (`spawnFollowed`'s). Where it is made, so the run's user may write it and it never
   reaches the owner's files (it holds the prompt and the answer whole), and how its framing
   is read (pretty-printed JSON objects, not lines, so `follow`'s lines are gathered into whole
   objects before its matchers) are that branch's research. Not built here.
5. **The limits audit** lists `READ_BYTES` (one read of the file, the rest read at once after
   it) under "Not caps" as `page`; the import layers drop `node:readline` from the runner's,
   the probes' and the device runner's packages, which no file of theirs imports now.

## Mutations

Each was applied alone (`ta-work/cli-stdout-work/mutate.py`), its tests run: the core's
(`runner/core/follow.test.ts`, `npm run test:root -w sandbox`), the runner's Gemini run whose
answer passes a socket's buffer (`runner.test.ts` "keeps the whole of a CLI's stream"), the
route probe's honest engines (`test:sizes`, Gemini's answer 1 MiB), and the device's
(`desktop/runner/device.test.ts`, `npm run test:guards -w desktop`).

- Killed: M1 stdout a pipe again, read by `readline` (every place: the core's, the runner's
  Gemini run, the device's); M2 no last read at the end; M3 the last unterminated line never
  handed on; M4 a partial line dropped between reads; M5 no reads while the CLI runs (the
  core's line-as-written test); M6 a file a dead runner left not removed first (its create
  refused); M7 the file left after the run (the core's, the runner's, the device's); M8
  `reclaimHomes` not removing a stopped runner's file; M9 a CRLF line's `\r` kept; M10 a line
  decoded a read at a time (a character cut between reads mangled); M11 the sandbox's run, M12
  the route probe's turn and M13 the device's run each back to main's piped stdout alone (the
  runner's Gemini run; the honest probe, Gemini's `result` lost; the device's run); M14
  `recover` not removing a dead runner's file (`runner.test.ts` "removes the stdout file a
  dead runner left at its run's recover"); M15 `reclaimHomes` not sweeping a stdout file no
  record names (`device.test.ts` "signals no process a CLI's record no longer names").
- M11 also failed the pi test "cut an event past a frame's bound" once in two runs: its two
  100 KB lines sit at a socket's edge (the measure above), which is why the Gemini run's
  answer is 4 MiB.
- H1, the harness's `heir` holding stdout alone again (a fixture, not the code): its test
  passed once and failed once, the cancel landing in the run's end or after it. Holding
  stderr too keeps the run open until the cancel every time, which is what the test claims.

## Fixed (review 6148)

- **A dead runner's stdout file outlived a restart that never reached its CLI.** Only
  `spawnFollowed` removed a leftover, and only at its own start, so where `recover`'s restart
  of a run ended first (`recover_unresumable`, an env file `held()` refused, a failed hook
  check, `work.stopped`), `/var/lib/ta/stdout/<run>` kept the conversation's stream in root's
  state for the sandbox's life, and this log's line saying `recover` covered it was false.
  `recover` now removes `stdoutOf(SANDBOX, run)` for each dead run it takes up, beside its
  home, by `fsafe.ts` `remove` (a link removed as a link), as `reclaimHomes` does on the
  device. Test first: `runner.test.ts` "removes the stdout file a dead runner left at its
  run's recover, though the restart never reaches the CLI" ends a run, marks its runner dead
  with its file left, and runs `recover`; the restart is refused `recover_unresumable` (no
  session) and the CLI never runs again. It failed before the fix (the file still there,
  `expected true to be false`) and passes with it (M14 above).
- **A test of the host, not the code.** `follow.test.ts`'s pipe half ran main's unchanged
  `spawnBounded` with stdout a pipe and asserted under 4 MiB arrived: no change to this
  branch's code could fail it, and a host whose socket takes 4 MiB would fail it with no
  regression. The measure stays above (Node and pipes); the test keeps only its followed half,
  renamed "keeps whole a Node CLI's write past a pipe's buffer, though it exits at once, and is
  gone at the end". M1 applied again to `follow.ts` alone is still killed by that half
  (`[146176]` lines' lengths, not `[4194304, 36]`) and by the runner's Gemini run (its last two
  events lost), so M1's line above reads true.

## Fixed (review 6148d)

- **A device runner killed in the unnamed window left its CLI's stdout file for good.**
  `spawnFollowed` makes `<state>/stdout/<run>` before `#spawn` writes the CLI's record, and
  `reclaimHomes` removed a stdout file only beside a record, so a runner killed between
  the two left a file the unnamed CLI kept filling, never removed. `reclaimHomes` now
  removes every stdout file that is neither a live run's (`own`) nor one whose CLI is not
  shown ended (`left`), as it sweeps a home no record names. Test first: `device.test.ts`
  "signals no process a CLI's record no longer names" adds such a file
  (`run_666...`, no record); it failed before the fix (the file still in
  `readdirSync(outs)`) and passes with it (M15 above).

## Owed

- [x] ~~live: the route probe's next template run, the template built and pinned with this
  runner: each engine's real CLI writes its stdout to its file, and each turn answers whole.~~
  No template is built with a runner (`image.ts` `staged`); the route probe's next pair
  check on the pinned template, with this runner, showed each engine's real CLI writing its
  stdout to its file and each turn answering whole.
  Done (the runner is no part of the image and rides the deploy: run 50565799182's pair
  check, runner `975d317d…` of main 5c619ec26 on the pinned s5b3331b3841fc566, ran the
  route probe for every engine and provider, 13 of 13 `ok`, each real CLI's three turns
  answering and its fourth refusing a session its place does not hold).
- [x] The runner's own Node commands exit by `process.exit(code)` right after writing their
  answer to stdout, which a pipe or socket cuts past its buffer as Gemini's CLI was cut (the
  Node note above): `sandbox/runner/runner.ts` `main` (the sync agent's report, read by a run's
  runner, "whole, however many paths"; the carry and state answers, read by the Worker
  through envd), `sandbox/runner/probes.ts`, `sandbox/runner/hook-entry.ts`,
  `desktop/runner/hook-entry.ts`, `sandbox/template/checks.ts`, `sandbox/pause-probe.ts` and
  `deploy/canary.ts`. Each exits only once its stdout drained, researched first, with a test of
  an answer past 300 KiB arriving whole (`untangle/runner-exit-drained`). Done: each ends by
  the core's `exitDrained`, the deploy kit's failure paths too, held by the exits guard; the
  hook program's 1000 KiB answer arrives whole (`runner-exit-drained.md`).
