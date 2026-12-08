# read-code-moved as built (2026-12-08)

`untangle/read-code-moved`. Stage deploy run 47988561752 ran main with #5953
(`listing-unscored.md`). The canary's full run still waited `place_waiting`, and its line read
`connection 1: scope_matches=false runnable=0 scored=0 pays=null due=+809s
failed_since=-19949s failure=upstream_error`. The research (`read-code-moved.research.md`, the
coordinator's, not in the repo) read the repo at 5912884c3 and Cloudflare's public docs; no
stage, vendor or workflow call.

## The cause

- `failure=upstream_error` has no `models_` or `listing_` prefix, so no read ran under #5953's
  code. At the object's start, `recordsMoved` made a read due only where the record's sealed
  values moved since the last read (`tried`, their digest). #5953 moved no record, so the
  read waited for its hourly retry, `due=+809s`, past the canary's 600 s window
  (`FULL_RUN_WAITS`).
- `tried` keyed on the wrong input. A read's verdict is also decided by the read code, in the
  owner and in the gateway (which bundles the contract and the records), and a deploy can
  change it without moving any record: #5953 changed `listedBy` and `sealedRead` alone. A
  record's unsealed parts (its `listing` paths, its `verify_url`) were never in the digest
  either.

## Decided

- **`tried` keeps the owner's version id** (`CF_VERSION_METADATA.id`, Cloudflare's
  `version_metadata` binding), the version each models read ran under, not a digest of the
  values it handed. `Connections` takes the id at construction; `triedOf` goes. The column
  keeps its name and type. Cloudflare mints the id per version, so no constant is bumped by
  hand, and no vendor is named.
