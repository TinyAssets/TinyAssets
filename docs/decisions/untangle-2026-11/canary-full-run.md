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
key (`collection_get`, then `collection_clear`; both are in the `custom` profile its key is
served). `collection_write` takes `expected_etag: ""` for a new row and `private` as a required
boolean. A row named by the nonce is new on every run.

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
- **Cleared on every run** (from review of #6055). A run still live when the canary stops
  waiting (waiting for the key, or for room, past `FULL_RUN_WAITS`) can write its row later,
  and a delete on the etag of the row just read never meets that row: one stale row a day
  (Fact 15's storage). So after reading the row, every full run clears `canary`
  (`collection_clear`, `writer: null`; the `custom` profile serves it, its answer is
  `{deleted: n}`, and `collections.ts` `clear` erases the collection's rows in every key
  space, private ones too). `collection_clear` is no act (`doors.json`: no `act` on its row),
  so no rule holds it. A row an earlier day left goes on the next full run.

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
code). The receipt adds its `requests` and `tokens` counts. All are printed through `code` and
`count`, as every other field is (`canary-held-record.md`).

**What fails loudly** (Fact 8). A run whose row is absent, whose row holds no digest, whose row
could not be read or removed, or whose receipt could not be read does not pass: it fails as
code 13, its line naming which part is missing, and it is recorded and held for its day like
any red.

## The rule

- **The full run's turn asks for two calls** (`turnOf`): a fresh nonce (16 random bytes, hex)
  per run, the shell call that prints its SHA-256, and the `collection_write` of that digest to
  the row named by the nonce in `canary` (`CALLS`). Then the one word.
- **Every full run's receipt is read** (`readBack`, formerly `failedFields`): `run_status` with
  this run's key, for a run that succeeded too. The record's `run` is the receipt's when it was
  read, `converse`'s otherwise. Its `receipt` keeps the times, `requests` and `tokens`.
- **The calls are read back and the collection cleared** (`callsOf`): `collection_get` of the
  private row, its body held to the digest, then `collection_clear` of `canary`, made on every
  full run whatever the read found, so a row an earlier day's run wrote after its canary
  stopped waiting goes too. The record's `calls` is `{row, removed}`: `removed` is whether the
  clear answered 200 with `deleted` of at least 1 for a row found, and null for an absent row
  (the clear still made). Or it is `{answered}` / `{failed}` when the read gave no row.
- **A full run passes** only with its receipt read, the receipt's state `succeeded` and its
  result non-empty, its row `matched` and removed. Anything else is the run's red, its owner's
  state read as before.
- **The line** prints, after the run (and its move), the receipt's times and counts, then the
  calls: `its calls: its bash call's digest, written by its TinyAssets call`, or the row's code
  in words, or why it went unread, with `, its row unremoved` where the clear did not take it.
  A passed run's line prints its receipt and calls too.
- **The record's shape gains `calls`**, an object or null (`heldOf`). A record without it is of
  the wrong shape: code 13 with the fixed line until a `--full` writes a new one, which every
  deploy's canary does. No reader of the old shape is kept, as `canary-held-record.md` decided
  for its own shape change.
- **The checklist** (`platform/deploy/checklist.md`) says what the full run asks for and reads.

## The tests that fail first

`deploy/guards/canary.test.ts`. The fake engine reads the turn as an engine would: on a run that
succeeds, it writes the digest of the turn's nonce to the row the turn names (`calls: "both"`),
writes nothing (`"none"`), or writes a guess without the shell (`"guessed"`). The fake doors
answer `collection_get`, held to `private: true`, and `collection_clear` of `canary` with
`writer: null`, which erases every row of it. Each of these fails on main:

- "asks for a bash call and a TinyAssets call, and passes only on the digest read back from
  the row the call wrote, the row removed and the receipt read": the turn names both calls, the
  record holds no nonce or digest, `run_status` is read on a pass, the turn asks for a private
  row, and the next run's nonce is new.
- "clears a row a run wrote after its canary stopped waiting, on the next full run": a
  leftover row under an earlier nonce goes with the next full run's clear.
- "fails a run that answered when its calls left no digest, or its row or its receipt went
  unread or stays, each by its code alone": no row, a guess written without the shell, a row
  left unremoved, the row's read answered 500 or refused by the gate (code 6), and the receipt
  unread, each as code 13 with its line. Mutations dropping the digest check or the removal
  check each fail it.
- "prints a held record's fields as codes, counts and times alone, never its text" now forges
  `calls` too (`its calls: ?`), and "holds no record whose unproven_since is missing …" holds a
  record without `calls`, the shape before this change, to the fixed line.

## Owed

- [ ] live: the stage deploy's `--full` canary after merge passes with the line
  `its calls: its bash call's digest, written by its TinyAssets call`, which proves the canary
  owner's engine (pi on its free-tier key) makes both calls in a real sandbox. If that model
  will not make them, the red stays and the model is named for the founder.
