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
  defined. A record's name ties each of its number fields, and a dotted name must name a
  field that is there. Each tied number is named in the row's Value cell by a marker just
  before its figure (`<!--GATEWAY_POOL_SLOTS-->16 slots`), and the figure must read it exactly
  (review 6319490113, below). A row naming a constant or static whose number the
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
  it is a tied number like any other, named at its figure by its key path, its unit read from
  the nearest part of that path that says one (`_s`, `_ms`, a record's `s`). The wake kinds'
  rows state each kind's body bound and name the three `events` keys; the sign-in rows name
  `sources/records/`.
- **`Number("9")`, unlisted** (review 6318960590): a `Number`, `parseInt` or `parseFloat`
  call on a string literal is a finding of no value too, as a literal the guard cannot work
  out is.
- **A record listed as no cap** covers fields added later, so a record is listed by name only
  where every field it may hold is of its kind (a table of codes, a layout's parts); the
  audit's Not caps intro and the guard's header say so (review 6318960590).
- **Fails**: a finding neither tied nor listed (file, line, value, or that it cannot be
  worked out); a row or entry naming what is not in source, a dotted name whose record has no
  such field among them; a constant a row names that cannot be worked out; a tied number no
  marker names; a marker naming no number the row ties, or one in two files without its file's
  name, or standing before no figure; a named figure that does not read its number; a figure
  in a unit its number does not take (a time in no time unit, a number that says none in one,
  a percentage for what is no share); a marker declaring a unit its name says, or one that is
  neither a time nor a share; a number both tied and listed; a class or kind the audit does not
  define; an owed branch no unticked owed line names; a name before any file.

### Decisions

- **A rename is the constant it renames** (`archiveBytes: SEGMENT_MIN_BYTES`, `SLICE.ms`): it is
  resolved to where its number is defined, as section 4 of the research resolves every name,
  so it is settled where that one is, and a row naming it ties that one too. Otherwise one
  number would need two entries, which could disagree.
- **The kinds**: the six old bullets are labelled (`timing`, `page`, `cache`, `disk`,
  `layout`, `protocol`), and five kinds are added for what the old bullets did not say:
  `derived` (a figure worked out from listed bounds, refusing nothing they admit), `shown` (how
  much of a value is shown or read for what it says), `operator` (bounds on the platform's own
  records and pins no user writes), `tuning` (an algorithm's own thresholds) and `price` (a
  vendor's price figures the gateway reserves and settles by).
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
  exact with those edits. The dry run cannot show the audit as the cutover leaves it, so the
  guard checks that tree too (review 6319759329, below).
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
- New rows, each with its class and reason: `HOOK_ANSWER_BYTES`, `MAX_DEVICES` and
  `MAX_PAIRINGS`, `LISTING_ANSWER_MAX`, `CARRY_MAX_BYTES`, `CONTROL_TEXT_MAX` (technical
  ceilings), `WHSEC`, `RING_MAX` (vendor limits); `HOOK_TIMEOUT_S`, `INBOUND_AGENT_MAX`,
  `RUN_FALLBACKS` and `PAIR_S` (`none (owed to` its branch `)`, below; `PAIR_S` a technical
  ceiling until the founder's answer of 2026-12-19).
- The Summary's counts were wrong: before this change the rows were 215, not the 212 it
  stated (186 technical ceilings, not 183). Review 6319759329 dropped the counts, each a copy
  of the tables the guard reads, so neither the audit nor this log keeps one.
- Every name that bounds nothing a user does listed as no cap, by kind (a record's name covers
  its fields).
- `GATEWAY_WAITERS` a new row (below).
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

**The founder's decision** (2026-12-19, comment 7859944169 on #6069): "Do as you recomend, get
us to the cutover", answering "Should each of those five limits be removed or made an owner
setting (my recommendation), or should your rule allow any of them as they are?" So each is
removed or becomes an owner setting, off by default (Fact 15); none stays a cap of its own, and
no founder choice is left on them:
- `doors/src/events.ts` `CACHED_CENTER_MAX`, 512: removed here. The command center an old
  client cached is stored nowhere, only kept in the subscription's id, and `MCP_BODY_MAX` holds
  the request, so the bound and its row are gone; a center of any length is taken
  (`doors/test/events.test.ts` takes 513 units).
- `contract/src/device.ts` `PAIR_S`, 900 s: removed by `untangle/pairing-life`
  (`pairing-life.md`). Research
  (`ta-work/untangle/limits-guard.research.md` section 11): RFC 8628 keeps a fixed life
  against guessing a user code and a phish, both of a flow anyone may start and anyone may
  answer; here only the owner's own token asks a pairing and only the owner's own session
  answers it, so neither applies. The device code's life becomes its row's, as a lease's tokens'
  is. Review 6069m found an approved pairing nobody claims ended by nothing once the lapse goes
  (the deny and the owner's list reach only `pending` rows, `owner/src/devices.ts:230`,
  `:251-254`), its code claimable by any process that copied it. So, as research section 11's
  addendum chose: every pairing names a key its device holds and its claim proves it, as the
  helper's does (`claimMessage`; `devices.ts:748-753`), so a copied code claims nothing at any
  age; and every row, pending or approved, ends by an event the owner sees or the device takes:
  the claim; the owner's withdrawal of any unclaimed pairing, each shown in the owner's list
  whatever its state; the app's cancel of the pairing it recorded, when it next starts or asks
  another; an erasure; and a new pairing past `MAX_PAIRINGS` taking the oldest unclaimed one's
  slot. The poll's interval, grown by a `slow_down` or doubled by a poll that gets no answer,
  is held at `LINK_PING_S` (30 s) on the device's side and the row's alike, a technical
  ceiling: a linked device pings at that cadence, and RFC 8628 §3.5 sets none. No security needs
  a fixed life, so nothing is left for the founder. (900 s was not RFC 8628's example, which is
  1800; it was GitHub's and Microsoft's.)
- `contract/src/limits.ts` `RUN_FALLBACKS`, 7: removed, owed to `untangle/fallbacks-vendor-limit`.
  No platform fact forces 7: the vendor's own list limit (its record's `Fallbacks.most`, a
  vendor limit) is what binds, and a call through the gateway naming more than 7 is refused
  `unmetered`. The constant's other reasons (`contract/src/limits.ts:207-214`) fall away with it:
  each listed model is one more the egress door reserves a call over, but the reserve is the
  owner's own call's and the vendor refuses a list past its limit, so 7 bounds nothing the
  vendor's `most` does not; each model a vendor tries may count toward a free key's daily
  requests, which is the vendor's limit on the owner's own key, and the owner chose the list;
  and the list's bytes ride in a request body that its body bound already holds (review 6069n).
- `contract/src/limits.ts` `INBOUND_AGENT_MAX`, 64: removed, owed to
  `untangle/inbound-agent-width`. An inbound binding's agent is an agent id by its one
  definition (`contract/src/text.ts` `AGENT_ID`), as wide as any, by a rebuild of the exported
  `inbound_bindings` table that drops the column's own width.
- `contract/src/agent-definition.ts` `HOOK_TIMEOUT_S`, 60 s: an owner setting off by default,
  owed to `untangle/hook-timeout-setting`, done there (`hook-timeout-setting.md` decision 1): a
  hook with no `timeout_s` runs until it ends, the run ends, or the dispatcher answers
  `CUT_MARGIN_MS` before its engine's cut (each record's `cut_s`); on `session_end` its engine's
  shorter hold ends it first (Codex's 3 s, Claude Code's 60 s). Not made here: an engine that
  ends the dispatcher leaves its hooks, each in a process group of its own, so the dispatcher
  first had to stop its hooks when it is ended, after research on how each engine ends a hook
  (Fact 14).

### Value matching, the JSON records and the Summary (review 6319086036)

- **Research (Fact 14): which figure a number may match** (superseded by review 6319490113's
  named figures, below). Each tied number was found anywhere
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
- **The Summary's counts** were held by the guard to the rows it parses (dropped by review
  6319759329, below).
- **An owed class's branch** is held to an unticked owed line naming it in
  `docs/decisions/**/*.md`, as `scripts/review_checks.py` reads owed lines (a continuation line
  is more indented and is no bullet).
- **`MAX_FORGET`**: listed as `page`, but it refuses. Review 6319490113 settles it below.
- **`GATEWAY_WAITERS`' reason** counts Cloudflare's 16 KB URL beside its 128 KB of headers
  (developers.cloudflare.com/workers/platform/limits/, read 2026-12-13): about 9 MiB a class.

### Named figures (review 6319490113)

Four reviews running found another way past the Value cell's matching, the last one the
"same figure again" rule (row 314, `maxFlowRows` at 10 passing on `maxOpenFlows`' "10"). By
Fact 14 the guard's shape was researched again before more patching
(`ta-work/untangle/limits-guard.research.md` section 6).

- **The choice.** The matcher searched the prose for a figure that could state a number, by
  rules the prose does not declare: which figure, which unit, whose. Three shapes were weighed:
  - a structured column (`NAME = value`) leaves the prose's figures unchecked beside it;
  - `{NAME}` placeholders filled like the doors' `spelled` need a generated copy of the audit
    for anyone reading it as committed markdown;
  - **named figures**: each tied figure carries its constant's name in a marker just before
    it, `<!--GATEWAY_POOL_SLOTS-->16 slots of 4 MiB`, hidden in the rendered page.

  Named figures were chosen. The guard searches for nothing: it renders each named constant in
  the unit its figure writes and compares the text exactly. Each tied number must be named by
  a marker; a marker must name a tied number and stand before a figure. A time (by its name's
  unit, or the marker's `@minutes`) is written in a time unit, and nothing else is in one. A
  rounding is only where the marker declares it (`~2`). A marker may name two constants only
  where both read its figure exactly, and a name in two of the row's files is told apart by
  its file's name (`codex.json:cli.login.expires.s`). A figure no marker names ties nothing.
- **The audit converted**: a one-off script placed each marker at the span the old matcher took
  at this head, and the new rule then checked every placement. Three markers declared a unit
  their name did not say (`WAKE_SETTINGS.batchWindowS.high@s`, `CRON_MIN_GAP_MIN@minutes`,
  `DAYS_KEPT@days`; the first is the name's own since review 6319759329), and one a rounding
  (`MIN_RATE ~2`, "about 0.18 MiB/s"). The list's intro says how a figure is named.
- **Deleted record fields**: a dotted name whose head is a record must name a field it holds
  (`EGRESS_LIMITS.open` deleted fails its row). The fallback, a name the file spells
  anywhere, is kept for an undotted name that is no constant (a method).
- **JSON a source imports**: every JSON file a Worker's or runner's source imports is read,
  lock files and migrations aside, beside the records and `contract/*.json`.
  `doors/shared-apps.json`'s Slack `max_skew_seconds` is named in `MAX_SKEW_S`' row (`proves`
  holds it there, `contract/src/inbound-proof.ts`). The runner's protocols (`speaks.json`,
  `runner-speaks.json`; `.` names a file's root) and the ranking's and starter's `version`
  are listed as `protocol`.
- **The vendors' own words**: Codex's `max_bytes` row and record quote Codex ("stops adding
  files once the combined size reaches the limit defined by `project_doc_max_bytes` (32 KiB by
  default)"). OpenRouter's `fallbacks.most` row and record quote OpenRouter (its `fallbacks`
  "maps to OpenRouter's `models` routing" and "accepts at most 3 entries"), and the stage
  400. Both were read 2026-12-13. The records' schema now carries the words (`said`) and,
  for `fallbacks`, the date read.
- **`MAX_FORGET`**: its door, `grantForgetRevoked`, is dropped (`contract/doors.json`), and
  `uncalled-doors.md`'s Owed deletes it whole. Paging a door no one calls was surplus, so the
  forget change of review 6319086036 is undone. The bound is a row owed to
  `untangle/uncalled-doors-drop`, going with its door. That owed line names its branch bare,
  and an open owed line is never reworded, so the guard reads a branch in backticks or not.
- **The counts**: a `no cap` count was added to the Summary and held (dropped by review
  6319759329, below).

### The tree the cutover leaves (review 6319759329)

Research (Fact 14) before the fix: `limits-guard.research.md` section 7.

- **The Summary's counts dropped.** The cutover's anchored edit cuts the import's 12 names from
  the Not caps table, and nothing could change the `no cap` count beside it, so the guard
  failed on the tree the cutover leaves. Each count (each class, the total, `no cap`) was a copy
  of what the guard reads from the tables; none says anything else. One place: the counts are
  gone, the guard checks the rows and entries themselves, and the Summary says why it keeps
  none. That also ends the nit that a missing Summary turned the count check off.
- **The moved files.** The manifest moves `contract/src/policy-document.ts`,
  `file-defaults.ts` and `content.ts` into `owner/src/`, and the audit named the first two 22
  times, on 16 lines, 15 of them Where cells (the 16th a Not caps line). The manifest cannot
  name the fix beside the move: an edit cuts names and writes nothing, and a second entry
  naming the audit's mentions would copy each move's paths (`manifest-content.md`: "their
  importers' new paths are no removal, so no entry can name them yet").
- **The check** ("ties them on the tree the cutover leaves"): the tree the cutover leaves, which
  is what the dry run applies less what it keeps for anchored entries (an anchored edit of code
  anchors text the cutover rewrites by hand, so it stays unapplied); the audit with every edit
  applied, the anchored one too (it cuts whole table rows, exact as text). The guard's `check`
  runs on that, beside today's tree, so CI shows the post-cutover state. The check goes with
  the manifest: `cutover.json` cuts it, and its import of `ci/kit/cutover.ts`, from the guard
  by an exact edit, and today's check holds the audit from then.
- **The figures** (nit 4904011921): a figure ends at neither a digit nor a separator before one
  (`16,0000` and `1,2345` are no figure); a percentage is a share's alone (a name that says
  `share`, or the marker's `@%`, as `FILE_DEFAULTS.owner_reserve@%`); a `file:` name matches a
  whole part of the path; a name's unit is its nearest part that says one, so
  `WAKE_SETTINGS.batchWindowS.low` is a time and reads `0 s`, and `.high` needs no `@s`.

### No re-pointing of the check's own (review 6320080241)

At 96967053d the check passed only because it re-pointed the audit's mentions of the moved
paths itself, and no move in the kit did that: a move re-pointed its importers only
(`ci/kit/cutover.ts`, the manifest's about).

- **Named through a file that stays**, where one imports the constant (the guard follows
  imports, `Modules.defined`): `owner/src/policy.ts` imports `FILE_DEFAULTS`, `MODEL_DEFAULTS`,
  `CODEMODE_DEFAULTS` and `POLICY_LIMITS`, so their eight Where cells and the Not caps line for
  `POLICY_LIMITS.receiptsListed` name them there, as rows 299 to 302 already named
  `POLICY_LIMITS`.
- **The rest** (`FILE_SETTINGS`, `MODEL_SETTINGS`, `KEEP_CEILING`, `MODEL_SOURCES_MAX`; 13
  mentions on 13 lines) no file that stays imports: `policy-document.ts` reads them itself,
  and `MODEL_SOURCES_MAX` is not exported. Naming them through a file that stays would need an
  import added for the audit's sake, an alias the code has no use for. So the move rule is
  made real where a move is defined: the kit's `move` doc and the manifest's about say a move of
  a file that stays re-points every mention of its path, its importers' imports, its own and
  every other file's, the limits audit's Where cells among them, and `repointed` in
  `ci/kit/cutover.ts` is that rule. A new owed line in `manifest-content.md`, on
  `untangle/manifest-apply-import` beside the moves, holds the cutover to it (appended to that
  branch's open line, it read as a rewording to `review_checks.py`).
- **The check re-points nothing itself**: it reads each file through the kit's `repointed`,
  the audit included. Taking the rule out of the kit fails it (below). A mention by an old path
  that a later change adds is re-pointed by the same rule and passes, rightly: the move would
  re-point it.
- **A share** (nit 4904307609) is written as a percentage, `\s?%` its unit, as a time is in a
  time unit: `<!--COUNT-->100 %` fails like `100%`, and `<!--FILE.client_share-->50` fails. The
  audit's ranges read `0%` to `100%`, `owner_reserve.0` declaring `@%`.
- **The owed counts** (nit 4904011928): the commitments row and `fact15-defaults.md` name four
  owed caps, `MAX_FORGET`'s `untangle/uncalled-doors-drop` among them.

### The move rule's scope (review 6320239564)

Written as "every other file's" mention, the rule contradicted the manifest's own `keep` of
`docs/decisions` (history, never edited but its Status line, ADR-039 decision 1): applied, it
would rewrite the records, `untangle-2026-11-wave-2.md`'s "back to `owner/src/`" and this log's
own account among them. The rule now reads, in the same words in the kit's `move` doc, its
`DryRun` doc, the manifest's about and the owed line in `manifest-content.md`: a move of a whole
file nothing deletes re-points every mention of its path in the files that resolve it
(`repointed`): its importers' imports and its own, the code and configs that stay, and the
living docs whose paths a guard holds (the limits audit's Where cells); history under a `keep`,
`docs/decisions` among them, is left as written. `repointed` refuses a path under a `keep`
(Fact 8), so the scope lives in the one function the rule names; the cutover check asserts it
refuses a decision log. The guard's header says the check reads every source, config and the
audit through that rule, and the manifest's exact edit quotes the header as it now stands.

### Every relative specifier (review 6320352831)

`repointed` re-pointed a relative specifier only in a `from` clause, and anywhere else only a
mention that spelled the whole path with `.ts`. So a staying guard's constant,
`owner/guards/owner-bound.test.ts`'s `POLICY_DOCUMENT = "../../contract/src/policy-document"`,
kept a dead path, as a dynamic `import()` or a `vi.mock` would. It now re-points every string
literal that starts `./` or `../` and resolves, from where its file was, to a moved file, with
the extension or without, spelled as it was (no extension stays none, `.js` stays `.js`), and
each of a moved file's own; any other specifier is left as it is. The cutover guard's test
holds the constant, a dynamic import, a `vi.mock`, a staying file's specifier and the keep,
and from review 6320479407 a constant in backticks, re-pointed. A template whose fixed head
before `${` resolves into a moved path, or any such template of a moved file's own, it
refuses (review 6320579608), as it refuses a keep: no move can re-point it, so the cutover
is told rather than left a dead path. One whose head resolves into no moved path is left as
written. No file that stays holds such a template today.

Run over the real tree's files for the three moves (1,532 files, the `keep`s and what the
cutover deletes left out), the new rule against the one before:
- missed before: `owner/guards/owner-bound.test.ts:92` only. No dynamic import or `vi.mock`
  names a moved file;
- spelled differently: 35 extensionless imports of the three files (25 `policy-document`,
  7 `content`, 3 `file-defaults`), which the rule before re-pointed with `.ts` added; `.js`
  spells none of them;
- no longer touched: 11 relative specifiers of files that stay, which the rule before
  re-wrote whenever they sat in a `from` clause, normalising them
  (`./../src/../../owner/src/inbound` to `../../owner/src/inbound`), in the test fixtures of
  `ci/guards/isolation.test.ts`, `contract/guards/handed.test.ts`,
  `contract/guards/services.test.ts`, `gateway/guards/isolation.test.ts` and
  `owner/guards/admission-caller.test.ts`.

The same review found `CLIENT_WAIT_MS` classed `derived`, though no bound the audit lists
derives it: it is the shortest a client is known to wait for one tool call's answer (the MCP
SDK's default request timeout, Claude Code's per-request timer, ChatGPT's connectors), as
`contract/src/limits.ts` says. It is now `timing`, named in the audit's timing kind; the
audit keeps no counts, so none moves.

### Every row ties a number, is owed, or declares none in source (review 6320579608)

A row whose Where cell named a file and then prose, no constant or key path, tied nothing, and
the guard read nothing of it: the review found `doors/src/config.ts` consent freshness, 600 s,
false (no such bound there; the 600 s is `SIGN_IN_MAX_AGE_S`, applied at
`doors/src/authorize.ts`, already tied by its row). Fixed with one rule of three exits, the
coordinator's decision on the research: every six-cell row ties a number (a constant, field or
JSON key path the guard checks); or is owed, its Where cell opening `a literal, owed its name: `
and each file it names on the `untangle/limits-literals` owed line; or declares its bound no
number in our source, its Where cell opening `none in source (<kind>, <what>): `, by a kind of
the guard's `NONE_IN_SOURCE` (vendor, measured, standard, behaviour), which the audit points
to rather than copies. A row that declares either but ties a number fails, and so does a
declaration that does not read so. The owed exit takes a declaration as well as the file: a
mutation found that matching the file alone passed the live-run queue's row, whose
`owner/src/runs.ts` the owed line names for another literal (an error's 256). Each row
written in prose, checked:
- **Folded and deleted:** the consent's freshness into `SIGN_IN_MAX_AGE_S`' row; "a declared
  model record ... as the owner's" into `PRICE_MAX`' row, of the same file and constants.
- **Named and tied:** `EGRESS_BODY_MAX` in the metered call's, the `/api` and owner-surface
  bodies' and the inbound event's rows; `RUNS_CEILING` in the run pool's; `FRAME_UNITS_MAX` in
  the failed CLI's stderr's; `EXPORTS_OPEN` in the backup generations'. The host's 253, a
  literal in `contract/src/policy-document.ts` and `contract/src/wake-records.ts` (not
  `owner/src/network.ts`, as the row said), is now `contract/src/limits.ts` `HOST_MAX` in both,
  tied by its row and off the owed line: owed by its file, the row would have failed the
  cutover check, which reads it at `owner/src/policy-document.ts`.
- **Tied by key path in the dark record, `deploy/control.json`:** the tiers' sandboxes and
  storage (`tiers.free.sandboxes`, `tiers.paid.storage_bytes`, ...), the sandbox ceilings
  (`sandbox_runtime_ceiling_s`, `sandbox_concurrency_ceiling`), and the storage figure where
  the open uploads' bytes and the garbage past it name it. The storage figures are decimal GB,
  so the guard renders `GB` (10^9 bytes).
- **None in source:** one live run a conversation (behaviour, a queue); code mode's default
  (behaviour, an off default); the E2B disk (measured, on our E2B template); the OAuth
  provider's metadata fetch (vendor, Cloudflare's `@cloudflare/workers-oauth-provider`) and a
  Durable Object's soft limit (vendor, Cloudflare); a data key's 2^32 seals (standard, NIST SP
  800-38D).

No row is owed today; the guard's test holds the exit.

`POLL_MAX` (`doors/src/device.ts`, 4 KiB) was listed as `derived` but derives from nothing: it
has its own technical-ceiling row, as `AUTHORIZE_BODY_MAX` has.

### The control record a source, a kind's class, each named file a file (review 6320829404)

No research note: each fix is one more source named, one field on an existing table, or one
rule replacing two branches, and none needed a patch.
- **The control record is read.** It is where Fact 15 puts the tier's limits, but no Worker's or
  runner's source imports it (the deploy kit writes it, the Workers read it at run time), so
  `jsonFiles` never read it: only the keys rows named were held, and a third tier limit added
  there (`runs_a_day` under `tiers.free`) failed nothing. `jsonFiles` now reads it
  (`CONTROL_RECORD`, `deploy/control.json`, the dark record), so each of its numbers is a
  finding like any other. That found one: `sandbox_renewal_window_s`, 600, how far before the
  runtime ceiling the runner is told to wait for a renewal, which refuses nothing and is
  already in the timing bullet. It is listed in Not caps as `timing`. The guard's test adds a
  `runs_a_day` of 50 to the record on the real tree, which fails naming it.
- **A declared kind fixes its class.** The OAuth provider's metadata fetch and a Durable
  Object's soft limit declared a vendor's bound but were classed `technical ceiling`; both are
  `vendor limit`. `NONE_IN_SOURCE` gives each kind the class it fixes, where it says whose
  bound it is (`vendor`: `vendor limit`; `standard`: `technical ceiling`), and none where it
  does not (`measured` says how a figure is known; a `behaviour` may be an owner's off default
  or a queue's ceiling), and a row whose class is not its kind's fails. One table, one rule.
  The table names a class as the audit does, so a kind whose class is none of the audit's
  classes fails by name: an audit renaming a class shows the tie.
- **A kind is the table's own.** The kind check used `in`, which a frozen object's prototype
  keys (`constructor`) also pass; it is `Object.hasOwn`.
- **Each file a row names is a file.** The owed exit held only that each file was on the owed
  line, so a literal row whose file moved or was deleted passed while the line named it. Every
  row's files are now checked once, before its names, replacing the per-name "is no file" of
  scripts and JSON; every path a row names today resolves from `platform/`.
- **Main's rows (#6080), merged.** Its three new rows named only a function or wrote a figure
  with no marker, so the guard failed them on the merge: `sourceList` now ties `MAX_LIST`,
  `wholeFile` ties `CHUNK_BYTES`, and `SOURCE_RECORD_MAX`' 256 KiB is named. `MAX_LIST` was
  listed as a `page`, but `sourceList` reads one page and never pages past it (the rest told in
  `refused`), so it is that row's technical ceiling and leaves the page entry.

### An owner's source record's bounds, owed (review 6320993528)

- **The bounds the guard cannot see.** Since #6080 an owner writes source records of their
  own, and `ownerRecord` (`sources/src/catalog.ts`) runs each through `sources/src/check.ts`,
  whose bounds are regular expressions' quantifiers and bare literals: `TEXT`'s 128,
  `CITATION`'s 1,024, `REASON`'s 512 (`fallbacks.said` among it, which this PR's records'
  schema adds), a pattern's 512 (`compiles`), `not_interactive`'s 16, `routers`' 8,
  `LIMIT_VALUE`'s 64 and `limit_class`'s 8 a key. A quantifier is a spelling the guard reads no
  more than a literal in a call, so the guard's header, the `limits` row and the owed line now
  name it, and `sources/src/check.ts` is on the `untangle/limits-literals` owed line with each
  of these. Naming them as constants with rows is that branch's work, as for every other
  literal it owes: done here, it would be one file's share of a fix the line owes for all.
- **`TEMPLATE_MAX` stays `operator`.** An owner can write a record that runs a CLI, and the
  catalog's check runs its templates against `TEMPLATE_MAX` before `ownerRecord` refuses it
  (an owner's record is a declared endpoint alone). So a template bound refuses nothing an
  owner's record could hold; the `operator` bullet now says so, rather than that no user
  writes these records.
- **`MAX_LIST`'s reason** states the fact that forces it: the files plane's page (`owner/src/
  files.ts` `list`, `count(limit, "limit", 1, MAX_LIST)`), of which `sourceList` reads one.
  The subrequest, byte and CPU sums are the ceiling that page stays under.
- **Main's row (#6074), merged:** `VENDOR_WINDOW_S`' 7 days named at its marker.
- **#6080's widest owner record, with this PR's `said` and `read`.** The merge left
  `sources/guards/sources-attacks.test.ts` building `fallbacks` without the two fields this PR's
  schema requires, so every case was refused for them (14 failures in CI's sources job). The
  widest record now holds `said` at `REASON`'s most, 512 lone surrogates (six bytes each, as the
  name's), and a `read` date, and the table refuses a 513th. The record grows from 207,998 bytes
  to 211,100, under `SOURCE_RECORD_MAX` (262,144), so the bound stands; `catalog.ts`, its audit
  row and `custom-source-app.md` state the new sums (the unsealed fields 163,039, where they said
  159,988, a figure already a little short of the old fixture). The margin is 1.24, inside the
  near-ceiling rule's 1.25, but the rule is for measured sizes that vary. The unsealed half
  is exact, the check's own widest, which grows only with the schema, and this test fails the
  change that would take it past the bound; the sealed half is the measured fill, whose slack
  `doors/test/connect.test.ts` holds under one `MODEL_RECORD_MAX` (2 KiB), so a record that
  connects is at most about 213 KB, still under 262,144 (review 6321084596).
- The kinds' bullet above said four kinds were added; there are five, `price` among them.
  `fact15-defaults.md`'s tick now points at the commitments `limits` row for what the guard
  holds, rather than copying a list that had fallen behind it.

### Mutation runs

Each run once on this branch, then restored (with `sed`, file hashes compared before and after; from
review 6319086036 by a script writing each file back, `git status` compared). Each row quotes
the guard's output at the head it ran on, so an older row's message and line number are that
head's (the matcher's wording before review 6319490113, the Summary's counts before review
6319759329).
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
| `GATEWAY_POOL_SLOTS` 16 to 4, named figures (review 6319490113) | fails: `limits-audit.md:341: gateway/src/held.ts GATEWAY_POOL_SLOTS is 4, so its figure reads 4, not 16` |
| `MANIFEST_PARTS` 16,384 to 64 | fails: `limits-audit.md:545: contract/src/limits.ts MANIFEST_PARTS is 64, so its figure reads 64, not 16,384` |
| row 314: `CONNECTION_LIMITS.maxFlowRows` 50 to 10 | fails: `limits-audit.md:322: owner/src/connections.ts CONNECTION_LIMITS.maxFlowRows is 10, so its figure reads 10, not 50` |
| `EGRESS_LIMITS.open` deleted from its record | fails: `limits-audit.md:237: owner/src/egress.ts names no EGRESS_LIMITS.open: correct or delete the row`, and its marker names no number the row ties |
| `doors/shared-apps.json` `max_skew_seconds` 300 to 600 | fails: `limits-audit.md:422: doors/shared-apps.json apps.0.profile.max_skew_seconds is 600, so its figure reads 600 s, not 300` |
| `codex.json` instructions `max_bytes` 32768 to 1024 | fails: `limits-audit.md:379: ... max_bytes is 1024, so its figure reads 1,024, not 32,768` |
| `MAX_SKEW_S`' marker taken off its figure | fails: `limits-audit.md:422: contract/src/inbound-proof.ts MAX_SKEW_S is 300, a figure the Value cell names nowhere: write it there as <!--MAX_SKEW_S-->300 s` |
| the Summary's `no cap` 300 to 299 | fails: `limits-audit.md:162: the Summary counts no cap 299, and the rows hold 300` |
| `SOCKET_TICKET_S`' "30 s" written "30" | fails: `limits-audit.md:384: contract/src/socket-shape.ts SOCKET_TICKET_S is a time: write its figure in a time unit (ms, s, minutes, hours, days)` |
| the cutover check without the moves' re-pointing (review 6319759329) | fails: 91 problems, first `limits-audit.md:231: contract/src/policy-document.ts is no file` |
| the manifest's audit edit without the `CHECK_ROWS` line | fails: `limits-audit.md:599: contract/src/import-message.ts CHECK_ROWS is no number in source: delete it` |
| `WAKE_SETTINGS.batchWindowS.low`'s "0 s" written "0" | fails: `limits-audit.md:288: owner/src/ledger.ts WAKE_SETTINGS.batchWindowS.low is a time: write its figure in a time unit (ms, s, minutes, hours, days)` |
| `FILE_DEFAULTS.owner_reserve`'s `@%` taken off | fails: `limits-audit.md:237: contract/src/file-defaults.ts FILE_DEFAULTS.owner_reserve is no share, so its figure takes no %, or its marker declares it one (`@%`)` |
| `GATEWAY_POOL_SLOTS`' "16" written "16,0000" | fails: `limits-audit.md:334: <!--GATEWAY_POOL_SLOTS--> stands before no figure`, and `GATEWAY_POOL_SLOTS is 16, a figure the Value cell names nowhere` |
| `@s` put back on `WAKE_SETTINGS.batchWindowS.high` | fails: `limits-audit.md:288: owner/src/ledger.ts WAKE_SETTINGS.batchWindowS.high: @s declares a unit its name already says` |
| `codex.json:cli.login.expires.s` written `odex.json:cli.login.expires.s` | fails: `limits-audit.md:369: <!--odex.json:cli.login.expires.s--> names no number the row's Where cell ties`, and `codex.json cli.login.expires.s is 900, a figure the Value cell names nowhere` |
| `repointed` taken out of the kit's rule (it returns its text) (review 6320080241) | fails: 104 problems, first `limits-audit.md:231: contract/src/policy-document.ts is no file`: the check re-points nothing itself |
| row 303 named by its old path again, `contract/src/policy-document.ts` `POLICY_LIMITS.receiptsPerBucket` | passes: the move re-points that mention too, by the kit's rule |
| `FILE_SETTINGS.client_share.0`'s "0%" written "0" | fails: `limits-audit.md:236: contract/src/policy-document.ts FILE_SETTINGS.client_share.0 is a share: write its figure as a percentage` |
| `FILE_DEFAULTS.client_share`'s "100%" written "100 %" | passes: `\s?%` is the unit |
| `KEEP_CEILING`'s "1,000" written "1,000 %" | fails: `limits-audit.md:264: contract/src/file-defaults.ts KEEP_CEILING is no share, so its figure takes no %` |
| the keep check taken out of `repointed`, a decision log fed to it (review 6320239564) | fails: `expected [Function] to throw an error`, the cutover check's assertion that `repointed` refuses `docs/decisions/untangle-2026-11/limits-guard.md` |
| `repointed` held to `from` clauses again (review 6320352831) | fails: the cutover guard's test, `expected 'import { P } from "../src/p.ts";\ncon…' to be 'import { P } from "../src/p.ts";\ncon…'`: the constant, the dynamic import and the `vi.mock` left at their old paths |
| the backtick dropped from `repointed`'s quote class (review 6320479407) | fails: the cutover guard's test, `- const P_PATH = \`../src/p.ts\`;` / `+ const P_PATH = \`../../owner/src/p.ts\`;`: the literal left to the root-path pass |
| the template refusal taken out of `repointed` (review 6320579608) | fails: the cutover guard's test, `expected [Function] to throw an error` |
| `FRAME_UNITS_MAX`' stderr row written "16 Ki units"; the `/api` body's "8 MiB" (review 6320579608) | fails: `FRAME_UNITS_MAX is 32768, so its figure reads 32 Ki, not 16`; `EGRESS_BODY_MAX is 16777216, so its figure reads 16 MiB, not 8` |
| the rule taken out of the guard (the decision on 4904751489) | fails: the guard's test: rows 14 and 15 no longer fail `ties no number` |
| the owed exit's file match dropped (the decision on 4904751489) | fails: the guard's test: row 13's file, which the owed line does not name, passes |
| the owed exit taken on the file alone, without its declaration (the decision on 4904751489) | fails: 30 problems on the tree, rows tying numbers in files the owed line names read as owed |
| row 239 without its key paths (the decision on 4904751489) | fails: `limits-audit.md:242: ties no number: name its constant or key path, or declare ...` |
| the Durable Object row's kind written `guess` (the decision on 4904751489) | fails: `its declaration reads no "none in source (<kind>, <what>): ", a kind of vendor, measured, standard, behaviour` |
| the live-run queue's declaration taken out (the decision on 4904751489) | fails: `limits-audit.md:372: ties no number: ...` |
| the decimal GB unit taken out (the decision on 4904751489) | fails: `deploy/control.json tiers.free.storage_bytes is 25000000000, so its figure reads 25,000,000,000, not 25` |
| the free tier's storage written "2.5 GB" (the decision on 4904751489) | fails: `... so its figure reads 25 GB, not 2.5` |
| the control record not read (`.concat(CONTROL_RECORD)` taken out; review 6320829404) | fails: the guard's test: `runs_a_day` passes (`[]`), and the listing test misses `deploy/control.json sandbox_renewal_window_s` |
| the renewal window's Not caps entry dropped (review 6320829404) | fails, on today's tree and the cutover's: `platform/deploy/control.json:12: sandbox_renewal_window_s is 600, in no row of the limits audit and not listed as no cap` |
| `Object.hasOwn` put back as `in` (review 6320829404) | fails: the guard's test: row 21's `constructor` is taken as a kind, `declares a constructor's bound none in source, so its class is "undefined"` |
| the kind's class check taken out (review 6320829404) | fails: the guard's test: rows 22 (vendor, `technical ceiling`) and 23 (standard, `vendor limit`) pass |
| the Durable Object row classed `technical ceiling` again (review 6320829404) | fails, on both trees: `limits-audit.md:425: declares a vendor's bound none in source, so its class is "vendor limit", not "technical ceiling"` |
| the check that a kind's class is one of the audit's taken out (review 6320829404) | fails: the guard's test: an audit renaming `vendor limit` passes (`[]`) |
| the file rule taken out (review 6320829404) | fails: the guard's tests: rows 13 and 22 of the failing case, 15 and 25 of the declarations (an owed literal's deleted file), no longer `is no file` |
| the longer `fallbacks.said` written at 512, `REASON`'s most (review 6320993528) | fails: `sources-attacks.test.ts`, `refuses it with a longer fallbacks said` |

The guard's own tests hold the rest: a renamed constant's changed value, a number both tied and
listed, an entry naming nothing, a row naming a constant through the file that imports it, a
method and a private method a row names.

## Owed

- [x] ~~`untangle/limits-literals`: name each caller-facing literal cap, in a call, a comparison,
  a parameter's default or a regular expression's quantifier (which the guard reads none of),
  as a module constant, so this guard ties it: an owner's own source record's field bounds in
  `sources/src/check.ts`, which `ownerRecord` (`sources/src/catalog.ts`) runs an owner-written
  record through (`TEXT`'s 128, `CITATION`'s 1,024, `REASON`'s 512, `fallbacks.said` among
  it, `not_interactive`'s 16, `credit.refused`'s 8 statuses, `credit.free`'s 16 patterns,
  `routers`' 8 and each router's `models` and `to` 16 patterns, `fallbacks.path`'s 4 keys of
  `BODY_KEY`'s 64, `LIMIT_VALUE`'s 64 and `limit_class`'s 8 a key; a pattern's 512 in
  `compiles` is a CLI record's, which `ownerRecord` refuses); the validators' `text(max = 1024)`
  defaults (`contract/src/checks.ts`,
  `contract/src/apps.ts`), `doors/src/inbound.ts` (a challenge's 1,024, an identity's and an event
  id's 256), `contract/src/run-events.ts` (a session id's 256), `owner/src/relay.ts` and
  `owner/src/tickets.ts` (128), `owner/src/export.ts` (128), `contract/src/binding.ts` (512),
  `contract/src/inbound-proof.ts` (32, 4,096), `contract/src/device.ts` (32),
  `owner/src/inbound.ts` (an event id's 256 code points and an event time's
  `999_999_999_999`, `inbound.ts:356`; a proof secret's least 16, `:166`),
  `sources/src/ranking.ts` (256), the validators' widths (`text`, `printable`, `plain`,
  `.strings`), and the truncations `owner/src/ledger.ts` (a display name's 80),
  `owner/src/runs.ts` (an error's 256), `owner/src/notices.ts` (64),
  `sandbox/runner/core/frames.ts` (128). Until then a new literal cap is the reviewer's to find.~~
  Done in part (`limits-literals.md`), this line the one place that says how far, as rules:
  - no count or width `sources/src/check.ts` holds a field `ownerRecord` admits to is a
    literal: each is a named constant, or gone where no fact forced it (decision 4); an id's
    and a model pattern's widths are contract's patterns (`SOURCE_ID`, `MODEL_ID`), owed;
  - a platform record's caps in it are named where the audit's Not caps table lists
    `check.ts`, or gone where no fact forced them (decision 4); every other literal count or
    width in it is owed to `untangle/limits-literals-rest`, done when the guard
    `untangle/limits-literals-guard` builds finds none there, so `-rest` lands after `-guard`;
  - the validators' literal `max` defaults are removed (`contract/src/checks.ts` `text`) or
    named (`contract/src/apps.ts` `text`, `APP_TEXT_MAX`);
  - an inbound HMAC profile's and proof secret's widths are named
    (`contract/src/inbound-proof.ts`, `INBOUND_SECRET_LEAST`), and an event's id, identity,
    challenge and time hold none; a route token's width (`doors/src/inbound.ts` `TOKEN`) is
    owed.

  The rest is owed anew there, to `untangle/limits-literals-frozen`,
  `untangle/limits-literals-rest`, `untangle/model-pattern-match` and
  `untangle/limits-literals-guard`.
- [x] `untangle/inbound-agent-width`: an inbound binding's agent held to an agent id's one
  definition (`contract/src/text.ts` `AGENT_ID`) alone, by a rebuild of the exported
  `inbound_bindings` table whose column CHECK names no width of its own
  (`owner/guards/frozen-bounds.test.ts`, `owner/test/admit.test.ts`, `owner/src/inbound.ts`);
  `INBOUND_AGENT_MAX` and its row gone. Done (`inbound-agent-width.md`): migration 53 makes the
  table again with `agent TEXT NOT NULL`, no CHECK on it.
- [x] ~~`untangle/fallbacks-vendor-limit`: a call's and a start's fallbacks held to the vendor's
  own list limit (its record's `Fallbacks.most`) at the gateway (`gateway/src/forward.ts`,
  `contract/src/gateway.ts:129`), the owner's reserve (`owner/src/egress.ts`) and the sandbox
  (`contract/src/sandbox.ts`); a record's `fallbacks.most` (`sources/src/check.ts:2123`) a
  whole number of 1 or more, bounded only by the vendor's documented limit its own `said`,
  `cite` and `read` record (a vendor limit), so a vendor documenting 10 is recorded at 10;
  the comments that state the ceiling rewritten (`sandbox/runner/core/engine.ts:202`,
  `sources/src/schema.ts:708`); `RUN_FALLBACKS`, its comment's reasons and its row gone.~~
  Done by `untangle/fallbacks-vendor-limit` (`fallbacks-vendor-limit.md`), but for the start:
  a call's fallbacks are held to its vendor's `most` (`sources/src/catalog.ts` `fallbacksMost`)
  at the gateway and the reserve, and the reservation's held list (`contract/src/gateway.ts`)
  and a start's (`contract/src/sandbox.ts`) hold no count, the first held to the call's own
  list, the second since a runner older than the owner's records would refuse a list its
  vendor now takes; nothing of it is owed.
- [x] `untangle/hook-timeout-setting`: a hook's `timeout_s` off by default (`sandbox/runner/core/
  engine.ts` `runHooks`, `core/hooks.ts`), the dispatcher stopping its hooks when its engine
  ends it, after research on how each engine ends a hook past its own timeout;
  `HOOK_TIMEOUT_S` and its row gone. Done there (`hook-timeout-setting.md`): each dispatch's
  watcher stops the hooks' groups once the dispatcher is gone, by any signal, and each
  dispatcher stops its hooks at its run's end, wherever its engine put it, and before its
  engine's cut of it (each record's `cut_s`), so a hook with none holds on every engine.
- [x] ~~`untangle/pairing-life`: a pairing's life its row's, no fixed one (the founder's answer of
  2026-12-19; research section 11 and its review-6069m addendum): the `pair` token minted with
  no expiry of its own and refused once its row is gone (`contract/src/routing-mac.ts`,
  `doors/src/binder.ts` `pairCode`); `device_pairings` rebuilt without `expires_at`
  (`owner/src/schema.ts`, `owner/src/devices.ts`); every pairing names a key its device holds
  and its claim proves it, as the helper's does (the keychain's app making its own Ed25519
  pair, `desktop/app/store.ts`, `owner/src/devices.ts` `devicePairClaim`); the owner's list
  shows every unclaimed pairing, pending and approved, and the owner can withdraw any
  (`owner/src/devices.ts` `pairings`, `answer`; the app's devices page); the app records the
  pairing it asked for and cancels it at the doors when it next starts or asks another
  (`desktop/app/pairing.ts`, a door beside the token door); past `MAX_PAIRINGS` the oldest
  unclaimed pairing gives way, never refused; the pair answer has no `expires_in`, and its
  readers go with it (`contract/src/device.ts` `devicePoll`, `doors/src/device.ts`,
  `desktop/app/store.ts:68-73` and `:599-602`, `desktop/app/pairing.ts:74`,
  `desktop/helper/helper.ts`); the poll's interval itself held at `LINK_PING_S` on both sides,
  so the client's never sits below the server's: the row's `interval` after `slow_down`
  (`owner/src/devices.ts:283-285`) and `devicePoll`'s after `slow_down` (`contract/src/
  device.ts:111`) and after a poll that throws (`:107`), a technical ceiling with its row (a
  linked device pings at that cadence; RFC 8628 §3.5 sets none; review 6069n), and
  `desktop-pairing.md:72` saying the poll ends only by an answer or the owner's cancel; the
  lines resting on `PAIR_S` rewritten: the `MAX_PAIRINGS` audit row ("a pairing refused past
  either"), `contract/src/limits.ts:174-175` ("each gone at its `PAIR_S`", "refused until one
  ends") and `owner/src/schema.ts:2986` ("gone in `PAIR_S`"); `PAIR_S` and its row gone.~~
  Built by `untangle/pairing-life` (`pairing-life.md`): all of it, `LEASE_LIVED` renamed
  `ROW_LIVED` for the code it now also covers; the keychain's app makes its pairing's key in
  `desktop/app/pairing.ts`, held in memory only, since the key serves the one claim and a
  pairing a quit cuts short is cancelled, not resumed; the withdrawal is the owner's
  `devices/answer` refusing an approved pairing; the cancel door is `DEVICE_CANCEL_PATH`;
  `LINK_PING_S` moved from the no-cap table to a technical-ceiling row.
- [x] The commitments table's `limits` row (#6065, merged during this PR's CI) cites
  `platform/ci/guards/limits.test.ts` "ties every number in Worker and runner source to
  limits-audit.md, as a cap or no cap" for what it holds, and stays `owed` on the five lines
  above and on `uncalled-doors.md`'s (`untangle/uncalled-doors-drop`, `MAX_FORGET`; review
  6318768337); `tasks.md` Step 5 item 11 points at this Owed for them.
