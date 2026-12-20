# limits-literals-owner as built (2026-12-20)

`untangle/limits-literals-owner`, the owner's line of `limits-literals.md` (split by #6163,
`untangle/limits-literals-split`): name, or remove where no fact forces it, every literal cap
the limits guard's net (`ci/guards/limits.test.ts` `literalCaps`) finds in the owner's
twenty-one files. Read at main 33580e163 (#6153): 63 findings in those files.

## Research (Fact 14)

Each finding, what bounds it, and the decision. "Frozen" is a width the owner's frozen SQL
spells (`owner/src/schema.ts`, read at 33580e163); "costed" is a width the owner-bound guard
(`owner/guards/owner-bound.test.ts`) costs a table at, its 10 GB share.

- **`actions.ts` `TOOL`, 256**: the tool name a run's CLI hands its hook, kept as a held
  call's card's `door`. A CLI names an MCP tool from its server's and its tool's names, the
  two widths the contract's tool matcher spells (in the acts module, owed to the rest's
  line with the MCP specification's tool names and each engine's bound on a server's). One
  research decides both: owed there (below), not settled here with a guess of its own.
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
  `NAME_CHARS` (256), as the line asks.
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
  plane's one call: `GET_READS` (`contract/src/files.ts`), which `owner/src/files.ts`
  `BATCH_CHUNKS` copies; the copy goes. The door's shape refusal in `contract/doors.json`
  said the same count in words ("one or two"): it now names the fields alone.
- **`file-search.ts`, 2; `pages.ts`, 4, 2, 2; `files.ts`, 8 (`room < 8`)**: JSON's own sizes:
  an empty string's quotes, `null`'s four letters, the widest one character a JSON string
  holds (`"\u0000"`, eight bytes); `room - meta + 2 < 2` is `room < meta`. Written with no
  figure.
- **`files.ts`, 5462**: a list cursor, a path as base64url: `MAX_PATH_BYTES` (4096) in base64's
  four characters for each three bytes begun. Derived: `PATH_CURSOR_CHARS`.
- **`files.ts`, 3 (twice) and the 4 beside them; 12; the frontmatter's 1024, 4096, 256, 256
  and 16**: how much a receipt or a cut answer shows (three agents, a client id's head, a
  frontmatter's fields when they do not fit one answer). Shown: `AGENTS_SHOWN`,
  `CLIENT_SHOWN`, `FRONT_SHOWN`; the agents read are `AGENTS_SHOWN + 1`, so "and others" is
  known, a copy no longer.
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
  (512), which the rest's line names with what bounds an OAuth provider's client ids. It
  takes that name: owed below, as the E2B id is.
- **`ledger.ts`, 100 and 599**: an HTTP status's range (RFC 9110 §15: three digits, 1xx to
  5xx), a twin of `owner/src/egress.ts`' and the frozen SQL's `BETWEEN 100 AND 599`:
  `HTTP_STATUS_LEAST`, `HTTP_STATUS_MOST` in `contract/src/refusal.ts`, protocol.
- **`ledger.ts`, 200**: the reason the owner gives an agent's disabling, kept in
  `outside_agents.disabled_reason` (no CHECK): costed, so a width: `DISABLE_REASON_CHARS`.
  The guard costed it at 64 bytes, below the 800 a 200-point reason takes: now at its width.
- **`ledger.ts`, 128 four times**: a room id (twice), a client message id and a parent id.
  A room id and a parent are looked up, never kept as given: a mail keeps the room its
  lookup found (`rooms.room_id`, frozen 1 to 45 characters) and a parent that is a message
  (`msg_` and 32 hex, `MESSAGE_ID_CHARS`), else the post is refused. No fact forces their
  128: removed, and the guard costs each at what is kept. A client message id is kept and
  unique per sender: costed, a retry key's width, `RETRY_KEY_CHARS`.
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
  removed. Its sandbox id is kept (`sandbox_live.sandbox_id`, frozen 128): it takes the frozen
  bound the doors' slice makes for its E2B `ID`, `SANDBOX_ID_CHARS` in the contract's limits
  module (draft #6166 at 21f3a51a3, not on main), owed below until that lands. The authority
  was its own pattern (`[A-Za-z0-9._:-]{1,64}`), wider than what the sandbox Worker holds a
  lease's authority to (`sandbox/src/control.ts`, the contract's): now that one.
- **`sandbox.ts`, 31**: a value shown in a log only in a contract code's shape: shown,
  `CODE_SHOWN` (32).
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
  files plane's `GET_READS` (`files.ts` `BATCH_CHUNKS`) and of the contract's `AUTHORITY`
  (`sandbox-time.ts`); twins of frozen SQL widths spelled as figures (`archive.ts`,
  `connections.ts`, `files.ts`, `sandbox-time.ts`) and of `KEY_NAME_MAX` (`grants.ts`); an
  HTTP status's range three times (`ledger.ts`, `egress.ts`, the frozen SQL); widths on values
  only looked up or hashed (a room, a parent, a send id, a cookie, a cursor, a Retry-After, a
  history op's 32, cron digits, an outcome's reason, an E2B event's and execution's id); a dead
  cut (`displayName`); the owner-bound guard reading widths from source text and spelling a
  display name's and a disabling reason's widths (the reason at 64, below its 200).
- Fixed: each named, written with no figure, or removed as Research says; one helper for the
  UTC day (`clock.ts`); the copies gone; the guard reads every width by name and costs a
  room and a parent at what is kept. The audit's names row, two frozen rows and Not caps
  changed with them; the worst case is restated (4,589,940,507 bytes, 45.90%).
- Left, owed below: `actions.ts`' tool name (the rest's TOOL_MATCHER research), `ledger.ts`'
  source ref (the rest's name for its binding twin), `sandbox-time.ts`' sandbox id (the doors'
  `SANDBOX_ID_CHARS`, #6166).
- The diff adds no hidden link, needless link, surplus or special case: each width it adds is
  a constant its guard ties or the audit lists, each in one place, and no export for a test.

## Mutations

Each behaviour change applied back alone on the built tree (ef876f9fd, then 72f494f38 for the
last three), its tests run, the file restored by `git checkout`.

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
| M10 | `sandbox-time.ts` `billedEvent`'s `{1,128}` on an event's and an execution's id | `sandbox-time.test.ts` "holds an event's and an execution's id to a shape only" |
| M11 | `sandbox-time.ts` its own `AUTHORITY`, `[A-Za-z0-9._:-]{1,64}` | `sandbox-time.test.ts` "refuses a log out of shape, loudly" (`client:1`) |

M4 at the post's lookup alone failed nothing: the door finds the recipient first
(`recipient`, the same room looked up), so both lookups are the one change. The rest change
no answer: names for the same figures, shapes written with no figure, the dead cut
(`displayName` cuts nothing a checked name holds), the cookie's width (a cookie of any width
that is not one the object minted finds no row and is refused alike) and `everyRunEnded`
(the erasure tests cover it unchanged).

## Owed

- [ ] `untangle/limits-literals-rest`: `owner/src/actions.ts` (`TOOL`'s 256, the tool name a
  run's CLI hands its hook, kept as a held call's card's door: decided with the contract's
  tool matcher's two widths, from the MCP specification's tool names and each engine's bound
  on a server's name, the research the rest's line owes) and `owner/src/ledger.ts` (a
  binding's source ref's 512, a twin of the contract's binding ref: it takes the name the
  rest gives that). Done when neither file holds a literal cap the guard finds.
- [ ] `untangle/limits-literals-doors`: `owner/src/sandbox-time.ts` (`billedEvent`'s E2B
  sandbox id's 128, `sandbox_live.sandbox_id`'s frozen width: it takes the frozen bound
  #6166 makes, `SANDBOX_ID_CHARS` in the contract's limits module, held by the frozen-bounds
  guard's `SPELLED`; no constant of this slice's own). Done when the file holds no literal
  cap the guard finds.

## Sources

- RFC 9110 §15 (status codes: three digits, 1xx to 5xx) and §10.2.3 (`Retry-After`:
  `delay-seconds = 1*DIGIT`), read 2026-12-20.
- POSIX `crontab` (each field an unsigned decimal integer, ranges and lists), read 2026-12-20.
- Figures tied to commits: 63 findings at 33580e163; the worst case at ef876f9fd;
  `SANDBOX_ID_CHARS` at #6166's 21f3a51a3; the owed line at #6163's 0455a175b.
