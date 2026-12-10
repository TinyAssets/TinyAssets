# free-walk as built (2026-12-10)

`untangle/free-walk`: a free run's fallbacks are every free model the hold allows. The
research is `canary-answer.research.md` (the coordinator's, not in the repo), its section 4
item 1, (a1) and (a2) in one PR. It read main 06ae10d66 and pi-ai 1.6.0's OpenRouter catalog
(unpkg); this reads main b3bce9587. Nothing was called on stage, production or a vendor's API.

## Why

Stage's canary full run, on a free-only OpenRouter key, has ended `vendor_limit refused=429x4
limit=upstream` for over a day (deploy 48518282855). `pricedAtMost` kept a fallback only if
its context window and output cap were no larger than the chosen model's. Those bounds exist
so a fallback never raises the hold the egress door reserves (`#reserve`, `egressPrice`), but
at price 0 the hold is 0 whatever the window. They cut the walk of the 12-08 pick
(`google/gemma-4-26b-a4b-it:free`, 262144 window, 32768 cap) to 2 of the free models served,
both gemmas on one provider's pool, for no reason (Fact 15). Every user on a free key got the
same short walk. And `openrouter/free`, the vendor's free router, matched no `credit.free`
pattern (`*:free`), so `auto` never offered it to a free key.

## As built

- **(a1) The bound is the hold** (`owner/src/egress.ts` `pricedAtMost`). Each model a fallback
  is priced by (`pricedBy`) must cost, by the door's own `egressPrice` at the fallback's window,
  at most one the chosen is priced by at the chosen's, at every output the door may hold (up to
  the chosen's cap, which the gateway clamps every call to). Each price is linear in the output
  but where a cap bends it, so it compares at 0, the chosen's cap and the two models' caps. A
  free model holds nothing, so every free mate passes, whatever its window or cap; a priced one
  whose longer window raises the input held is still refused; one whose price is not known is
  never handed. A longer window at a cheaper input, or a larger cap, now passes where it holds
  no more.
- **It moved to the door.** The bound must price as the door prices, and the door prices by
  pi-ai's `calculateCost` (`money.ts` `priced`), which the source records' layer may not import
  (`ci/kit/layers.ts`: the contract, its own files and `node:crypto`). So rather than move the
  price rule to `sources/` or `contract/`, the bound moved to the price rule: `pricedAtMost`
  left `sources/src/routers.ts` for `owner/src/egress.ts`, beside `egressPrice`, its one caller
  (`runs.ts` `#pick`) importing it there. No copy of the rule is left; its test moved with it.
- **(a2) `openrouter/free` is a free model** (`sources/records/openrouter.json` `credit.free`).
  OpenRouter's pages, read 2026-12-10, none dated: the free router "automatically selects a
  free model at random from the available free models on OpenRouter" and "is completely free"
  (`openrouter.ai/docs/guides/routing/routers/free-router`); the free variant page offers it to
  keep a request free, "on its own, which falls back only to other free models"
  (`/docs/guides/routing/model-variants/free`). The record's `routers` entry already cites its
  model page (`openrouter.ai/openrouter/free`: "a router: each request is billed at the price
  of the model it is routed to"); `credit` has one `cite`, the limits page, which names only
  `:free` ids, so the dated pages are cited here. The record test now holds every model a key
  that pays for nothing may be given to a price of nothing, its routes included, so a router
  to priced models (`openrouter/auto`) can never be listed free.

## What `auto` and the walk do with `openrouter/free`

- pi-ai 1.6.0's catalog lists it (window 200000, cap 4096, priced 0), so the listing serves it
  and `pricedBy` prices it by the connection's `*:free` models: it holds nothing.
- On a key that pays for nothing it is unranked and, like every free model, unscored on the
  stage key, so it sorts among them **by id** (`auto.ts`), not last. It is the chosen model
  only where no free model's id sorts before `openrouter/` (or none is scored above it).
- **Within the walk's ceiling, by id.** `RUN_FALLBACKS` (7) stays: it is the sandbox's and the
  gateway's bound too, and widening it is its own deploy-ordered change. With the 8 free
  models served on 12-08 plus the router, 9 are offered and the last by id is not handed. If
  every gemma, `inclusionai`, `liquid` and four `nvidia` ids are served, the router is that
  last one. Ordering routers last would drop it every time, and naming it last as a special
  case is the kind of rule the walk was built without, so it stays in `auto`'s order.
- **On a paying key nothing changes:** it was already pickable there (`pickable` reads
  `credit.free` only when the key pays for nothing). Priced 0 and unscored, it sorts after
  every priced model, and is never held or priced as a paid one.
- Whether OpenRouter takes a router id inside a `models` list is not documented
  (`/docs/guides/routing/model-fallbacks` restricts no id; the auto router's page says only
  "Don't combine `openrouter/auto` with another router model in the same request"). The live
  line below shows it.

## Decided past the research

- **The token hold may grow.** `#reserve` holds a call's input at the longest window it lists,
  and counts it against the run's own `run_tokens` cap. A free mate with a 1M window makes a
  262k model's call hold 1M input tokens there. That is the most the call can really take,
  so it is the honest bound; the cap is the owner's own, off by default (`MODEL_SETTINGS`), and
  still binds. Only the charge is the fallbacks' bound, as the brief names it.
- The bound is checked against one model the chosen is priced by at a time, as before, not
  against the most of them, so it may refuse a fallback the most of a router's routes would
  cover. It never admits one that raises the hold.

## Problems found (untangle step 2)

- **A hidden copy of the price rule:** `routers.ts` `charged` and the window and cap terms
  restated, by hand, what `egressPrice` computes. Fixed: the bound calls `egressPrice`.
- **Drift:** `model-fallbacks.md` and `fallback-reserve.md` stated the window and cap bounds,
  and `model-fallbacks.md` and `router-metering.md` placed or deferred `pricedAtMost` and
  `openrouter/free`. Corrected in place.

## The tests that fail first

- `owner/test/egress.test.ts` "admit a fallback only where its call holds no more than the one
  reserved for the chosen" (moved from `sources/guards/routers.test.ts`): a free chosen model
  with a 262k window admits a free mate of 1M and a larger cap, and refuses a priced one of 1M;
  a longer window at a cheaper input and a larger cap are admitted. On main all three refused.
- `owner/test/runs.test.ts` "gives an auto run on a key that pays for nothing the rest of the
  free models ...": its free models now have the live mixed windows and caps; the free key
  hands all 7 mates, the paying key every free one. On main it hands fewer.
- `owner/test/runs.test.ts` "picks on a key that pays for nothing only a model ...": a free key
  is handed `openrouter/free` as a fallback. `sources/guards/ranking.test.ts` "serves a key
  that pays for nothing ...": `openrouter/free` is pickable on such a key, and every pickable
  model is priced at nothing. On main the key is handed none.

## Owed

- [ ] live: the next stage deploy's full run passes, or its refusals name a longer walk
