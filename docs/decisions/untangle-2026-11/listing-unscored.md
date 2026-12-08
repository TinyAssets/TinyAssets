# listing-unscored as built (2026-12-08)

`untangle/listing-unscored`. Stage, main 65bdba94e (#5952), deploy run 47976513427. The
canary's state line read `connection 1: scope_matches=false runnable=0 pays=null ...
failure=upstream_error`. The research (`models-read-upstream.research.md`, the coordinator's,
not in the repo) read the repo at 65bdba94e and OpenRouter's public OpenAPI spec and docs, and
sent unauthenticated `GET`s; no key and no stage call.

## The cause

- `upstream_error` is no refused key (`upstream_unauthorized`). At the key check it comes only
  from a 1xx/3xx answer, and `/api/v1/models/user` answers directly. The listing is the same
  `GET` with the same key, so it answered 2xx, and its body failed `listedBy`. A failed listing
  read drops the bring-forward with it, so the connection is never brought forward.
- The most likely rule to fail: `listedBy` refused a listing that scored no row (#5828's guard
  against a renamed score path). OpenRouter documents a row's `benchmarks` as "Omitted when no
  benchmark data is available", and `/models/user` is filtered by the key's provider
  preferences, privacy settings and guardrails. A listing that scores no row is the vendor's
  valid answer. The rule was ours. On the public listing, 2026-12-08, 122 of 469 rows had a
  numeric score.
- The code could not say which call failed. `failure` held the gateway's code alone, and
  `upstream_error` meant both a 1xx/3xx status and an answer the parser could not read.

## Decided

- **A listing is rows with ids; a score is optional per row** (`egress-scope.ts` `listedBy`).
  Null stays for no list at `rows`, no row, or a row with no id. The rule names no vendor. A
  renamed score path now reads as nothing scored, and the probe shows it:
  `ProbedConnection.scored`, the count of the connection's kept records with a score, printed
  as `scored=N` on the canary's line (Fact 8). Ranking then falls back to price among the
  unknown, as for a source with no score path.
  - The canary does not fail on `scored=0`: a key the vendor genuinely scores nothing for
    would then fail it. The line prints the count only when a full run failed, as the rest of
    the state.
- **`failure` names the gateway call that refused.** The owner's models read
  (`connections.ts` `#models.call`) gives a refusal of its `models` call as `models_<code>`
  (its one outside call is the key check) and of its `listing` call as `listing_<code>`. Each
  is a `Failed` value the read's `answer` passes through (`refusedAt`), not an error class: the
  refusal guard (`ci/kit/refusals.ts`) refuses a Worker's own error class. Every failed read
  is now logged with its code, `late` too, where before `late` was not.
- **One gateway code for a 2xx answer the gateway cannot read**: `upstream_malformed`, shared
  by the credit and listing reads. It is thrown in one place, `sealedRead`, which now takes
  each read's own parse (`readBy`). Too large, not JSON, and of another shape are all it.
  `upstream_error` keeps meaning a status that is none of the others (1xx, 3xx). The name
  follows `oauth_malformed`, the OAuth endpoint's unreadable answer. Codes only: the canary's
  line is a public log, and `listing_upstream_malformed` fits its code pattern.
- **One fake vendor listing** (`gateway/test/fake-upstream.ts` `modelListing`) answers both
  `models.test/models` and OpenRouter's own `/api/v1/models/user`, by the key sent. Before,
  OpenRouter's answered `sk-good` an empty list and nothing else. `sk-unscored` now lists two
  of OpenRouter's catalog models, one on each of its APIs, with no score, so the owner's
  bring-forward test reads it through the real gateway.
- **A guard holds that every record's sealed values round-trip** through the gateway's
  `source` byte for byte (`sources/guards/sources.test.ts`). The gateway's `recorded` depends
  on it: a record whose values a second pass rewrites would be refused `invalid_source` at
  every bring-forward (the review of #5947, thread 4833350849).
- **Migration 40's rings** (the review of #5952, thread 4835264957): migration 40 dropped
  migration 38's `runs_rung_by_connection` and the control rings and made them again, so
  `schema.ts` migration 47's comment, `runs.ts` `placeHeldRung` and `bring-forward-live.md` now
  name migration 40.

## Reversed

- `free-model-ranking.md` "An answer with rows but not one score is a failed read", and
  `served-models.md`'s two places that said so ("no such key is known"): a row's score is
  optional, as the vendor documents. Each is marked in place.

## Left

- (c), keeping a bring-forward whose listing failed, is its own PR, as the research orders
  it. With this PR the next canary line names whether anything listing-side remains (Fact 14).
  Done by `listing-failed-forward.md`.
- The parser ignores `links.next`. `/models/user` pages only when `offset` or `limit` is sent,
  and we send neither (469 text rows against a page of 500, 2026-12-08). If the vendor ever
  pages by default, the listing is cut silently. A watch, not a bug: no read shows it.
- `free-model-ranking.md:153` and `listing-records.md:170` (a live listing read) stay open:
  no test here reads the vendor. The live line below answers them.

## The tests that fail first

- `gateway/test/forward.test.ts` "reads each model its vendor serves the key ...":
  `sk-unscored` with the scored read answers both models, `score: null`. On main,
  `upstream_error`.
- `gateway/test/forward.test.ts` "answers a refused key, a redirect, and an answer of another
  shape or empty ..." and the credit read's "answers a refused key, an answer of another
  shape and a redirect ...": `upstream_malformed` for the shape, `upstream_error` for the
  redirect. On main, `upstream_error` for both.
- `owner/test/connections.test.ts` "brings a connection sealed under an older record forward
  to it at one read, its vendor's listing scoring none of its models ...": through the real
  gateway and the fake vendor, version 2, the Messages API in the scope, records naming their
  APIs, the waiting run placed, and the probe reads `failure: null`, `scored: 0`. On main,
  version 1 and nothing kept.
- `owner/test/connections.test.ts` "names in its failure the gateway call that refused its
  read ...": a key the vendor refuses (401) at the key check reads
  `models_upstream_unauthorized`; a key whose listing lists nothing reads
  `listing_upstream_malformed`. On main, `upstream_unauthorized` and `upstream_error`.
- `deploy/guards/canary.test.ts` "names why a full run was never placed ...": the line
  carries `scored=0`, and `scored=?` for a value that is no count.
- `sources/guards/sources.test.ts` "seal values the gateway's own rule reads back byte for
  byte ...".

## Owed

- [x] live: the next stage deploy's canary full run is placed and answers, or its failed line
  names the step (`failure=models_<code>` or `listing_<code>`) and `scored=N`.
  - Met by stage deploy 48024760976 (2026-12-08): the full run was placed and answered on pi.

The deploy that shipped #5953 could not meet it: its start made no read due (stage
47988561752, `failure=upstream_error` with no prefix, due in 809 s). It stays open.
`read-code-moved.md`'s deploy is the first that can answer it: its first start reads the
canary's connection.
