# ledger-shape as built (2026-12-07)

`untangle/ledger-shape`, PR A of the old-names research (`tasks.md` Step 5, call 18). The
research and its decisions are the lane's research file (old-names research, 2026-12-06: §1c,
§2, §3.1, §4 "PR A", §5); this file holds what was built, the calls made while building, and
what is owed. PR B, `untangle/old-names` (the capability and tool names, `turn_*`, the protocol
name, the salts and limits), follows it.

## 1. What changed

- **The place is dropped, not renamed** (§2, call 18). "Command center", `universe` and the
  app's "Space" were three names for one label that nothing partitions by: a scoped grant's
  triple matched it for equality against the agent's registration or a run's stamp, and one
  identity has one enabled agent, so it added nothing the agent and the grant do not already
  say. Gone from the registry, the messages, the stamps (`runs`, `run_grants`,
  `run_schedules`), the scopes, `Where`, `MailAuthority`, the doorbell's subscription and
  wake, the app and `COMMAND_CENTER_MAX`. A scoped grant holds `{agent, capability}` pairs.
- **The doorbell's numeric mailbox `cursor` is dropped** beside its `after` (`stage-batch-3.md`
  finding 10's owed line). A wake is `agent_id, changes, after, read`.
- **`recipe_id`, `a2a` and the recipient state `'unknown'` are dropped.** The platform has no
  recipes, no record pushes `a2a`, and nothing writes `'unknown'`.
- **One delivery-method list.** `admittedMethods()` (`contract/src/wake-records.ts`) is `pull`
  and each pushing record's method. A registration is held to it (refused `delivery_method is
  one of …`, naming the list), and the registry's CHECK spells it. The frozen-bounds guard
  holds the live CHECK equal to the list (`owner/guards/frozen-bounds.test.ts`).
- **One registration per outside identity.** The registry is keyed `(outside_client,
  outside_family)`: filing again re-registers the same agent, one revision on, disabled or not.
  The "already an enabled agent" refusal, which only a second place could reach, is gone.

## 2. Calls made while building

- **The behaviour changes are accepted** (§2, and #5923's review):
  1. A scoped client with no registered agent holds its pairs as its grant's agent. The
     mailbox and its rooms still need a registration (`NOT_AN_AGENT`, its text now saying so).
     A scoped client whose registered agent the owner disabled is not such a client: it is
     refused `NOT_AN_AGENT` where the place's `#universe` refused it (a files, collections or
     run door, its pairs held nothing, `OwnerDO.#scope`), lists no owner agents and is told no
     instructions (`Ledger.disabled`; `grants.test.ts`, `runs.test.ts`).
  2. `instructionsPinned` lets a scoped grant holding `read_files` for its agent read that
     agent's `AGENTS.md` (`profiles.json`, `specs/doors/spec.md`).
  3. A grant whose triples named one agent in two places now holds both places' pairs: before,
     only the triples naming the place its agent was registered in held. Not a hole: the owner
     granted each pair to that agent, the place partitioned nothing (one identity, one enabled
     agent), and the migration's `DISTINCT` makes the two one where they were the same.
- **The deploy window.** The owner deploys first, so it takes what the doors' version before
  hands: `registerPropose`'s and `registerAgent`'s `command_center_id` and `recipe_id` are listed
  `dropped`; `wakeSubscribe` takes an `arguments.command_center_id` and leaves it out;
  `wakeEvents` takes any request as "subscribing" (the old doors handed a center there). The
  new doors' `events/subscribe` and `events/unsubscribe` take a center a client cached with the
  old schema and leave it out of what is stored, keeping it in the subscription's id
  (`doors/src/events.ts` `argumentsOf`), so a ChatGPT doorbell's renewal refreshes the
  subscription it made, rather than being refused and lapsing after 24 h.
- **`registerAgent`'s outside args take everything, require nothing.** Only the owner's session
  registers (an outside client files a card with `registerPropose`, and the door refuses an
  outside caller), but the doors before may still hand the outside shape, so for the deploy
  window that side takes `card_id` and `digest` as optional and the old fields as `dropped`
  (`handed.ts`). Once no doors version before is served, the row becomes the owner's one list.
- **Migration 44** (the next free number on `main`; the research said 37 before 37-43 landed).
  An identity registered in two places keeps its enabled row, else its newest; the others are
  removed as `Ledger.remove` removes an agent, before any trigger is dropped, so every counter
  follows. Then `outside_agents` and `ledger_recipients` are made again with every trigger and
  index on or naming them, as 40 made the runs, but `outside_identities`, which the registry's
  `UNIQUE (outside_client, outside_family)` index now duplicates; `ledger_messages` loses the
  column in place; the stamps lose `universe`; the scopes become distinct pairs; pending cards
  go (a digest binds the request that names a place: a client files again), and with them the
  `agent_registration` notices on Home that asked the owner to approve them. `FORWARD[44]` refuses
  (`SPACE_DROPPED`), declared before the cutover as 43's was. Checked on a copy of the schema
  with `node:sqlite` and by `ledger.test.ts`'s migration test.
- **Not taken: the stage's count** of identities registered in two places (§3.1). This lane
  takes no stage action; the migration's rule settles any it finds.
- **The importer** maps no ledger row; its README names the old "command center" once, as the
  folder each became.

## 3. Resolved here, not owed lines

`register-apply.md:92` ("Command center" as a name) and its `outside-agents` note (l. 90);
`stage-findings-2.md` §7's open question; `stage-batch-4.md:228` (the doorbell's `cursor`).

## Owed

- [ ] live: once the stage serves no doors version before this PR, drop the `dropped`
  `command_center_id` and `recipe_id` from `registerPropose`, make `registerAgent`'s args the
  owner's one list (`card_id`, `digest`), and drop `wakeSubscribe`'s and `wakeEvents`' taking
  of the old doors' center (`handed.ts`'s contract step) and the doors' `events/subscribe`
  and `events/unsubscribe` taking of a cached one (`doors/src/events.ts` `argumentsOf`).
- [ ] live: after A and B deploy, the founder reloads or re-adds the stage's Claude and ChatGPT
  connectors and checks: `run_start` is listed and `run_graph` gone; a ChatGPT MCP Events
  subscription renews without `command_center_id`, and its wake has no `cursor`;
  `agent_register` is filed again; the stage's `agent.json` `.ta-new` is adopted.
- [ ] Before B deploys: the stage's owner policies read for `turn_*`, `tools.custom`
  `run_graph` and the OpenRouter source id (B's migration refuses otherwise)
  (`untangle/old-names`).
- [ ] The site's cutover PR (`tasks.md` Step 5): `WebSite/site-react/app/developers/page.tsx:14-16`
  still lists the Python's `read_graph`, `write_graph` and `run_graph` (`untangle/old-names`
  confirms the site PR line covers it, or adds it there).

Retro-check (Fact 17): the guard holding the registry's delivery-method CHECK to the wake
records' list names the lanes the research found it would reach, PL2 (`untangle/place-rule`,
#5879) and PL7 (`untangle/place-unattended`, #5905). Both merged before it, and it passes on
them: neither added a pushing wake record or a delivery method, so nothing there changes.
