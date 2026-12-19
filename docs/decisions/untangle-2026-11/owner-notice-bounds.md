# owner-notice-bounds as built (2026-11-29)

`fix/owner-notice-bounds`, owed by `owner-notice-agent-text.md` (#5884). Seven of the owner's
notices carried no agent text but were bounded by a run, a call or a write rather than by data.
And a `once` notice was never told again once kept, though its cause cleared and came back.

## Research (read 2026-11-29)

### What the owner reads, and where

- Notices are read in one place: the app's Home (`doors/app/app.js` `home`). It draws the whole
  kept list (`noticeList`) under "Notices", oldest first, each its type, words and date. No
  push, badge, unread count, mail or MCP tool reads them: `noticeList` is the one door, owner
  only. Notices hold no read or dismissed state (`notices.ts`: a type, a detail, a time,
  `said`).
- Home draws every waiting card above the notices, under "Waiting for you", each with its
  answer's buttons (`waitingCards`: action requests, policy proposals, agent registrations). So
  a card's notice is a dated line saying a card was filed, and the card itself is the to-do.
  The asker's refusal (`held_for_owner`) or `approve_url` carries the card's page.
- The ring keeps the newest `NOTICES_KEPT` (1,000). A notice told once a run, a call or a write
  is one row each time, so a full grant's runs can fill the ring with one kind and push every
  other notice out of it. That is what "bounded by an event" costs the owner.

### The seven, one by one (`owner/src/`, at main after #5884)

| Notice | Told | Its detail | Bounded by an event because | What the owner needs |
|---|---|---|---|---|
| `action_request` (`actions.ts` `decide`) | `add`, at each card filed | asker, act, door, the card's page | the card id: a call that evicts the oldest card (`#room`) files a new card and notice. And the door: for a run's CLI tool call it is the tool's name its hook reported (`decideTool`, any `[A-Za-z0-9_.:-]{1,256}` a rule's pattern such as `mcp:gmail:send_*` matches), and an agent's `mcp.json` names its servers: VM text, found here | that the asker asks to do the act; the card, its door and request are on Home |
| `policy_proposal` (`policy.ts` `propose`) | `add`, at each proposal filed | "Your agent" or "An app you connected", the card's page | the card id: each proposal evicting the oldest files a new one | the same |
| `agent_registration` (`registrations.ts` `propose`) | `add`, at each card filed | fixed words, the card's page | the card id: a client proposing again replaces its card | the same |
| `vendor_limit` (`runs.ts` `events`) | `add`, once a run the limit first meets | agent, engine record's name, credential kind, the VM's reset as a date | the reset: any number the VM's batch states is a new detail | which agent and engine wait, and whether until a reset or a served run. Each held schedule's next run is the reset (`#hold` sets `next_at`) |
| `signin_required` (`launch.ts` `#start`) | `add`, at each start the sandbox answers so | agent, engine record id, "your own" or a client's `HEX64` | only the start: the detail is data already | where to sign in |
| `signin_lapsed` (`signins.ts` `signinReport`) | `add`, at each lapse reported | engine record id, and a client's `HEX64` | only the report: the detail is data already | where to sign in again |
| `agent_gone` (`policy.ts` `agentGone`) | `add`, each time an agent the policy names goes | agent, closed clauses, the owner's own place names | only the write: an agent whose name keeps places is made and deleted again | which agent's settings went and which stay |
| `sync_ignore_changed` (`files.ts` `syncIgnoreChanged`) | `add`, at each change | outcome, the writer, three closed clauses, and the sync agent's counts of files held back | the counts: the sandbox's numbers, each a new detail | who changed the list, and whether it holds files back, with changes. Each sync reports which and how many |

A card's notice is not bounded by the card limits: it outlives the card (answered, evicted,
swept by a new generation), and nothing deletes it. Tying the notice's life to its card would
need a delete on every way a card ends, in three modules: a hidden link each.

### When a repeat is news again (leading products)

- **A dedupe key, reset when the cause resolves.** PagerDuty's Events API joins an event to the
  open alert with its `dedup_key`; "Once the alert is resolved, any further events with the
  same `dedup_key` will create a new alert" (docs.pagerduty.com/developer/send-alert-event).
  In Sentry, a resolved issue's next event marks it Regressed
  (docs.sentry.io/product/issues/states-triage). Both need a resolve: a person's act, or a
  signal that the cause ended.
