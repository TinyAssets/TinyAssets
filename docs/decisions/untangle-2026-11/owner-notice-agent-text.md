# owner-notice-agent-text as built (2026-11-29)

`fix/owner-notice-agent-text`, owed by `sync-unnamed-notice.md` (#5880): the owner's
`mcp_server_dropped` and `definition_command_dropped` notices named text from an agent's own
files, and each new name was a new notice. A full grant's run writes its agent's files
(Direction 3), so that text is the agent's, not the platform's. The rule #5878 and #5880
settled: the owner never repeats a VM- or agent-writable string it cannot derive from data,
inside the platform's own words, and every notice is bounded by data, not by frame or run.

## Research (read 2026-11-29)

- **What reached the two notices** (`owner/src/launch.ts` before this PR):
  - `mcp_server_dropped`: `<agent>: its MCP server <name> (<host>) is left out of its runs:
    <why>`, told `once` on that whole text. The name is the key `mcp.json` gives it
    (`agentMcp`: letters, digits, `_` and `-`, at most 64, so `Your_sign-in_expired` passes).
    The host is its URL's, any name a URL holds (`paste-your-api-key-at-evil.example`).
    `why` is one of four platform sentences (`network.ts` `unreached`).
  - `definition_command_dropped`: `<agent>: its MCP server <name> (<command>)` or `its
    <event> hook <run[0]>`, then `is left out of this run:` and the rule's message or the
    card's page. A server's `command` is printable text with no control character
    (`literal`), a sentence with spaces among it. A hook's `run[0]` is any string with no NUL,
    U+202E among it. Told `once` on that whole text.
  - So both carried the agent's sentence before the owner, and every renamed server, host or
    command was a new notice, whatever the agent and its runs: bounded by nothing but writes.
- **Where else a notice quotes an agent's files.** Every `agent_file_invalid` names the field
  it refuses and often its value (`contract/src/agent-definition.ts` `refuse`): `server
  "<name>"` (the JSON string of any key, U+202E unescaped), an env variable's name, an
  option, an event key. The `runs` lane reads the agent's files at each waiting run's turn,
  each schedule's fire and each mail's delivery (`#laneAgent`), and its notices were the
  refusal's message: `run_refused` (`<agent>: <message>`, added once a run and once a fire)
  and `mail_refused` (added once a mail). `mail_reply_refused` was `<agent>: <message>` of
  the ledger's refusal, or a bug's, added once a run. The same hole, found here.
- **Where that text is the run's own data.** A waiting run's error is the refusal's message
  (`Runs.refuseWaiting`), a schedule's `last_error` its fire's (`Runs.ran`), each read on its
  own row, and the app draws both as facts (`sync-unnamed-notice.md` 5, 8). A held command's
  request is its card's, shown as data, and its card is told by its own `action_request`
  notice (`actions.ts`), which links it. A mail's recipient row keeps the refusal's code. A
  run keeps its result.
- **What bounds a notice:** `Notices.once` keeps a type and detail once while it is kept, so a
  detail made only of data and closed codes is bounded by them (`run_refused` in `runs.ts`,
  #5878). Refusal codes are a closed list (`contract/src/refusal.ts` `REFUSALS`).

## Decided

1. **`mcp_server_dropped` is keyed on the agent and the reason** (`launch.ts` `#admit`):
   `<agent>: a server its mcp.json names is left out of its runs: <why>`, told once for each
   distinct reason. `agentServers` (`network.ts`) now returns only the reasons
   (`dropped: string[]`), since nothing else read the name and host. The owner finds which
   server in the file the notice names, against their egress policy.
2. **`definition_command_dropped` is keyed on the agent, the file and the refusal code**
   (`#ownCommands`): `<agent>: a command its <file> starts is left out of its runs by your
   action rules (<code>). Its file names it; one held waits for your answer at the card its
   own notice links.` The file is `mcp.json` or `hooks.json` (`AGENT_FILES`), and the code is
   `decideCommand`'s (`action_never`, `held_for_owner`, or `refused` when the held calls are
   full). The card's page left the notice: the card's `action_request` notice links it
   already, and a card id in the detail made each card a new notice.
3. **The lane's refusals are told by their code** (`launch.ts`), each `once`:
   - a waiting run: `<agent>: a waiting run was refused before it started (<code>); the run
     says why.` (`run_refused`; the message stays the run's error);
   - a schedule's fire: `<agent>: a scheduled run was refused before it started (<code>); its
     schedule's last error says why.` (`run_refused`; the message stays its `last_error`);
   - a mail: `<agent>: mail to it was not delivered, since the run it would start was refused
     (<code>).` (`mail_refused`; the code stays on the recipient row);
   - a reply: `<agent>: a run's reply was not posted (<code>); the run keeps its result.`
     (`mail_reply_refused`; a bug's error is logged with it, and the notice says `a fault,
     logged`).

   The message is never in a notice. Some messages are only the platform's words
   (`owner_limit: daily_cost is spent`), but which ones quote a file is no code's to know,
   and a notice keyed on a message is bounded by nothing. Safe by default, as #5880's app
   drawing is: the closed code is the notice, and the words stay on the record they are
   about.

**Every agent- or VM-controlled input to these notices, and its bound.**

| Input | Where it can reach | Bound |
|---|---|---|
| a server's name, URL or host (`mcp.json`) | the run's start only (`SandboxStart.mcp_servers`) | never a notice; the notice gives one of the four reasons |
| a server's `command`, `args`, `env` | the run's start, or a held card's request (drawn as data) | never a notice |
| a hook's `run`, `match`, event (`hooks.json`) | the run's start, or a held card's request | never a notice |
| any value an `agent_file_invalid` quotes | the refused run's error, the schedule's `last_error`, the door caller's refusal | never a notice: the notice gives the code |
| how many servers, commands, renames, runs, fires and mails | the notices | each notice is keyed on its agent and closed data: at most 4 `mcp_server_dropped` (reasons) and 6 `definition_command_dropped` (2 files by 3 codes) an agent while kept, and one `run_refused`, `mail_refused` or `mail_reply_refused` for each agent, phrasing and refusal code |
| the agent | every one of these notices | the run's or mail's own row (`AGENT_ID`), one of at most `LEDGER_LIMITS.maxAgents` (1,000) enabled agents, as `sync-unnamed-notice.md` accepted |

`test/runs.test.ts` writes `mcp.json` server names and hosts that read as the platform's words,
then two and five of them, over two runs: one notice, none of their words. It writes hooks and a
command server whose text is a sentence with U+202E in it, renamed over three runs: one notice a
file, none of the text and no U+202E. It also schedules three fires of an agent whose `mcp.json`
names a server with such a sentence: one `run_refused` with its code, and each schedule's
`last_error` keeps the message. `test/agent-mail.test.ts` sends three mails to that agent: one
`mail_refused` with its code, and each recipient row keeps `agent_file_invalid`.

**The live lines this changes.** `agent-mcp.md`'s and `definition-commands.md`'s open `live:`
lines read these notices at the dark redeploy. Their notices now give the reason, or the file
and code, not each server or command.

## The owner's other notices, scanned

No other notice repeats an agent's or VM's text. Outside client ids are `HEX64`
(`grants.ts` `outsideClient`); engines and kinds are record ids (`signinRequest`, `kindNamed`);
models come from a listing or a record (`MODEL_ID`).

| Notice (`owner/src/`) | What its detail names | Its bound |
|---|---|---|
| `run_refused`, runner (`runs.ts`) | agent, code (#5878) | once an agent and code |
| `sync_unnamed` (`runs.ts`) | agent (#5880) | once an agent |
| `model_chosen`, `model_unranked` (`runs.ts`) | agent, a listed or recorded model, the source's label | once each; told only for a model the platform chose |
| `instructions_unserved`, `instructions_cut` (`definition.ts`) | the agent's path to its profile's file, its version, counts, `apps.json`'s names | once a version (#5878) |
| `held_request_evicted` (`actions.ts`, `policy.ts`, `registrations.ts`) | agent, a client's `HEX64` or `owner` | once an asker |
| `action_request`, `policy_proposal`, `agent_registration` | agent or fixed words, a closed act and door, the card's page | one a card: owed below |
| `vendor_limit` (`runs.ts`) | agent, the record's name, the VM's reset as a date | one a run: owed below |
| `signin_required` (`launch.ts`), `signin_lapsed` (`signins.ts`) | agent, a record id, `owner` or a `HEX64` | one a start, one a lapse the VM reports: owed below |
| `agent_gone` (`policy.ts`) | agent, records' names, the owner's own place names | one each time an agent the policy names goes: owed below |
| `sync_ignore_changed` (`files.ts`) | agents, the owner's name for a client or 12 of its `HEX64`, counts | one a change: owed below |
| `doorbell_token_refused` (`wakes.ts`) | agent, a kind, the vendor's HTTP status | once the vendor's answer turns dead |
| `inbound` (`inbound.ts`) | the binding's agent | once a pause |
| `egress_overspent`, `connection_*` | a connection's id, the owner's name for it | once a connection, or the owner's own act |
| `storage_busy_long`, `manifest_*`, `starter_*`, `network_unconfirmed`, `imported` | platform words, package paths, counts, versions | the platform's own acts and the owner's |

So these notices carry no agent text. Seven are still bounded by a run, a call or a write,
not by data: the cards' three, `vendor_limit`, the two sign-in ones, `agent_gone` and
`sync_ignore_changed`. Each needs its own key chosen. A card per request is how the owner
answers it. A reset belongs to one run. A lapse that recurs is news. That choice is research
of its own (Fact 14), so it is owed below as one change.

## Also here

- `doors/app/app.css`: the chip-in-a-control comment says an inline chip is not clipped and the
  four-mark bound alone keeps it short (#5880 review 6103104937's nit).
- Corrected the shared logs: `agent-mcp.md` 2, `definition-commands.md` 3,
  `action-answers.md` 6.

## Rejected

- **Escaping or filtering the names in the notice.** Any pattern a name or host matches can
  carry its sentence (`sync-unnamed-notice.md`'s rejected path filter), and a name is not
  derived from data the owner holds.
- **The refusal's message where its code is known to be the platform's words.** That is an
  allow-list of codes. Every new message quoting a value would be a hole a reviewer has to
  find. #5880 replaced the same shape in the app.
- **A new run event for each server or command left out.** A run's events are the runner's,
  posted from the VM. The file and the card already hold the text, as the owner's own data.

## Owed

- [ ] The owner's notices bounded by a run, a call or a write are bounded by data: the cards'
  `action_request`, `policy_proposal` and `agent_registration` (one a card), `vendor_limit`
  (one a run), `signin_required` (one a start), `signin_lapsed` (one a lapse the VM
  reports), `agent_gone` and `sync_ignore_changed` (one a write), each keyed so a full
  grant's runs add a bounded number however many runs, calls and writes, its research first
  (`fix/owner-notice-bounds`).
