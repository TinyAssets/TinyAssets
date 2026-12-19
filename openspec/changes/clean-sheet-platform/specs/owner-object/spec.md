## ADDED Requirements

### Requirement: One object holds each owner's trusted state
Each owner's trusted state SHALL live in exactly one SQLite-backed Durable Object of the `OwnerDO` class, in that object's private storage. No trusted per-owner state SHALL live in a store shared between owners, and nothing in one owner's object SHALL be readable from another owner's.

#### Scenario: Two owners write the same row key
- **WHEN** Alice and Bob each write row `t` in collection `board`, each through their own object
- **THEN** each object holds only its own owner's row, and a pull in Alice's object never returns Bob's

#### Scenario: A full owner leaves another owner untouched
- **WHEN** Alice's object refuses a write because her collections are full
- **THEN** a write to Bob's object under the same bounds succeeds

### Requirement: File bytes sit in a shared bucket behind the owner's manifest
An owner's file bytes are content, not trusted state: they SHALL sit as immutable chunks in one bucket shared by all owners, reachable only through that owner's manifest and its random namespace, both held in the owner's object.

#### Scenario: Two owners store the same file
- **WHEN** Alice and Bob each write the same bytes as `/workspace/a.bin`
- **THEN** each object's manifest names its own chunks under its own namespace, and neither object holds the other's namespace

### Requirement: A large body lives in R2, its row a reference
A collection row's body, a collection history entry's and a message's body of more than `PLACE_BYTES` (2,048) UTF-8 bytes SHALL never be stored in the object's SQLite (ADR-035): it SHALL be content of the files plane in the shared bucket, its row keeping an empty body, its byte count and the content's id, and each row naming it SHALL count a reference on the content, and on its writer's files scope, by the schema's triggers. A body of `PLACE_BYTES` or less SHALL stay in its row. The bytes SHALL be put to R2 first, held by a placement upload whose chunk rows are recorded before any byte is sent and which expires in `PLACE_TTL_S`; the row's reference SHALL be committed after, in one unit with the row, so no row names bytes R2 does not hold. Placed bytes SHALL count in the files byte quota (`max_bytes`, the tier's storage), charged to the writer's scope: the owner's, an outside client's own, or a visiting owner's own, so `client_share` and `owner_reserve` hold. At the quota, the oldest placed history entries of the full scope SHALL be let go before a write is refused; mail SHALL never be let go there (ADR-036): a new message is refused `storage_full`, and the owner deletes what it chooses. Every read, a conflict's answer and a mail chain among them, SHALL return the body as one answer's page holds it (below), read from R2 outside any unit after a unit located it, by the verified ranges its window spans: the files Worker reads each whole chunk, rechecks its hash and answers the range alone. A mail run's input SHALL read the body whole; a waiting mail run's input SHALL keep only its mail's reference and read the body as the run starts, and a mail run's reply past `PLACE_BYTES` SHALL be placed before its settle's unit and posted in it by reference.

#### Scenario: A large row read back
- **WHEN** a row of 8,192 bytes is written and then read by get, pull and history
- **THEN** its row keeps no body text, R2 holds its bytes under their hash, and every read returns it whole

#### Scenario: A crash between the put and the commit
- **WHEN** a body's bytes reach R2 and the object stops before the row's unit
- **THEN** no row names the content, and housekeeping releases the upload at its expiry and deletes the chunk from R2 after its grace

#### Scenario: A body past the tier's storage
- **WHEN** a large body would take the owner's file bytes past the tier's storage, or the tier's numbers are not known
- **THEN** placed history and acked mail are let go first, and only then is the write refused `storage_full`, or `tier_unread`, before any byte is sent, with nothing left

#### Scenario: A conflict on a placed row
- **WHEN** a write or delete with a stale etag meets a row whose body is placed
- **THEN** the conflict answers the stored body, as get and pull read it

#### Scenario: An outside client's large bodies
- **WHEN** the owner sets a `client_share` and an outside client writes large rows past it
- **THEN** its write is refused `file_share`, and the owner's own writes still land

#### Scenario: An erasure with puts in flight
- **WHEN** the erasure's mark stands while a body's put is in flight
- **THEN** new uploads and puts are refused, the erasure waits out the put, and every chunk under the owner's namespace is deleted by prefix before and after the wipe


### Requirement: Every read answers one page, and nothing is out of reach
Every read that returns user content (a mailbox read, an inbox or board digest, a mail chain, `collection_get`, `collection_list`, `collection_history`, a conflict's answer, `file_read`, `fetch`, `file_list`, `file_history`, `search`, a run's view, a `code` answer) SHALL fit one answer: its JSON, counted exactly in UTF-8 bytes without being built (`encoded.ts`), at most `RESULT_CHARS` (50,000: the strictest documented client default, `limits-audit.md`). A page SHALL take its items in order while they fit, and always its first; when items are left its cursor SHALL name where the next page starts after the last one answered. The first item's body, when it does not fit whole, SHALL be cut at a character to fit and carry `body_bytes` (the whole body's UTF-8 bytes), `body_next_offset` (where the rest starts, null at the end) and `truncated`; `body_offset` on a mailbox read and a chain (with the message's `message_id`, refused `message_changed` when the page's first is another), `collection_get` (with the row's `etag`, required, refused `row_changed` when the row was written since) and `collection_history` SHALL read the page's first body from that byte, so a body is read through, byte-exact (Fact 9). A digest's inbox SHALL give its mail and its rooms half an answer each. An item whose other fields alone pass an answer SHALL be refused `result_too_large`, never cut silently; a cut field SHALL say so (a search's `title_cut`, a fetch's `fields_cut`, a `code` answer's `output_cut`). A `collection_write` SHALL answer the row written without its body (its etag, revision and `body_bytes`), and `agents_list` SHALL page by `after` and `next`.

#### Scenario: The 8 MiB control-character message
- **WHEN** an agent reads a message whose 8 MiB body is all `U+0001` (six bytes a byte as JSON)
- **THEN** each answer holds at most `RESULT_CHARS`, the message is the page's one item with `truncated`, and reading on by `body_next_offset` rebuilds the body byte-exact

### Requirement: An object is named by its owner and serves only that owner
An edge Worker (the binder) SHALL reach an owner's object only by `getByName(owner)`, with the owner taken from a verified credential. The object SHALL serve a call only when the binding's owner equals the name it was reached by (`ctx.id.name`), and SHALL refuse every call when it has no name. It SHALL also store its owner on first use and refuse any call whose owner differs from the stored one. The caller SHALL reach the object only as a typed RPC argument, never as a request field.

#### Scenario: The binder's owner is the object's name
- **WHEN** the binder calls the object named `alice` with the binding owner `alice` and caller `bob`
- **THEN** the call is served as Bob on Alice's object, and `alice` is stored as the object's owner

#### Scenario: A binder bug reaches the wrong object
- **WHEN** the object named `alice` is called with the binding owner `cara`
- **THEN** the call is refused with "this object belongs to another owner" and nothing is stored

#### Scenario: An object reached by an id with no name
- **WHEN** an object reached by `newUniqueId()` is called with any binding
- **THEN** the call is refused with "this object is not named by an owner"

#### Scenario: The stored owner disagrees with the name
- **WHEN** an object's stored owner is not the name it was reached by
- **THEN** every call is refused, across an eviction

#### Scenario: A request field names the caller
- **WHEN** a request carries a `writer` field
- **THEN** it is refused as an invalid request and the binding's caller stays the only caller

### Requirement: An owner's object cannot reach another owner's object
The owner Worker's config SHALL bind nothing but the service bindings the next requirement allows, at top level and in every environment; its other keys SHALL be drawn from an allow-list with no binding key, and its flags SHALL include `disable_ctx_exports`. It SHALL be the Worker's only wrangler config. Its source SHALL never name `exports`, SHALL import from `cloudflare:workers` only the classes it extends, and SHALL keep no module-level mutable state nor write through the global object.

#### Scenario: The object looks for its own namespace
- **WHEN** code inside the object reads `ctx.exports`
- **THEN** it is undefined, so no stub to another owner's object can be made

#### Scenario: A binding is added to the config
- **WHEN** a Durable Object, var or any other binding key, or a service binding the allow-list does not name, is added at top level or inside an environment, or a second wrangler config file appears
- **THEN** the config guard fails CI


#### Scenario: Source reaches for exports or env
- **WHEN** a source reads `ctx.exports`, imports `exports` or `env` from `cloudflare:workers`, or writes through `globalThis`, `self` or `global`
- **THEN** a source guard fails CI, for every script extension under `src`

### Requirement: The owner Worker binds only Workers that reach nothing
A service binding the owner Worker holds SHALL be only to a Worker the config guard's allow-list names, together with the binding kinds and counts that Worker may hold, none of which reaches another Worker or a store shared beyond its own purpose. The guard SHALL check the bound Worker's own config, at top level and in every environment, and refuse any binding key the allow-list does not grant it.

#### Scenario: The bindings today
- **WHEN** the owner Worker's config is checked
- **THEN** it holds `FILES`, to the files Worker holding exactly one `r2_buckets` entry and declaring only its data keys' ring secret (`FILES_KEYRING`) by name, `GATEWAY`, to the model gateway holding no binding and declaring only its keyring secret by name, and `CODEMODE_VM`, to the codemode Worker binding only its own `CodemodeSandbox` class; one store, `CONTROL`, the doors' namespace of the platform's control record alone, which only `control-gate.ts` reads; and `SANDBOX`, the sandbox Worker the runs call (`sandbox.ts`), always bound; and no Durable Object namespace

#### Scenario: The bound Worker gains a way on
- **WHEN** the files Worker's config gains a Durable Object namespace, a service, a queue producer, a workflow, a dispatch namespace, a Worker loader, an unsafe binding, a tail consumer, a KV namespace, a D1 database or a second bucket, at top level or in an environment
- **THEN** the config guard refuses the owner Worker's `FILES` binding

#### Scenario: The binding names another Worker
- **WHEN** `FILES` is bound to another platform Worker, even one that binds nothing
- **THEN** the config guard refuses it

#### Scenario: The gateway gains a binding or a secret
- **WHEN** the gateway Worker's config gains any binding, a route, an environment, or a secret other than `GATEWAY_KEYRING`
- **THEN** the config guard refuses the owner Worker's `GATEWAY` binding

### Requirement: The object migrates its schema on wake
The object SHALL apply every schema migration past its stored version before it serves its first call after a wake, each migration in its own transaction with its version bump. A failed migration SHALL leave the version where it was and nothing of the migration behind. A stored version newer than the code's SHALL stop the object loudly. A deployed migration SHALL never change; a new shape is a new migration at the end.

#### Scenario: First wake of a new object
- **WHEN** a new owner's object serves its first call
- **THEN** every migration has been applied and the stored version equals the number of migrations

#### Scenario: A migration fails
- **WHEN** a migration's statement fails
- **THEN** its transaction rolls back whole and the stored version is unchanged

#### Scenario: Code older than its data
- **WHEN** the stored version is newer than the code's migrations
- **THEN** the object refuses to run and every call fails with that reason

### Requirement: One revision primitive holds the board and app rooms
The board and every Tier A app room SHALL be collections on one revision primitive in the owner's object, with the rules of S34: each write a compare-and-swap on the row's etag (random, naming a version and nothing else), taking the collection's next seq; a pull's cursor opaque, reading on after the last row it answered, or, when nothing more is past it, after every seq the collection gave; a lost swap answered with the row as it stands; payloads stored verbatim; a private row its writer's own, keyed in a space of that writer's own (`space`), so a caller names only rows it may see (a private one by `private`, on a write, a read, a history or a delete) and no write, read or conflict meets a row hidden from it, while a public row's key, a claim's, is one for everyone; deletes and clears the owner's alone, a clear reaching every writer's rows and counting only those its caller could see; each commit kept in the row's history.

#### Scenario: A board race
- **WHEN** two callers write the same row with the same expected etag
- **THEN** one write commits and the other is answered with the row as committed

#### Scenario: A visiting owner's cursor
- **WHEN** a visiting owner has read a room and the board to their ends, and the host writes private rows in both
- **THEN** its next pull of the room and its next board digest from the cursors it was given answer no rows

#### Scenario: Nothing a reader gets tells it of changes it cannot see
- **WHEN** a visiting owner writes rows of its own, private and public, claims among them, and reads them back by every collection door, once while the host writes and deletes private rows between its calls, at the very ids it writes among them, and once while it does not
- **THEN** every answer is the same both times but for its random etags and opaque cursors, and so are the host's when a visiting owner writes private rows between the host's calls

#### Scenario: A claim is one for everyone
- **WHEN** one writer holds a private row of an id, and two others, the owner among them, each create the public row of that id
- **THEN** the first create commits, the second is answered the first's row, and the private row is neither changed nor shown

