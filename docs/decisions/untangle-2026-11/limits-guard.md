# limits-guard as built (2026-12-13)

`untangle/limits-guard`, the founder's call 11 of 2026-11-21 (`founder-answers.md`): "every cap
in code is tied to `limits-audit.md` by a guard". Owed by `tasks.md` Step 5 item 11,
`fact15-defaults.md`, `fact15-caps.md`, `fact15-defaults-2.md`, `drop-temp-area.md` and the
commitments table's `limits` row (#6065, merged while this was in review). Read at main
59d510afc (#6060).

## Research (Fact 14), before the build

### What held the audit to source

Nothing tied a number in source to its row. `owner/guards/owner-bound.test.ts` holds the
audit's one worst-case sentence to `worstCase()` and every owner table to a guard term; it
reads no row. `owner/guards/limits-audit.test.ts` checks the bounds' derivations from the
imported constants and reads no audit text. The Summary said "Counted by a script", and no
such script was in the repository. On main, so:

- **A new cap** with no row failed nothing: 362 of the 540 number constants and record fields in
  Worker and runner source were in no row, caps among them (`contract/src/limits.ts`
  `MAX_DEVICES`, `MAX_PAIRINGS`, `RUN_FALLBACKS`; `contract/src/device.ts` `PAIR_S`;
  `contract/src/egress-scope.ts` `SECRET_MAX` and its neighbours behind a row naming
  `gateway/src/credential.ts`).
- **A changed value** failed only when it moved an owner-bound term. Rows disagreed with source:
  `SEARCH_ENVELOPE_BYTES` "128 KiB" against 6,488 (`owner/src/file-search.ts`,
  `5_462 + 2 + 1024`); `FILE_DEFAULTS.max_file_bytes` and `MAX_INTENT_CHUNKS` "40 GiB" against
  10,000 chunks of 4 MiB, 40,000 MiB (about 39 GiB), as three source comments also said.
- **A moved or deleted cap** left its row standing: 13 bindings named a file that no longer
  held the name (`owner/src/owner-do.ts` for what `owner/src/archive.ts` and `files.ts` hold
  now; `owner/src/policy.ts` for `contract/src/policy-document.ts`'s; `KILL_GRACE_MS` and
  `EVENT_PATHS` in other runner files; `text.ts` with no directory).

### How caps are spelled

Read as the vendor-name guard reads (every Worker's `src/` by `workerSources`, both runners,
tests aside): 437 module constants holding a number, all UPPER_CASE; 101 number fields in 28
module records (`EGRESS_LIMITS.open`); 2 Worker config `limits` keys
(`codemode/wrangler.jsonc` `cpu_ms`, `owner/wrangler.jsonc` `subrequests`). Each of these is a
decision someone named, so each can be classed once, by file and name. Literals are not: 48
length comparisons, 27 `.slice(0, n)`, 635 other comparisons with a 3-digit literal (mostly SQL
`CHECK`s in strings) and 413 literal call arguments (statuses, modes, minted ids), with about
20 caller-facing caps among them (below, Owed).

### The precedent, and where the list lives

`ci/guards/vendor-names.test.ts` (#6060): a finding is kept (`KEPT`, beside the guard) or owed
(`OWED`, `ci/kit/owed.ts`), or it fails; a kept or owed entry that no longer holds fails. The
same shape fits, with the audit as the one list: it is the document the founder reads and Fact
15 points to, and a second list beside the guard would class a number in two places. `OWED` is
not used: Fact 17 fixes the gaps here.

### Retro-check (Fact 17)

Open PRs on 2026-12-13: #6065 (docs and scripts; its `limits` row, below), #6034
(`owner/src/backup.ts`, one call argument, no constant), #5692 (the starter's vendored spec),
#5343 (the old Python stack). None adds or changes a constant this guard reads. Built work it
would have changed is fixed here: the stale rows, the wrong values and every cap the audit
lacked.

## What was built

### The guard, `platform/ci/guards/limits.test.ts`

- **Findings**: every module constant whose value is a number, each class's `static readonly`
  field, and every number field of a module record or element of a list, nested ones too, in
  Worker and runner source, and every key of a Worker config's `limits`. A value is worked out
  from the syntax tree (literals, arithmetic, `Math`'s rounding and bounds,
  `Number.MAX_SAFE_INTEGER`, other constants, a class's statics, imports and re-exports
  followed), so the ci workspace reads every file without importing a Worker module. A
  constant whose initializer spells a number literal the guard cannot work out
  (`cond ? 7 : 9`, `NAMES.length * 3`) is a finding of no value, which fails until it is listed
  as no cap or written so the guard can (review 6318768337).
- **A row** (six cells) ties what its Where cell names: a code span that is a path sets the file
  for the names after it, and each name resolves through that file's imports to where it is
  defined. A record's name ties each of its number fields. Each tied number, in the Where
  cell's order, is the next figure the row's Value cell states after the last one matched, or
  that same figure again to the same end (a constant's copy in another unit); a figure inside
  parentheses is an aside the matcher skips (review 6319086036, below). A figure states a
  number as the audit writes numbers: grouped or plain; a whole or exact binary unit (`4 MiB`,
  `256 Ki units`, `1 PiB`); a time (a name ending `_S`, `_MS`, `_DAYS`, `...S`, `...Ms`) with
  its unit, in any unit it is exact in. A row naming a constant or static whose number the
  guard cannot work out (`Number("9")`) fails "cannot work out its number"; only a name that
  is no constant (a method a row names) passes by being in its file. Its Class cell is one of
  the audit's classes, the bullets of its first list (Fact 15's four kinds and no rate limit),
  or `none (owed to` a branch `)` while a branch owes the cap's fix.
- **No cap**: the new "Not caps" table at the audit's end lists, by file and kind, each number
  that bounds nothing a user does. A kind is a bullet of the "Not listed" list that starts
  `**kind**:`, and only those. A record's name there covers its fields, but those that only
  rename a constant, which settle with it (`REFUSALS`' `retryAfterS: STORAGE_BUSY_RETRY_S`).
- **JSON rows** (review 6318960590): a row naming a JSON file was skipped whole, so its
  numbers went unchecked and a row naming files that do not exist passed
  (`sources/{codex,gemini}.json`). Now a path's `{a,b}` is expanded, each name then held for
  each file in turn; in a JSON file a name is a key path at any depth, and each number under
  it is held to the Value cell in order, its unit read from its key (`_s`, `_ms`, a record's
  `s`). The wake kinds' rows state each kind's body bound and name the three `events` keys;
  the sign-in rows name `sources/records/`.
- **`Number("9")`, unlisted** (review 6318960590): a `Number`, `parseInt` or `parseFloat`
  call on a string literal is a finding of no value too, as a literal the guard cannot work
  out is.
- **A record listed as no cap** covers fields added later, so a record is listed by name only
  where every field it may hold is of its kind (a table of codes, a layout's parts); the
  audit's Not caps intro and the guard's header say so (review 6318960590).
- **Fails**: a finding neither tied nor listed (file, line, value, or that it cannot be
  worked out); a row or entry naming what is not in source; a constant a row names that cannot
  be worked out; a value its row does not state in order; a number both tied and listed; a
  class or kind the audit does not define; a name before any file.

### Decisions

- **A rename is the constant it renames** (`archiveBytes: SEGMENT_MIN_BYTES`, `SLICE.ms`): it is
  resolved to where its number is defined, as section 4 of the research resolves every name,
  so it is settled where that one is, and a row naming it ties that one too. Otherwise one
  number would need two entries, which could disagree.
- **The kinds**: the six old bullets are labelled (`timing`, `page`, `cache`, `disk`,
  `layout`, `protocol`), and four kinds are added for what the old bullets did not say:
  `derived` (a figure worked out from listed bounds, refusing nothing they admit), `shown` (how
  much of a value is shown or read for what it says), `operator` (bounds on the platform's own
  records and pins no user writes) and `tuning` (an algorithm's own thresholds).
- **The table is one line a file and kind**, split where a line would pass 100 columns, so the
  table keeps the docs' width; the research's "one row a file" would not.
- **Operator bounds**: the pinned engine packages' sizes (`sandbox/runner/core/install.ts`
  `FETCH_MAX_BYTES`, `UNPACKED_MAX_BYTES`, `PAX_MAX_BYTES`), which the research named among the
  caps the audit lacked, bound only packages the platform pins (four times the largest), so they
  are `operator`. The keyring's text (`RING_MAX`) and the control record's (`CONTROL_TEXT_MAX`)
  fail calls if passed, as `KIDS_MAX`'s row already says of a ring, so they take rows.
- **The cutover**: `platform/cutover.json` cuts the import's lines from the "Not caps" table
  with the files they name (`contract/src/import-message.ts`, `doors/src/import/index.ts`).
  The entry is marked `anchors`: the anchored edits of the files that load those two keep them
  in the dry run, so cutting their lines there failed this guard (the first CI run); it is made
  exact with those edits.
- **Comments**: the three source comments that said "40 GiB" say 40,000 MiB
  (`contract/src/file-defaults.ts`, `limits.ts`, `policy-document.ts`).
- **What reading nested records, lists and statics found** (review 6318768337): the owner's
  settings' ranges (`FILE_SETTINGS`, `MODEL_SETTINGS`, `WAKE_SETTINGS`' fields) are tied to the
  rows of the settings they range, each Value cell stating low then high; `READS` (1 and 2)
  to its row, whose `SPEAKS` is data (`speaks.json`), so the row names that file. The rest is
  no cap: the fixed codes' statuses and retry hints (`REFUSALS`), the close codes, cron's
  fields, the named ports, `CURSOR_NONE`, the probes' networks (`protocol`); `CHUNK_RECORDS`,
  `MoveTable`'s statics, a probe's run id, the helper's descriptor (`layout`); `CODE_VM_LIMIT`,
  a message stating a cap (`shown`); and the Responses tiers' price multiples, under a new kind,
  `price`, which an owner's spend caps bound.
- **`READ_DEFAULT_BYTES`** is a `page` (a `file_read` window the caller pages past, or asks
  more of), not a row of class `default`, which is no Fact 15 kind.

### The audit's gaps, fixed

- 28 row problems: stale files and names corrected (`owner/src/archive.ts`, `files.ts`,
  `contract/src/policy-document.ts`, `sandbox/runner/core/spawn.ts`, `core/sync.ts`,
  `contract/src/text.ts`); `SEARCH_ENVELOPE_BYTES` 6,488 bytes with its real derivation;
  40,000 MiB; each Value cell states its time in the unit the guard reads (`0 s`, `86,460 s`,
  `2,928 days`, `2,147,483,647 ms`); `SESSION_LIMITS`' rows name their fields, its life row
  `SESSION_TTL_S`.
- Caps that had a row by description only now name their constants: `CHUNK_BYTES`,
  `EGRESS_DEADLINE_MS`, `REDIRECT_URI_MAX`, `POLICY_LIMITS.pendingPerClient`, the model record's
  `PRICE_MAX`, `TOKENS_MAX`, `TIERS_MAX`, `NAME_UNITS`, `KEY_NAME_MAX`, `SOURCE_ID_CHARS`,
  `SOCKET_TICKET_S`, `OWNER_SOCKETS`, `TAIL_FRAME_UNITS`, the gateway's OAuth `ANSWER_MAX`, the
  egress scope's nine bounds, the inbound headers', the OIDC token's and JWKS's,
  `CONNECTION_LIMITS.maxFlowRows` and `pendingTtlS`, `EGRESS_LIMITS.refusalsKept`.
- New rows, each with its class and reason: `HOOK_ANSWER_BYTES`, `PAIR_S`, `MAX_DEVICES` and
  `MAX_PAIRINGS`, `LISTING_ANSWER_MAX`, `CARRY_MAX_BYTES`, `CONTROL_TEXT_MAX` (technical
  ceilings), `WHSEC`, `RING_MAX` (vendor limits); `HOOK_TIMEOUT_S`, `INBOUND_AGENT_MAX`,
  `RUN_FALLBACKS` (`none (owed to` its branch `)`, below).
- The Summary recounted over every six-cell row: 225 (tier 2, owner setting 13, vendor limit
  15, technical ceiling 192, none owed 3). Before this change the rows were 215, not the 212
  stated (186 technical ceilings, not 183).
- 292 names listed as no cap, by kind (a record's name covers its fields).
- `GATEWAY_WAITERS` a new row (above): 226 rows, 193 technical ceilings.
- `MAX_INTENT_CHUNKS`' and `INTENT_TTL_S`' reasons say 40,000 MiB, and the upload at 1 MB/s
  41,943 s, about 11 hours 39 minutes.

### `GATEWAY_WAITERS` (review 6318960590)

`isolatePool`'s default parameters (`waiters = 4 * capacity, smallWaiters = waiters`) were a
cap the guard did not read: the gateway named neither, so 64 of its calls waited a class and
one more was refused `busy`, with no row. The default is gone: the pool takes every figure
from its Worker by name, and the gateway's is `GATEWAY_WAITERS`, 64, a technical ceiling of
the memory a waiter holds (its request's head, at most Cloudflare's 128 KB of headers and a
16 KB URL, since its body is read only under the units it holds: about 9 MiB a class, 18 MiB
both, inside what the isolate's 128 MB leaves; review 6319086036 added the URL),
as `OWNER_WAITERS` is the owner's. The rest of the parameter defaults holding a number
(36 in Worker and runner source, read by a scan) are offsets, modes, statuses and named
constants' passes, but the validators' `max = 1024`, owed to `untangle/limits-literals`.

### The five caps no platform fact stood behind (review 6318768337)

Each an engineering call under Fact 15 (an owner setting off by default, a recorded technical
ceiling with its real reason, or nothing), fixed here or owed below:
- `doors/src/events.ts` `CACHED_CENTER_MAX`, 512: nothing. The command center an old client
  cached is stored nowhere, only kept in the subscription's id, and `MCP_BODY_MAX` holds the
  request, so the bound and its row are gone; a center of any length is taken
  (`doors/test/events.test.ts` takes 513 units).
- `contract/src/device.ts` `PAIR_S`, 900 s: a technical ceiling, its reason corrected. A pairing
  nobody answers holds its row, one of `MAX_PAIRINGS`, and its device code stays a bearer
  credential until it lapses; only its life ends it. 900 s is RFC 8628's example and GitHub's.
- `contract/src/limits.ts` `RUN_FALLBACKS`, 7: none of Fact 15's kinds. No platform fact forces
  7: the vendor's own list limit (its record's `Fallbacks.most`, a vendor limit) is what binds,
  and a call through the gateway naming more than 7 is refused `unmetered`. Owed to
  `untangle/fallbacks-vendor-limit`.
- `contract/src/limits.ts` `INBOUND_AGENT_MAX`, 64: none of Fact 15's kinds while an agent id may
  be 128. Owed to `untangle/inbound-agent-width`, a rebuild of the exported `inbound_bindings`
  table that widens its CHECK.
- `contract/src/agent-definition.ts` `HOOK_TIMEOUT_S`, 60 s: on by default, so no owner setting,
  and no fact forces 60. The call: off by default, a hook with no `timeout_s` running until its
  engine's own hook timeout (600 s in Claude Code's and Gemini CLI's records) or the run's end.
  Not made here: past an engine's timeout the engine ends the dispatcher, whose hook runs in a
  process group of its own and would outlive it, so the dispatcher must first stop its hooks
  when it is ended, and how each engine ends a hook is research first (Fact 14). Owed to
  `untangle/hook-timeout-setting`.

### Value matching, the JSON records and the Summary (review 6319086036)

- **Research (Fact 14): which figure a number may match.** Each tied number was found anywhere
  after the one before it, so a figure the cell states for another reason stood in for it:
  `GATEWAY_POOL_SLOTS` set to 4 passed "16 slots of 4 MiB", and `MANIFEST_PARTS` set to 64
  passed "16,384 objects of 4 MiB (64 GiB)". Two rules hold a number to the next figure: name
  every figure a cell states (a unit's 4 MiB is `UNIT_BYTES`, but 64 GiB is a product and
  "1.78 MiB" a quotient, no constant), or treat a figure inside parentheses as an aside the
  matcher skips. The second fits the audit as written: asides were already in parentheses in
  most rows, and a derived figure needs no name. Chosen: the next figure outside parentheses,
  or the last one again to the same end (`EGRESS_DEADLINE_S` and `_MS` both "30 s"; never
  the `16` of "16 KiB" for `ENDPOINTS_MAX`, which the first prototype let through). Applied
  across the audit: 22 rows rewritten so each tied figure stands outside parentheses in the
  Where cell's order (the owner's settings' ranges, `PAGE_BYTES`, `TIMER_MOST_MS`,
  `ACTION_LIMITS`, `POLICY_LIMITS`, the names row, `SETTLED_WITHIN_S`, `MIN_RATE`,
  `LEASE_LIVED`, the egress scope's nine, `EDIT_BYTES_MAX`). The guard's tests hold
  "16 slots of 4 MiB" failing for 4.
- **Every number in the JSON records is a finding**: each number in `sources/records/*.json`
  and `contract/*.json` (but `package.json`), by its key path, tied by a row or listed as no
  cap, as a source constant is; 18 numbers, so landed here (Fact 17), not owed. New rows:
  Codex's `cli.definition.instructions.max_bytes` 32,768 (vendor limit, Codex's own
  instructions limit, cited with its read date), Claude Code's 1,048,576 (technical ceiling,
  the record's `limit.why`), `contract/apps.json` `cuts` (Claude Code keeps 4,096 characters of
  a server's instructions, a vendor limit), OpenRouter's `fallbacks.most` 3 (vendor limit) and
  Codex's `cli.login.device.expires` 900 s (the platform's own bound on a browser sign-in on a
  device, a technical ceiling). Listed as `protocol`: the wake kinds' `verify_error_code` and
  `token_dead` statuses, OpenRouter's `credit.none_when` and `credit.refused`; the kind's
  bullet names a vendor's codes a record reads. `OUTSIDE_HOST_WORDS` (words built from
  `REFUSED_SUFFIXES`) is listed as `shown`. A JSON finding's line is now found key by key,
  each from the one before it.
- **The Summary's counts** are held by the guard to the rows it parses (an owed class counts
  as "none (owed)"), and the audit says so in place of "Counted by a script".
