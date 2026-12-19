# run-answer as built (2026-12-19)

The stage canary's failed full runs (`run_6979d4a2`, `run_c7885e87`) exposed three Fact 8
defects on main, none a regression: a run that answered nothing settled `succeeded`; an event
past a frame's bound lost every field the record's matchers read; and pi's final message with
a reasoning block became the JSON of all its blocks as the run's result. This branch fixes the
three. A final message stopped by the output cap is built in `run-answer-length.md`.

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
  build is owed. A device's runner posts by the same `frames.ts` (`desktop/runner/run.ts`
  imports its `Poster`), bundled into the desktop app, so a device's cut changes only as its
  app updates (review 6129a). An older app posts `{ta_cut: true, type, units, head}`, which
  the new reader reads as no cut and no answer: such a run fails `no_answer` where the cut
  event held its answer and no earlier text stood, and succeeds with the earlier text where
  one did, as before this change. No signed release has shipped (`docs/commitments.md`
  place-desktop: the first Developer ID release is owed), so the reach is the ad hoc builds
  on hand until each updates; no reader keeps the old marker.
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
   ahead: failed when the run was stopped before its end (the exit is not 0, the owner
   cancelled, or its device said TinyAssets quit there), whatever it said before the stop, an
   error was read, or the run neither answered nor stopped at a deferred call; its code
   `vendor_limit`, `device_quit`, `exit`, `engine_error`, `tool_deferred` or `no_answer`
   (new), in that order. `answered`
   (a result that is not blank) is the one rule of an answer, read by `ending`, `#answerOf`
   and a hand-off's `replied`, so a blank reply fails `no_answer` there too and nothing blank
   is ever posted. A blank result is no answer because its asker gets nothing; `NO_REPLY` is a
   run's way to say nothing.
   - A quit device run that exited 0 now fails `device_quit`, as the module header said it did,
     an answer read before the quit or not (review 6129: the quit first only picked the code
     of a run that failed otherwise). Every other early stop already fails through the exit: a
     refusal, a runner error or a sync fence posts exit 1 at both runners, a sandbox stop
     `KILLED_BY_TERM`, and a hand-off's stop settles it at once, so its reply settles nothing.
   - A vendor's limit only names a failed run's code: its engine may be served after it, by
     its own retry or a fallback.
   - Each fact its batches read that its end decides by is kept apart on the run, 1 once read:
     its device's quit (`quit`), its engine's deferred stop (`deferred`), its engine's report
     of its vendor's limit (`limited`); `ending` alone makes the one code of them, at the end
     (review 6129a: the one `code` held them between batches, the last batch's winning, so a
     limit or a deferred stop beside a quit hid it and the run settled `succeeded`). A column
     each, as migration 52's `moved`: typed and checked, read by every `SELECT *` of a run, no
     join; one kept set (a JSON column, or a table of a run's facts) would be parsed or joined
     at each of the three readers (`batch`, the lapse's quit, `vendorRefused`'s live limit).
     Migration 57 is additive (three columns, default 0; the capture triggers remade with them
     as 55 made them), takes each live run's facts from the code it holds, and refuses a
     generation from before it (`FORWARD`, before the cutover, as 52, 53 and 55 did), so a
     restore brings one forward from 57 on, no longer 55.
   - A no-answer run ends no vendor limit and lets go no notice: #6096's `#standing` ends
     them for a `succeeded` run alone, and the vendor served no answer.
   - The app words `no_answer` (`doors/app/app.js` `RUN_ENDED`; `view.js` maps no codes).
2. **The cut keeps the event's shape.** `fitted` cuts the strings over a cap to their first
   `cap` units, the largest cap that fits, never splitting a surrogate pair, and marks
   `ta_cut` as each cut string's JSON Pointer (RFC 6901,
   https://www.rfc-editor.org/rfc/rfc6901, read 2026-12-19; `pointerTo`) to its length
   before: `~` and `/` in a key are `~0` and `~1`, so a dotted key, a slashed one and an
   empty one (`/`) each have their own, and `""` is the whole event alone (review 6129:
   dotted paths read `result.x` as under `result`, and an empty key as the whole event). RFC
   9535's normalized JSONPath is as exact, but longer and quote-escaped; a list of segments
   cannot key a map. Keys and short values stay, so the matchers read the type, role, stop,
   error and a short answer. An event whose shape alone is past a frame (a top-level list,
   or more keys and items than one holds) keeps the head form, marked `{"": length}`: rare
   and loud. Its answer, if it held one, is lost, and so read (review 6129a): `readEvent`
   reads a head form a `final_text` matcher may have met (the head keeps its `type` alone:
   the matcher's own, or a matcher naming none) as the answer `""`, cut, so no earlier text
   stands for it, and the run fails `no_answer`, or by `ending` for what else it read.
   - The largest cap is found by band (review 6129b). Found: a binary search over every cap
     missed it, since each cut string adds a `ta_cut` entry, so a lower cap can fit again. A
     pi `message_end` of 250 texts of 100 units, with room for 100 to about 120 units of its
     reasoning, fits at caps to about 70 and from 100 to about 120; the search took 68 and cut
     every text of the answer. Where no low band fits, the same miss can fall to the head form
     and fail the run `no_answer`. Decided: between two strings' lengths a cap cuts the same
     strings, so the frame grows with it; `fitted` reads the bands from the highest, takes the
     first whose foot fits and searches it. A band whose foot's lower bound (the event with no
     string's text, plus the units its strings keep) is past a frame is skipped unread, so at
     most about 256 feet are tried (distinct lengths a frame holds whole). 5000 distinct
     lengths took 104 ms to the old search's 237. The test is the reviewer's case; M20, M21,
     M21b and M22 are killed.
3. **The owner reads the cut of the answer alone.** `readEvent`'s text says `cut` when a cut
   pointer is at, above or under a pointer the text was read from (`textAt`'s `from`, a
   record's dotted path made a pointer by the same `pointerTo`), and `batch` marks the
   run's `result_cut` by it, so a shortened answer is never shown as whole.
4. **A block list's text is its text blocks'** (`textAt`): pi's reasoning and tool calls are
   no answer; a list with none is `""`.
5. **Tests carry the answer a served run has.** `owner/test/runs-support.ts` `answeredEnd`
   posts each engine's final message as its CLI prints it, for the tests whose runs stood for a
   served run but ended with no frames; the app e2e's key runs post pi's.

## Owed

- [x] ~~A final message stopped by the output cap fails the run, as data in each engine's
  record: pi's `message_end` `stopReason: "length"` (pi's text mode exits 1 for it), which
  needs an error matcher's own fixed words (the event carries none), and Claude Code's,
  Codex's and Gemini's truncated answers researched first; and whether pi 1.6.0's `deferred`
  stop reason belongs in pi.json's `deferred`; and whether each CLI exits before its stdout
  drains, which drops a long answer's tail as the test harness's fake CLI did (it fails
  `no_answer` now) (`untangle/run-answer-length`).~~ Built in `untangle/run-answer-length`
  as each record's `finished` word, not an error matcher: a run whose answer its engine never
  said finished fails `unfinished` (`run-answer-length.md`); pi's `deferred` stop does not
  belong; Gemini drops its tail at exit. Owed anew there: Claude Code's continued answer
  (`untangle/claude-cap-continuation`), Gemini's dropped tail (`untangle/cli-stdout-file`)
  and Gemini's cap stop after text, which its stdout does not tell
  (`untangle/gemini-cap-signal`).
- [x] #6096 (`untangle/vendor-limit-move-2`, c475aa79c) merged first; this branch merged it
  and keeps `ending` as the settle's one rule, with #6096's held schedules (`Runs.held`)
  and its notices let go by `#letGo` at a `succeeded` run's settle; its three tests whose
  served runs posted no answer now post one (`answeredEnd`).
