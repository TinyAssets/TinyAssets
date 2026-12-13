# canary-full-run as built (2026-12-13)

`untangle/canary-full-run`, owed by `founder-answers.md` item 5 ("the canary's full run: a bash
call, a TinyAssets MCP call and the run's receipts read") and `tasks.md`'s line of that name.
Before this, the full run passed on any answer at all: it proved a sandbox booted, the engine
started and the model answered, never that the engine reached bash or the run's TinyAssets
door, and it read the run's receipt only when the run failed.

## Research (2026-12-13, read at `a68227b48`)

**What the full run does today** (`platform/deploy/canary.ts`):

- `FULL_RUN_MESSAGE` (:245) is "This is the TinyAssets canary. Answer with the one word: ok".
  `ran` (:1086) sends it by `converse`, moves a `key_offered` run onto the canary owner's key
  once (:1098), and passes on `state: "succeeded"` with a non-empty `result` from `converse`'s
  own answer (:1114). A passed run's record has `receipt: null` (:1118): `run_status` is read
  only by `failedFields` (:897), for a run that did not succeed.

**What records a tool call today.** None of the run's receipts does.

- **The engine's stream.** Pi runs `pi --mode json` (`sources/records/pi.json` `engine.argv`).
  Its record's `tool_call` matcher is `{"type": "tool_execution_start"}`, the whole event. No
  matcher names a tool's result, so results arrive as `event` (`run-events.ts` header). The
  shell tool is `bash` (`decide.kinds.shell`), and an MCP tool is `mcp__<server>__<tool>`
  (`decide.mcp`). The runner posts every line as a frame (`sandbox/runner/core/frames.ts`) and
  keeps nothing itself.
- **The owner.** `Runs.events` (`owner/src/runs.ts`) reads each frame with `readEvent`, which
  gives it its kind (`tool_call` among them). It keeps only the session id, the result, the
  first error, `deferred`, the vendor's limit and the sync's report, then relays the frames.
  Frames are never committed (`relay.ts` header): the object holds a tail in memory for late
  joiners and drops it at the settle.
- **The run's receipt.** `RunReceipt` (`runs.ts`, `run_status`) has no field for a tool call.
  Its usage fields are `requests`, `tokens` and `cost`. The egress door's reservation triggers
  (`owner/src/schema.ts`, `egress_reservations_run_charged`) count them, on the trusted side:
  model calls, not tool calls.
- **The decide hook.** Pi's `decide.mjs` asks the owner's decide door about a tool call only
  where the owner's rules match its name (`hook.tools`). The default policy has no entries, so
  the canary owner's run asks it nothing, and the door keeps no receipt per call anyway.
- **The TinyAssets door.** A run's call is made as `account.caller`, the owner's principal, the
  same as the canary key's (`owner-do.ts` `#account`). So a row's or a file's `writer` cannot
  tell the run's write from the canary's.
- **The engine's transcript** (`~/.pi/agent/sessions/`) records every call, but it is pi's own
  format, and reading it would put engine-specific code in the canary (Direction 2).

**The smallest true source.** Bash runs inside the VM, so only the VM can report it: a count
of the `tool_call` frames would be the VM's word, kept by a migration, an export-header move
and a receipt field. What the canary can check itself is an output that no model can produce
without running a command: a SHA-256 of a fresh random nonce. The run's TinyAssets call is
proved by the platform's own record of that call's write, where nothing in the sandbox can
write: a collection row. Collections are the owner object's rows, reached through its doors
alone. Nothing in `sandbox/`, `files/` or the sync projects them into `/workspace`, so neither
a file write nor the sync can make one. The row's body holds the digest, so one read proves
both calls and their order: the bash call's output went into the TinyAssets call. Keeping a
tool-call count on the receipt would add a VM-reported number that the canary trusts less than
the row. So no shape fix to the receipt belongs here, and the receipts the canary reads are
the run's receipt and the row its call wrote.

**Which tool.** `collection_write`, which is in the run's profile (`contract/profiles.json`
`run`): one small row in a collection of its own, `canary`, which is neither the board nor a
room, so it rings no agent. A read-only call, such as a `file_read` of a file the canary wrote
first, proves nothing: the sync puts the owner's files in the sandbox, so `cat` reads the same
text. A read of a collection row the canary wrote first would prove the TinyAssets call, but
only through the model's prose answer. The write leaves a record the canary reads with its own
key (`collection_get`, then `collection_delete` of that row; both are in the `custom` profile
its key is served). `collection_write` takes `expected_etag: ""` for a new row and `private` as
a required boolean. A row named by the nonce is new on every run.

