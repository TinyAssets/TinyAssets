# owner-bound-widths as built (2026-12-20)

`untangle/owner-bound-widths`, the open owed line of `limits-literals-frozen.md`: the
owner-bound guard's terms read each width a frozen bound names from it (an agent's, a session
id's, a grant id's, a connection's name), each figure's column named, so a migration that
changes a bound moves its cost. Read at main 4fc1107c6 (#6159); research 5bcdddfed, build
361e6612c and 061520ec6; review fixes 5a76a5a08 and an agent's source reference's (Review, below).

## Untangle check

What the guard's terms held, each under the fix that removes it:

- One width, one place: every frozen bound a term reads, it reads from `termsFor`'s `F` (the
  contract's frozen bounds under `Bounds.frozen`), never an import, a figure or an alias.
  - Figures: an agent's 128 in seven terms (`outside_clients`, `native_agents`,
    `action_receipts`, `vendor_limits`, `inbound_bindings`, `conversations`, and inside the
    runs' `512`), a session id's 256, a grant id's `4 * 128`, a schedule's last error's
    `4 * 256`, a conversation id's 35, a run id's 36 and a starter path's `4 * KIB`.
  - Copies: the guard's `MESSAGE_ID = 36` (`MESSAGE_ID_CHARS`), and the aliases
    `MODELS_BYTES`, `BLOB_CHARS`, `EGRESS_BYTES` and `SCOPES_BYTES`.
  - Module limits read for a column's width: `CARD_LIMITS.maxRequest` (`CARD_REQUEST_MAX`) and
    `Math.min(GRANT_LIMITS.maxScopesBytes, SCOPES_BYTES)`: the column's frozen bound is its
    widest, so the term reads it; `Bounds.notices.detail`, a second way to move
    `NOTICE_DETAIL`, goes, and `maxRequest` and `maxScopesBytes` leave the overrides.
  - The guard imports the contract's limits once, as `FROZEN`.
- Each figure's column named: the term of every table a frozen bound is spelled in is
  written as `record({ <column>: <width>, ... })`, every column of the table as the migrations
  leave it by its name, and `unnamed` holds it (Review, below).
  Naming them showed columns no figure counted, now counted: `connections.display_name`,
  `conversations`' `session_place`, `id` and `last_run`, `run_schedules`' `id`, `agent`,
  `cron`, `client`, `last_run` and `due_s`, `run_grants.run`, `sandbox_leases.unnamed_at`, and
  the runs' twenty numbers; `connection_flows.redirect_uri` at four bytes a character, not
  inside 4 KiB.
- A name for two things: the guard's `AGENT_ID = 22` (a ledger agent's minted id) beside
  `text.ts`' `AGENT_ID` (an agent's 128-character name) is `LEDGER_AGENT_ID`.
- An assumption no check held: `owner_backups` counted its lists at `SEGMENT_ENTRY`, "a
  segment's entry the wider"; it reads the wider of the two, and the manifest test's row
  check is the term's own row (`TERMS["owner_backups"].bytes`), not a second sum.
- Held from now: `unmoved` doubles each frozen bound and requires every live table its frozen
  SQL spells it in to widen its term's row, so a figure, a copy or an uncounted column fails
  the guard by name; a bound added to `SPELLED` later (a model's, an E2B sandbox id's) fails
  it until its terms read it.

