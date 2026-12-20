# run-answer-length as built (2026-12-19)

#6129 failed a run that answered nothing (`no_answer`); an answer the model's output cap
stopped, or a stream cut before its end, still settled `succeeded` with the head of it. This
branch fails such a run `unfinished`, from a word each engine's record names as data. Which
engines' cap stops now fail: pi's (`length`, newly), Codex's (its error matcher, as before),
Claude Code's once its continuations are spent (its error matcher, as before), and Gemini's
when it gave no text (its error, as before). A cut stream fails for every engine. Two settled
`succeeded` with part of the answer: Claude Code's, when a continuation after
`max_tokens` ended the turn, with its last segment alone, the answer's start lost (since
fixed in `untangle/claude-cap-continuation`); and Gemini's cap stop after text, with its
head, which still does (owed, `untangle/gemini-cap-signal`), since its CLI prints no sign
of it but in its telemetry file.

## Found

- **pi 1.6.0** (npm `@earendil-works/pi-coding-agent`, `pi-agent-core`, `pi-ai` 1.6.0, read
  2026-12-19): `stopReason: "length"` is the cap's stop, mapped from each provider's own
  (`pi-ai/dist/api/*`). With tool calls in the stopped message pi fails the calls and goes on
  (`pi-agent-core/dist/agent-loop.js` 160-176, 348-360), so only the last message's stop
  matters. Its text mode prints "Response was truncated: the model reached its output token
  limit." and exits 1 (`pi-coding-agent/dist/modes/print-mode.js` 120-140); its JSON mode
  exits 0 with no error word. A finished message says `stop` or `toolUse`.