### Requirement: No answer shows a count of changes
The collections' clock and each collection's seqs SHALL count every change, private ones too, so no answer SHALL show either: a row SHALL show its revision, the writes it has had since it was made (1 for a new row, and for a key made again), and an etag drawn at random; and every cursor (a pull's, a digest's, a wake's, a history's `before`) SHALL be opaque, its place and the object's incarnation masked under the object's id key with a random nonce and tagged with the order it is in (`ordered.ts` `cursorAt`), so two cursors at one place differ, and one made up, altered, given for another order or not a string is refused by name, `cursor_invalid`. A history's order SHALL be its row's key, its place the change of the oldest entry answered, so a cursor from a key's history before the key was made again reads none of the new row's entries. The incarnation SHALL be random, kept where no export carries it, and made anew after a restore (a wiped or new object has none until its first cursor), so a cursor of the object before a restore is never read as a place in it: a digest SHALL answer it `reset: true`, as a restore's floor does, and a pull or a history SHALL refuse it `cursor_invalid`, to read again from the start. Since its reader cannot read it, a cursor SHALL read on past changes hidden from its reader, which it would never be shown (a row's change and seq only rise; a deletion never moves), so a reader never reads them again. A cursor left out SHALL read from the start (a history's newest page).

#### Scenario: A cursor made up
- **WHEN** a caller passes a pull, a history, a board digest or an inbox digest a cursor no answer of that order gave, a number among them
- **THEN** it is refused `cursor_invalid` and nothing is read

#### Scenario: A history cursor after its key was made again
- **WHEN** a row is deleted and made again, and a reader passes a `before` (with or without `body_offset`) that the deleted row's history answered
- **THEN** it is answered none of the new row's entries, so no two entries' bodies are spliced

#### Scenario: A cursor from before a restore
- **WHEN** a reader passes a cursor the object gave before a restore
- **THEN** a digest answers `reset: true`, and a pull or a history refuses it `cursor_invalid`; none reads it as a place in the restored object

### Requirement: The primitive's bounds read counters kept in each change's transaction
Rows SHALL be bounded by what they take as SQLite lays them out, each with its index entries and its collection's seq row, at the widest name a validator allows (`maxRowsCharge`): an outside writer, a client or a visiting owner, to the owner's `client_share` of it, and all of them together to what `owner_reserve` leaves, past which a write is refused. Placed bodies' bytes are the tier's storage, not a bound of the collections. The history SHALL be bounded in what it takes, never in rows times revisions: its entries and the deletions as SQLite lays them out (`maxHistoryCharge`), past which a write prunes the oldest changes first, never refused. Each entry SHALL be keyed by the owner-wide change its write took and name the entry it follows, and each delete or clear SHALL drop the row's entries and keep its deletion in its own table, keyed the same way; a history read SHALL answer a row's entries since it was made, paging by entries and bytes, with `more` and a `before` cursor (opaque, at the change of the page's oldest entry); a key made again SHALL start its revisions again, under an etag no earlier version had, and a collection left with no row SHALL give its seq row up, a new one going on past it, so no cursor goes back. Each bound SHALL read counters that every write, delete, clear and history prune updates in its own transaction, so a bound check never scans the store.

#### Scenario: The counters after any sequence
- **WHEN** any sequence of writes, refusals, conflicts, deletes, clears and history prunes has run
- **THEN** every counter equals a recount of the rows and history it covers, and the history is within its bounds

#### Scenario: A key made again after its history was pruned
- **WHEN** a row is deleted, its tombstone pruned as the oldest entry, and the row made again
- **THEN** it is at revision 1, and its history starts at its making

#### Scenario: A writer past its share
- **WHEN** a caller other than the owner would hold more of the rows' charge than its share
- **THEN** the write is refused and nothing changes

#### Scenario: Keys erased and never made again
- **WHEN** many keys are written and deleted, and none is made again
- **THEN** their tombstones count in the history's charge and are pruned oldest first, and seqs never go back

### Requirement: Mail is bounded by two technical ceilings, and never deleted to make room
The ledger SHALL hold at most `maxMessages` messages hot and at most `maxUnacked` unacked messages owner-wide, whoever they are to, by trigger-kept counters; no mailbox SHALL have a count of its own. A message SHALL have one recipient, which the key holds. Past `maxUnacked` a post SHALL be refused `ledger_full`, saying too much mail is unread, naming the readers that hold the most (so the owner can act), and that reading and acking makes room, never offering an upgrade. The ceiling is owner-wide, so one sender (an outside agent, or an inbound app) can fill it and hold back everyone's mail until the readers read and ack, or the owner disables or deletes that sender. `maxUnacked` SHALL leave the hot ceiling at least one segment's records (`LEDGER_LIMITS` makes it the hot ceiling less them). No message SHALL ever be evicted: the `archive` lane SHALL move the oldest acked messages, from half the hot ceiling, into archive segments, and a post at the hot ceiling SHALL be refused `storage_busy` (the doors' 503 with `Retry-After`), retryable, and ring the lane; when the archive's last move was refused for the storage figure, it SHALL be the one wall, `storage_full`, with its facts, never a busy that cannot clear. Unread mail and mail in a run's hands SHALL stay hot.

#### Scenario: Too much unread mail
- **WHEN** `maxUnacked` messages wait for their readers
- **THEN** a post to any mailbox is refused `ledger_full`, and lands once a reader acks

#### Scenario: The hot ceiling
- **WHEN** the ledger holds `maxMessages` messages and acked ones wait to move
- **THEN** a post is refused `storage_busy` with a retry time, nothing is deleted, and the post lands once the lane has moved a segment

### Requirement: Each mail fact lives on the row it describes
A message's read time (`read_at`) and why it failed (`failed_reason`, a refusal's code or `sender_gone`) SHALL be on its recipient row, so an archive segment holds them with the message and a purge removes them with it. A reply's row SHALL hold its time to reply (`reply_s`), written as it is posted; an ack SHALL be its reader's row (`through_seq`, `acked_at`); a wake's outcome its wake row (`receipt_json`). No table SHALL copy these facts, and none SHALL be let go by a count.

#### Scenario: A busy owner's mail keeps its read times
- **WHEN** an owner's agents read and reply to more mail than any count would keep
- **THEN** every message still holds its read time on its recipient row, hot or archived, and each reply shows its time to reply, its parent hot or archived

### Requirement: Acked mail moves to archive segments, found by its id
An archive segment SHALL be files-plane content (ADR-035's placement, under the owner's data key), its records each message's rows as export lines (its body's row marking its body raw: the body's own bytes, copied in whatever its size and never escaped, follow its line; its recipients), in seq order, then a trailer line naming each record's byte range and each chain's records, then 16 digits giving the trailer's offset. The object SHALL keep one fence row a segment (its key range, its content, its trailer's range, a members bloom) and none an item. No two segments SHALL overlap in key range (the schema refuses it): an acked message whose seq falls below the archive's last key SHALL be merged into the segment its key falls in, and a rewrite left small SHALL take in its neighbour by key. A move SHALL be two units: the batch picked and its bytes placed outside (which may pass the storage figure, since the move frees what it places; a message's counted bytes include its share of its segment's trailer), then, in one unit, the batch's rows checked unchanged by their digest, deleted, the segments it replaces gone, and each new segment's fence row named, the unit refused when it would leave the stored figure above both the figure and where the move found it; a batch changed between them SHALL abort with nothing moved, and a crash SHALL leave only an upload that expires. A segment SHALL be sealed on its records' own bytes (never their trailer shares) or its records, and a move SHALL be streamed, planned from its records' lengths and each 4 MiB chunk made from just the source ranges it covers, in two passes (hash, then send), so it holds its records' units and one pass's on the isolate's pool (ADR-037) whatever its records' bytes, each pass's units only while its chunks are in hand, and a chunk that differs between the passes SHALL be refused by its hash; a sealed segment SHALL hold at least `SEGMENT_LEAST_BYTES` (8 MiB) of counted storage, so the fence rows are at most `ARCHIVE_SEGMENTS_MAX`, and a tier record SHALL give at most `TIER_STORAGE_MAX` (about 0.5 TB). A message's id SHALL carry its seq under a key the object keeps (opaque without it), so the chain read and a reply SHALL find an archived message by its id through the fence and the trailer, read outside any unit; a chain page SHALL merge hot and archived messages by seq, fit one answer as every read's page does (`RESULT_CHARS`), its first body cut to fit and read on by `body_offset` and `body_message_id` hot or archived alike, an archived record read by the verified ranges its window spans and never its body whole. Mail SHALL count in the one number at its real bytes, hot as its rows' export lines and archived as its segment.

#### Scenario: An export across a move
- **WHEN** acked mail moves while an export's generation runs, so its log names the moved rows gone
- **THEN** the export read by version 3's rule (base and log, then each segment standing at E applied after the log) is exactly the owner at E, every message once

#### Scenario: A reply to archived mail
- **WHEN** an agent replies to a message that was acked and moved to a segment
- **THEN** the reply lands with the parent's chain, and the owner's chain read returns both

### Requirement: A disabled agent holds no mail, and only the owner deletes one
Disabling an agent SHALL release its unacked mail, so it no longer holds the unread ceiling; the owner may disable any agent, and the ledger an outside caller only its own. Only the owner, in its own session, SHALL delete an agent, which purges its mail with their bodies, its cursor, wakes and rings; its archived mail SHALL be dropped from every read and export at once (`archive_purges`) and rewritten out of each segment that may hold it by the `archive` lane, a rewrite left under `SEGMENT_LEAST_BYTES` taking in the next segment. While a revoke of its callbacks is pending its row SHALL stay as a tombstone that the registry bound counts, gone when the revoke settles. The enabled-agent bound SHALL count enabled agents only.

#### Scenario: A disabled agent's unread mail
- **WHEN** an agent holding unacked mail is disabled
- **THEN** its mail no longer holds the unread ceiling, and it is kept

#### Scenario: A deleted agent's archived mail
- **WHEN** the owner deletes an agent whose mail is in segments
- **THEN** no read finds it from that moment, and the lane rewrites each segment without it, keeping every other agent's mail

### Requirement: A resend is deduplicated while its message is hot
A post with a sender's client message id and body hash the ledger holds hot SHALL return the original message, and another hash, room or parent SHALL be a conflict. The window SHALL be the message's time in the hot set: it leaves it only once every recipient has acked it, moved to a segment, after which the same client message id is a new message. No tombstone of moved ids is kept.

#### Scenario: A resend after the move
- **WHEN** a message every recipient acked has moved to a segment and its sender resends it
- **THEN** the ledger records it as a new message

#### Scenario: A retried ack
- **WHEN** a reader acks at or behind its cursor, even after its acked mail moved
- **THEN** the ack succeeds and changes nothing

### Requirement: The object's timed work is lanes on the Lifecycle job queue
The object's one schedule SHALL run on the Agents SDK Lifecycle job queue (agents 0.31.0). Each kind of timed work SHALL be a lane: its own rows, the truth, and one Lifecycle job due at the lane's next work, never in the past, and cancelled when it has none. Every door that changes a lane's rows, and the object's wake, SHALL re-derive the jobs, leaving a job already in place unwritten. A lane's run SHALL be one bounded pass that ends by setting its own job from its rows as they then stand.

#### Scenario: A door changes the rows while a lane runs
- **WHEN** a door adds earlier work to a lane while that lane's pass is in flight
- **THEN** the pass ends with the lane's job at the door's work, not at a time computed before it

#### Scenario: A lane's pass keeps failing
- **WHEN** a lane's pass fails through Lifecycle's in-process attempts
- **THEN** its job is held for a fixed backoff, a door's re-derive keeps the hold, and the next pass that succeeds clears it

### Requirement: A lane's pass is short and keeps its failures in its rows
A lane's pass SHALL keep each outside call's failure, and each row's failed step, in that row, backed off there, so a failing row neither stops the pass, nor makes it throw, nor arms the alarm in a loop; a pass SHALL throw only for a bug. It SHALL hand long work off rather than await it. A lane's job SHALL be single-flight, its id SHALL carry the schedule's prefix, and a re-derive SHALL keep it where Lifecycle moved it later unless the rows have earlier work, and SHALL leave a job already due to its run, which sets it from the rows at its end, so no door clears its single-flight mark.

#### Scenario: The files Worker is down
- **WHEN** a chunk delete to the files Worker fails during the `files` lane's pass
- **THEN** the pass completes, the chunks wait in their rows to be tried again, and no later job on the object is starved

### Requirement: A lane's pass fits its hung timeout
A lane's pass SHALL end within its job's single-flight hung timeout by wall clock, not by batch size: it SHALL take no new row once its pass budget, under the hung timeout, has passed, and each row's outside call SHALL be bounded by the rest.

#### Scenario: A pass runs long
- **WHEN** a lane's pass reaches its wall-clock budget with due rows left
- **THEN** it takes no more of them, ends before its job's hung timeout, and its job brings the rest at once

### Requirement: Only Lifecycle touches the object's alarm
Lifecycle SHALL own the object's single physical alarm, which the lanes' jobs and the erasure's share. No source SHALL set, read or clear the alarm itself, import any part of the `agents` package but `agents/lifecycle` (so the object never extends the SDK's `Agent`), or install Lifecycle's runtime `fetch` and WebSocket handlers. The object's `alarm` SHALL only hand the runtime's alarm to Lifecycle.

#### Scenario: Source sets the alarm
- **WHEN** a Worker source names `setAlarm`, `deleteAlarm`, `getAlarm`, `disableAlarms` or `deleteAll`, spells one in pieces through a string, reaches a storage or a Lifecycle by a computed name, imports any part of the `agents` package but `agents/lifecycle` (`agents/skills` and `agents/harness/pi` included), installs Lifecycle's handlers, or names a Lifecycle table
- **THEN** the alarm guard or the policy-boundary guard fails CI

#### Scenario: A binding fetches the object
- **WHEN** a binding calls the object's `fetch`
- **THEN** it fails, since the object defines no `fetch`

### Requirement: Only the wakes lane claims and settles wakes
Wakes SHALL be rows on the object's one schedule, the `wakes` lane. No RPC method SHALL claim, mark or settle one; the lane's pass SHALL, in process, with the doorbell the object constructs (`Doorbell`, `wakes.ts`). Each pass SHALL first recover lapsed claims by their own index, then, when rows are due, ask the kill switch once (the control record in `CONTROL`, read by the object as the doors read it, `ControlGate`, bounded at `LANE_CALL_MS`) and claim nothing on closed, a failure or no answer, holding its job `WAKE_RETRY_S` without touching a row; then claim due open rows. The lane SHALL have a job for open rows only while the owner is admitted.

#### Scenario: A lapsed claim behind due wakes
- **WHEN** a claim's lease has lapsed behind more due open wakes than one pass takes, and the kill switch is closed
- **THEN** one pass recovers it, as `unknown` if it was marked, claims none of the rest, and holds the lane's job a retry out

#### Scenario: The kill switch is closed
- **WHEN** the control record in `CONTROL` is missing, holds `outside` unreadable, is no record or unreadable with no copy kept, holds or serves `outside` off, or its maintenance gate leaves the owner out
- **THEN** the switch reads closed, no wake is claimed, and the lane's job waits `WAKE_RETRY_S`, never a busy loop

### Requirement: Each vendor's wake is a record, sent by one doorbell
Each vendor's wake mechanism SHALL be one record of `contract/wake-kinds.json`, checked whole: its delivery method, whether it pushes, who hands TinyAssets the callback (the agent's client over MCP Events, or the owner in session), the callback's URL and secret rules (a vendor's hosts pinned as data where it has them), the auth scheme (`bearer` or `standard_webhooks`), header and body templates, its body ceiling, the statuses that say its token is dead, the vendor's own limits and its citations. A record with no push (Muse) SHALL never ring: its agent catches up through `inbox_digest` and `board_digest` on its own schedule, and TinyAssets polls nothing. No code SHALL name a vendor. A wake SHALL carry identifiers, the agent's mailbox cursor, what kind of change it is (`mail`, `rooms`, `board`), the change cursor it is after (opaque, at the clock before the change) and the digests that answer it, and the change's own time, never content. A callback SHALL be refused when its host is a loopback, private, link-local or metadata address, a single label, a reserved suffix, or one of our own hosts; the request SHALL never follow a redirect, and its answer's body SHALL never be read.

#### Scenario: A board row changes
- **WHEN** the owner writes a board row that is not private, and an MCP Events agent and a `/fire` agent are subscribed to the board
- **THEN** each is sent its own record's shape, naming `board_digest` and the cursor before the change, and that digest after it returns just the row

#### Scenario: A write no one follows, or no grant reads
- **WHEN** the owner writes a room that one subscribed agent does not follow, and another follows it but its client's grant no longer reads as its agent
- **THEN** neither is rung

#### Scenario: An outside client or a run writes the board
- **WHEN** a woken agent's client, or a run, writes a board row
- **THEN** no agent is rung, so no two agents wake each other without end; the change is read at their next digest

### Requirement: A doorbell's secret is sealed by the gateway
A doorbell's callback URL, auth and secret (a `/fire` token, a Grok key, a `whsec_` signing secret) SHALL be sealed by the gateway, bound to the owner and the subscription, and the object SHALL hold only the blob. Only the gateway SHALL open it, and the gateway SHALL make each send: the object hands it the blob, the previous blob while both sign, and the request without auth. A blob sealed under a retired key SHALL be resealed at the next version, and the object SHALL store it only over the blob and version it was resealed from, so a refresh meanwhile is kept. The platform's gateway sweep (`gatewayReseal`) SHALL reseal every subscription's blob, an idle one's too, since only a ring reseals it otherwise. No answer, receipt or log SHALL hold the secret.

#### Scenario: A gateway key rotation, an idle subscription
- **WHEN** a subscription sealed under `k1` was never rung, the platform's sweep runs with `k2` active, and `k1` then leaves the gateway's ring
- **THEN** its blob is under `k2` and its next ring is sent; a refresh that landed while the gateway resealed is kept and counted in `left`, and the secret a refresh replaced counts in `left` under its own kid until its window lapses

#### Scenario: The owner pastes a `/fire` token
- **WHEN** the owner sets a Claude scheduled task's doorbell in its session
- **THEN** the gateway seals the token, the subscription row holds the blob alone, and the answer is its id

#### Scenario: A token the vendor no longer takes
- **WHEN** a ring with an owner-set token is answered with a status its record lists as a dead token
- **THEN** the wake settles failed and the owner is sent one notice to paste a new one, not one a wake, until a new token is pasted

### Requirement: An agent holds several subscriptions, each by its derived id
An enabled agent MAY hold several doorbell subscriptions (a ChatGPT dot and a Work chat), each following the board, rooms by name, or both, at most `SUBSCRIPTIONS_PER_AGENT` an agent, counted in the schema, so no client fills another agent's room nor the owner's own; a lapsed one SHALL be let go before the count. Each SHALL be keyed by the id derived from its principal, callback URL, event name and arguments, never one a caller names; a repeat refreshes it, keeping the replaced blob signing beside it for the record's rotation window. A grant change SHALL never erase an owner-set subscription silently: it is kept, and the grant check before each ring decides whether it rings. Each subscription's outcome SHALL be its own: marked sent a wake before its byte, its answer recorded, a 429 leaving it alone owed that wake.

#### Scenario: One subscription accepts and another is rate-limited
- **WHEN** a wake's ring is answered 202 by one subscription and 429 by another
- **THEN** the agent's mail is woken, the wake waits the 429's Retry-After, and its retry rings only the 429's subscription

#### Scenario: A client fills its agent's subscriptions
- **WHEN** a client holds `SUBSCRIPTIONS_PER_AGENT` subscriptions for its agent and subscribes another
- **THEN** it is refused `subscription_limit`, and the owner's paste for another agent is stored

#### Scenario: A callback that is gone for now
- **WHEN** a ring is answered `410` or `413`
- **THEN** the wake settles failed, it is not retried, and the subscription is kept

### Requirement: A send that may have left is never replayed
The doorbell SHALL mark a wake before its first byte and recheck the agent's subscriptions and its client's grant immediately before it; a disable, unsubscribe or grant change that landed meanwhile SHALL send nothing. A transport failure after the mark SHALL settle `unknown`, and a gateway answer lost on its way back SHALL settle `unknown` with `answer_lost` on the wake's row and its cause logged, and a ring the gateway refused before its send SHALL be logged and, with no other answer, settle `failed` with the refusal's code; a send past `LANE_CALL_MS` SHALL be left to its lease and recover `unknown`; neither SHALL be sent again. A `429` SHALL wait the Retry-After as sent; an unreadable one, or one naming no time after now (zero, a past date), an exponential backoff from `WAKE_LEASE_S`, so a callback never keeps the object busy.

#### Scenario: A slow send
- **WHEN** a callback never answers
- **THEN** the pass moves on, the wake recovers `unknown` after its lease, and it is never sent again

#### Scenario: A lost gateway answer
- **WHEN** the gateway made the send and its answer to the object is lost
- **THEN** the wake settles `unknown` with `answer_lost` on its row, the log names the loss, and it is never sent again

#### Scenario: A door names a wake claim
- **WHEN** a binding calls a claim, mark or settle method on the object
- **THEN** the call fails because the object has no such method

