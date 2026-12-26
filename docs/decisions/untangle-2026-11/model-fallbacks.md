# model-fallbacks as built (2026-12-08)

`untangle/model-fallbacks`, part 1 of 2: the expand step. The research
(`free-model-limit.research.md`, the coordinator's, not in the repo) read main 5912884c3
(#5953), stage deploy run 47991718128's `apply` log, OpenRouter's public docs and OpenAPI spec,
and pi 1.6.0's docs; no key, and nothing called on stage or production.

## Why

On stage, 2026-12-08, the canary's full run reached OpenRouter on an `auto`-chosen free model,
`google/gemma-4-26b-a4b-it:free`, first by id because the key's listing scores none. That model
was busy in its vendor's shared upstream pool, so pi's own retries spent themselves and the run
ended `vendor_limit` (429). One busy free model fails a free-model user's run, and the hold
then stops their agent's schedules.

## The design (the research's section 2)

A run `auto` gives a key's model it chose (its agent names none) is also handed, in `auto`'s
order, the rest of that connection's models `auto` may pick there, each priced no higher than
the chosen. Its vendor tries them in order when the chosen one is refused: OpenRouter's
`models` list ("any error can trigger the use of a fallback model, including ...
Rate-limiting"; "To keep a request free, list only `:free` models"). A model the agent names
gets none. One HTTP call, the vendor's own routing, every model call of the turn: no new run
lifecycle, no hold, gateway or ranking change, and no vendor or engine named in code.

Rejected, as the research weighs them: moving the run to the next model and retrying (a new
run lifecycle, and today's next model by id sits in the same upstream pool), and narrowing the
hold to the model (it reads an undocumented `limit_source`, needs a per-model hold table, and
does not make the run succeed).

## Why two parts

The list reaches the engine on the run's start document, which is the runner protocol's. A
recorded protocol is frozen (`state-format.test.ts`), so a new field is protocol 8, and the
protocol rule (`sandbox/runner/state-format.ts`) ships it in two deploys while a run can live
across one: the deploy kit refuses a tree whose runner speaks a protocol the serving sandbox
Worker does not (`deploy/handed.ts`, and CI against the base branch,
`deploy/guards/handed.test.ts`). As `runner-protocol-7.md` split protocol 7's step out, this
part is the expand step, and part 2 lands once its Worker serves the stage.

## As built (part 1)

- **The owner computes the list** (`owner/src/runs.ts` `#pick`, `fallbacksOf`): the chosen
  key model's connection-mates among the place's offered sources (`keysAt`, `auto`'s order,
  `pickable` already applied), each one on which a call costs no more than one reserved for the
  chosen (`owner/src/egress.ts` `heldAtMost`), at most its source's `fallbacks.most`
  (`free-walk-400.md`, which corrected `RUN_FALLBACKS` here). None on a plan,
  and none when the agent names a model. On a key that pays for nothing, `pickable` admits only
  its record's `credit.free` models, so only free models are listed and the call stays free.
  - "Priced no higher" keeps the list from raising a call's hold. The egress door reserves a
    call over the `model` the body names and every model it lists as a fallback, each at the
    dearest rates of every model it is priced by, its input at its own context window and
    each such model's, its output at each one's cap (`#reserve`, `egressPrice`;
    `fallback-reserve.md`, which corrected this line: it said the door reserved the named
    model alone). So each model a fallback is priced by (a router's routes, else itself) must
    cost, by the door's own `egressPrice`, at most one the chosen is priced by, at every
    output the door may hold. A router that may route to a dearer model is never one; a model
    whose price is not known is never one. The owner's own `run_tokens` cap, which counts the
    input held at the longest window held, is the door's at each call: under it the reserve
    holds no fallback wider than the named model, and the gateway sends only those held
    (`token-hold-per-call.md`, review 6278793690 of #6026, which moved it from the pick: a cap
    set while a run lived refused its next call). So the pick fills its `most` slots with the mates
    no wider than the chosen first, then the wider, listed in `auto`'s order (review
    6314494457), and a cap never leaves a call fewer than those. (The review of #5956, thread
    4836894564, added a window bound and `fallback-reserve.md` a cap bound; `free-walk.md`
    replaced both with the holds that may bind: at price zero, with no token cap, they cut a
    free key's walk to the mates no longer in window or cap, about 2 of the 8 it was served.)
  - It is handed whatever the source's vendor takes: the owner reads no record field for it.
    Part 2's records say where each engine and vendor carries it, and a run on an engine or
    vendor that names no place sends none. (Corrected by `free-walk-400.md`: the owner reads
    the record's `fallbacks.most`, the most ids the vendor's list takes, and hands none where
    the source names no list.)
- **The ceiling** `RUN_FALLBACKS` = 7 (`contract/src/limits.ts`, its reason there): each listed
  model is one more vendor attempt, each of which may count toward a free key's daily
  requests (undocumented), and the list rides in every request body. OpenRouter documents no
  cap on `models`. 7 is every other free model the stage key was served on 2026-12-08.
  (Corrected by `free-walk-400.md`: OpenRouter refuses a `models` of more than 3 with a 400,
  stage deploy 48539643867. `RUN_FALLBACKS` stays the sandbox's, gateway's and reserve's
  ceiling; what a vendor takes is its record's `fallbacks.most`, held within it.)
- **It is carried** on `SandboxStart.fallbacks` (`launch.ts`, for a sandbox's and a device's
  start alike). The sandbox Worker refuses a start whose fallbacks are not model ids within the
  ceiling, and writes them into the start document, `[]` when the owner hands none (an owner
  from before this part, during the deploy window). `SandboxStart.fallbacks` and
  `StartDoc.fallbacks` are optional for exactly that window.
- **Protocol 8** (`sandbox/runner/protocol.json`) is protocol 7's record with `start.fallbacks`
  (`array`), pinned in `state-format.test.ts`. The Worker speaks 6, 7 and 8; the runner stays
  on 7 (`runner-speaks.json`), which reads none of the new field. A device's runner reads none
  of it either.
- **The record data is left for part 2.** The smaller choice: nothing reads a source record's
  fallback path or an engine's template value until the runner does, so a schema field here
  would be one no code reads.
- **The gateway already meters and records it**, unchanged: `contract/src/api-rules.ts` lists
  `fallbacks: [["models"]]` for the completions API and `[["models"], ["fallbacks"]]` for the
  Messages API, the gateway prices a call that listed fallbacks by the model that served it
  (`gateway/test/meter.test.ts` "a cheap name that a dearer fallback served is priced as the
  dearer"), and the owner's egress ledger keeps `served` (`owner/test/egress.test.ts`, a
  settle naming `served`).
- **Drift fixed:** `owner/src/auto.ts`'s header said that on a free-only key "the vendor's
  strongest comes first, not the first id". With a listing that scores none (the stage key's),
  the first id comes first; it now says so, and that the run is handed the rest as fallbacks.

## Problems found (untangle step 2)

None in scope beyond the drift above. Two places the build keeps together what changes
together:

- The fallbacks are read from the same offered list `#pick` chose from, in its order, so the
  list and the pick can never disagree on what `auto` may run; `first` now sorts a copy.
- What a call is priced by is one rule (`pricedBy`), which the egress door reserves by;
  `pricedAtMost` reads it beside it, and, since `free-walk.md` (`heldAtMost`), prices by the
  door's own `egressPrice`, so the fallbacks' bound moves with the reservation's.

## Left

- The score source (reading scores from the listing that carries them,
  `free-model-limit.research.md` section 3) is its own PR, research first. With this part the
  order decides which model answers, not whether one does.
- The vendor's free daily cap may count each fallback attempt (undocumented).

## The tests that fail first

- `owner/test/runs.test.ts` "gives an auto run on a key that pays for nothing the rest of the
  free models its vendor serves the key as fallbacks, ...": a free-only fake OpenRouter
  connection with 9 listed, unscored `:free` models hands the first and the next 7 in id order;
  a named model none; a paying key the scored model with only the cheaper ones, never the
  dearer one or the router that may route to it. On main the start carries no `fallbacks`.
- `sandbox/test/sandbox.test.ts` "creates the authority's sandbox ...": an owner's start with
  no fallbacks writes `fallbacks: []`, the document every protocol the Worker speaks reads.
  "runs an API-key run ...": a start's fallbacks are written in order. "refuses a run ...":
  fallbacks that are not model ids within the ceiling are refused. On main none of the three.
- `sources/guards/routers.test.ts` "admit a fallback only where its call costs no more than the
  one reserved for the chosen" (now `owner/test/egress.test.ts`, beside `heldAtMost`): a
  dearer long-context tier, a dearer cache write and cache read, a longer context window, a
  router whose routes hold a dearer model, equal prices, and a model with no known price
  (thread 4836894574). On main `pricedAtMost` does not exist.

## Owed

- [x] untangle/model-fallbacks-2: the runner speaks protocol 8 (`runner-speaks.json`, the Worker
  `[7, 8]`); `SandboxStart.fallbacks` and `StartDoc.fallbacks` required; a source record names
  where its API takes a fallback list (`fallbacks: {path, cite}`, OpenRouter's `["models"]`,
  checked to be among its API rules' `fallbacks`); pi's record writes the list into its
  `models.json` `modelOverrides["{model}"].samplingParams` (a JSON-valued template value, only
  in a `.json` file); the desktop runner's `launchStart` reads a start without `fallbacks` as
  `[]`; the research's runner and sources failing-first tests; the drift of ADR-040 decision 2
  and `place-rule.md:203` (the key-side "next model on the same key"), `vendor-limit-stop.md:28`
  and ADR-034 decision 7. It lands once this part's sandbox Worker serves the stage.
  Done in `model-fallbacks-2.md` (`untangle/model-fallbacks-2`).
  - No cap per API: the cap of 3 OpenRouter documents is its Messages API's own `fallbacks`
    parameter, a list of `{model}` objects that cannot be combined with `models` ("`fallbacks`
    accepts at most 3 entries; longer lists return a 400 error",
    openrouter.ai/docs/guides/routing/model-fallbacks, "Limitations"; `MessagesFallbackParam`
    in openrouter.ai/openapi.json, read 2026-12-08). Its `models`, the list of ids the record
    names, documents none (`ChatModelNames`, and `MessagesRequest.models`, carry no
    `maxItems`), so the list's one bound is `RUN_FALLBACKS`. (Corrected by
    `free-walk-400.md`: the same page says that `fallbacks` list "maps to OpenRouter's
    `models` routing", and the vendor refuses a `models` of more than 3 with a 400, `'models'
    array must have 3 items or fewer`, as stage did on its first 7-long list. The record now
    says so, `fallbacks.most` 3.)
  - A Messages-API run sends no list: pi 1.6.0 merges `samplingParams` into "every request
    body. Applies only to OpenAI-compatible APIs" (pi `docs/models-configuration.md`), and
    pi-ai 1.6.0's OpenRouter catalog has 20 `anthropic-messages` models (Claude's), against
    397 `openai-completions` ones, every `:free` model among them. So a paid Claude model on
    OpenRouter gets none; the free models, the case that failed live, all get theirs.
- [x] untangle/fallback-reserve (pre-existing, the review of #5956): the gateway forwards a
  body's own fallback list (`models`, or the Messages API's `fallbacks`) unchecked, and the
  egress door reserves only the named model, so a sandbox can name dear fallbacks past the
  owner's caps today. Its own PR after this one merges. Done: `fallback-reserve.md`.
- [ ] live: on stage, after part 2, a full run on the free key whose first free model is
  refused is served by a fallback, and its egress settle names `served`, or this line names
  why not.
