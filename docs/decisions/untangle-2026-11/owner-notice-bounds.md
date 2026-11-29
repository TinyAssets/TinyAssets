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

1. **A kept notice is one a type and detail, and each repeat takes its place, newest and dated
   then** (`Notices.once`, as #5884's `refused` already did): the collapse key. Home reads the
   list whole, with no sound, badge, unread count or push, so "alert only once" saves nothing.
   All that telling leaves is the list's place and date, so a repeat is told by moving to the
   newest end, dated now. A cause that clears and comes back weeks later is told then, with its
   new date: an agent disabled, enabled and disabled again (`notices.test.ts`). While a cause
   holds, its notice stays newest, never pushed out of the ring by the notices after it.
   - `once` and `refused` are one rule (`#keyed`): in one transaction, the kept notice of the
     type and detail deleted and the new one kept; `refused` also keeps `said`. `once` keeps its
     name, since one notice of a type and detail is still kept; what changed is which one.
   - It covers every `once` caller: #5884's `mail_reply_refused` (a fault),
     `mcp_server_dropped` and `definition_command_dropped`; #5878's runner `run_refused`;
     #5879's `signin_unchecked`; and the others (`sync_unnamed`, `model_*`, `source_moved`,
     `preference_unmet`, `place_waiting`, `instructions_*`, `held_request_evicted`,
     `egress_overspent`, `connection_*`). #5884's lane `run_refused`, `mail_refused` and
     `mail_reply_refused` were already told this way (`refused`). `signins_revoked` is `add`,
     one for each revoke the owner makes, so it is told every time.
   - **Its cost:** a repeat is a delete and an insert, and two change-log lines, where `once`
     only read before. Each repeat comes of an act that already writes in a unit of its own: a
     run's start or batch, a schedule's fire, a model call's settle, a sign-in report, or the
     instructions' read (`definition.ts`, whose notice already had its own unit, `o.door`). No
     bound moves: the ring and the row are as they were (`owner-bound.test.ts`
     `owner_notices`), and `limits-audit.md`'s `NOTICES_KEPT` row says repeats let none go.
   - **Rejected: a cause-cleared reset** (PagerDuty, Sentry). Each notice's cause ends in its
     own way (an agent enabled, a file fixed, a sign-in made, a ranking edited). Each would be
     a code path to find and a call to add: a special case for each notice, and a missed one
     is silent.
   - **Rejected: a window** (Alertmanager's `repeat_interval`). It is a constant with no reason
     of the owner's (Fact 15), and a repeat inside it is still not told.
   - **Rejected: a read state.** A mark the owner sets needs a door and a control in the app,
     a surface the direction does not build (Direction 3: no notification settings).
2. **The seven are keyed on data**, each now `once`:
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
   - `vendor_limit`: keyed on the agent, the engine record's name, the credential kind and
     whether the vendor stated a reset: `... so its scheduled runs wait until the vendor's
     reset, which each one shows as its next run`, or `... until one of its runs is served
     again ...`. The date left the notice: it is the VM's number, and each held schedule's next
     run shows it already. `RunHost.notice` had no other caller, so it is gone; the runs tell
     it through `noticeOnce`.
   - `signin_required`, `signin_lapsed` and `agent_gone`: their details were data already, so
     each is now `once`, and a start, report or write that repeats one takes its place.
   - `sync_ignore_changed`: keyed on the outcome, the writer and three closed clauses. The sync
     agent's counts left it: `In the sync that wrote it, its lines hold back files you keep[,
     some with changes in the sandbox]: your files keep the version they have, and each sync
     reports how many and which.` The writer is the owner, a client (its owner-given name or 12
     of its `HEX64`), or the agents of one lease's runs, at most three named.
   - `definition_command_dropped` said the card waits "at the card its own notice links"; it
     now says "under Waiting for you, on Home".

**Every one of the seven, and its bound.** Each is bounded by data, not by the runs, calls or
writes that tell it; the ring (`NOTICES_KEPT`) still bounds the whole.

| Notice | Key (data only) | At most, while kept |
|---|---|---|
| `action_request` | asker (an agent, or "an outside agent"), act | (agents + 1) × acts |
| `policy_proposal` | the proposer's kind | 2 |
| `agent_registration` | none | 1 |
| `vendor_limit` | agent, engine record, credential kind, reset stated | agents × engines × 2 × 2 |
| `signin_required` | agent, engine record, sandbox (the owner's or a client's) | agents × engines × (clients + 1) |
| `signin_lapsed` | engine record, sandbox | engines × (clients + 1) |
| `agent_gone` | agent, closed clauses, the owner's place names | agents × the owner's own policies |
| `sync_ignore_changed` | outcome, writer, three closed clauses (two either said or not, one of three) | 2 × writers × 12 |

## Also here

- Corrected the shared logs: `action-answers.md` 6, `policy-answers.md` 4, and
  `owner-notice-agent-text.md` 2 and 5, its owed line ticked.

## Rejected

- **One notice a card, deleted with its card.** That is bounded by the card limits, but it
  needs a delete on every way a card ends (answered, declined, evicted, swept, expired) in
  `actions.ts`, `policy.ts` and `registrations.ts`, or a trigger on three tables. The owner
  already reads every waiting card on Home.
- **The door kept in `action_request` where it is a door's or a file's name.** That is an
  allow-list of the door's sources, and the card already shows the door as data.
