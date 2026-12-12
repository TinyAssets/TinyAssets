# router-alone as built (2026-12-12)

`fix/router-alone`, owed by `free-walk-400.md`: a source record says which of its routers
stand alone, and the owner's walk of fallbacks never hands one beside another router. It reads
main d622b4713 (#6030). Nothing was called on stage, production or a vendor with a key;
OpenRouter's public docs pages were read on 2026-12-12.

## Research (Fact 14)

- The auto router's page, Limitations: "Don't combine `openrouter/auto` with another router
  model in the same request" (`openrouter.ai/docs/guides/routing/routers/auto-router`). The
  line names `openrouter/auto` alone. The same page says of Auto Beta, `openrouter/auto-beta`:
  "Everything on this page applies to it too". It says no such thing of Auto Code,
  `openrouter/auto-code`, which it names only as a family member on the same engine.
- The other routers' pages state no such limit: the free router's
  (`/docs/guides/routing/routers/free-router`), the Pareto router's (`.../pareto-router`),
  Auto Code's (`.../auto-code`, which says it "runs on the same routing engine as the Auto
  Router" and shares its model lists, not its limits) and Fusion's (`.../fusion-router`).
  The free router is
  documented inside `models` beside `:free` models (the playground cookbook, read for
  `free-walk-400.md`). The model-fallbacks guide restricts no id
  (`/docs/guides/routing/model-fallbacks`); the routers index
  (`/docs/guides/routing/routers`) lists `openrouter/auto`, `openrouter/auto-code`,
  `openrouter/free`, `openrouter/pareto-code`, `openrouter/fusion`, `nvidia/switchyard` and
  `typesafe/jev-router`, and says nothing of combining them.
- The rule is the vendor's, per router, so it is record data (Direction 2): a router entry's
  `alone`, beside its page (`cite`). A request is `model` plus `models` (`engine.ts`
  `fallbackBody`), so the run's own model counts.
- The walk reached it: routers are unscored and listed at zero, so they sort after every priced
  model; the auto router is held at most only the dearest model it may route to. A run on a
  paying key's dearest model, with at most 2 cheaper priced ones, walked to `openrouter/auto`
  and then `openrouter/free` (and `openrouter/pareto-code`); a run on `openrouter/auto` itself
  walked to `openrouter/free`.

## As built

- **`Router.alone`** (`sources/src/schema.ts`), required, true or false (`check.ts`
  `routersSpec`): whether a request naming one of its models names no other router model, of
  any entry. The record says only what each router's page says: OpenRouter's Auto entry
  (`auto`, `openrouter/auto`, `openrouter/auto-beta`) is `true`, citing the auto router page;
  Auto Code is its own entry, `false`, citing its own page; free and Pareto are `false`. Auto
  Code still never shares a request with `openrouter/auto`, which stands alone.
- **One rule** (`sources/src/routers.ts` `joins`): a model may join a request unless it and a
  model there are both routers the record names and either stands alone. `owner/src/runs.ts`
  `fallbacksOf` asks it of each fallback against the run's model and those already handed, and
  skips one that may not join, so the walk still fills to `most`.
- Routers the record does not name (`openrouter/fusion`, `typesafe/jev-router`) have no known
  price (`router-metering.md`), so `heldAtMost` never puts them in a walk, either side.

## Problems found (untangle step 2)

- **A vendor rule the records did not say:** fixed, `alone`, beside the router's page.
- Nothing else in scope: `pricedBy` and `joins` read the same entry, one `routerOf` match each.

## The tests that fail first

Each mutation was run once against its test and restored.

- `sources/guards/routers.test.ts` "say which stand alone ...": OpenRouter's Auto entry alone,
  Auto Code, free and Pareto not; `joins` refuses Auto beside free, Pareto or Auto Code, and
  Auto Beta beside free, and allows free beside Pareto or Auto Code. "are checked whole ..." refuses `alone` missing or `"true"`. On main
  they fail (no `alone`, no `joins`). Mutations, each failing: `joins` reading only the
  joining router's `alone`; the record's `true` made `false`; Auto Code's `false` made `true`;
  the check's boolean test removed.
- `owner/test/runs.test.ts` "never hands a run a router ... stands alone ...": the dearest
  model's run is handed `[cheap, openrouter/auto, a :free]`, and `openrouter/auto`'s own run
  `[dear, cheap, a :free]`. On main it fails (`openrouter/free` handed). Mutations, each
  failing: the run's own model left out of the request; `joins` removed from the walk.

## Owed

Nothing owed. No live listing reaches the case (`free-walk-400.md`), so the owner's test
is its check.
