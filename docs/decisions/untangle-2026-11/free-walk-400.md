# free-walk-400 as built (2026-12-10)

`fix/free-walk-400`: a run is handed as many fallbacks as its vendor takes in a request, by
its source record. It reads main c15dc3f70 (#6026). Nothing was called on stage, production
or a vendor with a key; OpenRouter's public docs pages were read on 2026-12-10.

## Why

The stage deploy after #6026 (run 48539643867, job 149131298091) ended its canary full run
`engine_error`, `run: refused=400x1 reset=none limit=unknown`: OpenRouter refused the first
call outright, so no fallback and no retry. #6026 widened a free key's walk from about 2 to
`RUN_FALLBACKS` (7), and the body pi sends is `{"model": <chosen>, "models": [<the 7>], ...}`
(`runs.ts` `fallbacksOf`, `engine.ts` `fallbackBody`, pi's `modelOverrides.samplingParams`;
the gateway only reads the list and clamps the output cap).

- OpenRouter's model-fallbacks guide says its Messages API `fallbacks` "maps to OpenRouter's
  `models` routing" and "accepts at most 3 entries; longer lists return a 400 error"
  (`openrouter.ai/docs/guides/routing/model-fallbacks`; `MessagesRequest.fallbacks`,
  "Maximum of 3 entries", in its Messages API reference). The Chat Completions schema
  (`ChatModelNames`) states no `maxItems`.
- The vendor's refusal of a longer `models`, as several unrelated projects reported it in
  November 2026, is a 400 with `'models' array must have 3 items or fewer`
  (github.com/kaiser-data/free-llm-proxy-router pull 33, "verified 2026-11-20";
  github.com/dark-matter08/remote-ledger pull 19). Before #6026 the walk never passed 3.
- Nothing else in #6026 can refuse a first call: no body field was added, the gateway's clamp
  is unchanged, and a fallback's smaller cap matters only once the vendor walks to it.
  `openrouter/free` is documented inside `models` ("list only `openrouter/free` or `:free`
  models in `models`", the free router playground cookbook), and by id it was likely the one
  cut from the 7.
- The earlier research said OpenRouter documents no cap on `models`, and `limits.ts` said the
  7 was "the list the decision's live line confirms the vendor takes". No live line had sent
  more than about 2.

## As built

- **The vendor's cap is its record's.** `Fallbacks` (`sources/src/schema.ts`) gains `most`,
  the most ids the vendor's list takes, past which it refuses the whole request. The record
  check (`check.ts` `fallbacksSpec`) requires it, a whole number from 1 to `RUN_FALLBACKS`.
  OpenRouter's record says `"most": 3` under the same cite.
- **One rule, at the hand.** `runs.ts` `fallbacksOf` stops at the key's source's
  `fallbacks.most`, and hands none where the source names no list: its runs sent none anyway
  (`engine.ts` `fallbackBody`), so the start now says what is sent.
- **`RUN_FALLBACKS` stays 7**, the sandbox's, the gateway's and the reserve's ceiling, so no
  deploy-ordered change; its reason (`contract/src/limits.ts`) is rewritten: a vendor's
  `most` is held within it.
- A free stage run now sends its chosen model and the next 3 free ids in `auto`'s order.

## Can we read a 400

- The run's error is kept whole: pi's record reads `message.errorMessage`, and the owner
  keeps it in the run's row (`runs.ts` `error`), which `run_status` answers to the run's owner
  (for the canary owner, the deploy kit's key). That is the run's "72 bytes".
- The public lines carry codes only, by design (`canary-held-record.md`): the canary prints
  the error's size, and the gateway's Workers line (`forward.ts` `logRefused`, printed to the
  public deploy log by `deploy/logs.ts`) the status and how the reset was read. OpenRouter's
  400 carries no code past the status to map. So nothing is lost; the gap was our building a
  request the vendor is documented to refuse, which this closes.

## Problems found (untangle step 2)

- **A vendor quirk the records did not say:** the length the vendor takes lived nowhere, and
  the platform's ceiling stood in for it. Fixed: `fallbacks.most`, beside the path.
- **A start that said more than was sent:** on a source naming no list the owner handed
  fallbacks the runner then dropped. Fixed: none handed.
- **Drift:** `limits.ts`, `model-fallbacks.md`, `model-fallbacks-2.md`, `fallback-reserve.md`
  and `free-walk.md` said `models` has no cap. Corrected in place.

## The tests that fail first

Each mutation was run once against its test and restored.

- `sources/guards/sources.test.ts` "say where a vendor reads a request's fallback models
  ...": OpenRouter's says `most` 3; 0, 2.5, `"3"`, `RUN_FALLBACKS + 1` and none are refused.
  On main it fails (no `most`). Mutations, each failing it: the check's `> RUN_FALLBACKS`
  removed; its `< 1` removed; its integer test removed; the record's 3 made 4.
- `owner/test/runs.test.ts` "gives an auto run on a key that pays for nothing ... as many as
  its vendor takes ...": the free key hands 3, the paying key the cheaper one and 2 free, and
  a source naming no list (`openai`) none. On main it fails (7 handed). Mutations, each
  failing it: `most` made 7; the no-list default made 3.

## Owed

- [x] live: the next stage deploy's full run passes, or its refusals name a walk of 3 and no
  400 (`fix/free-walk-400`). Passed: the stage routes deploy at main d622b4713, Actions run
  49011546908 (job 150753747341), logged "ok the full run: the full run passed" from its
  canary, 2026-12-12 18:51Z.
- [x] OpenRouter's auto router page: "Don't combine `openrouter/auto` with another router
  model in the same request". The walk could hand both only beside the dearest model on a
  listing of at most 2 other priced models, so no live listing reaches it; the record would
  say which routers stand alone and the walk follow it (`fix/router-alone`). Done
  (`router-alone.md`): a router entry's `alone`, true for OpenRouter's Auto and Auto Beta, and
  `routers.ts` `joins`, which `fallbacksOf` asks of each fallback against the run's model and
  those handed.
