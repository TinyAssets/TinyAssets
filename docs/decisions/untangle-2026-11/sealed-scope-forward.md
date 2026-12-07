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
  - The owner keeps the blob (by the reseal's compare-and-swap), the scope and the records in
    one unit, or none of them (a lost swap, an unmatched listing or a read past the bound is
    read again in an hour). Its credit read is then due at once, and the lane now reads models
    before credit, so the blob brought forward is the one credit is read with in the same pass.
  - A record reaching further leaves the connection as it was, read again hourly, and its owner
    is told once (`connection_reach_changed`, a state notice) which origins a reconnect adds.
    This is `listing-records.md`'s owed reconnect offer, narrowed to the one case a reconnect
    is still for.
  - At the object's start, each active model connection whose stored scope is not its record's
    sealed values has its models read due at once (`recordsMoved`, beside `objectStarted`):
    records move only with a deploy, which starts the object, so no hash or version is sealed
    and a record's rename (#5933) needs nothing.
- **No value is sealed for drift.** The gateway compares values, so the blob gains no record
  id or hash.
- **The listing read takes the blob the read keeps**, which its record's endpoints allow (the
  sources checker holds a listing's URL to them). So its `endpoint_refused` fallback (`reached`)
  could no longer happen and went; a refused listing now fails the read. The credit read keeps
  it: credit can be read on a blob not yet brought forward.
- **Expand order.** The gateway deploys before the owner (`deploy/facts.ts`), so its `models`
  takes no source from the owner's version before (or a rollback to it) and answers as it did.
  No `forward` entry: a resealed blob and a scope in the `apis` spelling are what both
  versions read, and the owner's version before ignores the answer's new fields.
- **The owner's tests connect the platform's own records.** `owner/test/gateway-support.ts`
  had re-exported `ci/fixtures`' ANTHROPIC and OPENAI, hand copies that had drifted from the
  `anthropic` and `openai` records (other endpoints; OPENAI with no `verify_url`) while the
  tests connected them under those records' ids. Each would now be brought forward at its first
  read. They are now the records' `sealedValues`, as `egress.test.ts` already did for its engine
  calls (its own copy of that helper is now the support's). Its admit-order test seals a POST
  that is no model call, which the `anthropic` record does not: it connects that under a source
  id with no record, so no read brings it forward.

## The tests that fail first

- `owner/test/connections.test.ts`, "brings a connection sealed under an older record forward
  to it at one read": an OpenRouter connection sealed from the 2026-10-29 record, its records
  naming no API, its first read failed so its credit was read as `none`. One read with today's
  record, through the real gateway and fake upstream: version 2, the scope holds `POST
  /api/v1/messages` and `GET /api/v1/key`, `pays` is read (true), the records name
  `anthropic-messages`, and `egressOpen` of `POST /api/v1/messages?beta=true` is admitted. On
  main the open is refused `egress_endpoint_refused` and the scope is unchanged.
- The same file, "never brings a connection forward to a site it was not sealed for": a blob at
  another origin is not resealed, its scope and models stay, and its owner is told once.
- The same file, "is due at once at the object's start when its record's sealed values moved".
- `gateway/test/entry.test.ts`, "brings a blob forward to its source record at the same reach"
  and "never brings a blob forward to a site, provider or auth it was not sealed for".

## Left

- **A new origin waits for its owner.** Its connection keeps its old scope and models and is
  read again hourly, refused each time; a catalog bump does not reach it until a reconnect.
  No record has moved origin (the research's retro-check), and the notice says what to do.
- **A key whose check fails is not brought forward**, and the read fails as any failed read
  does (kept, read again in an hour). Telling the owner of reads that keep failing is
  `untangle/stale-records-loud`'s (below).

## Corrected here

- `egress-refusal-names.md` Item 3: its "ruled out" is wrong; its two live reads are answered.
- `listing-records.md`: "only a reconnect adds an API", its "Left" items, its owed reconnect offer.
- `openrouter-messages.md`: the stage's owed reconnect, replaced by this bring-forward.
- `auto-credit.md`: the widening reseal it left "for its own lane".

## Owed

- [ ] untangle/stale-records-loud: drop `modelApi`'s one-API fallback for built-in sources, so
  a record naming no API is refused before a sandbox boots, and tell the owner when a credit or
  models read keeps failing, not only `console.error`.
- [ ] untangle/apis-readers: as `apis-contract.md` owes it. A blob brought forward here is
  written in the `apis` spelling; the gateway's `models` with no source handed (the owner's
  version before) goes with the old readers.
- [ ] live: the next stage canary full run admits its `POST /api/v1/messages?beta=true` call
  (no `egress_endpoint_refused`), and stage's `connection_credit.pays` for the canary owner's
  OpenRouter connection is read (not NULL), with no reconnect.