- **A dedupe window.** Prometheus Alertmanager groups alerts by labels. While nothing changes,
  it repeats the last notification after `repeat_interval` (4 h by default), and
  `send_resolved` tells the end (prometheus.io/docs/alerting/latest/configuration). That is a
  constant to choose and defend.
- **A read state.** A thread read, then active again, is unread again (GitHub's
  notifications, mail clients). It needs a mark the person sets, and so a control to set it.
- **A collapse key.** Android's `notify` with an id already posted replaces that notification
  in place. Its `setOnlyAlertOnce` alerts only "if the notification is not already showing",
  and `cancel` ends it (developer.android.com, `Notification.Builder`). APNs' `apns-collapse-id`
  shows notifications of one id as one, the newest. One is kept a key, the newest telling in
  its place, and "only once" saves a sound, a vibration or a banner.

## Decided

1. **Two kinds of notice, each told the way its cause recurs** (review 6103679726's Important
   1 split round 1's one rule, which re-dated a state at every run that read it).
   - **An event that recurs** (`Notices.once`, `refused`): a run refused, a card filed, a lapse
     reported, a model call billed past its hold. Each repeat is the event again, so it takes
     the kept notice's place, newest and dated then: the collapse key (Android's `notify` on a
     posted id, APNs' `apns-collapse-id`). Home reads the list whole, with no sound, badge,
     unread count or push, so "alert only once" saves nothing, and a repeat is told by its
     place and date. A cause that clears and comes back weeks later is told then: an agent
     disabled, enabled and disabled again (`notices.test.ts`). `once` and `refused` are one
     rule (`#keyed`), and `refused` also keeps `said`. A repeat costs a delete, an insert and
     two change-log lines, once an event, each of which already writes its own unit.
   - **A state that holds** (`Notices.state`): the model an agent's runs are given, a model
     no entry ranks, a preference unmet, why a run waits, servers or commands left out of an
     agent's runs, a version of the instructions an app cuts, a connection's listing. Each is
     read where it is decided, often at every run, so a repeat is no news. One notice is kept a
     type and subject (the agent's runs of a kind, the path, the connection, a prefix of the
     detail): the same state again writes nothing and keeps its
     first date; another state takes its place, newest; and a state read gone lets its notice
     go, so it is told again when it comes back (PagerDuty's resolve, Android's `cancel`). Its
     writes are bounded by the state's changes, not by the runs that read it. The clear is
     the same call as the tell (`detail` null), made where the state is read, so it needs no
     path of its own.
   - **Rejected: a cause-cleared reset for events** (PagerDuty, Sentry). An event's cause ends
     in its own way (an agent enabled, a file fixed, a sign-in made), each a code path to find
     and a call to add, and a missed one is silent. A repeat of the event is its own sign.
   - **Rejected: a window** (Alertmanager's `repeat_interval`). It is a constant with no reason
     of the owner's (Fact 15), and a repeat inside it is still not told.
   - **Rejected: a read state.** A mark the owner sets needs a door and a control in the app,
     a surface the direction does not build (Direction 3: no notification settings).
   - **Rejected: one state notice an agent kept a type and detail, as `once` was.** A state
     that moves A to B and back to A keeps A's first notice, dated before B's, so Home reads B
     as the newer: a subject's one row is what says which state holds.

   **Every keyed notice against the three rules** (review 6104188768's sweep):
   - **(a) Subject:** the full key of what decides it, matched to the code that decides it.
   - **(b) Words:** true for how its kind dates. A state keeps its first date; an event is dated at its latest occurrence.
   - **(c) Late units:** no late unit tells a superseded value over a current one.

   | Notice (`owner/src/`) | Kind | (a) Subject, and what decides it | (b) Words, as dated | (c) Late units | A write when |
   |---|---|---|---|---|---|
   | `model_chosen` (`runs.ts` `open`) | state | the agent's runs of a kind (`runsOf`: agent, attended or unattended, an outside client's sandbox), as `#pick` takes `unattended` and `origin`. Its other inputs are the agent's file and the owner's ranking and policy, which move the state when they change. A conversation's `warm_first` only orders the owner's computers, each worded "your computer" (`placeWords`) | "its runs are given ...": true while it holds | told in `open`'s own unit, with the pick | its model, source or place moves, or its agent.json names a model (gone) |
   | `preference_unmet` (`choose`) | state | the same | "its agent.json names ..., so it runs ...": true while it holds | `choose`'s unit | what it names and what it runs on move, or the preference is met (gone) |
   | `model_unranked` (`choose`) | state | the same, the model in its words | "its runs are given <model> ...: no entry ranks it": true while it holds | `choose`'s unit | `auto` gives it another unranked model, or a ranked one, or its agent names its own (gone) |
   | `place_waiting` (`choose`) | state | the same | "waits for a place that can run it: ...": true while no place can. Round 3 left it standing on a wait for room (a computer busy, the tier's sandboxes), where a place exists; such a wait now lets it go (round 4, the sweep) | `choose`'s unit | why its run waits moves, a run is placed, or it waits only for room (gone) |
   | `source_moved` (`open`) | event | the agent's runs of a kind and the plan. Round 3 read `before` from the agent's last run of any kind, so an attended plan run after an unattended key run told it at every flip. It now reads the last run of the same kind (round 4, the sweep) | "its runs now run on your <plan> plan": dated at the move | `open`'s unit | a run on a plan the last run of its kind was not on |
   | `mcp_server_dropped` (`launch.ts` `#admit`) | state | the agent: `agentServers` reads its `mcp.json` and the owner's egress policy, for every kind and sandbox | "servers ... are left out of its runs: <reasons>": true while it holds | the admission's unit, the run's own read | the reasons move, or a run starts with none left out (gone) |
   | `definition_command_dropped` (`#ownCommands`) | state | the agent and an outside client's sandbox: `decideCommand` decides a run's commands for its own actor, whose held calls `#room` keeps apart (a client's full share is `refused` for it alone). Round 3 keyed it on the agent alone (round 4, the sweep; `place-rule.test.ts` tells the two apart) | "commands its files start are left out ...": true while it holds | the admission's unit | the files and codes move, or a run starts with none left out (gone) |
   | `instructions_unserved`, `instructions_cut` (`definition.ts`) | state | the file's path and version. The cut also depends on the apps the owner connected, which its words name | "<path> (version N) ...": true of that version, and let go once the path is another version, at its read (`outdated`) or its write or removal (`instructionsReaction`, round 4). A cut that no connected app makes any more is let go at the read (round 4) | a read whose unit comes after a newer write tells nothing (`stillThe`, round 4) | a new version is unserved or cut, or the read finds it fits (gone) |
   | `connection_listing_unmatched`, `connection_models_limit` (`connections.ts`) | state | the connection, whose models read decides it | "its vendor lists it none ...": true while it holds | `#modelsRead` applies its own read in its unit | the read's outcome moves; a failed read says neither |
   | `sync_unnamed` (`runs.ts` `events`) | state (`sync-unnamed-clear.md`) | the run's sandbox, decided by the newest sync's count, zero included, its start on the VM's clock (`syncReported`) | "files or folders in it have names that are not UTF-8 ...": true while it holds | an older sync's report, landing late, changes nothing | the count goes from none to some, or back to none |
   | `vendor_limit` (`runs.ts` `events`) | event | the agent, its sandbox, engine and credential: `#hold` holds a sandbox's schedules. Round 3 keyed it without the sandbox, so a client's limit with no reset took the owner's reset's place (round 4) | "Where the vendor stated its reset, it is beside this notice ...": dated at the latest batch that met or stated it | the batch's unit | a run's first batch meeting the limit, and a later batch stating the reset |
   | `run_refused` (runner's, `runs.ts`; the lane's, `launch.ts`), `mail_refused`, `mail_reply_refused` | event | agent, code (and, for a run's, whether at a computer: its own words): each refusal is the run's, mail's or reply's own | "was refused ... (<code>)": dated at the newest refusal | each refusal's own unit | each refusal |
   | `signin_required` (`launch.ts`), `signin_lapsed` (`signins.ts`), `signin_unchecked` (`runs.ts`) | event | agent, engine, sandbox; engine, sandbox; engine: each as its start, report or object start decides | "sign in ...": dated at the latest refusal, lapse or let-go | each in the unit of its answer, report or start | a start refused for it, a lapse reported (only a change), a sign-in let go at the object's start |
   | `action_request`, `policy_proposal`, `agent_registration`, `held_request_evicted` | event | asker, act; asker; none; asker | "asks to ...": dated at the newest card | the filing's unit | a card filed, a card let go |
   | `agent_gone` (`policy.ts`), `sync_ignore_changed` (`files.ts`) | event | agent, clauses; writer, clauses | dated at the latest going or write | the write's unit | the agent goes; the list is written |
   | `egress_overspent` (`egress.ts`) | event | the connection | dated at the latest bill | the settle's unit | a model call billed past its hold |

   `vendor_limit` since `vendor-limit-reset.md`: a refused call's settle tells it as a batch
   does, in its own unit; and since its part 7 an upstream provider's limit has words of its
   own ("the model's provider was busy ..."), each limit's words letting the other's go
   (`outdated`), so its key and bound above stand. A run of the agent served, or refused by an
   upstream provider, lets go every hold of the agent and authority and, with them, every
   notice of a holding limit of theirs, whichever engine and credential it names
   (`Notices.saidGone`): none of them holds a schedule then. A hold lets go, the same way,
   every upstream notice of the agent and authority, which says their schedules keep their
   times. Changed by `vendor-limit-move-2.md` (decision 2): one notice a subject, kept and let
   go only by `Notices.limitNotice`; `saidGone` is gone and `outdated` refuses the type.

   A state is read only at its own decision (a run's open or placement, its start, a read of
   the instructions, a connection's models read), each a read when nothing moved: as `once`
   read before.

   **Left, by rule (a):** an instructions notice for a file that no profile names any more.
   Profiles are the platform's (`profiles.json`, a grant's profile), not a write of the
   owner's, so nothing in the object marks the switch. The notice stays true of its version and
   its file, and it goes at that file's next write or removal, or by the ring.

   **A run's placement states are kept per kind of run** (review 6103942433's Important 1 and
   nit). `choose` decides an agent's attended and unattended runs apart, and an outside
   client's in its own sandbox (`preview` shows the two), so one notice an agent flipped
   between them, each flip a write that re-dated it, its words false for the other half. The
   subject is `runsOf`: `<agent> (attended)`, `<agent> (unattended)`, each `, in <client>'s
   sandbox` for an outside client's, a closed set of two for each of the owner's and its
   clients' sandboxes. `model_unranked` is keyed the same way, the model in its words, so the
   next `auto` pick replaces or clears it. `run-schedules.test.ts` alternates an agent's own
   runs and its schedule's three times: two notices, written once each.

   **The instructions' notices are let go by the read** (review 6103942433's Important 2).
   `instructionsPinned` runs in a unit and knows the file's version, so it lets go of a
   notice of that path of any other version (`Notices.outdated`), or of a file gone: a newer
   version still unserved or cut is told again at its read, and one that fits leaves none
   (`agent-doors.test.ts`).

   **`sync_unnamed` is the event its words describe** (review 6104188768's Important). Round
   3 kept it a state, with past-tense words dated at its first finding. So names found on day
   1, renamed on day 2, then others found on day 3 wrote nothing, and the notice read as past.
   It is now an event (`once`), dated at each batch that finds such names: `<agent>: as of
   this notice's date, a run found files or folders in its sandbox whose names are not UTF-8,
   ... and if you have since, this is past.` That is one write a finding batch.
   `runs.test.ts` finds them at two runs and reads one notice, at the second. Owed below: the
   sync's own report of how many names it found, zero included, would make it a state.
2. **The seven are keyed on data**, each an event (`once`):
   - `action_request`: `<agent or "an outside agent"> asks to <act>: allow or deny it under
     Waiting for you, on Home`. It is keyed on the asker and a closed act (`ACTS`). The door left
     the notice: a tool's name is the run's CLI's, which an agent's `mcp.json` names (the hole
     found here, Fact 17), and the card shows it as data. `actions.test.ts` holds two tool calls
     for the owner, one named as a sentence: two cards, one notice, no name.
   - `policy_proposal`: `<Your agent | An app you connected> asks to change your settings:
     apply or decline it under Waiting for you, on Home`.
   - `agent_registration`: `An app or API key of yours asks to register an agent, for a
     mailbox and rooms: approve or decline it under Waiting for you, on Home`.
   - The card's page left these three notices. The card is on Home above them, and the asker's
     refusal or `approve_url` still names its page; a card id made each card a new notice. The
     words point at Home through one constant (`WAITING_ON_HOME`), as `SAID_BESIDE` does for a
     refusal's words. With no notice naming an app page, the app's `linked` (which made a
     notice's app links into links) had nothing to link, so it is gone, and `app.e2e.mjs`
     opens each card's page at the address its asker is handed.
   - `vendor_limit`: one notice an agent, its sandbox, engine record and credential kind
     (round 4: `#hold` holds a sandbox's schedules). Its words say what `#hold` does
     (review 6103679726's Important 2: round 1's said each schedule showed the reset as its
     next run, but a cron next runs at its first time after it, and a run no
     schedule started has none): `Where the vendor stated its reset, it is beside this notice:
     none of its scheduled runs starts before it, a repeating one next at its first time after
     it. Where it stated none, its repeating schedules wait until one of its runs is served
     again ... A run you start before then may be refused again.` (A one-off fires at its time
     where none is stated.) The reset is beside the notice as data (`said`,
     `RunHost.noticeBeside`): a time the platform parsed from the VM's report, never VM text,
     drawn as a fact. A run's first batch meeting the limit tells it, and so does a later batch
     that states the reset, which re-holds the schedules and before told nothing (review
     6103942433, Fact 17): the same words, so the reset takes the notice's place.
     `run-schedules.test.ts` reads it for a scheduled run, for one with no schedule, and for a
     reset a later batch states.
     - Changed by `vendor-limit-move-2.md`: `#hold` is gone. Each schedule's fire is held
       only where nothing but the source at its limit can take it, so the words say what a
       fire does there ("the fire starts no run before the reset"), and the notice is kept
       and let go only by `Notices.limitNotice`, from `Runs.#letGo`, once no place's limit of
       its engine and credential stands; the store's other methods refuse the type.
     - The parse (`contract/src/run-events.ts` `resetAt`) took any finite number, and
       `new Date(1e300 * 1000).toISOString()` throws: a VM stating such a reset threw in its
       batch's unit, before this PR too (found here, Fact 17). A reset is now a count of
       seconds a `Date` holds (`LATEST_S`), else none; `sources.test.ts` reads `1e300` as
       none.
     - `RunHost.notice` had no other caller, so it is gone.
   - `signin_required`, `signin_lapsed` and `agent_gone`: their details were data already, so
     each is now `once`, and a start, report or write that repeats one takes its place.
   - `sync_ignore_changed`: keyed on the outcome, the writer and three closed clauses. The sync
     agent's counts left it: `In the sync that wrote it, its lines hold back files you keep[,
     some with changes in the sandbox]: your files keep the version they have, and each sync
     reports how many and which.` The writer is the owner, a client (its owner-given name or 12
     of its `HEX64`), or the agents of one lease's runs, at most three named.
   - `definition_command_dropped` said the card waits "at the card its own notice links"; it
     now says "under Waiting for you, on Home", and is a state (1).

**Every one of the seven, and its bound.** Each is bounded by data, not by the runs, calls or
writes that tell it; the ring (`NOTICES_KEPT`) still bounds the whole.

| Notice | Key (data only) | At most, while kept |
|---|---|---|
| `action_request` | asker (an agent, or "an outside agent"), act | (agents + 1) × acts |
| `policy_proposal` | the proposer's kind | 2 |
| `agent_registration` | none | 1 |
| `vendor_limit` | agent, its sandbox (the owner's or a client's), engine record, credential kind | agents × (clients + 1) × engines × 2 |
| `signin_required` | agent, engine record, sandbox (the owner's or a client's) | agents × engines × (clients + 1) |
| `signin_lapsed` | engine record, sandbox | engines × (clients + 1) |
| `agent_gone` | agent, closed clauses, the owner's place names | agents × the owner's own policies |
| `sync_ignore_changed` | outcome, writer, three closed clauses (two either said or not, one of three) | 2 × writers × 12 |

## Also here

- #5885 (`device-run.md`), merged first, added no owner notice. Its waits for a computer
  (`device_busy`) are a run's code, never noticed, as `tier_sandboxes` is. Its `vendor_limit`
  line called `RunHost.notice`; after the merge it is this PR's (`noticeOnce`, or
  `noticeBeside` with the reset), and `RunHost.notice` is gone.

- Corrected the shared logs: `action-answers.md` 6, `policy-answers.md` 4, and
  `owner-notice-agent-text.md` 2 and 5, its owed line ticked.

## Owed

- [x] `sync_unnamed` becomes a state, let go when a sync finds every name UTF-8: the
  runner's sync report says how many names it could not sync, zero included, so the owner's
  object reads the state's end (`fix/sync-unnamed-clear`). Done there
  (`sync-unnamed-clear.md`): a state of the sandbox, keyed on it, not on the agent.

## Rejected

- **One notice a card, deleted with its card.** That is bounded by the card limits, but it
  needs a delete on every way a card ends (answered, declined, evicted, swept, expired) in
  `actions.ts`, `policy.ts` and `registrations.ts`, or a trigger on three tables. The owner
  already reads every waiting card on Home.
- **The door kept in `action_request` where it is a door's or a file's name.** That is an
  allow-list of the door's sources, and the card already shows the door as data.
