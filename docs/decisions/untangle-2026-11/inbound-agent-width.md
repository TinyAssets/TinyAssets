# inbound-agent-width as built (2026-12-19)

`untangle/inbound-agent-width`, owed by `limits-guard.md` (Owed, and its decision on the five
caps): the founder's answer of 2026-12-19 (comment 7859944169 on #6069) that each cap of no
Fact 15 kind is removed or made an owner setting. `INBOUND_AGENT_MAX`, 64, is removed: an
inbound binding's agent is an agent id, held to `contract/src/text.ts` `AGENT_ID` alone.

## Research, in short

Full research: `ta-work/untangle/inbound-agent-width.research.md` (read at main `94b08afa8`).

- `owner/src/inbound.ts` `agentName` was `agentId` and then a second refusal past
  `INBOUND_AGENT_MAX`, whose only reason was the column: `inbound_bindings.agent`'s
  `CHECK (length(agent) BETWEEN 1 AND 64)` in migration 1 (`owner/src/schema.ts`, part 16).
  `AGENT_ID` takes 1 to 128 characters, so an agent whose id was 65 to 128 long could be run,
  mailed and named in a policy, but never bound inbound.
- SQLite changes no CHECK in place: its ALTER TABLE renames a table, or renames, adds or drops a
  column, and a rename rewrites the table's name in trigger bodies
  (https://sqlite.org/lang_altertable.html, read 2026-12-19). Migration 51 is the precedent for
  remaking an exported table.
- The leaders keep an identifier's constraint in one place (PostgreSQL's domains, "abstracting
  common constraints on fields into a single location",
  https://www.postgresql.org/docs/current/sql-createdomain.html, read 2026-12-19). SQLite has
  none, so here the one place is the code's `AGENT_ID`.

## Decisions

1. **Migration 53** makes `inbound_bindings` again with `agent TEXT NOT NULL`, no CHECK on the
   agent: its three capture triggers dropped, the table renamed, made again, its rows copied
   with no trigger firing, the old one dropped, the triggers made again as they stood (as 51
   made `outside_agents`). The column holds an agent id by code alone, as
   `outside_agents.agent_id` and the ledger's `agent_id` columns do; a CHECK spelling
   `AGENT_ID`'s 128 or grammar would be a second definition nothing holds equal to it, as the 64
   was. Its rows come only through `Inbound` (`agentId`) and a restore of a generation this
   platform wrote from them.
2. **`FORWARD`** gives 53 a reason (`AGENTS_WIDENED`): a generation's lines are the same either
   side, but it remakes an exported table, which the migrations guard refuses a null for.
   Declared before the cutover, when no owner keeps a generation, as 51's was.
3. **`agentName` goes**: both callers call `agentId`, whose refusal is the one an agent id
   gets everywhere. `INBOUND_AGENT_MAX`, its frozen-bounds place and its `limits-audit.md` row
   go. `inbound_bindings`' secret and route places are now spelled by both makes of the table
   (`MADE(..., 2, ...)`); the 64 migration 1 gave the agent, and both makes' breaker list's 64
   and profile's 1024, are shared numbers (`SHARED`).
4. **The 10 GB guard** counts the agent at `AGENT_ID`'s widest, 128 (`owner-bound.test.ts`).
   The row already spills to an overflow page, so the term stays 23,011,250 bytes and the
   worst case that ships is unchanged (4,572,886,061 bytes).
5. **The lock** pins 53 (`node ci/kit/locks.ts pin owner HEAD`); the export's shape is the
   same, pinned at schema 53.
6. **`docs/commitments.md`'s `limits` row** stays `owed`, on the other four caps' branches and
   `untangle/limits-literals`; this branch leaves its owed cell.

## Found (Fact 17)

Six other agent-id columns spell `AGENT_ID`'s 128 again in nine places in SQL (`runs.agent` in
each of its four makes, `conversations`, `run_schedules`, `native_agents`, `outside_clients`
(migration 23, with the grammar too) and `action_receipts`), and no guard holds any of them
equal to `AGENT_ID`: the frozen-bounds guard reads only the contract's frozen bounds, and none
is 128. A wider `AGENT_ID` would be refused by those tables' CHECKs, loudly, but nothing says
they change together. It is its own PR: it ties several exported tables, `runs` among them, and
changes the frozen-bounds guard's accounting of every other 128.

## Owed

- [ ] `untangle/agent-id-columns`: each agent-id column's 128 in the owner's SQL (`runs.agent`,
  `conversations.agent`, `run_schedules.agent`, `native_agents.agent`, `outside_clients.agent`,
  `action_receipts.agent`) held to `contract/src/text.ts` `AGENT_ID`, by one frozen bound the
  grammar is built from and the frozen-bounds guard spells at each place, or the column's own
  width dropped as `inbound_bindings`' was (migration 53).
