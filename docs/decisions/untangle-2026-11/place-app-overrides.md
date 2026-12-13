# place-app-overrides as built (2026-12-13)

`untangle/place-app-overrides`, PL9's cut after `place-app-2.md`: the overrides in the owner's
app (ADR-040 decision 3), the window's `place-overrides` row. ADR-040 holds the decisions;
this file holds what the research found (Fact 14), the design chosen from it, the words, and
what is owed.

## Research on main a7486a7fe

- **The policy holds every override already.** `PlacesPolicy`
  (`contract/src/policy-document.ts`): `order` (each kind of work's list, beside `warm_first`),
  `agents.<name>.places` and `default_places`, each list held by `placement.ts` `checkPlaces`
  (distinct kinds, at least one, the sandbox last if named). The rule reads them in one place:
  `#pick` takes `orderFor` (the owner's order, else the platform's, filtered by `mayUse`). The
  app's one write is `writePlaces`, one `policy` read and one whole `policy/write`; nothing in
  the app wrote `order`, `agents` or `default_places`.
- **What the app could not read**: the platform's own orders (`contract/placement.json`) and the
  kinds of place reach no owner route, and an order the owner left out is the platform's. The
  sandbox-last rule was spelled inline in `checkPlaces` alone.
- **Naming the AI app a run is on** needs the owner's run receipt and run list to carry the main
  place's app and whether its hand-off was read (the mailbox's own record): an owner change
  apart from this app-only one.
- **Market leaders** (read 2026-12-13): VS Code's custom agent `model` is "Preferred model or
  ordered list of alternatives. Selecting the agent uses the first available model", and
  `model-policy: required` blocks sending "instead of falling back"
  (code.visualstudio.com/docs/agents/reference/custom-agent-file-reference); its "Session Target
  picker ... controls where the next session runs", Local by default
  (code.visualstudio.com/learn/foundations/agent-sessions-and-where-agents-run). An ordered
  preference, first available wins, and a restriction that waits rather than falls back, each a
  plain choice beside what it governs.

## Decided

1. **The `places` route** (`doors/src/app.ts`, beside `capabilities`): the kinds of place, the
   kind every list keeps last, and the platform's orders and `warm_first`. The last place is
   data now: `contract/src/placement.ts` `LAST_PLACE`, which `checkPlaces` reads and the route
   serves, so the app keeps it last with no copy of the rule.
2. **An agent's places, on its page** (`app.js` `placeChoices`, "Where it runs"): a checkbox per
   kind, ticked as its own places, else the default places, else every kind. "Set its places"
   writes `places.agents.<name>.places`; "Use your default places" removes the entry. The
   rule's own preview above it redraws after each save. An agent's own places replace the
   default places (`mayUse`), and the policy has no list for "every kind": every kind ticked
   while the default places hold fewer is written as today's kinds, the one way to let it run
   past them, and "Use your default places" is the way back to following them. While the
   default places hold fewer kinds, the section says so before the save: "or more to give it
   places of its own".
3. **The default places, the orders and `warm_first`, on the Agents screen** (`app.js`
   `placesShown`, "Where your agents run"): the default places as the same checkboxes, "Every
   place" removing them; each kind of work's order (`orderShown`) as the list it is, the
   owner's or TinyAssets' (marked), each place "Earlier" or "Leave out", each kind left out
   "Add" (before the last place, which is never moved earlier), saved whole as the owner's or
   put back to TinyAssets'; `warm_first` on its own, the same way. Only a change is written:
   an order, `warm_first`, the default places or an agent's places saved as shown says
   "Nothing changed." and writes nothing (`sameKinds`, a list of places being a set), so an
   order or a choice never set follows the platform's, and an agent never set follows the
   default places. Every kind ticked in the default places is no list at all, as "Every
   place" writes, so a kind of place added later is one an agent may use too: a list of every
   kind already stored (another client's write) is removed by that save, though it shows the
   same boxes. Each is a card
   of its own (`cardShown`): a save draws its card alone again, from the policy as it stands
   then, as the agent page's sections do, so another card's unsaved changes stay.
4. **Every write is `writePlaces`**. Each override's change, the pin's and the every-agent
   fallback's (`metered.fallback`, `everySet`) is one `keyedSet` (a key set, or removed for
   null), so the pin's `pinSet` folds into it; an agent's fallback keeps its list merge
   (`fallbackSet`, `metered.fallback_agents` merged by the name). The places checkboxes and
   "Add" keep the last place last by one helper, `lastLast`.
5. **A stale screen saves nothing** (review 6319126511). `writePlaces` reads the policy as it
   is now, so a save from a screen drawn before another tab's save would replace that save.
   `keyedSet` takes what the screen drew there and refuses (`Changed`) when the policy holds
   something else; `writePlaces` then writes nothing, says so and draws the screen again, as a
   file saves against its etag. One rule (`unchanged`) for every place write, not a check per
   control: `keyedSet` for the overrides, the pin and the every-agent fallback, and
   `fallbackSet` for an agent's, against whether the screen drew it in the list (review
   6319306768). A waiting run's key offer saves against the screen's own read of the policy
   and offers only what that read does not hold yet (review 6319555552): on an agent's page
   that read is the page's one (`readPlaces`), renewed by each section's read, which draws the
   moves again, so a save of the page's own never reads as another tab's; Past runs reads it
   with the runs. The offer's save draws the source and model sections again, as their own
   saves do (review 6319415632), and the key-only question saves against what it read. Every
   place write redraws through `writePlaces`, then says its words, so its words mean the
   screen shows what was saved.
