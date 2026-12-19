# run-answer as built (2026-12-19)

The stage canary's failed full runs (`run_6979d4a2`, `run_c7885e87`) exposed three Fact 8
defects on main, none a regression: a run that answered nothing settled `succeeded`; an event
past a frame's bound lost every field the record's matchers read; and pi's final message with
a reasoning block became the JSON of all its blocks as the run's result. This branch fixes the
three. A final message stopped by the output cap is owed below.

## Research first

- **No answer, succeeded.** `owner/src/runs.ts` `events` failed a run only on a non-zero exit,
  an error or a cancel; `answering` (the read ahead of a long reply's R2 placement) copied that
  rule, and `#answerOf` held a third copy of "is there an answer" (`=== null || === ""`).
  Which runs may end with no answer, each found in the code: a deferred stop (Claude Code's
  `tool_deferred`, its result no reply by design), a cancel (already failed), a hand-off
  (settled by its reply's body, a Stop or its offer on, never by a runner's end). No engine
  writes its answer anywhere but its events: every engine record reads it by `final_text`
  (pi, claude-code, codex, gemini). `device-sync.md` decision 2 had named the same defect for
  pi's fork prompt ("prints `Aborted.` and exits 0").
- **The cut.** `sandbox/runner/core/frames.ts` `fitted` replaced an event past
  `FRAME_UNITS_MAX` with `{ta_cut, type, units, head}`; nothing read the marker. OpenTelemetry's
  attribute limits (https://opentelemetry.io/docs/specs/otel/common/#attribute-limits) and
  Sentry's `max_value_length` (https://docs.sentry.io/platforms/python/configuration/options/),
  both read 2026-12-19, cut each string value and keep the record's shape. The runner ships per
  deploy by digest (`sandbox/src/control.ts` `#install`, `runnerBytes()`), and
  `sandbox/guards/template.test.ts` proves a runner change keeps the image tag: no template
  build is owed.
- **The blocks.** pi-ai 1.6.0 (`dist/types.d.ts`): `text` blocks carry `text`; `thinking`,
  `toolCall` and `image` blocks do not. `textOf` returned the whole list's JSON unless every
  block had `text`.
- **pi's `length` stop** (pi 1.6.0 packages, read 2026-12-19): with no tool call the loop ends
  as at a normal stop (pi-agent-core `dist/agent-loop.js`); pi's own text mode prints
  "Response was truncated: the model reached its output token limit." and exits 1
  (pi-coding-agent `dist/modes/print-mode.js`); JSON mode exits 0; no provider sets an
  `errorMessage` for it (pi-ai `dist/api/*`).

## Decisions

1. **A run succeeds only when it answered.** `ending` in `runs.ts` is the one rule at a
   runner's end, for sandbox and device alike, which `events` settles by and `answering` reads
   ahead: failed when the exit is not 0, an error was read, the owner cancelled, or the run
   neither answered nor stopped at a deferred call; its code `vendor_limit`, `device_quit`,
   `exit`, `engine_error`, `tool_deferred` or `no_answer` (new), in that order. `answered`
   (a result that is not blank) is the one rule of an answer, read by `ending`, `#answerOf`
   and a hand-off's `replied`, so a blank reply fails `no_answer` there too and nothing blank
   is ever posted. A blank result is no answer because its asker gets nothing; `NO_REPLY` is a
   run's way to say nothing.
   - A quit device run that exited 0 now fails `device_quit`, as the module header said it did.
   - A no-answer run ends no vendor limit and lets go no notice: #6096's `#standing` ends
     them for a `succeeded` run alone, and the vendor served no answer.
   - The app words `no_answer` (`doors/app/app.js` `RUN_ENDED`; `view.js` maps no codes).
2. **The cut keeps the event's shape.** `fitted` cuts the strings over a cap to their first
   `cap` units, the largest cap that fits (binary search), never splitting a surrogate pair,
   and marks `ta_cut` as each cut string's dotted path to its length before. Keys and short
   values stay, so the matchers read the type, role, stop, error and a short answer. An event
   whose shape alone is past a frame (a top-level list, or more keys and items than one holds)
   keeps the head form, marked `{"": length}`: rare and loud, and decision 1 fails such a run
   if its answer was in it.
3. **The owner reads the cut of the answer alone.** `readEvent`'s text says `cut` when a cut
   path is at or under a path the text was read from (`textAt`'s `from`), and `batch` marks the
   run's `result_cut` by it, so a shortened answer is never shown as whole.
4. **A block list's text is its text blocks'** (`textAt`): pi's reasoning and tool calls are
   no answer; a list with none is `""`.
5. **Tests carry the answer a served run has.** `owner/test/runs-support.ts` `answeredEnd`
   posts each engine's final message as its CLI prints it, for the tests whose runs stood for a
   served run but ended with no frames; the app e2e's key runs post pi's.

## Owed

- [ ] A final message stopped by the output cap fails the run, as data in each engine's
  record: pi's `message_end` `stopReason: "length"` (pi's text mode exits 1 for it), which
  needs an error matcher's own fixed words (the event carries none), and Claude Code's,
  Codex's and Gemini's truncated answers researched first; and whether pi 1.6.0's `deferred`
  stop reason belongs in pi.json's `deferred`; and whether each CLI exits before its stdout
  drains, which drops a long answer's tail as the test harness's fake CLI did (it fails
  `no_answer` now) (`untangle/run-answer-length`).
- [x] #6096 (`untangle/vendor-limit-move-2`, c475aa79c) merged first; this branch merged it
  and keeps `ending` as the settle's one rule, with #6096's held schedules (`Runs.held`)
  and its notices let go by `#letGo` at a `succeeded` run's settle; its three tests whose
  served runs posted no answer now post one (`answeredEnd`).