- **pi's `deferred` stop** (`pi-ai/dist/types.d.ts` 245, 339; `pi-coding-agent/dist/core/
  model-runtime.js` 534-552) is an async provider's handle to poll later, not a tool call
  waiting on its owner. No 1.6.0 provider sets it but the faux one, and nothing asks for it,
  so it does not belong in pi.json's `deferred`: a run that met it would fail `unfinished`.
- **Claude Code 2.1.309** (its binary run against a local stand-in of the Messages API, read
  2026-12-19): at `max_tokens` it asks the model to go on ("Output token limit hit. Resume
  directly..."), at most 4 requests in all. Spent, it prints an assistant event with
  `error: "max_output_tokens"` and a `result` with `is_error: true`, `api_error:
  "max_output_tokens"`, `terminal_reason: "api_error"`, and exits 1: the record's error
  matcher already fails it. When a continuation ends the turn, `result` holds only the last
  message's text (`is_error: false`): the answer's head is lost from it (built in
  `untangle/claude-cap-continuation`, below).
- **Codex 0.166.0** (tag `rust-v0.166.0`): `response.incomplete` for any reason but
  `interrupted` raises "Incomplete response returned, reason: max_output_tokens"
  (`codex-rs/codex-api/src/sse/responses.rs` 451-482, `codex-rs/protocol/src/error.rs`
  86-92), never retried (the same `error.rs` 420-450); it prints `turn.failed` and exits 1
  (`codex-rs/exec/src/lib.rs` 1410-1413). The record's error matcher already fails it.
- **Gemini CLI 0.66.0** (tag `v0.66.0`, its bundle run against a local stand-in): a
  `MAX_TOKENS` stop with no text prints an error event "Model response was truncated because
  it exceeded the token limit..." and `result` `status: "error"`, exit 0
  (`packages/core/src/core/geminiChat.ts` 1719-1724, `packages/cli/src/nonInteractiveCli.ts`
  441-473): already failed by the error matcher. A `MAX_TOKENS` stop with text prints no
  sign of it: its deltas, then `result` `status: "success"` (the `Finished` event is not
  handled, `nonInteractiveCli.ts` 334-480). No word exists to match, so none is invented.
  Read again for the review: `--output-format json`'s answer and `stats` carry no finish
  reason, and nor does the agent-session path (`nonInteractiveCliAgentSession.ts` 641-672:
  its `agent_end` `max_budget`, mapped from `MAX_TOKENS` in `core/src/agent/
  event-translator.ts` 335-363, ends in `result` `status: "success"`; its stop message goes
  to stderr in text mode alone). Its telemetry carries it: with `GEMINI_TELEMETRY_ENABLED`,
  `GEMINI_TELEMETRY_TARGET=local` and `GEMINI_TELEMETRY_OUTFILE`, each `gemini_cli.api_response`
  log record holds `finish_reasons`, and a capped run against the local stand-in wrote
  `["stop", "stop", "stop", "stop", "length"]` while stdout said `success` (bundle
  `ApiResponseEvent`, `telemetry/file-exporters.ts`). That file is not the record's data
  today: a second file, pretty-printed JSON objects (indent 2) and not lines, written by a
  batch processor, holding the prompt and the response text whole.
- **Stdout drained.** Node's stdout to a pipe is asynchronous on POSIX
  (https://nodejs.org/api/process.html#a-note-on-process-io, v26.15.1), so `process.exit()`
  drops what is queued: 65536 of 1048577 bytes arrived on local Node 22, all of them with
  `process.exitCode`. Gemini ends by `runExitCleanup(); process.exit(0)`
  (`packages/cli/src/gemini.tsx` 1000-1002): with a reader 3 s behind, 913830 of 2244288
  bytes arrived, the last line cut, no `result`, exit 0, which main then settled `succeeded`
  with the head. pi drains (`flushRawStdout`, `process.exitCode`); Claude Code drained all
  1311638 bytes with a reader 3 s behind; Codex prints each line with `println!`. The runner
  and the route probe read stdout to its `close` (`sandbox/runner/core/spawn.ts`
  `spawnBounded`), until `untangle/cli-stdout-file` gave each CLI's stdout a file they
  follow (`core/follow.ts`).

## Decided

1. **An answer stands once its engine says it finished.** Each record's `cli.engine.events`
   gains `finished` (Direction 2: the engines' differences are data): Claude Code's and
   Gemini's `result`, Codex's `turn.completed`, pi's assistant `message_end` with `stopReason`
   `stop` or `toolUse`. `sources/src/check.ts` refuses a record with none.
2. **One rule, `answerAfter`** (`contract/src/run-events.ts`): an answer read leaves a run
   unfinished until a finished word at or after it, in the same event or a later batch. The
   run's settle (`owner/src/runs.ts` `batch`, `ending`) and the route probe
   (`sandbox/runner/probes.ts`) read an answer by it alike. Matching the error words instead
   was rejected: pi's `length` and Gemini's cut stream carry none, and the finished word
   covers every cut stream and every cap stop an engine's stdout tells.
3. **`unfinished` is kept on the run** (migration 58, its capture triggers and the export's
   column), since batches settle one at a time; `ending` fails such a run `unfinished`
   after `no_answer`, and a deferred stop still stands. The app says the answer of a run
   that did not succeed (failed, or `unknown`) with why after it (`RUN_ENDED`), never as if
   it were whole.
4. **The checker's kinds are `EngineEvents`' keys.** `check.ts` listed them apart from the
   type it casts the record to, so a kind the type gained could go unchecked; the list is
   now held to the type (`satisfies`), and the typecheck refuses one missing or extra.

## Mutations

Each was applied alone against the owner runs tests and the sources guards
(`ta-work/untangle/run-answer-length-scripts/mutate.py`).

- Killed: M1 the answer not setting `unfinished`; M2 `finished` ignored; M3 no carry across
  batches; M4 every event read as finished; M5 a batch starting from `false`; M6 the update
  writing 0; M7 no `UNFINISHED` branch in `ending` (main's settle: the new owner test fails
  on it); M8 the deferred stop not exempt; M9 pi's `toolUse` matcher removed; M10 pi's `stop`
  matcher removed; M11 Claude's matcher requiring `subtype`; M12 check.ts's at-least-one rule
  removed.
- M13, the probe's `answered` ignoring `unfinished` (main's probe): it survived the tests
  until `sandbox/runner/runner.test.ts` gave the probe a Gemini "OK" cut before its
  `result`; killed there (its `large` tests, `npm run test:sizes -w sandbox`).

## Owed

- [x] ~~Claude Code's continued answer: when a continuation after `max_tokens` ends the turn,
  its `result` holds only the last segment, so a run keeps the answer's tail alone; read the
  assistant messages' text instead, researched first (`untangle/claude-cap-continuation`).~~
  Built in `untangle/claude-cap-continuation` (`claude-cap-continuation.md`): its answer is
  its main thread's assistant text, continued while unfinished (`answerAfter`), its replies'
  own stops `finished` words. Its `result` held its last message's last block, so a final
  message of several text blocks lost all but its last too, now kept.
- [x] ~~Gemini's dropped tail now fails `unfinished` instead of succeeding with its head; keep
  the whole answer by giving each CLI's stdout a file the runner follows, which Node writes
  synchronously (the Node note above), researched first (`untangle/cli-stdout-file`).~~
  Done in `untangle/cli-stdout-file`: every engine's CLI, at every place, writes its stdout to
  a file the runner follows (`cli-stdout-file.md`).
- [ ] Gemini's cap stop after text still settles `succeeded` with its head (Fact 8): read
  its finish reason from its telemetry's `api_response` `finish_reasons` (the Found line
  above), the runner following that file as a second event source the record names, with
  its prompt and response text kept out of the owner's files, or a matcher once its stdout
  prints the reason; researched first, with `untangle/cli-stdout-file`'s file following
  (`untangle/gemini-cap-signal`).
- [ ] live: the route probe's next template run reads each record's `finished` word from
  its real CLI.