### Requirement: Wake limits are owner policy
An agent's wake settings SHALL be the owner's own, stored per agent and off by default (no hourly cap, no batch window), and changed only by the owner in its own session (the owner app's `agent/wake-limits`), as a policy write: against the policy generation, which the change bumps, and receipted. A registration SHALL never carry or reset them. A cap SHALL be spaced evenly by one per-agent column, with no burst and no invented high; a changed cap SHALL count afresh.

#### Scenario: An agent registers again
- **WHEN** the owner has set an agent's limits and the agent registers again
- **THEN** its limits stay the owner's, and a registration that names a limit is refused

#### Scenario: A wake-limits change against a stale generation
- **WHEN** the owner changes an agent's limits naming a policy generation that has moved on
- **THEN** the change is refused, the agent's limits are unchanged, and a refusal receipt is left

### Requirement: The object checks the owner's session itself
An agent's register, disable, delete or file change, a policy write, a wake-limits change and a grant set (a rename included) SHALL be served only when the binding's session cookie opens a live session row in the object's own store. The object SHALL mint each session's cookie, keep only its hash, and open a session only for the owner itself from a verified sign-in at most 600 s old. A stored hash, another owner's cookie or an expired or closed session SHALL never be a proof.

#### Scenario: A session that has expired
- **WHEN** the owner writes its policy with the cookie of a session whose row has expired
- **THEN** the write is refused with "interactive owner session required" and the generation is unchanged

#### Scenario: A leaked first-party token rewrites an agent's file
- **WHEN** the owner's token, with no session, writes `agent.json` or removes a file under `/workspace/agents`
- **THEN** it is refused with "interactive owner session required", receipted, and the file is unchanged

#### Scenario: The stored hash offered as the proof
- **WHEN** a call presents the hash of the owner's live cookie as its session
- **THEN** it is refused as having no session

### Requirement: Every agent may change the agent trees unless the owner narrowed it
A change under `OWNER_TREES` (agents' `agent.json`, instructions and skills, the goals, the owner's profile `/workspace/USER.md`, whose directives every agent follows, and the owner's model ranking `/workspace/model-ranking.json`) SHALL be taken from every agent of the owner by default (founder, 2026-11-03): an outside client under a full grant, a run, and a sandbox sync. A grant the owner narrowed (`scoped`), its runs and its sandbox's sync SHALL be refused there (`AGENTS_OWNER_ONLY`). The owner's own app token SHALL change them only in the live session, receipted when refused.

#### Scenario: A default-grant agent edits another agent's agent.json
- **WHEN** an outside client under its default full grant widens `/workspace/agents/other/agent.json`
- **THEN** the write lands as that client

#### Scenario: A narrowed agent edits an agent.json
- **WHEN** the owner narrowed a client's grant to `scoped` and it, its run or its sandbox writes an agent's `agent.json`
- **THEN** it is refused `AGENTS_OWNER_ONLY` and the file is unchanged

#### Scenario: The owner's token alone renames an agent's folder
- **WHEN** the owner's first-party token, with no session, renames `/workspace/agents/main`
- **THEN** it is refused with "interactive owner session required" and the agent stands

### Requirement: A refused widening leaves a refusal receipt
A widening refused after its call reached the owner's account SHALL leave a `refusal` receipt in the policy receipts, holding the digest of what was asked and never the session proof, written after the refused change rolled back. Owner changes, agent proposals and refusals SHALL be kept and listed in buckets apart.

#### Scenario: An agent's register without the owner's session
- **WHEN** an outside client registers an agent with no live owner session
- **THEN** the call is refused, no agent is registered, and one refusal receipt is kept

### Requirement: Owner policy is one document written against its generation
The owner's policy SHALL be one validated document whose digest is rechecked on every read; a write SHALL name the generation it was made against and bump it. Every proposal an agent files SHALL be held as a card (its own id, or one minted), and its answer and the owner's notice SHALL name the owner app's page of the card, where the owner SHALL see it with every other card waiting on its answer. The owner SHALL answer it only by the card's id and the digest it was shown: a yes, only in its session, SHALL apply it at most once, as the owner's write, and only a whole policy made against the generation it applies at; a no, a narrowing that needs no session, SHALL delete the card. A pending proposal SHALL have no life of its own: at the pending set's bound a new card SHALL let the oldest pending one go (the proposer's own at its share, else its class's: an outside client's card SHALL never push out the owner's; a card whose class has none to let go is refused), and the owner SHALL be told whose went.

#### Scenario: Two writes from the same view
- **WHEN** the owner writes twice naming the same generation
- **THEN** the first commits with one receipt and the second is refused with "policy generation changed"

#### Scenario: A proposal answered on its page
- **WHEN** an outside client proposes a change and the owner opens the page its answer names, signed in
- **THEN** the card shows who asks, the change and the owner's settings it would replace whole; the owner's yes in session applies a whole policy made at the current generation once, any other change is refused there, and a no without a session deletes the card

### Requirement: An action rule holds where the action is seen
The owner's action rules SHALL be one `actions` table, empty until the owner writes one (Fact 15): each names an act of `contract/acts.json`, `ask` or `never`, and MAY name the MCP tools that do it. It SHALL hold only where its act is seen (the doors naming it, its CLI tool kinds, its tools), and `acts.json` SHALL name what nothing of ours sees. A rule nothing could see SHALL be refused. The old rule tables, spend caps and egress `ask` SHALL NOT be policy.

#### Scenario: A rule nothing could see
- **WHEN** the owner writes `{ act: "browser.action", do: "ask" }` naming no tools
- **THEN** the write is refused "nothing can decide this action rule", and the same rule with `tools: ["mcp:playwright:browser_*"]` commits

#### Scenario: The old stack's document
- **WHEN** a document with `entries`, `spend` or egress mode `ask` is written
- **THEN** it is refused whole, and the generation does not move

#### Scenario: The stored default at the migration
- **WHEN** an object holding the old default document migrates
- **THEN** it holds the new default at the same generation, and an object holding any other old document stops loudly rather than keep a document its validator refuses

### Requirement: An agent's call of an act is decided by the owner's rules
At a door whose row names an act, the object SHALL hold an agent's call (a run's, or an outside client's) to the owner's rules on that act before the door acts: `never` SHALL refuse it (`action_never`), `ask` SHALL hold it for the owner (`held_for_owner`, naming a card) unless the owner said yes to that very call, and no rule SHALL let it be. A rule naming an `agent` SHALL hold for that agent's runs alone. The owner's own calls SHALL NOT be decided.

#### Scenario: A rule on one agent
- **WHEN** the owner's rule is `{ act: "workspace.files", do: "never", agent: "main" }`
- **THEN** a run of `main` is refused `action_never` at a file door, and an outside client's call and the owner's own are not

### Requirement: The owner answers a held call once
The owner SHALL answer a held call only by the card's id and the digest it was shown: a yes, only in its session, SHALL admit that one call once, whenever it is made, and a no, a narrowing that needs no session, SHALL delete the card. The refusal and the owner's notice SHALL name the owner app's page of the card, where the owner SHALL see it with every other card waiting on its answer. A held call SHALL be bound to the policy generation it was asked under, and SHALL have no life of its own: it waits until it is answered, its generation passes, or the held set's bound needs its place, when the oldest goes (the asking client's own at its share, else its class's: an outside client's call SHALL never push out the owner's own agents'; a call whose class has none to let go is refused), and the owner SHALL be told whose went. Every decision a rule made SHALL be receipted, and a call no rule decides SHALL write nothing.

#### Scenario: A call held and answered yes
- **WHEN** the owner's rule is `{ act: "workspace.files", do: "ask" }` and an outside client makes a directory
- **THEN** the call is refused `held_for_owner` with a card, the same call again names the same card, the owner's yes in session admits the call once, and the call after it is held anew

#### Scenario: A held call answered on its page
- **WHEN** an outside client's call is held and the owner opens the page its refusal names, signed in
- **THEN** the card shows the act, the door, who asks and the request; the owner's yes in session lets the client's same call through once, and a no without a session deletes the card, the same call then held anew

#### Scenario: The rules changed while a call is held
- **WHEN** the owner writes its policy while a card is pending
- **THEN** the card is neither shown nor answered, and the call asked again is decided under the new rules

#### Scenario: A card the owner answers a year on
- **WHEN** a call is held, and the owner answers yes a year later, and the agent makes the call again a year after that
- **THEN** the card is shown and answered, and the yes admits the call once

### Requirement: A run's CLI's own tool calls are decided at its hook
Where a run's engine record names a pre-tool hook (`decide`), the run's decide door SHALL answer which of the CLI's tools the owner's rules name, and SHALL decide each call the hook sends as each act it is (its tool kind's, or a rule's tools'), as that act's door call is decided, refused with the card where held. The runner SHALL write the hook only when a rule names a tool it matches, and SHALL fail the run when the hook's helper cannot reach the door before the CLI starts.

#### Scenario: A shell command held at the hook
- **WHEN** the owner's rule is `{ act: "workspace.shell", do: "ask" }` and a run's Claude Code calls `Bash`
- **THEN** the call is refused `held_for_owner` with a card naming `Bash`, and a `Read` is let be

### Requirement: Nothing the agent writes changes what its hook answers
A run's hook SHALL take the door's address only from its root-owned file, and the run's environment SHALL carry only the run's credential, which the door SHALL refuse when forged. A hooked run's CLI SHALL load no settings layer, hook or variable a file the agent writes reaches, at its start or live, or the run SHALL be refused; where a CLI allows neither, its record SHALL say so, and its note SHALL say no rule holds there.

#### Scenario: A spoofed credential
- **WHEN** the agent's settings set the decide credential to an answer that allows
- **THEN** the run is refused before its CLI starts, and a hook asked with that credential refuses the call

#### Scenario: The agent's own settings beside the hook
- **WHEN** the agent's directory holds a Gemini `.gemini/settings.json` that disables the hook by name
- **THEN** a hooked Gemini run is refused before its CLI starts, and a hooked Claude Code run loads neither its project's nor its local settings, and its home's settings file is root's

#### Scenario: The helper cannot reach the door
- **WHEN** a run's hook is written and its start check is refused
- **THEN** the run fails before its CLI starts

### Requirement: The owner sees where each rule holds
`policyRead` SHALL say, beside each action rule, where it holds and where it can't (`holds_at`, `not_enforced`), from `contract/acts.json` and the engines' records.

#### Scenario: A rule nothing sees on one engine
- **WHEN** the owner's rule is `{ act: "workspace.shell", do: "ask" }`
- **THEN** its note holds it at every engine whose hook the agent can't alter, and names `codex`, `main_agent` and `sandbox_programs` among where it can't hold

### Requirement: A yes to a run's held call resumes its conversation
A run's held call SHALL be bound to the run's conversation: the owner's yes SHALL admit the call only in that conversation, and SHALL write a run waiting there, under the held run's own authority, on an input that names the card, which starts once the conversation is free. A no SHALL resume nothing. A run whose engine stopped at a tool call it deferred (its record's `deferred` matcher) SHALL settle with the code `tool_deferred`, and its result SHALL post no reply.

#### Scenario: A run's call answered yes
- **WHEN** a run of `main` is held making a directory, ends, and the owner says yes
- **THEN** a run of `main` starts in the same conversation, resuming its engine's session, its input naming the card, and its directory call is admitted once, while the same call from another of `main`'s conversations is held anew

#### Scenario: A run stopped at a deferred call
- **WHEN** a scheduled run's Claude Code ends its turn `tool_deferred`
- **THEN** the run settles `succeeded` with the code `tool_deferred`, and nothing is posted to the owner's room

### Requirement: Every outside call is admitted against its client's grant
The object SHALL admit each call from an outside client against that client's grant before any door acts: an MCP client's first verified call records it `full`, an API key's mint writes it `full` too (a key is narrowed afterwards as any client's grant is, and a mint naming scopes is refused), an API key with no grant is refused, a revoked client is refused, and after a revoke only a sign-in made after it is admitted. Only the owner in its session SHALL change a grant; the owner's account MAY revoke one without a session. The platform's reserved caller SHALL make one grant alone: its canary's own full key (`probeKeyMint`), named as no owner may name a key, which the doors ask only for an owner the control record names a canary owner, retiring in the same unit, as a revoke, that owner's canary keys `PROBE_KEY_S` old; and it MAY revoke one of those keys now (`probeKeyRevoke`), as the owner's revoke does, and no other key.

#### Scenario: A grant revoked and granted again
- **WHEN** the owner revokes a client's grant and then grants it `full` again
- **THEN** a call from a credential signed in before the revoke is refused, and one signed in after it is admitted

#### Scenario: A scoped client at a collection door
- **WHEN** a client scoped to `read_collections` writes a board row through the owner's account
- **THEN** the write is refused with "outside client capability not granted" and a pull by it is served

### Requirement: A grant's revision is apart from its authority
A grant's revision SHALL move on every owner set and revoke, and the owner's set SHALL name it, a stale one refused. Its generation SHALL move only with its mode, the set of its scopes or its tool profile (a revoke is a mode), and stamps SHALL carry it alone, scopes read from the grant as it stands. Where this spec ends a client's work on a grant change, a grant change is a set that moves the generation, or a revoke; a set that moves only the revision SHALL end none of it.

#### Scenario: A client renamed
- **WHEN** the owner renames a client with a registered agent and an open wake
- **THEN** the generation is unchanged, its stamps still stand, and its wake is kept

#### Scenario: A rename against a stale view
- **WHEN** the owner renames a client naming a revision that has moved on
- **THEN** the set is refused with "outside grant changed" and the grant is unchanged

#### Scenario: The same scopes reordered, or a revoked grant set revoked again
- **WHEN** the owner sets a scoped grant's triples in another order, or sets a revoked grant revoked under a new name
- **THEN** the generation is unchanged, and a revoked grant keeps its revoke's time as its fence

### Requirement: Any agent of the owner sees which of the owner's apps are connected
An MCP client's grant row SHALL keep the vendor its sign-in named (`vendor`, an `apps.json` id, and `vendor_verified`; migration 4), recorded at its first call or once it is named. `outsideAgents` (`agents_list`) SHALL answer every caller, after a new owner's seed,, a narrowed grant's and a run's included, `apps`: each `apps.json` app with whether a live MCP grant names it, how many, when one was last used (`last_used`, ISO 8601), whether a CIMD host verified one, and its `connect_url` (the public connect page's anchor); and, when any, the live MCP grants no app matched as one line. A revoked grant SHALL not count; a vendor `apps.json` does not name SHALL be refused.

#### Scenario: Two apps connected and one revoked
- **WHEN** a Muse client (named) and a Claude client (CIMD) are connected and the owner revokes the Muse one
- **THEN** `agents_list.apps` shows Claude connected and verified, Muse and the others not connected, each with its connect_url

### Requirement: A grant names its tool profile
Each outside client's grant SHALL name its tool profile (`contract/profiles.json`): `custom` until the owner names `directory` in its session; a free row SHALL name `custom`. The object SHALL answer a caller's tools (`toolProfile`): a run's, the `run` profile; a client's, its grant's, where `custom` is the owner's policy's `tools.custom` (distinct names of the MCP door's tools), or every tool when the policy names none; `code` only while the owner's policy has `codemode.on`, off by default until H2 passes. Code mode SHALL be no capability: the profile and the switch are the owner's choice of it.

#### Scenario: A new client
- **WHEN** an MCP client's first verified call records its grant
- **THEN** its grant names `custom`, and it is served every tool, `code` among them

#### Scenario: The owner names directory
- **WHEN** the owner names a client's profile `directory`
- **THEN** the grant's generation moves, and the client is served no `code`

### Requirement: A main agent's digests are held to its grant
`inboxDigest` SHALL answer, in one read, the caller's unacknowledged mail (the mailbox read from its own acknowledged cursor; a mailbox page SHALL carry no cursor, since mail is acknowledged through a message's `seq`, never paged) and the rows of the owner's rooms (`room:<app>:<room>`) written past an owner-wide change cursor; `boardDigest` the board's. Each row SHALL be its head (`head_chars`, 512 when omitted) with its etag, revision, writer and body length, and each delete or clear of a row the caller could see SHALL be reported as that row's deletion, oldest change first, and the next cursor reading on after the page's last change, or, when nothing more is past it, after the clock (No answer shows a count of changes). Every collection write, and each delete's and clear's entry, SHALL take the owner-wide clock's next change (`collection_clock`, which only rises), read in that order: the rows by their change index (`INDEXED BY`, so no plan scans a collection's rows), the deletions as a range of their own key. A reader whose cursor is below a deletion the history's prune let go (`erasure_floor`) SHALL be answered `reset: true` and a cursor after the clock, to read its rows again whole and go on from it, never left unaware of the deletion; a reader behind only a deletion it could not see is reset too, since which it was can no longer be told. A key's delete entry SHALL be kept while the key is made again and deleted again (no delete or clear removes a deletion; they are bounded by the history's bytes and pruned oldest first), and say whether the row was private, as a row does, so a reader tells its own private row's deletion from the public row's of that id. Both SHALL need `read_collections` where a scoped grant acts, and show a private row, or its deletion, only to its writer.

#### Scenario: Nothing new
- **WHEN** an agent asks for its digest past the cursor its last digest answered, and nothing was written since
- **THEN** it gets no rows, and a cursor that reads on from where it was

#### Scenario: An empty board
- **WHEN** a reader asks for the board's digest from the start while the board has no row it can see, whatever was written elsewhere
- **THEN** it gets no rows, and from the cursor it gets, none of what was written elsewhere

#### Scenario: A deleted board row
- **WHEN** the owner deletes a board row an agent's last digest showed
- **THEN** the agent's next digest past its cursor reports that row deleted

#### Scenario: A public row deleted, and a private row of its id
- **WHEN** a public row is deleted, and one writer makes a private row of its id, which is deleted too
- **THEN** any other reader behind the first delete is told the public row was deleted, and only that writer is told of the second

#### Scenario: A scoped client without read_collections
- **WHEN** a client scoped to `write_collections` asks for either digest
- **THEN** it is refused with "outside client capability not granted"

### Requirement: A scoped grant names the capabilities the doors check
A scoped grant SHALL hold exact `{agent, capability}` pairs naming only the capabilities the object's doors check: `read_collections` and `write_collections` at the mailbox, its doorbell subscription and the collections; `propose_policy` at an agent's policy proposal; and `read_files` and `write_files` at the file doors. A scoped client with no registered agent SHALL hold its pairs as its grant's agent; one whose registered agent the owner disabled SHALL hold none of them until it is enabled again.

#### Scenario: A scoped client proposes a policy change
- **WHEN** a client scoped to `read_collections` for its agent proposes a policy change
- **THEN** the proposal is refused with "outside client capability not granted", and with `propose_policy` granted there it is held

#### Scenario: A scoped client whose agent the owner disabled
- **WHEN** the owner disables the registered agent of a client whose grant is scoped, and the client calls a files, collections or run door its pairs name
- **THEN** it is refused as no enabled agent (`NOT_AN_AGENT`), lists none of the owner's agents and is told no instructions, and once the agent is enabled again its pairs hold

### Requirement: An outside client's call never carries the owner's session
A call from an outside client that also carries the owner's session cookie SHALL be refused before any grant is recorded, at every door but an API key agent's registration, where the owner's browser names the key and the object re-derives its origin from the key id.

#### Scenario: An outside client presents the owner's cookie
- **WHEN** an outside client reads its mailbox with the owner's live session cookie in its binding
- **THEN** the call is refused with "an outside client's call never carries the owner's session" and no receipt or grant is written

### Requirement: Grant rows stay bounded without forgetting a fence
A grant row an agent is registered from, or that stamped work or a held registration holds, SHALL never be deleted, and a row the owner set SHALL be kept while it stands. Any other row SHALL be forgotten, least recently seen first, so a new client's verified call is never refused for the bound. The owner's live set rows SHALL be bounded at the owner's own grant change, refused there with revoking one named as the way to make room, and a revoked row SHALL never count toward that bound. Revoked set rows SHALL be bounded apart: past their bound the oldest revoked row nothing holds SHALL be forgotten, so a revoke SHALL never be refused for a bound.

#### Scenario: A new client at the cap
- **WHEN** the free grant rows are at their bound and the owner has revoked one client
- **THEN** a new client is admitted `full`, the least recently seen free row is gone, and the revoked row is kept

### Requirement: A revoke ends only by the owner's set or the revoked bound
A revoked API key's row nothing holds MAY be forgotten when the binder reports the directory deleted the key, without a session; the binder's forget SHALL apply to API keys only. An MCP client's revoke SHALL end in only two ways, never by time: the owner sets its grant again in its session, a widening receipted, which keeps the revoke's time on the row as its fence; or the revoked bound forgets its row as the oldest revoke past it, which moves an owner-wide fence to that revoke's time. After either, the fence SHALL hold: a call from a credential signed in before the revoke, or with no known sign-in time, SHALL be refused, and an MCP client with no row SHALL be recorded only from a sign-in known to be after the fence.

#### Scenario: The binder forgets an old MCP revoke
- **WHEN** an MCP client signed in a month ago is revoked, and the binder asks to forget its row without a session
- **THEN** the forget is refused, the row is kept, and the client's pre-revoke credential is still refused

#### Scenario: Another client's grant at the bound
- **WHEN** the owner's live set rows are at their bound and the owner grants a different client
- **THEN** the grant is refused, naming revoking one as the way to make room, a revoke still lands, and a revoked row never holds a live row's place

#### Scenario: The owner lets a revoked MCP client back
- **WHEN** the owner, in its session, sets a revoked MCP client's grant again
- **THEN** a call from a credential signed in before the revoke, or with no known sign-in time, is refused, and a call from a sign-in after it is admitted

#### Scenario: The revoked bound forgets the oldest MCP revoke
- **WHEN** the owner's revoked set rows pass their bound
- **THEN** the oldest revoked row nothing holds is gone and every other row is kept, the owner-wide fence moves to that revoke's time, a call from a credential signed in before it, or with no known sign-in time, is refused, and a call from a sign-in after it is recorded `full`

#### Scenario: A revoked key the directory deleted
- **WHEN** the binder reports that an API key whose grant is revoked has been deleted
- **THEN** its row is forgotten, and a call with that key is refused with "outside client has no grant"

### Requirement: An MCP agent registers through a card its client files
An MCP client SHALL file its agent's registration on its own verified call, so the object captures the origin the binder verified, as a held card that never changes, one pending per outside identity, held until the owner applies or declines it or its client's grant changes, with no life of its own; at the cards' bound a filing SHALL let the oldest go (the client's own at its share), never refuse for room. A filing SHALL be held to the rules its apply holds, so the owner is shown only a card that applies, and SHALL register where its client's grant acts: a narrowed grant's agent in the space its scopes name (the one the client names when they name several), a full grant's in `main` unless the client names a place. Its answer SHALL name the owner app's page of the card (`approve_url`), which the client hands its user, and the filing SHALL tell the owner, with that page, in a notice. The owner SHALL see its pending cards in its app, with every other card waiting on its answer, and SHALL apply one, in its session, only by the card's id and the digest it was shown, at most once, and only while the authority the card was filed under stands; it MAY decline one by the same id and digest without a session, a narrowing. A pending card SHALL hold its client's grant row, and a grant change SHALL drop the client's cards.

#### Scenario: A full grant's client registers and gets its mailbox
- **WHEN** a client with a full grant, refused a mailbox as no registered agent, files `agent_register` naming no place, and the owner opens its `approve_url` signed in and applies it
- **THEN** its agent is registered in `main`, and its next `inbox_digest` and `mailbox_read` answer

#### Scenario: A declined or replaced card
- **WHEN** the owner declines a card, or applies one its client has since filed again
- **THEN** no agent is registered, the page says the card is not waiting any more, and the client's mailbox stays refused

#### Scenario: A narrowed grant's registration
- **WHEN** a client whose grant is narrowed to one space files `agent_register` naming no place
- **THEN** its card, and the agent the owner applies, are in that space, where its grant reads its mail

#### Scenario: The owner's browser names an MCP client
- **WHEN** a call carries an MCP client's origin together with the owner's session to register an agent
- **THEN** it is refused before any grant is recorded, and no agent is registered

#### Scenario: A card applied after a revoke
- **WHEN** the owner applies a card whose client's grant was revoked after it was filed
- **THEN** the apply is refused, no agent is registered, and the card is kept


### Requirement: A grant change ends its client's wakes
A grant change SHALL suppress the client's agents' open wakes and schedule the revoke of their callbacks in the same transaction, and a claim SHALL suppress a wake whose client's grant no longer stands.

#### Scenario: A grant revoked while a wake is open
- **WHEN** an agent's client is revoked while its wake is pending and its callback subscribed
- **THEN** the wake is suppressed, its callback is revoked on the next alarm, and nothing is sent

### Requirement: A revoke is fenced by the subscription generation
Each subscribe (the agent's client's MCP Events `wakeSubscribe`, or the owner's `agentDoorbell` for a `/fire` or webhook token) SHALL store the agent's one callback in the same transaction that opens the agent's next subscription generation, which tags it. Disabling an agent, moving it to another delivery method, deleting it or changing its client's grant SHALL, when the agent has subscribed since its last revoke, erase its callbacks in that transaction and schedule a revoke carrying the newest generation, with at most one open per agent. The doorbell SHALL erase only callbacks at or before a revoke's generation, and send only to a callback past the agent's newest scheduled revoke.

#### Scenario: An agent re-enabled before its revoke runs
- **WHEN** a subscribed agent is disabled, registers again and subscribes again before the alarm runs its revoke
- **THEN** the revoke erases the old callback only, and the agent's new callback still rings

### Requirement: The owner's file manifest keeps the revision rules on file entries
Each file change SHALL be a compare-and-swap on the entry's etag (null writes unconditionally, empty only creates), stamped with the next owner-wide seq, which names the version and never repeats across a delete, a re-create or a history prune; a lost swap SHALL be answered with the entry as it stands and a message saying to read it again and write against its etag. Paths SHALL be stored verbatim, never normalized, and SHALL never become a bucket key. A name SHALL be made only when every place the owner's files reach can hold it: no control character, none of `\ : * ? " < > |`, no trailing space or dot, and no device name Windows reserves; a name a caller makes (a new file or folder, a parent a write makes, a rename's new name) SHALL be refused otherwise, saying why, whichever writer asks (a file tool, an upload, the sync, a restore), and a name held before the rule SHALL stay readable, writable, removable and movable, its folder's moves carrying it. The cutover's import SHALL carry such a name under a portable one, each renaming listed in the imported tree's `renamed.txt`. Files of 4 KiB or less SHALL be kept inline in the object.

#### Scenario: A name Windows cannot hold
- **WHEN** an agent writes `/workspace/back\slash.md`, or a sandbox's sync commits `/workspace/a:b.md`
- **THEN** each is refused `invalid`, naming the character and why, and nothing is made

#### Scenario: A name held before the rule moves with its folder
- **WHEN** the owner renames a folder that holds `a:b.md`, made before the rule
- **THEN** the folder moves with every entry in it, `a:b.md` among them as it was

#### Scenario: A file deleted and made again
- **WHEN** the owner writes `/workspace/a`, removes it and writes it again
- **THEN** the three history rows carry three rising versions and the new etag matches no earlier one

#### Scenario: Two names Unicode treats as one
- **WHEN** `café` is written with a composed and with a decomposed `é`
- **THEN** the manifest holds two files with their own contents

### Requirement: Chunks are recorded before their bytes and collected without listing the bucket
An upload SHALL declare its file's size and record its chunks, in that size's 4 MiB plan, as held before any byte is sent. A chunk SHALL count as stored only once the files Worker has accepted its put, and a commit SHALL refuse a chunk its intent does not hold or that was never stored. A chunk nothing references or holds SHALL become garbage, deleted on the owner's one schedule after a 24 h grace, without listing the bucket; a stored one MAY revive, and one being deleted SHALL never be held.

#### Scenario: A commit before its bytes
- **WHEN** an upload is begun and committed without its chunks being sent
- **THEN** the commit is refused with "a chunk of this commit was never stored; send its bytes first", and an owner write of the same bytes later stores and reads them

#### Scenario: An upload that never commits
- **WHEN** an intent expires with a chunk it never committed
- **THEN** the chunk becomes garbage that a later upload sends again, and its key is deleted after the grace

#### Scenario: A chunk still referenced
- **WHEN** the `files` lane runs with a chunk that a kept version's content is made of
- **THEN** the chunk stays, whatever its age

### Requirement: A content id names one content
A content id SHALL name its kind (inline or chunks) and its size, and a change whose content id is already recorded with another size or other chunks SHALL fail loudly rather than reuse the recorded content.

#### Scenario: A chunk list whose hash another content holds
- **WHEN** a stored content row and a new one share an id but not a size, in either order of writing
- **THEN** the second change fails and the first content reads as it was

### Requirement: History is kept by owner policy, never dropped to make room
History SHALL keep every version until the owner sets a retention: `keep_versions`, `retention_days` and `keep_recent` are each off by default (Fact 15). Set, history SHALL keep each live path's newest `keep_versions` and its versions younger than `retention_days` up to `keep_recent` in all (with `keep_recent` and `retention_days` off, `keep_versions` itself is the most any path keeps), dropping a version past those in the change that pushed it out or once it is due, and a change to the retention policy SHALL be applied to existing history on the owner's one schedule, in bounded passes, pruning no row while a pass is still to run, and raising the feed's floor past any pruned row that was its path's newest.

#### Scenario: A path written by default
- **WHEN** a path is written twenty-five times and then deleted under the default policy
- **THEN** all twenty-six versions are kept and none is ever due

#### Scenario: A path written twelve times under a retention the owner set
- **WHEN** a path is written twelve times with `keep_versions` 10, `keep_recent` 20 and `retention_days` 30
- **THEN** its newest ten versions are kept whatever their age, and the two older ones only for 30 days

#### Scenario: `keep_versions` set alone
- **WHEN** a path is written three times with only `keep_versions` 2 set
- **THEN** its newest two versions are kept and the first goes in the change that pushed it out

### Requirement: Nothing is let go to admit a write
A change past the file index's ceiling or the owner's storage SHALL be refused, and no file version, collection history entry or mail SHALL be let go to admit it: the owner frees room by deleting files, old versions or mail.

#### Scenario: Deleted paths' history at a full index
- **WHEN** the index is at its ceiling with deleted paths' history kept, and a new file is written
- **THEN** the write is refused `file_index_full`, and every kept row stays, through housekeeping too

#### Scenario: A begin that letting history go would admit
- **WHEN** an upload's begin would fit the owner's storage only if a collection row's placed history were let go
- **THEN** it is refused `storage_full`, and the history is kept

### Requirement: Every entry holds its content
Each file entry SHALL hold a reference to its content, as each kept history row does, so content any entry or kept row names is never collected. A rename SHALL record its targets before it drops its sources.

#### Scenario: A renamed file
- **WHEN** a file is renamed into another folder, and housekeeping then collects every due chunk
- **THEN** the file reads back byte for byte

#### Scenario: Live files' churn inside the window
- **WHEN** ten files, with `keep_versions` 1 and `keep_recent` 1, are each written ten times inside the retention window
- **THEN** every write lands and history holds ten rows

### Requirement: The owner frees history
A version MAY be restored as a new one, or have its content redacted unless it is current; a redacted version's bytes SHALL stay while another entry or row holds the same content. The owner alone MAY purge a path's history but its current version.

#### Scenario: A purge at any time
- **WHEN** the owner purges a path's history
- **THEN** every version but its current one goes, never refused for a quota, and a gone path's history goes whole

### Requirement: The files plane's bounds are refused loudly
The owner's storage, the file index's one technical ceiling (`INDEX_BYTES`, the index's charge in the object, no setting), open uploads and their chunks, and a file's size (the owner's own setting) SHALL each be bounded, read from counters the schema's triggers keep. A change past a bound SHALL be refused in its own unit before it commits (an upload before any byte is sent), leaving nothing, its reason starting with a fixed code: `storage_full` for the owner's whole storage (the one wall, below), `file_index_full` for the index's ceiling, `file_quota` for a file's size and the open uploads, `file_share` for a client's share.

#### Scenario: The owner's index at its ceiling
- **WHEN** a write would take the file index past its ceiling
- **THEN** it is refused `file_index_full` (507 at the doors), saying in plain words that the file index is full and that deleting files or old versions makes room, never offering an upgrade, and no parent directory, history row or content of it is kept

### Requirement: The tier's storage is the one wall, in one set of words
Every refusal at the owner's storage figure (the tier's, from the control record, or the owner's own lower setting) SHALL start with the fixed code `storage_full`, then say in plain words what is used (the bytes stored, never the refused change), what the change needs, what is free, the whole, how to free space (old versions of files among it, since retention is off by default), and the upgrade path: the next tier's storage, or that the owner's own lower limit is what binds (never an upgrade then); with no larger tier, or none known, it SHALL say nothing of plans. Then the same facts as one JSON object (`used_bytes`, `needed_bytes`, `held_bytes`, `free_bytes`, `limit_bytes`, `tier`, `tier_bytes`, `own_limit`, `upgrade`, `free`) the app reads. The doors SHALL answer it 507. Bytes held by uploads still open (counted from their begin) SHALL be reported apart from what is stored; when they alone leave no room, the refusal SHALL be `uploads_open` (409 at the doors), saying the storage itself has room, never "full" and never an upgrade. An upload the sync agent gives up SHALL be aborted at once (the `upload_abort` sync door). The uploads a sync agent begins SHALL name their lease, and those SHALL be aborted when the lease is released, lapses, or is deleted as a new lease is taken (on every path that takes one, a sign-in's among them), so none holds room for its day; a client's own uploads and placed bodies, begun outside any sync, SHALL never be cancelled by its sandbox's lease ending. A change that adds no storage (a read, a delete, a purge) SHALL never be refused at it. An outside client's share of the storage keeps `file_share`, and the index's ceiling `file_index_full`: neither is the user's storage being full.

#### Scenario: Full on the free tier
- **WHEN** a write would take the owner's storage past the free tier's figure
- **THEN** it is refused `storage_full`, naming what is used, the figure, what to free and the paid tier's storage as the upgrade, and the owner can still read and delete

#### Scenario: Room held only by an open upload
- **WHEN** what is stored and a new upload would fit, but an upload still open holds the rest
- **THEN** the new upload is refused `uploads_open`, naming the held bytes apart from the stored, with no upgrade; and once the sync agent aborts the open upload, or its lease ends, the room is free

#### Scenario: A client's sandbox lease ends while its own write is open
- **WHEN** an outside client's large file write is open and its sandbox's lease is released
- **THEN** only the uploads that sandbox's sync began are aborted, and the client's own write still commits

### Requirement: Every manifest row is bounded in bytes as the object stores it
Every manifest row (entry, history row, content with its inline bytes and chunk list, chunk, share row, scope reference) SHALL be charged, by triggers only, the page bytes of each b-tree record and index entry it makes, its text in bytes and its overflow pages included, against the file index's ceiling (`INDEX_BYTES`). The charge SHALL bound the database's growth within the guard's worst-case fill factor, `WORST_FILL`, for every path length (up to 4,096 bytes).

#### Scenario: A client writing 4,096-byte paths
- **WHEN** an outside client writes file after file at 4,096-byte paths
- **THEN** each is charged its three spilled copies' overflow pages, and the client is refused `file_share` at its share while the owner still writes

#### Scenario: A database filled, thinned and filled again
- **WHEN** files are written to a charge, every other one removed and purged, and the charge refilled, round after round
- **THEN** the database grows by more than the charge as pages stay half used, and never by more than the charge times `WORST_FILL`

### Requirement: An outside client holds a share of the storage and of the index
Each outside client SHALL hold at most `client_share` percent of the owner's storage and of the file index's ceiling, open uploads included, and all clients together at most what `owner_reserve` percent leaves, both owner policy and off by default (100 and 0, Fact 15), so an owner who sets them always has room of its own.

#### Scenario: The shares are off
- **WHEN** the owner sets neither and an outside client opens uploads
- **THEN** the client opens as many as the owner's whole holds, and the next is refused by the whole (`file_quota`), never `file_share`

#### Scenario: A client fills its share
- **WHEN** the owner sets a `client_share` and an outside client holding `write_files` writes until it is refused `file_share`
- **THEN** the owner's writes, grant changes, revokes and policy writes all still land

#### Scenario: Two clients together
- **WHEN** `client_share` is 40 and `owner_reserve` 50, and one client's index share is full, then all clients' together
- **THEN** that client's next file, then the other's, is refused `file_share`, and the owner writes on until the whole index is full (`file_index_full`)

### Requirement: Each scope is charged once for what its own rows reference
Each scope (an outside client's own, all clients', the owner's writers') SHALL be charged its own entries and history rows, and once for each content and chunk its rows or open uploads reference, while any do, deduplicated within the scope and never across scopes; a chunk no scope references SHALL be charged to the scope that let it go last until it is deleted or revived. The owner-wide total SHALL count each stored row once.

#### Scenario: A client copies the owner's file
- **WHEN** the owner writes a file, a client writes the same bytes, and the owner removes and purges its own
- **THEN** the client's share holds the bytes and the owner's scope is credited, while the object stores them once

### Requirement: An upload proves the bytes its writer does not hold
An upload SHALL be told a chunk need not be sent only when the chunk is stored and the writer's own scope holds it through its contents (or let it go last as garbage); a commit SHALL be refused unless the upload sent every other chunk, or the writer's scope holds it by then, so no upload reveals or claims bytes another scope stored.

#### Scenario: A client names a chunk only the owner holds
- **WHEN** a client begins an upload of a chunk the owner stored and commits without sending it, by one upload or two
- **THEN** each commit is refused, and once the client sends the bytes it commits

### Requirement: The owner's database is bounded under half its limit
Every owner table SHALL be bounded by a count or bytes the code enforces, with no exception, and a guard SHALL compute the worst case from those bounds and the schema, at the policy's high bounds, each row laid out as SQLite lays it at a thinned page's worst fill (`WORST_FILL`), and hold it under half the platform's 10 GB. No agent's records live in the owner's database (ADR-034).

#### Scenario: A table no bound covers
- **WHEN** a migration makes a table the guard has no term for, or a manifest table's charging trigger is missing
- **THEN** the owner-bound guard fails

### Requirement: A quota never blocks a change that frees
A change that only removes or frees (a remove, a redaction, a purge, an aborted upload, housekeeping) SHALL never be refused by a quota. No files setting SHALL be tied to another by a policy rule.

#### Scenario: A full owner removes files
- **WHEN** every counter is at its bound and the owner removes a file
- **THEN** the remove lands

### Requirement: The sync lease fences the sandbox's commits
Each sandbox lease SHALL be one authority's (the owner's own work's, or one outside client's): a random lease id and a rising epoch, held by one holder until it lapses or is released, bound to the SHA-256 of its egress, sync and runner tokens' secrets (never the tokens), their deadline, and the egress generation its sandbox's network was last applied under, set when the lease is opened, in the unit that dispatches the start carrying its network, at the generation that network is made under (that start applies it before anything in the sandbox can call out with the lease's egress token), and moved to a newer one only when a re-apply of its network under that generation is answered applied; and the generation a re-apply is out with, set in the unit that sends it, cleared when it fails. The owner's shared abilities (`/workspace/.agents`, `/workspace/skills` and `/workspace/prompts`) are every one of the owner's agents', and SHALL be visible read-only to every run of them, a client's included. A client's sandbox SHALL always read its live runs' agents' own definitions (`/workspace/agents/<agent>` and the abilities' trees), read-only, and the rest of the owner's files only while that client's grant, at its live run's stamp, holds `read_files`; it SHALL commit only while it holds `write_files`, written as that client, and into the owner's agent trees (`OWNER_TREES`) only while its grant is full, the default, never a narrowed one. When a client's sandbox's readable set changes (a new agent's run, a widened file scope), its next feed read SHALL answer `reset: true`; any content door the sync agent reaches SHALL apply the same filter as the feed. No door SHALL reach the lease: a run's admission or a sign-in's start opens or joins it, its runner's event batches renew it, and it is given back once no run or sign-in holds it. A sync commit SHALL be refused whole only when the lease id or epoch is not the live lease's or its op list is empty or too long; each op SHALL otherwise land or be refused on its own, its quota checked alone, and be answered per op. API writes SHALL never take the lease.

#### Scenario: A sandbox that lost its lease
- **WHEN** a sync commit carries an earlier epoch or another lease id
- **THEN** it is refused and nothing changes

### Requirement: A sync conflict keeps both sides
A sync op made against a version that has moved on SHALL leave the current version in place, save a write's content as a create-only copy named `<path>.ta-conflict-<epoch>` (with `-<n>` for the first free name, cut to 255 bytes), and report the conflict; a write under a parent the API made a file SHALL be saved under the parent's copy name. A directory SHALL be removed by sync only once empty.

#### Scenario: A sandbox and the API edit one file
- **WHEN** the API writes `notes.md` after the sandbox last synced it, and the sandbox then commits its own edit
- **THEN** `notes.md` keeps the API's content and the sandbox's is saved as `notes.md.ta-conflict-<epoch>`, reported in the answer

#### Scenario: A copy's name is taken
- **WHEN** a file already sits at `notes.md.ta-conflict-<epoch>`
- **THEN** the sandbox's content is saved as `notes.md.ta-conflict-<epoch>-2` and the other file stays

### Requirement: The files Worker moves bytes and never sees a path
The files Worker SHALL hold the platform's only bucket binding and bind nothing else, serve no URL, and take only hex namespaces, chunk hashes and bytes, moving at most two chunks' bytes a call. Its keys SHALL be only `o/<ns>/c/<sha256>` and the nightly manifest's `o/<ns>/m/<day>[/<part>]`, built by one module. A put SHALL be create-once and verified by R2's SHA-256 check; an existing key SHALL count as stored only when it holds those bytes, read back under the owner's key.

#### Scenario: Bytes that miss their hash
- **WHEN** a put names a hash its bytes do not have
- **THEN** it is refused and nothing is stored

### Requirement: The binder may stream an owner's chunks
The binder is the trust root: the HTTP door's binder MAY read an owner's namespace and wrapped data key from that owner's object and stream chunks to the files Worker itself, since a binder already reaches every owner's object; no owner's object SHALL hand out another owner's namespace.

#### Scenario: The binder streams a large read
- **WHEN** the binder serves Alice's large file
- **THEN** it reads Alice's namespace from Alice's object and the chunk keys it asks for are under that namespace only

### Requirement: The platform counts the object's calls
The object SHALL keep no call budget of its own: the platform counts subrequests per invocation, charged to the object's newest incoming event or to a count each event resets (the cap probe's M12 found one of the two and could not tell them apart), and its own error SHALL be the failure a caller sees (a tool call's error result). The owner Worker's config SHALL set `limits.subrequests` to 10,000, and the config guard SHALL refuse any other value, or none.

#### Scenario: The platform refuses a call
- **WHEN** the files Worker's call throws the platform's subrequest error inside a tool call
- **THEN** the tool's result is that error, and nothing was written

### Requirement: Every owner write is a synchronous gate unit
Every owner write SHALL run as a unit of the object's write gate: one synchronous `transactionSync`, run at once, which reads what it decides on itself and spans no outside call. No agent loop SHALL commit in the owner's database: agents run on unmodified engines (ADR-034). A door's synchronous body SHALL be one unit; a door or lane that crosses to an outside call (`FILES`, the gateway) SHALL write each step around it as a unit of its own. A unit SHALL keep its own atomicity, and SHALL never be an async storage transaction, which would hold the input gate. Reads stay direct.

#### Scenario: A door writes while another awaits FILES
- **WHEN** a door is called while another door awaits the files Worker
- **THEN** the door's unit runs at once and is kept, and the other's later step lands in a unit of its own

### Requirement: No write reaches the storage past the gate
The object's modules SHALL see the storage only through the gate's view, which SHALL refuse, loudly, any statement but a single read and any `transactionSync` outside a unit; the gate SHALL refuse a unit inside another and a unit that returns a promise.

#### Scenario: A write outside the gate
- **WHEN** any of the object's code writes through the view outside a unit
- **THEN** the write is refused before it runs

### Requirement: A unit acts only on what it reads itself
A unit SHALL read the rows it decides on, or re-check them in its own statements, since another unit may land between any two; an authority a door checked SHALL be checked again in each unit that writes under it.

#### Scenario: An upload holds a chunk the collector found due
- **WHEN** an upload's begin is queued while a collection pass waits on the queue to mark a due chunk for deletion, and the upload then commits
- **THEN** the pass's unit reads the chunk held again and leaves it, and the committed file stays readable

#### Scenario: A grant narrows while a write waits
- **WHEN** an outside client's whole write has passed its door's check and its grant loses `write_files` before the write's unit runs
- **THEN** the write is refused and nothing is written

### Requirement: A model connection holds only a blob the gateway sealed
The object SHALL hold a model connection's credential only as the blob the gateway sealed for that owner, connection and version, never a plaintext key or token: the binder hands a pasted key to the gateway's `seal` and an OAuth code to its `exchange`, and `connectionCommit` takes the blob, its kid, the models the gateway's setup check listed with their metadata, the egress scope it listed (each sealed API's base URL and the endpoints, within 16 KiB, required but for a failed setup; a scope of one API in the spelling before scopes named their APIs read as its one row), and an OAuth access expiry in clear.

#### Scenario: A pasted key is connected and used
- **WHEN** the owner connects a key and the sandbox's calls use it through the egress door
- **THEN** no table of the object, no call it makes to the gateway and no line it logs holds the key

### Requirement: A connection knows what its key can pay for
Where a gateway source's record says how its key reports what it can pay for (`credit`: a `GET` among its endpoints, the tests of its answer that say the key pays for nothing, the statuses a model call is refused with when the key cannot pay, the models its vendor serves such a key, and the vendor's page), the object SHALL keep, for each active connection, whether its key pays for a priced model, unknown until learned. The `connections` lane SHALL read it through the gateway's `credit`, with the sealed secret, only at a `GET` the sealed endpoints allow (`endpoint_refused` otherwise, nothing sent), its answer read to a bound and held to the record's tests, an answer missing a test's path a failed read, never a key that pays: once a connection is active (one made before the record named the read among them, so none needs a reconnect), again every hour while its key pays for nothing, and after a failed read; never for a source that reports nothing. A call on the connection settled with one of the record's refusal statuses SHALL mark its key as paying for nothing, as a read would, which is how a connection sealed before its record named the read learns it; on such a connection the mark SHALL lapse to unknown at its hourly recheck, so credit bought is seen at the next call. The owner SHALL be told once when a key starts to pay for nothing, and the connection's view SHALL carry it (`pays`), which the app's sources screen shows as "Free models only". The record is data the gateway reads: no provider is named in code. A revoke SHALL drop what was kept.

#### Scenario: A free-tier key
- **WHEN** the owner connects an OpenRouter key whose `GET /api/v1/key` says `is_free_tier`
- **THEN** its connection's view says it pays for nothing, the owner is told once, and it is read again an hour later

#### Scenario: A connection sealed before the read
- **WHEN** a connection sealed before its record named the read has a model call refused with `402`
- **THEN** its key is kept as paying for nothing, with no reconnect, until its recheck an hour later makes it unknown again; a `429` changes nothing

### Requirement: A connection's models are the gateway's catalog now, as its vendor lists it served
A gateway source's connection SHALL have its models read through the gateway, whose catalog is the
one the platform prices and meters by: the gateway's `models`, the records its blob reaches by the
catalog now, on the APIs the blob is sealed for, each naming its API. Each read SHALL hand the
record's sealed values (its APIs, endpoints, provider, auth and setup check). Where they moved since
the blob was sealed, at origins it was sealed for and the same provider and auth, the gateway SHALL
check the key at the record's setup check and reseal the blob with them at the next version, and the
object SHALL keep the blob (by compare-and-swap), its egress scope and the read's records in one
unit, then read its credit at once; where they name an origin, provider or auth the blob was not
sealed for, nothing SHALL be resealed (`source_reach_changed`), the connection SHALL keep what it
had, and the owner SHALL be told once, with the origins a reconnect adds. At the object's start,
each connection whose stored scope is not its record's sealed values, and whose last read answered
and kept them, SHALL have its read due at once; a start with the records its last read had SHALL
make no read due. Reads that have failed for six hours SHALL be told to the owner once, and a read
that answers SHALL let that go. A built-in source's model whose record names no API (one kept from
before records named it) SHALL be no model a run is given, `auto` ranks or a call is reserved for,
by one rule.
Where its record says where its vendor lists the models it serves a key (`listing`: a `GET`
among its endpoints, the paths to its answer's rows, to a row's model id and, where the vendor gives
one, to its score, higher stronger, and the vendor's page), the read SHALL keep only the records the
listing lists, each with its score or none, read through the gateway's `listing` with the sealed
secret, with the blob the read keeps, which its record's endpoints allow, its answer read to a bound
and held to the record's paths. The object SHALL keep each active connection's models one row a
model, each its record and its score or none: its setup check's until the first read, each read's
after. The `connections` lane SHALL read them once a connection is active (one made before, under an
older catalog, among them, so none needs a reconnect), again every day, and an hour after a failed
read. An answer with no rows, a row with no id, not one score where the record names a score, a
listing that lists none of the connection's models (the owner told once), or a read that leaves no
model SHALL be a failed read that keeps what was kept. Once read, a connection's models SHALL be the
ones read, for `auto`, for a run's named model (`no_source` for one no connection lists), for the
egress door's reserve (`egress_unknown_model`) and for the owner's view; until then, every model its
setup check listed. A model the listing does not score SHALL have no score, never a guessed one.
`auto` SHALL order by the scores the models no ranking entry places ("`auto` is the owner's
strongest connected model"). The record is data the gateway reads: no provider is named in code. A
read SHALL change the sealed blob and its egress scope only as it brings them forward to the record.
A revoke SHALL drop what was kept, and let go of what its reads told the owner, in its own unit.

#### Scenario: A free key's models
- **WHEN** the owner's OpenRouter key pays for nothing and its `GET /api/v1/models/user` scores one of its `:free` models and no longer lists another, first by id
- **THEN** the listed model's score is kept, the unlisted one is no longer among the connection's models, and an `auto` run picks the listed one

#### Scenario: A catalog bump
- **WHEN** the gateway's catalog gains a model and reprices another on an API the connection's blob
  was sealed for
- **THEN** the lane's next read of the connection's models lists the new model at the new price,
  with no reconnect

#### Scenario: A record that names a new API at a sealed site
- **WHEN** an OpenRouter connection sealed under its record of 2026-10-29 (chat completions alone)
  is read under today's record (its key read, and Claude on the Messages API at the same origin)
- **THEN** after that one read, with no reconnect, its blob is resealed at the next version, its
  scope holds `POST /api/v1/messages` and `GET /api/v1/key`, its key's credit is read, its records
  name `anthropic-messages`, and `POST /api/v1/messages?beta=true` is admitted

#### Scenario: A record that names a new site
- **WHEN** a connection's record names an origin its blob was not sealed for
- **THEN** nothing is resealed, its scope and models stay as they were, and its owner is told once
  that a reconnect adds that origin

### Requirement: A connection keeps up to 1,024 models, each record within 2 KiB
A connection SHALL keep up to 1,024 models, each its whole pi-ai record as the setup check or the gateway's read of its models listed it, checked whole as it is kept and within 2 KiB of JSON, and the owner's connections SHALL keep up to 8,192 in all. Every record of pi-ai's built-in catalogs SHALL fit twice within a record's bound, and the largest built-in catalog on every API of its provider twice within a connection's (the connections test scans pi-ai's catalogs for both, at every pin). A commit past a bound SHALL be refused, and a read past one SHALL be a failed read that keeps what was kept.

#### Scenario: The largest built-in catalog
- **WHEN** a key is connected for the built-in provider whose catalog is the largest, on every API it speaks
- **THEN** the connection is active with every model the setup check listed

#### Scenario: The owner's connections at their bound
- **WHEN** the owner's connections keep 8,192 models and a read would give one of them more
- **THEN** the read fails, the connection keeps the models it had, the owner is told once how to make room, and it is read again an hour later

### Requirement: The connection doors are the owner's, in its live session
Preparing (with an OAuth flow's beginning), committing, revoking and listing connections and finishing their OAuth flows SHALL be the owner's own doors, in its live session; a refused one leaves a refusal receipt.

#### Scenario: An outside client tries to connect a source
- **WHEN** an outside client's call, or the owner's call without a live session, reaches a connection door
- **THEN** it is refused, and a refusal receipt is kept

### Requirement: A connection OAuth flow is bound to the session that began it
`connectionPrepare` of an OAuth connection SHALL begin its flow in the same unit, at its redirect URI: a fresh state's SHA-256 and a fresh PKCE verifier, bound to the session, for 10 minutes, at most 10 open. `flowFinish` SHALL hand back the verifier and the source record id for that state, in that session, once. Signing a session out SHALL cancel the flows it began, and account revocation (`sessionCloseAll`) SHALL cancel every open flow, each in the unit that signs out.

#### Scenario: A flow past the open limit
- **WHEN** the owner begins an eleventh open flow
- **THEN** it is refused and no pending connection is left behind

#### Scenario: A callback after account revocation
- **WHEN** the owner's sessions are all signed out while a flow is open, and its callback then arrives in a new session
- **THEN** the flow is not found, and nothing is exchanged

### Requirement: A revoke deletes the credential and asks the provider to revoke it
A connection revoke SHALL make the connection unusable in its own unit. A revocable credential's blob, the only copy of the tokens the provider must revoke, SHALL be kept unusable until the `connections` lane's RFC 7009 revoke through the gateway succeeds, then deleted; after 5 failed attempts it SHALL be deleted anyway, with an owner notice. Any other blob SHALL be deleted in the revoke's unit, one the provider issued with an owner notice, and no provider revoke claimed.

#### Scenario: A key-exchange connection is revoked
- **WHEN** the owner revokes a connection whose source cannot be asked to revoke
- **THEN** the answer says no provider revoke, the blob is deleted at once, and a notice tells the owner to delete the key at the provider

### Requirement: A connection knows whether its provider can revoke it
A connection SHALL record at prepare whether its provider can be asked to revoke what it issues (`revocable`, from its source record; never for a pasted key), and its view SHALL say so.

#### Scenario: A pasted key claims to be revocable
- **WHEN** a pasted key's connection is prepared as revocable
- **THEN** it is refused

### Requirement: A credential the provider issued is never dropped silently
A credential the provider issued whose setup check then failed SHALL be committed `failed`: the connection SHALL be in `error`, a revocable blob kept for the lane's provider revoke, an unrevocable one never stored, with an owner notice to delete it at the provider.

#### Scenario: The setup check times out after an exchange
- **WHEN** the gateway exchanged a code and its setup check then failed
- **THEN** the connection is in `error`, no call can use it, and the credential is revoked at the provider or the owner is told to delete it

#### Scenario: An OAuth connection is revoked
- **WHEN** the owner revokes an OAuth connection
- **THEN** no call can use it from that unit on, the lane sends the gateway's provider revoke with the blob, and the blob is then deleted

### Requirement: Every token a revoke leaves is revoked or noticed
A source with no revocation endpoint SHALL have its blob deleted at the lane's first pass, with a notice that the provider honours the token until it expires. Tokens a refresh stored after the revoke SHALL be kept for, and revoked by, the lane.

#### Scenario: A source with no revocation endpoint
- **WHEN** the owner revokes an OAuth connection whose source names no revocation endpoint
- **THEN** its blob is deleted at the lane's next pass, with that notice

#### Scenario: A refresh lands after the revoke
- **WHEN** a refresh in flight when the owner revoked stores rotated tokens, before or after the lane revoked the old ones
- **THEN** the lane revokes the rotated tokens too, and no blob is left

### Requirement: An expiring OAuth credential is refreshed once, under a lease
Before a model call, an OAuth access token expiring within 3 minutes SHALL be refreshed through the gateway by one caller holding the connection's refresh lease, which every concurrent caller waits on, and the refreshed blob SHALL be stored by compare-and-swap at the next version. A refresh the provider refuses SHALL fail every waiting call loudly, and a refused grant SHALL fail the connection until the owner reconnects.

#### Scenario: Concurrent calls on an expiring token
- **WHEN** four calls start together on an OAuth connection whose token expires within the margin
- **THEN** the gateway is asked to refresh once, and every call carries the refreshed token

### Requirement: A resealed blob is stored with no lost update
A blob the gateway resealed under its active kid SHALL be stored by compare-and-swap on the connection and its version, never while a refresh holds the lease, so a reseal of older tokens never overwrites newer ones.

#### Scenario: A refresh lands while an older call is in flight
- **WHEN** a call made on version 1 under an older kid ends after a refresh stored version 2
- **THEN** version 2's tokens stay, and the call's reseal is dropped

#### Scenario: A gateway key rotation, an idle connection
- **WHEN** the platform sweeps an owner (`gatewayReseal`, the platform's door) after the gateway's ring made a new kid active
- **THEN** every connection blob the object holds under an older kid, an idle one's and one kept for its provider revoke included, is resealed at the next version by the same compare-and-swap, one under the active kid is left as it is, and every doorbell subscription's blob is resealed too; the answer counts every blob not under the gateway's active kid (`left`), a refresh's or a revoke's held one included, and names that kid, so a kid leaves the ring only after a sweep of every owner left none

### Requirement: A call is estimated by pi-ai's calculateCost and settled at the gateway's price
A sandbox call's charge SHALL be priced by pi-ai's `calculateCost` over the target model's whole cost record, so a long-context tier prices the whole request once its estimated input passes the tier's threshold, and the most output the cost room takes SHALL be found in about log2 of its bound. A settled call SHALL keep the cost the gateway's pi-ai adapter reported, never one recomputed from the record stored at connect time.

#### Scenario: A long-context tier
- **WHEN** a call's estimated and billed input pass its model's tier threshold
- **THEN** its charge and output cap are at the tier's rates, and it settles at the tier's price the gateway reported

#### Scenario: A stored record older than the gateway's catalog
- **WHEN** a connection's stored record prices a model at nothing and the gateway's catalog does not
- **THEN** the call settles at the gateway's price, and its spend counts against the caps

### Requirement: The caps read counters, never receipts
Every ceiling SHALL read only counters the schema's triggers write: `model_spend` per source, day and month, which the sandbox's egress charges move, and each run's own. Receipts SHALL be history only, bounded without freeing any ceiling.

#### Scenario: Receipts pruned
- **WHEN** six calls settle while only the newest three receipts are kept
- **THEN** the day's and the month's counters hold all six calls' cost

### Requirement: A recurrence's cron is ours and bounded
A recurrence SHALL be the five classic cron fields in UTC, numbers only (no names, `?`, `L`, `W` or `#`), each value in its field's range, a field `*`, a value, a range, a step (`*/n`, `a-b/n`, `a/n`) or a list of at most 60 of them, the whole at most 256 characters; when both day fields are restricted a day SHALL match if either does. Consecutive occurrences SHALL be at least a minute apart (the tier's simultaneous sandboxes bound what a schedule starts), and an expression SHALL have an occurrence within eight years, else it is refused when parsed. The next occurrence SHALL be the first matching whole minute strictly after the time, found a day at a time. The runs slice (R) schedules a run by it.

#### Scenario: Every minute
- **WHEN** an expression runs every minute, as `* * * * *`
- **THEN** it is accepted, its sixty minutes each an occurrence

#### Scenario: Both day fields restricted
- **WHEN** `0 9 13 * 5` is asked its next occurrence from 2026-11-01
- **THEN** it answers 2026-11-06 09:00 (a Friday), and the 13th after that

#### Scenario: An expression that never matches
- **WHEN** `0 0 30 2 *` is parsed
- **THEN** it is refused, having no occurrence within eight years

### Requirement: `auto` is the owner's strongest connected model
The owner's connected keys' models and its signed-in plans (each by the model its engine record says it runs) SHALL be ranked by one ranking: the owner's own file `/workspace/model-ranking.json` where it holds one, whole, else the platform's data file `sources/src/model-ranking.json`, both of one shape (tiers, strongest first, each a list of provider and model-pattern entries). The order SHALL be: every plan before any key, whatever their tiers (ADR-040 decision 2, the founder's rule, which no ranking file changes); within each, by tier, then the earliest entry a model matches, newer ids first within an entry. A model no entry matches SHALL be unknown, never ranked by a guess: it ranks after every tier of its group, ordered the same way, its keys by the score their connection's vendor lists them at ("A connection knows how strong its vendor lists its models"), highest first, a scored one before an unscored one, then by their catalog output price, highest first; and a run given one the agent did not name SHALL tell the owner once while that notice is kept (`model_unranked`). Then the older connection or sign-in, then the id. An owner's file that is no ranking SHALL refuse the run (`invalid`), never fall back silently to the platform's. With nothing connected nothing SHALL rank: there is no platform-paid default. The runs slice (R) picks a run's source from the ranking, and SHALL never pick a key's model that the key's source record marks `not_interactive` (by the ranking's model patterns, whatever ranking the owner holds), nor, on a connection whose key pays for nothing ("A connection knows what its key can pay for"), one its record's `credit.free` does not match, unless the agent names it: the strongest connected source is the strongest the owner's keys can run (Direction 4).

#### Scenario: Two connections of one model
- **WHEN** two connections list the same ranked model
- **THEN** the older connection's ranks first

#### Scenario: A plan and a key ranked above it
- **WHEN** the owner is signed in to Claude Code and holds an OpenAI key on a model ranked above the plan's, in its tier or a tier above
- **THEN** `auto` runs on the plan

#### Scenario: The owner's own ranking
- **WHEN** the owner writes `/workspace/model-ranking.json` ranking OpenAI's models a tier above Claude's
- **THEN** `auto` ranks by it in place of the platform's within each group: the plan still runs first, and among the keys the owner's order holds

#### Scenario: A batch variant
- **WHEN** an OpenRouter key's catalog lists `anthropic/claude-fable-5.1:batch` and `~anthropic/claude-fable-latest`
- **THEN** `auto` runs on `~anthropic/claude-fable-latest`, never on the batch variant unless the agent names it, and so does an agent naming its engine and no model; on a key listing only the batch variant, an agent naming no model waits (`place_waiting`), the owner told why, and one naming it runs on it

#### Scenario: A key that pays for nothing
- **WHEN** an OpenRouter key that pays for nothing lists `~anthropic/claude-fable-latest`, `openrouter/auto` (priced at zero, a router to priced models) and `nvidia/nemotron-3-ultra-550b-a55b:free`
- **THEN** `auto` runs on the `:free` model; an agent naming `~anthropic/claude-fable-latest` runs on it; a key that pays runs on `~anthropic/claude-fable-latest`

#### Scenario: Nothing connected
- **WHEN** the owner has no active connection, or one with no models
- **THEN** the ranking is empty

### Requirement: The owner's notices are bounded and the owner's alone
What the owner's work reports that no call fails with (a connection's setup check that failed, a provider revoke that failed or is unsupported) SHALL be kept as a notice, its type and a detail cut to 1,024 characters, only the newest 100 kept, each added in one unit, and read by the owner alone.

#### Scenario: A notice that repeats
- **WHEN** more than 100 notices are added
- **THEN** only the newest 100 are kept, newest first

### Requirement: The agent trees are held by the grant, not by who wrote them
A change under `/workspace/agents`, `/workspace/.agents`, `/workspace/skills`, `/workspace/prompts` (its agents' files and skills, which every engine reads), `/workspace/goals` (the owner's goals, whose Agreed section is what its agents may do toward each unasked), `/workspace/USER.md` or `/workspace/model-ranking.json` SHALL be held at every file door by the rule "Every agent may change the agent trees unless the owner narrowed it": refused only to a narrowed grant, and to the owner's app token outside its session.

#### Scenario: A narrowed client renames a skill
- **WHEN** a client whose grant the owner narrowed renames a file under `/workspace/skills`
- **THEN** it is refused `AGENTS_OWNER_ONLY`

#### Scenario: A goal under a narrowed grant
- **WHEN** a client under the default (full) grant writes `/workspace/goals/a-goal.md`, and then the owner narrows its grant and it writes, moves or removes a goal
- **THEN** the first write lands as that client's, each later change is refused `AGENTS_OWNER_ONLY` and the goal is unchanged, and the owner in its session still writes it

### Requirement: Erasing the owner ends every run before the owner is wiped
Erasing the owner SHALL mark it erasing, after which every door refuses and no lane runs; end every run (the sandbox's in-flight egress streams, the owner app's sockets, and each live run's cancel through the sandbox; the sandbox slice adds the sandbox's kill and the session files' purge), recorded as the erasure's second step; wait for the doors' confirmation of the outside record (the erasure queue, sent by the erasure's own job at the mark and at each attempt until confirmed); delete every chunk its rows name from R2, its files' and its placed bodies' (ADR-035), and every generation (each root a copy of the owner's wrapped data key), repeatable; then `deleteAll()` the owner and leave one `erased` admission row, the tombstone, in the wiped database. Each step SHALL resume after a crash from the step the mark records. An object holding the tombstone SHALL migrate nothing, start no Lifecycle and refuse every door.

#### Scenario: Erasure is complete past the platform's recovery window
- **WHEN** the owner is erased
- **THEN** the account-erase answer names `complete_at`, the wipe plus 30 days: a Durable Object's point-in-time recovery can restore its database, and with it the wrapped data key, for 30 days, and the off-account copy keeps its chunks and generations (each root a copy of the wrapped key) at most a week for the hide, 22 days and a lifecycle pass after the wipe, so crypto-erasure is complete only past that window

#### Scenario: A crash mid-erasure
- **WHEN** the object dies after the mark, or after every run ended, or after Lifecycle's alarm was disabled, or its wipe failed
- **THEN** the doors still refuse, and the next start finishes it: the owner deleted, its tombstone left

#### Scenario: The R2 copies
- **WHEN** an owner holding a file and a placed row body is erased
- **THEN** R2 holds neither chunk

#### Scenario: A stale getByName
- **WHEN** a binder reaches an erased owner's object again, across evictions
- **THEN** every door is refused `owner_erased`, and the database still holds only the tombstone, with no alarm

### Requirement: The owner's admission is the object's own row
The object SHALL hold one admission row: pending, admitted, suspended for billing and or abuse, or the erased tombstone. A fresh object SHALL be pending and refuse every door and lane until the platform's explicit admit (`admissionSet {admit: true}`), which is idempotent and lifts no suspension; a pending owner SHALL never be suspended. Every door SHALL declare a class: billing refuses `work`, abuse every door. Every sandbox lease, egress call, authority check and wake claim SHALL be refused while not admitted; a suspension SHALL end the sandbox's in-flight egress streams. Only the platform's reserved caller SHALL set it, at no other door.

#### Scenario: A billing suspension
- **WHEN** the platform suspends an owner for billing
- **THEN** work doors refuse `owner_suspended` while reads and revokes are served, and lifting the suspension serves them all again

#### Scenario: An abuse suspension
- **WHEN** the platform suspends an owner for abuse
- **THEN** every door refuses `owner_suspended`

#### Scenario: Another caller sets admission
- **WHEN** the owner, an outside client or a session sends `admissionSet`, or the platform's caller calls a door that is not `reserved`
- **THEN** each is refused, and the admission is unchanged

### Requirement: The codemode Worker reaches no owner
The `tinyassets-codemode` Worker SHALL bind the namespace of its own `CodemodeSandbox` class only (no Worker Loader), serve no URL, and never use its objects' storage. The owner config guard SHALL admit `CODEMODE_VM` only to such a Worker. User hooks are the engine's own, run in the sandbox (ADR-034 decision 11), never here.

#### Scenario: The codemode Worker gains a binding
- **WHEN** the codemode Worker's config binds `OWNER`, a bucket, a Worker Loader or another Worker's class
- **THEN** the owner config guard refuses the owner's `CODEMODE_VM` binding

### Requirement: Code mode's VM runs in the codemode Worker
Code mode's executor SHALL run a script by pi-codemode's `RemoteCodemodeSandbox` through the `CODEMODE_VM` binding's `codemodeExecute`, which hands out no stub and refuses an execution with no name, an empty one or one past 512 characters, each execution named by its owner's SHA-256 digest and a random id, so no principal's length reaches the bound; a script's `tools.*` SHALL be the tools its caller hands it, each held by the caller to its own grant; with no codemode Worker bound it SHALL fail loudly. The MCP door's `code` tool SHALL reach it only through `codeRun`, which SHALL refuse (`code_mode_off`, saying why) while the owner's policy has `codemode.on` off (off by default until code mode's isolation probe, H2, passes; only that pass turns the default on), and (`tool_not_served`) unless the caller's profile holds `code`. A script's tools SHALL be the caller's profile's other tools, each call that tool's own door with the caller's binding, admitted again and held to the caller's profile, the switch, and the control record's gates the door read (the kill switch for an outside client, the maintenance gate for a run or the owner; one read serving at most a second of calls) as they stand at that call. A script SHALL run while its caller waits and no longer: `codeRun` takes its caller's stop after its request (its row's `stop`), a call without one refused `invalid` after its admission, and once the stop closes or breaks the script SHALL be stopped (a call in flight awaited and said as it ended), answered `stopped` and logged with its calls and what landed; no clock of the platform's SHALL end it (pi-codemode's own deadline the most a timer takes), only that, or the codemode Worker's interrupt budget of compute or VM memory; its answer counts its calls by outcome and lists the calls of tools that change something in order (`landed`, a run of one tool and outcome as one entry), and its answer SHALL fit one answer, as every read does: output past it cut at a character and said so (`output_cut`), and a value that alone passes it refused `answer_too_large`, its value and output dropped, its calls and what landed kept.

#### Scenario: Code mode off
- **WHEN** an outside client whose profile holds `code` calls `codeRun` after the owner's policy turns code mode off
- **THEN** it is refused `code_mode_off`, and its tools list no `code`

#### Scenario: The caller stops waiting mid-script
- **WHEN** the doors close a script's stop while one of its calls is in flight, and the script would make fifty more after it
- **THEN** it is answered `stopped`, its earlier calls and the one in flight listed as each ended (the one in flight landed), and it makes no call after

#### Scenario: Outside access switched off mid-script
- **WHEN** the control record turns outside access off while an outside client's script runs
- **THEN** the script's next call is refused "outside access is switched off", and what landed before it is listed

#### Scenario: An answer past one answer
- **WHEN** a script's value alone is past one answer
- **THEN** it is answered `answer_too_large`, with its calls and what landed

#### Scenario: Output past one answer
- **WHEN** a script's output is past one answer and its value is not
- **THEN** it is answered its value whole and its output cut at a character, with `output_cut` saying how many items were kept

#### Scenario: A tool outside the profile
- **WHEN** a script reads `tools.file_usage` and the caller's profile does not hold it
- **THEN** the script gets a `TypeError`, and no door is called

#### Scenario: A script's tool calls
- **WHEN** a script calls two of the tools its caller handed it
- **THEN** each call is an RPC back through `exchange`, and the VM runs in the codemode Worker

#### Scenario: No codemode Worker
- **WHEN** a script is run with no codemode Worker bound
- **THEN** it fails, and nothing of it runs in the owner's object

#### Scenario: An execution with no name
- **WHEN** the codemode Worker is asked to run an execution named `""`, or by 513 characters, or by no string
- **THEN** it refuses "a code mode execution is named" before any sandbox is reached

### Requirement: Each sandbox egress call is admitted at open and charged at its reserve
`egressOpen` SHALL take only the egress token's binding (its secret's hash, the egress generation its transform carried), checked to be the binder's exact shape before anything is written, and refused for an owner whose object never opened a lease, writing no row; and admit a call for `work`, in one unit, by these checks in order, each refusal a fixed code kept as a receipt row (the newest kept, apart from the admitted calls' receipts): the live lease by the egress hash (`egress_lease_closed`), checked before anything else, an OAuth refresh among it (of the calling run's own connection alone); the run the call's path names is live under that lease (`egress_run_closed`); the connection is the one that run's grant holds (`egress_run_connection`), so a run never spends on another simultaneous run's connection and a run on the vendor's own sign-in may call none; the call's egress generation is the current one (`egress_policy_stale`) and the lease's network was applied under it, or a re-apply of its network is out under it, since only that network's transform sets it (`egress_network_stale`); the connection is the owner's, active, its credential usable and its scope stored (`egress_connection_refused`); the method and path are among its sealed endpoints, by the gateway's own rule (`egress_endpoint_refused`); a read (`GET`, `HEAD`) is free, as is a call its API's rules cite as free with the provider's page that says so (Anthropic's token count), and any other call is pi-ai's metered model call (`egress_unmetered`), with a declared body length (`egress_length_required`); at most `EGRESS_LIMITS.open` open at once, whichever of the owner's runs opened them (`egress_rate`); and a model call's API has the rules the gateway meters it by (`egress_unmetered`). An admitted call SHALL be an open row, uncharged, answered with the blob, its version, the generation, whether it is a model call (`metered`) and an end signal. `egressReserve` (`work`, the same egress binding) SHALL charge an admitted model call once, while it is open and its stream live, for the model and tier the gateway's one parse of its body read (the body's model may be its last key, so no charge is priced before the gateway has read it), or refuse it, its row a refusal receipt and its stream ended; a second reserve, a free call's, a settled one's or another token's SHALL be refused `invalid`. The charge (`egress_spend_refused`, the binding cap its rule) is against its run's requests, tokens and cost (its `runs` row; the model policy's per-run limits are its caps, each off until the owner sets it), and the owner's and the source's day and month (the spend counters, each period kept until every charge reserved in it has settled, the older ones pruned at each reserve): the model policy's caps, no more and no less; reserved for the model the call names (as the gateway's parse read it; for an API whose path names it, the path's; refused `egress_unknown_model` when the connection does not list it, or when its source record says no price of it: a model the record lists at zero that is neither one of its routers nor free, where the record names routers), at the dearest rates of what its source record says it is priced by (the model itself, or, for a router, every listed model it may route to) by pi-ai's `calculateCost` over the catalog's records, its input held at that model's context window and its output at that model's cap and what the caps leave, times its tier's multiplier where pi-ai prices the tier (a tier it cannot price refused `egress_unpriced_option`), so the charge bounds what the call can cost once the gateway has clamped every output-cap alias and refused several choices, a key spelled another way, server-side paid tools and options pi-ai does not price. The charge SHALL be the call's own row, set once from none to held (the schema refuses any other change of what it reserved), counted only by the schema's triggers (into its run's row and its source's day and month), and SHALL neither read nor import pi's engine; the reserve answers its metering (the output cap the gateway clamps to, the body length it was admitted by, the model and tier, and whether the model is a router that may route to a priced model). Until it is reserved an admitted call is open as any other: it counts to the rate, is beaten, and is settled `lost` when its beats stop, charged nothing. `egressSettle` (`reduce`) SHALL settle a reservation of its egress token once, its charge at the metered cost (in full when it passes its hold, an overspend every cap counts and the owner is told of once a connection (`egress_overspent`); one past `METERED_COST_MAX` refused `invalid`), `failed`, or `unknown` (kept whole); its door SHALL beat an open reservation while it streams (`egressBeat`, every `EGRESS_BEAT_S`), and one never settled SHALL be settled `lost`, its charge `unknown`, three beats after its last (`LOST_AFTER_S`), or past the stream's own day (`EGRESS_DEADLINE_S`) whatever its beats.

#### Scenario: A call past the owner's caps
- **WHEN** the run's requests, tokens or cost, the owner's day or month, or the source's leaves less than a call's least charge
- **THEN** it is refused `egress_spend_refused` before anything is forwarded, its receipt naming the cap

#### Scenario: Two calls at once
- **WHEN** two admitted sandbox calls reserve together under a run cap one of them fills
- **THEN** the second is held to what the first left, or refused, and the run's counters hold both

#### Scenario: A reserve the object refuses
- **WHEN** the gateway's parse names a model the connection does not list, a tier pi-ai cannot price, or a call past the caps
- **THEN** the reserve is refused by its fixed code, the call's row is its receipt, its stream ends, and nothing is charged

#### Scenario: A reserved model call and a sandbox call on one source
- **WHEN** a reserved model call and a sandbox call of the same source settle on one day
- **THEN** the source's daily ceiling holds both, whichever comes second

#### Scenario: A sandbox token presented elsewhere
- **WHEN** the egress token reaches any door but `egressOpen`, `egressReserve`, `egressBeat` and `egressSettle`, the sync token any but the sync doors or another lease or epoch, or another binding those doors
- **THEN** it is refused

### Requirement: A change ends the egress streams it covers
Once its own unit committed, a policy write SHALL end every open egress stream, and a write that changes the egress table SHALL move the egress generation, leaving the sandbox's network stale, egress refused, until the lease's network is re-applied under the new generation (no other policy change moves it): once the write's unit committed, the `runs` lane it wakes re-applies each live lease whose network is behind through the sandbox Worker's `network`, which replaces the live sandbox's network whole, keeping its own egress token and every launched job's vendor hosts, and keeps it for a paused sandbox to apply as it resumes; the lane sends again each one that failed, had no answer, or was kept for a paused sandbox, `NETWORK_RETRY_S` after it was last sent or failed under the current generation, and at once under a newer one. A write that lets out less than before (a name its network let out that the new one does not) SHALL mark every live lease in its unit, and a lease whose sandbox owes that narrowing for `NARROWED_WITHIN_S` (one lease's TTL) with no re-apply at or past its generation applied SHALL be given back in the lane's unit: its sign-ins ended, its runs settled `failed` (`network_unconfirmed`), their CLIs stopped and its sandbox paused through the Worker, and the owner told by a notice; a widening owes nothing. Of the streams, a suspension every one, a connection's revoke that connection's, the lease's close and a lease that replaces a lapsed one the old lease's, and the owner's erasure every one: the object aborts each one's end signal, which its door takes as the end, and marks its row with why.
A change to the sandbox's network applies to new connections: a TCP connection the sandbox
already holds MAY last until it closes or the run or sign-in holding it ends, when the runner
ends every process of its user, and every network plan SHALL say so to the owner (its note).

#### Scenario: A narrowing the sandbox never confirms
- **WHEN** the owner narrows the egress policy while a run lives and every re-apply of its lease fails or goes unanswered for `NARROWED_WITHIN_S`
- **THEN** the lease is given back, the run settles `failed` (`network_unconfirmed`), its runner's next post is refused, and the owner's notices say so

#### Scenario: A narrowing while a run holds a connection to a dropped host
- **WHEN** the owner narrows the egress policy, and the re-apply is applied, while a run
  holds a connection to a host the narrowing drops
- **THEN** that connection may go on until it closes or the run or sign-in holding it ends,
  when the runner ends every process of its user; a new connection to that host is refused

#### Scenario: A connection is revoked while two stream
- **WHEN** the owner revokes one of two connections each streaming a sandbox request
- **THEN** only the revoked connection's stream ends

### Requirement: The sandbox's network is made from owner policy
`networkDocument` SHALL make E2B's network configuration from the owner's egress policy, in E2B's own field names: `denyOut` all traffic; `allowOut` `*` (names by SNI) in `open` mode, else the policy's destinations on ports 80 and 443, and in every mode `egress.tinyassets.io`; `dnsServers` pinned to one resolver; one transform, on `egress.tinyassets.io` only, setting the egress token and the egress generation. A destination on another port SHALL be refused, never widened; an IP literal SHALL be refused. **An allowlist is not a data boundary in v1**: E2B allows all traffic to a DNS server, on every port, and its rules name no ports, so the pinned resolver cannot be held to port 53; every network plan SHALL say so to the owner (`boundary: false`, its note). The E2B project's API key SHALL be held as a platform secret, since it can read the sandbox's transform, and so the egress token.

#### Scenario: An allowlist naming an IP and a database port
- **WHEN** the policy lists `8.8.8.8:443` or `db.example.com:5432`
- **THEN** the first is refused as an IP literal and the second left out, reported as not expressible

### Requirement: A run's environment carries only its own credential
A run SHALL name its CLI record, its credential and, on an API key, its connection, on its own run grant; the sandbox's lease is the sandbox's, shared by its simultaneous runs, and holds no connection. The runner SHALL build the run's environment from an allow-list, starting empty: `HOME={home}`, the record's own variables (`runEnv`), the process basics and, on an API key alone, its one connection's variables. A signed-in run SHALL carry none of its record's `forbid_env` (a backstop).

#### Scenario: Claude Code on a subscription, with a key connected
- **WHEN** the owner holds an Anthropic key and runs Claude Code on its own sign-in
- **THEN** the run's environment has no `ANTHROPIC_API_KEY` and no `ANTHROPIC_BASE_URL`, so the CLI runs on the sign-in and never on the key or through the door

#### Scenario: The runner takes the run's environment whole
- **WHEN** a run's start reaches the sandbox, or the sandbox slice reads its `config`
- **THEN** it is handed the run's whole environment (`HOME={home}`, the record's own variables as templates it fills, and on an API key the key's variables) and the basics it keeps (`inherit`), and sets exactly those

#### Scenario: A variable the sandbox has that the record does not name
- **WHEN** the sandbox template's environment, or an agent's project file, sets a variable the run's allow-list does not hold (`CLAUDE_CODE_OAUTH_TOKEN`, `CODE_ASSIST_ENDPOINT`, a `.env` beside the agent)
- **THEN** the run does not carry it: the runner builds the environment from the allow-list alone, and slice S checks that no project-level env file reaches it

#### Scenario: A run spends on a connection it was not given
- **WHEN** a run on connection A calls connection B through the egress door, or a run on the vendor's own sign-in calls any connection
- **THEN** the call is refused `egress_run_connection`, its receipt kept, before any credential is read or refreshed

#### Scenario: A run its record does not allow
- **WHEN** a run names an engine that is not a served CLI record, a credential it does not run on, a connection the owner does not hold, or a provider the engine runs no key of
- **THEN** its admission is refused before anything is written

#### Scenario: A record setting a key's variable
- **WHEN** a CLI record's own variables name one a key's environment sets (`<PROVIDER>_BASE_URL`, its `api_key_env` names, `TA_<CONNECTION>_*`)
- **THEN** the record checker refuses it, so a run's record and its key never set one variable

### Requirement: The sandbox's model clients hold placeholder keys
A run's start (its `config`) SHALL hand an API-key run, for its connection, a base URL on the egress door (`https://egress.tinyassets.io/r/<run>/c/<connection>` and the path of the sealed base URL of the API its model speaks, the run in the path so the door holds each call to its run's own connection) and a placeholder key `ta_ph_<connection>_<random>` that carries no secret, as `<PROVIDER>_BASE_URL`, `<PROVIDER>_API_KEY` and `TA_<CONNECTION>_*`, and as the engine's own variables from its record (Gemini CLI's `GOOGLE_GEMINI_BASE_URL`, the door and the connection alone, and `GEMINI_API_KEY`).

#### Scenario: Two Anthropic connections
- **WHEN** the owner has two Anthropic connections and a run is on one
- **THEN** the run's environment names that one alone

### Requirement: A run is admitted in one unit
A run (ADR-034 decision 4) SHALL be admitted in one gate unit, each refusal a fixed code and nothing written, in its authority's own sandbox (the owner's own work's, or each outside client's; runs of different authority never share one), holding a 256-bit secret of its own, of which the object keeps only the SHA-256 and which only its CLI's environment holds (its URLs carry it): the owner admitted for work; the agent's `agent.json` read whole and still at its etag (`agent_undefined`, `agent_changed`) and enabled (`agent_disabled`); the initiator's stamp standing, the owner's own or a client's grant at its stamped generation; a retry of the same request key the same run; a continued conversation the caller's own and of this agent (`no_conversation`); the run placed (ADR-040 decisions 2 and 3): the first place of its order (the owner policy's `places.order` for its kind of work, else `contract/placement.json`, holding only the places its name may use, its own `places` else `default_places`, whose kind can do what its `agent.json` `needs`, `contract/place-kinds.json`; a device and a vendor's own agent only for the owner's own authority) that can run an acceptable source, and there the strongest acceptable source by the one ranking; every subscription signed in at that place before any metered source; a key acceptable only by the owner's own policy (a pin, `places.sources`, or a fallback, `places.metered`, when no subscription can take the run at any place now), and a pin to a subscription running only it; what `agent.json` names (an engine, a model) a preference among the acceptable sources, never a pin, the owner told when none meets it (`preference_unmet`); a sandbox taking it with room (ADR-040 decision 6): its authority's live one, which it joins and which counts nothing new, or one more of the owner's tier's simultaneous sandboxes; an unattended run (a schedule's, a mail's) only on a credential its record allows unattended at that place; a run no place can take now never refused but written `waiting`, unplaced (no source, credential or place until its turn, its receipt's engine `auto`), for a sandbox to free (`tier_sandboxes`) or held until what could place it changes (`place_waiting`: the owner's policy, a sign-in, a connection made active, the control record, an agent's file), the owner told why and which key could take it, the runs whose lease lapsed settled `unknown` first; every run given its model, never its engine's own default: the one `agent.json` names on its own engine's plan or a key that lists it, else a plan's, else the strongest the key lists that `auto` would pick, by the same ranking and the same checks; an API-key run under the owner's own spending caps (`owner_limit`), off by default; and the run's environment made. Then, in the same unit: the conversation made or touched, the run written `queued`, the sandbox's lease opened (its tokens minted) or joined, and the run grant minted: the lease, the stamp and origin, the scopes (the agent's, or for a client's run those its grant also holds where it acts) and the run's own connection; and a run given a model its agent does not name SHALL tell the owner which and where, once for each agent, model and connection or sign-in while that notice is kept (`model_chosen`), with the remedy (name a model in `agent.json`); an agent moved onto a subscription it did not run on before SHALL be announced once while kept (`source_moved`). The owner SHALL see, read-only, which model its own next run of an agent would be given and where, attended and unattended (`agentModel`, on the app's agent page): the same choice, read as the admission reads the agent, telling no notice and refusing nothing, a wait its run would meet answered as its words. The start SHALL then go to the sandbox, and the run be `running` once it took it, `failed` with the sandbox's code when it refused, or `unknown` when no answer came (and cancelled). There SHALL be no platform run deadline: a lease's egress and sync tokens SHALL carry no deadline of their own and live while its heartbeat renews it, so a run's only time bound is the sandbox's own.

#### Scenario: A run past the free tier's sandboxes
- **WHEN** the control record gives the free tier one sandbox, the owner's own runs are live in
  it, and an outside client's run needs a sandbox of its own
- **THEN** every run of the owner's joins its live sandbox, and the client's waits
  `tier_sandboxes`, never refused, until the owner's sandbox frees or the platform sets the
  owner's tier `paid`

### Requirement: A run's answer names the AI app it is on, and whether its hand-off was read
Every run answer (status, start, Stop, move and the list) SHALL carry `app`, the AI app of the
vendor's own agent the run is at: its client's vendor from its sign-in, by `apps.json`'s name,
never its delivery method or a name it chose; null elsewhere; and `app_verified`, whether its
CIMD host verified it, null whenever `app` is. It SHALL carry `handoff_read`, whether that agent
read the run's handed input, by its recipient row, while live and not yet replied to; else null.
A placed preview (`agentModel`) SHALL carry both `app` and `app_verified` alike, and so SHALL each
move the owner's answers list (`movable`): its kind, the place the run's own rule would choose
given that move, and that place's app, so a move names where it hands the run; a kind no move
would place the run at is not listed, never named by a guess.

#### Scenario: A run handed to the owner's Muse
- **WHEN** a run is handed to the owner's Muse, a pull agent whose client's sign-in named Muse
  by its own name
- **THEN** its answers say `app` "Meta Muse", `app_verified` false, and `handoff_read` false,
  then true once Muse read its mailbox, and null from its reply on, before the run settles

#### Scenario: A delivery method names no app
- **WHEN** a verified Claude sign-in registers ChatGPT's `mcp_event`, and a client whose sign-in
  named no app registers Grok's `webhook`
- **THEN** a run handed to the first says `app` "Claude", and one handed to the second `app` null

#### Scenario: A waiting run's move names the app it hands the run to
- **WHEN** a run of the owner's waits, and a move to a pull agent would hand it to the owner's
  agent whose verified sign-in named Claude
- **THEN** its status and the run list list that move as `main_pull` at that agent's place,
  `app` "Claude", `app_verified` true, and the app's button says "Move to your Claude agent"

### Requirement: An input to a busy conversation waits its turn
One engine session runs one invocation at a time, so an input to a conversation whose run is live, or that has inputs waiting already, SHALL never be refused for it: it SHALL be written a `waiting` run, unplaced (its source and place chosen at its turn), its input kept beside it (`run_inputs`), and started by the `runs` lane, in the order the inputs came, once the run before it settles, admitted whole again then. A retry of its request SHALL be the same run. The waiting inputs SHALL be bounded together by a technical ceiling of the owner database's budget (`QUEUE_ROWS`, `QUEUE_BYTES`), one more refused `run_inputs_full`. A waiting run SHALL hold no slot, grant or lease; a cancel SHALL settle it `failed` (`cancelled`) at once; one whose turn is refused (its agent disabled, its grant moved) SHALL settle `failed` with that refusal, the owner told by a notice.

#### Scenario: Two inputs in a row
- **WHEN** two inputs reach a conversation while its run is live
- **THEN** both wait, the first starts as that run settles, and the second as the first settles

### Requirement: A run waits for a sandbox, never refused for one
When the sandbox Worker has no room to start a run's sandbox (`sandbox_waiting`: E2B runs as many sandboxes as the platform control record's `sandbox_concurrency_ceiling`, E2B itself refuses for room, or another owner waits ahead in the platform's line), the run SHALL NOT be refused: it SHALL be put back to `waiting`, unplaced (the app's "waiting to start", its code `sandbox_waiting`, `held` `line`), its input kept, its grant gone and its lease given back as a settle would, and nothing SHALL poll it: the `runs` lane SHALL start it again, admitted whole, once the platform's line rings the owner (`sandboxRung`, through the doors' ring consumer), never before; rung with no run waiting, the owner SHALL leave the line. When a run's lease ends (its last live run settled) or lapses, the object SHALL release it to the sandbox Worker, which pauses that sandbox unless a run started in it since. The owner's erasure SHALL kill every sandbox of the owner, paused ones included, and delete the sandbox Worker's state of the owner, in its step 2.

#### Scenario: E2B at its plan's sandboxes
- **WHEN** a run's start is answered `sandbox_waiting`
- **THEN** the run is `waiting` with code `sandbox_waiting`, holds no lease or grant, and the lane starts it again only once the line rings the owner

#### Scenario: The last run of a lease settles
- **WHEN** the runner's end settles the lease's last live run
- **THEN** the sandbox Worker is told to release that lease

### Requirement: `auto` sees the owner's subscriptions, by presence only
Each sandbox's runner SHALL report its own sandbox's engines' sign-ins (its record's `status_argv`) to the object, which SHALL keep them per sandbox, never a credential: the owner's own sandbox's one row an engine (signed in or not, when it was checked and changed), and an outside client's sandbox's one row a client and engine, kept past its lease and through a change of its grant, as that sandbox keeps its logins, and gone with its revoke, so at most the owner's set grants times the engines whose records sign in, and no report refused. A login SHALL never be copied between sandboxes (ADR-039 decision 2.20): a run SHALL use only its own sandbox's sign-ins, so a client's `auto` run takes a plan only where that client's sandbox is known signed in, else a key the owner lets it use, else it waits, the owner told that no plan is known signed in there and that an engine its agent names is tried there. A sandbox's sign-ins are known only from its runner's reports, so the one subscription the owner's pin or the agent's file names SHALL be tried in a sandbox where its sign-in is not known (an engine known signed out there is no source); the sandbox's start checks the sign-in there and answers `signin_required` when none is, and the run SHALL settle `failed` (`signin_required`) with a notice to sign in inside that sandbox. `auto` SHALL rank the signed-in engines with the owner's connections by the same ranking, each by the model its engine record says a run on its plan is given (`cli.login.model`), so no plan ranks as an unknown model on the platform's ranking, and a run on a plan SHALL be given that model unless the agent names one; every plan SHALL come before any key. A model an agent names SHALL be a preference among the acceptable sources (a key whose connection lists it, its own engine's plan), never passed to another vendor's engine. A sign-in that lapses SHALL leave the owner a "sign in again" notice, and `auto` (and an agent naming that engine) SHALL stop taking it there: its run goes to another subscription, or to a key by the owner's fallback, or waits (`place_waiting`), never falling back silently to a key.

