# model-fallbacks-2 as built (2026-12-08)

`untangle/model-fallbacks-2`, part 2 of 2 of `model-fallbacks.md`: the contract step. Part 1
(#5956) made the owner hand an `auto` run its fallback list on the start document (protocol 8)
while the runner stayed on 7. This part makes the runner speak 8 and the records write the list
where each engine and vendor carries it. The research is the coordinator's
`free-model-limit.research.md` section 2, not in the repo.

## As built

- **Protocol 8 spoken.** `runner-speaks.json` is 8 and the Worker's `speaks.json` `[7, 8]`.
  `SandboxStart.fallbacks` and `StartDoc.fallbacks` are required.
- **One check of a start's fallbacks** (`contract/src/sandbox.ts` `startFallbacks`, beside
  `SandboxStart`): at most `RUN_FALLBACKS` model ids. The sandbox Worker refuses a start
  without them (every owner since #5956 hands them). The desktop runner's `launchStart` reads a
  start without them as `[]`, an owner from before #5956, and holds a present list to the same
  rule. The Worker's own copy is gone.
- **A source record names where its vendor reads the list** (`schema.ts` `Fallbacks`,
  `fallbacks: {path, cite}`): a body field that every API the source speaks lists fallbacks in
  (`api-rules.ts` `fallbacks`), so whichever API the run's model speaks, the gateway meters the
  call by the model that served it. OpenRouter's is `["models"]`, citing its model-fallbacks
  guide. The records of one provider name one place (`checkedTogether`), since a run knows its
  key's provider, from its environment, and not its source (`catalog.ts` `providerVendor`,
  once `providerFallbacks`).
- **An engine record writes it where its engine adds body fields.** `{fallbacks}` is a JSON
  value, a whole string value of a `.json` file the record writes and nowhere else (the record
  check). The runner fills it with the body its key's vendor reads the list in
  (`engine.ts` `fill`, `fallbackBody`): `{"models": [...]}` on OpenRouter, `{}` for a run
  given none or on a vendor that names no place. pi's `models.json` carries it as
  `modelOverrides["{model}"].samplingParams` ("Fields merged into every request body. Applies
  only to OpenAI-compatible APIs"; "Unknown IDs are ignored": pi 1.6.0
  `docs/models-configuration.md`). An engine whose record writes no `{fallbacks}` sends none.
- **No cap per API, and no clamp in the runner.** The list's one bound is `RUN_FALLBACKS`, held
  by `startFallbacks` at both places a run starts. OpenRouter's documented cap of 3 is its
  Messages API's own `fallbacks` parameter (`{model}` objects), not `models`
  (`model-fallbacks.md`, its ticked line). (Corrected by `free-walk-400.md`: `models` takes 3
  too, and the record says so, `fallbacks.most`, which the owner hands; still no clamp in the
  runner.)
- **The template build and pin follow, not here.** The sandbox runs the runner its pinned
  template carries, so this runner reaches a sandbox only through a template build
  (`sandbox-template.yml mode=build`) and then a pin PR (`template-pin.md`). Neither is
  dispatched by this PR.

## Problems found (untangle step 2)

- `sandbox/src/control.ts` held the fallbacks rule, and a device's start had none: two places a
  run starts, one rule. Now one copy in `contract/src/sandbox.ts`, imported by both.
- `check.ts` read a settings template's path in one place inline; the `{fallbacks}` rule needs
  the same reading, so it is one function (`settingsPath`).
- `sources/src/routers.ts` `pricedAtMost` and `model-fallbacks.md` said a model whose context
  window is not known is never admitted. No `ModelRecord` can lack one
  (`contract/src/model-record.ts`, `contextWindow` required and checked), so the sentence is
  gone from both (the review of #5956).
- Drift the research names for this part, fixed in place: ADR-034 decision 7 (the vendor-limit
  stop covers key runs too, as the code does), ADR-040 decision 2 and `place-rule.md` (the
  key-side "next model on the same key" is the vendor's fallback list), and
  `vendor-limit-stop.md` decision 3 (a key's refusal can be one model's).

## Left

- A Messages-API run sends no list: pi drops `samplingParams` on it, by its own documented
  behaviour. Only Claude's models speak it on OpenRouter (pi-ai 1.6.0's catalog: 20
  `anthropic-messages`, 397 `openai-completions`, every `:free` model among the latter), so the
  free-model case that failed live is covered. Telling the runner a run's API, so an engine
  could name per API where it carries the list, is researched only if live evidence asks for
  it: a paid Claude model on OpenRouter seen refused where a fallback would have served.
- The live proof stays `model-fallbacks.md`'s open `live:` line, once the template build and
  pin carry this runner.
- The record line of pi's `models.json` template is one JSON string, past 100 characters
  before this change too: a JSON value cannot wrap.

## The tests that fail first

- `sandbox/runner/runner.test.ts` "writes pi a run's fallbacks where its key's vendor reads
  them ...": OpenRouter's list at `modelOverrides[<model>].samplingParams.models`, in order;
  `{}` for a run given none, and on Groq, which names no place. On main the file holds only
  `baseUrl`.
- `sources/guards/sources.test.ts` "say where a vendor reads a request's fallback models ...":
  OpenRouter's `["models"]`; the Messages API's `["fallbacks"]` taken on Anthropic and refused
  on OpenRouter, whose completions API does not list it; no cite, no cap field; two records of
  one provider naming two places refused. "takes {fallbacks} only as a whole string value of a
  .json file ...": part of a string, a key, a `.toml` file and an env value refused. On main
  no record names `fallbacks` and `{fallbacks}` is no placeholder.
- `desktop/runner/device.test.ts` "runs no launch whose start is not a run's it may run": a
  start without `fallbacks` reads as `[]`; an empty id, a string and a list past
  `RUN_FALLBACKS` are refused. On main a bad list is run.
- `sandbox/test/sandbox.test.ts` "refuses a run ...": a start without `fallbacks` is refused.
  On main it is taken as `[]`.
