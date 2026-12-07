# old-names as built (2026-12-07)

`untangle/old-names`, PR B of the old-names research (`tasks.md` Step 5, call 18), after PR A
(`untangle/ledger-shape`, #5923, `ledger-shape.md`). The research and its decisions are the
lane's research file (old-names research, 2026-12-06: §1a, §1d, §3.2, §3.4, §4 "PR B", §5);
this file holds what was built, the calls made while building, and what is owed.

## 1. What changed

- **The capabilities** are named for what they hold: `read_graph` is `read_collections` (rooms,
  the board, mail and the doorbell), `write_graph` is `write_collections`, and the capability
  `run_graph` is `run_agents` ("Start your agents' runs"). One list holds them
  (`contract/src/capabilities.ts` `RUN_CAPABILITIES`, its words for the app beside it); the
  door table, the starter's `agent.json`, the specs and the tests follow it.
- **The tool `run_graph` is `run_start`**, beside `run_status` and `run_cancel`: the profiles,
  `/api/tools/run_start`, code mode's `tools.run_start`, the three `schedule` skills (the
  starter's and both plugins', made from it), the starter's `AGENTS.md` and the handles canary's
  record of the doors' side (`scripts/canary_handles.json` `new`; its `old` side is the old
  stack's, whose `run_graph` the canary now holds absent at the doors). The doors' definition
  guard reads a capability (`agent.json`'s `run_agents`) as a word the contract names, as it
  does a tool's field: `run_` is a tool family. The doors keep their internal names (`agentRun`,
  `agentStatus`, `agentCancel`). There is no alias (§3.4): a client holding the old list gets
  the unknown-tool error, `/api/tools/run_graph` a `404`, a saved script's `tools.run_graph` a
  failure, each loud (Fact 8), and the old stack's `run_graph`, which takes another shape, can
  never reach a same-named tool with another meaning.
- **The model policy's per-run caps are `run_requests`, `run_tokens` and `run_cost`**, the names
  the egress door already held them by. The copy in `owner-do.ts` that mapped `turn_*` onto them
  is gone: the door's caps are the model settings as they stand, with the source's two
  ceilings, and `ModelSettings` is `MODEL_DEFAULTS`' own type, so the names live in one place.
- **Sources:** the key-exchange protocol is `pkce_key_exchange` (the gateway spec's own word),
  and the OpenRouter source is `openrouter`, its record file `sources/records/openrouter.json`,
  as every other record is named by its provider.
- **Salts and limits, values kept** (§1d). `apiKeyOrigin`'s two tags now say why they are
  what they are: they keep an API key's identity apart from an MCP client's, and every key's
  grant and agent are keyed by them, so they never change. A policy card id is the caller's
  own retry key of at most 128 code points; a record's text is at most 128 code points. No
  comment names the Python as a reason any more.
- **The starter is version 15** (the plugins 1.0.15), with the new `agent.json` scopes.
- **Carried notes** from #5923's and #5927's reviews: the doors' taking of a command center an
  old client cached (`doors/src/events.ts` `argumentsOf`) holds it to a non-empty string of at
  most 512 code units, the old schema's bound (`CACHED_CENTER_MAX`, kept beside the code that
  takes it, as `limits.ts` no longer has it), and answers `-32602` otherwise; it goes with that
  code, by `ledger-shape.md`'s first owed `live:` line. `runs-sandbox.test.ts` ends a second run
  on a lease of its own and reads exactly the two ends' releases; `runs.test.ts`' read of the
  stops names only the cancelled waiting run, the refused one being settled after it.

## 2. Migration 45

The next free number on `main` (the research said 38 before 37-44 landed). Pinned in
`owner/migrations.json`, and the migrations guard's export shape pinned again at 45 (the shape
itself is unchanged).

- **Capabilities:** each scoped grant's pairs (`outside_clients.scopes`) and each run's grant
  (`run_grants.scopes`) holding an old capability is rewritten in place over `json_each`, by
  one mapping table the migration makes and drops (`renamed_capabilities`), so both rewrites
  read one list, where the research's `CASE` would have spelled it twice. A row holding none
  is not written. A grant's `generation` does not move, as in 44: what it holds is unchanged,
  and the run stamps name it.
