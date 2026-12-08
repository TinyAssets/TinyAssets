# run-lost-signals as built (2026-12-07)

`untangle/run-lost-signals`. Stage Actions run 47788031864 (main 7aed3b1d5, `--full`): every
canary check passed but the full run, which ended `run run_b5a5... ended unknown (lost)` with
no text. The research (outside the repo, read at 7aed3b1d5) found `Runs.lost` the one writer
of code `lost`, settling with `error: null`, and the canary's line dropping the move's answer
and the receipt's times. Its most likely cause, about 70% sure: the sandbox took the start,
but no post of the run's runner ever reached the owner (Node's TLS through E2B's proxy, or a
refusal at the doors' events door), so the run lapsed 60 s after its admission. No local test
reaches that hop, so this PR builds no fix for it: it makes the next failure say which rule
fired and when, Fact 8. It also carries #5939's three owed review notes (review 6218687047).

## Decided

- **A lost run says which rule found it (`owner/src/runs.ts` `LOST_WHY`, `Runs.lost`).** The
  run's error is one of four fixed texts, naming no id and no secret: it was cancelled and its
  runner never ended it; no report of its runner's was ever taken in the 60 s after its
  admission; its runner's reports stopped; or its sandbox's lease lapsed while its own
  heartbeat was still fresh (a run that joined a lease near its end). A cancel is named first,
  since a cancelled run's runner is refused by design; then the run's own heartbeat; the lease
  last, as the one rule left when the run's own heartbeat holds. Each text claims only what
  its rule found: the cancel's names no time, since the lease can lapse under a cancelled run
  whose own heartbeat is still fresh (review 6219463861).
- **"Ever heard" is read from the run's grant, with no new column.** A run's grant row is
  written in its admission's unit at the same time as its heartbeat (`beat_at`), and only a
  taken report moves the heartbeat on, so a heartbeat still at the grant's time is a runner
  never heard. A new first-report column would need a migration of `runs` (its change-log
  triggers and the export's column list), so it is not cheap, and the receipt gains no field:
  the wire is unchanged, and the error says whether a report was ever taken.
- **A lost run's error replaces any engine error it held.** The settle's reason is the run's
  error; an engine error that did not end the run is not why it ended. Simplest, and the
  receipt's one error field says one thing.
  - Reversed by `carried-nits-1208b.md` (#5940's review): the reason comes first, then the
    error a batch left, the whole cut to `ERROR_BYTES`, so the one clue to why a runner's
    reports stopped is kept.
- **The canary's failed line is the run's receipt (`deploy/canary.ts` `failedLine`).** On a
  failed full run the canary reads `run_status` with this run's key (the custom profile every
  API key holds; `/api/tools/run_status`), and the line carries the receipt's state, code and
  error, what `canary.move` answered (its state and place, or its refusal), and the receipt's
  times: created as an ISO time, started and settled as seconds after it, or `not started`,
  `not settled`. A receipt that cannot be read says why by a status or a code alone (a
  refusal or an unreachable door is `tool`'s `Failure`, caught; anything else is a bug, and
  throws), or that it answered no `created_at`; the line falls back to what `converse`
  answered, and the run is still recorded and fails (exit 13), so a day's red never reads as
  the last green (review 6219463861). No result is printed, as before. The error is printed as
  the line always printed it: the engine's own error, or now the owner's fixed reason.
  - Reversed by `canary-codes-only.md`: the line is a public log, so it prints the error's
    size alone, whatever it holds. A lost run's line says `unknown (lost)`; which rule found
    it is in the receipt (`LOST_WHY`), which the canary owner reads.
- **`moveProbeRun` answers where the move left the run.** It returned nothing, so the move's
  answer never reached the line. The loop's `moved` flag went with it: the move's answer,
  once made, is the flag.

## #5939's owed notes

- **The platform's key-offer limit holds in the admission's unit (`probeRunMove`).** The door
  read `Runs.keyOffered` in its own unit, and the admission checked only the door and the
  restore hold. Both now run in the admission's unit too, so a run whose wait changed after
  the door's read (the lane's turn writing it `place_waiting` once its agent was pinned to a
  plan) is refused `run_not_movable` there and never started. Its place-rule test holds the
  move's agent read at the files gate while the lane rewrites the run. `moveRun` went: it
  wrapped `Launcher.move` between a starter wait and a receipt read, and a check handed
  through it read to the write-gate guard as a call outside a unit. `Launcher.move` now waits
  for a due starter pass itself, as every read of an agent does, so each move door hands its
  check straight to it, which the guard holds as the admission's unit.
- **`#takeBack`'s lost swap is tested (`starter-renames.test.ts`).** The test's `Starter`
  sees a copy rewritten, or deleted, between the pass's read of it and its remove: the
  rewritten one is named kept beside the file, the other copy in the same pass gone (the mixed
  notice); the deleted one is gone and not named.
- **The canary's fake answers each `converse` from a list (`canary.test.ts`).** The last-wait
  test now waits for room (`tier_sandboxes`) until the last counted wait, which first finds
  the key's offer, so it tests the case its name says.

## Owed

- [ ] live: the next stage `--full` canary run after this deploys names which rule found a
  lost full run, and its times (the deploy kit's canary; Actions logs).
- [ ] Whether a run's lease time should start at its start's answer rather than its
  admission, since a cold start may take several 60 s commands: research first
  (`untangle/run-ttl-start`).
