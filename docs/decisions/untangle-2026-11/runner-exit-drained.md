# runner-exit-drained as built (2026-12-20)

`cli-stdout-file.md` owes it: the runner's own Node commands end by `process.exit(code)` just
after they write their answer to stdout, and a pipe or socket loses whatever it had not taken
yet, as Gemini's CLI was cut. This branch has each of them exit only once its stdout and stderr
are written, by one function in the runner's core.

## Research

### What Node does

- **Node's own words** (https://nodejs.org/api/process.html, v26.15.1, read 2026-12-20). "A
  note on process I/O": writes to `process.stdout` and `process.stderr` "may be synchronous
  depending on what the stream is connected to": "Files: *synchronous* on Windows and POSIX";
  "TTYs (Terminals): *asynchronous* on Windows, *synchronous* on POSIX"; "Pipes (and sockets):
  *synchronous* on Windows, *asynchronous* on POSIX". `process.exit()`: it "will force the
  process to exit as quickly as possible even if there are still asynchronous operations
  pending that have not yet completed fully, including I/O operations to `process.stdout` and
  `process.stderr`". The page's advice: "set the `process.exitCode` and allow the process to
  exit naturally by avoiding scheduling any additional work for the event loop".
- **So, by system**: on Linux and macOS (POSIX alike) a pipe or a socket loses its tail and a
  file or a terminal does not; on Windows a pipe and a file do not, and a terminal can. The
  device's hook program runs on all three; the sandbox's commands, the template's checks, the
  pause probe and the canary run on Linux. Whatever the system, a command that waits for its
  writes before it exits loses nothing; one that does not loses its tail on some of them.
- **The write's callback** (https://nodejs.org/api/stream.html, v26.15.1): `write` "calls the
  supplied `callback` once the data has been fully handled. If an error occurs, the `callback`
  will be called with the error as its first argument. The `callback` is called asynchronously
  and before `'error'` is emitted." A stream's writes are handled in order, so the callback of a
  write of `""` comes once every write before it is handled. `'drain'` comes only after a write
  that returned `false`, so it says nothing to a command whose last write returned `true` with
  bytes still queued in libuv. `stream.finished` waits for the stream's end, which needs
  `end()`, after which any later write (a `console.log` in a `finally`) is an error.