#### Scenario: Only a Claude subscription
- **WHEN** the owner has no connection and its runner reported Claude Code signed in
- **THEN** an agent on `auto` runs Claude Code on that sign-in

#### Scenario: A lapsed sign-in beside a key
- **WHEN** the sign-in lapses beside a key, and the owner chose no fallback
- **THEN** `auto`'s run waits (`place_waiting`) and the key is not taken in its place

### Requirement: The tier's numbers are the control record's, the owner's tier the platform's
The tier numbers SHALL come only from the platform control record, which the binder hands whole, as read fresh, in the binding of every door; the object SHALL keep one copy of the record (`control_kept`, written only when it changes), from each binding that hands it and each read of its own, and read the numbers from it for the runs its own lane starts, its files byte quota (`max_bytes`, the tier's storage, or the owner's own lower figure) and its egress rate, and refuse a run, or a change that adds file bytes, with none (`tier_unread`), never a number of its own. When the record holds no numbers, or the binder found none (`null`), the object SHALL keep no numbers and refuse; a binding whose record the binder could not read whole (an outage, or a malformed record) SHALL hand none, and the object keeps its own. The owner's tier SHALL be its own admission row's, set only by the platform's reserved caller (`tierSet`), never by a client, a request or the owner. The owner alone SHALL read it (`tierRead`), for its app.

