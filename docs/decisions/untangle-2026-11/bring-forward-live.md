# bring-forward-live as built (2026-12-08)

`untangle/bring-forward-live`. Stage deploy run 47943254484 (main 4cd8871c8, #5947): the
canary's full run waited `place_waiting` for all of its 10 minutes and was never placed. Its
line said only `ended waiting (place_waiting) ... not started`. The research
(`bring-forward-live.research.md`, the coordinator's, not in the repo) read the repo alone.

## The cause

- **No ring.** A run held for a place (`held = 'place'`) is looked at again only after a ring
  (`runs.ts` `nextWaiting`). The rings were migration 40's triggers, `placeRung`,
  `objectStarted` and a device's arrival. Nothing a models read, a credit read or a reseal
  keeps rang: no trigger is on `connection_records`, `connection_credit`, `connections.version`
  or `connections.egress`. #5947 added a reason to wait (`#runnable`: a built-in source's record
  naming no API runs nowhere) whose cure, a kept bring-forward, rang nothing. Its own test
  cancelled the waiting run before the read, so it never checked the run was placed after.
- **No read at the deploy.** `recordsMoved` skipped every connection whose last read failed
  (`due` within `modelsRetryS`). That is the very connection a moved record may fix. The
  canary's had failed for two weeks, so its first read on the new code came at its hourly retry.
  Corrected by `read-code-moved.md`: the read's code, not only its record, can move at a
  deploy, so a start that read only moved records missed #5953's fix to the listing's parse.
- **No cause named.** The canary's key reads neither the owner's notices nor its connections.

## Decided

- **(a) A change to a connection rings the runs held for a place**, in code:
  `Connections.#changed` (already "bumped by every unit that changes a connection, so `usable`
  re-reads only then") runs `placeHeldRung` in the same unit. That covers records kept, a blob
  brought forward, `pays` changed, a commit, a revoke, a sweep. A trigger would fire once per
  `connection_records` row, about 400 a read. The runs lane is then woken: a lane's pass ends
  by syncing every lane (`Schedule.onJob`), as a door's unit does (`#synced`), since a pass may
  change another lane's rows. It is a no-op write for a job already in place.
  - Migration 40's `runs_rung_by_connection` trigger (a commit's status to `active`) goes in
    migration 47: the commit's own unit rings now, so the connection's ring is in one place.
    `placeHeldRung`'s doc names the rings left in the schema (policy, sign-ins, control).
- **(b) A start makes a read due where a deploy moved the record since the last read**, its
  reads failing or not. `connection_model_reads.tried` (migration 47) keeps the owner version
  (`CF_VERSION_METADATA.id`) each models read ran under, owner-side, never sealed. A start
  (`readCodeMoved`, named `recordsMoved` until `read-code-moved.md`) makes the read due now
  when its last read kept nothing (`failure`) or the stored scope is not the record's sealed
  values, and `tried` is not the serving version. An idle eviction runs the same version and
  sends no key check (the review of #5947). Corrected by `read-code-moved.md`: `tried` kept
  the SHA-256 of the sealed values each read handed (`triedOf`), so a deploy that changed the
  read's code and moved no record read nothing. A migration's first start found `tried` NULL,
  so each connection whose scope is not its record's was read once at this deploy: the
  canary's among them.
- **(d) The canary names the cause.** `connection_model_reads.failure` (migration 47) keeps how
  the last models read ended: a refusal's code (`internal` for a throw that is none; since
  `listing-unscored.md`, named by the call that refused, `models_<code>` or `listing_<code>`),
  `late`, `no_verdict`, `reach_changed`, `no_models`, `unmatched`, `limit` or `swap_lost`; null
  once kept. The operator's `canary.state`, gated as `canary.move` is (`canaryOwner`: the control
  record, read fresh, names the owner a canary owner), reads the owner's reserved door
  `probeState`: its notices' types and, per active connection, whether its scope matches its
  record, its runnable model count, `pays`, the read's `due`, `failed_since` and `failure`
  (`ProbeStateAnswer`). The canary's failed line for a run whose receipt says it never started
  appends it as codes and counts: any value that is no code or number prints `?`, and no id,
  name, model or key is printed. A refused or unanswered read prints that it went unread.
  - Changed by `canary-codes-only.md`: every failed run's line appends it, started or not,
    since it no longer prints the run's error text.
- **A lost reseal swap is a failing read** (the review of #5952): a bring-forward that loses
  its compare-and-swap to a refresh keeps `failed_since`, as a refused read does, so one that
  loses at every read is told after `modelsFailingS` (Fact 8), not only in `canary.state`'s
  `failure=swap_lost`, which no ordinary owner sees. One loss costs nothing: the next kept read
  clears it.
- **The owner tests' `drainDue`** runs the alarm again only for due jobs past the runtime's
  real time: a pass's job set for a clock a test moved (`clockAt`), whose real alarm never
  fires in a test. A job due by the real time is left to its own alarm, so one a pass leaves
  unarmed, or armed late, fails the test (the review of #5952: firing it by hand in every
  test would hide the very fault `onJob`'s `sync()` could bring).

## Also fixed: a malformed control record's read time

This PR's CI met `contract/guards/control.test.ts` "serves a malformed record over the copy,
keeps what it served ..." failing on a `read_at` 1 ms apart. It is a race on main too, not
the date: `readControl` served a malformed record with one `Date.now()` and kept its copy
under another (`keep`), so a read after it, serving the copy, could say a different time. The
copy is now kept under the time served, and the test reads a clock that moves at each reading,
so it fails on the old code every run.

## Left

- (c) keeping a bring-forward whose listing failed waits until (d)'s line names the live
  cause (Fact 14). If it is `upstream_unauthorized`, the key is dead and the fix is the owner's
  reconnect. The live wait is `sealed-scope-forward.md`'s owed line.
  - Done by `listing-failed-forward.md`: the line named `upstream_error`, which the key check
    gives only for a redirect, so the key check passed (`listing-unscored.md`).
- A pass whose `credential()` throws for a missing secret still throws the pass. That is the
  schedule's rule for a bug, and no live path leaves an active connection without its secret.

## The tests that fail first

- `owner/test/connections.test.ts`, "brings a connection sealed under an older record forward
  ...": the run that waited for it is left waiting (held for a place), and one models read,
  with no other door's call, places it; it then makes its own `POST /api/v1/messages` call. On
  main it stays held.
- `owner/test/runs.test.ts`, "places an auto run held on a key that pays for nothing at the
  credit read that says it pays ...": the research's second ring, a `pays` change. On main the
  run stays held.
- `owner/test/connections.test.ts`, "is due at once at the object's start when its record's
  sealed values moved since its last read ...": a connection whose read failed half an hour
  ago under an older record is due at a start, and not at a start after a read under the
  same version. `probeState` names its scope, runnable count and `failure`. On main the due
  stays. Replaced by `read-code-moved.md`'s "is due at once at a start under a new version
  ...".
- `deploy/guards/canary.test.ts`, "names why a full run was never placed ...": the failed
  line carries the state's codes, and `?` for a value that is none.
- `owner/test/connections.test.ts`, "counts a bring-forward that loses its compare-and-swap
  as a failing read ...": a refresh's lease held through each read; `failure=swap_lost` with
  `failed_since` kept, and told once past `modelsFailingS`. Before, `failed_since` cleared.
- `doors/test/operator.test.ts`, "canary.state reads a canary owner's state ...".
