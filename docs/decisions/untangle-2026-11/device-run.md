# device-run as built (2026-11-29)

`untangle/device-run`, the owner's and the doors' half of PL5 (ADR-040's placement block,
`tasks.md` Step 5), owed by `device-runner.md` (#5881, the PL5 research) and by
`place-rule.md` (#5879). It makes a paired device a place the rule enumerates, gives a
device run its own lease and epoch and the `away` state, and sends the commands down the
device's link, each with its caller. The research came first (Fact 14) and is recorded here
whole; it shows the egress-host doors are their own PR (below, "The split").

## Research (Fact 14), every source read 2026-11-29, code at #5879's head (f74eee2c6)

### 1. What a device place needs that the rule does not have

- **Presence alone is not a place.** `DeviceLink.present` is a socket open with a recent ping
  (`device-door.md` §3). The desktop app of #5882 keeps that socket with no runner behind it
  (`desktop-pairing.md`: "PL5 adds what its commands need"). A rule that took a present device
  as a place would launch runs at every paired desktop app today, and they would sit until an
  attach settled them. ADR-040 decision 3's condition 4 ("the engine is signed in there") is
  known only from the device's own report. So a device is a place only once it has answered
  its attach's `signin-check`: present, and reported at its current attach.
- **The device's report is whole.** A sandbox's sign-ins are known only from runs there, so
  `choose` tries a named engine whose sign-in is not known and the sandbox's start checks it
  (`place-rule.md`, "What a place knows of its sign-ins"). A device answers `signin-check` for
  every engine whose record signs in, at each attach, so an engine it did not report is not
  signed in there: its sign-in is known for every engine. No try, no flag: `known` is true.
- **Sign-ins by place.** `engine_signins` is keyed `(engine, place)` since migration 36, and
  its `place` takes `device:<id>`. Its cap, `ENGINE_SIGNINS` (64) rows, was the sandbox's one
  place "past every CLI record"; with `MAX_DEVICES` (100) devices it is `(1 + MAX_DEVICES)`
  places times the engines whose records sign in, the bound `client_signins` already uses
  (owner-bound guard, `SIGNING_ENGINES`). The rows are written only for such engines
  (`signinRequest`), let go at the object's start for one that no longer signs in
  (`objectStarted`), and a device's go with its row (a trigger), so the bound is structural.
- **Room** (condition 6): "the device's own capacity setting". The device knows it (its app's
  setting, `device-shell`'s), so it says it in its report; a device has room while its live and
  away runs are fewer. Bound: at most `RUNS_CEILING` (1000, `runs_live_full`), past which no run
  is live anywhere.
- **Its authority** (condition 5): the owner's own only; `choose` already drops every kind but
  the sandbox for a client's run.
- **Its verdicts** (condition 3): each record's `unattended.device` (codex's ChatGPT plan is
  allowed on a device and not in the sandbox, ADR-040 decision 9), read by `allows` with the
  place's kind as now. The device's run takes the record's unattended flags and permissions as
  the sandbox's does: the launch carries `unattended` and the run's config, the same start.

### 2. What rings a run held for a device

`place-rule.md` decision 10 lists a device as "none yet; their places bring their rings".

- **An arrival.** A device becomes a place at its report: that report rings every run held
  for a place (`placeHeldRung`), in its unit. Its sign-ins rows ring too, by migration 38's
  triggers, but a key run waiting only for a place with room is rung by the arrival alone.
- **Room.** Before this PR a run with no room waited `tier_sandboxes` unheld, and the lane's
  `nextWaiting` offered it only while a sandbox had room, a filter computed each pass. A device
  arriving, or freeing room, could never ring it: it would wait for the sandbox though the
  device could take it, and a device full would ring nothing. A filter by the sandbox's room
  cannot know whether the device can take the run (only `choose` knows), and widening it to
  "some device has room" offers again a run the device cannot take, refused at once, looping
  the lane. So room is a hold like the others: `held = 'room'`, set when the rule finds a place
  that would take the run full, and rung by what frees room: a sandbox lease's row gone (given
  back or lapsed), a device run settled, a device's arrival, the tier numbers kept (the
  control record) and the owner's tier. `nextWaiting` loses its room filter: it offers each
  unheld waiting run, and a turn that still finds no room holds it again, so no pass loops.
  The lane still wakes at a live lease's expiry while a run is held for room, as before.
- **Its code** says which place was full first in its order: `tier_sandboxes` for the
  sandbox, `device_busy` for a device, each in the app's words.

### 3. `warm_first`

ADR-040 decision 3: "Within one kind of place, a conversation's next input prefers the one
holding its warm session. Across kinds, the order wins." Read once a kind holds more than
one place (`place-rule.md` owed line): devices are the first. The warm one is the place of the
conversation's last placed run. The owner's `order.warm_first`, else the platform's, puts that
device first among the devices; the rest by when they attached, the latest first (the one
the owner most likely sits at). The preview has no conversation, so nothing is warm there.

### 4. A device run's lease and epoch

- **One a run.** A sandbox's lease is one an authority, shared by its runs, renewed by any
  run's batch, its tokens the sandbox's (`files.ts` `sandbox_leases`). A device's runs share no
  VM and no token: each runs under the device's key and its own secret. So a device run's
  lease is its own row's: a fresh `lease_id`, an `epoch` taken from the one counter every lease
  takes (`file_space.epoch`, `Files.nextEpoch`, which `leaseAcquire` now uses too), and
  `beat_at`, renewed by its batches. A separate lease table would be a copy of the run's
  columns. It counts no sandbox (ADR-040 decision 6): it is no row of `sandbox_leases`.