- **Measured** (local Node 22.23.5, 2026-12-20, `ta-work/exit-drain`, five runs each): one
  write of N bytes and a newline, then the command's end, read by Node's `spawn` (`stdio:
  "pipe"`, libuv's socket pair) to its close:

  | N + 1   | `process.exit` at once | `write("")` on both, then exit | `exitCode` alone |
  |---------|------------------------|--------------------------------|------------------|
  | 100001  | 100001 every time      | 100001                         | 100001           |
  | 300001  | 146176 every time      | 300001                         | 300001           |
  | 1048577 | 146176 or 292352       | 1048577                        | 1048577          |
  | 4194305 | 146176 or 292352       | 4194305                        | 4194305          |

  Through a shell's `pipe(2)` (`| wc -c`), 4194305 bytes: `process.exit` 65536, drained all.
  With the reader gone after 10 bytes (`| head -c 10`): `process.exit` exits **0**, its answer
  lost and nothing said; drained exits 1; `exitCode` alone dies of the unhandled `EPIPE`
  (exit 1, its stack on stderr). So today a reader that leaves early is told the command
  succeeded, against Fact 8.

### How mature CLIs end

- **npm** (https://github.com/npm/cli/blob/latest/lib/cli/exit-handler.js, read 2026-12-20):
  "explicitly call process.exit now so we don't hang on things like the update notifier / also
  flush stdout/err beforehand because process.exit doesn't wait for that to happen", by
  `stderr.write('', ...)` then `stdout.write('', ...)` and `process.exit(exitCode)` in the
  last callback. It sets `process.exitCode` too, in its `'exit'` handler, for the code alone.
- **`exit`** (https://github.com/cowboy/node-exit, Ben Alman, v0.1.0 2013-09-20, v0.1.2
  2013-11-26; Grunt's and long Jest's end): "A replacement for process.exit that ensures stdio
  are fully drained before exiting", written because output "is often truncated" "when
  pipe-redirecting `stdout` or `stderr`". Its `lib/exit.js` writes `''` to each stream whose
  `bufferSize` is not 0 and calls `process.exit` once every callback came; it ignores a
  callback's error and stubs out later writes.
- **Node's advice**, `exitCode` and an empty loop, is what a library or a long-lived program
  can promise. A command that must end once its answer is out cannot rest on it alone: one
  handle left open (a timer, a socket, a child, a stdin still flowing) keeps it alive, which is
  why npm exits explicitly. Both npm and `exit` land on the same shape: drain, then exit.

### Which suits each entry point

Every entry point ends the same way, `main(...).then((code) => process.exit(code), (error) =>
{ <its line on stderr>; process.exit(1) })`, so one way suits all of them:

- `sandbox/runner/runner.ts` `main`: the sync agent's report, read by a run's runner over its
  `spawn` socket "whole, however many paths" (`syncAgent`); the carry and state answers, read
  by the Worker through envd. Its job's own side holds a pump interval and a channel server
  until its `stop`, the sender's undici pool (`send.ts`) is never closed, and `startJob` leaves
  a detached child it `unref`s.
- `sandbox/runner/hook-entry.ts` and `desktop/runner/hook-entry.ts`: the agent's hooks'
  dispatcher, whose answer is a hook's stdout up to `HOOK_ANSWER_BYTES` (1 MiB, `core/hooks.ts`)
  and whose reader is the CLI. It reads stdin to its end and awaits its watcher's exit; the
  device's runs on macOS and Windows too. The two files are the same program but for their
  layout and the name on a refusal (a copy: change one and the other must change, as this
  branch shows).
- `sandbox/runner/probes.ts`: the plan, and each probe's JSON line (a route probe's turns' stderr
  inside), read by the template's checks through envd. The route probe holds an HTTP server
  until its `finally`, and the door and egress probes a forwarder they close.
- `sandbox/template/checks.ts` and `sandbox/pause-probe.ts`: JSON lines and a summary to a
  workflow step's log; E2B's transport by `fetch`.
- `deploy/canary.ts`: its report's lines to a workflow step's log, by `fetch` and
  `node:http`/`node:https` requests; its sleeps are awaited.
- **Handles if `process.exit` went**: an idle pooled socket does not hold the loop (measured:
  an undici `Agent` and Node's `fetch`, each left with a kept-alive connection to a server that
  holds it open, end in under 100 ms with `exitCode` alone). The rest are ended by each
  command's own code where it is careful today, but nothing shows that every path of seven
  programs, and each one added later, leaves no timer, server, child or flowing stdin; the
  first one missed hangs a hook (the CLI waits to its hook timeout) or an envd command (to
  `COMMAND_MS`). Keeping `process.exit` after the drain ends whatever is left, as now.
- **Fact 8**: a write that failed (`EPIPE`, the reader gone; `ERR_STREAM_DESTROYED`, a stream
  an earlier failed write destroyed) reaches the `""` write's callback with its error, before
  `'error'` is emitted, so the exit is non-zero: 1 in place of 0, and a command's own failing
  code is kept, once nothing else ends the process first (next point).
- **The `'error'` after a failed write** (review 6157a; read 2026-12-20): "If an
  `EventEmitter` does _not_ have at least one listener registered for the `'error'` event, and
  an `'error'` event is emitted, the error is thrown, a stack trace is printed, and the
  Node.js process exits" (https://nodejs.org/api/events.html, "Error events"), with exit code
  1, "Uncaught Fatal Exception" (https://nodejs.org/api/process.html, "Exit codes"). The write's
  callback comes first ("before `'error'` is emitted", the stream page above), but where the
  other stream's callback is still waiting (its reader backed up), that throw ends the process
  with 1 and a stack before the chosen code is reached. Measured (Node 22.23.5,
  `ta-work/exit-drain/errors-*.mjs`, five runs each): a child writes 1 MiB to stdout and to
  stderr and drains with code 3; with both readers closed at stdout's first chunk it exits 1
  every time, and with stdout's reader closed and stderr's read only after, 1 with `Error:
  write EPIPE`'s stack. With a listener on each stream while it waits, 3 every time in both.
  Chosen: `exitDrained` listens for `'error'` on both streams, doing nothing with it (the
  callback has already said the write failed), so it always exits with the code it chose. A
  write that fails before `exitDrained` is called (a command that writes, then waits long
  with its reader gone) still throws as Node does: exit 1 with its stack, never a success.
- **A reader that holds the pipe and never reads** now holds the command too, as a synchronous
  write (a file, Windows) always did: the bytes are owed to it, and a reader that wants the
  command gone closes its end (`EPIPE`, exit 1) or stops it.

### One place

- One function, `exitDrained(code)` in the runner's core (`sandbox/runner/core/exit.ts`): the
  core is what every place a run runs on runs, and the runner, the probes, the template, the
  device's runner and the sandbox's tools may already import it (`ci/kit/layers.ts`). The deploy
  kit's `may`, an exact list, gains that one path. It imports nothing: `process` is Node's
  global. Each caller keeps its own line on a refusal; the function owns only how a command
  ends.
- The two hook programs become one function in the core, `hookMain(layout, name)`
  (`core/hook-main.ts`), each entry handing it its layout and its name, so a test of the
  device's program runs the sandbox's code too. The core's import of `protocol.ts` gains the
  names `EXIT` and `HookCommand`.
- Other Node programs that end by `process.exit`, swept across `platform/` (every file kind,
  `git grep` of `process.exit` and `process["exit"]`, and of `exit` taken off `process`, tests
  aside; review 6157a found the first sweep short of the install's three and `host.py`):
  - **Ended by `exitDrained` here**: the deploy kit's `deploy.ts`, `h2-probes.ts`, `offsite.ts`
    and `alarm.ts`, which exit 1 after a line on stderr when their `main` fails, behind
    whatever stdout still queued.
  - **The device's runner**, its own process, which answers no reader on stdout, allowed in the
    exits guard's table with its reasons: `helped.ts:52`, `:104` (one line, a refused or failed
    start), `:70` (`exitHalted`, at once by design: the helper gone, a drain could wait on a
    pipe no one reads), `main.ts:116` (one line, a failed start), `stop.ts:26`, `:28` (its end
    at a stop or a SIGTERM, its runs ended first).
  - **Owed** (`untangle/ci-exit-drained`): the ci kit's `ci/record.ts:403` (a recorder's whole
    `diff -u` just before), `ci/coverage.ts:204` (its problems and its count) and
    `ci/window.ts:67` (exit 1 right after its refusal on stdout), which print to a workflow's
    log; and the memory legs' `gateway/memory/egress.mjs:547` and `owner/memory/leg.mjs:518`,
    which exit 1 right after their rows on stdout (`JSON.stringify(..., null, 1)`), so a
    failing leg's rows past a pipe's buffer lose their tail. Their layers may not import the
    runner's core.
  - **Left: one line on stderr, then exit 1, nothing else queued**, each read: the desktop's
    release tools `desktop/install/build-release.mjs:118`, `check-release.mjs:86` and
    `verify-release.mjs:59` (their `catch`); the install's
    `desktop/install/main.ts:48` (`fail`); the helper's `desktop/helper/main.ts:13` (not root);
    `starter/bundle.mjs:40` (a path left the package unretired); and `import/host.py:101`'s
    `TRACE_JS`, run by Node in the egress check's container (`console.error`, then
    `process.exit(1)`, its trace written before an awaited fetch). A short line to an idle
    stream is written at once, whole under a pipe's buffer.
  - **A usage line, exit 2, nothing written before it**: `ci/dry-run.ts`', `ci/coverage.ts`'
    and `ci/record.ts`' usage exits, now ended by `exitDrained` (#6161, `ci-exit-drained.md`).
  - **Left: one refusal on stderr, then exit 2, nothing else queued**:
    `sandbox/root-tests.mjs:207` (the host cannot make the runner's test sandboxes) and
    `:235` (the tests need root or passwordless sudo).
  - **Left: nothing of its own to write**: `desktop/helper/main.ts:21` (at a signal, its
    socket closed); `sandbox/root-tests.mjs:227` and `:241` (vitest's status, its output
    inherited, never queued here); `ci/own-workerd.mjs:83` (at a signal: a leg being stopped
    must not wait on a reader), `:108` and `:116` (workerd exited early or cannot start, one
    line on stderr and exit 1, a failed leg whatever its log kept).
  - **Left: tests**: `desktop/test/**` and the runner's harness, whose fake CLI exits at once on
    purpose, as Gemini's does.

### The design

- `exitDrained(code)`: writes `""` to stdout and stderr, and once both callbacks came, calls
  `process.exit` with `code`, or 1 where a write failed and `code` was 0.
- Every listed entry point ends by it on both the resolved and the refused path, and so do the
  deploy kit's four failure paths. `hookMain` is the hook programs' one body.
- Its test: the device's real hook program (`buildHooks`, as the device writes it), run by
  `spawn` as a CLI runs its hook, on a prompt hook whose context is near the most a hook may
  answer (decision 5); its answer read through the pipe arrives whole, and a reader that leaves
  after its first chunk gets exit 1.

Checked against the intent: every answer is read whole by its reader on every system, a
command still ends however many handles it left, a lost answer is a failure, and the mechanism
is in one place for every command.

### Found while building: Node's warning after a quick command's last line

The runner's box test "runs the hook commands from the hook program..." failed once the
runner drained: `ta-runner <digest> decide` said `ta-runner: no command decide` and then
`(node:149) ExperimentalWarning: SQLite is an experimental feature ...` and Node's
`--trace-warnings` hint. Node queues that warning when the bundle loads `node:sqlite` and
prints it a tick later; a command that ends before that tick used to drop it with
`process.exit`, and one that awaits anything printed it before its own lines. Draining prints
it after a quick command's last line, and the Worker reads a command's reason as its last line
on stderr (`sandbox/src/control.ts` `answered`), so a quick refusal's reason would have read as
Node's hint. The hook programs already run with `--no-warnings` (`core/decide.ts`,
`core/engine.ts`), and so do the template's tools (`template/pair.ts`); the loader that starts
the runner (`template/ta-runner`) does not, and it is in the image, so a flag there waits on a
template build while the runner the Worker ships drains at once. So the runner's entry drops
that kind alone, before the queued warning's tick: `runner.ts` `quietExperimental` takes
Node's own listeners off (`--no-warnings` is their absence) and puts one in their place that
hands them every warning but an `ExperimentalWarning`. A deprecation or a listener leak in the
long-lived job's side is printed as Node prints it (Fact 8); the first head took every
listener off, which the review (6157) found dropped those too.