The diff adds no shim, alias, copy, test-only hook or special case: it removes four aliases,
a copy (`MESSAGE_ID`), four second reads of contract bounds through their modules' source
(`MAX_KEYS`, `MAX_DEVICES`, `MAX_PAIRINGS`, `MAX_INTENT_CHUNKS`, now `F`'s), an unused
import (`ENGINE_SIGNINS`) and a second override. `Bounds.frozen` is `termsFor`'s input as
the module limits are, and `unmoved(terms)` takes its terms as the guard's other checks take
theirs (`covered(terms)`, `ownerTables(schema)`), so its own test can show it sees a figure.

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
- `sandbox_leases.signins` (`SIGNIN_LIST_CHARS`): not counted. Corrected by the build: the
  research's dump left out `ALTER TABLE ... DROP COLUMN`, and migration 38 drops it; the check
  found the place, and now passes a place whose column a later migration drops.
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
  feeds, so the check reads those. Corrected by the build (061520ec6): an index key holds a
  column too, so a term whose row spelled `MESSAGE_ID_CHARS` as 36 passed on its index alone
  (the mutation table below); the row holds every column, so the check reads the row. The
  bound is doubled, not raised by one, so a term that counts the wider of two bounds
  (`owner_backups`' lists) shows the move too.
- **What it does not reach.** A width with no frozen bound stays a figure, named. An E2B
  sandbox's id's 128 (`sandbox_live`'s row and its index key) gets its bound,
  `SANDBOX_ID_CHARS`, from #6166 (`untangle/limits-literals-doors`), which closes main's owed
  line for it (`limits-literals-frozen.md`'s `untangle/limits-literals-rest`, which #6171
  re-owes to the doors, so the line moves with #6166); this branch was to land after #6166 and
  read it (Review, 1 and 5), but landed first, and #6166 made the swap (2026-12-27). A model's
  256 (`runs.model`, `egress_reservations.served`, `connection_records.model`) is #6171's
  `MODEL_NAME_CHARS`, read since main's merge (Main merged, below). Once a bound is in
  `SPELLED`, this check fails until its terms read it, so its builder is shown the terms by the
  guard, not by a note.

### Units

Each figure stays in the unit the term counted it in: a byte a character where the column
or its one validator holds visible ASCII (an agent id, `AGENT_ID`'s `[A-Za-z0-9._-]`; a
session id, `[!-~]`; a cron, `cron.ts`' fields), four where any code point is kept (a grant
id, a schedule's last error, a connection's name, a redirect URI). `vendor_limits` keeps its
agent at four bytes a character, as it was: more than its ASCII needs, never less.

## Decisions

1. **The frozen bounds are an input of `termsFor`** (`Bounds.frozen`, read as `F`), as the
   module limits a raise overrides are. Every term reads every contract bound from `F`; the
   guard imports the contract's limits once (`FROZEN`), for its other checks.
2. **One check, from `SPELLED`, not a list of widths** (`unmoved`): each frozen bound doubled,
   every live table one of its places names must widen its term's row. A term charged in
   bytes, a dropped table and a dropped column are no width. It failed first, at 361e6612c's
   mechanism with main's terms, on 22 places: `PART_ENTRY: owner_backups`,
   `CRON_MAX_CHARS` and `SCHEDULE_ERROR_CHARS: run_schedules`, `RUN_ID_CHARS` on `run_inputs`,
   `run_grants`, `conversations` and `run_schedules`, `CONVERSATION_ID_CHARS: socket_tickets`,
   `PLACE_CHARS: conversations`, `AGENT_ID_CHARS` on `runs`, `conversations`, `run_schedules`,
   `native_agents`, `action_receipts`, `outside_clients` and `vendor_limits`,
   `SESSION_ID_CHARS: conversations`, `GRANT_ID_CHARS: socket_tickets`,
   `SIGNIN_LIST_CHARS: sandbox_leases` (a dropped column: the check's fix, decision 4),
   `REDIRECT_URI_MAX: connection_flows`, `CONNECTION_NAME_CHARS: connections` and
   `MAX_PATH_BYTES: starter_receipts`.
3. **Each term of a table a frozen bound is spelled in names every column** (`record`), each
   at the widest its column or its validator holds, in the unit the term used (Units, above). A
   number is `NUMBER` (9), the guard's own unit; a fixed id or hash its length. As first built
   (361e6612c) this held for the terms that spelled a frozen width as a figure, and not every
   column of `outside_clients` and `connections`; the review found it, and 5a76a5a08 names every
   column of each of the 31 such terms, held by a guard (Review, below).
4. **A dropped column spells no width** (`dropped`): migration 38 drops `sandbox_leases.signins`
   (`SIGNIN_LIST_CHARS`), which migration 1's frozen text still spells.
5. **The worst case moves**, every figure the guard prints, at 061520ec6:
   4,588,915,757 to 4,614,494,807 bytes (45.89% to 46.14% of the 10 GB, 411.1 to 385.5 MB
   under half). `conversations` takes 25.6 MB of it (33.9 to 59.5 MB): with its id, last run
   and session's place counted, its widest record passes the 1,002 bytes a `WITHOUT ROWID`
   page keeps in place, so each spills an overflow page. `connection_flows` 0.30 to 0.51 MB,
   `native_agents` 1.53 to 1.32 MB (its three numbers at `NUMBER`, not `4 * 8`); every other
   term's cost is unchanged, its row a few bytes wider or narrower within its page share.
   `limits-audit.md` states the new worst case (the guard holds it equal), and its rows for
   `conversations`' share, `connection_flows`' share, `REDIRECT_URI_MAX` and
   `SIGNIN_LIST_CHARS` (frozen text alone since migration 38) are corrected. The room left
   holds: `limits-audit.test.ts` passes (STORE's quarter, the hot ceiling, the log's share).
6. **No owner source, contract value or migration changes**, and the sandbox recipe does not
   move. Main's merge edits one contract comment, `contract/src/limits.ts`'
   `SIGNIN_LIST_CHARS` (Main merged, 4), which moves no recipe: the image's install does not
   read that comment (#6167).

## Mutations

Each run alone on 061520ec6 (or, for the first, its parent's tree), the owner-bound guard
run, then restored from git:

| Mutation | Result |
|---|---|
| main's terms under the new check (361e6612c's mechanism) | fails: the 22 places of decision 2 |
| `conversations.session_id` the figure 256 | fails: `SESSION_ID_CHARS: conversations` |
| `socket_tickets.grant_id` the figure `4 * 128` | fails: `GRANT_ID_CHARS: socket_tickets` |
| `runs.agent` the figure 128 | fails: `AGENT_ID_CHARS: runs` |
| `connections.display_name` not counted | fails: `CONNECTION_NAME_CHARS: connections`, and "counts the bounds the sources hold" (672000, not 672512) |
| `conversations.session_place` not counted | fails: `PLACE_CHARS: conversations`, and the doc's worst case (4,588,902,307) |
| `connection_flows.redirect_uri` the figure `4 * 2048` | fails: `REDIRECT_URI_MAX: connection_flows` |
| `run_schedules.last_error` the figure `4 * 256` | fails: `SCHEDULE_ERROR_CHARS: run_schedules` |
| `owner_backups`' lists at `SEGMENT_ENTRY` alone | fails: `PART_ENTRY: owner_backups` |
| `run_offers.handed` the figure 36 | fails: `MESSAGE_ID_CHARS: run_offers` (at 361e6612c, which read index keys too, it passed: decision 2's row) |
| `agent_cards.request` the figure 4096 | fails: `CARD_REQUEST_MAX: agent_cards` |
| `dropped` finding none | fails: `SIGNIN_LIST_CHARS: sandbox_leases` |
| charged terms checked too | fails: `PLACE_BYTES` on `collection_rows` and `collection_history`, `CHUNK_BYTES: file_chunks`, `INLINE_BYTES: file_contents` |
| `tableOf` asking a space after a table's name | fails: the self-test (`PLACE_CHARS: conversations` alone, no `CREATE TABLE` head read) |
| `limits-audit.md` at main's worst case | fails: "is the worst case limits-audit.md states" |

The review's fixes, each alone on 5a76a5a08 (the last two on the commit after it), restored
from git:

| Mutation | Result |
|---|---|
| `record` keeps no names (ffa3c38e5's shape: a sum) | fails: `unnamed` lists the 31 tables, "names no columns" |
| `outside_clients.client` not named | fails: `outside_clients: client is not named`, and its rows' bytes (67,736,000, not 67,928,000) |
| `connections.lease_id` not named | fails: `connections: lease_id is not named`, and its row (672,760, not 672,784) |
| `egress_reservations.day` not named | fails: `egress_reservations: day is not named` |
| a column `devices` lacks named | fails: `devices: gone is no column` |
| `unnamed` skips the frozen-bound tables | fails: its own test misses `outbox: outbox names no columns` |
| `spelledTables` not throwing | fails: "expected [Function] to throw" |
| `agent_cards.request` at a byte a character | fails: the doc's worst case (4,614,494,807) |
| `limits-audit.md` at ffa3c38e5's worst case | fails: "is the worst case limits-audit.md states" |
| `outside_agents.source_ref` the figure 64 | survives, and stays unheld: `CLIENT_REF_CHARS` (#6171) is spelled in no migration, so `unmoved` never doubles it, and the figure moves no cost, the row taking a whole page at worst fill either way. What held the reconciliation loudly was `SOURCE_REF_CHARS`' read, `inline("ledger", /printable\(ref, ([0-9]+), "source_ref"\)/)`, which would have thrown once `ledger.ts` spelled the bound by name (Review, 5). Superseded by Main merged, 3: both terms read `4 * F.CLIENT_REF_CHARS`, and nothing reads `ledger.ts`' 512 |
| `outside_agents.disabled_reason` not named | fails: `outside_agents: disabled_reason is not named` |

## Checked and left

- Fact 17: no process change (skill, gate or doc rule), so no retro-check is owed. The check
  is a guard's: it is the retro-check of the built work, run over every frozen bound.
- `vendor_limits` keeps its agent at four bytes a character (Units): more than needed.
- The check holds a bound to a table, not to each of its columns: a table with two columns
  at one bound passes when one moves. Two have two today, and each term reads the bound for
  both: `wake_callbacks` (`blob` and `previous_blob`, each `DOORBELL_BLOB_CHARS`) and
  `owner_notices` (`detail` and `said`, each `4 * NOTICE_DETAIL`). Counting places would not
  tell columns: `message_bodies` spells `PLACE_BYTES` twice for its one body.
- `Bounds`' module overrides (`collections`, `ledger`, ...) have no caller but `termsFor`'s
  default; `frozen` is now passed (`unmoved`), the same mechanism.
- Importing `SPELLED` runs the frozen-bounds guard's tests inside the owner-bound file, as
  `limits-audit.test.ts` runs the owner-bound one's: the three files run in 4.5 s (vitest's
  duration, 67 tests), 7.8 s with start-up.
- The other builders: the first five landed in this order (#6163, #6169, #6171, #6168,
  #6166), and #6173 is to land last:
  #6171 (`untangle/limits-literals-rest`) is in, and main's merge reads its bounds (Main
  merged, below); #6166 (`untangle/limits-literals-doors`) landed after this branch
  (2026-12-27) and swapped `sandbox_live`'s two 128s for its `SANDBOX_ID_CHARS`; #6173
  (`untangle/limits-literals-owner`) lands after it and reconciles the ledger's widths
  (6168a). (Done in #6173, 2026-12-27: it landed last, at 8ae008949, the ledger's widths
  read by name.)

## Review (#6168 at ffa3c38e5)

The review blocked on four findings, each fixed in 5a76a5a08; a fifth came from #6171 (5):

1. **The tick was untrue.** `outside_clients` named 4 of its 17 columns and `connections` 3 of
   its 18 ("within `ROW`" was not so: `ROW` is a row's own overhead), and the terms of
   `egress_reservations`, `action_requests`, `ledger_messages`, `wake_callbacks`,
   `sandbox_signins`, `device_pairings`, `owner_keys` and `connection_records` held a frozen
   bound beside figures that named no column. Now:
   - **Every table a frozen bound is spelled in has a term that names its every column**
     (`record`): its row is `ROW` and the named widths' sum, and the term carries the names
     (`Term.columns`). The 31 terms, by `SPELLED`: `action_receipts`, `action_requests`,
     `agent_cards`, `connection_flows`, `connection_records`, `connection_secrets`,
     `connections`, `conversations`, `device_pairings`, `devices`, `egress_reservations`,
     `engine_signins`, `inbound_bindings`, `ledger_messages`, `message_bodies`,
     `native_agents`, `outbox`, `outside_clients`, `owner_backups`, `owner_keys`,
     `owner_notices`, `run_grants`, `run_inputs`, `run_offers`, `run_schedules`, `runs`,
     `sandbox_signins`, `socket_tickets`, `starter_receipts`, `vendor_limits` and
     `wake_callbacks`. Two more name theirs too: `sandbox_leases` (its one frozen bound's column
     dropped, decision 4) and `sandbox_live`, which spells an E2B sandbox's id's 128 twice, its
     row's `sandbox_id` and its index key (`sandbox_live_by_age: key(128)`): #6166, landing
     after this branch (2026-12-27), swaps both for `F.SANDBOX_ID_CHARS`.
   - **A guard holds it** (`unnamed`): it runs the migrations in Node's SQLite (as
     `ci/kit/locks.ts` does) and reads each table's `table_xinfo` (`LIVE_COLUMNS`), then fails
     a named column the table lacks, a column the term does not name, and a table a frozen bound
     is spelled in whose term names none. Cheap (a second, once) and sound (SQLite's own column
     list, not a parse), so a migration that adds, drops or renames a column fails the guard
     until the term counts it. It found `seq` in `runs` and `action_receipts` (a rowid alias,
     counted at `NUMBER`).
   - **Columns with no CHECK**, each bounded by its one writer and named in the term's comment:
     `connections.lease_id` (`randomHex(12)`, 24), `connection_secrets.connection_id` (a
     connection's id), `agent_cards.source_ref` (the binder's source's reference, 64 as
     `outside_agents` counted it; superseded by Main merged, 3: `4 * F.CLIENT_REF_CHARS`) and
     `digest` (SHA-256 hex), `outside_clients.name`
     (`grants.ts`, CLIENT_NAME code points), `egress_reservations.day` and `month`
     (`money.ts` `periods`, 10 and 7), `wake_callbacks.agent_id` (the ledger's own id),
     `ledger_messages`' ids, room, client message id, parent and body's hash, and
     `message_bodies`' id and room (`ledger.ts` mints or validates each), and (review 6168b)
     `connection_flows`' `connection_id`, `session_id` and `verifier` (`connections.ts`
     `#beginFlow`: a connection's id, the owner session's hash, a 43-character base64url
     verifier). Every named table's text columns with no CHECK were listed from SQLite's makes
     and each checked against its term's comment.
     None is owed: each has one writer that bounds it.
   - **One undercount found**: `agent_cards.request` was counted at `CARD_REQUEST_MAX` bytes,
     but it is that many code points (`registrations.ts` `codePoints`, the schema's check in
     characters), so four bytes a character. The worst case moves 4,614,494,807 to
     4,616,952,407 bytes (46.14% to 46.17%, 385.5 to 383.0 MB under half): `agent_cards` 2.2 to
     4.6 MB. Every other new column fits its row's page share: no other term's cost moves
     (`connections`' row 672,512 to 672,784 bytes, under its next overflow page).
     `limits-audit.md` states it, `CARD_LIMITS`' row says characters, and the
     `CONNECTION_LIMITS.maxConnections` row says the term counts every column.
2. **A bound no term can read.** `unmoved` read `values[bound]!` from `FROZEN`, and `SPELLED`
   also lists `RUNS_CEILING`, `SEGMENT_LEAST_BYTES` and `SHARE_BYTES`. `spelledTables`, which
   `unmoved` and `unnamed` share, throws naming a bound spelled in a table that is no frozen
   bound; none of the three is today.
3. **`INLINE_FILE` read `INLINE_BYTES` a second way** (`constant("files", ...)`): gone, the
   guard reads `FROZEN.INLINE_BYTES`. No other `constant(`, `named(` or `inline(` read reads a
   frozen bound (each checked against `contract/src/limits.ts`' exports).
4. **`limits-audit.md`'s `maxConnections` row** described the term as its models and egress
   scope: it now says every column.

5. **An agent's source reference** (#6171's finding, which names its bound
   `CLIENT_REF_CHARS`): `outside_agents.source_ref` was counted at 64 bytes, and
   `agent_cards.source_ref` at 64 "as `outside_agents` counts it"; no column checks it, and
   `ledger.ts`' `source` takes 512 printable code points. Both then read the validator's figure
   (`SOURCE_REF_CHARS`, read from `ledger.ts` as the room and message ids are; superseded by
   Main merged, 3: both read `4 * F.CLIENT_REF_CHARS`, and nothing reads `ledger.ts`' 512),
   four bytes a character, and `outside_agents` names its every column (`record`). Naming them
   found one more: `disabled_reason`, counted at 64, is 200 code points (`ledger.ts`'
   `disable`, no CHECK), now `4 * REASON_CHARS`. `outside_agents` moves 4.1 to 5.1 MB, the
   worst case to 4,617,977,157 bytes (46.18%, 382.0 MB under half): its row (863 to 3,647
   bytes) now takes a whole page at worst fill, which the reason alone does; the source
   reference moves no cost by itself, nor in `agent_cards` (its row past a page already).
   `limits-audit.md` states it, and its `maxAgentRows` row (`outside_agents` 5.1 MB,
   `native_agents` 1.3 MB, stale at 1.5 since 061520ec6). #6171 landed before this branch,
   and this branch's merge of main after it made both terms read `4 * F.CLIENT_REF_CHARS` in
   place of `SOURCE_REF_CHARS`, which went (Main merged, 3). Until that merge
   `SOURCE_REF_CHARS`' `inline` read would have thrown once `ledger.ts` spelled the bound by
   name, so the swap could not be missed. #6166 landed after this branch (2026-12-27) and made
   `sandbox_live` read `F.SANDBOX_ID_CHARS` in both its 128s.
   `4 * REASON_CHARS`, read from `ledger.ts`, stands until #6173
   (`untangle/limits-literals-owner`), which lands after this branch, replaces it with its named
   `DISABLE_REASON_CHARS`: #6173 rebuilds the room, parent, client message id, disabled reason
   and display name widths on this branch's `record`, and this branch leaves those terms to it.
   (Done in #6173, 2026-12-27: `outside_agents.disabled_reason` reads
   `4 * DISABLE_REASON_CHARS`, imported from `ledger.ts`; the figure is still 200.)

## Review 6168a (#6168 at 62c867906)

The review blocked on the landing order (the lines above now follow it) and four nits, each
fixed in 929b4c755:

- The surviving source reference mutation says why it stays unheld, and what holds the
  reconciliation instead (the mutation table).
- `sandbox_live`'s two 128s, its row and its index key, are both named for the swap (Review, 1).
- `unnamed` found a frozen-bound table's term by the table's name alone, so it skipped a table
  that another term covers through its `tables`. It now finds the covering term as `unmoved`
  does (`coverOf`, which both use), skips only a charged one, and names a table no term covers.
  Its self-check covers `outbox` through an uncharged term (`mail names no columns`) and leaves
  `owner_keys` with no term (`no term covers it`).
- `AGENT_NAME_CHARS = 80` copied `ledger.ts`' `displayName` (`codePoints(value) > 80`): read with
  `inline` as its neighbours are, and held at 80 by "counts the bounds the sources hold".
  #6173 exports it as `DISPLAY_NAME_CHARS` and switches the read.

Mutations of its guard change, each alone on 929b4c755, restored from git:

| Mutation | Result |
|---|---|
| `unnamed` looks a table's term up by its name alone | fails: `file_chunks` and `file_contents` (the manifest's) "no term covers it", and the self-check |
| a table no term covers not named | fails: the self-check misses `owner_keys: no term covers it` |

`AGENT_NAME_CHARS` read with `inline` moves no figure (80 either way), so it has no mutation of
its own: "counts the bounds the sources hold" holds the read at 80.

Not done: 46 uncharged terms name no columns and still spell their rows as sums. 44 of them
cover a table no frozen bound is spelled in (`rooms`, `ledger_wakes`, `archive_segments` and
the rest); two cover none (`tables: []`): `archive_segments_small`, an index's entry, and
`owner_backups_kept`, more rows of `owner_backups`. `unnamed` holds any term that names its
columns, so naming them is the guard's reach widening, not a new check: owed below.

## Main merged (main 5d1f48fac, 2026-12-27)

Merged after #6163, #6169, #6171, #6162 and #6167 landed; #6166 was not in at that merge.

1. **`outbox.request`** (#6162, migration 60, `POST_REQUEST_BYTES`, a frozen bound): main
   counted it inside the row's sum, from the frozen bound (`ROW + 32 + 4 * PRINCIPAL_CHARS +
   4 * 64 + 8 + POST_REQUEST_BYTES`); the merge adds the column's name and the read through
   `F`: the term is a `record`, `request: F.POST_REQUEST_BYTES`. `outbox`'s cost is main's,
   30.5 MB.
2. **A model's 256** is #6171's `MODEL_NAME_CHARS`, in `SPELLED` at its seven places, so
   `unmoved` doubles it: `runs.model`, `egress_reservations.served` and
   `connection_records.model` read `F.MODEL_NAME_CHARS` in place of main's
   `MODEL_ID_BYTES = 256` and its bare 256s in `runs` and `egress_reservations` (this branch
   had named the figure `MODEL_NAME_BYTES`), which go. Every writer takes visible ASCII
   (`gateway.ts` `MODEL_NAME`, `model-record.ts` `MODEL_ID`), so a character is a byte.
3. **An agent's source reference** reads #6171's `CLIENT_REF_CHARS`: `outside_agents` and
   `agent_cards` take `4 * F.CLIENT_REF_CHARS` (the binder holds a ref to it, `binding.ts`),
   in place of `SOURCE_REF_CHARS` read from `ledger.ts`, which goes; this ticks
   `limits-literals-rest-2.md`'s owed line. `ledger.ts` still spells its own 512
   (`printable(ref, 512, ...)`), #6173's on the owner's line in `limits-literals.md`. (Done
   in #6173, 2026-12-27: `ledger.ts` reads `CLIENT_REF_CHARS`, 512, and spells no figure.)
4. **The `SIGNIN_LIST_CHARS` comment** (Owed, below): since #6167 a limit the image's install
   does not read moves no recipe, so the reason it was left is gone; the comment says it bounds
   frozen text alone, and `sandbox/guards/template.test.ts` holds `RECIPE` unmoved.
5. **The worst case** is 4,644,087,657 bytes (46.44%, 355.9 MB under half): main's
   4,615,026,257 (#6162) and this branch's +29,061,400 add with no overlap.
   `limits-audit.md` and `limits-literals-frozen.md`'s tick state it. (4,643,253,916 bytes
   since #6173, 2026-12-27, which costs `ledger_usage` as its one row: 46.43%, 356.7 MB under
   half; both now state that.)

Mutations at this merge, each alone, restored after:

| Mutation | Result |
|---|---|
| `connection_records.model` the figure 256 | fails: `unmoved`, "reads each width a frozen bound names from that bound", one table |
| `outbox.request` not named | fails: `unnamed`, `outbox: request is not named`; `unmoved`, `POST_REQUEST_BYTES: outbox`; and the doc's worst case (4,617,977,157) |
| `outbox.request` the figure 25,000 | fails: `unmoved`, `POST_REQUEST_BYTES: outbox` |
| `agent_cards.source_ref` at `4 * 512` | survives, unheld as before (Review, 5): `CLIENT_REF_CHARS` is spelled in no migration and moves no cost here |

This branch landed before #6166 (2026-12-27), so #6166's merge of main made `sandbox_live`'s
row and its index key `sandbox_live_by_age` read `F.SANDBOX_ID_CHARS` in place of their two
128s (`unmoved` names the row; the index key it does not read), and reran the guard.

## Owed

- [x] ~~`untangle/owner-bound-columns`: the owner-bound guard's terms of the tables no frozen
  bound is spelled in name every column too (`record`), and `unnamed` requires every
  uncharged term to, so no table's columns can drift from its term (Review, above).~~
  Re-scoped by `untangle/owner-bound-wording` (review 6168c): two of the 46 terms cover no
  table, so the line below asks it of the 44 that do; nothing of it is done.
- [ ] `untangle/owner-bound-columns`: the owner-bound guard's terms of the tables no frozen
  bound is spelled in name every column too (`record`), and `unnamed` requires every
  uncharged term that covers a table to (44 of the 46: `archive_segments_small` and
  `owner_backups_kept` cover none, `tables: []`), so no table's columns can drift from its
  term (Review, above).
- [x] ~~Its next contract change (`untangle/limits-literals-doors` adds a bound beside it): the
  doc comment of `contract/src/limits.ts` `SIGNIN_LIST_CHARS` names `platform_signins`, a table
  migration 28 dropped, and a lease's list migration 38 dropped; it bounds frozen text alone.
  Say so without naming a table. Left here because a contract file moves the sandbox recipe,
  which this guard-only change does not.~~ Done here at main's merge (Main merged, 4).

## Sources

- `owner/guards/owner-bound.test.ts`, `frozen-bounds.test.ts` and `limits-audit.test.ts`,
  `contract/src/limits.ts`, `owner/src/schema.ts` at 4fc1107c6; every `CREATE TABLE`,
  `ADD COLUMN`, `DROP COLUMN`, `RENAME` and `DROP TABLE` dumped from `MIGRATIONS` in order.
- `owner/src/connections.ts` `redirectUri` and `#beginFlow` (a flow's columns),
  `owner/src/cron.ts` `parseCron` and `field` (a cron's ASCII), `owner/src/runs.ts` `#keep`.
- At 5a76a5a08: each live table's make as SQLite keeps it (`sqlite_master.sql`, the migrations
  run in Node's SQLite), `owner/src/registrations.ts` `file`, `connections.ts` `#lease`,
  `money.ts` `periods`, `signins.ts` (a sign-in's region stays null), `ledger.ts` `rung`.
- SQLite's file format, B-tree pages: an index page's most local payload,
  `(U-12)*64/255-23`, 1,002 bytes at a 4,096-byte page
  (https://www.sqlite.org/fileformat2.html#b_tree_pages, as `manifest.ts` `INDEX_KEPT` holds).
