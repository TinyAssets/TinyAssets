# place-app-names as built (2026-12-13)

`untangle/place-app-names`, PL9's cut after `untangle/place-app-overrides` (#6076): the owner's
app names which AI app a run is on, and whether that app's agent has read its hand-off (ADR-040
decisions 1, 3 and 5). ADR-040 holds the decisions; this file holds what the research found
(Fact 14), the design chosen from it, the words, and what is owed.

## Research on main e09e9cf04

- **The run answers named no app.** `RunReceipt` (`owner/src/runs.ts`) carried `place`
  (`main:<agent_id>`) and, as its `engine`, the wake record's id or `pull`. The app said "on your
  AI app's agent" for every main place, and the owner's notices named one by its raw agent id
  ("your own AI app's agent (agt_…)"). Every run answer is `Runs.receipt` or `Runs.list`.
- **Only the sign-in names the app.** An outside agent's client carries the `apps.json` vendor
  its sign-in named, and whether its CIMD host verified it (`grants.ts` `vendor`,
  `vendor_verified`). Its delivery method is its own choice: `Ledger.registration` admits any
  admitted method, and `mcp_event` and `webhook` pin no host (`wake-kinds.json`; only
  `routine_fire` pins one). So a delivery method names no app (review 6319476334).
- **Whether the hand-off was read** is the mailbox's own record: the recipient row of the mail in
  the run's offer (`run_offers.handed`), which `ledger.ts` `withdraw` read inline (`queued`,
  `woken` or `held_cap` is unread).
- **A wake record's `vendor`** is a company name. `contract/src/wake-records.ts` `methodsSaid`
  reads it to spell `agent_register`'s `{DELIVERY_METHODS}` as "method (vendor)", and keeps
  it. `agent/doorbell/kinds` served it as `{ id, vendor, agents }`, and the app shows only
  `agents` (reviews 6319476334, 6320227881).
- **Market leaders** (read 2026-12-13): VS Code's sessions list shows each session's "status,
  harness, and file changes", sessions of Copilot CLI, Claude Code and Codex
  (code.visualstudio.com/docs/copilot/chat/chat-sessions); GitHub picks an agent by its product
  name (docs.github.com/en/copilot/concepts/agents/about-third-party-agents); WhatsApp's checks:
  "The recipient has read your message" (faq.whatsapp.com/665923838265756). The agent named by
  the product the owner knows, and read or not read from the recipient's own record.

## Decided

1. **Every run answer carries `app`, `app_verified` and `handoff_read`** (`RunReceipt`: status,
   start, Stop, move and the list): the AI app of the run's main place by `apps.json`'s name,
   null at any other place or when its sign-in named none; whether its sign-in's host verified
   it, null whenever `app` is; and, while its input is handed and it is not settled, whether
   that agent has read it, null otherwise and from its reply on (a replied hand-off is
   answered, review 6319751673). The preview's placed answer (`agentModel`) carries `app` and
   `app_verified`.
   The contract declares them on `agentStatus` and `runMove` (`contract/doors.json`), and the
   owner-object spec holds them ("A run's answer names the AI app it is on, and whether its
   hand-off was read").
2. **One reading of a main place** (`RunHost.appOf`, `Launcher`): its client's vendor, as its
   sign-in knew it, never its delivery method or the name it registered. Whether it read the
   hand-off is `RunHost.read`, the ledger's read (`Ledger.handoffRead`): true once read or
   acked, false while unread, failed unread or gone, null once replied. Its unread states are
   one list (`UNREAD`), which `withdraw` reads too.
3. **The words**: `placeWords` takes the answer and names the app, with "(its own name, not
   verified)" for an unverified one, as Connected apps says; `runLine` and Past runs' "Where"
   add the hand-off's state; the owner's notices name the app the same way.
4. **`agent/doorbell/kinds` answers `{ id, agents }`**: the app, the route's one reader, read no
   `vendor` there.
5. **Cut**: the app a move would hand a run to ("Move to your Claude agent") needs `movable` to
   carry a place per kind, a shape of its own (Owed).

**Against the intent.** Direction 2: the names are `apps.json`'s, read from the sign-in; no code
names a vendor. Direction 3: the app shows the door's answer in words. ADR-040 decision 4 holds:
naming is display, and the rule is unchanged. An app no sign-in names reads as "your AI app's
agent", never a guess (Fact 8).

**Rejected.** The delivery method's wake record naming the app (first built, then dropped on
review 6319476334: the registrant chooses it, so a verified Claude sign-in registering
`mcp_event` read as ChatGPT); a record naming one only where its push host is pinned and agrees
with the sign-in (it would add nothing the sign-in does not say); the name the outside agent
registered, or the client's self-declared name as text (its app chose them); the owner's own name
for the grant (the owed line names the client's vendor); a column on `runs` (a migration, stale
once an agent goes).

## The words

| What | Words |
|---|---|
| a main place with its app | on your <app> agent (the notices: in your <app> agent) |
| its app not verified | on your <app> agent (its own name, not verified) |
| a main place, no app named | on your AI app's agent (the notices: in your own AI app's agent) |
| `handoff_read` false | ; it has not read it yet |
| `handoff_read` true | ; it has read it, and not answered yet |
| `handoff_read` null (none handed, or its agent replied) | nothing |

## Untangle

Fixed in scope: the notices' place words, which named a vendor's own agent by its raw id; the
unread states spelled inline in `withdraw`, now one list (`UNREAD`) it shares with the
receipt's read (`Ledger.handoffRead`);
`agent/doorbell/kinds` serving the record's `vendor`, which the app, the route's one reader,
never read. The diff adds no shim, alias, copied value or special case: one host reading names
a main place, and every run answer is the one receipt.

## Owed

- [x] The app naming the AI app a move hands a run to ("Move to your <app> agent"): the run's
  `movable` carrying, for a vendor's own agent, the place `#pick` would choose, and its app
  (`untangle/place-app-moves`). Done in `place-app-moves.md`: every move carries its kind, the
  place and that place's app.
- [x] ~~The line in `untangle/place-app-overrides`'s log naming this branch, and the lines it
  points here from `place-app.md` and `place-unattended.md`, ticked as done here but for the
  moves' naming, once #6076 lands (#6076, at its merge of main, or this PR's merge of it if it
  lands first).~~ Done at this PR's merge of #6076: `place-app-overrides.md`'s line, ticked;
  `place-app.md`'s and `place-unattended.md`'s already point there, ticked by #6076.
