# canary-codes-only as built (2026-12-08)

`untangle/canary-codes-only`. Main 5912884c3 (#5953). The stage deploy run 47991718128's
`apply` job printed, in its public log, a full run's error whole: OpenRouter's raw 429 JSON,
from the canary owner's sandbox. The research (`free-model-limit.research.md` §4 and §5, the
coordinator's, not in the repo) read the repo at 5912884c3 and OpenRouter's public docs; no
key and no stage call.

## The rule

- **The canary's public line holds codes and counts only.** Its job log is public, the
  alarm copies its lines into a public issue, and its full-run record carries the line for a
  day. A failed full run's line (`deploy/canary.ts` `failedLine`) prints its receipt's state
  and code, its error's size in bytes (`its error N bytes`, or `its error none`), the move's
  answer, the receipt's times and its owner's state (`stateLine`). It never prints the
  error's text: that is the engine's and its vendor's words, from the untrusted sandbox. A
  vendor's error can carry the request's text (`flagged_input`), the key's account spend, or
  the provider's raw payload, and a compromised sandbox can write workflow-command lines
  (`::add-mask::`, `::error::`) into it. The receipt keeps the error whole, for the owner.
- **The owner's state is appended for every failed run**, not only one never started. It is
  codes and counts already (`bring-forward-live.md`), and it is what the line has instead of
  the error's words.
- **No error text is kept, not even our own.** A lost run's error is a fixed reason
  (`owner/src/runs.ts` `LOST_WHY`), but the deploy kit may not import the owner's code (the
  layer table), and matching the text against a copy would be a copy of a value. The line's
  `unknown (lost)` names the class; the receipt names the rule.
- **`vendor_limit` stays a failure**, as the research's §4 decides: it does not prove the
  answer path, and an exempt vendor outcome would let a broken one pass (Fact 8).
  - Reversed by `canary-vendor-wait.md` for a run whose vendor stated its reset: it waits
    until then, never passes, its line naming the reset and that the answer path is
    unproven. Its key's own limit says nothing of the platform, and recurs on a free key.
    With no reset stated it stays a failure.
  - Reversed in part by `canary-upstream-wait.md` (`vendor-limit-reset.md` part 7, its part
    3): an upstream refusal (`limit=upstream`, the class the gateway reads from the vendor's
    own field) waits, never passes, until the answer path has been unproven a day, counted
    from the first full run since the last pass; past that it fails. `unknown`, or no class,
    stays a failure.

## What else reaches the public log, and why it stays

- **The held record** (`FULL_RUN`) prints the line the canary wrote, so it now holds codes
  and counts as well. A record written by the canary before this change is replaced by the
  deploy's own `--full` run.
  - Reversed by `canary-held-record.md`: the record holds the line's fields, never a line,
    printed as codes, counts and times alone.
- **The move's answer**: its state and place are the doors' codes; its refusal is the doors'
  own message (`probe-keys.ts` `asked`), never the run's, the engine's or the vendor's.
  - Changed by `canary-held-record.md`: its refusal prints its code alone, as the record
    keeps it.
- **`called`'s refusal** (`<tool> answered <status>: <error>`) prints the doors' own
  refusal of a tool call (the converse, the files), not a run's error.
- **H2's probes** print their own scripts' answers, JSON-escaped and cut, run by the probe in
  code mode: no engine or vendor runs. **Mode `logs`** redacts every line by shape, and the
  Workers log fixed text without ids.

## Reversed

- `run-lost-signals.md` "The error is printed as the line always printed it" and
  `egress-refusal-names.md` "the canary prints it whole": marked in place. They disagreed
  with `listing-unscored.md` ("Codes only: the canary's line is a public log") and
  `bring-forward-live.md` ("no id, name, model or key is printed").
- `bring-forward-live.md`: the owner's state for a run that never started is now for every
  failed run, marked in place.

## The test that fails first

- `deploy/guards/canary.test.ts` "prints a failed run's error as its size, never its text":
  a receipt whose error holds OpenRouter's 429 JSON, a URL and two workflow-command lines
  yields `run r1 ended failed (vendor_limit), its error 151 bytes; ...`. On main the line
  holds the JSON, the URL and the `::` lines.

## Left

- `owner/src/connections.ts` `probeState`'s comment still says the state is for a run that
  never started. Other PRs are editing that file; it is a comment, and the contract's
  `ProbeStateAnswer` comment, which the door answers by, is corrected here.
- The research's run codes in the owner's state (for example the egress door's refusal codes
  for the run) are not built: they need the owner's `probeState`, in `connections.ts`.
- The held record is the owner's own file, which the canary owner's agent can write from its
  sandbox. A compromised sandbox could forge a record whose line the canary prints for a day,
  or one that is no JSON, whose parse error prints a piece of it. Holding the held record to
  codes and counts needs its own design (a record of the line's fields, rendered when
  printed), past this PR's research. Built by `canary-held-record.md`.

## Owed

- [x] `untangle/canary-held-record`: the full run's held record cannot carry text into the
  public line: research, then build (the forged record above, and its parse error).
- [x] `untangle/canary-held-record`: `owner/src/connections.ts` `probeState`'s comment names
  every failed run, once no other PR edits the file. Done (untangle/read-code-moved).
- [x] `untangle/canary-run-codes`: the owner's state carries the run's own codes (the egress
  door's refusals for it), as the research's §4 recommends: research, then build. Done
  (`vendor-limit-reset.md`, `untangle/vendor-limit-reset`): the statuses its vendor refused its
  calls with, by count, and its reset.
