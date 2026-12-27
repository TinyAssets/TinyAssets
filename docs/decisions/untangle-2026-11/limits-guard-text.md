# limits-guard-text as built (2026-12-20)

`untangle/limits-guard-text`, an owed line of `limits-guard-bounds.md`: the limits guard
(`platform/ci/guards/limits.test.ts`) reading what a text spells, each shape read or decided
with its reason. There are two of them. The first is `spelledFigures`' bounds
(`limits-literals.md` decision 7). The second is the figures and bounds of SQL text and of a
pattern held in a constant. The line also covers the caps found so. The commitments table's
`limits` row owes it. Read at main d7f5de1df. The open PRs #6166, #6168, #6169, #6171 and
#6173 touch the same guard and audit.

## Research (Fact 14)

Each claim about our code was read at d7f5de1df. Each claim about the compiler was probed on
TypeScript 6.0.3, the ci workspace's version.

- **A unit is the text's, beside its figure.** The probe read every refusal's text in Worker and
  runner source (`refusalNames` and `refusal`) for a figure followed by a unit word:
  - The guard's `UNITS` already read units (`unitOf`, for a constant's name). The same
    table, keyed by the word after a figure, gives the base a text's `4 KiB`, `30 days` or
    `80%` is in.
  - A constant's base is its name's unit: `_BYTES` in bytes, `_S` in seconds, `_SHARE` a share.
  - On main, the probe found these copies, each a true one:
    - `files.ts`' and `import.ts`' `4 MiB`, which is `CHUNK_BYTES`;
    - `erasure.ts`' `30 days`, which is `RECOVERY_WINDOW_S`.
- **Any field of an answer is its text.** The probe widened `refusal` from the fields
  `refused`, `why` and `error` to any property of an object. That added one hit:
  `erasure.ts`' `note`, the copy above. No field anywhere spells a figure that matches by
  coincidence. A status call (`plain(400, ...)`, a 4xx or 5xx literal argument) found
  nothing on main.
