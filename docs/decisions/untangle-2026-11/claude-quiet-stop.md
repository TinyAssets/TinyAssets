# claude-quiet-stop as built (2026-12-20)

`claude-cap-continuation.md` owes it: a Claude Code run is never quiet before its `result`,
so a sandbox running one is renewed at its window's edge, whatever its CLI is doing then.
This branch reads a run as quiet from its engine's word that its model's reply ended (its
record's `finished`) until its word that it sends the next request (a new record list,
`request`), the run's state keeping that between events, for every engine alike.

## Research

### Quiet and the renewal today

- The sandbox Worker's look (`sandbox/src/control.ts` `#look`, `#lookAt`), from
  `renewal_window_s` before a sandbox's runtime ceiling, runs the runner's `quiet-wait` until
  the edge (`RENEW_EDGE_MS`): at the first moment every live run is quiet it renews (pause
  with memory, resume, `renewed`); a run never quiet is renewed at the edge regardless. A
  model call a pause cuts fails or is retried by its CLI, and a CLI that failed across a
  renewal is resumed from its session once (`runner.ts`, its run's loop). So quiet is the
  runner's best moment to pause: no model call in flight.
- `quiet-wait` and `state` run as their own processes, beside each run's runner, and read
  each live run's `state.json` (`liveRuns`). `quiet(state)` was: no CLI alive, or
  `last_kind` (the frame kind of the CLI's last event, `readEvent`) `tool_call`, `result` or
  `usage`. `last_kind` is read nowhere else. The state file is the only way the run's
  runner tells the command what its events said.

### What Claude Code prints during a tool's run

Read 2026-12-20 from the CLI the record pins (`@anthropic-ai/claude-code` 2.1.309, its
integrity `sha512-+lBYZRuX...` matching the record, the code in
`@anthropic-ai/claude-code-linux-x64@2.1.309`'s `claude`, cited as byte and line), and run
with the record's argv (`-p --output-format stream-json --verbose
--include-partial-messages`), a clean environment and its own `HOME`, against a local
stand-in of the Messages API (`ta-work/claude-quiet-stop/standin.mjs`, `probe.sh`). A reply
of a text block and a Bash call (`sleep 4`), then a reply ending the turn, printed (ms from
the start):

```
  557 stream_event message_start                    (main thread: parent_tool_use_id null)
  560 assistant [text]
  568 assistant [tool_use]
  593 stream_event message_delta stop_reason=tool_use   <- the record's finished word
  593 stream_event message_stop
 3627 system task_started                           (the Bash run passing 3 s)
 4633 system task_notification
 4645 user [tool_result]
 4654 system status status=requesting               <- the next request
 4692 stream_event message_start
 4693 stream_event message_delta stop_reason=end_turn
 4706 result
```

- **The owed line's premise, corrected.** The last event during a tool's run is not the
  `message_delta`: its `message_stop` follows at once, then the tool's own `system` events
  (`task_started`, `task_progress`, `task_updated`, `task_notification`, a `tool_progress`,
  a `rate_limit_event`), every one kind `event`. So reading the `finished` word as quiet
  only while it is the last event would change nothing: the run state must keep it until
  the engine says it sends its model a request again.
- **The word that a request goes out.** The query loop yields `{type:
  "stream_request_start"}` at the top of each iteration (byte 258172020, line 1722051: a
  first request, a continuation past the output cap, the call after tool results, a Stop
  hook's or a refusal's nudge alike), and the print loop writes it as `{type: "system",
  subtype: "status", status: "requesting"}` (byte 258390867, line 1722212). Probed: printed
  before each of the main thread's requests (above).
- **A subagent's requests are not printed so.** With the main thread calling the `Agent`
  tool and the subagent calling Bash (`SCEN=sub probe.sh`), the subagent's two requests
  printed no `status`; each followed a `user` event carrying its `parent_tool_use_id` (its
  prompt, then its tool's result), and its replies printed only `assistant` events (no
  partial messages, as `claude-cap-continuation.md` found). And the main thread's own
  `message_delta tool_use` printed 3 ms after the subagent's prompt (Claude Code starts a
  tool once its block is whole, before its message's stop), so a subagent's first request
  can begin before the main thread's `finished` word.
- **A subagent's reply prints no end.** With the subagent calling Bash twice and the
  stand-in streaming each event of its replies 400 ms apart, each of its `assistant` events
  carried `message.stop_reason: null` and printed at its block's end, before its reply's
  `message_delta`: its `tool_use` block's at 3933 ms, the reply's stop streamed at 4309 ms,
  a `system` `task_progress` 7 ms before each. Its text blocks printed nothing. So no
  subagent event says its reply ended: a block's event prints mid-reply (more blocks, a
  parallel tool call, may follow it), and read as a `finished` word it would read a reply
  in flight as quiet.

### What the other kinds of the old rule read

- `result` is the answer's kind (`final_text`): Claude Code's per-block `assistant` events
  (mid-reply: its text block's event comes before its tool call's block streams), Gemini's
  streamed deltas (each `message` `role: assistant`, so a Gemini run read quiet between
  deltas of a reply in flight), Codex's `agent_message` mid-turn, pi's `message_end`. A
  piece of an answer is no call answered.
- `usage` is each record's turn-end report (Claude Code's `result`, Codex's
  `turn.completed`, Gemini's `result`), each also its record's `finished` word; pi's
  `message_end` meets `final_text` first, so its `usage` is never the kind read.
- `tool_call`: Codex's matchers read `item.completed` of a command, an MCP call or a file
  change, the moment its result goes back to the model, so a Codex run read quiet as its
  next request began, and never while its command ran (`item.started`). Gemini's `tool_use`
  prints when the model asks for a tool, before its reply's stream ends
  (`@google/gemini-cli` 0.66.0 `bundle/gemini-22EOGL6O.js` 12244, its tools run after the
  stream at 12362). Claude Code's are its subagents' `assistant` events (decision 10 of
  `claude-cap-continuation.md`). pi's `tool_execution_start` was quiet until its next
  `tool_execution_update`, which a tool streaming its output prints.

### Each engine's word that it sends its model a request

- **pi 1.6.0**: `turn_start` before each request (`@earendil-works/pi-agent-core`
  `dist/agent-loop.js` 56, 74, 118), and `compaction_start` before a compaction's own
  request, which runs before the next `turn_start` (`@earendil-works/pi-coding-agent`
  `dist/core/agent-session.js` 2645); `--mode json` prints every session event
  (`dist/modes/print-mode.js` 65-67). Its `finished` words are each request's own stop
  (`stop`, `toolUse`).
- **Gemini CLI 0.66.0**: the prompt's `message` `role: user` before the first request
  (`bundle/gemini-22EOGL6O.js` 12195) and a `tool_result` for each tool before the next
  (12372). Its one `finished` word is its `result`, its last event.
- **Codex 0.166.0**: `turn.started`
  (https://raw.githubusercontent.com/openai/codex/rust-v0.166.0/codex-rs/exec/src/exec_events.rs,
  read 2026-12-20, `ThreadEvent::TurnStarted`), before the turn's first request; its later
  requests print nothing at their start. Its one `finished` word is `turn.completed`, its
  turn's last event.
- So every engine prints a word before a request that follows its `finished` word; for
  Codex and Gemini today none follows it. An engine whose `finished` word came before more
  requests and that named no `request` word would read quiet to its end: `gemini-answer-turns`
  (owed) plans to read Gemini's tool calls as `finished` words.

### Where the run state lives

- `state.json`'s fields are the runner's on-disk format (`state-format.json`, frozen per
  format; `state-format.ts`'s rule). Replacing `last_kind` is a format change. Format 2 came
  as its contract deploy alone (`sync-in-unsent-edit.md` decision 6 and its review): a
  rollback runner refuses the newer disk at `adopt`, so the Worker keeps the sandbox on the
  newer runner, never stranded, and it takes no `forward` entry.
- A live run is always read by its own runner: the Worker adopts its runner only when
  nothing lives (`control.ts` `#speaking`), and `adopt` refuses once something does, so a
  live run's `state` and `quiet-wait` go to the runner that started it, which reads the
  state it writes (a run started before this deploy, its own `last_kind`, as on main). So
  this runner meets a run state with no `between` only by a fault; it reads it as not
  quiet, failing safe (a renewal at the edge, never a call cut).
- A format 1 disk is still read (`READS` 1, 2 and 3). A sandbox paused and idle since before
  #5798 deployed format 2 (2026-11-22) holds format 1 and a runner whose protocol is below 8.
  Nothing lives there, so the Worker adopts its own runner over it; were format 1 refused,
  its `adopt` would fail, the Worker would keep the old runner (`control.ts` `#adopt`) and,
  speaking 8 and 9, refuse every start on it, the only way out a kill, which loses the
  engines' sign-ins (the review of #6159). So `openMirror` keeps its rebuild of a format 1
  mirror, and a format 1 run state, with no `between`, reads as not quiet, as format 2's.
  Retiring format 1 waits for a read of the sandbox rows (owed).

## Decided

The design, checked against the intent (a run quiet exactly while no model call of its
engine is in flight, read from its record as data, with no engine named in code, Direction
2; a quiet misread is a model call cut, a missed one a renewal at the edge as before):

1. **A run is quiet when its CLI is not running, or between its model's requests**: from
   its engine's `finished` word, its model's reply ended, until its `request` word, its next
   request sent (`between`). A `request` word ends it whatever else its event is. The kind
   rule goes: `result` and `tool_call` misread a reply in flight (research above), and the
   `usage` kind is read only at a turn's end, which is a `finished` word too.
2. **`request` is a matcher list of every record** (`EngineEvents.request`, `Read.request`),
   at least one matcher wherever `finished` has one, which every record has
   (`sources/src/check.ts`): an engine whose `finished` word came before more requests and
   named no `request` word would read quiet to its end. Claude Code: its main thread's
   `system` `status: requesting`, and every `user` event (a subagent's prompt and its tools'
   results, the input its next request carries; the main thread's are followed by its
   `requesting`). pi: `turn_start`, `compaction_start`. Gemini: `message` `role: user`,
   `tool_result`. Codex: `turn.started`.
3. **The run's state keeps `between` in place of `last_kind`** (format 3: `STATE_FORMAT` 3,
   `READS` [1, 2, 3]), set by the run's runner at each event it reads, false at each start
   of its CLI (a resume's too: its request goes out at once). A live run is always read by
   its own runner (above), so a run state without it is read as not between calls only as
   a fail-safe. Format 1 stays read (above).
4. Left as they are, each because no event tells it:
   - A Claude Code subagent's replies: its first request can begin before the main
     thread's `finished` word (above), so a run reads quiet during that request until the
     subagent's next `user` event; and no event of its says its reply ended (above), so
     from its first tool's result until the main thread's next `finished` word the run
     reads not quiet, its later tool runs too, renewed at the edge as before. Owed to
     `claude-subagent-quiet`. The main thread's requests are read right.
   - A request that prints nothing: Claude Code's own side calls (a permission classifier
     in `--permission-mode auto`, a title), Codex's requests after its first in a turn
     (its runs are now quiet only at their end, no longer while its next request begins),
     a pi tool's nested calls. Each is cut by a renewal as any request at the edge is.
   - Gemini's runs are quiet only at their end, no longer during a tool's run: its
     `tool_use` is read as quiet no more (it prints before its reply's stream ends). Owed
     to `gemini-answer-turns`, which reads its tool calls as `finished` words.
5. Nothing in the sandbox's image moves: the records and the runner ship by the Worker
   (`template.test.ts`'s recipe test, run here).
6. **Format 3 is its contract deploy alone, as format 2 was.** `state-format.ts`'s rule said
   the expand deploy may be skipped only with no owner admitted to a served route; format 2's
   review found what makes it safe whoever is admitted: the runner before refuses the newer
   disk at `adopt`, so the Worker keeps that sandbox on the newer runner, which it can only
   while it speaks that runner's protocol. The rule now names that condition, which holds
   here (the protocol does not move), so it takes no `forward` entry.

## Tests

- `runner.test.ts` "a run's quiet, between its model's requests": each engine's run, its CLI
  held after printing its stream as its CLI prints it, is quiet once its model's reply ended
  (Claude Code and pi while a tool runs, Codex and Gemini at their turn's end), not quiet
  while a reply is in flight, and not quiet once it sends a request
  (each of its record's `request` words). On main's code 5 of the 15 failed: Claude Code's
  and pi's tool runs read not quiet, and Claude Code's, Codex's and Gemini's replies in
  flight read quiet; all pass here.
- The renewal test's resumed CLI reads not quiet whatever the first CLI's last word was, and
  its first CLI is quiet as Claude Code is while a tool runs (it was quiet by an empty
  `assistant` event, a reply's piece).
- `sources.test.ts`: each record's `request` words, and what it prints between requests,
  read as its CLI prints them; a record naming none is refused.
- `state-format.test.ts`: format 3 pinned, and its mirror read; a format 1 disk adopted, its
  caches dropped and its marker raised to 3, and its mirror still read.
- `runner.test.ts` "reads every format's run and sign-in state it reads": each format's run,
  its CLI living and no `between` true, reads not quiet, and `adopt` takes a disk of each
  format, raising its marker.

## Mutations

Each applied alone with `ta-work/claude-quiet-stop/mutate.py`, its tests run, then restored.
Every one was killed.

| Mutation | Killed by |
| --- | --- |
| M1 `quiet` ignores `between` | the quiet test, each engine's reply ended |
| M2 `between` not kept past the `finished` word's event | the quiet test, Claude Code's and pi's tool runs |
| M3 a `request` word does not end `between` | the quiet test, every engine's request word (7) |
| M4 `between` not reset at a CLI's start | the renewal test, the resumed CLI |
| M5 Claude Code's record without its `user` request word | the quiet test; `sources.test.ts` |
| M6 Claude Code's record without `status: requesting` | the quiet test; `sources.test.ts` |
| M7 `check.ts` takes a record with no `request` word | `sources.test.ts`'s refusals |
| M8 `readEvent` never reads a request | `sources.test.ts` (4); the quiet test (7) |
| M9 pi's record without `compaction_start` | the quiet test; `sources.test.ts` |
| M10 `READS` without format 1 | `state-format.test.ts`: the `READS` test, the format 1 disk adopted |
| M11 `openMirror` without format 1's rebuild | `state-format.test.ts`'s mirror test |
| M12 `quiet` reads a state without `between` as quiet | `runner.test.ts`'s format test |

## Fixed along the way

- `limits-audit.md`'s `READS` figures, 1, 2 and 3 now (the limits guard reads them).
- `state-format.ts`'s rule, on when a format's contract deploy may come alone (decision 6),
  and that after one the runner one deploy back does not read what the current one wrote.

## Owed

- [ ] live: once this runner is deployed, a stage Claude Code run whose tool runs through its
  sandbox's renewal window is renewed then (its `ta.renewing` frame between the tool's
  `message_delta tool_use` and its `user` result), not at the window's edge.
- [ ] Gemini's runs are quiet only at their end since this branch: once its tool calls are
  read as `finished` words, its runs are quiet while its tools run, until its `tool_result`
  (its record's `request` word already) (`untangle/gemini-answer-turns`).
- [ ] Codex's runs are quiet only at their end: research its command, MCP call and file
  change `item.started` as a word its model's reply ended and their `item.completed` as a
  request, so a run is quiet while its tools run (`untangle/codex-quiet-tools`).
- [ ] A Claude Code subagent's tool runs after its first read not quiet, since no event of its
  says its reply ended: research a word that does (its CLI's code, a later version), and
  read it as a `finished` word with a test and a mutation (`untangle/claude-subagent-quiet`).
- [ ] Retire format 1 (`READS` without it, `openMirror`'s rebuild of its mirror gone) only
  after a stated read of the sandbox rows shows no sandbox can still hold it: each row's
  `runner` digest one of format 2 or later, not its start date (a start whose adoption failed,
  `sandbox_runner_adopt_failed`, keeps the old runner and its format 1 disk)
  (`untangle/retire-format-1`).
