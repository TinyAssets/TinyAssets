# limits-literals-owner as built (2026-12-20)

`untangle/limits-literals-owner`, the owner's line of `limits-literals.md` (split by #6163,
`untangle/limits-literals-split`): name, or remove where no fact forces it, every literal cap
the limits guard's net (`ci/guards/limits.test.ts` `literalCaps`) finds in the owner's
twenty-one files. Read at main 33580e163 (#6153): 63 findings in those files. Merged with
main at e14c5902f (#6163, #6169 and #6171 on it, 2026-12-27), then at bf93ea0f4 (#6168,
landed ahead of #6166), then at 7a1299423 (#6166 and #6203): no finding left, and no branch
owes literals (`LITERALS` empty; Landing order, below). Then at 7e9cec008 (#6204), whose
room figures it restates at its worst case.

## Research (Fact 14)

Each finding, what bounds it, and the decision. "Frozen" is a width the owner's frozen SQL
spells (`owner/src/schema.ts`, read at 33580e163); "costed" is a width the owner-bound guard
(`owner/guards/owner-bound.test.ts`) costs a table at, its 10 GB share.

- **`actions.ts` `TOOL`, 256**: the tool name a run's CLI hands its hook, kept as a held
  call's card's `door`, so a share of the card's frozen 64 KiB (`ACTION_CARD_BYTES`, the
  schema's `length(CAST(card AS BLOB)) <= 65536`), which the owner-bound guard costs whole.
  The rest's research (#6171, `limits-literals-rest-2.md`): an MCP tool's name SHOULD be 1
  to 128 characters; no engine bounds a server's name alone, each joining it and a prefix
  into the name its hook hands (`mcp__<server>__<tool>`); the model API's 64 bounds that
  joined name for Claude's engines only. Kept, so not removed: a width with its row, a
  technical ceiling, `TOOL_NAME_CHARS` (256), room for a 128-character tool and its server's
  name joined, and a card at it beside its shown request (8,000 code points) fits its 64 KiB.
- **`archive.ts`, 200**: the archive's last error, cut to `ledger_usage.archive_error`'s
  frozen `length(archive_error) <= 200`. A frozen bound: `ARCHIVE_ERROR_CHARS`.
- **`backup.ts` 10, 4, 6, 8; `money.ts` 10, 7; `sandbox-time.ts` 10**: a date's parts, cut
  from an ISO time; and three copies of one function (a UTC day as `YYYY-MM-DD` or
  `YYYYMMDD`, from seconds or milliseconds). One helper in `clock.ts`, written with no figure
  (the ISO time's date part; the month its first two parts; a day read back by a pattern of
  exact quantifiers, which the net reads as a shape).
- **`collections.ts`, 32**: a history op. Its bytes are in the history's charge
  (`collection_history_added`, `length(CAST(NEW.op AS BLOB))`), which `maxHistoryCharge`
  bounds, so the 10 GB forces no width of its own. It is a name the caller gives, beside a
  collection's, a row's and a writer's, which one answer must hold beside a body: it takes
  `NAME_CHARS` (256), as the line asks. The op is kept (`collection_history.op`, a column of no
  width), but the owner-bound guard costs the history as one term, `maxHistoryCharge`, which
  the triggers charge by each entry's bytes, its op's among them: a wider op is more charge,
  pruned oldest first, never more bytes than that term, so the worst case and the frozen
  bounds do not move, and no later PR in the order has a term to reconcile for it. The 32 was
  no recorded bound (no audit row, no column's width): a literal the net found.
- **`connections.ts` `PROVIDER`, 63 (`{0,63}`, 64 in all)**: a connection's provider,
  `connections.provider`'s frozen `length(provider) BETWEEN 1 AND 64`. A frozen bound:
  `PROVIDER_CHARS`, out of `SHARED`'s 64s.
- **`cron.ts` `ITEM`, `{1,2}` three times**: a field's digits. Each value, range end and step
  is then held to its field's `low` and `high` (`field`), and the expression to
  `CRON_MAX_CHARS`, so the digits' width refuses only a value written with leading zeros
  (`005`), which crontab reads as 5 (POSIX `crontab`: fields are unsigned integers). No fact:
  removed.
- **`erase.ts`, 2**: the erasure's recorded step, "every run ended", compared as a number.
  Written as what it means: `everyRunEnded`, the step read by its row.
- **`export.ts`, 128**: an export cursor's characters, before it is decoded and checked
  whole (its version, a 16-hex generation, a safe index). Inside the door's body bound, and
  checked whole after: no fact; removed.
- **`export.ts`, 2**: an export's chunks a call, `BATCH_BYTES` in whole chunks, the files
  plane's one call: `GET_READS`, which this door now reads. It moves from
  `contract/src/files.ts` to `contract/src/limits.ts`, beside the `BATCH_BYTES` and
  `CHUNK_BYTES` it is derived from: a bound more than one Worker holds a request to (the
  files Worker refuses past it, the owner's object asks no more a call, this door takes no
  more), the limits module's own kind. The doors' table spells it, and the postmaster
  reaches that table but never the files plane (`postmaster/guards/rules.ts` `IMPORTS`,
  `isolation.test.ts`): read from `files.ts`, as `import * as FILES`, it named the files
  binding and drew `files.ts` into the postmaster's closure, which CI's postmaster
  isolation found at 39d310314. #6169's sync module and main's owner files test imported it
  from `files.ts`; at the merge of main e14c5902f both read it from `limits.ts`. #6169
  removed the copy in `owner/src/files.ts` (`BATCH_CHUNKS`). The
  door's shape refusal in `contract/doors.json`
  said the same count in words ("one or two"), a copy no guard ties: it now spells it by
  name, `1 to {GET_READS} sha256s`, as a tool's description spells a bound
  (`contract/src/doors.ts` `spelled`, now on a row's refusal too), so both refusals tell a
  caller the count from its one constant. The sandbox's slice (#6169) read `GET_READS` in
  its sync module and the owner's chunk read door, rather than adding a `BATCH_CHUNKS` to the
  contract, dropped its Not caps entry, and corrected the frozen log's account in
  `limits-literals.md` (its lines on the files plane's count), which now cites `GET_READS` at
  `contract/src/limits.ts`: no `BATCH_CHUNKS` is left.
- **`file-search.ts`, 2; `pages.ts`, 4, 2, 2; `files.ts`, 8 (`room < 8`)**: JSON's own sizes:
  an empty string's quotes, `null`'s four letters, the widest one character a JSON string
  holds (`"\u0000"`, eight bytes); `room - meta + 2 < 2` is `room < meta`. Written with no
  figure.
- **`files.ts`, 5462**: a list cursor, a path as base64url: `MAX_PATH_BYTES` (4096) in base64's
  four characters for each three bytes, with no padding (ceil(4n/3)). Derived:
  `PATH_CURSOR_CHARS`.
- **`files.ts`, 3 (twice) and the 4 beside them; 12; the frontmatter's 1024, 4096, 256, 256
  and 16**: how much a receipt or a cut answer shows (three agents, a client id's head, a
  frontmatter's fields when they do not fit one answer). Shown: `AGENTS_SHOWN`,
  `CLIENT_SHOWN`, `FRONT_SHOWN`; the agents read are `AGENTS_SHOWN + 1`, so "and others" is
  known, a copy no longer. #6185 (`limits-guard-values.md`, landed first) widened the net
  to find four of this file's figures that the net before it missed (`agentsAt`'s 4,
  `index < 16` and two `room < 8`): each is named or written with no figure here, and its
  net finds none in this file on this tree (M15; and the merge of main fbd5958b4, where the
  owner's open line names only `sandbox-time.ts`, passes its guard).
- **`files.ts`, 16**: a client's readable set's digest, `sandbox_leases.readable`'s frozen
  `length(readable) = 16`: an id's length, which `SHARED` keeps as a shape its grammar holds.
  Layout: `READABLE_HEX`.
- **`grants.ts`, 512**: a scope's every field. A scope's capability is one of
  `RUN_CAPABILITIES`, and the scopes' JSON is counted in bytes (`maxScopesBytes`, frozen
  `SCOPES_JSON_MAX`), "not as so many scopes of so many characters each" (the schema's own
  comment); the owner-bound guard reads the 512 only to assert it. The agent is one of the
  owner's agents: `agentId` (`AGENT_ID_CHARS`), as the line asks. The 512 goes, and the
  placement test that fills the scopes' bytes holds each agent under an agent id's width.
- **`grants.ts`, 80**: an outside client's name, which a key's mint gives it as the key's name
  (`keys.ts` `keyMint`): `KEY_NAME_MAX`, frozen (`owner_keys.name`), a twin no longer.
- **`ledger.ts`, 32 (`pairRoom`); `runs.ts`, 32 (`mailConversation`)**: a minted id's hex, a
  digest's prefix. A mail's conversation is a conversation id, `cv_` and the hex
  `CONVERSATION_ID_CHARS` leaves; a pair's room is `rm_` and as many (layout `ROOM_HEX`).
- **`ledger.ts` `REASON`, 32**: a doorbell's outcome's reason, which only the object's own
  sender writes (`wakes.ts`: `not_sent`, `answer_lost`, `recovered`). No fact; removed.
- **`ledger.ts`, 80 twice**: an agent's display name (`displayName`), costed at it
  (`outside_agents`, which the guard spelled as its own 80): `DISPLAY_NAME_CHARS`. The
  `slice(0, 80)` after the check is dead (dropping characters only shortens): removed.
- **`ledger.ts`, 512 (`source_ref`)**: a twin of the contract's binding's MCP client ref
  (512), which the rest's slice names `CLIENT_REF_CHARS` in the contract's limits module
  (#6171, a technical ceiling: room for a client id metadata document's URL). It reads that
  name since the merge of main e14c5902f, with no constant of its own. The owner-bound guard
  costs the kept ref at that width since #6168 (`4 * F.CLIENT_REF_CHARS`).
- **`ledger.ts`, 100 and 599**: an HTTP status's range (RFC 9110 §15: three digits, 1xx to
  5xx), a twin of `owner/src/egress.ts`' and the frozen SQL's `BETWEEN 100 AND 599`:
  `HTTP_STATUS_LEAST`, `HTTP_STATUS_MOST` in `contract/src/refusal.ts`, protocol. The rest's
  slice (#6171) names an HTTP error's range in the sources' check module from the same
  section (400 to 599): since the merge of main e14c5902f, that module reads
  `HTTP_STATUS_MOST` and names only its 400 (`HTTP_ERROR_LEAST`), so 599 has one name.
- **`ledger.ts`, 200**: the reason the owner gives an agent's disabling, kept in
  `outside_agents.disabled_reason` (no CHECK): costed, so a width: `DISABLE_REASON_CHARS`.
  The guard costed it at 64 bytes, below the 800 a 200-point reason takes: at its width
  since #6168 (`4 * REASON_CHARS`, read from source text), and by name here.
- **`ledger.ts`, 128 four times**: a room id (twice), a client message id and a parent id.
  A room id and a parent are looked up, never kept as given: a mail keeps the room its
  lookup found (`rooms.room_id`, frozen 1 to 45 characters) and a parent that is a message
  (`msg_` and 32 hex, `MESSAGE_ID_CHARS`), else the post is refused. No fact forces their
  128: removed, and the guard costs each at what is kept. A client message id is kept and
  unique per sender: costed, a retry key's width, `RETRY_KEY_CHARS`. A room or parent that is
  no string, or empty, is refused as what it is ("an id, a string of at least a character").
  The doors' wire recorder's `room_post fill2` (every string 5,000 characters) so answers the
  room's lookup (403, "room is not an enabled agent's dm"; over MCP, the connection's agent
  first) where it answered the width (400): no width is left to probe, and a room no lookup
  finds is refused as it is (`ledger.test.ts`, a 129-character room).
- **`policy.ts`, 128**: a proposal's `request_id`, the caller's own retry key, kept as the
  proposals' key and costed: the same `RETRY_KEY_CHARS` (`contract/src/text.ts`), so both
  retry keys are one width, and the guard reads it by name.
- **`runs.ts` `SEND_ID`, 128**: a submit's `client_send_id`, hashed with its caller into the
  run's retry key (`requestKey`) and never kept as given. No fact; removed.
- **`ordered.ts`, 8, 16, 24 (eight findings)**: a 64-bit word's eight bytes: a Feistel half,
  a nonce, a place, an incarnation and a cursor's tag; a placed pair two words, a cursor's
  body three. Layout: `WORD_BYTES`, `PLACED_BYTES`, `BODY_BYTES`.
- **`sandbox-time.ts`, 8**: an execution's digest, `sandbox_billed.digest` and
  `sandbox_live.digest`'s frozen `length(digest) = 8`: a digest's prefix. Layout:
  `EXECUTION_DIGEST_BYTES`.
- **`sandbox-time.ts` `AUTHORITY`, 64**: a span's authority, a twin of the contract's
  `AUTHORITY` (`owner` or a client's id, `SHA256_HEX` hex), which a lease's authority is and
  `sandbox_spans.authority`'s width holds: that one pattern.
- **`sandbox-time.ts` `billedEvent`, 128 for three ids**: an E2B event's id and execution id
  are kept by no column (the execution only as its digest), so no fact forces their width:
  removed. Its sandbox id is kept (`sandbox_live.sandbox_id`, frozen 128): it reads the
  frozen bound the doors' slice made for an E2B sandbox's id, `SANDBOX_ID_CHARS` in the
  contract's limits module (#6166, merged at 7a1299423). The authority
  was its own pattern (`[A-Za-z0-9._:-]{1,64}`), wider than what the sandbox Worker holds a
  lease's authority to (`sandbox/src/control.ts`, the contract's): now that one.
- **`sandbox.ts`, 31**: a value shown in a log only in a contract code's shape: shown,
  `CODE_SHOWN_CHARS` (32), which the pattern `CODE_SHOWN` reads.
- **`sessions.ts`, 32 and 512**: a session cookie's width. The object mints it (32 random
  bytes, base64url) and reads it only by its hash's row: any other value finds no row and is
  refused alike. No fact; removed. The doors' slice removed the same width on the cookie it
  forwards, in its session module (#6166).
- **`wakes.ts`, 15**: a `Retry-After` in seconds, `delay-seconds = 1*DIGIT` (RFC 9110
  §10.2.3), no width; a value too large for a number is not finite and read as none. No fact;
  removed.

## Untangle check

- Found: 63 literal caps in the owner's twenty-one files at 33580e163 (the guard's net). Three
  copies of one UTC-day function (`backup.ts`, `money.ts`, `sandbox-time.ts`); a copy of the
  files plane's `GET_READS` (`files.ts` `BATCH_CHUNKS`, #6169's to remove) and of the
  contract's `AUTHORITY` (`sandbox-time.ts`); twins of frozen SQL widths spelled as figures
  (`archive.ts`, `connections.ts`, `files.ts`, `sandbox-time.ts`) and of `KEY_NAME_MAX`
  (`grants.ts`); an HTTP status's range three times (`ledger.ts`, `egress.ts`, the frozen
  SQL); widths on values only looked up or hashed (a room, a parent, a send id, a cookie, a
  cursor, a Retry-After, a history op's 32, cron digits, an outcome's reason, an E2B event's
  and execution's id); a dead cut (`displayName`); the owner-bound guard reading widths from
  source text and spelling a display name's and a disabling reason's widths (the reason at
  64, below its 200).
- Fixed: each named, written with no figure, or removed as Research says; one helper for the
  UTC day (`clock.ts`); the copies gone (`BATCH_CHUNKS` by #6169); `ledger.ts`' source ref
  reads #6171's `CLIENT_REF_CHARS`, and 599 has one name; the guard reads every width by name
  and costs a room and a parent at what is kept. The audit's names row, two frozen rows and
  Not caps changed with them; the worst case is restated with main's (4,643,253,916 bytes,
  46.43%).
- Found and fixed at #6168's merge: its guard costed `ledger_usage` as a bare row, one per
  agent, though the table holds one row (`only = 1`) whose `archive_error` this slice makes a
  frozen bound; it is now that one row, each column named, the error at
  `4 * F.ARCHIVE_ERROR_CHARS`, and the provider at `F.PROVIDER_CHARS`, as #6168's guard asks
  of every frozen bound's table.
- Found and fixed at #6166's merge: `sandbox-time.ts`' sandbox id, the line's last cap, reads
  #6166's `SANDBOX_ID_CHARS`; #6166's `dayParts` had its own copy of the UTC day (`dayOf`),
  a fourth: it now reads `clock.ts`' `utcDay`. The remaining owed line is ticked and
  `LITERALS` is empty, so the guard's tests that took its first branch name a branch of their
  own, and `problems` takes the branches that owe literals as `unnamedCaps` does.
- The diff adds no hidden link, needless link, surplus or special case: each width it adds is
  a constant its guard ties or the audit lists, each in one place. `DISPLAY_NAME_CHARS` and
  `DISABLE_REASON_CHARS` are exported for the owner-bound guard's own read of them, as
  `LEDGER_LIMITS` is.

## Recorders

Each recorder diff is intended, named in the PR body's `Recorders-Differ:` line:

- **wire**: `room_post fill2` (app and MCP), the room's lookup where its width was;
  `collection_write fill1` (app and MCP), "history_op is a name of at most 256 characters"
  where 32 was.
- **rpc, rv**: `exportChunks`' shape refusal, "1 to 2 sha256s" (spelled from `GET_READS`)
  where "one or two sha256s" was; a room or parent id that is no string, its new words.

## Mutations

Each behaviour change applied back alone on the built tree, its tests run, the file restored
by `git checkout`: M1 to M3 and M5 to M9 at ef876f9fd; M4 (at both lookups), M10 and M11 at
72f494f38, and M10 again at 615bee171 against its 129-character test; M12 at 6ce15ec5c; M13
at 615bee171; M14 at 8b05c4ca6; M15 on the merge of main e14c5902f, with #6185's
`ci/guards/limits.test.ts` (at its head) put in alone, this branch out of its `LITERALS` so
the owed line excuses nothing, both files restored after; M16 on the merge of main
bf93ea0f4, the guard as #6168 left it; M17 to M20 on the merge of main 7a1299423; M21 at
4b3a3c4b8 (review 6173x).

| # | Mutation (the old line back) | Test that failed |
|---|---|---|
| M1 | `cron.ts` `ITEM`'s `{1,2}` digits | `cron.test.ts` "holds the bounds as named" (`005 007 * * */0002`) |
| M2 | `collections.ts` a history op's `> 32` | `collections.test.ts` "names a change by a name as wide as the contract's names" |
| M3 | `grants.ts` a scope's fields `codePoints(v) > 512`, no agent id | `grants.test.ts` "changes only in the owner's session" (an agent `two words`) |
| M4 | `ledger.ts` `printable(roomId, 128)`, at both lookups | `ledger.test.ts` "keeps dm room and parent rules" (a 129-character room) |
| M5 | `ledger.ts` `printable(parentId, 128)` | `ledger.test.ts` "keeps dm room and parent rules" (a 129-character parent) |
| M6 | `ledger.ts` `REASON`'s `{1,32}` | `doorbell.test.ts` "reads a Retry-After of zero" (a 39-letter reason) |
| M7 | `runs.ts` `SEND_ID`'s `{1,128}` | `runs.test.ts` "is the same run when its request is retried" (a 200-character id) |
| M8 | `wakes.ts` `\d{1,15}` | `doorbell.test.ts` "reads a Retry-After of zero" (`0000000000000030`) |
| M9 | `export.ts` `text.length <= 128` | `export.test.ts` "resumes from every cursor" (a cursor spelled at length) |
| M10 | `sandbox-time.ts` `billedEvent`'s `{1,128}` on an event's and an execution's id | `sandbox-time.test.ts` "holds an event's and an execution's id to a shape only" (129 characters each) |
| M11 | `sandbox-time.ts` its own `AUTHORITY`, `[A-Za-z0-9._:-]{1,64}` | `sandbox-time.test.ts` "refuses a log out of shape, loudly" (`client:1`) |
| M12 | `doors.json` `exportChunks`' refusal with no count ("its sha256s") | `export.test.ts` "lives under the garbage grace" (the count in both refusals) |
| M13 | `sandbox-time.ts` `billedEvent`'s sandbox id with no width | `sandbox-time.test.ts` "… and a sandbox's id to its column's width" (129 characters refused) |
| M14 | `contract/src/doors.ts` as at 39d310314, spelling from `files.ts` too (`import * as FILES`) | postmaster `guards/isolation.test.ts` "finds nothing over the whole import closure" (`doors.ts:71` and `:496` name `FILES`) |
| M15 | `files.ts` `agentsAt(…, 4)`, `index < 16` and `room < 8` (three lines), main's figures | #6185's `limits.test.ts` "finds no literal cap in Worker and runner source…": five findings in `files.ts`; with this branch's names, none |
| M16 | `owner-bound.test.ts` as #6168's merge left it: `connections`' provider at `64`, `ledger_usage` a bare row an agent | `owner-bound.test.ts` "reads each width a frozen bound names from that bound…" (`ARCHIVE_ERROR_CHARS: ledger_usage`, `PROVIDER_CHARS: connections`) and "names every column of a table a frozen bound is spelled in…" (`ledger_usage names no columns`) |
| M17 | `billedEvent`'s sandbox id one wider (`SANDBOX_ID_CHARS + 1`) | `sandbox-time.test.ts` "holds an event's and an execution's id to a shape only, … a sandbox's id to its column's width" |
| M18 | `billedEvent`'s event id held to 128 again | the same test (its 129-character event id) |
| M19 | `dayParts` keying a part by the ms before it (`utcDay(at - 1)`) | `sandbox-time.test.ts` "keeps a day's sums exact to the safe integers' end, …" |
| M20 | this branch back in `LITERALS` (`limits.test.ts`), its line ticked | `limits.test.ts` "finds no literal cap in Worker and runner source…": "LITERALS names untangle/limits-literals-owner, which no unticked owed line owes: take it out" |
| M21 | `owers` as a plain join, so the advice with `LITERALS` empty ends in nothing | `limits.test.ts` "passes a literal cap only in a file an unticked owed line of a literal-owing branch names, …" and "holds every row to a number it ties, …", each given an empty list |

M4 at the post's lookup alone failed nothing: the door finds the recipient first
(`recipient`, the same room looked up), so both lookups are the one change. The rest change
no answer: names for the same figures (the merge's `CLIENT_REF_CHARS` and `HTTP_STATUS_MOST`
too), shapes written with no figure, the dead cut
(`displayName` cuts nothing a checked name holds), the cookie's width (a cookie of any width
that is not one the object minted finds no row and is refused alike) and `everyRunEnded`
(the erasure tests cover it unchanged).

## The image

At 8b05c4ca6, `GET_READS` in `contract/src/limits.ts` moved the engines' install bundle,
which then carried `limits.ts` whole, so `sandbox/guards/template.test.ts` `RECIPE` moved
(`ee919074…`) and a build and pin were owed. Since #6167 (on main) the install takes only
what it reads of the contract, and it reads no `GET_READS`: on the merge of main e14c5902f
the template guard passes at main's `RECIPE` (`6252a614…`), the runner's sync reading
`GET_READS` from `limits.ts` included, so this slice moves no image and owes no build or pin.

## Landing order: this slice lands last

The six limits PRs land in one order, each merging main and reconciling with those before it
(the coordinator, review 6173): #6163 (the split), #6169 (sandbox), #6171 (rest), #6166
(doors), #6168 (owner-bound widths), then this; #6168 landed before #6166. This slice owes
nothing to another: what it waits on, it does as each lands, merging main (never rebasing).
All five are on main: the merge of main e14c5902f did the first three's part, bf93ea0f4's
#6168's, and 7a1299423's #6166's:

- **#6163** (done): the owner's line in `limits-literals.md` closed in part, its one cap
  left (`sandbox-time.ts`' sandbox id) owed on a new line of this branch, which stays in the
  guard's `LITERALS` while that line is open.
- **#6169** (done): no `BATCH_CHUNKS` anywhere; `limits-literals.md`'s account of the files
  plane's count cites `GET_READS` at `contract/src/limits.ts`; the runner's sync module and
  the owner's files test read it there.
- **#6171** (done): `ledger.ts`' `source_ref` reads `CLIENT_REF_CHARS`; the sources' check
  module reads `HTTP_STATUS_MOST`, naming only its 400; the frozen-bounds guard's `SHARED`
  and places recounted with both (64: 314, 200: 2, 256: 3, 4096: 364; 917 places, main's
  915 and this slice's 2), and the worst case restated.
- **#6166** (done, merged at 7a1299423): it ticked the owner's old line, owed all twenty-one
  files again on a new one and left `LITERALS` holding only this branch. The merge keeps this
  branch's closed-in-part line and closes #6166's re-owed one, whose other twenty files hold
  no cap, as `- [x] ~~<its text>~~ <what was done>` (an open line from main is closed, never
  deleted: `review_checks.py` `owed_problems`); `billedEvent` reads `SANDBOX_ID_CHARS` for
  the sandbox id, the one id a frozen column holds, the other two widths already gone here;
  its remaining line, and #6166's line to this branch, are ticked and `LITERALS` is empty,
  the guard's tests that took `LITERALS[0]` naming a branch of their own (M20).
  `docs/commitments.md`'s `limits` row owes nothing: `proven-by-test-only`. The frozen bounds
  are counted again with its `SPELLED` place (128: 2; 918 places, main's 916 and this slice's
  2); the worst case does not move (its `sandbox_live` term reads `F.SANDBOX_ID_CHARS`, still
  128). `#exactDays` is kept; its `dayParts` keys a part by `clock.ts`' `utcDay`, #6166's
  `dayOf` gone (M19). #6203 (`untangle/limits-guard-wording`), on main before it, changes
  comments and its own log only, and merged clean.
- **#6204** (`untangle/owner-bound-wording`, outside this order; done, merged at 7e9cec008):
  it restated the audit's room figures at main's worst case (355.9 MB under half). This
  branch's worst case is 0.8 MB lower (`ledger_usage` as its one row), so it lands second
  and restates them from the owner-bound guard's print at its head: 356.7 MB under half,
  STARTER's and BRAIN's quarters (332.6 MB) and 24.2 MB in the `maxMessages` row, and the
  shares held hot 2,921.8, the recovery copy 394.2, the rest 1,327.3 and the margin 356.7 MB,
  together the 5,000 MB.
- **#6168** (done, landed ahead of #6166; merged at bf93ea0f4): its guard rebuilt the
  ledger's terms as `record({...})` and read widths from source text (`inline`) that this
  slice removes or names. On its records: a room at `ROOM_ID` and a parent at
  `F.MESSAGE_ID_CHARS` (what is kept), a client message id and a proposal id at
  `RETRY_KEY_CHARS`, a disabling reason at `4 * DISABLE_REASON_CHARS`, a display name at
  `4 * DISPLAY_NAME_CHARS` and a client's name at `F.KEY_NAME_MAX`, each by name; this
  slice's two frozen bounds read by their tables (`connections`' provider, `ledger_usage`
  as its one row, above); the worst case restated (4,643,253,916 bytes, 46.43%). The room
  and parent narrow `ledger_messages`' record (1,326 bytes against about 2,269), but the sum
  does not move: a rowid table keeps up to `TABLE_KEPT` (4,061) bytes in place
  (`owner/src/manifest.ts`), so `recordLayout` gives neither width an overflow page, and
  `termBytes` (`owner/guards/owner-bound.test.ts`) caps a row's in-place share at worst
  fill at one whole page, which both reach (half a page and a whole one in place, each over
  the page at worst fill). Only `ledger_usage` moves the sum.
- **#6185** (`untangle/limits-guard-values`, outside this order; done, merged at
  fbd5958b4): its net found four figures in `owner/src/files.ts` that this slice already
  names (M15). This slice lands second of the two: with its net, the guard's "finds no
  literal cap" passes on the merged tree, the owner's open line naming only `sandbox-time.ts`.

## Sources

- RFC 9110 §15 (status codes: three digits, 1xx to 5xx) and §10.2.3 (`Retry-After`:
  `delay-seconds = 1*DIGIT`), read 2026-12-20.
- POSIX `crontab` (each field an unsigned decimal integer, ranges and lists), read 2026-12-20.
- Figures tied to commits: 63 findings at 33580e163; the worst case at ef876f9fd, and
  again on the merges of main e14c5902f, bf93ea0f4, 7a1299423 and 7e9cec008;
  `SANDBOX_ID_CHARS` at #6166's 7a1299423; the owed line at #6163's 0455a175b.
