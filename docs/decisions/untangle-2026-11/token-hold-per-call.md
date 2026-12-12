# token-hold-per-call as built (2026-12-10)

`untangle/token-hold-per-call`, from review 6278793690 of #6026 (thread 4871497804, a Nit).
The research (`token-hold.research.md`, the coordinator's, not in the repo) read main
c15dc3f70; nothing was called on stage, production or a vendor.

## Why

#6026 (`free-walk.md`) bounded a fallback by the token hold where the owner set `run_tokens`,
reading the cap once, when `#pick` handed the run its fallbacks. `#reserve` reads the caps at
every call. A run on a free key started with the cap off, its chosen model of a 262144 window
handed a 1048576-window free mate; the owner then set `run_tokens` to 500000; the run's next
call held input 1048576 and was refused `run_tokens`, where before #6026 it reserved with
237856 tokens of room. The owner's cap limited a fallback the platform added (Fact 15).

## The design

**The token hold is the door's, at each call; the gateway sends only what was held.**
- `owner/src/egress.ts` `#reserve`: under a set `run_tokens`, a candidate wider than the named
  model is not held (its window would raise the input the cap counts); the input is held at
  the longest window held, priced over those held, and the held candidates are returned.
  With no token cap every listed candidate is held, as before.
- `reserve` hands them in `metering` as `fallbacks` (the ids held after the named model, in
  the order listed).
- `gateway/src/forward.ts`: the fallbacks held must be among those it asked for (else
  `internal`, as for the model and tier), and the body is written to list only them
  (`contract/src/api-rules.ts` `listingHeld`, beside `fallbackModels`, the one reader of the
  same entries); a path left with none is removed. The meter's `fallbacks` flag reads the list
  sent.
- `heldAtMost` is the charge bound alone, reading no cap, so no cap write mid-run can break
  what `#pick` handed. `RunHost.caps`'s `run_tokens` (`SpendCaps`), added for it, went.
- **The narrow mates first** (review 6314494457, thread 4899809457). With the bound gone from
  the pick, wider mates took the `RUN_FALLBACKS` slots in `auto`'s order, and under a cap set
  at the run's start the door then held none of them: a paying key's 200k model offered 7
  cheaper 1M mates before cheaper 200k ones was handed the seven 1M ones, its call sent with
  no list, where main handed and held seven narrow ones. `#pick` (`runs.ts` `fallbacksOf`)
  now fills the slots with the mates no wider than the chosen first, then the wider ones, and
  lists them in `auto`'s order. It reads no cap: the mates the door holds under any cap are
  never crowded out by ones it may drop, and with no cap the walk keeps its whole length.
  With no cap the list differs from `auto`'s first ones only where more mates are offered
  than slots: a wider one earlier in the order gives way to a narrow one after it. Rejected:
  accepting the loss for an owner-set cap (the owner's cap would then cost them every
  fallback, Fact 15), and reading the cap at the pick again (the hidden link this PR removes).
- **The slots are the vendor's `most`** (#6030, `fix/free-walk-400`, `free-walk-400.md`, which
  merged first): `fallbacksOf` stops at the source record's `fallbacks.most` (OpenRouter's 3),
  not `RUN_FALLBACKS`. #6030 still passed the owner's caps to `heldAtMost`; this PR, merging
  `main` second, dropped that argument, so no cap is read at the pick, and the narrow-first fill
  is within `most`. With 3 slots it matters more: one wider mate ahead in `auto`'s order would
  otherwise take a third of the walk a capped call can hold.

Rejected (the research's section 2): the review's own shape, the gateway dropping a fallback
wider than the chosen, puts the rule's *whether* at the owner and its *which* at the gateway,
and compares windows from the gateway's catalog where the owner held by the connection's
stored records: two readings of one window. Re-picking on a cap write needs a new run
lifecycle. Keeping a wider fallback while its hold fits would vary the list with the run's
spend and narrow concurrent calls' room (an open call's `est_tokens` count in the run's).

## Steps

`metering` `fallbacks` is `always` (`handed.json`). The owner binds the gateway, so the gateway
deploys first: it reads an owner's version before, which hands none and held every listed
candidate, as holding the whole list (`Metering.fallbacks` null).

## Problems found (untangle step 2)

- **A hidden link:** the token cap read at the pick and again per call, in two places that
  had to agree for a run's life. Fixed: read once, per call, in the door.
- **What was held was not said:** the gateway sent the body's list as written, trusting that
  the reservation held every entry. Fixed: the reservation names what it held, and the
  gateway sends that.
- **Drift:** `free-walk.md`, `fallback-reserve.md` and `model-fallbacks.md` placed the token
  bound at the pick. Corrected in place.
- The owner test's `ROOMY` caps set a token cap of 10^9, which now narrows a call's list:
  `ROOMY` has no token cap (the default), and the tests of the cap set their own.

## The tests that fail first

- `owner/test/egress.test.ts` "holds an auto run's call on a free key whole with no token
  cap, and its next call under the cap the owner sets while it runs (review 6278793690)": the
  run is handed both mates; its first call holds both (1048576 + 32768 tokens); with
  `run_tokens` 500000 set mid-run its next call is reserved, holding only the 200k mate. On
  main the run is handed only the narrower mate, and no reservation names what it held.
- `owner/test/egress.test.ts` "holds an auto run's call on a free key under the owner's token
  cap set at its start, ...": handed both, reserved holding only the narrower one (#6026's
  case, at the door).
- `gateway/test/entry.test.ts` "sends only the fallbacks its reservation held, and an owner's
  version before every one": the provider receives only the held entries, none removes the
  list, an owner's version before sends it whole, an unlisted one is `internal`. On main the
  list goes as written. `gateway/test/meter.test.ts`: `listingHeld` on both Messages paths.
  `contract/guards/checkers.test.ts`: `metering` takes `fallbacks`, reads none as null.
- `owner/test/egress.test.ts` "hands an auto run the mates no wider than its model first, so a
  token cap set at its start leaves its call those, ... (review 6314494457)": `most` (3) 1M
  mates offered before two 200k ones, `run_tokens` 500000: the run is handed the first 1M and
  the two 200k, in `auto`'s order, and its call holds the two. Filling in `auto`'s order, it
  was handed the three 1M ones and held none. `owner/test/runs.test.ts` "gives an auto run on
  a key that pays for nothing ...": a free key's 3 slots go to the mates no wider than its
  262k model (the 256k, 200k and 262k ones), past the 1M ones ahead of them, and the paying
  key's to those no wider than its model.
- The memory leg's reserve stand-in (`gateway/memory/leg-workers.ts`) throws on a reserve with
  no fallbacks list, where it read one as none (thread 4899809465, Fact 8).

## Owed

- [ ] live: once the stage serves this owner, `metering` `fallbacks` moves from `always` to
  `required` in `handed.json`, and `Metering.fallbacks` is never null.
