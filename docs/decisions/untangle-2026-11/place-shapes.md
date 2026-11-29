# place-shapes as built (2026-11-28)

`untangle/place-shapes`, PL1 of ADR-040's placement block (`tasks.md` Step 5): the stored
shapes before real data, in one owner migration (36), with `untangle/runs-wait-message`
absorbed. ADR-040 and `placement.md` hold the decisions; this file holds what the code
research found before each mechanism was built (Fact 14), the redesigns, and what is owed.

## Research on main a18dd8776, mechanism by mechanism

- **The credential kind.** `vendor_login_in_sandbox` is written by the owner (`runs.ts`
  `choose`), stored in `runs.credential` (baseline CHECK), crosses RPC to the sandbox Worker
  (`SandboxStart.credential`), passes straight into the runner's start document
  (`control.ts` `startDocument`), and keys three record maps (`cli.credential`,
  `per_credential`, `unattended`), which the runner reads from its own bundled copy
  (`engine.ts`, `runner.ts`, `session.ts`).
  - The runner protocol records the field's type, `string`, not its values
    (`protocol.json` 5 and 6). The value a live runner of an older deploy reads changes with
    the rename. A runner bundled before it, handed `vendor_login`, fails the run loudly
    (`engine.ts` `invocation`: "engine ... does not run on vendor_login"), and so does one
    after it handed the old word. So no protocol bump is needed for safety, and #5857 owns
    protocol 6. Mapping the old word in the document was rejected: the device runner
    (PL5) shares this core, and "in sandbox" would be false there.
  - The sandbox Worker deploys before the owner (`deploy/facts.ts` `WORKERS`). It now refuses
    a start whose credential is not a kind it knows, before anything launches, so the old
    owner's word in the deploy's seconds-long window fails loudly, never as a key run with no
    key. `platform.json` `forward` names the sandbox: its version before reads the new
    owner's `vendor_login` as no sign-in.
- **The runs row.** SQLite changes no CHECK in place, so `runs` is made again. Two triggers on
  `egress_reservations` write `runs`; a rename of `runs` would point them at the old table,
  so they are dropped first and made again after. `runs.seq` is AUTOINCREMENT and is the
  runs list's cursor: the sequence row is carried over, so no seq is reused.
- **Sign-ins.** `engine_signins` was keyed by engine alone (the owner's own sandbox's), and
  its `models` column was read by nothing ("its drop owed", `strongest-plan.md`). It is made
  again keyed `(engine, place)`, `models` dropped (Fact 17). A client's sandbox's sign-ins
  stay on its lease row (`sandbox_leases.signins`), already per place.
