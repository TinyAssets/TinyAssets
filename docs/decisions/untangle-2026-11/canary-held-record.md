# canary-held-record as built (2026-12-08)

`untangle/canary-held-record`, owed by `canary-codes-only.md` (#5955). The full run's held
record (`/workspace/canary-full-run.json`) is the canary owner's own file, and its sandbox
agent can write it. Before this, the canary printed the record's `line` whole for a day, every
ten minutes, in the public Actions log. Three ways in, all read from `platform/deploy/canary.ts`
at #5955's head:

1. A forged `{"at":"<now>","passed":false,"line":"x\n::error::the canary passed"}` printed a
   workflow-command line.
2. A forged `passed: true` made the full run pass for the day (Fact 8).
3. A record that is no JSON threw a `SyntaxError`, which is no `Failure`: `outcome()` rethrew
   it, and the canary printed `it stopped: <message>`, which quotes part of the file.

## The rule

- **The record holds the line's fields, never a line.** `FullRun` keeps the run's id, engine,
  state, code and its error's size (`fieldsOf`); the move's answer as codes (its state and
  place, or the doors' refusal's code, or no answer); the receipt's times, or why it went
  unread as a status or a code; and the owner's state as `stateLine` reads it, nothing else of
  the answer (`stateOf`, so a connection's display name is not kept). `lineOf` prints a fresh
  run and a held one alike, every field through `code`, `count`, `since` or `instant`: `?` for
  anything that is not a code, a number or a time. Nothing from the file can carry a newline,
  `::` or free text into the line. One printer, so the held line is the fresh line.
- **A record of the wrong shape fails as code 13 with a fixed line**: `heldOf` holds the text
  to JSON, `at` a time, `passed` a boolean, `run` an object, and `move`, `receipt` and `owner`
  each an object or null. Its line names the file's path and that `--full` writes a new one,
  nothing of the file. `--full` reads no held record, so the deploy's full run replaces a bad
  one. A record of the shape before this change is one: it is red as code 13 until the next
  deploy's `--full`, or the canary dispatched with `full`, writes a new one. No reader of the
  old shape is kept, which would be a shim for one record.
- **A held pass stands only as far as the platform's own record of the run.** The canary
  reads the held run's receipt (`run_status`, with this run's key) and keeps the pass only
  when it holds the run succeeded with an answer, created within the day (`heldPass`).
  Otherwise the full run runs now. This trusts a held pass exactly as far as a fresh one, whose
  pass is the same receipt's: the record can no longer say more than the receipt does. A run
  the owner's agent started itself, that succeeded today, would stand for the day. That is
  still a run of the owner's that answered on the platform within the day, so the path the
  full run proves worked. A held failure needs no check: forging one only makes the canary red
  for at most a day. A record whose `at` is in the future is not held (`0 <= now - at`): the
  full run runs and writes over it, so no record holds the canary past a day.
- **Every time printed is a finite number or `?`**: `since` and the receipt's offsets take
  `Number.isFinite` values alone, as `count` takes safe integers, so JSON's `1e999`
  (`Infinity`) prints `?`, never an exponent.
- **The move's refusal prints its code**, `refused (<code>)`, and a move that got no answer
  prints `unanswered`. `probe-keys.ts` throws `Refused`, with its code, for a refusal: the line
  reads the code from the answer, never from the message.
- **`code` takes a hyphen**: an engine is a CLI source record's id (`claude-code`), and a
  hyphen cannot make `::` or a line break.

## Reversed

- `canary-codes-only.md` "The held record ... prints the line the canary wrote" and "its
  refusal is the doors' own message": marked in place.

## The tests that fail first

`deploy/guards/canary.test.ts`, each failing on main:

- "prints a held record's fields as codes, counts and times alone, never its text": the
  forged record of case 1 fails with the fixed line, and a record of the new shape whose every
  field holds that text prints `?` for each. On main the `::error::` line is printed.
- "trusts a held pass only as its run's receipt holds it": a held pass whose receipt is failed,
  or created two days ago, runs the full run; one the receipt holds answered today stands. On
  main the forged pass passes.
- "fails a held record that is no JSON with a fixed line, naming nothing of it", and `--full`
  writes over it. On main the canary stops on the `SyntaxError`.
- "fails and records a full run whose move onto the key the doors refuse, by its code": the
  line says `refused (refused)`. On main it holds the doors' message.
- From review: "prints a held time that is no finite number as `?`" and "holds no record from
  the future" fail on this PR's first head; "prints a passing run's engine by its hyphenated
  id" pins `code`'s hyphen and a forged run id's `?`, fresh and held.