## Decided

1. **Each of our Node commands ends by `exitDrained(code)`** (`sandbox/runner/core/exit.ts`):
   `""` written to stdout and stderr, then `process.exit` once both callbacks came, 1 in place
   of 0 where a write failed. The listed seven entry points end by it on both paths, and so do
   the deploy kit's `deploy.ts`, `h2-probes.ts`, `offsite.ts` and `alarm.ts` when their `main`
   fails.
2. **One hook program**: `hookMain(layout, name)` (`core/hook-main.ts`) is the sandbox's and the
   device's program alike; each `hook-entry.ts` hands it its layout and its name. The core takes
   `EXIT` and `HookCommand` of `protocol.ts`, the device's runner no longer does; the no-model-call
   guard's two entries for the programs' stdio are one, for `hook-main.ts`.
3. **The runner prints no `ExperimentalWarning`** (above), so a quick command's last line on
   stderr is its own; every other warning is printed as Node prints it. Its test
   (`runner.test.ts` "the runner's own warnings") loads the runner's bundle as the loader
   does, then emits one warning of each kind: `node:sqlite`'s and an emitted
   `ExperimentalWarning` are not printed, a `DeprecationWarning` is, in Node's own words.
4. **The image is unchanged**: `RECIPE` holds (`template.test.ts` "is the recipe the next build
   will produce" passes), so no template build is owed. The runner reaches the sandboxes with the
   sandbox Worker's deploy, and the device's program with the desktop's release.
5. **Its test** (`desktop/runner/hook-entry.test.ts`): the device's hook program as the runner
   carries it, run by `spawn` on a prompt hook whose context is 1000 KiB, near
   `HOOK_ANSWER_BYTES` (1024 KiB), so a reader gone after its first chunk leaves most of the
   answer unwritten whatever the host's socket buffer (`wmem`). On `main` it failed: with 400
   KiB, 292352, 146176 and 146176 of 409683 bytes arrived in three runs; with 1000 KiB, 146176
   of 1024083; and with its reader gone it exited 0 each time. With this branch both pass.
6. **The exits guard** (`ci/guards/exits.test.ts`): no `process.exit` in the sandbox's runner,
   probes and hook program, the template's tools, the pause probe, the device's runner or the
   deploy kit, tests aside, but where its table (`EXITS`) allows it with its reason:
   `core/exit.ts`'s own, and the device's runner's lifecycle (`helped.ts`, `main.ts`,
   `stop.ts`), which answers no reader. An exit is any read of `exit` off `process`, called or
   handed on (`.then(process.exit)`, `.bind`, `.call`), or `exit` imported or destructured;
   the first head counted only a call (review 6157a), which `.then(process.exit, ...)` passed.
   Its table check is the no-model-call guard's, moved to `ci/kit/sites.ts` for both.
