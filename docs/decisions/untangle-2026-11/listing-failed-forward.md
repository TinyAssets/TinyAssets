# listing-failed-forward as built (2026-12-08)

`untangle/listing-failed-forward`, fix (c) of `bring-forward-live.md`, on #5953
(`listing-unscored.md`). The research (`bring-forward-live.research.md` section 5 (c) and
`models-read-upstream.research.md` section 4 (3), the coordinator's, not in the repo) read the
repo alone; nothing live, no vendor or stage call.

## The cause

- A bring-forward is gated on the key check: the gateway's `models` checks the key at the
  record's `verify_url` before it reseals. The listing comes after, and its verdict can fail
  for reasons outside the platform: a 429, a 5xx, an answer the gateway cannot read, or the
  owner's own guardrails emptying `/models/user`.
- The owner's models read kept the blob, the scope and the records in one unit, or none of
  them (`sealed-scope-forward.md`). So a listing that failed, listed none of the records
  (`unmatched`) or was past `maxModelsKept` (`limit`) threw the reseal away with it: the
  connection stayed on its old sealed scope, its records named no API (`#runnable` gives
  none), and no run was placed for an hour or more, at every failed listing.

## Decided

- **Blob, scope and records move together; the listing's verdict is no part of that unit.**
  Records naming the new API need the scope that holds it, and the scope needs the resealed
  blob, so those three still move in one unit, by the reseal's compare-and-swap. Where the
  gateway's `models` brought the blob forward but the listing gave no verdict to keep (its
  call refused, `unmatched`, or `limit`), the read keeps the blob, the scope and the gateway's
  records of the models the connection keeps now, each with the score its last listing gave
  it (`connections.ts` `#carried`). Each now names its API; a model the connection did not
  keep is not added, since only a listing says the vendor serves it.
  - The credit read is due now, as for any blob brought forward (`#forward`, the one keep of
    both paths).
  - The models read stays due in `modelsRetryS` with `failure` set as before
    (`listing_<code>`, `unmatched`, `limit`), so the listing is read again and told as today.
  - The kept records ring the runs held for a place (`#keep`, `Connections.#changed`,
    #5952's `placeHeldRung`), so a run that waited for the bring-forward is placed.
  - Nothing is kept where none of the models it keeps is among the gateway's records, or they
    are past `maxModelsKept` with its other connections': a read never leaves a connection
    with no model (Fact 8), nor past the limit.
  - A carry that loses its compare-and-swap to a refresh keeps nothing and is a failing read,
    `swap_lost`, as a bring-forward that keeps its listing's verdict is (the review of #5954):
    `failed_since` holds, so one that loses at every hourly carry is told after
    `modelsFailingS`, not only seen as `scope_matches=false` in the probe.
  - Before #5947 a listing the blob could not reach meant "every model it reaches"
    (`reached`); carrying the last verdict forward is narrower than that precedent.
- **A failure at the key check keeps nothing**, as before: `models_<code>` has no gateway
  answer to keep.
- **A listing that scores none of its models, on a record that names a score path, is
  logged** (the review of #5953, thread 4835940923): codes and counts only (Fact 8). The
  canary's `scored=N` shows only on a failed full run or through `canary.state`, so a renamed
  score path would otherwise rank by price in silence while the canary passes.

## Reversed

- `sealed-scope-forward.md` "the blob, the scope and the records in one unit, or none of
  them": the listing's verdict is no longer part of that unit. Marked in place.

## Left

- A read past `readMs` (`late`) keeps nothing, its `models` answer included: the read is one
  bounded call, and the research ruled timeouts out as the live cause. Splitting its bound
  is a design of its own, made only if a live line shows `late`.

## The tests that fail first

- `owner/test/connections.test.ts` "keeps a bring-forward whose listing gave no verdict ...":
  the #5947 bring-forward with the listing refused `upstream_error`, and with one that lists
  none of its models. Version 2, the Messages API in the scope, the two records it kept naming
  their APIs with their last scores and none of the gateway's others added, its credit read,
  the waiting run placed, and `failure` `listing_upstream_error` or `unmatched`. On main,
  nothing is kept, so no credit read is made due, and the run waits.
- The same file, "keeps a bring-forward whose listing is past maxModelsKept ..." (`large`): the
  owner's other connections leave room for the two models it keeps and not the listing's, so
  it is brought forward with `failure` `limit`; one model short of room, nothing is kept.
- The same file, "counts a carried bring-forward that loses its compare-and-swap as a failing
  read ...": a refresh's lease held, with a refused listing and an unmatched one: version 1,
  its scope and records as they were, the run still waiting, `failure` `swap_lost` and
  `failed_since` set. On main, `failure` is the listing's own and, unmatched, `failed_since`
  is null.
- The same file, "names in its failure the gateway call that refused its read ...": the key
  the vendor refuses at the key check (`models_upstream_unauthorized`) keeps nothing and
  stays at version 1; the one whose listing lists nothing (`listing_upstream_malformed`) is
  brought forward (version 2). On main, both stay at version 1.
- The same file, "brings a connection sealed under an older record forward ... scoring none
  of its models ...": its read is logged as scoring none of its 2 models.

## Owed

- [x] (c) keep a bring-forward whose listing failed (`bring-forward-live.md`), by
  untangle/listing-failed-forward. Done by the tests above.
