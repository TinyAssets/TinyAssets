# canary-move-limits as built (2026-12-07)

`untangle/canary-move-limits`. The review notes on #5938 (`canary-key-choice.md`, review
6218219804) and #5936 (`old-names.md`, review 6216949146), and the deploy kit's canary
reading a held red full run.

## Decided

- **The door holds the platform's limit (`Runs.keyOffered`).** `probeRunMove` checked only
  `Runs.movable`, which is any waiting run with a code. So a canary owner's run waiting
  for room (`tier_sandboxes`), for a preference (`preference_unmet`), or for a plan it is
  pinned to (`place_waiting`) would have been moved onto the key. `keyOffered` is
  `movable` plus `code === KEY_OFFERED`, refused `run_not_movable` otherwise. It is a
  method beside `movable`, not a flag on it, because only the platform's door has that
  limit, and the owner's own move (`runMove`) does not.
- **The move's wait is not counted (`canary.ts` `fullRun`).** The `converse` that found
  the offer answered from before the move. If it was the last of `FULL_RUN_WAITS`, the
  line recorded that stale `waiting (key_offered)`. The loop now gives that wait back
  after a move it made, so the run is always asked again after its move. That adds one
  wait at most, 30 s inside the canary job's 20 minutes.
- **Every kit canary runs the full run (`deploy.ts` `canary`, `--full`).** Without it, a
  deploy after a failed day read the held red record ("runs again a day after it") and
  failed without trying the new code. The coordinator asked for the doors' side only and
  a check of the no-side call. That call (`dark`, `rollback`, `retire`) holds whichever
  side serves `/mcp`. Before `routes` that is the old stack, whose keyed checks wait, so
  `--full` does nothing there. After the cutover it is the doors, and a rollback or a
  retire would read the same held red. So every call passes it. The apply job took 12.5
  of its 30 minutes on the 2026-12-07 stage run (47770239837), with a full ten-minute
  full run in it, so the budget holds.
- **A kept copy is told (`starter.ts` `#takeBack`).** `#takeBack` answered a boolean, so
  an installed proposal whose `.ta-new` copy the owner had changed looked the same as
  one with no copy, and nothing was said. It now answers what became of the copy:
  `taken`, `kept` or `gone`. A kept one is named in `starter_applied` ("your changed copy
  is kept beside it as .ta-new"). A copy the owner deleted is still installed silently,
  like any update that does not widen. A lost swap reads the copy again instead of
  calling it kept, so the notice never says kept for a copy that is gone.
- `launch.ts` picks only `Starter.seeded`. The seeded door's comment in `owner-do.ts`
  now says what `seeded` waits for: any due pass, a new owner's seed or a deploy's update.

## Owed

Nothing owed. The live check of the full run is `canary-key-choice.md`'s.