7. **`exitDrained` hears each stream's `'error'`** while it waits (above, "The `'error'` after
   a failed write"), so it exits with the code it chose. Its test (`core/exit.test.ts`): a
   command writing 1 MiB to each stream and ending by `exitDrained(3)`, both readers closed at
   stdout's first chunk, exits 3; without the listener, 1 (M10).

## Mutations

Each applied alone (`ta-work/exit-drain/mutate.py`), its test run. All killed (M1 to M5 with
the 1000 KiB context; the hook test is `desktop/runner/hook-entry.test.ts`):

| Mutation | Killed by |
|----------|-----------|
| M1 `hookMain` resolves by `process.exit(code)` again | the hook test (146176 of 1024083; exit 0) |
| M2 a failed write ignored (`process.exit(code)`) | the hook test, the reader gone (exit 0) |
| M3 stderr drained alone, stdout not | the hook test (146176 of 1024083; exit 0) |
| M4 the exit at the first callback (`left = 1`) | the hook test (146176 of 1024083; exit 0) |
| M5 the device's `hook-entry.ts` as on `main` | the hook test (146176 of 1024083; exit 0) |
| M6 every warning dropped (the first head's) | "the runner's own warnings" (no deprecation) |
| M7 no warning dropped | "the runner's own warnings" (SQLite's printed) |
| M8 `runner.ts` back to `process.exit` | the exits guard, naming `runner.ts`' entry |
| M9 `deploy.ts`'s failure back to `process.exit` | the exits guard, naming `deploy.ts`' failure path |
| M10 no `'error'` listener in `exitDrained` | `core/exit.test.ts` (exit 1, not 3) |
| M11 `runner.ts`'s entry as `.then(process.exit, ...)` | the exits guard, naming `runner.ts`' entry |

The first head's warnings line removed (the runner printing Node's warning after its refusal)
failed `runner.test.ts` "runs the hook commands from the hook program..." too.
`probes.ts`, `template/checks.ts`, `pause-probe.ts`, `deploy/canary.ts` and the deploy kit's
other failure paths are held by the exits guard as `runner.ts` and `deploy.ts` are: no answer
of theirs past 300 KiB is reached by a test (a sync report of that many paths, E2B, the
stage), and each is one call of the function the hook test proves.

## Owed

- [x] `ci/record.ts`, `ci/coverage.ts` and `ci/window.ts:67` print to a workflow's log and end
  by `process.exit`: `record.ts` just after a recorder's whole `diff -u`, which a pipe cuts
  past its buffer, `window.ts` with exit 1 right after its refusal on stdout; and so do the
  memory legs `gateway/memory/egress.mjs:547` and `owner/memory/leg.mjs:518`, right after their
  rows on stdout. The ci kit's and the legs' layers may not import the runner's core, so where
  their one helper lives, its test, and the exits guard's reach over them are that branch's
  (`untangle/ci-exit-drained`). Done: each ends by `exitDrained`, which stays in the core and
  which the ci kit's and the memory legs' layers may now import by its one path; the usage
  lines of `record.ts`, `coverage.ts` and `dry-run.ts` too. The exits guard reads the ci kit and
  every memory folder, allows `own-workerd.mjs`'s three with their reasons, and holds every
  importer of `core/exit.ts`; `core/exit.test.ts` proves the drain (`ci-exit-drained.md`).
