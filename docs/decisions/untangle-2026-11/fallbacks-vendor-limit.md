# fallbacks-vendor-limit as built (2026-12-19)

`untangle/fallbacks-vendor-limit`, owed by `limits-guard.md` (Owed) on the founder's answer of
2026-12-19 (comment 7859944169 on #6069): each of the caps no platform fact stood behind is
removed or an owner setting, off by default (Fact 15). This one, `RUN_FALLBACKS` (7), is
removed: what binds is the vendor's own list limit, its source record's `Fallbacks.most`.
Read at main 94b08afa8 (#6069).

## Research, in short

- **Readers of 7.** The gateway refused a call listing more (`forward.ts`, `unmetered`), the
  owner's reserve parse (`owner/src/egress.ts` `reserveRequest`, `invalid`), the reservation's
  held list (`contract/src/gateway.ts` `metering`, `internal`), a start (`contract/src/
  sandbox.ts` `startFallbacks`, at the sandbox Worker and a device) and the record check
  (`sources/src/check.ts`, `most` from 1 to 7). Only the owner's hand held a list to the
  vendor's `most` (`owner/src/runs.ts` `fallbacksOf`); a call naming 4 to OpenRouter was
  reserved and sent, and OpenRouter refused it 400 (`free-walk-400.md`).
- **Others.** OpenRouter's Messages `fallbacks` "accepts at most 3 entries; longer lists return
  a 400 error" and its `models` page states no count
  (https://openrouter.ai/docs/guides/routing/model-fallbacks, read 2026-12-19); Vercel AI
  Gateway's `models` states none
  (https://vercel.com/docs/ai-gateway/models-and-providers/model-fallbacks, read 2026-12-19);
  LiteLLM's router, which makes each hop itself, has `max_fallbacks`, default 5, its
  operator's setting (https://docs.litellm.ai/docs/router/api_reference/configuration, read
  2026-12-19). A pass-through takes the vendor's number and sets none of its own.
- **The start.** Only the runner knows a run's provider (`sandbox/runner/core/engine.ts`
  `keyProvider`), and it bundles the source records at its own version: a sandbox's runner per
  sandbox, a device's per app release. Held there to its bundled `most`, a runner older than
  the owner's records would refuse a list its vendor now takes. The Workers have no such gap:
  each deploys after the ones it binds (`deploy/facts.ts` `WORKERS`), and the owner binds the
  gateway, so the gateway takes a raised `most` before the owner hands it. And a start's count
  bounds no call: the engine writes any body it likes, so the list that binds is each call's.
- Full research: `ta-work/untangle/fallbacks-vendor-limit.research.md` (outside the repo).

## Decisions

- **One rule, one place.** `sources/src/catalog.ts` `fallbacksMost(vendor)`: the record's
  `fallbacks.most`, none where it names no list. The owner's hand (`runs.ts` `fallbacksOf`),
  the reserve and the gateway call it; the rule `?? 0` was written once and would have been
  copied twice.
- **The gateway** refuses a call listing more than its provider's `fallbacksMost`
  (`unmetered`, as one past 7 was: the owner never hands one, and its vendor refuses it whole).
  A provider whose record names no list takes none.
- **The reserve** refuses a call listing more than its connection's source's `fallbacksMost`
  (`egress_unmetered`, the owner's twin of the gateway's code), its receipt kept; the parse
  holds the list's shape alone. The source record it reads is read once, for `pricedBy` too.
- **`metering`** holds the held list's names only: `forward.ts` already holds it to the call's
  own list, which is held to `most`.
- **A start** holds model ids, no count (above), so the owed line's "and the sandbox" is
  corrected there.
- **The record check** takes `most` as a whole number of 1 or more: the vendor's own page,
  which its `said`, `cite` and `read` record, is its only bound; 10 is taken. The widest owner
  record (`sources/guards/sources-attacks.test.ts`) now writes `most` as
  `Number.MAX_SAFE_INTEGER`, 16 characters where 7 was 1: 15 bytes more, measured at 163,054
  for the unsealed fields and 211,115 for the whole record (163,039 and 211,100 before), a
  margin of 1.24 under `SOURCE_RECORD_MAX` as before; `catalog.ts` and its audit row state the
  new sums. Its "one more fallback" case (`most` 8) is now one past a safe integer.
- **The doors' egress tests** reach Groq, whose record names no list, and two listed a
  fallback there (CI on the first push): a Groq call listing one is now a case of "refuses
  what the charge cannot bound" (`unmetered`), the snapshot test keeps its named-model half,
  and the no-hint test lists none (the gateway's test hands a listed one on, on OpenRouter).
  The listed-fallback half was the one end-to-end check that `forward.ts` prices a call by
  the fallbacks its reservation held (`pricing.fallbacks`; `meter.test.ts` passes it by hand),
  review 6421950710: it now lives in `gateway/test/entry.test.ts` "prices an answer by a dated
  snapshot of its model as that model only when its reservation held no fallback, ...", on
  OpenRouter: named alone the snapshot is the named model's, a held fallback leaves it
  `unknown`, and one listed but not held is the named model's again.
- **Gone:** `RUN_FALLBACKS`, its comment's reasons (`limits-guard.md` decision on the five
  caps) and its audit row; the `fallbacks.most` row names the gateway's and the reserve's
  refusals. The `limits` row of `docs/commitments.md` stays owed on the other lines.

## Mutations

Each run once against the named test, then restored with `sed`; each fails it:

- the gateway's bound back to 7 (`forward.ts`): `gateway/test/entry.test.ts` "reserves a call
  for every model it lists as a fallback, ..." (4 to OpenRouter not refused);
- the reserve's bound back to 7 (`owner/src/egress.ts`): `owner/test/egress.test.ts` "refuses
  a call listing more fallbacks than its source's vendor takes, ..." (`expected a refusal`);
- `fallbacksMost`'s none (`?? 0`) made 7: `sources/guards/sources.test.ts` "say where a vendor
  reads a request's fallback models ..." (`expected 7 to be +0`), and the reserve test above;
- the record check's `most` held to 7 again: the sources test above (10 refused);
- a start held to 7 again (`startFallbacks`): `desktop/runner/device.test.ts` "runs no launch
  whose start is not a run's it may run" (16 not taken);
- the owner's hand at 7 in place of `fallbacksMost` (`runs.ts`): `owner/test/runs.test.ts`
  "gives an auto run on a key that pays for nothing the rest of the free models its vendor
  ...";
- the gateway pricing a call as listing no fallback (`forward.ts` `pricing`, `fallbacks:
  false`; review 6421950710): `gateway/test/entry.test.ts` "prices an answer by a dated
  snapshot of its model as that model only when its reservation held no fallback, ..." (a
  held fallback's snapshot settled `succeeded`, not `unknown`); and pricing by those listed in
  place of those held (`fallbacks.length > 0`): the same test (one listed, none held, settled
  `unknown`).

## Owed

- [ ] An owner's own record (provider `custom`, `sources/src/catalog.ts` `ownerRecord`) may
  carry `fallbacks`, `limit_reset` and `limit_class`, but every reader reads the bundled
  catalog (`owner/src/runs.ts` `#pick`, `owner/src/egress.ts` `reserve`, `gateway/src/
  forward.ts`, `sandbox/runner/core/engine.ts` `fallbackBody`), so a custom key is handed and
  sent none and its refusals read no reset: read them from the owner's record once a run on it
  is wired (`untangle/custom-source-run`).
