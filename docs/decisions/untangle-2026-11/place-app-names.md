# place-app-names as built (2026-12-13)

`untangle/place-app-names`, PL9's cut after `place-app-overrides.md`: the owner's app names which
AI app a run is on, and whether that app's agent has read its hand-off (ADR-040 decisions 1, 3
and 5). ADR-040 holds the decisions; this file holds what the research found (Fact 14), the
design chosen from it, the words, and what is owed.

## Research on main e09e9cf04

- **The run answers named no app.** `RunReceipt` (`owner/src/runs.ts`) carried `place`
  (`main:<agent_id>`) and, as its `engine`, the wake record's id or `pull`; the app said "on your
  AI app's agent" for every main place, and the owner's notices named one by its raw agent id
  ("your own AI app's agent (agt_…)"). Every run answer is `Runs.receipt` or `Runs.list`.
- **What names the app is already held**: the outside agent's delivery method (its wake record,
  the vendor's own door it is rung at) and its client's vendor (an `apps.json` id from its
  sign-in, `grants.ts`). A wake record's `vendor` was a company ("Anthropic"), read by no code:
  one word with two meanings, and no link from a record to its app.
- **Whether the hand-off was read** is the mailbox's own record: the recipient row of the mail in
  the run's offer (`run_offers.handed`), which `ledger.ts` `withdraw` read inline (`queued`,
  `woken` or `held_cap` is unread).
- **Market leaders** (read 2026-12-13): VS Code's sessions list shows each session's "status,
  harness, and file changes", sessions of Copilot CLI, Claude Code and Codex
  (code.visualstudio.com/docs/copilot/chat/chat-sessions); GitHub picks an agent by its product
  name (docs.github.com/en/copilot/concepts/agents/about-third-party-agents); WhatsApp's checks:
  "The recipient has read your message" (faq.whatsapp.com/665923838265756). The agent named by
  the product the owner knows, and read or not read from the recipient's own record.

## Decided

1. **Every run answer carries `app` and `handoff_read`** (`RunReceipt`: status, start, Stop, move
   and the list): the AI app of the run's main place by `apps.json`'s name, null at any other
   place or when no record names one; and, while its input is handed and it is not settled,
   whether that agent has read it, null otherwise. The preview's placed answer (`agentModel`)
   carries `app` too, so every answer naming where a run is or would be names its app. The
   contract declares both on `agentStatus` and `runMove` (`contract/doors.json`), and the
   owner-object spec holds them ("A run's answer names the AI app it is on, and whether its
   hand-off was read").
2. **One reading of a main place** (`RunHost.appOf`, `Launcher`): its wake record's app when its
   delivery method has a record (the door it is rung at), else its client's vendor; never the
   name the agent registered, which its app chose. Whether it read the hand-off is
   `RunHost.read`, the ledger's one unread rule (`Ledger.unread`), which `withdraw` uses too.
3. **A wake record's `vendor` is its `apps.json` app** (`claude`, `chatgpt`, `grok`, `muse`), as
   a client's vendor is; `contract/guards/apps.test.ts` holds each to one.
4. **The words**: `placeWords` takes the answer and names the app; `runLine` and Past runs'
   "Where" add the hand-off's state; the owner's notices name the app the same way.
5. **Cut**: the app a move would hand a run to ("Move to your Claude agent") needs `movable` to
   carry a place per kind, a shape of its own (Owed).

**Against the intent.** Direction 2: the names are `apps.json`'s and the record's link is data;
no code names a vendor. Direction 3: the app shows the door's answer in words. ADR-040 decision 4
holds: naming is display, and the rule is unchanged. An app no record names reads as "your AI
app's agent", never a guess (Fact 8).

**Rejected.** The name the outside agent registered, or its client's self-declared name as text
(its app chose them); the owner's own name for the grant (the owed line names the record or the
vendor); a column on `runs` (a migration, stale once an agent goes); a new `app` field beside the
record's `vendor` (two words for one thing).

## The words

| What | Words |
|---|---|
| a main place with its app | on your <app> agent (the notices: in your <app> agent) |
| a main place, no app named | on your AI app's agent (the notices: in your own AI app's agent) |
| `handoff_read` false | ; it has not read it yet |
| `handoff_read` true | ; it has read it, and not answered yet |

## Untangle

Fixed in scope: the notices' place words, which named a vendor's own agent by its raw id; the
unread rule spelled inline in `withdraw`, now `Ledger.unread`, read by the receipt too; the wake
record's `vendor`, a company no code read, now the `apps.json` id a client's vendor is. The diff
adds no shim, alias, copied value or special case: one host reading names a main place, and every
run answer is the one receipt.

## Owed

- [ ] The app naming the AI app a move hands a run to ("Move to your <app> agent"): the run's
  `movable` carrying, for a vendor's own agent, the place `#pick` would choose, and its app
  (`untangle/place-app-moves`, before the window).
- [ ] `place-app-overrides.md`'s line naming this branch, and the lines it points here from
  `place-app.md` and `place-unattended.md`, ticked as done here but for the moves' naming, once
  #6076 lands (#6076, at its merge of main, or this PR's merge of it if it lands first).