- **At the object's start, a connection's models read is due now where its last read kept
  nothing (`failure IS NOT NULL`) or its scope is not its record's, and that read ran under
  another version** (`readCodeMoved`, named `recordsMoved` before: records are one part of the
  read's code it now stands for). A new owner version is a reset (the object "will only be
  reset when it is assigned a different version"), so each deploy reads each failing or moved
  connection once; an idle eviction runs the same version and sends nothing, as before (the
  review of #5947). A connection whose read was kept waits for its daily recheck: a catalog
  bump's day-long reach is the documented design (`modelsRecheckS`).
- **The one link the code cannot show:** the gateway's version changes only with the owner's.
  The kit uploads every Worker on every run, in bind order, the gateway before the owner
  (`deploy/deploy.ts` `workers`, `deploy/facts.ts` `WORKERS`), and its rollback takes them back
  in reverse (`rollbackAsk`). `readCodeMoved`'s doc and `workers`' doc both say so. The one path
  outside it, a hand rollback of the gateway alone from the dashboard, costs today's hourly
  retry: bounded and recoverable.
- **The owner binds `version_metadata`**, held by its `CONFIG` (`keys` and `exact`), as the
  doors' is. `env.ts` is generated, and the memory leg (`owner/memory/leg.mjs`) binds a version
  by hand, as the gateway's leg binds the doors'.
- **The probe says whether the last read is this code's**: `ProbedConnection.tried_now`, null
  before any read, and the canary's line prints `tried_now=true|false` (`flag`: a boolean,
  never the id, which as a slug would pass `code`: the line is public). A stale `failure`
  from the code before is visible, where #5953's deploy had to be read from a missing prefix.
- **No migration and no `forward` entry.** Rows from before hold a digest, never a version id,
  so the first start of this code reads every failing or moved connection once, the canary's
  among them. A rollback to the code before compares its digest to an id and reads moved
  connections once.
- Extra vendor calls are bounded by version changes, not wakes: at most one read per failing or
  moved connection per owner version, at `readsPerPass` a pass, the same as one hourly retry.

## Rejected

- The gateway's version carried back with each answer: the owner cannot tell at its start
  whether the gateway moved without one `GATEWAY` call at every wake, and it covers only the
  hand rollback above.
- Every failing connection due at every start: a key check and a listing per failing
  connection per wake (every 10 s hibernation or 70-140 s eviction). Bounded, it needs a stored
  marker, which is this design.
- A hand-bumped read-code constant (a hidden link nothing enforces), a build-time digest of the
  read modules (misses pi-ai, records and contract unless it hashes the bundle, which is the
  version id), and reading every active connection at each version (about two vendor calls per
  kept connection per deploy for nothing).

## Left

- **The credit read waits the same hour** after a deploy that fixes its code: a failing credit
  read is retried after `creditRecheckS` and keeps no `failure`, so a start has nothing to
  read. No live line shows it failing (stage's `pays=null` is a blob not brought forward,
  which a kept bring-forward makes due at once). Generalizing would put a `failure` and `tried`
  on `connection_credit` and move the start rule into `LaneRead`, for no evidence.

## The tests that fail first

- `owner/test/connections.test.ts` "is due at once at a start under a new version where its
  last read kept nothing or its record moved, and not at a start under the version its last
  read ran": each read's `tried` set to the digest the code before kept and its due half an
  hour out, stage's state at #5953's deploy, then a start. Before it the probe reads
  `tried_now: false`. A connection sealed under the older record, its key refused
  (`models_upstream_unauthorized`), and one under today's record whose listing lists nothing
  (`listing_upstream_malformed`) are read at once under this version (`tried_now: true`), and
  so is one sealed under the older record whose last read kept its models (`failure` null),
  which the moved record alone makes due (the review of #5960); one whose read was kept and
  whose record did not move keeps its due. On main the first two wait for their retry, and the
  test times out waiting for their reads. After those reads and a second start, every due is
  unchanged.
- `deploy/guards/canary.test.ts` "names why a full run was never placed ...": the line carries
  `tried_now=false`, and `?` for a value that is no boolean, a letter-first version id among
  them (`flag`, the review of #5960: `code` would print such a slug).

## Corrected here

- `#5954`'s review notes, carried here: the `connection_listing_unmatched` notice says the
  connection "keeps the models it had", true on a carried bring-forward too; the
  past-`maxModelsKept` test names the cases its "one model short of room" stands for.
- `canary-codes-only.md`'s owed line: `probeState`'s comment names every failed run, ticked.

- `bring-forward-live.md` (b) and its failing test, `sealed-scope-forward.md`'s start rule and
  its "Corrected by bring-forward-live": the version, not the digest, and a read that kept
  nothing.
- `listing-unscored.md`'s live line could not be met by #5953's deploy, whose start read
  nothing. It stays open; this fix's deploy is the first that can answer it.

## Owed

- [x] live: the deploy that ships this fix reads the canary owner's connection at its first
  start (the canary's line reads `tried_now=true`), and its full run then answers, or its
  failed line names the read's ending under this code (`failure=models_<code>` or
  `listing_<code>`).
  - Closed as worded, unmet: deploy 48030586842 shipped this fix, but the connection was
    healthy (`failure=null`) and its scope unmoved, so no read was due and `tried_now=false`
    was correct. The two lines below replace it.
  - Deploy 48024760976 (main e56405705) did not ship this fix: #5960 (4c2354402) is not in
    e56405705's history (`git merge-base --is-ancestor 4c2354402 e56405705` is false).
- [x] live: the deploy that ships this fix does not re-read a healthy connection whose scope
  is unmoved (the canary's line reads `tried_now=false` with `failure=null`).
  - Met by stage deploy 48030586842 (2026-12-08, main 014f40305): `failure=null
    tried_now=false`, and its scope unmoved, `scope_matches=true`, on the same line.
- [ ] live: a deploy that starts after a failed read, or after the record's scope moved, reads
  the canary owner's connection at its first start (`tried_now=true`), and its full run then
  answers, or its failed line names the read's ending under this code (`failure=models_<code>`
  or `listing_<code>`).
  - Meanwhile `owner/test/connections.test.ts` "is due at once at a start under a new version
    where its last read kept nothing or its record moved, and not at a start under the version
    its last read ran" holds the rule.