- **The source id:** every column holding one on today's `main`, after PL2 and PL7:
  `connections`, `conversations`, `model_spend`, `egress_reservations` and `runs`. The two
  triggers that keep a charged reservation's and a settled run's source are dropped and made
  again around their `UPDATE`, word for word. Checked and left: `engine_signins`,
  `client_signins` and `sandbox_signins` name engines and places, which no OpenRouter row is;
  `connection_records` holds model records, which name no source; a connection's sealed
  credential is bound to the connection, not the source (`gateway/src/keyring.ts`), so nothing
  is resealed.
- **Policy documents** (SHA-256 digests SQL cannot compute): a pending proposal naming
  `turn_requests`, `turn_tokens`, `turn_cost`, `run_graph` or `openrouter_user_models_v1` is
  deleted (its agent proposes again; an applied one is history and stays), and a refusing
  trigger, migration 6's pattern, stops the object loudly when `owner_policy.document` still
  names one. The match is the name anywhere in the document's text, not only at the keys the
  research listed: an action rule's `mcp:<server>:run_graph` matcher would otherwise stop
  matching silently after the rename. A false match stops loudly; a missed one would be
  silent. The trigger writes nothing when no document names one.
  The match is by substring (`instr`), for the proposals as for the policy: a name inside
  any longer key, value or matcher matches too. #5933's review asked to narrow it; that would
  change the pinned migration, which the stage has applied, so it stays. The default document
  (`DEFAULT_POLICY_JSON`) names none of the five, so only an owner who wrote one into their
  policy is stopped. A stopped object never wakes for its owner to clear the policy, and no
  new migration can fix it: `migrate` (`contract/src/migrate.ts`) runs 45 first on every wake,
  so 46 is never reached, and replacing 45's text trips `MIGRATION_CHANGED` for every object
  that applied it. So a stopped stage owner is fixed forward in code that runs in the owner's
  start before `migrate` (`owner-do.ts`, its `blockConcurrencyWhile`). Nothing is built for
  it yet.
- **`agent.json`** in the owner's files is not migrated (§3.2): the old file no longer parses,
  so starter 15's new one arrives as `.ta-new` with a notice, as PL1's did. That left every
  owner's agent unable to run; starter 16 fixes it (§4).
- **`FORWARD[45]` refuses** (`NAMES_RENAMED`), declared before the cutover as 44's was: it
  changes exported lines, and no line-local form is built.
- A scoped grant within a few bytes of its 65,536-byte bound would pass it once renamed (each
  pair grows by at most 6 bytes) and stop the migration on its `CHECK`, loudly; the stage's
  grants are far below it.

Tested in `owner/test/policy.test.ts` ("the old names named anew, migration 45"); the mutation
undoing the capability rewrite fails it. Since `untangle/old-names-test`, it also renames a
charged reservation's source and holds each trigger made again to its text at 44, read from
`sqlite_master`: deleting the `egress_reservations` rewrite, or dropping a column from
either trigger, fails it.

## 3. Calls made while building

- **The deploy window.** The owner deploys first. The doors check no capability themselves
  (the owner does, against its own table), so an old doors version still reaches every door.
  Its app offers the old capability ids, which the owner refuses `invalid` until the doors
  deploy; nothing stored changes. A client's cached `run_graph` fails as above until its list is
  reloaded (the `live:` line below).
- **Owner args.** No door's arguments change, so `handed.ts` lists nothing `dropped`.
- **The importer** maps no grant, key, agent or `models` row (§3.3), so it changes nothing; its
  old-stack names stay (the census, `old-tables.json`).
- **The site.** `WebSite/site-react/app/developers/page.tsx:14-16` lists the Python's handles,
  `read_graph`, `write_graph` and `run_graph` among them. The site's cutover line in
  `tasks.md` (Step 5, "The site at the cutover, one PR") covers it: the site then reads
  `profiles.json` for the tools, and its old public-read surface goes or is rebuilt on a
  platform door. Not edited here.

## 4. What the research missed: starter 16 (`untangle/starter-renames`)

