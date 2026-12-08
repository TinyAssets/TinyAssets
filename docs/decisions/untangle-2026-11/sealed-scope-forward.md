# sealed-scope-forward as built (2026-12-07)

`untangle/sealed-scope-forward`. Stage deploy run 47862672335 (main 267da4d98, with #5944):
the canary's full run ended `engine_error: 403 egress_endpoint_refused: POST
/api/v1/v1/messages?beta=… is not a call this connection is sealed for (POST
/api/v1/chat/completions; GET /api/v1/models/user /api/v1/benchmarks)`. The research
(`sealed-scope-drift.research.md`, the coordinator's, not in the repo) found one cause behind it:
a connection's sealed copies of its source record are never brought forward.

## The cause

- The sealed list in the refusal is OpenRouter's record as #5365 first wrote it (2026-10-29):
  one API (`openai-completions` at `/api/v1`), three endpoints. #5819 added `GET /api/v1/key`,
  #5837 added `POST /api/v1/messages` and `anthropic-messages` at `/api`. Nothing rewrote the
  blob or the stored scope: a reseal kept the values as sealed, and a read never touched them.
- Its models were records naming no API, which `modelApi` gave the scope's one API, so pi got
  the chat base `/api/v1` for a Claude alias it speaks on Messages: `/api/v1/v1/messages`.
- Its key's credit was never read: the credit read is the current record's `/api/v1/key`, which
  the old blob refuses (`endpoint_refused`), kept as `pays` NULL with no read due. A refused
  call's 402 never came, since the door refused the call first.

## Decided

- **A record update may let an already-connected key reach new paths, methods or APIs at the
  sites it was sealed for, with no reconnect. It never reaches a new site.** The research's
  founder question, taken as an engineering choice (the coordinator's brief): yes. What keeps a
  secret safe is its origin (a key sent to another host is a key leaked), with the auth header
  and the provider. The paths, methods and bases at a sealed origin are the platform's own
  records, changed only by a reviewed PR. `listing-records.md` and `auto-credit.md` had called
  them "the owner's consent" and left the widening to a lane; this is that lane, and those
  files are corrected.
- **The models read brings a connection forward** (research option (c)): it already calls the
  gateway daily per connection with the blob, and its reseal path (the next version, the
  compare-and-swap) is the one refreshes and kid sweeps use.
  - The owner hands `models` the record's sealed values (`sources/src/check.ts`
    `sealedValues`, now the base of `sealedSource`: the upstream and endpoints every connect
    seals, whatever its method, so a record that drops a connect method never breaks the read).
  - The gateway compares them with the blob's (`sameSealing`: APIs and endpoints). Equal: it
    answers as before, no call leaving it. Moved at the same reach (`sameReach`: provider, auth,
    no origin the blob lacks): it checks the key at the record's `verify_url`, reseals at the
    next version, learns the scope, and answers `{models, egress, resealed}`. What the record
    dropped is dropped too: the blob is the record's values, not their union with the old ones.
    Reaching further: `source_reach_changed`, nothing resealed.
  - The gateway brings a blob forward only to values one of its bundled source records seals
    (`recorded`, by `sealedValues`; `invalid_source` otherwise), so the paths and methods a blob
    gains are the platform's reviewed records, never the owner object's word, as its origins
    never were (the review of #5947). The owner hands only a bundled record's values
    (`read.of(bundledSources().get(row.source))`); a declared or custom source has no record,
    is read no models and hands none, so the check refuses no connection's own read. The
    gateway so reads the records, beside the owner and the doors
    (`sources/guards/isolation.test.ts`); it had read none only because nothing asked it to.
  - The owner keeps the blob (by the reseal's compare-and-swap), the scope and the records in
    one unit, or none of them (a lost swap, an unmatched listing or a read past the bound is
    read again in an hour). Its credit read is then due at once, and the lane now reads models
    before credit, so the blob brought forward is the one credit is read with in the same pass.
    - Reversed by `listing-failed-forward.md`: the listing's verdict is no part of that unit.
      The bring-forward is gated on the key check alone; a listing that fails (a 429, a 5xx,
      the owner's own guardrails), lists none of the records or is past the bound kept nothing,
      so the connection's records named no API and no run was placed for an hour or more. Such
      a read now keeps the blob, the scope and the gateway's records of the models the
      connection keeps now, each with its last score, and reads the listing again in an hour.
      A lost swap still keeps none of them, and is a failing read (`swap_lost`).
  - A record reaching further leaves the connection as it was, read again hourly, and its owner
    is told once (`connection_reach_changed`, a state notice) which origins a reconnect adds.
    This is `listing-records.md`'s owed reconnect offer, narrowed to the one case a reconnect
    is still for.
  - At the object's start, each active model connection whose stored scope is not its record's
    sealed values, or whose last read kept nothing, and whose last read ran under another
    owner version, has its models read due at once (`readCodeMoved`, beside `objectStarted`),
    its reads failing or not (corrected by `bring-forward-live.md`: this read "whose last read
    answered and kept them", which skipped a failing connection, the very one a moved record
    may fix; and by `read-code-moved.md`: this read "whose last read did not hand those
    values", which missed a deploy that changed the read's code and moved no record). Records
    and the read's code move only with a deploy, which starts the object under a new version.
    Nothing is sealed, and a record's rename (#5933) needs nothing: the owner keeps the version
    each read ran under (`connection_model_reads.tried`), beside the read, never in the blob.
    An object also starts after each idle eviction, far more often: it runs the version each
    read ran under, so such a start makes no read due, where a read failed or not, and no key
    check is sent per wake (the review of #5947).
- **A built-in source's model record naming no API runs nowhere** (the review of #5947, which
  folded `untangle/stale-records-loud` in). A connection whose bring-forward fails keeps its
  pi-ai 1.4.0 records, and `modelApi`'s one-API fallback sent a Claude alias to the chat base,
  as stage run 47862672335 did. It is decided once, in `owner/src/connections.ts` `#runnable`:
  such a record is no model `usable` gives (a run's model, and `auto`'s ranking) nor `egressOf`
  (the egress door's reserve), so `auto` never ranks a model a run would refuse, and a run
  that names one waits for a model, as one with no connection does. The owner still sees it
  (`list`), and is told why at `modelsFailingS`. `modelApi` keeps its one-API fallback, which
  only a declared list's records now reach; `apis-contract.md`'s open `untangle/apis-readers`
  line still removes it whole, with the old spelling.
- **A models read that keeps failing is told.** Since when a connection's reads have failed
  is kept (`connection_model_reads.failed_since`, owner migration 46, not exported). Once they
  have failed for `modelsFailingS` (6 hours: a provider's outage passes within it, a key that
  stopped working does not) the owner is told once (`connection_models_failing`, a state
  notice), and a read that answers lets it go. A read that reaches further is an answer, told
  by its own notice. A revoke lets go of every state its reads told (`CONNECTION_STATES`, by
  their `stateOf` subject) in its own unit, as it drops the reads.
- **No value is sealed for drift.** The gateway compares values, so the blob gains no record
  id or hash.
- **The listing read takes the blob the read keeps**, which its record's endpoints allow (the
  sources checker holds a listing's URL to them). So its `endpoint_refused` fallback (`reached`)
  could no longer happen and went; a refused listing now fails the read. The credit read keeps
  it: credit can be read on a blob not yet brought forward.
- **Expand order.** The gateway deploys before the owner (`deploy/facts.ts`), so its `models`
  takes no source from the owner's version before (or a rollback to it) and answers as it did.
  No `forward` entry: a resealed blob and a scope in the `apis` spelling are what both
  versions read, and the owner's version before ignores the answer's new fields. A later
  record change seen by one Worker's version and not the other's (a gateway ahead of its
  owners mid-deploy) is refused `invalid_source` until both have it: a failed read, its models
  kept and read again within the hour.
- **The owner's tests connect the platform's own records.** `owner/test/gateway-support.ts`
  had re-exported `ci/fixtures`' ANTHROPIC and OPENAI, hand copies that had drifted from the
  `anthropic` and `openai` records (other endpoints; OPENAI with no `verify_url`) while the
  tests connected them under those records' ids. Each would now be brought forward at its first
  read. They are now the records' `sealedValues`, as `egress.test.ts` already did for its engine
  calls (its own copy of that helper is now the support's). Its admit-order test seals a POST
  that is no model call, which the `anthropic` record does not: it connects that under a source
  id with no record, so no read brings it forward. OpenRouter's 2026-10-29 record, which the
  gateway's and the owner's tests both seal, is kept once (`ci/fixtures` `OPENROUTER_FIRST`).

## The tests that fail first

- `owner/test/connections.test.ts`, "brings a connection sealed under an older record forward
  to it at one read": an OpenRouter connection sealed from the 2026-10-29 record, its records
  naming no API, its first read failed so its credit was read as `none`. One read with today's
  record, through the real gateway and fake upstream: version 2, the scope holds `POST
  /api/v1/messages` and `GET /api/v1/key`, `pays` is read (true), the records name
  `anthropic-messages`, and `egressOpen` of `POST /api/v1/messages?beta=true` is admitted. On
  main the open is refused `egress_endpoint_refused` and the scope is unchanged. Before the read,
  a run pinned to it waits, nothing started; on main it starts. (Corrected by
  `bring-forward-live.md`: this test cancelled that run before the read, so it never checked
  the run is placed after it. It now leaves it waiting, and the read places it.)
- The same file, "never brings a connection forward to a site it was not sealed for": a blob at
  another origin is not resealed, its scope and models stay, and its owner is told once.
- The same file, "is due at once at the object's start when its record's sealed values moved",
  "makes no read due at an object's start that finds the records its last read did", "tells
  its owner once its models reads have failed for modelsFailingS" and "lets go of a
  connection's state notices at its revoke, and of no other's".
- `owner/test/runs.test.ts`, "never ranks for auto a built-in source's model whose record names
  no API": beside a later connection to OpenRouter whose records name theirs, an auto run on
  the 2026-10-29 connection, its bring-forward failing, runs on the later one; alone, it waits,
  nothing started. On main it starts on `/api/v1`.
- `gateway/test/entry.test.ts`, "brings a blob forward to its source record at the same reach"
  and "never brings a blob forward to a site, provider or auth it was not sealed for, nor to
  values no platform record seals".

## Left

- **A new origin waits for its owner.** Its connection keeps its old scope and models and is
  read again hourly, refused each time; a catalog bump does not reach it until a reconnect.
  No record has moved origin (the research's retro-check), and the notice says what to do.
- **A key whose check fails is not brought forward**, and the read fails as any failed read
  does (kept, read again in an hour); after `modelsFailingS` its owner is told, and its records
  naming no API run nowhere meanwhile.

## Corrected here

- `egress-refusal-names.md` Item 3: its "ruled out" is wrong; its two live reads are answered.
- `listing-records.md`: "only a reconnect adds an API", its "Left" items, its owed reconnect offer.
- `openrouter-messages.md`: the stage's owed reconnect, replaced by this bring-forward.
- `auto-credit.md`: the widening reseal it left "for its own lane".

## Corrected by bring-forward-live (2026-12-08)

Two departures from this file's design (`bring-forward-live.md`):
- **Rings in code, not in the schema's triggers.** A bring-forward kept rang no run held for
  a place, so a run that waited for it waited until some other ring. Every unit that changes
  a connection now rings them (`Connections.#changed`, `placeHeldRung`), and a lane's pass
  wakes every lane. A trigger would fire once per `connection_records` row a read keeps.
- **A start makes a failing connection's read due** when its record's sealed values moved
  since its last read (`tried`), corrected in place above.
  - Corrected again by `read-code-moved.md`: `tried` keeps the owner version a read ran
    under, not a digest of the values it handed, and a read that kept nothing is due at a
    start under a new version too, its record moved or not.

## Owed

The old spelling's readers go by `apis-contract.md`'s open `untangle/apis-readers` line. A
blob brought forward here is written in the `apis` spelling, and the gateway's `models` with no
source handed (the owner's version before) goes with those readers.

- [x] live: the next stage deploy's canary full run is placed (it leaves `waiting`), or its
  failed line names the models read's ending (`failure=`), with no reconnect
  (`bring-forward-live.md`).
  - Met by stage deploy 48024760976 (2026-12-08): the full run was placed and answered, with no
    reconnect.
- [ ] live: the next stage canary full run admits its `POST /api/v1/messages?beta=true` call
  (no `egress_endpoint_refused`), and stage's `connection_credit.pays` for the canary owner's
  OpenRouter connection is read (not NULL), with no reconnect.
