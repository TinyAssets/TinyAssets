# claude-cap-continuation as built (2026-12-19)

A Claude Code run whose answer its model's output cap stopped, and which Claude Code
continued, settled `succeeded` with the last segment alone: the answer's start was lost
(`run-answer-length.md`'s Owed). This branch reads Claude Code's answer from its assistant
messages, joined while its engine has not said it finished, so such a run keeps every segment
in order, and fails `unfinished` when its stream ends before that word.

## Research

Read 2026-12-19 from the CLI the sandbox template pins (`sources/records/claude-code.json`
`cli.install`: `@anthropic-ai/claude-code` 2.1.309, its integrity
`sha512-+lBYZRuX...` matching `npm view`), fetched with `npm pack` together with
`@anthropic-ai/claude-code-linux-x64@2.1.309`. The first package is a stub (`install.cjs`,
`cli-wrapper.cjs`, `sdk-tools.d.ts`, a README that says nothing of the output format); the
code is the second's `claude`, a Bun-compiled binary whose bundled JavaScript is read in
place. Citations into it are byte offsets and the line its newlines number them (`claude`
byte b, line l). The binary was also run, in its own `HOME`, against a local stand-in of the
Messages API scripted per reply (`ta-work/claude-cap-work/standin.mjs`, `probe.sh`), with the
record's own argv (`-p --output-format stream-json --verbose --include-partial-messages`).

- **The cap's continuation.** When a reply stops at `max_tokens`, the query loop keeps the
  capped assistant message in the conversation and adds a meta user message (byte 258224154,
  line 1722051: `messages: [...j, ...ne, dt]`, `transition: {reason:
  "max_output_tokens_recovery", attempt}`), its text "Output token limit hit. Resume directly
  ..." (byte 241664663, line 1703180; when the reply had only reasoning, the "while you were
  still reasoning" variant, or no message at all when it resumes the reasoning itself). The
  withheld `max_output_tokens` error is printed only once the attempts are spent (`Gd`,
  byte 258152554, line 1722043), as #6137 found: 4 requests in all, then an assistant event
  with `error: "max_output_tokens"` and a `result` with `is_error: true`, exit 1.
- **What `result` holds.** For each assistant message the engine sets the turn's text to its
  content's last block's text (byte 258389205, line 1722212: `let Q=bj(S.message.content),
  Ke=Q?.type==="text"?Q.text:""; ... Ot=...C_(Ke)`, where `bj` is `cp` at byte 240344402,
  line 1702353, `e[n-1]`), and the `result` event's `result` is that (`let Ps=ft?rs:Ot`,
  byte 258396974). The SDK schema types it as a bare string (byte 242051225). Run against the
  stand-in: a reply stopped at `max_tokens` and continued to `end_turn` printed `result:
  "TAIL-SEGMENT."`, `is_error: false`, `terminal_reason: "completed"`; three segments printed
  the third alone. The same rule loses more than continuations: a final message of two text
  blocks (`"FIRST "`, `"SECOND."`, as a web search's answer interleaves its text blocks with
  its results) printed `result: "SECOND."`.
- **How assistant messages carry text.** Each content block of a message prints as its own
  `assistant` event, `message.content` holding that one block, `message.stop_reason` null
  (printed at the block's end, before the reply's stop is known); a continuation's segments
  are separate messages with their own `message.id`. Every reply's stop prints as a
  partial-message `stream_event`, `event.type: "message_delta"`, `event.delta.stop_reason`
  `max_tokens`, `tool_use`, `end_turn` or `refusal`, before the next request. The resume
  prompt prints as a `user` event with `isSynthetic: true`, as does a Stop hook's feedback
  ("Stop hook feedback: ...", after an `end_turn`) and the safety classifier's nudge after a
  `refusal` stop, whose refused text stays printed before it (`result` held the later
  answer alone). A refusal fallback's answer names the messages it replaces (`supersedes`,
  the schema at byte 241989737). A subagent's assistant and user events carry its
  `parent_tool_use_id`; its partial-message events are not printed; an async subagent's
  completion starts a second turn, with its own `system` `init` and `result`. The main
  thread's events carry `parent_tool_use_id: null`, present.