- **The record verdicts.** `cli.login.hosted_use` is the attended sandbox verdict and
  `cli.unattended[credential]` the unattended one, both read by three callers
  (`signin.ts` `signinsOn`, `runs.ts` `allows`, the doors' `sourceList`). Both are now
  keyed by the place an engine runs, `device` or `sandbox` (`ENGINE_PLACES`): `login.use`
  and `unattended.<place>.<credential>`. The device verdicts are ADR-040 decision 9's
  table's, with its citations. A vendor's own agent is a wake record's place, not an
  engine's, so it has no key here. `read_note` had no record using it: it goes.
- **The tier.** `TierNumbers.runs` was held against live runs (`runs.ts` `admit`, refused
  `tier_runs`; mail alone waited). Leases already are the sandboxes: one an authority, held
  by a live run or a sign-in (`files.ts` `liveLeases`). The rename of the control record's
  key is a KV value's shape: a live record still holding `runs` is read malformed whole and
  every gate closes, as `fact15-defaults-2.md` decided for such a record; the deploy kit's
  dark and routes runs stop on it, naming it, and the founder replaces it (owed below).
- **The `places` table.** The policy document's tables validate in one function and change
  by an agent's proposal through `edited`, whose rule is that a `set` names no list. A list
  of places is one ordered setting, so a `set` names it whole; `fallback_agents` is a list of
  names, added and removed by entry, as the action rules are.
- **What follows an agent's file.** The files' table tells each module of a path a change
  made or took away, in the change's own unit (`FileReaction`; the ledger's identity uses
  it). A sync commit names each path once (`syncOps`, "a sync op names one workspace path,
  once"), with its end state, so delete-and-recreate within one sync is a write and never a
  removal: per-path reactions already see the end state ADR-040 means. A rename away records
  the old path gone. So the policy follows the same reaction, no new hook.
- **The retired `agent.json` keys.** `choose` honoured them for a named engine
  (`credential`) and for any engine (`connection`), and about 40 tests and both recorders
  pinned a key through them. Retiring them with nothing reading the owner's pin would leave
  an owner unable to run an engine on a key while its plan is connected. So `choose` reads
  the owner's pin (`places.sources`) exactly where it read the file's two keys, with the same
  meaning: a key's connection, or a subscription's engine. PL2 builds the rest of the rule
  around it.

## Decided

1. **`CredentialKind` is `vendor_login | api_key`**; a run's place is `runs.place`
   (`sandbox`, `device:<id>`, `main:<agent>`, the CHECK taking all three so PL2 and PL4 need
   no migration of it), chosen with the source and kept once the run starts
   (`runs_source_kept`). Every run's place is `sandbox` until the place rule (`PLACE`).
   The receipt carries it.
2. **Admission counts sandboxes.** A run joins its authority's live sandbox, counting none;
   it opens one only within `TierNumbers.sandboxes`; past them it is written `waiting`, code
   `tier_sandboxes`, and the lane starts it once a sandbox frees (`nextWaiting` picks the
   first waiting run whose authority holds a live lease, or any while there is room). The
   mail-only special case goes: every run waits alike. A sign-in's lease is a sandbox too,
   so the sign-in doors that give one back sync the schedule, a door's run written waiting
   syncs it, and the lane looks again at each live lease's lapse while a run waits for a
   sandbox (reviews of 4b76e7ab6 and 6f3828180). `tier_runs`
   is gone; the lane's internal "not its turn" is `tier_sandboxes`. The app says "waiting for
   a free sandbox".
   Runs inside one sandbox are bounded by the run pool, `RUNS_CEILING` (owed below).
3. **The record verdicts are keyed by place** (above). The sandbox's are what the control
   record's switch falls back on, as before.
4. **The `places` table** (`contract/src/policy-document.ts`): `order` (`attended`,
   `unattended`, `unattended_due`, `warm_first`), `agents.<name>.places`, `default_places`,
   `sources.<name>` (`{ source, connection? }`), `metered` (`fallback`, `fallback_agents`).
   Every list of places is distinct kinds of `main_push`, `main_pull`, `device`, `sandbox`,
   at least one, the sandbox last or absent (`SANDBOX_NOT_LAST`).
5. **An agent's `agent.json` gone** (`Policy.agentFiles`): its key pin, a subscription pin
   the sandbox runs (by the record's own sandbox verdict, `login.use.sandbox`, or the
   operator's switch turned on for it, as Codex's is once OpenAI answers; a switch turned
   off for an incident never makes a grant a restriction: reviews of 4b76e7ab6 and
   6f3828180) and its place
   in `fallback_agents` go, as one write receipted under `agent_gone`; its `places` and a pin
   to a plan the sandbox does not run stay. The owner is told, in words that fit a delete and
   a rename: "Your research agent is gone (deleted or renamed away): ... went with it. ...
   stays on the name." Nothing comes back when the name is recreated.
6. **`agent.json`'s `credential` and `connection`** are refused `agent_file_invalid`, naming
   the owner's pin. The app's "Runs on" and "API key connection" fields go, and its e2e test
   now holds that the form writes neither. The starter names neither, and the importer maps
   none (checked: no `credential` or `connection` in `platform/starter/` or
   `platform/import/`).
7. **`Runs.#place` is `#sourceLabel`**, and the preview's field is `source`: the source label
   is not where a run runs.
8. **The wording**: Fact 15's tier, `limits-audit.md`'s rows, the owner-object and doors
   specs, `engines-replan.md`, the app's plan view, the site's plans copy, its boundary test,
   its spec and the website skill say simultaneous sandboxes. `limits.ts` calls ADR-035's
   rule "the body rule".
9. **#5865's review nits**, fixed in ADR-040 and `tasks.md`: the notice's words fit a rename;
   a subscription pin the sandbox runs is named a grant; "agent" in "never runs agent B" is
   the name; "a sync that removes it" is the sync's end state; `tasks.md`'s long lines rewrapped.

## What the recorders show, and why each differs

- **rpc, rv:** the export header's schema is 36 (migration 36).
- **rv:** the recorders' agent on a key is pinned by the owner's policy, so `policyRead` holds
  `places.sources` at generation 2, and its `agent.json` lost its two retired keys, so
  `storageUsage` reads 64 bytes fewer. The run receipt carries `place`; the model preview's
  source label is `source`.
- **wire:** a policy proposal's refusal words name the places table's lists.

## Untangle

Fixed in scope: the credential kind naming a place; the verdicts with no field for a place;
the sign-ins assuming one place; the source label called "place"; mail's special case for the
tier; the tier counting runs; an unread column; an unused record field (`read_note`); the
agent-file path test held in the ledger alone (now `agentOfFile`, which the policy shares);
the app's plan view reading `runs`. Left: below, each with its branch.

## Owed

- [ ] The live control record holds `tiers.<tier>.runs`, which every reader now reads
  malformed: the founder's operator run (`deploy.ts` mode `control --replace` from
  `deploy/control.json`) writes it with `sandboxes`, the same run that sets
  `sandbox_concurrency_ceiling` to 10 (`placement.md`), before the next stage deploy
  (`live:` the founder's operator run).
- [ ] Runs inside one sandbox are bounded by the run pool (`RUNS_CEILING`), not yet by the
  VM's measured memory per CLI that ADR-040 decision 6 names: the measurement in a throwaway
  sandbox of the pinned template, and its ceiling, recorded in `limits-audit.md` and held at
  admission (`live:` a sandbox probe the coordinator runs, then `untangle/runner-core`).
- [ ] `engine_signins` holds at most `ENGINE_SIGNINS` (64) rows, sized for the sandbox's
  engines; a device's sign-ins are counted with the devices once pairing bounds them
  (`untangle/device-door`).
- [x] The ranking's own `place` (`sources/src/ranking.ts` `Ranking.place`, `auto.ts`
  `Candidate.place`: where the ranking puts a model) is a second meaning of the word
  (`untangle/place-rule`, which owns the ranking). Done: `rank` (`place-rule.md`).