6. **Cut**: naming the AI app a run is on, and its hand-off's state, is its own PR,
   `untangle/place-app-names` (Owed), as `place-app-2.md` named it if this one grew. The
   window does not wait for it (review 6319555552): no ADR decides it and no commitments row
   holds it, and the window opens once no row is owed (`window-owed-check.md`); `tasks.md`'s
   PL9 had it "before the window" as the `place-overrides` row's, a row that never named it.

**Against the intent.** Direction 3: each override is the plain choice the policy holds (a set
of places, an ordered list, a switch), drawn as it is stored. The sandbox stays last in every
list, by the contract's own last place, and can be left out. An agent's places stay with its
name, as the page says. A list the policy refuses (no place ticked) shows its refusal as it
came (Fact 8).

**Rejected.** The platform's orders or the sandbox-last rule copied into `app.js`; an order
typed as text; one select of every valid order per kind (about 30); every order written whole
on any save, which would pin today's platform orders.

## The words

- The agent's section: "Where it runs". With no places of its own: "It may use your default
  places, set under Agents. Tick fewer to hold it to those", and while the default places hold
  fewer kinds than every one, ", or more to give it places of its own." With its own: "Only the
  places ticked. They stay with the name <agent> if the agent is deleted or renamed, until you
  change them."
- The kinds: "Your AI app's agent, when it starts at once", "Your AI app's agent, at its own
  next pass", "Your computer", "Your TinyAssets sandbox".
- The Agents screen's section: "Where your agents run"; the orders: "A run you wait for",
  "Schedules and mail", "Schedules and mail with a due time"; an order's state: "TinyAssets'
  order, until you save your own" or "Your order".
  - Corrected (2026-12-13, `vendor-limit-move.md`): the two orders now read "A run no one
    waits for" and "A run no one waits for, with a due time" (`app.js` `ORDER_WORDS`).
- `warm_first`: "Within one kind of place, prefer the one that ran the conversation last";
  "TinyAssets' choice, until you save your own" or "Your choice"; "Use TinyAssets' choice".
- An order, `warm_first`, the default places or an agent's places saved as shown: "Nothing
  changed."
- A stale screen's save: "Not saved: that changed since this page was drawn, in another tab or
  on another device. It is shown again as it stands now."

## Untangle

Fixed in scope: the sandbox-last rule's kind spelled inline in `checkPlaces`, now `LAST_PLACE`,
which the app reads from the route instead of a copy; `pinSet`, one of several table writes, now
the one `keyedSet` each override's and the pin's change uses (the fallbacks keep their list
merge, `fallbackSet`). The diff adds no shim, alias, copied value or special case: the app draws
the policy and the route's facts, and every choice is one policy write.

Found in review 6319126511 and fixed here: a save from a stale screen replaced another tab's
save (decision 5); `warm_first` was written on every save, unchanged too, with nothing to put
it back, so it pinned the platform's choice of the day (decision 3); the places checkboxes
relied on the route's order to keep the last place last, now `lastLast`, the rule "Add" uses
(decision 4).

Found in review 6319306768 and fixed here: "Save this order" unchanged wrote the platform's
order as the owner's and pinned it (decision 3); every Agents-screen save redrew the whole
screen and dropped other cards' unsaved changes (decision 3, `cardShown`); the fallbacks wrote
what a stale screen drew, the every-agent switch and, found beside it, an agent's own
(decisions 4 and 5); the doors spec's owner routes lacked `places`.

Found in review 6319415632 and fixed here: on an agent's page, a waiting run's key offer saved
the agent's fallback but left its source section as drawn, so setting the fallback there next
was refused as another tab's change (decision 5); `writePlaces`' comment still said only an
override's or a pin's save refuses a stale screen.

Found in review 6319555552 and fixed here: a save in the agent page's source section left the
waiting run's offer drawn from the run's last read, so the offer then refused as another tab's
change (decision 5: the offer draws from the page's own policy read); the naming's owed line
said "before the window", which nothing holds (decision 6).

Found in review 6319740847 and fixed here: "Set the default places" unchanged, with none
stored, wrote every kind of today as a list, so a kind added later would be left out; "Set its
places" unchanged copied the default places into the agent's own, so it no longer followed
them (decisions 2 and 3).

Found in review 6319967031 and fixed here: a stored list of every kind of today, saved as
shown, said "Nothing changed." and stayed (decision 3); an agent following default places that
hold fewer kinds was told only to tick fewer, though ticking more detaches it (decision 2).

## Owed

- [x] ~~The app naming which AI app a run is on or moves to, and its hand-off's state: the run's
  answer (its receipt and the run list) carrying its main place's app, by its wake record or
  its client's vendor, never the name its app chose, and whether its hand-off was read, from
  the mailbox's own record (`untangle/place-app-names`).~~ Done in part in
  `place-app-names.md`: the AI app a run is on, by its client's vendor alone, and whether its
  hand-off was read; naming the app a move hands a run to is owed anew there
  (`untangle/place-app-moves`).
