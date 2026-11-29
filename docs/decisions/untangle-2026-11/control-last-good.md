# control-last-good as built (2026-11-29)

`untangle/control-last-good`, `tasks.md` Step 5's item 13: an unreadable or malformed control
record served from the last good copy each reader holds, only the acts that need a fresh record
refused, and a close the record holds readable always taking effect. The stage hit the gap: its
record held `tiers.<tier>.runs`, a key PL1's readers no longer took, so every gate read closed
(`place-shapes.md`). The first build (below, 2026-11-21) served a copy only in an outage. The
research came first (Fact 14); the design is checked against Fact 8 and Direction 8 at the end.

## Review 6102040904 and the founder's answer (2026-11-29)

The review asked: "When the platform's on/off record is garbled so badly it cannot be read at
all (for example a hand edit with a stray comma), should every surface keep running on its last
good copy, which means a shut-off typed that way does nothing until fixed, or should everything
shut, as it did before this change?" The founder answered on the PR (issue comment 7252984553),
asked with the context that only a hand edit or corruption makes such a text and that the
deploy kit's kill and the Cloudflare-side kill still work:

> Keep last copy + page

So a text that is no record (not JSON, or past `CONTROL_TEXT_MAX`) serves each reader's last
good copy whole, and the founder is paged that the record can't be read, that its gates are
served as they were (`outside` included), and how to kill: mode `control --replace` (with
`deploy/control.json`, which closes every gate) or the edge kill. A part that reads but is
wrong still closes. `contract/src/control.ts`'s header cites this answer.

What the review's findings changed:

- **An unreadable `signins` switches every source off** (`control.ts` `partsOf`), never the
  copy's. Each switch is an opening, off by default, so it is read as a gate is: a switch the
  operator turned off with a typo (`{"claude-code": "off"}`) is off, and runs stop starting on
  `vendor_login`. `null` would not do it: `null` names no switch, so a source falls back to its
  record's verdict, and Claude Code's (`allowed`) would stay on. So the record's `signins` takes
  `false`, every source's sign-in off whatever its verdict (`signinsOn`): what an unreadable part
  serves, and so what a reader keeps and reads back whole; the kit can write it too.
- **The tiers keep the copy's numbers**, and so do the sandbox's. A number is a limit, not an
  opening: whether anything runs is the gates' (`outside`, the maintenance gate), which read
  closed when unreadable, and a tier only sizes what they admit; a run past it waits and is
  never refused. So the copy's numbers, the operator's own last ones, bounded by
  `RUNS_CEILING` and `TIER_STORAGE_MAX`, cannot open anything the operator closed. A lowered
  tier written with a typo keeps the previous number until mended, and the page names `tiers`
  unread. Reading no tiers instead would refuse every run and every file write that adds bytes
  (`tier_unread`) for a typo in one number: the stage's outage this PR exists to end.
- **The page for a text that is no record** is its own (`doors/src/control.ts` `unwell`):
  `ControlRead`'s `kept` names it `malformed: "record"` (it was a list holding one sentence the
  page could not tell from a part's name), and the page says the copy's gates are served as they
  were, `outside` included, so a kill written in it closed nothing, and how to kill.
  `canary-clock.test.ts` tests it on a not-JSON text with a copy kept.
- **A hooks gate that did not read, or a copy's, answers `unavailable`** (`inboundGate`), never
  `not_found`. CI on 0f0c29255 failed `doors-live.test.ts`'s "is 503 unread": a record holding
  only `outside` read `inbound` closed (`false`), which the old `inboundGate` answered as `off`,
  a `404`. The test was right: an `inbound` that did not read may be the operator's open
  written with a typo, and a sender told the URL is gone may drop the event or the hook, where a
  `503` is retried and lands once the record is mended. A copy served whole (an outage, or a
  text that is no record) is likewise no word on the record as it stands, so
  `contract/guards/control.test.ts`'s kept copy with `inbound` off now expects `unavailable`.
  An `inbound: false` the record holds readable is `off`, a `404`, whatever other part did not
  read (review 6102149899): a gate the record holds readable applies, a close as much as an
  open, and the mend of another part leaves it off, so a retry would only defer the `404`.