The stage deploy of this PR (run 47760137755, main a64d97bcf) promoted every Worker, and the
canary's full run then failed: `converse answered 400: agent.json: its scopes are distinct
capabilities of read_collections, ..., run_agents`. Research §3.2 assumed the owner's old
`agent.json` kept working until the owner adopted the `.ta-new`. It does not: `agentFile`
refuses the old names, so every owner seeded before this PR has an agent that cannot run.
Starter 15 could not repair it either. `definitionWidening` read the old file as no scopes, so
every scope counted as added, and an unedited file got a proposal instead of the update.

- **The rename is data, read in one place:** `contract/src/capabilities.ts`
  `RENAMED_CAPABILITIES`, the three pairs migration 45 rewrote the grants by. The migrations
  guard holds it equal to migration 45's SQL, so the two copies cannot drift; the migration is
  unchanged. `definitionWidening` reads the old file's scopes through it, so a renamed scope is
  the same consent. It is no alias: `agentFile` still refuses every old name, and its refusal
  now names the new one (`read_graph is now read_collections`), which is what an owner with an
  edited file, or an engine, reads.
- **Starter 16** carries the same `agent.json`, so the owners starter 15 left `proposed` run a
  pass again (the plugins are 1.0.16, by the build). Their file is still the one the starter
  installed, the update no longer widens it, and it is installed. The `.ta-new` copy then
  holds exactly what was installed, a case `#withdraw` leaves alone (it is for an update that
  installs something other than the offer). So the starter takes the copy back while it still
  holds the offered text and tells the owner once (`starter_applied`). A copy the owner changed
  is theirs and stays; the file is still installed.
- **A door that reads an agent waits for a due pass.** `Starter.seeded` used to run a pass only
  for a new owner, and `Launcher.seeded` held its own copy of that check. Now the starter alone
  decides: a pass runs (or is joined) whenever one is due, and the launcher syncs the lanes only
  after one. So the first `converse` or `run_start` after a deploy never reads the old file
  before the lane's alarm runs. Every door sharing that wait (file reads, `agents_list`) waits
  for it too: one pass per deploy per owner, on the first such door; a pass waiting its retry
  stays waiting.
- **Owners who edited `agent.json` stay stuck until they act.** Starter 15 offered them the new
  file; starter 16's text is the same, so it offers nothing new, and their own file, still
  holding an old name, is refused. The refusal's message names each rename: that is their
  pointer to the fix (adopt the `.ta-new` copy, or rename the scope in their file).
  The owed `live:` line's last check (the stage's `.ta-new` adopted) is then met for an
  unedited `agent.json` by starter 16's install, and holds as written for an edited one.

Tested in `owner/test/starter-renames.test.ts` (each owner set back to the stored state the
deploy met) and `contract/guards/agent-definition.test.ts`. The mutations: reading the old file
without the table fails all six starter tests; `Launcher.seeded`'s old version-0 check fails
the converse-after-deploy test; dropping the `starter_applied` branch fails its test.

## Owed

Moved here from `ledger-shape.md`, as written there: both wait on this PR's deploy. The policy
read looks for each of the migration's five names anywhere in a document, as its trigger does.

- [ ] live: after A and B deploy, the founder reloads or re-adds the stage's Claude and ChatGPT
  connectors and checks: `run_start` is listed and `run_graph` gone; a ChatGPT MCP Events
  subscription renews without `command_center_id`, and its wake has no `cursor`;
  `agent_register` is filed again; the stage's `agent.json` `.ta-new` is adopted.
- [x] Before B deploys: the stage's owner policies read for `turn_*`, `tools.custom`
  `run_graph` and the OpenRouter source id (B's migration refuses otherwise)
  (`untangle/old-names`). Could not run as written: no operator op or tool reads an owner's
  policy (`owner.state` answers admission, tier, restore, runs and stored bytes only; only
  the owner's own app reads it, `policyRead`). The migration's refusal is the read: a stage
  owner whose policy names an old name stops loudly on wake, and is fixed forward in code
  (`untangle/old-names-test`).

- [ ] live: once no stage owner's starter is reconciled below 16 (each owner's
  `starterReceipts` `version`, read on the operator path), delete `RENAMED_CAPABILITIES`, its
  two readers in `contract/src/agent-definition.ts`, `owner/test/starter-renames.test.ts` and
  the migrations guard's pairs test (`untangle/starter-renames`).

Retro-check (Fact 17): no process change here.
