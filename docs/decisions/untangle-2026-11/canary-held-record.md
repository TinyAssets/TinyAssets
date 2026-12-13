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

This PR closes 1 and 3. Case 2 stays as it is on main (below).

## The rule

- **The record holds the line's fields, never a line.** `FullRun` keeps the run's id, engine,
  state, code and its error's size (`fieldsOf`); the move's answer as codes (its state and
  place, or the doors' refusal's code, or no answer); the receipt's times, or why it went
  unread as a status or a code; and the owner's state as `stateLine` reads it, nothing else of
  the answer (`stateOf`, so a connection's display name is not kept). `lineOf` prints a fresh
  run and a held one alike, every field through `code`, `count`, `since` or `instant`: `?` for
  anything that is not a code, a number or a time. Nothing from the file can carry a newline,
  `::` or free text into the line. One printer, so the held line is the fresh line.
  - Changed by `canary-full-run.md`: the record also keeps the receipt's model `requests`,
    `tokens` and its `result`'s size, what the run's calls left (`calls`) and what its cancel
    answered (`cancel`), each as codes, statuses and counts.
- **A record of the wrong shape fails as code 13 with a fixed line**: `heldOf` holds the text
  to JSON, `at` a time, `passed` a boolean, `run` an object, and `move`, `receipt` and `owner`
  each an object or null. Its line names the file's path and that `--full` writes a new one,
  nothing of the file. `--full` reads no held record, so the deploy's full run replaces a bad
  one. A record of the shape before this change is one: it is red as code 13 until the next
  deploy's `--full`, or the canary dispatched with `full`, writes a new one. No reader of the
  old shape is kept, which would be a shim for one record.
  - Changed by `canary-vendor-wait.md`: `--full` reads it, holds only a wait for its vendor's
    stated reset, and runs over anything else, a bad record too.
  - Changed by `canary-full-run.md`: `heldOf` also holds `calls` and `cancel` each an object or
    null, so a record without them is of the wrong shape.
- **A record is held only within the day after its `at`, never before it** (`0 <= now - at`):
  a record from the future is not held, and the full run runs and writes over it. So no record
  of the right shape holds the canary past a day.
- **Every time printed is a whole number of seconds or `?`**: `since` and the receipt's
  offsets print a difference only when it rounds to a safe integer (`seconds`), as `count`
  takes safe integers, so JSON's `1e999` (`Infinity`) and `1e300` print `?`, never an exponent.
- **The move's refusal prints its code**, `refused (<code>)`, and a move that got no answer
  prints `unanswered`. `probe-keys.ts` throws `Refused`, with its code, for a refusal: the line
  reads the code from the answer, never from the message.
- **`code` takes a hyphen**: an engine is a CLI source record's id (`claude-code`), and a
  hyphen cannot make `::` or a line break.
  - Changed by `canary-held-pass.md`: an engine prints through the contract's `SOURCE_ID`,
    so `code` takes no hyphen again.

## Case 2 stays as on main

- Closed by `canary-held-pass.md`: the record moved to the control namespace, which the
  canary owner's agents cannot write, so no read of the run is needed.

A held pass of the right shape within the day counts, as on main: a forged `passed: true`
still makes the full run pass for that day, though its line now prints only the guarded
fields. Checking a held pass against the platform's own record of the run needs a read this
PR cannot make. A run's receipt (`run_status`) answers only the API key that started the run
(`owner/src/runs.ts` `receipt`), and the canary mints a new key each run, so its read would
never find the held run and the full run would run on every canary. The other read, through
the operator channel beside `canary.state`, takes args that op does not (its args are exact,
`OPERATOR_OPS`), and the doors and owner Workers before it refuse them: a `forward` entry and a
reader-first split. That is past this PR's research (Fact 14), so it is owed below.

## Reversed

- `canary-codes-only.md` "The held record ... prints the line the canary wrote" and "its
  refusal is the doors' own message": marked in place.

## The tests that fail first

`deploy/guards/canary.test.ts`, each failing on main:

- "prints a held record's fields as codes, counts and times alone, never its text": the
  forged record of case 1 fails with the fixed line, and a record of the new shape whose every
  field holds that text prints `?` for each. On main the `::error::` line is printed.
- "fails a held record that is no JSON with a fixed line, naming nothing of it", and `--full`
  writes over it. On main the canary stops on the `SyntaxError`.
- "fails and records a full run whose move onto the key the doors refuse, by its code": the
  line says `refused (refused)`. On main it holds the doors' message.
- "prints a held time that is no whole number of seconds as `?`, never an exponent" and
  "holds no record from the future": from review, each failing on this PR's first head.
- "prints a passing run's engine by its hyphenated id" pins `code`'s hyphen and a forged run
  id's `?`, fresh and held; "carries a held pass of the right shape" prints a held pass from
  its fields alone. The fake's `run_status` answers only the key that started the run, as the
  owner does.

## Owed

- [x] `untangle/canary-held-pass`: a forged held pass (case 2) cannot make the full run pass:
  research how the canary reads the held run as the platform (an operator read beside
  `canary.state`, its `forward` entry and a reader-first split), then build.