## Research on main 80d132eeb: what each reader did

Every reader parsed by `controlOf` (`contract/src/control.ts`), whole or nothing, through
`readControl` and its own keeper.

| Reader | Missing | Malformed (any part) | Unreadable (KV throws) |
|---|---|---|---|
| Doors (`doors/src/control.ts`, isolate then location cache) | copy dropped; outside closed, owner gate open, inbound off; binding hands `null` | copy dropped; every gate closed (`OUTSIDE_OFF`, `MAINTENANCE`, inbound `unavailable`); binding hands `null`, so each owner's object dropped its copy too | the copy (`kept`), fresh-only acts refused, binding hands none; no copy: every gate closed |
| Owner object (`control-gate.ts`: code mode's tool calls, the lanes' passes; `control_kept`, also written from each binding) | as the doors | copy dropped: runs `tier_unread`, every sign-in `signin_off`, gates closed | as the doors |
| Owner's numbers (`admission.ts` `tiers`, `signins.ts` `switchedOn`) | — | read `control_kept` with `controlOf`: a copy kept before a schema move was no copy (tiers none, every sign-in off) | — |
| Sandbox object (`sandbox/src/control.ts` `#control`, at each start, sign-in and look) | starts nothing (`sandbox_unconfigured`) | copy dropped; starts nothing; renewals on `known` | the copy's numbers; no copy: starts nothing |
| Deploy kit (`deploy.ts`, REST reads, no keeper) | `dark` writes the closed record | `dark`/`routes`' `control` step stops, plan and apply; mode `control` takes only `--replace`; the canary runs without `--closed`; mode `logs` refuses | the run fails on the read |

So one bad byte anywhere in the record, from a hand edit or from a deploy that moved a part's
shape, took every surface down within KV's 60 s, deleted every copy that could have carried the
platform through, and told no one but the Workers' logs.

**The failure modes.**

1. **An operator's malformed write.** The kit writes only a record `controlOf` takes, so a bad
   record comes from outside it: the dashboard's KV editor, `wrangler kv`, or another Worker
   (the checklist: "other Workers can write the KV record"). A typo in one part (`tiers`, a
   switch) has no bearing on the gates; a typo in a gate (`"of"`) is a gate the operator wrote
   but no reader can read; a text that is not JSON holds no part at all.
2. **A schema move like PL1's.** Code that changes a part's shape reads the live record, and
   every copy kept before the move, malformed. The gates did not move. The kit's plan stops a
   `dark` or `routes` run on such a record, but whatever reader version is serving reads it.
3. **KV down.** Served from each copy (built 2026-11-21). A kill flipped during it reaches no
   copy; the edge kill needs no KV (`kill-switch-cloudflare.md`).

**Which acts need a fresh record, and why** (`FRESH_ONLY`, unchanged): an outside client's new
authorization, a new owner's first admit, a new API key and a vendor sign-in each open something
that outlasts the read (a grant, an admitted owner, a key, a vendor session in a sandbox), on a
record that may have switched it off since the copy, or, in a malformed record, in a part the
reader could not read. Handing the record to another reader's lasting state (the binding's
`control`) is the fifth: a doors copy of one age would overwrite an object's copy of another.
Tool calls, `/api`, `/app`, hooks, runs and starts run on the record served: each is bounded by
the gates read with it, and none outlasts a close.

## The design

