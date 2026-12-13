# limits-guard as built (2026-12-13)

`untangle/limits-guard`, the founder's call 11 of 2026-11-21 (`founder-answers.md`): "every cap
in code is tied to `limits-audit.md` by a guard". Owed by `tasks.md` Step 5 item 11,
`fact15-defaults.md`, `fact15-caps.md`, `fact15-defaults-2.md`, `drop-temp-area.md` and the
commitments table's `limits` row (#6065, merged while this was in review). Read at main 59d510afc (#6060).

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

- **Findings**: every module constant whose value is a number and every number field of a
  module record, in Worker and runner source, and every key of a Worker config's `limits`. A
  value is worked out from the syntax tree (literals, arithmetic, `Math`'s rounding and bounds,
  `Number.MAX_SAFE_INTEGER`, other constants, imports and re-exports followed), so the ci
  workspace reads every file without importing a Worker module.
- **A row** (six cells) ties what its Where cell names: a code span that is a path sets the file
  for the names after it, and each name resolves through that file's imports to where it is
  defined. A record's name ties each of its number fields. Each tied number must be stated in
  the row's Value cell, as the audit writes numbers: grouped or plain; a whole or exact binary
  unit (`4 MiB`, `256 Ki units`); a time (a name ending `_S`, `_MS`, `_DAYS`, `...S`, `...Ms`)
  with its unit, in any unit it is exact in. A name that is no number (a method a row names)
  must still be in its file.
- **No cap**: the new "Not caps" table at the audit's end lists, by file and kind, each number
  that bounds nothing a user does. A kind is a bullet of the "Not listed" list that starts
  `**kind**:`, and only those.
- **Fails**: a finding neither tied nor listed (file, line, value); a row or entry naming what
  is not in source; a value its row does not state; a number both tied and listed; a kind the
  list does not define; a name before any file.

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
- New rows, each with its class and reason: `HOOK_TIMEOUT_S` (default), `HOOK_ANSWER_BYTES`,
  `PAIR_S`, `MAX_DEVICES` and `MAX_PAIRINGS`, `INBOUND_AGENT_MAX`, `CACHED_CENTER_MAX`,
  `LISTING_ANSWER_MAX`, `RUN_FALLBACKS`, `CARRY_MAX_BYTES`, `CONTROL_TEXT_MAX` (technical
  ceilings), `WHSEC`, `RING_MAX` (vendor limits).
- The Summary recounted over every six-cell row: 227 (tier 2, owner setting 13, vendor limit
  15, technical ceiling 195, default 2). Before this change the rows were 215, not the 212
  stated (186 technical ceilings, not 183).
- 273 names listed as no cap, by kind (a record's name covers its fields).

### Reported for the founder's call

Each kept with its row, which says it is reported:
- `contract/src/agent-definition.ts` `HOOK_TIMEOUT_S`, 60 s: a hook's run when its definition
  names none. On by default, so no owner setting; the agent's own files override it. Class
  `default`, which is none of Fact 15's kinds (nor is `READ_DEFAULT_BYTES`').
- `contract/src/device.ts` `PAIR_S`, 900 s: a pairing code's life, kept as a credential's
  (RFC 8628's `expires_in`); no platform fact forces 900.
- `contract/src/limits.ts` `RUN_FALLBACKS`, 7: a ceiling past every vendor's (OpenRouter's 3),
  set at what a free key was served on 2026-12-08; no platform fact forces 7.
- `contract/src/limits.ts` `INBOUND_AGENT_MAX`, 64: below an agent id's 128, so an agent with a
  longer id gets no inbound binding; it lifts with a rebuild of that exported table.
- `doors/src/events.ts` `CACHED_CENTER_MAX`, 512: the old schema's bound on a field that goes by
  an owed `live:` line (`ledger-shape.md`).

### Mutation runs

Each run once on this branch, then restored with `sed` (file hashes compared before and after).
Before the audit's fixes the guard failed on main with 390 problems: 28 rows and 362 untied
numbers (failing first).

| Mutation | Result |
|---|---|
| `export const MUTANT_MAX = 123;` added to `owner/src/relay.ts` | fails: `platform/owner/src/relay.ts:480: MUTANT_MAX is 123, in no row of the limits audit and not listed as no cap` |
| `OWNER_SOCKETS` 1024 to 2048 | fails: `limits-audit.md:365: owner/src/relay.ts OWNER_SOCKETS is 2048, which the row's Value cell does not state: "1,024"` |
| `CACHED_CENTER_MAX` renamed in `doors/src/events.ts`, its row left | fails: the row `names no CACHED_CENTER_MAX: correct or delete the row`, and the new name is in no row |
| `const MUTANT_RETRY_S = 30;` in `owner/src/wakes.ts`, listed as `timing` | passes |
| the same, listed as `retries` | fails: `"retries" is none of the "Not listed" kinds (timing, page, cache, disk, layout, protocol, derived, shown, operator, tuning)` |

The guard's own tests hold the rest: a renamed constant's changed value, a number both tied and
listed, an entry naming nothing, a row naming a constant through the file that imports it, a
method and a private method a row names.

## Owed

- [ ] `untangle/limits-literals`: name each caller-facing literal cap as a module constant, so
  this guard ties it: `doors/src/inbound.ts` (a challenge's 1,024, an identity's and an event
  id's 256), `contract/src/run-events.ts` (a session id's 256), `owner/src/relay.ts` and
  `owner/src/tickets.ts` (128), `owner/src/export.ts` (128), `contract/src/binding.ts` (512),
  `contract/src/inbound-proof.ts` (32, 4,096), `contract/src/device.ts` (32),
  `contract/src/policy-document.ts` and `contract/src/wake-records.ts` (a host's 253),
  `sources/src/ranking.ts` (256), the validators' widths (`text`, `printable`, `plain`,
  `.strings`), and the truncations `owner/src/ledger.ts` (a display name's 80),
  `owner/src/runs.ts` (an error's 256), `owner/src/notices.ts` (64),
  `sandbox/runner/core/frames.ts` (128). Until then a new literal cap is the reviewer's to find.
- [x] The commitments table's `limits` row (#6065, merged during this PR's CI): set to
  `proven-by-test-only` here, citing `platform/ci/guards/limits.test.ts` "ties
  every number in Worker and runner source to limits-audit.md, as a cap or no cap".