- **Private, never shared** (from review of #6055). A write with `private: false` is the
  `share` act (`contract/acts.json` `public_row`, the `collectionWrite` row's `when` in
  `doors.json`, `owner-do.ts` `#when`), and visitors read the row. A `share` rule in the canary
  owner's policy would then hold the run's write, and the canary would go red for a reason
  that is neither bash nor the door. So the turn asks for `private: true`, and the canary reads
  with `private: true`. A private row's key space is its caller (`collections.ts` `spaceOf`).
  The run's caller is the owner: `runBinding` (`contract/src/binding.ts`) sets `caller: owner`.
  The canary key's caller is the owner too: `#account` refuses an account call whose caller is
  not the owner, except a visitor's, which has no outside origin, and an API key is an outside
  origin. So both reach the same row, verified against `collections.ts` and `owner-do.ts`
  `#account` and `#runAccount` at `a68227b48`.
- **A run given up on is cancelled, and only its own row removed** (from two reviews of
  #6055). A run still live when the canary stops waiting (waiting for the key, or for room,
  or running past `FULL_RUN_WAITS`) could write its row after the canary read it. A clear of
  the whole `canary` collection on every full run was tried (e086f1e93) and is wrong: two full
  runs on the same canary owner can be live at once, the deploy kit's `--full` in
  `platform-deploy.yml`'s concurrency group and the clock's or a by-hand one in
  `platform-canary.yml`'s, with no lock between them, so one canary's clear erases the other's
  row and gives it a false code-13 red. The root is the abandoned run, and a cancel closes it,
  researched at `e086f1e93`:
  - `run_cancel` is in the `custom` profile the canary key is served (`contract/profiles.json`).
    Its door is `agentCancel` (`doors.json`), args `run_id` or `schedule_id` (exactly one), and
    its answer is the run as its receipt holds it (`runs.ts` `agentCancel`: "A settled run
    cancels nothing", so a cancel of a run that settled meanwhile is a plain 200).
  - A cancel answered means no later write. `Runs.cancel` runs in the door's unit (`synced`).
    A waiting run is settled `failed` (`cancelled`) at once, and it never had a grant. A live
    run is marked `cancel_requested`, and its row in `run_grants` is deleted in that same unit.
    Every call from a run goes through `#runAccount` (`owner-do.ts`), which refuses with
    `run_ended` when `grantFor` finds no grant. `collectionWrite` checks the call again
    (`door.check()`: "every step of the row, in the unit it is called in") inside the unit
    that writes the row (`collections.ts`, the second step of `bodies.placing`). So a write
    that commits after the cancel's unit is refused, and once `run_cancel` answers, the row the
    canary reads is the run's last. The canary's runs are pi in a sandbox, never a vendor's
    hand-off or an away run, and those settle at once on a cancel too.
  - So: when the waits end with the run still `waiting`, `queued` or `running` (including a
    move onto the key that failed), the canary calls `run_cancel` and keeps what it answered.
    Then, as for every run, it gets its own private row and, if the row is there, deletes that
    row alone with `collection_delete` on the etag it just read, `private: true`. No canary
    touches a row under another canary's nonce. A cancel that is refused or unanswered is named
    in the line by its status or code (a run still unsettled at its read fails anyway). Only
    then can a late row stay, as it can for a run whose `converse` threw and is recorded as it
    threw: one private row of about 70 bytes under a nonce no canary reuses.

**How the canary asks.** The turn names both calls plainly, in order, with the exact command
and the exact arguments, then the one word: run `printf %s <nonce> | sha256sum` with the shell
tool, then `collection_write` the 64 hex characters it printed to `canary`/`<nonce>` as a
private row. The
prompt is engine-neutral ("your shell (bash) tool"), so it names no CLI's tool. `sha256sum` is
in the template (its own build and `ta-runner` use it).

**Model-dependent.** Any full run that asks an engine for tool calls depends on the model
following the ask. That cannot be designed away: the founder's item is exactly the engine
reaching bash and the door. What can be made robust is the check. It reads no prose (the
answer still has to be non-empty, as before), matches the digest anywhere in the row's body,
case-insensitively, and reads the platform's records rather than the engine's report. A model
that cannot make two named tool calls is a default agent that does not work, and that is a
red the founder should see. One false pass remains possible, and it is rare: a model that
computes the digest through the TinyAssets `code` tool still proves the door, but not bash.
Code mode is off for the canary owner unless they turn it on (`h2-codemode`, #6052).

**What stays public-log-safe.** The nonce, the digest and the row's body never reach the line
or the record. The record keeps the row's code (`matched`, `mismatched`, `absent`) and whether
its removal took (`removed`), or why the row went unread (the read's status or its failure's
code), with what the removal answered where it did not take (`removal`: its status or
its failure's code), and what a cancel answered (`cancel`). The receipt adds its `requests` and
`tokens` counts and its `result`'s trimmed size in bytes. All are printed through `code` and
`count`, as every other field is (`canary-held-record.md`).

**What fails loudly** (Fact 8). A run whose row is absent, whose row holds no digest, whose row
could not be read or removed, whose receipt could not be read, or whose receipt is not `succeeded`
with a non-empty result (`its result empty`, `its result none`) does not pass: it fails as code 13,
its line naming which part is missing, and it is recorded and held for its day like any red.

## The rule

- **The full run's turn asks for two calls** (`turnOf`): a fresh nonce (16 random bytes, hex)
  per run, the shell call that prints its SHA-256, and the `collection_write` of that digest to
  the row named by the nonce in `canary` (`CALLS`). Then the one word.
- **Every full run's receipt is read** (`readBack`, formerly `failedFields`): `run_status` with
  this run's key, for a run that succeeded too. The record's `run` is the receipt's when it was
  read, `converse`'s otherwise. Its `receipt` keeps the times, `requests` and `tokens`, and the
  `result`'s trimmed size in bytes (`resultOf`), never its text.
- **A run the canary stops waiting on, unsettled, is cancelled first** (`ran`): `run_cancel`
  with its `run_id`, its answer kept as the record's `cancel`, `{answered: status}` or
  `{failed: code}`; null for a run that settled in its waits, or one that threw before its
  cancel answered.
- **The calls are read back and this run's row removed** (`callsOf`): `collection_get` of the
  private row, its body held to the digest, then, for a row found, `collection_delete` of that
  row on its etag, `private: true`. The record's `calls` is `{row, removed}`: `removed` is
  whether the delete answered 200 with `deleted: 1`, null for an absent row. Where it is false,
  `removal` keeps what the delete answered, `{answered: status}` or `{failed: code}`. Or `calls`
  is `{answered}` / `{failed}` when the read gave no row.
- **A full run passes** only with its receipt read, the receipt's state `succeeded` and its
  result non-empty, its row `matched` and removed. Anything else is the run's red, its owner's
  state read as before.
- **The line** prints, after the run (and its move), the receipt's times and counts (for a run whose
  receipt says `succeeded`, with `its result empty` for a result of no bytes or `its result none`
  for none, either of which fails it), then the calls: `its calls: its bash call's digest, written
  by its TinyAssets call`, or the row's code in words, or why it went unread (`collection_get
  answered N`, `answered no row` for a 200 without one, or its code), with `, its row unremoved
  (collection_delete answered N)`, `(… answered 200, removing none)` or `(collection_delete failed
  with code N)` where the delete did not take it. A cancelled run's line prints `cancelled as its
  canary stopped waiting (run_cancel answered N)`, or `(run_cancel failed with code N)`, after its
  move. A passed run's line prints its receipt and calls too. A record written as its canary threw
  keeps neither, whatever was read before the throw, and prints `its receipt not kept (its canary
  threw); its calls not kept`.
- **The record's shape gains `calls` and `cancel`**, each an object or null (`heldOf`). A
  record without them is of
  the wrong shape: code 13 with the fixed line until a `--full` writes a new one, which every
  deploy's canary does. No reader of the old shape is kept, as `canary-held-record.md` decided
  for its own shape change.
- **The checklist** (`platform/deploy/checklist.md`) says what the full run asks for and reads.

## The tests that fail first

`deploy/guards/canary.test.ts`. The fake engine reads the turn as an engine would: on a run that
succeeds, it writes the digest of the turn's nonce to the row the turn names (`calls: "both"`),
writes nothing (`"none"`), or writes a guess without the shell (`"guessed"`). The fake doors
answer `collection_get`, held to `private: true`; `collection_delete`, held to that row, its
etag `e-row` and `private: true`, which takes the row, takes none, or answers a status; and
`run_cancel`, held to the run's id, before which a run with `late` makes its calls (after it, no
call of the run writes). Each of these fails on main:

- "asks for a bash call and a TinyAssets call, and passes only on the digest read back from
  the row the call wrote, the row removed and the receipt read": the turn names both calls, the
  record holds no nonce or digest, `run_status` is read on a pass, the turn asks for a private
  row, a run settled in its waits is never cancelled, a row of a canary running beside it
  stays, and the next run's nonce is new.
- "cancels a run it stopped waiting on, then reads and removes the row it wrote before the
  cancel, that row alone": a run still `running` after its waits is cancelled before its row
  is read; the row it wrote late is removed, and the other canary's row stays; a cancel that
  answers 404 or is refused by the gate (code 6) is printed by its status or code.
- "keeps the cancel's answer in the record of a run that threw after its cancel": a 200
  cancel, then the owner-state read's failure thrown, leaves `cancel: {answered: 200}` in the
  record.
- "fails a run that answered when its calls left no digest, or its row or its receipt went unread or
  stays, each by its code alone": no row, a guess written without the shell, a row whose delete
  answered 500, was refused by the gate (code 6) or took none, each printed by that status or code,
  the row's read answered 500, a 200 with no row, or refused by the gate (code 6), the receipt
  unread, and a succeeded receipt whose result is empty or blank (`its result empty`) or null (`its
  result none`), each as code 13 with its line; and a receipt that failed where `converse` said
  succeeded, printed as the receipt's `failed`. Mutations dropping the digest check, the removal
  check, the delete call, the cancel, the kept `removal`, the cancel kept in a thrown run's record,
  the receipt's state or result check, or moving the cancel after the read, each fail a test.
- Runs that wait past their waits, or whose move failed, now print their cancel.
- "prints a held record's fields as codes, counts and times alone, never its text" now forges
  `calls` and `cancel` too (`its calls: ?`, `run_cancel answered ?`), and "holds no record whose
  unproven_since is missing …" holds a record without `calls` or `cancel`, the shape before
  this change, to the fixed line.

## Owed

- [x] live: the stage deploy's `--full` canary after merge passes with the line
  `its calls: its bash call's digest, written by its TinyAssets call`, which proves the canary
  owner's engine (pi on its free-tier key) makes both calls in a real sandbox. If that model
  will not make them, the red stays and the model is named for the founder.
  Proven by stage deploy run 49069307961 (main at 734b7a8fe): the full run answered on pi with
  the canary owner's key, 3 model requests, settled at +165 s, and its line read exactly so.