1. **One reading of a record, a part at a time** (`servedOf(text, copy)`, every reader's). The
   parts are the three gates (`outside`; the maintenance gate, `ordinary` with `canary`;
   `inbound`) and the three optional parts (`tiers`, the sandbox's numbers, `signins`).
   - **A gate** that doesn't read as one of its values reads **closed** (`outside` off, the
     maintenance gate admitting none, `inbound` off), never the copy's: a close written beside
     a bad part takes effect, and no stale open copy stands in for a gate the operator wrote.
     This is the rule `gateClosed` already stated: a gate that can't be read is never taken as
     open.
   - **A sign-in switch** is read as a gate is (review 6102040904): a `signins` that doesn't
     read switches every source off (`false`), never the copy's.
   - **The numbers** (`tiers`, the sandbox's) that don't read are the copy's (none with none
     kept).
   - **A key no reader knows** is named unread and otherwise left.
   - `controlOf` and `parseControl` are the same reading with nothing unread: the kit's and
     the binding's parser, so the kit still writes only a record every reader takes whole.
2. **`readControl` serves it** (`kept`, now carrying `malformed`: the parts unread, or null for
   an outage):
   - read whole: `read`, kept as before;
   - a record read with parts unread: the record served over the copy, logged naming each
     unread part, **and kept**, so an outage after a malformed kill flip keeps the close
     (the 2026-11-21 review's case, now held by keeping, not dropping);
   - a text that is no record (not a JSON object, or past `CONTROL_TEXT_MAX`): it holds no gate
     to read, so the copy serves whole, its gates as they were, as in an outage, and is left as
     it was (`malformed: "record"`; the founder, 2026-11-29); with no copy, `malformed`, every
     gate closed;
   - missing: the copy dropped, as before; KV throwing: the copy, as before.
   A copy is itself read a part at a time, so one kept before a schema move still serves the
   parts that did not move.
3. **What follows**: `requireFresh` refuses the four acts on every `kept` read, malformed or
   outage. `freshRecord` hands the object the text only for `read`, `null` only for
   `missing`, so a malformed read never drops an object's copy (the doors' import binding
   included). The owner's tiers and switches read `control_kept` with `servedOf`. The sandbox
   starts on the copy's numbers. The kit's canary reads the gates as the readers do
   (`servedOf`), so it passes `--closed` to a malformed record whose gates admit no owner.
4. **Who is told (Fact 8)**: every such read is logged at each reader with what it served; each
   refused act answers `503` saying it needs the record read fresh; the kit's `dark` and
   `routes` plans stop naming the record, and mode `control` takes only `--replace`. And the
   founder, who no log reaches: the doors' clock (its ten-minute Cron Trigger) now reads the
   record at each tick (`controlWatch`); while it is not read whole the tick fails and, on the
   clock's paging ticks (twice an hour, `pager.ts` `failTick`, shared with the canary's
   dispatch), Pushover pages the founder with what is served and the mend. Before, a served
   copy would have been silent: serving is what makes the page necessary.
5. **A schema move** writes the record in its new shape first (`control --replace` from the
   tree that moves it), then deploys: the readers before it serve their copies' moved part
   meanwhile, and the deploy's plan stops on a record its readers would not take whole. The
   checklist says so beside the mode.
6. **#5872's review nit** (review 6101907606, `deploy.ts` `controlWritten`): the stop said the
   plan "reads the record as KV then holds it", but the plan's read goes through the same edge
   cache. It now says the plan reads what KV answers then, and to run it again if it still
   shows the record from before the write.

**Checked against the intent.** Fact 8 (fail loudly; a real-looking fallback is worse than a
crash): the copy is the last real record, never a mock; every serve is logged and paged, and
the acts a stale record could wrongly open are refused, so serving never looks like health.
Fact 15: no limit is added; the page rides the clock that exists. Direction 8 (every surface
up with no host): a typo, a schema move or a KV blip no longer takes the platform down; the
page reaches the founder's phone with no host on, and the mends (mode `control` from GitHub,
the edge kill from the dashboard on a phone) need none.

**Rejected.** Reading a not-JSON text for closing words (`"outside":"off"` by pattern): a guess
from broken text. Letting mode `control` write a closing edit onto a record it doesn't take
whole: the kit would write a record no reader takes whole; `--replace` with the dark record
(`deploy/control.json`) closes every gate in one run, and the edge kill needs no KV. Serving
the copy's gates for a gate the record holds unreadable: a typo'd kill flip would stay open.
Serving the copy's sign-in switches, or none (`null`), for a `signins` that doesn't read: a
switch turned off with a typo would stay on (review 6102040904). Closing every gate on a text
that is no record: the founder chose the copy and the page (2026-11-29).

## Behaviour changed on purpose

