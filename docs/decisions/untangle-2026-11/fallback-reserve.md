# fallback-reserve as built (2026-12-08)

`untangle/fallback-reserve`, owed by `model-fallbacks.md` (found in #5956's review). The
research (`fallback-reserve.research.md`, the coordinator's, not in the repo) read #5956's
code and OpenRouter's public OpenAPI spec; no key, and nothing called on stage or production.

## Why

The gateway forwarded a request body's own fallback list (`models`, or the Messages API's
`fallbacks`) unchecked, reading it only as a flag for the meter, and the egress door reserved
only the model the body names. A sandbox could send `model: CHEAP, models: [DEAR]`: the hold
was CHEAP's, CHEAP was refused, DEAR served, and the call passed the owner's caps at CHEAP's
hold (Fact 15). A catalog price change between the owner's pick (#5956) and a call opened the
same gap for the owner's own list.

## The design

**The door reserves a call over the named model and every model its body lists as a
fallback, at the prices of the call.** Each is held to the named model's rules (one the
connection lists on the call's API, its price known, else `egress_unknown_model`), and the call
is held at the dearest of them: each priced by its own `pricedBy` models at its own context
window, for the output the gateway clamps the body to (the named model's cap and what the caps
leave), each model clamped to its window and cap as `egressPrice` does. The caps bind on that
hold.

**Reserve at the dearest, not refuse a dearer one (`pricedAtMost`).** The reservation is the
door's one rule for what a call may cost; holding every model the vendor may serve the call on
is that rule applied to the whole call, for any list: the owner's, one an owner writes in their
agent's files (Direction 3), or a hostile sandbox's. A refusal would put a second pricing rule
in the door, refuse a list the caps allow, and fail every call of an owner's run after a
catalog update; read at call time, the dearer fallback is held at its new price instead. For
the owner's own list nothing changes: each fallback `pricedAtMost` admits costs no more than
the chosen at every output, so the hold equals the chosen's alone. `pricedAtMost` stays the
pick rule that keeps a run's list from raising its holds; the door no longer depends on it.
(Corrected by `free-walk.md`: the rule is now `owner/src/egress.ts` `heldAtMost`. It keeps
both holds that may bind: the charge, by the door's own `egressPrice`, and, only under the
owner's `run_tokens` cap, the input held at the longest window listed, so a fallback is then
no wider than the chosen. With no token cap, a free mate of any window is handed.
Corrected again by `token-hold-per-call.md`, review 6278793690 of #6026: the token half is the
door's, at each call. Under a set `run_tokens` the reserve holds no fallback wider than the
named model, and the gateway sends only the fallbacks the reservation held (`metering`
`fallbacks`), so the call is no longer reserved over every model it lists: over those held.
`heldAtMost` keeps the charge alone.)

**Refused before any reserve, at the gateway** (nothing charged): a fallback path holding
anything but a list or null, or an entry that is neither a model id nor an object holding only
`model` (`unmetered`: OpenRouter's Messages API "rejects per-attempt overrides", and an entry
carrying its own output cap would pass the clamp); an id that is no model name
(`unknown_model`); more than `RUN_FALLBACKS` (`unmetered`). That one recorded ceiling bounds
the reserve's work and the handed shape: no API's rules carry a cap of their own, the vendor
holds its own smaller one (the Messages API's 3), and the owner never hands more. (Corrected by
`free-walk-400.md`: OpenRouter's `models` holds 3 too; its record says so, `fallbacks.most`,
and the owner hands no more than that. The gateway's ceiling is still `RUN_FALLBACKS`.)

## As built

- `contract/src/api-rules.ts` `fallbackModels` replaces `fallbackList`: one reader of the
  listed ids, which the gateway hands on and the meter's flag is read from.
- The gateway (`forward.ts` `serialized`) refuses what it cannot bound and asks the reserve
  with `fallbacks`; the doors relay them (`doors/src/egress.ts`, typed by the contract's
  `Reserve`).
- The owner (`owner/src/egress.ts` `reserve`, `#reserve`) holds every candidate; its parser
  takes at most `RUN_FALLBACKS` model names.
- **The shape goes in steps.** `handed.json` `egress_reserve` lists `fallbacks` as `always`.
  The owner and the gateway deploy before the doors (`deploy/facts.ts` `WORKERS`); while the
  doors' version before hands none, the owner reads an absent list as none, and the doors'
  version before drops the gateway's. The gap stays open for that window alone.
- **`pricedAtMost` gains the output cap** (#5956's review): each model a fallback is priced by
  gives no more output than the smallest cap of those the chosen is priced by. A router to A
  (cheap, 100k output) and B (dear, 4k) is held at each one's rates for its own output; a
  fallback at B's rates with 100k would have raised the hold. (Corrected by `free-walk.md`:
  the window and cap bounds became the hold itself, each price by `egressPrice` at every
  output the door may hold, which refuses that fallback and admits a free one of any window.)

## Problems found (untangle step 2)

- **The fallback list was read twice in shape and once in substance**: `fallbackList` saw a
  list, and nothing read what it named. Fixed: one reader, whose ids are both the meter's flag
  and the reservation's candidates.
- **Drift:** `model-fallbacks.md` said the door reserves the call for the `model` the body
  names. Corrected in place; its owed line is ticked. `#reserve`'s, `reserve`'s,
  `ReserveRequest`'s and `Reserve`'s comments said the same; rewritten.
- `settle-bound.md` and `router-metering.md` describe the reserve as their research read it at
  their dates: history, left.

## The tests that fail first

- `owner/test/egress.test.ts` "holds a call at the dearer model it lists as a fallback, and the
  caps at that hold": the cheapest chat model with a dearer one as its fallback is held at the
  dearer's price; under a `run_cost` the cheapest alone fits whole, the listed call is refused
  `egress_spend_refused` (`run_cost`).
  "refuses a fallback the connection does not list on the call's API, or whose price is not
  known": `egress_unknown_model`. "holds the owner's own fallbacks as its chosen model alone, at
  the prices of the call, not of the pick": a pair `pricedAtMost` admits holds the chosen's
  price; once the stored record of the fallback is made dearer, the same call holds its new
  price. "refuses a second reserve, ...": a `fallbacks` that is no list of at most
  `RUN_FALLBACKS` model names is `invalid`. On main the reserve's parser refuses the field.
- `gateway/test/entry.test.ts` "reserves a call for every model it lists as a fallback, ...":
  the reserve is asked with the listed ids (`[]` with none, or a null list); an unreadable list,
  an entry with more than its model, a list past the ceiling, or a non-model id is refused
  before any reserve. `gateway/test/meter.test.ts`: `fallbackModels` reads both Messages paths
  and refuses entries it cannot read. On main the reserve is asked without them.
- `doors/test/egress.test.ts` "admits a call with no hint and reserves it ...": the door hands
  the owner the body's fallbacks.
- `sources/guards/routers.test.ts` "admit a fallback only where ...": the router case above, at
  100k refused and at 4k admitted. On main it is admitted.

## Owed

- [ ] live: once the stage serves this doors, `egress_reserve` `fallbacks` moves from `always`
  to `required` in `handed.json`, and the owner's parser stops reading an absent one as none.