- **What settles a lease's end.** A sandbox run is settled `lost` when its lease or its own
  heartbeat lapses (`Runs.lost`). A device run whose heartbeat lapses is not settled: it becomes
  `away` (ADR-040 decision 7), its grant kept so its outbox's posts are taken when it comes back.
  It is settled `unknown`, never replayed, only:
  - when the device's report at an attach does not list it (`device_lost`): only a run whose
    epoch is at most the epoch the attach's `signin-check` named, so a run launched after the
    check, which the device's report may not yet hold, is never settled by it;
  - when the device is revoked (`device_revoked`, PL4's `endPlace`, which now takes `away`);
  - when the owner presses Stop (`agentCancel`): an `away` run is settled `unknown`
    (`cancelled`) at once, since its device cannot be told now; a live one is cancelled down
    the link as a sandbox run is through the sandbox, and since its grant goes with the cancel
    its runner cannot post its end, so it is settled `unknown` (`cancelled`) once its own
    heartbeat lapses, never made `away`, and a report that still holds it never renews it (it
    is answered its cancel again; review 6103606635);
  - by the owner's own bound, off by default (Fact 15): `places.away_s`, the most seconds a run
    may be away, past its last heartbeat (`away_bound`). This is the owner's stored choice of a
    window, not the platform's.
  A device run listed with its epoch at an attach goes on (`running`, its heartbeat renewed);
  one listed with another epoch is not the run the object holds, and is settled as unlisted.
- **"Has not happened" read from records.** `away` is read from the run's `beat_at`, as `lost`
  is; `device_lost` from the device's report; the bound from the owner's policy.
- **A device present whose run's heartbeat lapsed** is `away` too: the socket and the egress
  host are different hosts, and a runner may be gone while its app's link is up. Its next attach
  settles it; the device shell reattaches when its runner restarts (owed there).
- **`away` is a run state** (the brief, ADR-040 decision 7): migration 40 makes `runs` again
  with `away` among its states, live and unsettled (its conversation busy, its grant kept,
  counted in `runs_live_full`), never settled twice; and `held` takes `room`.
- **Sandbox time** (`sandbox-time.ts`): a device run ran in no sandbox, so the meter does not
  count it against the owner's sandbox's spans: only a run in the sandbox, or one that never
  ran, is metered.

### 5. The commands, each with its caller

Each is a link frame `{v, type, ...}` beside PL4's `attached` (`contract/src/device.ts`):

| Frame | Caller | What it carries |
|---|---|---|
| `signin-check` | the attach (`DeviceLink.connected`), after `attached` | the epoch the answer fences by |
| `launch` | the admission that placed the run at the device, in its own unit (`Launcher.#admit`) | the run's start, as the sandbox's but for what only a sandbox has (its tokens, network, hosts and route) |
| `cancel` | `agentCancel` and Stop (`Launcher.cancel`), and a report listing a run the object no longer holds live there (a Stop while it was away, a settle while it was gone) | the run |

- **The answer goes up over HTTPS** (ADR-040 decision 8: "Events, MCP, sync and egress go up
  over HTTPS"; the link takes only pings up, `desktop-pairing.md`): the owner door
  `deviceReport` (caller `device`), the device's key its binding. It carries the check's epoch,
  the device's capacity, each signing engine's sign-in (status only, `signinRequest`'s shape)
  and its live runs with their epochs. Each check is answered once: a second report of it is
  refused (`REPORT_STALE`), so a device posting its report in a loop rings the held runs once
  an attach at most (review 6103606635).
- **The order of the halves is the gate** (review 6103606635). A device is a place once it
  reports, and its runs can post only through the egress-host doors. Routed before those doors,
  the report would make any holder of a paired device's key (the desktop app's keychain key
  today, or a stolen one) a place that every run then goes to, each lapsing `away` with its
  conversation busy. So this PR adds the door and no doors route to it: nothing outside the
  object can call `deviceReport`, so no device becomes a place. `untangle/device-egress` adds
  the route (`/device/report`, under `identity.json`'s `/device*`, the device's key its bearer,
  its body bounded at the doors) with the egress-host doors, in one change. A flag that turns
  the report on later was rejected: the order needs none, and a flag is a special case to remove.
- **The launch goes down in the admission's own unit** (review 6103606635). Sent after it, an
  attach could take its check between the run's epoch and the send, and that check's report,
  which cannot hold a launch sent after it, would settle the run `device_lost`. In the unit, no
  check is taken in between: every check a report answers is taken either before the run's
  epoch (and does not judge it) or after its launch went down (and does). A frame sent from a
  unit whose writes are then lost to a crash names a run the object does not hold, which the
  device's next report lists and is answered its cancel.
- **A launch that cannot go down** (the device's socket gone between the rule and the send) is
  put back to waiting, unplaced, as a sandbox's start with no room is, and placed again at the
  lane's next pass: it never started, so it is not `away`.
- **The frames' size.** Cloudflare's limits page states a WebSocket message limit "only for
  received messages", 32 MiB [D1]; it states none for sent ones. A launch is the run's start,
  bounded as the sandbox's (its input by `INPUT_BYTES` or the door's body bound, its servers
  and hooks by their files' bounds).

### 6. `/device*` in `edge_kill.left`, confirmed against the commands

`device-runner.md` §6 asked it again once the commands exist. The commands go down the
owner's own device's socket, sent by the owner's own object running the owner's own runs; the
report comes up the same route under the device's key, which binds only the owner's own
account (`device-door.md`). None is an outside caller's, so `edge_kill.outside`, which closes
the doors whose callers are outside the owner, does not reach it, and `all` still closes it
with every route. **It stays in `left`.** Asked again for when the egress-host doors take the
device's key (the next PR): those are on the egress host, which `all` closes with the
sandbox's and `outside` never covered, so nothing there moves `/device*` either. The edge
kill's `why` names the socket, with its commands, and the poll; the report's route adds its
words with `untangle/device-egress`.

## Checked against the Direction and the founder

- **Placement order** (vendor's agent, then the device, then the sandbox): the platform's
  orders, unchanged; the device is now a place in them.
- **Subscriptions before keys:** unchanged by the device: `plansAt` before `keysAt` at every
  place, and a key only by the owner's policy.
- **Basic steps never need code mode or "always allow":** the device's run takes the record's
  `unattended_argv` and its permissions through the same start as the sandbox's.
- **Rules on the PC are allowed, and the app says so:** the app's "Your computers" already says
  "On your computer, your rule files are editable" (#5882); unchanged.
- **2:** no provider code: a device's verdicts are the records' `unattended.device`.
- **8:** with no device reporting, every run is placed as before.
- **Fact 15:** no new limit: a device's room is its owner's setting; the away bound is the
  owner's, off by default; the report's lists are bounded by structure (below).

## Bounds of what the device controls

| Input | Bound |
|---|---|
| The report's body | no doors route here; its byte bound at the doors comes with its route (`untangle/device-egress`) |
| `epoch` | a whole number, equal to the epoch an unanswered check of a socket of the device named, else refused (`REPORT_STALE`, `conflict`): one report a check |
| `capacity` | a whole number, 0 to `RUNS_CEILING` |
| `signins` | 0 to `ENGINE_SIGNINS` entries, each an engine whose record signs in, once (`signinRequest`) |
| `runs` | 0 to `RUNS_CEILING` entries, each a run id (`RUN_ID`) and a whole epoch, each run once |
| The device's name (`os.hostname()`) | never in a notice; drawn as a data chip in the app |

Owner notices this PR adds or changes are keyed by closed data and quote none of it (#5884's
rule): `place_waiting`'s words for a device are fixed, and name no device.

## The split, by what each part waits on

1. **This PR, `untangle/device-run`:** owed lines 1, 2 and 4 of `device-runner.md`, and the
   carried nit of #5883's review (`devices.test.ts`'s lease).
2. **`untangle/device-egress`:** owed line 3, the egress-host doors (MCP, model calls, events,
   sync and decide) admitting the device's key plus the run's secret, the object resolving the
   run at `device:<id>` under its own lease. It needs this PR's lease; it changes the binder,
   the egress door's identity step, the run's account and the sync's fence, a second door
   surface as large as this one, and it adds the report's doors route with them, so the code
   holds the gate: until it lands no doors route reaches `deviceReport`, so no device is a
   place, and no run goes to one that cannot post.
3. **`untangle/device-shell`**, as `device-runner.md` names it.

## Decided and built, each fix above what it removes

- **A device is a place once present and reported** (`devices.ts` `DeviceLink.places`,
  `reported`; `runs.ts` `#pick`). The socket's attachment keeps its check's epoch and, once its
  report answers it, its capacity; `choose` enumerates those devices for the `device` kind,
  each with its own sign-ins (`engine_signins` at `device:<id>`), every engine's known, its room
  its live runs under its capacity, the warm one first.
  - Removes: `#pick`'s comment and empty branch for a device ("No run can live at a paired
    device yet"), and the sandbox's own sign-in map built inline (`signedInOf`, one for both).
- **A device run's lease is its own row's** (`runs.ts` `admit`; `files.ts` `nextEpoch`, which
  `leaseAcquire` takes its epoch from too). `settle`, `#unplace` and `events` leave a sandbox's
  lease alone for it; `lost` makes it `away`; `next` wakes at its heartbeat's lapse and at the
  owner's bound.
  - Removes: the one counter's increment written inline in `leaseAcquire`, which a device's
    lease would have copied.
- **`away`, and its four ends** (`runs.ts` `lost`, `deviceReported`, `cancel`; `devices.ts`
  `deviceRevoke`'s `endPlace`, which now takes `away` with the live states; migration 40).
- **Room is a hold** (`held = 'room'`, `heldFor`; migration 40's rings). `nextWaiting` offers
  every unheld waiting run; `admit` holds one for room or for a place again at its turn.
  - Removes: `nextWaiting`'s sandbox-room filter, the lane's `tier_sandboxes` break, and the
    refusal thrown for a waiting run's turn with no room, each a copy of the rule's room in a
    second place that could not see a device.
- **The commands** (`devices.ts` `command`, `connected`; `launch.ts` `#admit`, `cancel`;
  `devices.ts` `deviceReport`). The sandbox's start and a device's launch are one `RunStart`. `Runs.waitForSandbox` and the new `launchUnsent` are one
  `#unplace`.
- **The report door** (`contract/doors.json` `deviceReport`, caller `device`;
  `owner/src/reports.ts` `deviceReportRequest`), no doors route to it yet (above).
- **The owner's bound** (`policy-document.ts` `places.away_s`).
- **The sandbox meter** counts only a run in the sandbox or one that never ran (`SANDBOXED`).
- **The app** (`doors/app/app.js`): an away run reads "Your computer is asleep: this run is
  paused. It goes on when your computer wakes." with Stop; a device's place reads "your
  computer" on the preview line (`placeWords`, never the computer's name); the waits and the
  away ends have their words (`device_busy`, `device_lost`, `device_revoked`, `away_bound`).
- **`engine_signins`' cap** goes (migration 40): `ENGINE_SIGNINS` stays the bound of one
  report, out of the frozen bounds; the owner-bound guard counts the rows by structure.
- **#5883's carried nit** (`owner/test/devices.test.ts`): its fixture's run at a device now
  holds a lease of its own, as the admission gives it, in place of the sandbox's lease.

## Rejected

- **A device as a place on its presence alone:** it would launch runs at every paired desktop
  app of #5882, which has no runner yet.
- **A `device_leases` table:** a copy of the run's own lease columns, one row a run.
- **Settling a device run `lost` at its heartbeat's lapse while its device is present:**
  ADR-040 decision 7 names the three ends, and a present socket says nothing of the egress
  host.
- **Widening `nextWaiting`'s filter to a device's room:** it offers again a run the device
  cannot take, refused at once, looping the lane (§2).
- **The report's answer carrying the runs to stop:** commands go down the link; the report's
  answer says only what it did.

## What the recorders show, and why each differs

- **rpc, rv:** the export header's schema is 40 (migration 40); a door is added
  (`deviceReport`); the policy's places table takes `away_s`; a run's state may be `away`, a
  waiting run's hold `room`; the waiting words name the computer as on or not.
- **wire:** unchanged: no doors route is added (the report's comes with
  `untangle/device-egress`).

## How it was proved

- `owner/test/device-run.test.ts` (workerd, the real owner object, the device's socket through
  the binder's upgrade): a present device takes no run until its report, and its arrival rings
  the held run, which is launched down its link under an epoch past its check, with no sandbox
  started and no sandbox lease; its sign-ins are its place's; a stale report and one past each
  bound are refused; the warm computer is preferred, and not with `warm_first` off; a run is
  held for room at a full computer and launched there once a run there ends; a run goes away
  at its heartbeat's lapse, its conversation busy, on again at a report with it, and `unknown`
  at one without it; Stop settles an away run at once and cancels a live one down the link,
  which is settled `cancelled` at its heartbeat's lapse, never away, and never renewed by a
  report that still holds it; the next report is answered a cancel for what the object no
  longer holds; a check is answered once; a run is launched in its admission's unit under the
  epoch its row holds, and a check taken before its launch does not judge it; an away run
  waits 30 days with no bound and is settled by the owner's bound once set; a revoke settles
  an away run and takes the device's sign-ins.
- `doors/test/device.test.ts`: the attach's frames, `attached` first, unchanged.
- The owner's guards: migration 40's pin, its frozen bounds, the export's shape at 40, the
  owner-bound worst case (`limits-audit.md`). The doors' answer-reads guard: the report's
  answer is passed on to the device unread, so its row declares none.
- Mutations, each applied alone, each failing `device-run.test.ts`: a device a place on its
  presence alone; a report settling no unlisted run; a device's run settled `lost` in place of
  `away`; Stop leaving an away run away; the owner's bound read nowhere; no warm computer
  first; a device run's settle ringing no room (migration 40's trigger); a stale report taken;
  a check answered twice; a report judging every run, its check's epoch unread; a stopped run
  whose heartbeat lapses made away; a report renewing a stopped run; a launch never sent; a
  revoke keeping the device's sign-ins. The interleaving review 6103606635 named (a check taken
  between the admission and a launch sent after it) cannot be driven in a test: it needs an
  attach to land inside an await of one door, which nothing orders. The fix removes the await
  (the send is in the admission's synchronous unit), and the fence it relies on is driven by a
  run whose epoch is past the check, which the epoch-unread mutation fails.

## Untangle check

Found and fixed: `nextWaiting`'s room filter, the lane's `tier_sandboxes` break and the
waiting turn's refusal (one hold now); the epoch counter's increment inline in
`leaseAcquire`; `waitForSandbox`'s body, which a device's unsent launch would have copied
(`#unplace`); the sandbox's sign-in map built inline (`signedInOf`); `#pick`'s dead device
branch; the sandbox meter counting a run that ran in no sandbox; `engine_signins`' cap, which
a second place made a hidden link to the number of places; the app's live states spelled in two
places (`LIVE_STATES`); the app's place drawn raw for a device. The diff adds no shim, alias,
copy of a value, one-caller parameter, test-only hook or optional binding: `#unplace`'s hold
and code are its two callers' own.

## Owed

- [x] The egress-host doors (MCP, model calls, events, sync, decide) admitting the device's key
  plus the run's secret, the object resolving the run at `device:<id>` under its own lease
  (`lease_id`, `epoch` on its row), and the sync fenced by it; with them, in the same change,
  the report's doors route (`POST /device/report`, the device's key its bearer as `/device`
  takes it, a native client's only, its body bounded at the doors), so a device becomes a place
  only once its runs can post: `untangle/device-egress`. Done in `device-egress.md`.
- [x] The device shell answers `signin-check` with its report, launches from `launch`, stops
  from `cancel`, reattaches its link when its runner restarts and when its capacity or an
  engine's sign-in changes (a fresh check, since each check is answered once), and sets its
  capacity: `untangle/device-shell`. Done in `device-shell.md`, but for the capacity's setting
  in the app (owed there, `untangle/device-install`).

## Sources

- [D1] Cloudflare, Durable Objects limits ("32 MiB (only for received messages)"):
  https://developers.cloudflare.com/durable-objects/platform/limits/
- ADR-040 decisions 1, 3, 6, 7 and 8; `device-runner.md` (#5881), `device-door.md` (#5877),
  `desktop-pairing.md` (#5882), `place-rule.md` (#5879)

### Schema-43 restore of an away device receipt

The [ordinary regression](https://github.com/TinyAssets/TinyAssets/commit/c37e304bbc5067025b4853fe9f5e99427deb54da) on main 4e6d1ac7 paired and reported a synthetic device, observed the launch frame, advanced past the heartbeat and observed the run away. It generated a backup, lost the Owner, and began restoring that same generation. The restore step failed on the runs check requiring a lease reference on queued, running and away receipts. Two existing controls (production-shaped restore and suspended admission) passed; full platform types passed. The first local worktree lacked shared test files. The next test preflight refused an npm 11 install missing a locked dependency. The full checkout and npm 10 install passed preflight.

A disposable Worker control provided only a new, unissued row reference for queued, running and away rows. Restore finished and the ordinary due jobs drained. The old device was revoked, run_grants and sandbox_leases were empty, the row reference differed from the original, and the receipt still said away. This is an observation of a stuck logical receipt; the control did not establish that the device ran again. Restoring the row and settling its outcome are separate obligations.

Normal device revocation settles live runs via Runs.endPlace; the restore fence marks devices revoked directly, and Runs.lost handles missing sandbox leases separately from device absence. Reconcile those paths before relying on restored device receipts. Check queued, running, away, already-settled and still-waiting inputs, including ordinary fresh work after admission. Preserve the device fence and the open historical-generation decision. The [schema-43 ceiling comparison](https://github.com/TinyAssets/TinyAssets/commit/6b052bf0040a1dc5218aea71c6f75929cad8d706) records the separate live-count constraint.

The four-state Worker regression at `43dd340c` takes a real generation after a device launch is queued, running, away, or already cancelled. It checks the terminal receipt on restore, the absence of the old grant and sandbox lease, and one fresh launch at a replacement device. On the schema-43 runtime the first three failed at row load. The cancelled control passed. Supplying only a fresh unissued row reference allowed restore to finish. One hour later, all three live receipts were away and the cancelled control still had its original outcome.

The device fence staged at `fad03570` uses the existing run settlement at the newly revoked device in the same unit. An ordinary revoke, a helper replacement and restore now share that operation. In isolation 38 device tests and full platform TypeScript passed. Two restore controls passed and the three live restores still failed at the earlier row constraint. Combined locally with the schema-35 row loader adapted to all three current live states, all four restore cases passed, including a fresh replacement launch in each case. A separate large Worker fixture seeded 1,000 away receipts on one device. The combination restored them, settled all 1,000 unknown with the device-revoked reason, and left zero run grants. That fixture had no later waiting row. The earlier large run stopped at the test timeout preflight before setup.

The row loader is still experimental on schema 43. The current first-party handoff cases at `2baaedfe` show why a shared live-row change alone cannot settle recovery. The ceiling and historical-generation forwarding decision are separate.

### Selecting a generation from before device execution

A local schema-43 Owner and a device socket exercised three pin choices. The generation held a waiting device-only run. The first device then received the launch and the Owner accepted its successful end. Releasing the pin preserved that result. Wiping and undoing to the pin's fresh generation also preserved it after pairing a replacement. Selecting the earlier waiting generation after the wipe sent the original run ID to the replacement under a different lease. Its exit code 7 replaced the earlier success with a failed receipt. All three observations passed on the restore-schedule candidate at `3b329632`. The original device was revoked and the restored Owner had no run grants or sandbox leases before the new pairing.

In two separate Node 24 desktop controls, a synthetic command wrote once while its completion was awaiting delivery. After the terminal post was acknowledged, a new launch for the same run on a different lease wrote a second time, both on the same DeviceRunner and after reopening it. The Owner socket test and the native command tests used separate fixtures. A newly issued lease and an empty grant table establish that the prior authority is gone. Neither records whether the command already executed after the selected cutoff.

Keep the historical-generation decision open. The active-device fence settles rows that still identify their prior device. A saved wait has no such placement. Compare the three pin choices on this branch and alongside the live-row loader, including a newly submitted run after recovery.

The [permanent Owner regression](https://github.com/TinyAssets/TinyAssets/commit/d7abea747fbcc92186d2a6ac8fdf2cc2cd147874) drives a fresh submission through the device socket after each pin choice. Release and undo passed. Selecting the earlier wait failed because the newly paired device received both the completed run ID and the fresh one. The initial release control had assumed that the old socket stayed available across the pin. Reattaching the original paired device before the fresh submission corrected that control. With the experimental unissued row references for all three live states, six restore cases passed and only the same duplicate dispatch failed. Full platform types passed on each candidate.

The [native runner regression](https://github.com/TinyAssets/TinyAssets/commit/300f8a1283a9276cafe9fb798bb8ba20b9b8400d) holds the loopback response to the terminal post. While that response is pending, receiving both the identical launch and a different lease for the same run leaves the original execution in place. The synthetic command wrote only once and its end was acknowledged. All 48 tests in the desktop runner file passed standalone and alongside the experimental loader.

The two exact socket frames from the schema-43 Owner's older-wait case also reached the local native runner. The synthetic command executed twice on the same desktop layout and on a clean replacement layout, two passing observations. [The historical writer and reader comparison](https://github.com/TinyAssets/TinyAssets/commit/beea919fee86d51f6099ff7847dfb96fc2ff6caf) repeats that check across schema 42 and the experimental schema-43 reader. ADR-040 decision 7 already describes recovery of a sleeping device under its existing epoch. That live-device evidence ends at a different boundary from selecting an earlier Owner generation after its work completed.

The [acknowledged output regression](https://github.com/TinyAssets/TinyAssets/commit/0698b507a361a881a56c5f0f1160f56b9643213d) captures a device result before any exit. The combined loader passed the ordinary Worker test. Undo retained the output and frame sequence, returned an unknown outcome with device_revoked, left the exit code empty, and carried forward neither a lease nor a grant. In the three-cutoff comparison the ordinary reader passed the waiting and completed controls and hit its lease constraint on the active receipt. The combined reader passed all three. The first standalone invocation of the new permanent case timed out at Worker startup. Concurrent typechecks of that test exited 137 on both candidates.

All 79 desktop guards passed on both earlier candidates, including the 48 runner tests. Across the [same-Owner backup representations](https://github.com/TinyAssets/TinyAssets/commit/40568623ebbbc24d31b6cb0a914a7017dfe12204), preserving acknowledged output at the selected cutoff leaves a separate question about execution after that cutoff. Historical forwarding and the treatment of an earlier wait remain open.

The standalone retry of the permanent acknowledged-output case reached the active-row lease CHECK and failed there. An additional local Owner Worker drove two separate native runner processes through the original device socket frame and the replacement frame for the same run. Each runner spawned one synthetic command in its own test layout. The Owner accepted the first runner's result and exit 0 as succeeded. After loading the earlier waiting generation, with no restored grant, a new pairing launched the identical run ID under a different lease. The Owner accepted that second command's different result and exit 7 as failed. Distinct runner and command process IDs were checked. Both native tests and the Owner test passed. Earlier attempts returned 599 from the test's fake outbound service and timed out at Worker startup. This comparison used a local service binding with synthetic commands. The broader restore file on the three-pin-choice test revision d7abea74 finished with 58 passes, four failures and one skip standalone. Queued, running and away device rows hit the lease constraint. The combined candidate passed 61 with one failure and one skip. Both candidates failed the earlier waiting-pin case by dispatching the completed run a second time. The acknowledged-output regression added later in 0698b507 was checked separately above. Full platform types for that later regression passed on both serial retries after the two parallel checks exited 137.

### Settled receipt retention after a waiting cutoff

The Owner keeps the latest 2,000 settled run receipts. On the staged device regression source (0698b507), two local Worker histories saved a device-only wait, accepted its successful exit, and placed a second successful run in the same conversation. After device revocation, 1,999 ordinary submissions and cancellations in that conversation brought the later settlements to 2,000. The original success was still readable just before the last cancellation and absent afterward. Exactly 2,000 settled receipts remained. The selected backup still predates both executions.

Two separate fixtures seeded the 1,998 intermediate settled rows and crossed the same boundary by ordinary cancellation. Searching every exported logical table immediately afterward found zero rows containing the original run ID in these fixtures. The conversation had advanced to its next successful run. These results concern a device command with no other application side effects. An absent receipt in the current Owner cannot establish that an earlier wait never launched.

All four warm wipe attempts failed with SQLITE_LOCKED while dropping tables, after the pin wrote its fresh backup. The Owner stayed admitted and refused restore begin. That failure precedes loading either backup. Recovery after eviction and the source of the outstanding SQLite read require separate checks.

After eviction and reacquiring the Owner stub, both full histories completed the wipe and restored their selected generation. Undo selected the fresh pin, where the original ID had aged out. Only the independent fresh command launched. Loading the earlier wait dispatched the completed ID and the fresh command. The first two attempts to check this kept the aborted RPC stub and stopped before the wipe. The [permanent regression](https://github.com/TinyAssets/TinyAssets/commit/a1ac68528d5e4a6bffeeae072e6dea8938031ddd) reaches the retention boundary by ordinary submissions and cancellations, reopens the Owner, verifies that the fresh control launches, and requires the older ID to stay quiet. Of the four selected Worker cases, two passed and two failed standalone. Both failures observed the extra launch, with and without its success receipt still in the live Owner before restore. Full platform types passed.

Combining the [existing bounded base and log readers](https://github.com/TinyAssets/TinyAssets/commit/c5895de9d53bb7cd0cdfbd1fe02cbc9f53016e12) with the device branch allowed both full histories to wipe on the same warm instance. Those two Worker comparisons passed, including the expected dispatch sequences for both selected generations. The four selected permanent cases on the combined reader still returned the same two passes and two failures. Releasing the SQLite reader solves the observed table-drop failure. Selecting the earlier wait still needs launch evidence that outlives its receipt, or a decision about how to handle an unknown outcome.

Full platform types also passed on the combined device and bounded-reader candidate. Two subsequent [schema-42 fork controls](https://github.com/TinyAssets/TinyAssets/commit/cd67d2f9a881372f06820d69fd03ed0dbf399643) verified that the same surviving schedule row can follow cancellation before delivery or an acknowledged successful execution.

The [owner app move candidate](https://github.com/TinyAssets/TinyAssets/pull/5911) at 43bb872c was checked separately. A local Worker made a device eligible for an explicit move while the ordinary attended order omitted it. The owner session moved the waiting run onto the paired device and received a queued receipt. The device socket received the launch frame and sent no execution response. The actual app rendering functions, given that same receipt, produced “Starting on your computer” in the run line and “Moved: it runs on your computer now.” in the move notice. A separate native desktop test passed for a delivered launch refused before sync because the engine was absent. The first Worker fixture allowed automatic device placement, which took the run before the explicit move and correctly refused the move. An earlier checkout stopped at the dependency preflight. The isolated final Worker, native desktop and rendering checks passed. The two display paths need consistent wording for queued moves. A delivered frame and its displayed place cannot establish whether a command executed after the selected restore cutoff.

### A replacement runner after a missing terminal reply

Three local Workerd cases drove the Owner's device launch frame through a native Node 24 runner. One process stopped during sync before its synthetic command began. In the other two cases the command wrote a completion marker once and exited zero. In all three cases the first heartbeat reached the Owner. The test forwarded the terminal post to the Owner in one completed case and withheld it in the other. Neither completed runner received the acknowledgment. Each native runner still reported the run at the original lease epoch before its process ended.

A fresh process reopened each same device layout. All three reported an empty live-run list and sent no run events. After the Owner received the report, only the previously received exit gave a successful receipt. Both the command that never started and the command whose exit never reached the Owner gave `unknown / device_lost` and a null exit. All three receipts survived pin, wipe and restore without a run grant. A delayed copy of the withheld terminal post was refused on both sides of that restore. The two earlier completed-command controls also passed independently. This comparison used the actual runner with a local synthetic command and a loopback service for its network.

The [ordinary regression](https://github.com/TinyAssets/TinyAssets/commit/2f04221c6c2516fa857a5dca7319c82ca645a7b8) covers both terminal-delivery histories through the Owner's event, reattach and restore entry points. Both cases passed alone on this branch and in combination with the bounded cursor readers. Both full platform typechecks passed. The first pair of checks on each candidate expected the same refusal after restore. While the old pairing exists the event door reports that the run ended. After the wipe the old pairing is absent. The corrected regression checks both reasons and the resulting receipt.

The absence of a run from the replacement runner's report establishes what that process currently holds. A missing terminal post leaves the Owner unable to infer whether the command finished. This evidence leaves the disposition of an earlier waiting generation open.

### What the native device retained

On Linux, a native Node 24 runner started a bounded synthetic command and reported its run ID and epoch while it was still executing. After that runner process was terminated, a fresh runner on the same layout reported no live runs. The Owner accepted the report, settled the run as `unknown / device_lost` and had no run grant left. Only then did the test let the original command finish its local file write. Its observed child process ID matched the one seen before the runner exited. The later generation restored the same unknown receipt. An independent cancellation control delivered the Owner's cancel frame to the still-running native runner. Its command ended with exit 143 and produced no completion marker, including after release of the same test condition. These tests exercise a local Linux process tree and synthetic commands. They do not establish the process manager's behavior on another platform or the termination of an already submitted external action.

Six independent local layouts then started with a different warm-up run. A fresh Node process handled every subsequent idle report or launch. The target was the actual schema-42 socket frame used in the [historical comparison](https://github.com/TinyAssets/TinyAssets/commit/b5196f5395116920997afe693fea9bb48b145b5d). A test witness outside the device data directory counted distinct command processes. A successful exit was acknowledged before each comparison. On the first target launch in all six layouts the content hashes, relative paths, file and directory modes, and symlink targets for all 26 entries under the app's data directory matched the immediately preceding idle control. Both logical mirror tables also matched. The command count nevertheless increased by one. Every subsequent idle report listed zero live runs.

Five of the layouts also ran an unrelated command and then the target again. Some later comparisons changed the mirror database. The only differing row values in those five layouts were file modification times in the mirror's `files` table. No inspected path or file content contained the literal target run ID. This comparison used a synthetic CLI that touched no user workspace file. Filesystem timestamps outside the mirror, OS logs and other engines' own records were outside its scope. Under this workload, the retained app data alone cannot establish whether to replay the earlier waiting generation.

### A cancel delivered to the old link

Two Linux Workerd and native runner controls started the same kind of bounded synthetic command and observed its PID. Both Owners issued an ordinary cancel and the device socket received the cancel frame. In the delivery control the native runner handled it, reported exit 143, and its command wrote no completion marker even when the test allowed it to finish. In the other control the runner process had already ended when the frame reached its socket. After the replacement runner reported zero live runs, the Owner held `unknown / cancelled` and no run grant. The original command then wrote its completion marker. Pin, wipe and restore preserved the unknown receipt in both controls. Acceptance of a cancel and its delivery to a socket do not establish that the runner handled it.

The [extended ordinary regression](https://github.com/TinyAssets/TinyAssets/commit/1ede48d33c701d90eb50f60ea1fdcad7c79bf71b) covers a missing exit after cancellation alongside the received and missing exits. All three cases passed standalone and with the bounded cursor readers, as did full platform types on both trees.

In a separate heartbeat-loss control the Owner entered `away` while the original device command could still execute. The command finished its local write while the Owner continued to report `away`. The replacement runner then reported no live runs and the Owner returned `unknown / device_lost`. The actual agent-page status text selection on main `4e6d1ac7` and [the place UI candidate](https://github.com/TinyAssets/TinyAssets/pull/5911) at `43bb872c` was exercised with the three real receipts from this check. Both said the computer was asleep and the run paused for `away`, and prefixed `unknown` with “Stopped, outcome unknown”. The Owner had observed heartbeat loss or a replacement report. The native controls establish that neither observation proves the local command stopped. The running receipt displayed as running on both versions. These were six checks of the app's status-text path, without a browser or a live device. The status copy still needs reconciliation with the Owner's evidence.

### One available place after device runner loss

A local Workerd Owner made two ordinary submissions to a Linux device advertising one place. While the first runner was live, the second submission returned waiting and the socket carried only the first launch. After that runner process was killed, its command child survived. The replacement runner used the same device directory and reported one place and zero runs. Owner settled the first receipt as `unknown/device_lost`, removed its grant, and sent the waiting run to the replacement.

An independent process witness saw the original child and a distinct second child alive together. The replacement listed just the second run. Both commands wrote their own completion markers after release. Owner accepted the second run’s exit under its own binding and kept the first unknown, including after pin, wipe and restore. One focused Workerd/Node 24 case passed. This verifies the admission consequence of a missing device run on Linux. An empty reconnect report can free logical capacity while the original command still occupies the device. Physical capacity recovery and durable evidence of command termination remain open.

### Restoring a receipt whose device was revoked in an earlier generation

A local schema-43 Owner equipped with the fresh unissued reference for live rows and the earlier restore fence completed a restore, then wrote another ordinary backup. Both generations used schema 43 with the stock forwarding rule. The second contained a queued run and its already-revoked device. A separate mixed-version writer starting with the schema-42 running cutoff wrote a schema-43 generation containing the same combination with an away run. The intermediate builds were disposable. Production exposure has not been established.

The staged reader originally settled runs only on devices it marked revoked in that restore. It skipped both previously revoked devices. After admission and a replacement pairing, the original receipt was still away after seven simulated days at the default settings. An explicit revoke of its retained device then settled it unknown. The first explicit-revoke control used the wrong test binding and stopped after the seven-day assertion. It passed with the ordinary owner binding.

The [device fix and two regressions](https://github.com/TinyAssets/TinyAssets/commit/01d7f30fb8f1420164cb0f548462fb3747f0ba50) keep the earlier revocation time and give existing settlement every ID in the saved device inventory. Pairing caps that inventory at 100. The old implementation returned only the newly revoked ID in the device regression, and the public combined restore returned the original receipt as queued. The corrected source passed all three standalone device cases and full platform types. With the staged live-row loader it passed nine selected device and restore cases and full types. The first combined typecheck exited 137 and passed on its serial retry. The native schema-43 generation then restored as unknown with reason `device_revoked`, zero run grants and zero sandbox leases. Its old callback was refused. The replacement completed a fresh run.

The standalone public restore regression still fails before settlement at the active-row SQLite constraint. On unmodified main `4e6d1ac7`, an independent same-schema control confirmed the same failure before the fence. That control initially stopped at dependency preflight and then at a missing test import. It passed its expected-refusal assertion after both corrections. Reconcile the live-row loader with device revocation before integrating these changes. Earlier waiting generations and physical evidence of launch or termination remain separate open questions.

## Cancellation before the first device launch

The [two waiting runs regression](https://github.com/TinyAssets/TinyAssets/commit/806ef46d01cc8bc86584ebf6d10948434e099531) saves a generation with two waiting submissions in separate conversations. No device has attached. The owner cancels one run and still reports the other waiting before pinning that generation. Releasing the pin and undoing to its fresh generation each dispatch only the pending sibling. Choosing the earlier generation dispatches both. The permanent expectation that the cancellation survives this choice is open. A separate local observation checked both exact IDs and their counts in all three histories.

The three Worker cases had two passes and one failure both on this branch and combined with the [restore page and reporting stages](https://github.com/TinyAssets/TinyAssets/commit/0abf985bcba371fe08edd1f0a3ccfe34ea5e15ba) on main `d65c2413`. Full platform types passed on both. The ordinary check initially stopped on a missing workspace dependency before any tests ran. The local checkout then used the matching locked dependencies. Both restore paths had zero grants and zero sandbox leases before the replacement device attached. A record of prior command entry alone cannot distinguish these two waits. Neither reached a device before the cutoff or before cancellation. Any decision about preserving later cancellations must also account for the sibling still owed its first launch. These local dispatch observations change no runtime behavior or forwarding policy.

The same three cases using [main's runtime](https://github.com/TinyAssets/TinyAssets/commit/d65c2413bff017621aa6db25eeced242ff8ec6d2) also had two passes and one failure. In a further local Workerd check the pin's fresh root existed after the wipe. After selecting the earlier generation, admitting the Owner and draining the due work, no objects from the fresh generation remained in that namespace. The selected root remained. Reopening the Owner and attaching a replacement sent both exact IDs once.

A second local check selected the same namespace and generation twice on one Owner. Between the two restores, it cancelled the opposite sibling before pinning. Each pin wrote a distinct undo generation. After each restore, cleanup and eviction, both IDs read waiting with no grants or leases and the corresponding undo objects were gone. Neither run had ever been sent to a device. After the second restore both IDs reached the first connected device once. The two cases address this specific source of evidence. They do not establish what an external system might have recorded, or choose how a rollback should treat later user intent.

The [fourth control](https://github.com/TinyAssets/TinyAssets/commit/a41ee6a506c2522822c55f5c081adc880b3e96b4) opens the selected backup, cancels a wait while it is in progress and completes that same generation. Its cancellation survived restore. On both the ordinary branch and combined candidate the four choices had three passes and one failure, selecting the generation whose cutoff preceded the cancellation. Full platform types passed on both. Two supplemental cutoff checks passed. When the first root write was interrupted before storage and cancellation came after the cutoff, finishing that same generation still left both jobs waiting to launch. Backup start and root storage times alone cannot classify a cancellation.

The wider device and pin filter at `806ef46d` had eight passes and eight failures standalone. Five refused live rows on the lease constraint. Three dispatched an old waiting ID after selecting the earlier generation. In combination the same filter had 16 passes and three failures, all three concerning earlier waits. Two duplicated a formerly successful dispatch with its receipt retained or expired. One first dispatched the job its user had already cancelled. The wider filters ran before the fourth focused control was added. No launch authority, rollback policy or generation compatibility changed.

### A client retries a submission made after the selected cutoff

The [three pin choices](https://github.com/TinyAssets/TinyAssets/commit/fc7c8d39b1fb92d2cb3ba6a0c55299b50127ff08) use the same owner, agent, message and client_send_id. The first device acknowledged a successful exit. A retry before pinning returned that exact receipt. Releasing the pin or selecting its fresh undo generation kept the receipt and produced no second dispatch. Selecting the backup made before submission left no run to reconnect. When the caller repeated the request, the replacement device received a new run ID. No previous run grant or sandbox lease was restored.

The three choices passed twice and failed once on each of the ordinary branch, the combined restore candidate and [unchanged main runtime](https://github.com/TinyAssets/TinyAssets/commit/d65c2413bff017621aa6db25eeced242ff8ec6d2). Adding the three previous completed-wait cases gave four passes and two failures on both staged candidates. Full platform types passed on both after using the existing completion fixture. The initial standalone test and typecheck referred to helpers absent on that branch and did not establish runtime behavior.

Five additional local Worker checks observed the branch taken on retry. With a cutoff before submission, a request that omitted conversation_id received both a new run ID and a new conversation. With a cutoff during the wait, reconnect sent the original ID before the caller retried. With a cutoff after success, reconnect sent nothing. A further identical call in each history produced no additional launch. In a named conversation retained across restore, repeating the request launched a different run in that same conversation. If the selected backup predated the named conversation, the same request was refused with `no_conversation` and sent nothing.

The [contract audit](https://github.com/TinyAssets/TinyAssets/blob/d65c2413bff017621aa6db25eeced242ff8ec6d2/docs/decisions/untangle-2026-11/stage-batch-4.md) bounds retry identity to the time the run record is kept. The permanent failure records the open cross-restore case. A history indexed only by the old run ID cannot classify a submission that has yet to receive its replacement ID. These checks used an explicit caller retry. They do not establish an automatic UI resend or select a longer retention period, a durable evidence store or a generation-forwarding rule.

The full combined Worker run with the three new choices had **98 passes and four failures**. All 11 changelog cases and 87 of 91 restore cases passed. The earlier wait dispatched its original ID after completion with the success receipt either retained or expired. Another earlier wait dispatched a job cancelled without ever reaching a device. The fourth failure needed an explicit retry after restoring a generation that predated submission and dispatched a different ID. No release or fresh-undo control failed.

A local control selected the same sealed generation twice on the same Owner. At the first restore the request had never been made. After it finished successfully, the second restore selected the identical backup. Both restores started with no run rows, grants or sandbox leases. The identical request reached the attached device once on each visit under different IDs. Two distinct undo generations had been pinned. On each visit another retry before any restore returned that visit's successful receipt without another dispatch. Inferring previous execution from the selected generation alone would give the same answer to a genuine first use and a replay.

A separate no-restore check returned the old successful ID just before ordinary retention displaced it. With the receipt gone, the same caller and message started a different ID. [The shared tool description](https://github.com/TinyAssets/TinyAssets/commit/a772c9c61657ee3c11e89df5f73bfb8b062d1aba) now describes the existing retention boundary on its independent branch. Neither change chooses a historical forwarding policy or restores previous authority.

### Opposite terminal receipts for one caller request

Two [ordinary Worker cases](https://github.com/TinyAssets/TinyAssets/commit/e614d3c7e9cceb9fbb7c555a65d9035562ecd6be) used an identical caller request and a backup taken before its first submission. One history delivered the original run and recorded exit zero, then cancelled the replacement while it waited. The other cancelled the original while it waited, then delivered the replacement and recorded exit zero. A retry while each receipt was present returned that history's own ID. Restoring the pre-submission generation between the two submissions produced distinct IDs in both cases.

After the rewind, the first pin's undo generation was absent from the Owner's list and an explicit pin of it was refused. An earlier test assumption that it could be selected there failed twice standalone and twice combined. This says what the live Owner offers, without inferring physical deletion. The second pin used the listed earlier generation and created its own undo. Restoring that undo retained the second ID and its own outcome, omitted the first ID, and loaded no run grants or sandbox leases. An identical caller retry returned the second ID without dispatching another run to an attached device.

Both permanent cases and full platform TypeScript passed on the ordinary branch and on the combined restore candidate. The combined test initially did not start through the missing Vitest launcher link. Invoking its installed Vitest entry directly ran the checks. The earlier 98 passes and four failures still describe the preceding combined file. These comparisons do not select a durable launch-evidence store, promise retention of an undo outside the restored inventory, or settle the old-generation forwarding decision.

The completed combined run with [both terminal histories](https://github.com/TinyAssets/TinyAssets/commit/e614d3c7e9cceb9fbb7c555a65d9035562ecd6be) had 89 passes and four failures in the restore file. All 11 change-log cases passed in a separate invocation on the same tree, for 100 passes and four failures. An initial file filter misspelled the change-log filename, so the first invocation exercised only the restore file. The four failures were the waiting cutoff after a cancellation, the waiting cutoff after success with the receipt retained or expired, and the explicit retry of a request missing from the cutoff. Both opposite-outcome checks passed. Release, fresh undo and later independent submissions remained controls. No production behavior was changed.