- **A function a module refuses through is a refuser.** `agent-definition.ts` refuses through
  `refuse(name, what)` and `throw new Error(...)`, a shape the guard did not read. Reading
  the parameters a function puts into a refusal's text, to a fixpoint and across imports,
  found two figures:
  - `1 to 200` is `NAME_UNITS` (`model-record.ts`), a true copy.
  - `at most 64` is a server name's width. It is `acts.ts`' `TOOL_MATCHER` `{1,64}`, a
    literal the guard could not tie, owed on `untangle/limits-literals-rest` (#6171). It matched
    `SOURCE_ID_CHARS` by coincidence.
- **A constant only another module reads matches by coincidence.** Widening the source rule by
  one import found 9 figures. Eight are coincidences:
  - a 32-byte key against `KID_MAX`;
  - 4 characters against `FIELD_KEYS_MAX`;
  - a 64-hex hash against a width of 64;
  - five more like them.

  The one true copy (`import.ts`' `4 MiB`) is in a module that imports the constant's module.
  Reading `CHUNK_BYTES` there brings it into the source rule.
- **JSON's figures are no refusal.** A probe read every JSON file the guard reads for a figure
  that its own file's numbers hold. Each such figure is a citation, a vendor's words
  (`said`) or `vendor_limits` evidence. None is a refusal shown to a user.
- **A query's figures outside the migrations are few.** The probe read every `sql.exec` and
  `prepare` text in Worker and runner source, and found 12 figures. Four are rows a query
  reads at most:
  - `changelog.ts`' `LIMIT 4096`;
  - `ledger.ts`' `LIMIT 2`, `LIMIT 256` and `LIMIT 3`.

  The rest are no cap:
  - `egress`' `status < 200` and `> 299`, a column compared with codes;
  - `settled_at * 1000` and `length(chunks) / 64`, ratios;
  - `length(sha256) = 64`, an equality;
  - `step = 2`, `? = 429` and int64's max.
- **The migrations are frozen-bounds'.**
  - The owner's `MIGRATIONS` (`owner/src/schema.ts`) spell 4,951 figures, among them #6137's
    `log_capture` triggers' 1572864 and 71303168. The sandbox's spell none of 2 or more.
  - They run in `contract/src/migrate.ts` through `sql.exec(statement)` over a loop's
    variable. That is no text a call site spells.
  - `owner/guards/frozen-bounds.test.ts` holds every number in them. `SPELLED` ties 1572864
    to `IMAGE_MAX` (`1536 * 1024`) and 71303168 to `LOG_BYTES` (68 MiB). `SHARED` counts the
    rest.
- **`LIMIT ?` is read by counting.** The probe counted 55 `LIMIT ?` sites in source:
  - Each binds its value at the argument that sits as many from the end as there are `?`
    after the `LIMIT`. That count is told from the text alone (`OFFSET ?` after it, for one).
  - None is preceded by numbered parameters (`?1`), by a `?` inside a joined value, or by a
    spread after it. Each of those would make the index unknowable.
  - Counting from the start instead breaks on `collections.ts`' changed-rows query, whose
    `WHERE` is joined in with its own bindings spread before the `LIMIT ?`.
  - Read to their values, the 55 sites found one cap more: `sandbox-time.ts`' `?? 31`, the
    days the cost view reads where it asks for none.
- **agentsAt's 4 is not reached by `LIMIT ?` alone.** `runs.ts`' `agentsAt` binds `most` into
  `LIMIT ?`, and the read follows it to `owner-do.ts`' arrow's `most`.
  `o.agentsAt(Number(epoch), 4)` in `files.ts` resolves to an interface's function-typed
  field, whose declaration has no body. That call through a function value is
  `untangle/limits-guard-values`' to read.
- **A pattern held in a constant.** `new RegExp(SOURCE)` with `SOURCE` a constant's text, or
  a function's single returned text, is read as that text. The same `held` reads a query a
  constant or a call holds (`exec(PAGE, 48)`, `exec(changedSql(where), ...)`). On main, no
  `new RegExp` takes a constant's text that bounds.

## What was built

In `limits.test.ts`:

- **`spelledFigures`**:
  - `FIGURE_IN_UNIT` reads a figure and its unit word, and `measured` keys it by its base.
  - `measured` keys a constant by the unit its name says, the same way. A raw figure is
    skipped where a unit figure starts at the same place.
  - `refusing` gives the arguments of a call that are a refusal's text. That covers what
    `REFUSER` names, a call with a 4xx or 5xx literal, and each argument of a function the
    module refuses through (`delegatesOf`, imports followed).
  - `refusal` reads any field of an answer; `REFUSAL_FIELDS` is gone.
- **`literalCaps`**:
  - `query` reads a `sql.exec` or a prepared statement's binding call (`prepare(...).all(...)`).
    Its text is read through `spelled`.
  - It finds a `LIMIT n`, a `LIMIT ?`'s bound value, and a value joined in as the count
    (`LIMIT ${x}`).
  - It finds a figure ordered with a function's result or a subquery (`QUERY_ORDER`).
  - `spelled` reads `parts`, the parts a text is joined from. Each part that is a name or a
    call holding text (`held`) is read as that text; the pattern rule uses it too.
  - `pieces` is now `parts` without nodes.

Every new read has a fixture case. `w/src/a.ts` lines 26 to 31 are the units, a delegate, a
status and any field. `w/src/q.ts` covers each query shape and the held pattern.

The caps found are each named or removed, below.

## Decisions

1. **A figure in a unit: read.** A text's `4 KiB` is a copy of `CHUNK_BYTES`'s 4,096 just as
   `4096` would be. The units are the guard's own `UNITS`, so a unit the guard reads in a name
   it reads in a text. A time is in seconds, milliseconds or days by the constant's name
   (`unitOf`), compared in ms. A share is in percent, as a `_SHARE` name's value is
   (`NEAR_SHARE = 80` against `80%`).
2. **An answer's refusal in any field: read.** Naming fields (`refused`, `why`, `error`) left
   `note` and `message` out. Any field reads them, and on main it adds no coincidence. A call
   with a refusing status (`plain(400, ...)`) is a refusal's answer too. A function the
   module refuses through (`refuse(name, what)`) passes its parameters' texts into one, so
   those arguments are read.
3. **A figure in JSON: decided, no read.** JSON's figures beside a constant's are citations and
   evidence, not refusals. The guard already ties every number in JSON to the audit
   (`jsonFiles`), so a JSON copy of a cap is caught as a number, not as a text.
4. **A constant read only in another module: decided, no read.** Matching a text's figure to
   any constant in an imported module finds coincidences eight times in nine. A width of 32
   or 64 is common to keys, hashes and names. The source rule's scope is the module: a text
   that copies a constant reads it when its module imports it, as `import.ts` now does.
5. **A figure in SQL text: read at the call that runs it.** Read at the call that runs it,
   a figure is either:
   - a row count (`LIMIT n`); or
   - an order with a function's result or a subquery (`length(x) <= 4096`, `(SELECT ...) < 64`,
     `BETWEEN 2 AND 600`).

   A column compared (`status < 200`) holds a code as often as a size, as a name holding no
   measure does in the net (an order with no measure is no cap). `LIMIT 1`, like 0 and 1
   everywhere, is no cap's figure. The migrations' SQL is not read here: `frozen-bounds`
   already holds every number in it, #6137's two by name.
6. **A bound bound into `LIMIT ?`: read.** The bound value is the argument whose index the
   `?` after the `LIMIT` gives, counted from the end. The guard throws where it cannot tell
   the index: a joined value after the `LIMIT`, numbered parameters, or a spread at or after
   it. It never guesses.
7. **A pattern's text held in a constant: read.** A constant's text, or a function's one
   returned text, stands where it is used. The same read serves queries.
8. **The caps found: each named or removed.** Each is listed with its row in "Not caps".
   - Named:
     - `changelog.ts`' 4096 is `SEGMENT_LINES` (page).
     - `ledger.ts`' 256 is `PURGE_FENCES` (page) and its 3 is `HOLDERS_SHOWN` (shown).
     - `sandbox-time.ts`' 31 is `DAYS_READ` (page).
     - `files.ts`' `UPLOAD_LARGER`, now built from `CHUNK_BYTES`, is listed as shown: a
       template the guard cannot work out.
     - `acts.ts`' server name width is `SERVER_NAME_UNITS` (64), which `TOOL_MATCHER` is built
       from, its row's class `none (owed to \`untangle/limits-literals-rest\`)`: that line
       reads each engine's bound on a server's name, and removes the constant, and the
       refusal's text from it, or ties it.
   - Removed:
     - `ledger.ts`' `LIMIT 2` asked whether a second mail segment exists. It now asks so
       (`EXISTS ... segment != ?`), which needs no count; `segment` is the table's key.
   - The copied figures are written from their constants, `agent-definition.ts`' server
     name refusal from `SERVER_NAME_UNITS`: while the check holds a name to 64, its refusal
     says so (review 6183, Fact 8; a first head dropped the figure, which left the refusal
     naming only rules such a name keeps).

## Untangle check

- **One place.** The unit table, `UNITS`, is the one the guard's names use, so a unit is added
  once, and `measured` keys a constant and a text's figure alike. `spelled` and `pieces`
  share `parts`. `returnedValues` is the one read of what a function returns, for `returns`
  and `held` both. The text reads (`spelled`) serve both the pattern rule and `query`.
- **No exception list.** No field list, no allowlist of queries. `REFUSAL_FIELDS` is gone.
- **The values branch.** The function-value call that agentsAt's 4 needs is
  `untangle/limits-guard-values`'. This branch's changes are new functions and their call
  sites, so the two merge apart.
- **Group offsets.** These come from the regular expressions' `d` flag (`match.indices`), not
  from searching the match again.

## Mutations

The tests failed first, before each read: the fixture's lines were unfound. Each mutation was
run once on the built tree, and restored after:

| Mutation | Result |
|---|---|
| no unit read | fails: the fixture, 27's `4 KiB` and `2 days` and 29's `80%` unfound, the raw figures found in their place |
| no function refused through | fails: the fixture, 29's 128 and `80%` and 30's 4,096 unfound |
| no refusing status | fails: the fixture, 31's 128 unfound |
| fields named again (`refused`, `why`, `error`) | fails: the fixture, 24's second and 27's two unfound |
| no `LIMIT` figure | fails: the fixture, `q.ts:4`'s 64 unfound |
| no `LIMIT ?` value | fails: the fixture, `q.ts` 5, 6, 8, 12, 14 and 18's two unfound |
| `LIMIT ?` counted from the start | fails: the tree throws on `collections.ts`' changed-rows query, the fixture on `q.ts:8` |
| no held text | fails: the fixture, `q.ts` 6, 12, 14 and 21 unfound |
| no call's returned text | fails: the fixture, `q.ts:12` unfound |
| no prepared statement | fails: the fixture, `q.ts:18`'s two unfound |
| no query order | fails: the fixture, `q.ts:9`'s three and 10's two unfound |
| no joined `LIMIT` count | fails: the fixture, `q.ts:11` unfound |
| `changelog.ts`' `LIMIT 4096` back | fails: the tree, `owner/src/changelog.ts:118: 4096 limits a query's rows (LIMIT 4096)` |
| `files.ts`' `4 MiB` back | fails: the tree, `owner/src/files.ts:3866` spells `CHUNK_BYTES`' figure |
| `agent-definition.ts`' 200 back | fails: the tree, `contract/src/agent-definition.ts:217` spells `NAME_UNITS`' |
| `erasure.ts`' `30 days` back | fails: the tree, `owner/src/erasure.ts:69` spells `RECOVERY_WINDOW_S`' |
| `import.ts`' `4 MiB` back | fails: the tree, `owner/src/import.ts:264` spells `CHUNK_BYTES`' |
| `UPLOAD_LARGER` out of "Not caps" | fails: three tests, it holds a number the guard cannot work out |

The names in `ledger.ts` and `sandbox-time.ts` are not mutated on main. Both files are owed
on `untangle/limits-literals-owner`'s open line, so a literal there passes until #6173 ticks
it. The net finds all three: the tree's caps were 210 before the reads and 215 after, the
five being `changelog.ts`' 4096, `ledger.ts`' 2, 256 and 3, and `sandbox-time.ts`' 31.

## Owed

Nothing new. agentsAt's 4 stays on `untangle/limits-guard-values`' open line. That line
says this branch's `LIMIT ?` read reaches it too. It reaches it only through the
function-value call that line owes (Research, above). Done, `limits-guard-values.md`: the
4 is found through both reads.

## Sources

- TypeScript 6.0.3's compiler API, the ci workspace's, probed 2026-12-20:
  - `getResolvedSignature` of `o.agentsAt(...)` gives an interface's member with no body.
  - `getSymbolAtLocation` of a `const`'s and a function's name gives its declaration's
    initializer and returns.
- Every `sql.exec` and `prepare` text, every refusal's text and every JSON file the guard reads,
  in Worker and runner source at d7f5de1df.
- `limits-literals.md` (decision 7) and `limits-guard-bounds.md` (its Decisions 1 and its
  shapes table).
- `owner/guards/frozen-bounds.test.ts`' `SPELLED` and `SHARED`, and #6137's `log_capture`
  triggers.
- #6171's and #6173's file lists: `acts.ts`' `TOOL_MATCHER` widths, and the owner files owed
  on `untangle/limits-literals-owner`.
