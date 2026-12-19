# place-rule as built (2026-11-29)

`untangle/place-rule`, PL2 of ADR-040's placement block (`tasks.md` Step 5): the place rule as
data, `choose` over `(source, place)`, and founder call 4 merged (`untangle/strongest-ranking`:
the ranking shipped as data an owner file overrides, every subscription before any metered
source). ADR-040 and `placement.md` hold the decisions; this file holds what the code research
found before each mechanism was built (Fact 14), the design chosen from it, and what is owed.

## Research on main 1fd654ef8, mechanism by mechanism

- **The ranking.** It is data already: `sources/src/model-ranking.json`, replaced whole by the
  owner's `/workspace/model-ranking.json` (`launch.ts` `readAgent`). But `auto.ts` `ranked`
  sorted by tier first and put a plan before a key only within a tier, so a key a tier above
  a plan won, against ADR-040 decision 2. Its `about` said the same. Its `about` no longer
  claimed a package keeps it current (call 4's other half was done before). And
  `Ranking.place` and `Candidate.place` were a second meaning of "place" (`place-shapes.md`,
  owed here).
- **`choose`.** Two branches: a named engine on its record's credentials in order, and `auto`
  over every candidate. A key ran whenever it ranked, no policy asked; the `covering` map
  preferred a plan only over a key of its own provider; the agent's named model filtered the
  candidates, so a model only a key lists made a key run; and a run no source served was
  refused (`no_source`, `signin_lapsed`, `unattended_refused`, `signin_off`). Each of those is
  what ADR-040 decisions 2 and 3 replace: a key only by the owner's policy, a named engine or
  model a preference, and a run that no place can take now waiting, never refused.
- **The waiting row.** A waiting run stored a source chosen when it was written, only so its
  columns held something (`#wait` called `choose`), and was chosen again at its turn. A run
  that no place can take has no source to store, and "a run is placed once, at admission"
  (ADR-040 decision 1). PL1's CHECK takes `sandbox`, `device:<id>` and `main:<agent>`, none of
  them true of a run that waits for a place. So the shape was wrong for the first run the rule
  makes wait: a waiting run is unplaced.
- **What holds a waiting run.** `sandbox_wait` held a run until the platform's line rang. A
  run waiting for a place needs the same hold with another ring: what could place it changing.
  Those writes are the owner's policy, a sign-in reported in, a client's sandbox's sign-ins, a
  connection made active, the kept control record and an agent's `agent.json`. Each is a
  different module; a ring each module must remember is a hidden link. The schema can ring on
  them itself, in the migration that changes the row anyway; only the agent's file is a path,
  not a table, and it already has the files' reaction (`FileReaction`) that the ledger and the
  policy use.
- **What a place knows of its sign-ins.** A sandbox's sign-ins are known only from its runner's
  reports: the owner's own sandbox's rows, and an outside client's on its live lease, gone with
  it. A named engine was admitted "unless known signed out" so a first run could find out. That
  stays, for the one engine the owner's pin or the agent's file names: trying a subscription
  spends nothing of the owner's, and the sandbox's start checks it (`SIGNIN_REQUIRED`).
- **The places that are not the sandbox.** No device is paired yet (PL4 builds the door, PL5
  the runner), and no vendor's own agent takes a run: nothing hands a run to one, settles it
  from its reply, or offers it on when unread at its `due`. That hand-off is one mechanism for
  attended push work and unattended work alike (mail held until one taker acks it, the wake,
  the reply as the run's result, an unread delivery offered on), and it waits on the live
  #106037 probe for Claude's scheduled tasks (`placement.md`). It is PL7's, whose line now says
  so. So the rule enumerates the sandbox alone today, and the device and main kinds are in its
  orders and its reasons, ready for the places PL4 and PL7 add.
- **`due`, "Move to…", a limit reached.** No schedule or mail carries a `due` yet (PL7 writes
  it). "Move to…" one run is a door and the app's (PL9). A subscription at its vendor's limit
  is a record the run settles with (`vendor_limit`); placing around it is
  `untangle/vendor-limit-move`'s, as `placement.md` §7 extended it.
- **The starter.** Its `AGENTS.md` had 589 bytes left under the instructions budget
  (`main-agent-definition.md`). Decision 5's steer fits in 422 of them (3,109 of 3,276 bytes).

## Decided

1. **The orders and the places' abilities are data** (`contract/placement.json`,
   `contract/place-kinds.json`, read and checked by `contract/src/placement.ts`). The place
   kinds, the orders' names and the sandbox-last check move there from `policy-document.ts`,
   which reads them, so the platform's orders and the owner's are held to one check.
2. **`agent.json` `needs`**, from one vocabulary (`CAN`), `["tinyassets"]` by default. It names
   no place and spends nothing.
3. **One rule** (`runs.ts` `choose`, ADR-040 decision 3's "the first place in the order that can
   run an acceptable source wins, and the strongest acceptable source runs there"):
   - the order is the owner's for its kind of work, else the platform's, holding only the
     places the agent's name may use (`agents.<name>.places`, else `default_places`) whose kind
     can do what its work needs; a client's run only the sandbox;
   - at each place, every subscription signed in there that may run there first (the switch,
     and for unattended work the record's verdict at that place), the strongest by the ranking;
   - a key only when the owner's policy makes it acceptable: a key pin, or `metered.fallback`
     or `fallback_agents` for a name with no pin, once no subscription can take the run at any
     place now; a pin to a subscription runs only it;
   - what `agent.json` names is a preference among those, never a filter: a run gets the
     acceptable source nearest it, and the owner is told when none meets it
     (`preference_unmet`).
   One path replaces the two branches, the `covering` map, the model filter and the refusals.
4. **Every subscription before any metered source** in the ranking itself (`auto.ts`
   `ranked`), whatever the tiers, and no ranking file changes it; the `about` says so.
   `Ranking.place` is `rank`.
5. **A run no place can take now waits, unplaced**, never refused: `tier_sandboxes` when the
   sandbox would take it but has no room (unchanged), else `place_waiting`, held until rung,
   and the owner told once, place by place, why, with the key that could take it and the two
   policy entries that would let it ("Use your key whenever no plan can", or a pin). A waiting
   run that its turn still cannot place goes back to its hold, and the lane goes on.
6. **Owner migration 38** remakes `runs`: `source`, `credential` and `place` are null together,
   only while a run waits or once one is settled from waiting; `held` (`line`, `place`)
   replaces `sandbox_wait`, and every settle clears it in the same update (a run settled from
   its hold is held by nothing: corrected after review 6102629477, whose cancel of a held run,
   or a revoke of a client with one, failed the table's check); and its triggers ring `place`
   holds on the writes above. An outside client's sandbox's sign-ins are kept past its lease
   (`client_signins`, one row a client and engine whose record signs in, kept through a change
   of the client's grant and gone with its revoke, so at most `maxOwnerClients` times those
   engines and no report refused: corrected after review 6102959737, whose shared cap of 256
   refused the 65th client's report and whose delete at any grant change forgot a widened
   client's logins; after review 6103071046, a revoke also ends each sign-in the owner started
   in that client's sandbox, its lease given back, a report for a client whose grant no longer
   stands records nothing, and the object's start lets go every sign-in kept of an engine whose
   record no longer signs in, the owner's and the clients', so the rows stay that bound. Its
   cost: an owner's plan whose record a deploy stops signing in is no longer counted, and its
   held runs read "no plan you connected runs it", so the owner is told once an engine
   (`signin_unchecked`) and the words say a sign-in check finds one; a revoke that ends a
   sign-in the owner was in tells them so (`signins_revoked`, after review 6103182951)) in
   place of the lease row's list (`sandbox_leases.signins`, dropped), as that sandbox keeps its logins.
   What is not a row rings in code (`placeHeldRung`): an agent's file (`placeRung`, the files'
   reaction) and the object's start, whose code may be a new deploy's. A restore of an older
   generation is refused (`RUNS_UNPLACED`), before real data.
7. **The receipt, the preview and the notices name the place.** A waiting receipt's credential
   and place are null and its engine is `auto`, the source its turn chooses: the doors' version
   before reads `engine` as a string (the deploy's handed guard), and `auto` is what it means
   until then; the preview is `{ engine, model, source, place }` or `{ waits }`; `model_chosen` names the place; an agent
   moved onto a subscription it did not run on before is announced once
   (`source_moved`: "Your research agent now runs on your claude-code plan, in your sandbox.").
8. **The starter's steer per place** (version 13): a sandbox is the last place, so before work
   that would open one the agent offers it without (their AI app's own agent, their computer
   once it is paired to take runs, the door's tools alone); their plans run before any key, which runs only by their choice;
   where its runs go is their policy, which it asks for with `policy_propose`. The `schedule`
   skill's "When it cannot run" says `place_waiting`.
9. **The owner app** says the place on its preview line and the wait in words
   (`place_waiting`). The rest of the app is PL9's.
10. **What holds a run for a place, and what rings it** (after review 6102629477, which found
    a client's run with no ring that could ever change its answer). Every reason the rule gives
    has a write that can change the answer, and that write rings the hold:
    - No plan signed in at the owner's sandbox: a sign-in reported in there
      (`engine_signins`, the hosted sign-in flow or a run's runner).
    - No plan known signed in inside a client's sandbox: a sign-in reported in there
      (`client_signins`), which its runner reports at any run of it, a run on a key the owner
      lets it use, or a run of an engine its `agent.json` names, which is tried there; the
      notice names both ways.
    - A plan switched off: the control record the object keeps changing (and the lane is
      synced for it).
    - No key allowed, a key pin to a key not connected, a pin to a plan not signed in, places
      or orders with none that fits: the owner's policy (the trigger on `owner_policy`), a
      connection made active, or the sign-in rings above.
    - Its work's `needs` no place it may use can meet: the agent's `agent.json` (`placeRung`)
      or the policy.
    - A record's verdict (unattended use at a place) or the platform's orders: a deploy, which
      rings at the object's start.
    - A device or a vendor's own agent as the only fitting place: none yet; their places
      (`untangle/device-runner`, `untangle/place-unattended`) bring their rings.
    A run held for the line (`line`) is rung by the platform's line (`sandboxRung`), as before.

11. **The owner's resting baseline is 11 MiB** (`OWNER_BASELINE_BYTES`). The memory leg
    measured the resting isolate at 7.96 MiB on main and 8.01 MiB here (the new modules, data
    files and migration text), past the 8 MiB figure that main already sat within half a
    percent of; the figure keeps a fifth free, as the untangle skill asks of a measured
    ceiling, and the isolate's counted terms leave 44.4 MiB of its 128 MB uncounted.

**Against the founder's direction (2026-11-28).** Subscriptions before keys, always: the
ranking's groups and the rule's acceptability. A key runs only by the owner's stored choice:
nothing in an agent's files makes one acceptable, and a run never grants itself spend (its own
`agent.json` is a preference; `places` is owner policy, which an agent only proposes). The
vendor's cloud agent first and the sandbox last: the platform's orders, held to the
sandbox-last check, with the main places' hand-off PL7's.

**Rejected.**

- **A guessed source on a waiting row** (the agent's engine, `vendor_login`, `sandbox`). It
  reads as where the run will go, and for a device-only agent it would say the sandbox.
- **Rings in each module that writes what places a run.** A hidden link every new writer
  would have to know of; the triggers sit in the migration beside the column they clear.
- **Dropping the try of a named engine whose sign-in is not known.** A sandbox's sign-ins are
  known only once its runner reports them, so a client's first plan run would wait for a
  report that only a run there makes.
- **Trying every plan blind in a sandbox whose sign-ins are not known.** It opens a sandbox to
  fail `signin_required` for each one that is not there, and a fresh owner on a key alone would
  meet that failure where the rule tells them why the run waits and which key could take it.
- **Main places that take a run now with no hand-off.** A run "placed" where nothing takes it.

## What the recorders show, and why each differs

- **rpc, rv:** the export header's schema is 38 (migration 38, after #5877's 37); a waiting
  run's receipt has no credential or place and its engine is `auto`; the preview's answer names
  the place, or why it waits. `client_signins` and the dropped lease list are not exported.
- **rv:** runs that waited for a source with a key and no owner choice now wait
  (`place_waiting`); their notices and the starter's version 13.
- **wire:** unchanged: no door's answer changes its shape, and no doors route is added.

## Untangle

Fixed in scope: the ranking's group order and its `about`; `choose`'s two branches, its
`covering` special case, its model filter and its four refusals for want of a source; the
guessed source on a waiting row; `sandbox_wait`, a hold with one ring; the place kinds and
their check living in the policy document; the ranking's `place`; the starter's sandbox-only
"Where you run". Left: below, each with its branch.

## Owed

- [x] The vendors' own agents take runs: a run handed to a push main agent (attended) or offered
  by the unattended orders, its reply the run's result, an unread delivery offered on at its
  `due`, each wake record's `can` beside it, after the #106037 probe for Claude's scheduled
  tasks (`untangle/place-unattended`). Done in `place-unattended.md`.
- [x] A paired, present device is a place the rule enumerates, its sign-ins its own, and its
  arrival rings the held runs, once a run can live at one: #5877 (PL4) paired devices and their
  presence, and a device run's lease and commands are PL5's (`untangle/device-runner`). Done in
  `device-run.md` (`untangle/device-run`).
- [x] "Move to…" one run, and the app's offer, pin and fallback switch written to the owner's
  policy (`untangle/place-app`). Done for one waiting run and the offer (`place-app.md`), and
  the pin shown apart and the fallback switch (`place-app-2.md`).
- [x] ~~A subscription at its vendor's limit: the next run goes to another subscription or waits,
  never a key by default (`untangle/vendor-limit-stop`).~~ Done by `untangle/vendor-limit-move`
  (`vendor-limit-move.md`); a held schedule decided at its fire is done by
  `untangle/vendor-limit-move-2` (`vendor-limit-move-2.md`).
  - Its key-side analogue, the next model on the same key, is the vendor's own fallback list
    (ADR-040 decision 2, `model-fallbacks.md`, `untangle/model-fallbacks-2`).
- [x] `warm_first` is read once a kind holds more than one place for a run
  (`untangle/device-runner`). Done in `device-run.md` (`untangle/device-run`).