- **How the runner reads it today.** `claude-code.json` `cli.engine.events.final_text` reads
  the `result` event's `result`, and `finished` is that event (#6137). The answer is read once,
  by `readEvent` (`contract/src/run-events.ts`), in two loops: the run's settle
  (`owner/src/runs.ts` `batch`: the last match replaces the answer, or every match is joined
  where the matcher says `accumulate`, which is Gemini's streamed deltas) and the route probe
  (`sandbox/runner/probes.ts`, which repeats that join in its own words). `unfinishedAfter`
  keeps a run `unfinished` (migration 58) from an answer read until a `finished` word. Neither
  the VM's runner nor a device's reads the answer; they read the session id and the frame's
  kind. A matcher's `match` takes strings, numbers and booleans (`sources/src/check.ts`), so
  no record can say "the main thread's" (`parent_tool_use_id: null`).

## Decided

The design, from that research, checked against the intent (a continued answer kept whole
and in order, or the run failed `unfinished` when the whole cannot be known; engine
differences as data, Direction 2):

1. **Claude Code's answer is its main thread's assistant text**, not `result`:
   `final_text` reads `assistant` events with `parent_tool_use_id: null` at
   `message.content`, accumulated. `result` holds one block of one message; the assistant
   events hold every block of every segment, in order (Fact 9). A subagent's text is never
   its answer.
2. **One rule reads an answer: a match that accumulates continues the answer before it while
   that answer is unfinished; any other match starts a new answer** (`answerAfter`,
   `contract/src/run-events.ts`, with the answer's text, its cut and `unfinished`). The run's
   settle (`owner/src/runs.ts` `batch`) and the route probe (`sandbox/runner/probes.ts`) read
   by it, and the runner's test folds its shapes by it, so the probe no longer repeats the
   join. It needs no state beyond `unfinished`, which #6137 keeps across batches. Gemini's
   reading is unchanged: its one `finished` word is its last event. Joining across every
   unfinished read without a flag was rejected: pi fails a capped message's tool calls and
   goes on, and Codex prints an agent message between tool calls, so for them a later message
   is a new answer; whether an engine continues a message is the record's (`accumulate`).
3. **Claude Code's `finished` words are each reply's own stop that ends its answer**, as
   pi's `stop` and `toolUse` are: the main thread's `message_delta` `end_turn`, `tool_use`
   and `refusal`, and the turn's `result`. `max_tokens` (continued) and `pause_turn` (a
   server tool's reply, continued) are not, so their segments join. So the text before a tool
   call, an answer a Stop hook sent on, and a refused reply's text each give way to the next
   answer, as `result` did; a later turn's answer replaces the earlier turn's.
4. **A matcher can match a field that is null** (`EventMatcher.match`, `check.ts`): the
   main thread's events, by `parent_tool_use_id: null`. A field absent is not null.
5. **The tests post Claude Code's answer as its CLI prints it.** 23 owner tests and one doors
   test posted a bare `result` as a Claude run's answer, each a copy of the CLI's shape; they
   now post `claudeAnswer` (`owner/test/runs-support.ts`, beside `answeredEnd`), or, in the
   doors test, the assistant event inline. The three local frame builders
   (`runs.test.ts` `frames`, `device-run.test.ts` `framed`, `answeredEnd`'s own) are one,
   `framed`.
6. Left as they were: an answer whose continuations are spent fails by its exit (1) and the
   record's error matcher, its answer the segments then the CLI's "API Error" text, said with
   why after it as the app says a failed run's. A segment the runner cut whole (its shape past
   a frame, never a single block's text, which is cut at its string) drops the answer before
   it, as any answer cut whole does (`answerLost`), and what follows is said to be cut; a tool
   call cut whole (a long list in its input) is followed by its `tool_use` stop, after which
   the next answer starts whole. Claude Code's assistant events now frame as `result`, tool
   calls among them (their `final_text` is first in the kind order; the block's type is
   inside a list no matcher reads), which the runner's `quiet` and the app's settle read as
   they read Gemini's deltas.

## Mutations

Each was applied alone against the owner tests named below, the sources guards and, for the
probe, the runner's `passes every keyed engine` (`large`, as root), then restored
(`ta-work/claude-cap-work/mutate.py`).

- Killed by the owner tests (Claude Code's answer whole, the unfinished runs, the cut
  answer): M1 `answerAfter` continuing whatever the matcher (pi's answer after its capped
  message joined to it); M4 a continuation dropping the cut of the answer before it; M5 the
  settle dropping the answer's cut.
- Killed by the owner tests and the sources guards: M2 `answerAfter` never continuing; M3
  continuing though a `finished` word came (main's join); M6 Claude's `final_text` without
  `parent_tool_use_id: null` (a subagent's text read); M7 without `accumulate`; M8, M9, M10
  Claude's `tool_use`, `end_turn` and `refusal` stops removed from `finished`.
- Killed by the sources guards: M11 `check.ts` refusing a null match value (Claude's record
  refused); M12 `check.ts` taking any match value (an object taken).
- Killed by the route probe's test: M13 the probe reading each segment alone, as main did
  (Claude's "O" and "K" never "OK").

## Owed

- [ ] live: the route probe's next template run, once a template build carries this branch's
  probe and its pin follows, reads Claude Code's answer from its real CLI's assistant events
  and its replies' stops as `finished`.
- [ ] A Claude Code run is never quiet before its `result`: during a tool's run its last
  event is a partial-message `message_delta`, kind `event`, so the runner's `quiet`
  (`sandbox/runner/runner.ts`) waits a renewal to its edge. Read the record's `finished` word
  as quiet too, the run state keeping it (`untangle/claude-quiet-stop`).
- [ ] Gemini's answer joins every assistant message of its run, the text before each tool
  call among them, where every other engine's is its last message's: research its stream's
  tool-call events as a `finished` word, as Claude Code's `tool_use` stop now is
  (`untangle/gemini-answer-turns`).
