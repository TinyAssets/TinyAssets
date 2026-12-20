# owner-bound-widths (2026-12-20)

`untangle/owner-bound-widths`, the open owed line of `limits-literals-frozen.md`: the
owner-bound guard's terms read each width a frozen bound names from it (an agent's, a session
id's, a grant id's, a connection's name), each figure's column named, so a migration that
changes a bound moves its cost. Read at main 4fc1107c6 (#6159).

## Research (Fact 14)

Read before any code changed, at 4fc1107c6: `owner/guards/owner-bound.test.ts` (`termsFor`),
the frozen bounds (`contract/src/limits.ts`), the places the frozen-bounds guard holds each to
(`owner/guards/frozen-bounds.test.ts` `SPELLED`), and each table's make and columns as the
owner's migrations leave them (`owner/src/schema.ts`, every `CREATE TABLE` and `ADD COLUMN`
dumped from `MIGRATIONS`).

### The terms that spell a frozen width as a figure

Each figure, its column, its frozen bound and the migration whose SQL spells it:

| Term | Figure | Column | Frozen bound | Migration |
|---|---|---|---|---|
| `outside_clients` | `128` | `agent` | `AGENT_ID_CHARS` | 23 |
| `native_agents` | `128` | `agent` | `AGENT_ID_CHARS` | 1 |
| `action_receipts` | `128` | `agent` | `AGENT_ID_CHARS` | 17 |
| `vendor_limits` | `128 * 4` | `agent` | `AGENT_ID_CHARS` | 55 |
| `inbound_bindings` | `128` | `agent` (no width since 53: `AGENT_ID`'s) | `AGENT_ID_CHARS` | 53 |
| `conversations` | `128` | `agent` | `AGENT_ID_CHARS` | 1 |
| `conversations` | `256` | `session_id` | `SESSION_ID_CHARS` | 1 |
| `runs` | inside `512` ("ids") | `agent`, `id`, `conversation` | `AGENT_ID_CHARS`, `RUN_ID_CHARS`, `CONVERSATION_ID_CHARS` | 40 |
| `run_schedules` | `4 * 256` | `last_error` | `SCHEDULE_ERROR_CHARS` | 1 |
| `socket_tickets` | `4 * 128` | `grant_id` | `GRANT_ID_CHARS` | 1 |
| `socket_tickets` | `35` | `conversation` | `CONVERSATION_ID_CHARS` | 1 |
| `run_inputs` | `36` | `run` | `RUN_ID_CHARS` | 1 |
| `starter_receipts` | `4 * KIB` | `path` | `MAX_PATH_BYTES` | 3 |
| `ledger_*`, `message_bodies` | `MESSAGE_ID`, 36 | `message_id`, `parent_id` | `MESSAGE_ID_CHARS` | 1 |

The last is the guard's own copy: `MESSAGE_ID = 36`, "a message's (`msg_` and 32)", which
is `MESSAGE_ID_CHARS` ("a ledger message's id (`msg_` and 32 hex)"); the ledger's columns
spell no width (code mints the id), so only the runs' and offers' columns are frozen at it.

Three more read a frozen bound through an alias or a module's limit, so a frozen bound moved
alone leaves them where they were: `MODELS_BYTES`, `BLOB_CHARS`, `EGRESS_BYTES` and
`SCOPES_BYTES` alias `MODELS_JSON_MAX`, `CONNECTION_BLOB_MAX`, `EGRESS_JSON_MAX` and
`SCOPES_JSON_MAX`; `agent_cards` reads `CARD_LIMITS.maxRequest` and `outside_clients`
`Math.min(GRANT_LIMITS.maxScopesBytes, SCOPES_BYTES)`, each the frozen bound by definition
(`registrations.ts`, `grants.ts`); `owner_notices` reads `NOTICE_DETAIL` through `N.detail`,
which a second override (`Bounds.notices.detail`) can move apart from it.

### The frozen columns no term counts

Naming each figure's column shows the columns a term does not count, or counts inside a
figure that names none (a lump):

- `connections.display_name` (`CONNECTION_NAME_CHARS`, the owner's text, any printable code
  point): the term counts the models and the egress scope only.
- `conversations`: the trailing `128` names no column; it covers `id` (35), `last_run` (36)
  and the two times, and not `session_place` (`PLACE_CHARS`, migration 49).
- `run_schedules`: the trailing `256` names no column; `id`, `agent`, `cron`
  (`CRON_MAX_CHARS`), `client` and `last_run` are not each counted.
- `run_grants`: `run` (`RUN_ID_CHARS`), the key, is not counted; its `128` is the
  connection's, a 25-character id.
- `runs`: `512` covers the ids, sources, codes and enums without naming one; twenty numbers
  (counters, flags and times) are counted as none.
- `sandbox_leases.signins` (`SIGNIN_LIST_CHARS`): not counted.
- `connection_flows.redirect_uri` (`REDIRECT_URI_MAX`): inside `4 * KIB` with five other
  columns; `connections.ts` `redirectUri` keeps the caller's text whole (any code point a
  URL takes), so it is up to four bytes a character, 8 KiB alone.
- `owner_backups`: the lists are counted at `MANIFEST_PARTS * SEGMENT_ENTRY`, "a segment's
  entry the wider": true at today's values; a wider `PART_ENTRY` would not be counted.

### How a term can read the width from its bound

- **Imports alone do not show a move.** `termsFor` reads the contract's names as ES
  imports, so nothing can change one and see the cost move but an edit of `limits.ts`.
  `termsFor(bounds)` already takes the module limits a raise overrides (`Bounds`, whose
  overrides no caller passes yet). A frozen bound is the same kind of input: a migration that
  widens a column raises its bound. So the frozen bounds join `Bounds` (`frozen`), and every
  term reads each frozen bound from them (`F`), never an import, alias or copy.
- **What says which tables a bound must move.** The frozen-bounds guard's `SPELLED` lists
  every place the frozen SQL spells each bound: its statement names the table (`CREATE TABLE
  t`, `ALTER TABLE t ADD COLUMN`, or a pattern over a table's makes). So the guard can hold,
  for every frozen bound and every live table its places name, that widening the bound moves
  that table's term. A term charged in bytes (the manifest, the collections) counts what its
  triggers charge, not widths, and a dropped table has no term: both are no width.
- **What a move is.** `termBytes` lays a row out at page granularity, so a wider column may
  not move it; the term's own widths (its row's bytes and its index keys) are what a width
  feeds, so the check reads those. The bound is doubled, not raised by one, so a term that
  counts the wider of two bounds (`owner_backups`' lists) shows the move too.
- **What it does not reach.** A width with no frozen bound stays a figure, named: a model's
  256 (`runs.model`, `egress_reservations.served`, `connection_records.model`) and an E2B
  sandbox's id's 128 (`sandbox_live.sandbox_id`) are owed frozen bounds on
  `untangle/limits-literals-rest`; once one is in `SPELLED`, this check fails until its terms
  read it, so the owed line's builder is shown the terms by the guard, not by a note.

### Units

Each figure stays in the unit the term counted it in: a byte a character where the column
or its one validator holds visible ASCII (an agent id, `AGENT_ID`'s `[A-Za-z0-9._-]`; a
session id, `[!-~]`; a cron, `cron.ts`' fields), four where any code point is kept (a grant
id, a schedule's last error, a connection's name, a redirect URI). `vendor_limits` keeps its
agent at four bytes a character, as it was: more than its ASCII needs, never less.