- **An owed class's branch** is held to an unticked owed line naming it in
  `docs/decisions/**/*.md`, as `scripts/review_checks.py` reads owed lines (a continuation line
  is more indented and is no bullet).
- **`MAX_FORGET`** no longer refuses: `forgetRevoked` forgets the first 100 clients named and
  answers the rest (`rest`) for the next call, so the row's `page` holds.
- **`GATEWAY_WAITERS`' reason** counts Cloudflare's 16 KB URL beside its 128 KB of headers
  (developers.cloudflare.com/workers/platform/limits/, read 2026-12-13): about 9 MiB a class.

### Mutation runs

Each run once on this branch, then restored (with `sed`, file hashes compared before and after; from
review 6319086036 by a script writing each file back, `git status` compared).
Before the audit's fixes the guard failed on main with 390 problems: 28 rows and 362 untied
numbers (failing first).

| Mutation | Result |
|---|---|
| `export const MUTANT_MAX = 123;` added to `owner/src/relay.ts` | fails: `platform/owner/src/relay.ts:480: MUTANT_MAX is 123, in no row of the limits audit and not listed as no cap` |
| `OWNER_SOCKETS` 1024 to 2048 | fails: `limits-audit.md:365: owner/src/relay.ts OWNER_SOCKETS is 2048, which the row's Value cell does not state: "1,024"` |
| `CACHED_CENTER_MAX` renamed in `doors/src/events.ts`, its row left | fails: the row `names no CACHED_CENTER_MAX: correct or delete the row`, and the new name is in no row |
| `const MUTANT_RETRY_S = 30;` in `owner/src/wakes.ts`, listed as `timing` | passes |
| the same, listed as `retries` | fails: `"retries" is none of the "Not listed" kinds (timing, page, cache, disk, layout, protocol, derived, shown, operator, tuning)` |
| `OWNER_SOCKETS` written `Number("1024")` (after review 6318768337) | fails: `limits-audit.md:368: owner/src/relay.ts OWNER_SOCKETS: cannot work out its number` |
| `const MUTANT_PICK = Date.now() > 0 ? 7 : 9;` added to `owner/src/relay.ts` | fails: `platform/owner/src/relay.ts:480: MUTANT_PICK holds a number the guard cannot work out` |
| row 276's Value cell `60 s; 30 s; 3` (its names `STORAGE_BUSY_RETRY_S`, `ARCHIVE_RETRY_S`, `ARCHIVE_FAILS_TOLD`) | fails: `ARCHIVE_RETRY_S is 60, which the row's Value cell does not state in the Where cell's order` |
| row 276's class `default` | fails: `the class "default" is none of the audit's classes (tier, owner setting, vendor limit, technical ceiling, no rate limit), nor "none (owed to `<branch>`)"` |
| `sources/records/claude-code.json` `cli.login.expires.s` 600 to 601 (after review 6318960590) | fails: `limits-audit.md:366: sources/records/claude-code.json cli.login.expires.s is 601, which the row's Value cell does not state in the Where cell's order: "600 s"` |
| `contract/wake-kinds.json` `verify_timeout_ms` 10000 to 20000 | fails: `kinds.0.push.events.verify_timeout_ms is 20000, which the row's Value cell does not state` |
| `GATEWAY_WAITERS` written `parseInt("64")` | fails: `limits-audit.md:331: gateway/src/held.ts GATEWAY_WAITERS: cannot work out its number` |
| `GATEWAY_POOL_SLOTS` 16 to 4 (review 6319086036) | fails: `limits-audit.md:332: gateway/src/held.ts GATEWAY_POOL_SLOTS is 4, which is not the next figure the row's Value cell states (its asides in parentheses skipped), in the Where cell's order: "16 slots of 4 MiB"` |
| `MANIFEST_PARTS` 16,384 to 64 | fails: `limits-audit.md:535: contract/src/limits.ts MANIFEST_PARTS is 64, which is not the next figure ...: "16,384 objects of 4 MiB (64 GiB)"` |
| `sources/records/codex.json` `max_bytes` 32768 to 1024 | fails: `limits-audit.md:370: sources/records/codex.json cli.definition.instructions.max_bytes is 1024, which is not the next figure ...` |
| the Summary's vendor limit 18 to 17 | fails: `limits-audit.md:158: the Summary counts vendor limit 17, and the rows hold 18` |
| `RUN_FALLBACKS`' class owed to `untangle/nobody` | fails: `limits-audit.md:322: untangle/nobody is owed by no unticked owed line: give it one, or class the row` |