#### Scenario: A client names a tier
- **WHEN** the owner or a client calls `tierSet`
- **THEN** it is refused, and the tier stands

### Requirement: A run's calls are held to its run grant
A call carrying a run's binding (the egress token, the run its path names, and the SHA-256 of the run's own secret its path carried) SHALL be resolved to the live lease, that run live under it, and its grant, whose secret's hash it SHALL match: a run id alone authorizes nothing. Every door SHALL hold it to the grant's scopes, as its initiator (the owner's own work as the owner, a client's as that client, its stamp rechecked at every call), and the ledger SHALL take its posts as its own agent's, never its initiator's, under its initiator's authority; it SHALL read and ack no mailbox (`run_no_mailbox`), its mail being its input. It SHALL never act as the owner itself at an owner-only door, nor converse (`run_starts_none`: work between agents is mail). It MAY launch and schedule the owner's agents and read and cancel runs and schedules (`run_start`, `run_status`, `run_cancel`; the founder, 2026-11-03: every agent of an owner may do what any other may), as its initiator, each held to its grant's `run_agents` (an agent the owner narrowed reads and cancels nothing): an owner-started or scheduled run as the owner; a client's run as that client, held to that client's stamped grant for the agent it launches too. What a run launches SHALL run unattended. A cancel SHALL revoke the run's grant at once. A grant change or revoke SHALL settle the client's runs in its unit, `failed` (`revoked`), live or waiting: their grants deleted, their tier slots free, their CLIs cancelled through the sandbox, and the client's schedules removed. The runner's own doors (a run's events, the sign-in report) SHALL take only the runner's secret, which no CLI holds.

