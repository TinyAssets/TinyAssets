# limits-literals-frozen as built (2026-12-19)

`untangle/limits-literals-frozen`, the open owed line of `limits-literals.md`: name, as frozen
bounds in the contract's limits module held by the owner's frozen-bounds guard (`SPELLED`,
`SHARED` shrinking), the widths the owner's frozen SQL also spells, or remove a cap no fact
forces (Fact 15). Read at main 1b148735d (#6140).

## Untangle check

What the widths' code and its callers held, each under the fix that removes it:

- One width, one place: each width a frozen column spells and code meets from outside the
  object's own code is a frozen bound in `contract/src/limits.ts`, held to every place the SQL
  spells it by `owner/guards/frozen-bounds.test.ts` (`SPELLED`), and read by the code.
  - `contract/src/run-events.ts` spelled a session id's 256 twice (`SESSION_ID`'s quantifier
    and `readEvent`'s length check), copies of `conversations.session_id`'s CHECK.
  - `owner/src/runs.ts` cut a schedule's last error at a literal 256, `run_schedules.last_error`'s.
  - `owner/src/relay.ts` and `owner/src/tickets.ts` each held a grant id to its own literal 128
    (`socket_tickets.grant_id`), and `owner/guards/relay-memory.ts` costed a held sign-out at a
    third copy (256, two bytes a unit).
  - `owner/src/connections.ts` held a connection's name to a literal 128 (`connections.display_name`).
  - `contract/src/text.ts` `AGENT_ID` held an agent's id to `{0,127}`, and its refusal spelled
    128, the width ten frozen columns spell; `SHARED` showed them once a 128 was a bound.
- A cap on what only the object's own code names is surplus: its column's CHECK is the bound,
  and fails loudly (Fact 8).
  - `owner/src/notices.ts` cut a notice's type at 64 (`kept`), silently turning a too-long type
    into another, though every type is a constant of the platform's.
  - `owner/src/files.ts` refused a lease holder past 128 printable characters, though its one
    caller names `"sandbox"` and the lease has no door (`files-lease.test.ts` holds that).
- A special case: `readEvent` dropped a session id past 256 silently (null, no error), while
  one of any other wrong shape was refused `session_id_refused` by its readers. The width is
  part of the shape (`SESSION_ID`), so `readEvent` reads the id as named. The owner
  (`owner/src/runs.ts`) and the desktop's runner (`desktop/runner/run.ts`) hold it to
  `SESSION_ID`; the sandbox's runner (`sandbox/runner/runner.ts`, `probes.ts`) keeps it
  unchecked, so where main resumed by the id held before, it now resumes by (or, where its
  resume goes through `core/engine.ts` `resumePaths`, refuses) the wider one. Either way the
  owner refuses the run `session_id_refused`, so it fails loudly (reviews 6150, 6150a).
- Left, and owed below then: an E2B sandbox's id (`sandbox_live.sandbox_id`, 128) and a model's 256
  (`MODEL_NAME`), both in files the rest's line named then (#6163 owes them anew by file on
  `limits-literals.md`'s split lines); the owner-bound guard's terms, which spell widths as
  figures.

The diff adds no shim, alias, copy, one-caller parameter, test-only hook or special case: it
removes four copies, two surplus caps and one special case.

## Research (Fact 14)

What decided each width, read at that commit:

- **The fact a frozen column is.** The owner's migrations are frozen SQL text, pinned by
  digest (`owner/src/schema.ts`, `owner/migrations.json`); a column's CHECK changes only with a
  new migration. A value past it is refused by SQLite inside the unit, as a constraint error,
  not a refusal. So where a caller, an engine or a vendor supplies the value, the code must
  hold it to exactly the column's width to refuse it as itself: a technical ceiling the frozen
  SQL forces. Where only the object's own code supplies it, nothing a user does meets the
  bound, and the column's CHECK failing loudly is the right outcome for a code bug.
- **Who supplies each value**, by its callers:
  - a session id: the engine, from an untrusted VM's event (`readEvent`);
  - a schedule's last error: a refusal's message (`launch.ts` `ran(row.id, null,
    refusal.message)`), which quotes agents' names and files, unbounded;
  - a grant id: the OAuth provider, which mints it; the doors read it from the owner's verified
    token (`doors/src/binder.ts` `bindOwnerGrant`, `bindSignOut`); the binding's `text` holds no
    width (`contract/src/binding.ts`). The relay holds up to `SIGNED_OUT_KEPT` of them in memory,
    which `relay-memory.ts` costs at the width;
  - a connection's name: the owner, in `connectionPrepare`;
  - an agent's id: the owner and its clients, in every door that names an agent;
  - a notice's type: the platform's own constants, at every `add`, `once`, `refused`, `state`
    and `outdated` site (each a literal or a named constant of the module);
  - a lease's holder: `Launcher.openLease`'s `"sandbox"`, the only production caller.
- **Which `SHARED` then shows.** With bounds of 128 and 256 added, `unaccounted()` counts every
  other standalone 128 and 256 the SQL spells: 128 three times (a lease's holder, an E2B
  sandbox's id, a segment's members, 128 hex exactly) and 256 ten (a model's, a served
  model's and a kept model's columns, and an origin's in three tables), down from 12.
- **Units.** `printable` counts code points and SQLite's `length()` characters, the same
  measure; `slice` and `.length` count UTF-16 units, never more characters than units, so a cut
  or a check in units stays within the column. The connection test names its widest name in
  astral characters (two units each) so the measures are held equal.

## Decisions, per width

1. **A session id's 256: named, `SESSION_ID_CHARS`.** The engine's, untrusted, kept in
   `conversations.session_id`. `SESSION_ID` is built from it; `readEvent`'s own copy goes, so a
   wider id is refused `session_id_refused` like any id outside its shape, not dropped silently
   (a behaviour change, tested first).
2. **A schedule's last error's 256: named, `SCHEDULE_ERROR_CHARS`.** A refusal's words, of any
   length, cut to `run_schedules.last_error`; the notice beside it keeps them too.
3. **A grant id's 128: named, `GRANT_ID_CHARS`.** The provider's id, kept in
   `socket_tickets.grant_id` and held in the relay's memory. One rule, `tickets.ts`' `grantId`,
   serves the mint and the sign-out: `Tickets.endGrant` takes the binding's grant and refuses
   one that is none, so `relay.ts` holds no copy. `relay-memory.ts` costs a held sign-out at
   `2 * GRANT_ID_CHARS`, its value unchanged.
4. **A connection's name's 128: named, `CONNECTION_NAME_CHARS`.** The owner's text, kept in
   `connections.display_name`.
5. **An agent's id's 128: named, `AGENT_ID_CHARS`.** `SHARED` showed it at ten places (a run's
   four makes, a conversation's, a schedule's, a native agent's, a receipt's, an outside
   client's agent and a vendor's limit's). `AGENT_ID` is built from it, as `(?=[A-Za-z0-9])`
   then 1 to the width, the same language as before with no figure of its own, and its refusal
   names it. Its file was on the rest's line too; the frozen bound is this line's mechanism.
6. **A notice's type's 64: removed.** No caller gives a type, so the cut refused nothing a user
   does and could only make one type into another. A type past its column now fails loudly
   (tested first: before, it was cut and kept). The 64 stays in `SHARED`, the column's alone.
7. **A lease holder's 128: removed.** `leaseAcquire` takes the object's own `holder: string`;
   one past the column fails loudly (`files-lease.test.ts`, tested first: before, a `Refusal`).
   Its 128 stays in `SHARED`.
8. **An E2B sandbox's id's 128 and a model's 256: owed** to `untangle/limits-literals-rest`
   (below). Each code twin sat in files that line named then and its builder was reworking
   (`doors/src/e2b-hooks.ts` `ID`, `owner/src/sandbox-time.ts`' copy, `contract/src/gateway.ts`
   `MODEL_NAME`), and the E2B `ID` also bounds an event's and an execution's id, which no
   column keeps: which of those a fact forces is research of its own, not a rename. (#6163
   owes them anew by file: the `ID` on the doors' line, its copy on the owner's, the 256 on
   the rest's.)
9. **`LITERALS` drops this branch.** Its one line is ticked, so the limits guard would fail it
   as stale; the guard's exit test's fixture names `untangle/limits-literals-rest` instead.

## Mutations

The behaviour tests failed first, on main's `run-events.ts`, `notices.ts` and `files.ts` with
this PR's tests: the runs test (a session id of 257 characters kept no error), the notices test
(a 65-character type cut and kept, "expected the call to fail") and the lease test ("a lease
holder is 1 to 128 printable characters", not a CHECK failure). Then each mutation, run once
on the built tree, restored after:

| Mutation | Result |
|---|---|
| `SESSION_ID_CHARS` 257 | fails: the frozen-bounds guard, `CREATE TABLE conversations spells length(session_id) BETWEEN 1 AND 257 AND session_id NOT 0 times, not 1` |
| `SCHEDULE_ERROR_CHARS` 257 | fails: the frozen-bounds guard, `run_schedules` `length(last_error) BETWEEN 1 AND 257)` 0 times |
| `GRANT_ID_CHARS` 129 | fails: the frozen-bounds guard, `socket_tickets` `length(grant_id) BETWEEN 1 AND 129)` 0 times |
| `CONNECTION_NAME_CHARS` 129 | fails: the frozen-bounds guard, `connections` `length(display_name) BETWEEN 1 AND 129)` 0 times |
| `AGENT_ID_CHARS` 129 | fails: the frozen-bounds guard, seven places, first `CREATE TABLE runs spells length(agent) BETWEEN 1 AND 129) 0 times, not 4` |
| `grantId` taking one unit more | fails: `runs-authority.test.ts`, "binds a ticket to a grant as wide as its row keeps it": `CHECK constraint failed: length(grant…` |
| `connectionPrepare`'s name one more | fails: `connections.test.ts`, "names a connection in as many characters as its row keeps": `CHECK constraint failed: length(displ…` |
| `AGENT_ID` one wider | fails: `text.test.ts`, "is its directory's name": a 129-character id taken |
| `readEvent` dropping an id past `SESSION_ID_CHARS` again | fails: `runs.test.ts`, the session id test: `error: null`, not `session_id_refused` |
| `SESSION_ID` one wider | fails: the same test |
| the notice's type cut at 64 again | fails: `notices.test.ts`, "keep a type whole": "expected the call to fail"; and the limits guard, `owner/src/notices.ts:93: 64 ends a cut (slice)` |
| `tickets.ts` holding a literal 128 again | fails: the limits guard, `owner/src/tickets.ts:15: 128 is compared with grant.length` |
| this branch kept in `LITERALS` | fails: the limits guard, `LITERALS names untangle/limits-literals-frozen, which no unticked owed line owes: take it out` |

## Checked and left

- No process change (skill, gate or doc rule), so no retro-check is owed (Fact 17).
- No migration changed: the frozen SQL is read, never edited.
- `owner/guards/owner-bound.test.ts` costs tables at widths it spells as figures (an agent's 128,
  a session id's 256, a ticket's grant at `4 * 128`), some ambiguous as to which column each
  figure is; owed below rather than guessed.

## Owed

- [x] ~~`untangle/limits-literals-rest`: the frozen widths whose code twin sits in a file of its
  line, each a frozen bound in the contract's limits module held by the frozen-bounds guard
  (`SPELLED`, out of `SHARED`), or its code cap removed where no fact forces it: an E2B
  sandbox's id's 128, `sandbox_live.sandbox_id` (`doors/src/e2b-hooks.ts` `ID`, and its copy in
  `owner/src/sandbox-time.ts` `billedEvent`, which also bound an event's and an execution's
  id, kept by no column); and a model's 256, `runs.model`, `model_reservations.model`,
  `egress_reservations.served` and `connection_records.model` (`contract/src/gateway.ts`
  `MODEL_NAME`).~~ The model's 256 done: `limits.ts` `MODEL_NAME_CHARS`, `SPELLED` at its
  seven places (`limits-literals-rest-2.md`, #6171). The E2B id's 128 stays on the doors' and
  owner's split lines in `limits-literals.md` (#6166 and #6173).
- [x] ~~`untangle/owner-bound-widths`: the owner-bound guard's terms read each width a frozen
  bound names from it (an agent's, a session id's, a grant id's, a connection's name), each
  figure's column named, so a migration that changes a bound moves its cost.~~ Done
  (`owner-bound-widths.md`): every term reads each frozen bound from `termsFor`'s
  `Bounds.frozen`; the term of every table a frozen bound is spelled in names each column the
  migrations leave it (`record`), held by the guard's `unnamed` against SQLite's own column
  list; and `unmoved` doubles every bound `SPELLED` lists and fails each live table whose row
  does not widen. The worst case is 4,644,087,657 bytes with the columns it had left out
  (4,643,253,916 since #6173, 2026-12-27, which costs `ledger_usage` as its one row).
- [x] Its image built and pinned: the contract files this change moves are bundled in the
  sandbox image, so `sandbox/guards/template.test.ts` `RECIPE` moves (after #6149, to
  `9802d1ba...`); it rides `fsafe-commit-temp.md`'s owed build, which takes the tag of
  whatever later recipe change rides the same build
  (`land/template-pin-fsafe-commit-temp`). Done: run 50562968932 on main 303d1606f built
  this change's recipe, pinned as `template-pin.md`'s "The pin to s5b3331b3841fc566".

## Sources

- `owner/src/schema.ts` at 1b148735d: migration 1's makes of `conversations`, `run_schedules`,
  `socket_tickets`, `connections`, `sandbox_leases`, `owner_notices`, `runs` and
  `native_agents`; `runs` made again by migrations 36, 38 and 40; `action_receipts`
  (migration 17), `outside_clients`' `agent` (migration 23) and `vendor_limits` (migration
  55); each standalone 128 and 256 counted by a script over `MIGRATIONS`.
- SQLite's `length()`: "for a string value X, the length(X) function returns the number of
  characters (not bytes) in X prior to the first NUL character"
  (https://www.sqlite.org/lang_corefunc.html#length, read 2026-12-19).