The guard's own tests hold the rest: a renamed constant's changed value, a number both tied and
listed, an entry naming nothing, a row naming a constant through the file that imports it, a
method and a private method a row names.

## Owed

- [ ] `untangle/limits-literals`: name each caller-facing literal cap, in a call, a comparison
  or a parameter's default (which the guard reads none of), as a module constant, so this
  guard ties it: the validators' `text(max = 1024)` defaults (`contract/src/checks.ts`,
  `contract/src/apps.ts`), `doors/src/inbound.ts` (a challenge's 1,024, an identity's and an event
  id's 256), `contract/src/run-events.ts` (a session id's 256), `owner/src/relay.ts` and
  `owner/src/tickets.ts` (128), `owner/src/export.ts` (128), `contract/src/binding.ts` (512),
  `contract/src/inbound-proof.ts` (32, 4,096), `contract/src/device.ts` (32),
  `contract/src/policy-document.ts` and `contract/src/wake-records.ts` (a host's 253),
  `sources/src/ranking.ts` (256), the validators' widths (`text`, `printable`, `plain`,
  `.strings`), and the truncations `owner/src/ledger.ts` (a display name's 80),
  `owner/src/runs.ts` (an error's 256), `owner/src/notices.ts` (64),
  `sandbox/runner/core/frames.ts` (128). Until then a new literal cap is the reviewer's to find.
- [ ] `untangle/inbound-agent-width`: `INBOUND_AGENT_MAX` widened to an agent id's 128 by a
  rebuild of the exported `inbound_bindings` table (`owner/guards/frozen-bounds.test.ts`,
  `owner/test/admit.test.ts`), its row a technical ceiling of no number or gone.
- [ ] `untangle/fallbacks-vendor-limit`: a call's and a start's fallbacks held to the vendor's own
  list limit (its record's `Fallbacks.most`) at the gateway (`gateway/src/forward.ts`), the
  owner's reserve (`owner/src/egress.ts`) and the sandbox (`contract/src/sandbox.ts`),
  `RUN_FALLBACKS` and its row gone.
- [ ] `untangle/hook-timeout-setting`: a hook's `timeout_s` off by default (`sandbox/runner/core/
  engine.ts` `runHooks`, `core/hooks.ts`), the dispatcher stopping its hooks when its engine
  ends it, after research on how each engine ends a hook past its own timeout;
  `HOOK_TIMEOUT_S` and its row gone.
- [x] The commitments table's `limits` row (#6065, merged during this PR's CI) cites
  `platform/ci/guards/limits.test.ts` "ties every number in Worker and runner source to
  limits-audit.md, as a cap or no cap" for what it holds, and stays `owed` on the four lines
  above (review 6318768337); `tasks.md` Step 5 item 11 points at this Owed for them.