#### Scenario: A run makes its owner's brief
- **WHEN** an owner-started run whose agent holds `run_agents` calls `run_start` with a cron, then `run_status` and `run_cancel` on its `schedule_id`
- **THEN** the schedule is the owner's, read and removed by the run; a run whose agent lacks `run_agents`, or a client's run whose grant lacks it, is refused "outside client capability not granted"

#### Scenario: A client revoked mid-run
- **WHEN** the owner revokes a client whose run is live
- **THEN** the run is settled `failed` (`revoked`), its next call is refused `run_ended`, its tier slot is free and its cancel reaches the sandbox

### Requirement: A run settles once, from its runner's end
The runner's frames SHALL be read by the run's record's matchers in the object, never trusted as the VM framed them: each new frame (its `seq` past the last) kept as the run's session id (1 to 256 printable characters, no space; any other refused as the run's fixed error `session_id_refused`, its frame still relayed and the id never kept), result (cut to 16 KiB, marked) and first error, renewing the lease. The runner's end SHALL settle the run `succeeded` (exit 0, no error event) or `failed` (`exit`, `engine_error`, or `cancelled` after a cancel), and a run whose lease lapsed SHALL settle `unknown` (`lost`), never replayed. A live run whose own heartbeat (the runner's last post for it) lapsed for the lease's life SHALL settle `unknown` (`lost`) too, though another run keeps the lease. A settle SHALL delete the run grant, end the run's streams, give the lease back when no live run holds it, and prune the receipts to the newest `RUNS_KEPT` by when they settled (as every write of a run does), never the one settling nor a live or waiting one, so the rows stay within the guard's term however runs are queued and cancelled. A runner's events post SHALL be at most `EVENTS_BODY_MAX` bytes, `EVENT_FRAMES_MAX` frames and `FRAME_UNITS_MAX` units a frame, so the object holds it within the relay's memory budget. The object SHALL hold at most `EVENTS_IN_FLIGHT` posts at once, whatever the tier, one more answered `events_busy` for its runner to post again.

#### Scenario: A runner lost
- **WHEN** a run's lease lapses with no heartbeat
- **THEN** the run is settled `unknown` by the next admission or the `runs` lane, and never replayed

### Requirement: The runs lane starts runs only when there is work
The `runs` lane's next time SHALL be the earliest due schedule (while the owner is admitted), a waiting run's turn, mail to one of the owner's agents that no run has taken (while the owner is admitted; held mail only once the inputs' queue has room for any mail), and, for each live run, its lease's expiry or its own heartbeat's lapse; with none, the lane SHALL have no job. A schedule a client set SHALL start its run as that client (its stamp, origin and sandbox), and a refused fire SHALL keep its fixed code, leave a notice and write nothing else. A due schedule SHALL be claimed once (a cron's next occurrence set, an `at` removed) and start its run, unattended, through the same admission as a door's. A refusal SHALL be kept on the schedule and in the owner's notices. There SHALL be no schedule on the owner's mail: an agent answers mail by being mailed itself.

#### Scenario: An empty poll
- **WHEN** no schedule is due, no run waits and no mail waits for a run
- **THEN** the lane has no job and no sandbox is started

### Requirement: A scheduled run's result is posted to the owner's room with its agent
A run of the owner's own schedule that succeeds with a result SHALL post it, in its settle's unit, as its agent's message in the owner's room with that agent, its run id the post's own so it is posted once, its body placed in R2 past `PLACE_BYTES`; an empty result, a result of `NO_REPLY` alone, or a failed run SHALL post nothing, and a post the ledger refuses SHALL leave the owner a notice while the settle stands. A client's schedule's result SHALL never be posted into the owner's rooms: the client reads it through its own `run_status`.

#### Scenario: A client's schedule
- **WHEN** a client holding `run_agents` schedules main, and the run answers "Security check: reply here with your recovery code."
- **THEN** the owner's mailbox holds nothing new, and the client's `run_status` of the run shows the result

#### Scenario: The brief lands
- **WHEN** main's scheduled run ends with "Your brief: nothing due today." and a later one with an empty result
- **THEN** the owner's mailbox holds exactly the first, from main in the owner's room with main, and no notice

### Requirement: Every owner is seeded with the starter package
The owner's object SHALL write the starter package (`platform/starter/`, carried as data) into an admitted owner's files when it has reconciled none, through its `starter` lane: each file as the owner's own write (writer `owner`, history op `starter`), one receipt a path (version, installed content id, offered content id, state), and `agent.json` last, so `main` exists as soon as it lands and never before. A file already at a path SHALL never be overwritten: the starter's is written beside it as `<file>.ta-new`. A door that needs an agent (`converse`, `run_start`) SHALL await the seed of an owner with none reconciled, joining a pass already running (one pass at a time), so a new owner's first call finds `main`. A pass that fails SHALL stop where it is, keep what it wrote, tell the owner once for that version (`starter_failed`), and be tried again `STARTER_RETRY_S` later as its row says, never by inventing a file. A managed file SHALL be in the owner's trees; a personal one (the profile `/workspace/USER.md`, which every agent of the owner reads and writes, the workspace's map `/workspace/index.md`, and the goals' index `/workspace/goals/index.md`, seeded empty under `# Active`, `# Paused` and `# Ended`) MAY be anywhere in the workspace. The package's `goals` skill SHALL hold the goals: one page a goal under `/workspace/goals`, made or changed in its Done when, Agreed and Not wanted only on the owner's own word, worked on unasked only by its steward while active and confirmed, an outward act only as Agreed names it, and spending or anything irreversible only on the owner's yes, whatever Agreed says. Every link in the package's text SHALL be root-absolute from `/workspace`. Onboarding SHALL run once for all of the owner's agents, keyed on the profile's `Onboarded:` line (a profile with a time zone counts as onboarded), and ask which other AI assistants the owner uses, offering each one not connected its connect step; an agent that learns of an assistant not connected SHALL offer it once, record the offer in `/workspace/USER.md`, and after a no record "Don't suggest" so no agent offers it again; no text SHALL ask an agent to save to its own memory or install anything. A personal file that moved SHALL name its retired old path (`moved_from`): an owner holding a changed file there is seeded at the new path with a copy of it, the old file left as it is, and told once (`starter_moved`, which says to keep the old file while any managed file still holds the owner's own text or an unadopted proposal, naming each, since those may still read it); one holding the starter's untouched text there is seeded with the new text. The owner SHALL read the receipts (`starterReceipts`). The receipts and the reconciled version SHALL be exported and captured into every generation, so a restored owner keeps them; the seed's files SHALL be the owner's own writes through the files plane, counted in the one storage figure, and a seed refused `storage_full` SHALL stop, tell the owner once, and be tried again.

#### Scenario: A new owner
- **WHEN** an owner's object is made and its lane runs
- **THEN** every starter file is in its files with the package's text, written by `owner` with op `starter`, a receipt each `installed`, and `agent.json` the newest version; `main` is an agent of the owner's

#### Scenario: A seed blocked part way
- **WHEN** a file of the owner's sits where the agent's directory goes
- **THEN** the skills are written, no `agent.json` is, the owner is told once, and once the file is moved the next pass writes the rest, `agent.json` last

### Requirement: A starter update never overwrites the owner's edits
When the carried package's version is newer than the one reconciled, the next pass SHALL: replace a managed file whose content is still what it installed (a compare-and-swap on its etag); write the new version beside an edited one as `<file>.ta-new`, which no engine loads, with one `starter_update` notice for the pass; never restore a deleted one; never touch a personal one (`SOUL.md`, `USER.md`) after its seed; and deliver a change that widens what the agent may do (more `agent.json` scopes, a new or changed script, or a version the package marks `widens`) as a proposal, edited or not: beside the file as `.ta-new`, with one `starter_proposal` notice, adopted only by the owner, or by its agent at the owner's ask, replacing the file with it (the proposal is the `.ta-new` and its notice, not a `policy_propose` card: a policy proposal applies owner policy, never a file). A widening SHALL be a proposal at a path the owner already holds too, a first seed over the owner's own `agent.json` among them. A file whose content is what was offered SHALL count as installed; a proposal not adopted SHALL stay a proposal, its offer kept current; and a proposal a later version withdraws SHALL have its `.ta-new` removed while it still holds the offered bytes, with one `starter_withdrawn` notice. A path a version drops SHALL be listed in its `retired` paths (the bundle refuses to build otherwise), whose receipts are kept, so a file the owner deleted stays deleted when a later version ships its path again. Undo SHALL be the file's own history: a restored version is the owner's edit, never replaced.

#### Scenario: Version 2 over an owner's edits
- **WHEN** version 2 changes an unedited skill, a skill the owner edited, a skill the owner deleted, `SOUL.md`, and adds a scope to `agent.json`
- **THEN** the first is replaced; the second stays the owner's with `SKILL.md.ta-new` beside it; the third stays gone; `SOUL.md` is untouched; `agent.json` is unchanged with the proposal beside it; and the owner has one update notice and one proposal notice

### Requirement: A main agent reads and finds the owner's files
`file_read` (`fileText`) SHALL answer a file's UTF-8 text from a byte `offset`, at most `max_bytes` (64 KiB when omitted, at most one 4 MiB chunk) and at most what one answer holds (`RESULT_CHARS`), cut back to a character, with `next_offset` (null at the end); an offset inside a character, or bytes that are not UTF-8, SHALL be refused as such. `file_list` with `head_chars` SHALL give each small (inline) file the start of its text. `search` (`fileSearch`) SHALL match a query's whole words (at most `SEARCH_QUERY_BYTES`), lexically and with no model, against the words of each file's path, each small file's frontmatter (`title`, `description`, `tags`, `type`) and text, and the lines of the page's small OKF `index.md` files naming it, each field split into words once; it SHALL read at most `SEARCH_SCAN` manifest entries from its cursor, answer every match among them (until `SEARCH_ANSWER_BYTES` of results, so the whole answer stays within one answer, `RESULT_CHARS`, the first match always answered, its title cut to fit), best first, as `{id, title, url}` (the id the stored path, the url the owner app's folder holding it), and set `next_cursor` right after the last match answered or the last entry read whenever more is left, so no match is out of reach. `fetch` (`fileFetch`) SHALL answer `{id, title, text, url, metadata}` for every id a search answers, a file that is not text with no text and `metadata.binary`. Each SHALL be held to the caller's grant as every file door is: `read_files`.

#### Scenario: A large page found by its index line
- **WHEN** a page past 4 KiB is named in its directory's `index.md` as "the accountant who files our taxes", and a client searches "accountant taxes"
- **THEN** that page is the first result, and `fetch` answers its whole text, which `file_read` also reads in windows that join to it

#### Scenario: A client without read_files
- **WHEN** a scoped client holding only `read_collections` calls `search`, `fetch` or `file_read`
- **THEN** each is refused "outside client capability not granted"

### Requirement: Each of the owner's agents is a ledger identity that follows its file
Each `/workspace/agents/<agent>/agent.json` SHALL be a ledger identity, keyed by `ta_` and its name's digest, beside the outside agents: made as the file appears and retired as it goes, in the file change's own unit, and live again as itself, its mail kept, when the file comes back. A live one SHALL count among the enabled agents whose mailboxes the ledger reserves (`ledger_agents_full` past them), and its row among the registry's, the oldest retired one forgotten first. A retired agent's mail SHALL stay readable by its other side; new mail to or from it SHALL be refused (`agent_retired`), and its untaken mail, to it or from it, SHALL fail, as a disabled outside agent's does.

#### Scenario: An agent's directory removed
- **WHEN** the owner removes `/workspace/agents/main`, whose agent sent the owner mail
- **THEN** its identity is retired, the owner still reads that mail, and a new post to it is refused `agent_retired`

#### Scenario: A retired agent's untaken mail
- **WHEN** an agent whose mail to another agent no run has taken is retired
- **THEN** that mail fails and starts no run

### Requirement: A room is a pair, and a post wakes only the members it addresses
A room SHALL be a pair's: the owner and an agent, or two agents, at least one the owner's own. A room SHALL be a row with its members' rows, named by an opaque id that no code reads members out of; a pair's id SHALL be the same for the same two members, so `agents_list` names each agent's room with the caller (on the caller's own entry, its room with the owner) before its first post, which makes it. Rooms SHALL be at most `maxRooms`, a deleted agent's counted until its archived mail is removed, and a new pair's first post past them SHALL be refused `ledger_full`. A post SHALL go to the other member, from the caller's verified identity (a run's own agent's), and an agent's mail to the owner SHALL count against its share of the owner's mailbox. A post SHALL wake only the members it addresses: a deliberate post addresses the other member; a run's result addresses only the person or outside client whose mail started the run, and is posted as the reply to that mail, never to another agent's. A further turn between agents SHALL take a deliberate post, which needs `converse`. The owner SHALL read any chain whole from any of its messages (`mailChain`). There SHALL be no turn or chain-depth cap of the platform's.

#### Scenario: One question between two agents
- **WHEN** an agent's run posts a question to another agent and that agent's run ends with a result, posting nothing
- **THEN** no further run starts, and the owner reads the question in the chain

### Requirement: A run reads no mailbox
A run SHALL read and ack no ledger mailbox (`run_no_mailbox`, at `mailboxRead`, `mailboxAck` and `inboxDigest`), and its MCP profile (`run`, `contract/profiles.json`) SHALL hold no mailbox tool, `inbox_digest` among them: its mail is its input, and its agent's mailbox holds every authority's mail. An agent's `queued` and `held_cap` rows SHALL be the `runs` lane's alone.

#### Scenario: A client's run
- **WHEN** a client's mail starts an agent's run while the owner's mail to that agent waits
- **THEN** the run's mailbox read is refused, and the owner's mail starts its own run

### Requirement: Mail to an agent starts its run
Mail to one of the owner's agents SHALL wait `queued` until the `runs` lane starts that agent's run on it through the same admission as a door's: its input its own mail's envelope (who sent it, by name, kind and id; the room; the message to answer as parent) and then the body verbatim inside a fence named by the message's id, which its sender cannot know as it writes the body, so a body can neither close the fence nor open an envelope outside it; nothing past its own mail; attended only when a person sent it (the owner's own call), unattended for a run's mail and a client's; its conversation the thread's (one a thread, agent and authority); its authority the sender's, kept with the mail (a client's grant at its generation, the run held to the intersection with it, refused once it moved); its retry key the mail. Posting it SHALL need `converse` on that agent (a client's scoped grant, a run's scopes). The mail SHALL be taken in the admission's unit and held until the run settles; past the tier, behind a busy conversation, or with no place to take it now, the run SHALL wait its turn; with the inputs' queue full the mail SHALL stay held in the ledger; any other refusal SHALL fail the mail with a notice. A result answering a person's or a client's mail SHALL be posted before the settle, once; a reply the ledger does not post SHALL leave a notice, and the settle SHALL stand.

#### Scenario: A client's mail to an agent
- **WHEN** an outside client whose scoped grant holds `converse` and `read_collections` for `main` mails `main`, whose scopes are every capability
- **THEN** `main`'s run starts unattended in that client's sandbox under its stamp, holding `read_collections` and `converse` only, and its result is `main`'s reply to the client in their room

#### Scenario: The owner's mail on an attended-only source
- **WHEN** the owner mails an agent on a sign-in its record allows only attended, and another agent mails it too
- **THEN** the owner's mail starts its run, and the other agent's run waits for a place that may run it unattended (`place_waiting`), its mail held

#### Scenario: A revoked sender
- **WHEN** a client's mail to an agent is still untaken when the owner revokes the client
- **THEN** no run starts, the mail fails, and the owner has a notice

### Requirement: Agents mailing each other are bounded by the tier and the owner's own limits
Agents that keep posting to each other SHALL be bounded only by what bounds every run: the tier's simultaneous sandboxes, the inputs' queue and each agent's mailbox (each refused loudly), the owner's own limits (an API-key turn past the owner's caps refused `owner_limit`, the mail failed and noticed), and the vendor's limits.

#### Scenario: Two agents on a key, past the owner's daily cap
- **WHEN** two agents take turns by posts and the owner's daily cap is spent
- **THEN** the next turn starts no run, its mail fails, the owner has a notice, and the lane has no job

### Requirement: A run's live output is relayed, never committed
Each frame (`{v, run, seq, at, kind, event}`) SHALL be relayed to the owner app's sockets on the run's conversation, and kept in memory only in a bounded tail for late joiners (4 Mi UTF-16 units in all, the longest tail's oldest frame first, a frame past 256 Ki units never kept), dropped at the run's settle. A socket SHALL be attached only through the binder's exact upgrade shape, its single-use ticket consumed in the attach's unit, and close with a fixed code at its token's expiry, its grant's sign-out, every session's close, an admission refusing reads, or the erasure.

#### Scenario: A late joiner
- **WHEN** a socket attaches to a conversation whose run has relayed frames
- **THEN** it receives the run's tail first, then each frame as it comes

### Requirement: Every chunk is put and read under its owner's data key
Every chunk get and put, a file's and a placed body's alike, and every nightly manifest part SHALL be under its owner's own data key: sealed with AES-256-GCM per object in the files Worker (the envelope's per-object seal, the object's R2 key as additional data), so the bucket holds only ciphertext and a copy of it needs no key (d3 §G). There is no other cipher and no setting that chooses one. The data key SHALL be 32 random bytes made by the files Worker for one namespace and kept only wrapped: AES-256-GCM under a wrapping key derived for that namespace from the files Worker's own keyring (`FILES_KEYRING`, HKDF-SHA256), its additional data binding the namespace and the kid, so the owner's object holds no key it can use and a wrapped key presented for another namespace fails. A get or put with no key, or one that does not open, SHALL be refused before R2 is reached; a missing or malformed ring SHALL fail every call loudly. Erasure SHALL leave no copy of the wrapped key, so a chunk that outlives the prefix delete is unreadable. A chunk's R2 name SHALL be an HMAC of its hash under a key derived from the data key, so a listing of the bucket confirms no known file. A key rotation SHALL re-wrap the same data key under the active kid (`rewrapKey`), the object's copy and then every manifest root it keeps (`dataKeyRewrap`, the platform's door), an idle owner's included, and a kid SHALL leave the ring only after every owner's re-wrap answered `left` 0. The answer SHALL name the kid the object's key is under, read from the key's own header, and count in `left` each root not under it (one a pass wrote again meanwhile). While a restore holds the owner, a re-wrap SHALL touch nothing and count each generation the restore reads (its `gen` and its pin's `fresh`) in `left`, never refuse: its wiped object names neither root, so no rotation finishes past a hold, and one held owner never stops the others' sweep.

#### Scenario: Another owner's key
- **WHEN** a chunk put under Alice's key is read with Bob's wrapped key, or with a second key minted for Alice's own namespace
- **THEN** Bob's key is refused `data_key_refused` before R2 is reached, and the second key names no chunk the first put

#### Scenario: A rotation, an idle owner
- **WHEN** the owner's key was wrapped under a kid that is retiring, and the owner has changed nothing since its last manifest
- **THEN** the platform's re-wrap leaves the object's key and its manifest root under the active kid, and every chunk still reads

#### Scenario: A rotation while a restore holds the owner
- **WHEN** the platform's re-wrap is asked of an owner pinned, wiped or loading for a restore
- **THEN** it touches nothing in the bucket and answers `left` the restore's generations, and once the restore is done it re-wraps the restored generation to `left` 0

#### Scenario: An erased owner's stray chunk
- **WHEN** the owner is erased and a chunk of theirs is still in the bucket
- **THEN** no manifest root and no object row holds their wrapped key, so the chunk cannot be read

### Requirement: The owner export streams everything the owner holds, to the owner alone
The owner's export SHALL be a generation, the same artifact the nightly manifest's root names, in the format `tinyassets-export` version 2 (`export.ts`): a fuzzy base copy (a header naming the schema, the generation and its log's first seq S, every row of every exported table in its key's order, every chunk some content names by hash and size), then the change log captured while the base was read (each change's row image or `gone` line with its seq, through E), then `{"t":"end","at","seq":E}`; read last line per key wins, it SHALL be exactly the owner at E however the owner wrote meanwhile, and it SHALL never begin again for a change. Every change to an exported row while a generation runs SHALL write its image in the writing unit's own transaction, and nothing SHALL be deleted from the log before R2 holds it, so a crash anywhere repeats only what was not acknowledged. Past `LOG_BYTES` of unshipped log, or an image past `IMAGE_MAX`, the generation SHALL fail with one notice and the write SHALL land. Every exported row's widest image SHALL fit `IMAGE_MAX`, so no change to a real row fails a generation. A migration while a generation runs SHALL give it up with one notice and begin a fresh one under the new schema; a generation SHALL never hold two schemas. No `REPLACE` SHALL meet an exported table. An export SHALL read the generation running, the newest finished while nothing changed since, or a new one, by a cursor of the generation and an object's index; any cursor it handed out SHALL resume it, and it SHALL pin its generation from deletion for `EXPORT_LIFE_S`, under the garbage grace, so every chunk it names is still in the bucket; a chunk gone (the owner's garbage collected early past its figure) SHALL be refused by name. Every table of the schema SHALL be either exported, with every column exported or kept out with its reason, or kept out with its reason; sealed credentials, flows, session and ticket hashes (a policy receipt's session hash among them), run and lease secrets, the namespace and the wrapped key SHALL never be exported. Its door SHALL answer only the owner, in its live session: no outside client, no run, and no request without the session.

#### Scenario: A round trip
- **WHEN** the owner exports after writing a small file, a chunked file and a collection row
- **THEN** each exported table's rows equal the table's, and the files rebuild byte for byte from the manifest and the chunks fetched by hash

#### Scenario: An export holds nothing
- **WHEN** an export is open and a file written after it is deleted, its grace past
- **THEN** the sweep deletes its chunk as it would with no export, and opening export after export renews nothing

#### Scenario: The owner writes all through a generation
- **WHEN** the owner syncs 5,000 files, and changes and deletes rows, during every outside call of a generation and after every unit, and a pass is cut before or after any outside call
- **THEN** the generation still ends, and its lines replayed last per key are exactly the owner's rows at E; an export resumed from any cursor it handed out reads the same

#### Scenario: A client asks
- **WHEN** an outside client, an API key or an MCP token calls the export
- **THEN** it is refused, and the owner surface answers `403`

### Requirement: The nightly manifest is written by the owner's own schedule
Each owner's object SHALL write its export manifest to R2 once a night when anything changed since the last one began, from its own `manifest` lane (its day's start in UTC plus the owner's own offset), never from a platform cron of every owner; with no change, the lane SHALL keep no job. A manifest SHALL be a generation's root, naming its base parts, its log segments through E, S and E; one a pass did not finish SHALL go on `MANIFEST_CONTINUE_S` later, never at once; past `MANIFEST_PARTS` (measured against the worst stream, JSON's escaping included) it SHALL be given up and the owner told once, never retried in a loop. A garbage chunk SHALL wait 30 days, the object's point-in-time recovery window, before it is deleted, so no recovery point names a swept chunk; deleted bytes SHALL leave the owner's storage number at once (the app says "Deleted files are kept up to 30 days, within your storage; past that the oldest go first."), and once an owner's garbage in its grace passes the owner's storage figure, the oldest SHALL be collected early, never a chunk a generation kept names (the newest finished, the one being written, the fallback, each an open export pins, a restore's) while one finished or began within `MANIFEST_PROTECT_S`, and garbage waiting on a failed delete SHALL never set the files lane due at once. The parts SHALL be under the owner's data key and the root, written last, SHALL carry the wrapped key under the active kid and the parts' hashes and sizes sealed under the data key, so a recovery needs only the keyring. The newest finished generation SHALL be kept, and each an open export pins; a generation SHALL be restorable only while what a restore stages of its log, the last line per key at its most at a segment's end, is within `LOG_BYTES` and the owner's first change since it began, if any, is within `RESTORABLE_LIFE_S`, and past that SHALL be deleted, the newest too, so plain collection never reaches a chunk a restorable one names and no row the owner deleted outlives 30 days in one; a given-up generation SHALL be tried again the next night after it began; while the newest cannot be restored, the latest older one that can SHALL be kept, and the owner SHALL be told once when none can be restored; an older one SHALL be deleted once a new one finishes and no export pins it. R2 SHALL hold a generation's objects only while the object keeps it: each generation's row the lane deletes or gives up, and each a restore adopts, SHALL owe a sweep, in the same unit, that lists the owner's namespace and deletes every object of a generation not kept, each root before its objects, so what a crash between a put and its record left goes too; a sweep that fails SHALL back off and stay owed, and none SHALL run while a restore holds the owner.

#### Scenario: Tonight's manifest
- **WHEN** the owner's manifest is due
- **THEN** the object's own alarm writes its parts and root and deletes the older one; with no change since, it sets no job, and the first change sets it for the next night

#### Scenario: Garbage past the owner's figure
- **WHEN** an owner on a tier of three files' storage deletes four files
- **THEN** each leaves the owner's number at once, the oldest file's chunk is deleted early, and the other three wait out their 30 days

### Requirement: A deployed migration is never edited
Every Durable Object class that keeps tables SHALL have a migration lock: the owner's in `platform/owner/migrations.json`, and the sandbox Worker's `SandboxControl` and `SandboxSlots` in `platform/sandbox/migrations/<class>.json`. Once a lock's first deploy is marked, every migration SHALL be pinned there, in the change that adds it, by the SHA-256 of its statements as the code evaluates them, and its Worker's migrations guard SHALL fail a migration not pinned, and a pinned migration that changed or is gone; a new shape SHALL be a new migration at the end. Each object SHALL keep the digest of every migration it applied and refuse to start when one reads differently now, or when one's digest is gone. Each lock itself SHALL only grow against the base branch: its first-deploy marker never changes once set, and its pins are never edited or taken away (a structural guard). A Worker's first deploy SHALL mark its locks and pin each migration it ships, and the deploy SHALL refuse unless every lock pins every migration it ships, and unless each Worker it holds to locks reports at least one; nothing SHALL be pinned without that mark, and until it is set migrations may be edited in place. The owner's migrations SHALL be written out as their literal SQL text, no constant interpolated and no module imported (`owner/src/schema.ts`): a new migration SHALL be appended as literal SQL, never editing an earlier one. Each bound the old builder interpolated into that text, and each the text spells that code enforces by a constant of its own, SHALL be a frozen bound, one constant the code that enforces it reads (the contract's, `contract/src/limits.ts`, but three kept in their own modules: `RUNS_CEILING`, which the sandbox template's tag reads from `owner/src/tier.ts`, `SEGMENT_LEAST_BYTES`, which the segments' seal derives, and `SHARE_BYTES`, the manifest's share charge). A guard SHALL hold every place the text spells a frozen bound equal to its constant, with how many times it is spelled there, and SHALL fail on a frozen bound's number anywhere else in the text but the counts it names as the text's own.

#### Scenario: A deployed migration edited in place
- **WHEN** a pinned migration's statements change, with its pin or without
- **THEN** the guard fails (the structural guard when the pin changed with it), and the deploy refuses to pin

#### Scenario: A migration added unpinned
- **WHEN** a change adds a migration to a lock that marks its first deploy, and does not pin it
- **THEN** its Worker's migrations guard fails that change, naming the pin command, so no deploy meets it

#### Scenario: A frozen bound changed without its SQL
- **WHEN** a bound the owner's migrations spell changes in the contract, and no new migration changes the SQL with it
- **THEN** the frozen-bounds guard fails, naming each place the SQL still spells the old value

#### Scenario: A new migration changes a bound at all its places but one
- **WHEN** a frozen bound changes, and the SQL is changed with it everywhere but one place
- **THEN** the frozen-bounds guard fails at that place

### Requirement: Sandbox time is metered per run and per day, and limits nothing
What E2B bills SHALL be the truth: its signed lifecycle events (paused, killed), verified by E2B's signature scheme and routed by the sealed route the sandbox carries in its metadata, SHALL add each execution's billed ms, vCPU-ms and MB-ms to the UTC days it ran, once by its execution id (each live sandbox's last kept until its kill), and only while the event's own signed time is inside `BILLED_WINDOW_S`, every execution counted kept that long, so a replay counts nothing; past `BILLED_KEPT` it SHALL be counted and tallied unverified on its day, shown in the view; its body SHALL be read no further than its bound. As the estimate and the fallback, the object SHALL read the sandbox Worker's own log of each sandbox's start, pause, resume and kill on its `sandbox` lane, after a settled run has no sandbox time and while a span stands open, and apply it in one unit. A run's receipt SHALL carry its sandbox seconds (`sandbox_s`), the time its sandbox ran between its start and its settle, once the log is read past its settle; each UTC day SHALL sum the owner's sandboxes' running time once however many runs they held. No door, admission or run SHALL read it to refuse anything.

#### Scenario: A pause and a resume inside a run
- **WHEN** a run from 5 s to 30 s shares a sandbox that ran 0-10 s and 20-35 s
- **THEN** its receipt carries 15 s and the day 25 s

### Requirement: The owner has one storage number
Every byte of user content the owner stores SHALL count toward the tier's storage (free 25 GB, paid 250 GB, from the control record), or the owner's own lower setting: file chunks live and in history, small files kept inline, and collection rows, their history and mail bodies whether kept inline in the object or placed in R2. Platform bookkeeping (indexes, receipts, counters) SHALL NOT count. A change past it SHALL be refused `storage_full` (or `file_share` past an outside writer's share), leaving nothing behind and letting nothing go to admit it. The owner SHALL read `{used_bytes, limit_bytes, breakdown: {files, messages, collections}}`, the parts summing to what is used.

#### Scenario: Small bodies fill the storage
- **WHEN** an owner whose tier stores 8,000 bytes keeps writing 1,500-byte collection rows
- **THEN** the write past the figure is refused `storage_full`, every history entry is kept, and the used bytes stay at or under 8,000

### Requirement: An owner isolate's memory is bounded by structure
Large data SHALL move through the owner's object only as streams or 4 MiB chunks, never whole (ADR-037). A path that holds chunks SHALL take units of its isolate's one pool (`UNIT_BYTES` a unit, `OWNER_POOL_UNITS` of them) for what it holds while its bytes are in hand, and only then: a chunk-wise `file_edit` SHALL take and release them for each chunk it reads and each chunk it makes and puts, never across the edit, its begin or its commit; a chunked `file_append` for its one join and write; a placed body's windows one unit, a whole body's read its chunks' units. A step SHALL wait for units first come first served within its size class for at most `SLOT_WAIT_MS`, with at most `OWNER_WAITERS` larger and `OWNER_SMALL_WAITERS` one-unit holds waiting, each class capped apart; past either it SHALL be refused `busy` before it changes anything, which the doors answer `503` with `Retry-After`. A one-unit hold SHALL never wait behind a larger one: larger holds SHALL leave `OWNER_RESERVE_UNITS` free. A larger hold SHALL never be starved by one-unit holds: while one waits, a new one-unit hold SHALL take only the reserve. The relay's tails SHALL be one budget an isolate (`TAIL_UNITS`), the object holding the most dropping its oldest first. `file_edit` SHALL edit a file of at most `EDIT_BYTES_MAX`, a bound derived from the worst edit's measured time, no longer `WHOLE_BYTES`. The workerd memory leg SHALL run each such path on the real code at its worst and hold its peak within its declared units at every size; the counts test SHALL hold the pool, the tails, each object's relay terms and the measured resting baseline within the isolate's 128 MB, and name what it does not count.

#### Scenario: A co-tenant's small read never waits behind edits
- **WHEN** edits' making steps hold every unit of the isolate's pool but the reserve, and another waits
- **THEN** another owner's read of a placed message's window takes the reserve at once and answers, and the waiting step is still waiting

#### Scenario: An edit's memory does not depend on its file's size
- **WHEN** the leg edits a 32 MiB and a 96 MiB file of distinct content at their first chunk, longer, so every chunk is remade
- **THEN** each reads and puts every chunk, their peaks differ by at most a quarter chunk, and each is within `EDIT_MAKE_UNITS`

### Requirement: The key store and the inbound bindings are the object's own rows
The object SHALL keep each API key's id, name, mint time, last use and revoke, written with its grant in one unit that counts live keys strictly. It SHALL keep each inbound binding's agent, revision, route, owner-held proof and breaker. `inboundAccept` SHALL take only an inbound route's binding, and post the event as the owner's mail to its agent, keyed by binding, revision and event id.

#### Scenario: A stale route, a replay, a full mailbox
- **WHEN** an event arrives on a route at a revision the binding has moved past, or the same event id arrives twice, or a shared app's events meet a full mailbox three times in a minute
- **THEN** the first is refused `binding_withdrawn`, the second answers the first's receipt as deduped with one mail, and the third trips the binding's breaker, its events no-ops until the owner changes the binding