- A record with a part out of shape (or an unknown key) opens the gates it holds open and closes
  the ones it holds closed or unreadable; its other unread parts are each reader's copy's; the
  fresh-only acts wait. Before, every gate closed and every copy went.
- A text that is not JSON is served as each reader's copy, the copy kept, and paged as such
  with how to kill. Before, every gate closed and every copy went.
- A `signins` that doesn't read switches every vendor sign-in off; `signins: false` is a record.
- A hooks gate that did not read, or a copy's that is off, answers `503`, not `404`.
- The owner's tiers and switches, and every reader's copy in an outage, are read a part at a
  time: a copy kept before a schema move serves its parts that still read.
- The doors' clock fails its tick, and pages twice an hour, while the record is not read whole.
- The kit's canary passes `--closed` to a malformed record whose gates admit no owner; its
  `dark`/`routes` stop says what readers serve. Mode `logs` stays on `controlOf`: it is a
  privacy gate the stage's end deletes, and refusing is its safe side.

## What the recorders show

None differ: no door, route, owner method or migration changes, and the recorders' records
read whole.

## Untangle

Fixed in scope: the record parsed whole-or-nothing where each reader needed its parts (the one
fix behind the stage's closed gates, the owner's copies lost at a schema move and the import's
`null`); a malformed read dropping every copy; `freshRecord` handing `null` for a malformed
read; the record's key lists kept twice (`CONTROL_KEYS`, `CONTROL_OPTIONAL`) and the sandbox's
key names spelt apart from the field names (`SANDBOX_KEYS` now maps them, for the reading and
the kept text alike); `sandboxCeilings` exported with no other caller; the canary clock's paging
cadence and page-then-throw, now `failTick` for both of the clock's watches; the owner-object
spec's `outsideOpen`, a name no code holds (the wakes lane reads `ControlGate`). Left: a
location or object with no copy serves a text that is no record with every gate closed, and
copies differ by location in age (the 2026-11-21 build's "Left", unchanged).

## Owed

- [ ] The watch seen live: after the next stage deploy, the doors' clock ticks without the
  control record's page, the stage's record rewritten first (`place-shapes.md`'s owed operator
  run) (`live:` the next stage deploy).

---

The first build, as it was built; where it says a malformed record closes every gate and drops
the copy, the section above supersedes it.

## control-last-good as built (2026-11-21)

`untangle/control-last-good` builds slices C1 and C2 of the deploy-safety research (section C):
when the control record can't be read, each reader serves the last copy it read well formed and
refuses only the acts that need a fresh one (the founder, 2026-11-21, call 13). Before it, an
outage and a bad write were one case, and both closed every gate.

### The problems found

- `contract/src/control.ts` `readControl` read KV as `type: "json"`: a value that is not JSON
  threw into the same `catch` as an outage, so a typo in a kill flip was `unreadable`. Serving a
  copy on `unreadable` would have kept the platform on after a typo'd flip off.
- Three last-good copies, each its own: the sandbox's `known` and `known_retention` (used for
  any read but a good one, malformed included), the owner's `platform_tiers` and
  `platform_signins`. No reader had a copy of the gates themselves, so an outage closed them all.
- `doors/src/import/index.ts` `tiers` handed `tiersOf(unreadable)`, null, which the owner reads as
  "the record holds none" and deletes its kept tiers (`admission.ts` `keep`): an outage during
  the import wiped the tiers of every owner it touched. `signinsRead` did the same to the kept
  sign-in switches (`[]`), at the doors and in the owner's own lane.
- The kit's `control` mode and the readers parsed by two routes (`parseControl` of a JSON value,
  and of KV's own JSON parse), with no bound on the record's size.

### The fix

1. **A read tells a bad write from an outage** (C1). `readControl(store, keeper)` reads the
   text; `controlOf(text)` parses it (at most `CONTROL_TEXT_MAX` bytes, JSON, `parseControl`).
   A text it refuses is `malformed`, which closes every gate and never uses a copy. Only a throw
   from KV is an outage. The kit's `control` mode checks its live and edited record with
   `controlOf` too, so it never writes a record a reader would read as malformed.
2. **One keeper, handed in by each reader** (C2). `ControlKeeper` (`kept`, `keep`) is the
   contract's. `readControl` keeps each well-formed read's text, written only when it changes;
   a missing or malformed read drops it (review, 2026-11-21: else an outage after a typo'd kill
   flip served the copy from before it, reopening what the typo closed). It reads the copy only
   on an outage, as `{ kind: "kept", control, read_at }`; with no copy it
   is `unreadable`, as before. A keeper that fails is logged and is no copy. The gates read
   `gating(read)`, the record as read or kept.
   - **Doors:** the isolate's memory, then the location's Cache API under one key no route
     serves (`doors/src/control.ts` `KEEPER`, a module-state exemption in `doors/guards/rules.ts`:
     the platform's one record, no owner's). Every doors reader goes through `controlRead`.
   - **Owner:** `SqlKeeper` over the object's own SQLite (`control_kept`, migration 20, not
     exported), its writes quiet units of the write gate (`control-gate.ts` `objectKeeper`).
   - **Sandbox:** the same `SqlKeeper` (migration 4), which replaces `known_retention` (dropped).
3. **The fresh-only acts are one table** (`FRESH_ONLY`), each refused with `staleRefusal`, a
   `503` to retry in a minute, by `requireFresh(read, act)` where it happens:
   - an outside client's new authorization and a new owner's first sign-in (`authorize.ts`);
   - a new API key (`app.ts` `keys`);
   - a vendor sign-in (`owner/src/signins.ts` `signinStart`, mode `in`; a sign-out stays open).
     The owner tells by the binding: a kept read hands no switches.
   - Writing the record's numbers into kept state: `tiersOf` and `signinsRead` hand none
     (`undefined`) on a kept or unreadable read, so the owner keeps its own `platform_tiers` and
     `platform_signins`, and the sandbox writes `known` only from a good read. This closes the
     import's wipe.
   Everything else runs on the copy, of any age: tool calls, `/api`, `/app`, hooks, runs,
   starts. A kill flipped before the outage holds through it.
4. **`CONTROL_TEXT_MAX`, 64 KiB:** a recorded technical ceiling, what each kept copy is costed
   for (the owner's database bound). The owner-bound guard costs `control_kept`; the limits
   audit's worst case is restated (369.8 MB under half, after the rooms).

### Behaviour changed on purpose

- The sandbox starts nothing on a record that is missing or malformed (`sandbox_unconfigured`);
  before, it started on the numbers it last kept. Renewals still run on `known`'s numbers, as
  before.
- During an outage the sandbox starts on the copy last read by any read (a start, a sign-in or a
  look); before, a start's retention was the one the last start handed.
- The owner app's account page shows the tiers of the record its gate read, the kept copy
  included; its sources page shows every sign-in off while the copy is served.

### Left, each with its reason

- The owner keeps `control_kept` beside `platform_tiers` and `platform_signins`. Folding the two
  into the one row needs the binding to carry the record, not its tiers and switches: every
  account binding, its parsers, the recorders and the 170 test bindings that hand `tiers`. Its own
  PR, after this one shows the row in place.
- The sandbox's `known` stays: it holds the numbers last read for renewals through a good record
  that holds none (a different requirement from an outage), and the looks' failure count.
- A location that never read the record, or whose cache evicted it, has no copy and refuses as
  before. During a long outage the copy reaches only the locations that read before it began.
- A version split: a version without the keeper fails closed on its share; this ships at 100%
  before a gradual deploy relies on it (research §3.2).

### Owed

- [x] The owner's `platform_tiers` and `platform_signins` folded into its `control_kept` row,
  the binding carrying the record read fresh instead of its tiers and switches
  (`untangle/owner-control-row`).
- [x] The founder's checklist line: a kill flipped while KV is down doesn't reach a kept copy,
  so the kill that needs no KV is the edge switch (slice B1, `untangle/edge-kill`).

Both were taken by `untangle/control-row` (`control-row.md`): the tiers folded, the switches
owed there; the checklist line written, saying no edge switch exists yet, which it owes.
