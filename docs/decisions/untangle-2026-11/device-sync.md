# device-sync as built (2026-12-08)

`untangle/device-sync` is the first of four PRs that carry a conversation's session between
its places (`device-shell.md` §9.3, ADR-040 decision 3: "The next input resumes from the synced
session wherever it lands"). The research came first (Fact 14), as its own step, in
`device-sync.research.md` (the untangle lane's, read 2026-12-08 at 37ef073ae). Its findings
that set this PR's shape are recorded here. The design was chosen from it and checked against
the intent, then built as the research's part A, and nothing past it.

## What the research found (Fact 14)

1. **Nothing knows where a session was written** (research §1.2, §1.3). The owner hands a
   conversation's session id by engine alone (`runs.ts`, the admission's resume). A
   cross-place resume is handed an id its new place does not hold, and each engine fails
   loudly there: Claude Code "No conversation found", Codex no rollout, Gemini
   `invalidSessionIdentifier`, pi "No session found". `device-shell.md` §9.3's "Until it
   lands, a conversation resumes only at the place of its last run" was never enforced:
   `warm_first` orders devices among devices, and the founder's order puts a device first.
2. **pi's fork hazard** (research §2.4, [P2][P3] there). pi names a session's folder by its
   working directory. `--session <id>` that matches only another folder's session asks
   `Fork this session into current directory?` on stdin, in JSON mode too, before it reads
   the piped prompt. So the prompt's first line is read as the answer: anything but "y"
   prints `Aborted.` and exits 0, a run that "succeeds" with no answer (Fact 8). It cannot
   happen today, as no place fetches another place's pi session, so `--session` finds
   nothing and exits 1. It appears the moment a fetch-in lands at a place whose runner cannot
   fork. `--fork <id>` forks the session into a new one in the current folder, and pi's JSON
   mode prints the fork's header first, so the record's `session_id` matcher reads the new id.
3. **pi never reuses the old id** (research §2.4). `--session-id` beside `--fork` would choose
   the fork's id, but two files of one id at two places would let `--session` at the first
   place resume its stale copy (a local lookup wins), silently dropping the turns made
   elsewhere. The owner keeps the fork's new id, from its session event.
   - **`--fork` of an id pi cannot find** (review of `344f53095`; pi 1.6.0's
     `dist/main.js`, `createSessionManager`, read at
     `unpkg.com/@earendil-works/pi-coding-agent@1.6.0` on 2026-12-09). The id is resolved
     locally, then across every project (`resolveSessionPath`); none found, pi prints
     `No session found matching '<id>'` and calls `process.exit(1)` before any model call. So
     a moved pi run at a device, which holds no session of another place's until C, fails
     loudly, as `--session` did: never a fresh session with its context lost (Fact 8). B's
     route probe proves it live at the pinned version (owed below).
4. **Gemini's `resume_paths` is the whole chats tree** (research §2.3, §3.4): every Gemini
   resume copies every agent's chats, and a device cannot name a run's own session. Its exact
   set is `session-*-{sid:8}.jsonl` and `{sid}/` under the project's `chats/`, which needs one
   grammar step, `{sid:N}`.
5. **A device's run reports `ta.sync_unnamed`, and the object dropped it** (research §1.3,
   §3.5): the notice was read only for `row.place === "sandbox"`, under the sandbox lease's
   mark.

## Decided and built

- **A session is known with its place** (research §3.3 (a)).
  - Owner migration 49 adds `conversations.session_place` (`sandbox`, `device:<key id>` or
    `main:<agent>`, the run place's own CHECK), exported, so its log triggers are remade with
    it. Existing rows with a session are backfilled `sandbox`: one a device wrote before reads
    as moved at that device, which forks needlessly but safely, and fails loudly at the
    sandbox, as every cross-place resume does today.
  - `events()` sets it beside `session_id`, from the reporting run's place: a session event
    means the CLI opened that session there.
  - The admission says `session_moved = session !== null && session_place !== chosen.place`,
    and clears the place with the session. A run refused at a device before its CLI started
    names no session, so the session's place stays where it was.
  - A restore revokes every device, so a restored `device:<id>` reads as moved: pi forks
    needlessly but correctly, the safe direction.
  - Rejected, research §3.3 (b): "moved" from the place of the conversation's last run, as
    `device-runner.md` §1 worded it. A run refused at a device makes that device last while the
    session is still the sandbox's, which errs the unsafe way: `--session` meets the prompt.
  - Rejected, §3.3 (c): the runner deciding from pi's folder naming, which encodes pi's
    cwd-to-folder rule as code (Direction 2).
- **Runner protocol 9, its expand step** (`runner-protocol-7.md`, `template-move-protocol.md`,
  `model-fallbacks.md`'s protocol 8 as precedent). `protocol.json` records 9: 8's documents
  and `start.session_moved: boolean`. The Worker speaks 7, 8 and 9 (`speaks.json`), so every
  start it writes carries `session_moved`, false where none moved; the sandbox runner stays
  on 8 (`runner-speaks.json`). `deploy/handed.ts`'s `ordered` rule then lands this Worker
  before a runner of 9. `SandboxStart.session_moved` is optional through the window, read as
  false, as `fallbacks` was.
- **pi's fork is record data, chosen by the start.** `cli.engine.fork_argv` in the record
  schema, checked as `resume_argv` is (it runs `{bin}`, carries `{sid}`, never `{prompt}` when
  the prompt is on stdin); pi's is `["{bin}", "--mode", "json", "--fork", "{sid}"]`. The
  core's `invocation` takes it when the start says moved and the record has one; every other
  engine keeps `resume_argv`. No engine's name is in code (Direction 2).
- **The sandbox runner of 8 never forks.** It reads no `session_moved`, so `runner.ts` hands
  the core false: a moved pi session resumes by its id there, as today, until B's runner
  speaks 9. No place fetches another place's pi session before C, so the hazard of finding 2
  cannot reach it.
- **The device reads the start's field.** `launchStart` takes `session_moved`, a boolean,
  absent read as false (an owner from before it). No `LINK_VERSION` change: an older device
  ignores the field, and no device fetches a session in before C. No `handed.json` change.
- **A device's `sync_unnamed` is its own** (research §3.5).
  - Its words name it `Your computer <key id> (<name>):`, its whole key id (16 hex), never
    `Your sandbox:`, and its TinyAssets folder. A count of none lets it go, and the run's
    events say none in the app's words for it (`sync-unnamed-clear.md`).
  - **Each place's notices have a key no name can reach** (review of `344f53095`).
    `Notices.state` keys a state by its detail's start, and a device's name is free text, so
    `<name> (<six>)` let a computer named `Your sandbox:` take the sandbox's notice, and one
    named `Desk (<six>)` lose its own at another's revoke. A device's key is now
    `Your computer <key id>` (`noticeKey`), its whole key id, fixed in form and length, its
    name after it; a sandbox's is `Your sandbox:` or `<client>'s sandbox:`, the client a
    64-character id. No key is a prefix of another place's, whatever the names, and no name
    is refused. A device's `device_not_protected` notice is keyed and worded the same way.
  - **Two devices' keys are equal only when they are one device** (review of `810a0bb05`).
    The key first held the id's first six alone, so two of an owner's devices sharing them
    (`abcdef01…`, `abcdef99…`) had one key: one's none let go of the other's some, and
    revoking one let go of both devices' notices. A whole 16-hex id is the same length for
    every device, so one device's key is a prefix of another's only when the ids are equal.
  - Its out-of-order mark is a new unexported table, `device_syncs (key_id, unnamed_at)`, the
    analogue of `sandbox_leases.unnamed_at`: a device's runs post from outboxes of their own,
    and an away run's batches land after a reattach. Not a column on `devices` (a logged
    table, so every mark would write a change-log line), nor the attach's socket state (a
    reattach resets it exactly when the delayed batches flush).
  - **A start on the object's clock** (review of `344f53095`). A device's `synced_at` is the
    owner's computer's clock, which may be minutes off, so a computer 2 minutes fast had every
    report dropped by the `SYNC_AHEAD_MS` clamp, and its notice never told. Every post of a
    run's events, a sandbox's and a device's alike, now carries its sender's clock as it is
    sent (`runEvents`' `sent_at`, the core's `Poster`), and the owner shifts the report's start
    by the object's now minus it before the clamp and the mark (`syncStart`). The clamp stays,
    a sanity bound on the shifted start. A post without `sent_at`, from a runner or a desktop
    from before it, is judged on its sender's clock, unshifted, as before. The owner takes the
    field before any sender sends it: it deploys before the Workers that bind it, so a runner
    posts it only to an owner that reads it (`deploy/handed.ts`).
  - One `syncReported(place, lease, at)` marks the place's own row, the lease's or the
    device's; there is no second method.
  - A revoke, or a helper's claim that replaces the device, lets the notice go and deletes the
    mark. Its notices are let go by its key id alone, so a device a restore's fence revoked
    (`Devices.fenced`, its row kept) is let go at the owner's revoke too, and its
    `device_not_protected` notice with it, which leaked before (review of `344f53095`).

## How it was proved

- `owner/test/device-run.test.ts`, "a conversation's session across its places": a session
  named at the sandbox, the next run at a device is moved; refused there before its engine
  started, the sandbox's next run is not moved; at the device again it is, and its fork's new
  id kept there makes the device's next run not moved; back at the sandbox it moved. The
  device's start is read from its launch frame.
- `owner/test/device-run.test.ts`, "a device's sync report": some tells
  `Your computer <key id> (Desk): files or folders in its TinyAssets folder …`; an
  earlier-started none landing later changes nothing; a later-started none lets it go; some
  again tells it; a revoke lets it go and deletes its mark; the sandbox's notice is untouched
  throughout.
- `owner/test/device-run.test.ts`, "a device's notices": a computer whose clock is 2 minutes
  ahead, and one 2 minutes behind, each told and let go; a computer named `Your sandbox:`
  keeps its notice through the sandbox's none and some, and one named `Desk (<six>)` keeps its
  own at the other's revoke; two devices whose key ids share their first six keep their own
  notices through one's none and one's revoke; a device fenced as a restore fences it has
  both its notices let go at its revoke.
- `sandbox/runner/core/frames.test.ts`: each post carries its sender's clock as it is sent,
  a post held and sent again its later one.
- `owner/test/restore.test.ts`: an export and its import carry `session_place`.
- `sandbox/runner/runner.test.ts`, "the invocation": pi moved runs `--fork <sid>`, never
  `--session`; pi not moved runs `--session <sid>`; Claude Code moved keeps `--resume`. And a
  runner of 8 handed a moved pi start runs `--session` (`npm run test:root -w sandbox`).
- `sandbox/test/sandbox.test.ts`: the control writes `session_moved`, false where the owner
  hands none, and refuses one that is no boolean. `desktop/runner/device.test.ts`: the same of
  `launchStart`.
- `sources/guards/sources.test.ts`: a fork with no `{sid}`, one that runs something else, and
  one carrying its prompt in the argv though pi reads stdin are refused.
- The pins: protocol 9's digest (`state-format.test.ts`), migration 49's
  (`owner/migrations.json`), the export's shape at schema 49, and the frozen bounds' places
  and shared numbers.
- The recorders (`platform/ci/record.ts`): the `rpc` and `rv` recorders differ from the base
  only in `ownerExport`'s header, its schema 48 to 49, declared in the PR's body.
- Each of the research's mutations was run once against its test and failed it (the PR's
  body holds the table): `session_moved` from the last run's place; `session_place` never
  set; `invocation` ignoring moved; the device's subject `Your sandbox:`; no device mark; a
  revoke keeping the notice. And the review's: the shift dropped; a device's key its name
  first; its notices let go by its row, which a fence revoked. And the review of `810a0bb05`'s:
  a device's key its id's first six alone.

## Decision: one copy of a session per device (`untangle/device-sync-3`, 2026-12-09)

A device's two homes share one sync mirror, so one row per owner path. A staged session is
sent against that row's version (`syncOut`'s `offer`, `base: known.version`), and
`fetchSessions` keeps any held copy whose hash differs from a row that is not unread, as
changes of its own. Research §3.1 covered only the first move between the homes ("a
conversation moving from a vendor run to a key run at the same device today resumes from a
store that lacks the session ... With both homes staged and fetched through the owner's
files, it resumes"), not the move back, nor a copy left unsent. Three traces, on main at
8b2d4fc5f with C's staging and fetch and nothing else:

1. **Vendor, key, vendor.** A vendor run writes S (v1), staged and synced: the row is v1. A
   key run resumes S into the store, which lacks it, fetches v1, writes v2, and staging sends
   v2: the row is v2, unread false (the device's own write). Back on the vendor sign-in, the
   vendor home holds v1, whose hash differs from a row not unread, so the fetch keeps it as
   changes of its own: the CLI resumes stale v1 and writes v1'. Staging sends v1' against the
   row's version, the owner's file is at it, and the commit overwrites v2. The key run's turns
   are gone, with no conflict copy (Fact 8).
2. **An unsynced copy left behind.** Letting a synced copy go (the first fix) is not enough. A
   vendor run writes X, its staging refused (`storage_full`): owed, the row still v0. A key
   run of the conversation keeps X in the vendor home (unsynced), fetches v0 into the store
   and writes Y. Both homes hold unsynced copies of one owner path; staging holds one file a
   path per run, so one shadows the other, and the shadowed one, staged at a later run, is
   sent against the row Y's commit moved, over Y, never as a conflict copy. The same loss a
   step later, and the key run resumed without X's turn.
3. **Two unsynced copies.** If both homes ever hold changes of their own, neither can be sent
   safely: the owner's commit takes one op a path (`owner/src/files.ts` `#syncOps`), so the
   second could only go out in a later commit against the base it was made on, but a staged
   session's base is always the row's, which the first moves. Naming it a conflict copy on
   the device would copy the owner's naming rule (a hidden link).

**Chosen: one copy of a session per device, gathered into the resuming home** (`core/sync.ts`
`gather`, before the fetch). A resume of S into the run's home takes S's copies from the
place's other homes: a synced copy (its hash the row's) is let go, and the fetch brings it
where the home lacks it; an unsynced one is moved in where the home holds none or one synced
as is, so the CLI reads its turns and the run's staging sends it against its own base. Each
copy is judged by its hash as read under its home's lock, and moved or let go only while it
is still that copy. Each home's lock is held in turn, never both at once, so two runs taking
them in opposite orders cannot wait each other out to the lock's bound. Two unsynced copies
that differ, one in the run's home and one in another (trace 3), fail that run loudly with a
run error naming the session and both paths (no contents): nothing is moved, let go or staged
for it (`stageSessions` sends neither of two differing unsent copies of one path), and the
device runs other conversations as before. Two equal copies are one copy, a move cut short
between its write and its let-go (a crash, a sleep): the next resume makes the move again,
and staging sends one.

**Why no device reaches trace 3** (the proof). A session's turns are written only by a run of
its conversation, which is busy for the run, so one run at a time writes S, and only in its
run's home. After C each resume of S first gathers every copy of S into that home, and a new
session is made in the one home its run uses; so after any run S's unsynced bytes are in one
home, or in two as equal copies (a move cut short). Before C no device staged or fetched a
session (`device-case.md`: no device has synced yet), and a key run resuming a session the
vendor home held failed before its CLI wrote ("No conversation found", no rollout,
`invalidSessionIdentifier`, "No session found", each exit 1; finding 1), so no device holds
two copies today. Only a write from outside TinyAssets's runs (the user's own CLI resuming
the id in the vendor home) can make one, and the run refuses loudly rather than choose.

**Rejected:**

- **A mirror row per home** (each home synced as its own place). The owner's files hold one
  session per conversation; two rows of one path would send each home's copy against its own
  base, so the second is a conflict copy at every move between the homes. Every vendor-to-key
  move would fork the conversation's history in two, and a resume could read only one. One
  copy per device keeps one history and the mirror's one row per path.
- **Holding the other home's copy back unsent, reported** (trace 3's option (i)): nothing is
  lost, but it never reaches the owner without a person, for a case no run reaches.
- **A base per held copy** (option (ii)): the owed file and `syncOut`'s session input gain a
  base, a format change and a design step for research, for the same unreachable case.

## Owed

- [x] The sandbox runner speaks protocol 9 (`runner-speaks.json`), passing the start's
  `session_moved` to the core, so it forks a moved pi session; `SandboxStart.session_moved`
  required once no owner from before it is served, and `runEvents`' `sent_at` once no runner
  or desktop from before it posts (its unshifted path gone); the template's route probe gains
  a third turn per engine at another working folder, pi by `fork_argv`, so the deploy's `pair` job
  proves each engine's cross-place resume at its pinned version (research §6 B), and that pi's
  `--fork` of an id it cannot find exits 1, never a fresh session (finding 3):
  `untangle/device-sync-2`, once this PR's Worker serves the stage.
  - [x] The sandbox runner speaks protocol 9, passing the start's `session_moved` to the core:
    `untangle/device-sync-2`. Done there (`device-sync-2.md`): `runner-speaks.json` 9 and
    `speaks.json` `[8, 9]`; a moved pi start runs `--fork <sid>` in the sandbox.
  - [x] `SandboxStart.session_moved` required: `untangle/device-sync-2`. Done there: the
    sandbox Worker refuses a start without it.
  - [x] The route probe's third turn per engine at another working folder, pi by `fork_argv`:
    `untangle/device-sync-2`. Done there: its own check fails a third turn in the first's
    folder.
  - Its two parts past the research's B (`device-sync-2.md` "Left") are owed on the two
    lines below, each naming its own fix.
- [ ] `runEvents`' `sent_at` required, its unshifted path gone: `live:` protocol 8's drop
  (the Worker speaking no protocol below 9), after which every sandbox runner posts it (the
  coordinator's decision, 2026-12-09). The owner that takes a run's posts never learns its
  runner's protocol, so the requirement waits for the drop rather than being keyed per run;
  a desktop runner from before #5978 posts none and has no runner protocol, so the drop
  must also find none of those posting.
- [x] A probe that pi's `--fork` of an id it cannot find exits 1, never a fresh session
  (finding 3): `untangle/device-sync-fork-probe`, after `untangle/device-sync-2` merges.
  - Done there (`device-sync-fork-probe.md`): the route probe's fourth turn, a moved start of
    a session its place does not hold, must exit non-zero with its reason on stderr, no final
    text and no model request; for every engine, pi's by `--fork`. pi 1.6.0 exits 1 with
    `No session found matching '<id>'`, read at its tag and run.
- [x] The device's half (research §6 C): staging by the run's session ids plus an owed set
  (`state/sessions-owed.json`); the fetch-in through `storeResume`, moved from the sandbox's
  `runner.ts` into the core, before the CLI starts; both device session homes (the vendor
  engine home and the key store); Gemini's `resume_paths` narrowed by a `{sid:N}` step; pi's
  resume by file (`{session_file}`), so a device whose data folder moved fails loudly instead
  of meeting the prompt; `run.ts`'s stale header items 3 and 5: `untangle/device-sync-3`,
  built beside B and merged after it (finding 2: no fetch-in before the place's runner forks),
  on top of D. Done there (`device-sync-3.md`):
  - [x] staging by the run's session ids plus an owed set (`state/sessions-owed.json`), its
    entries `{engine, sid}`;
  - [x] the fetch-in through `storeResume`, moved from the sandbox's `runner.ts` into the
    core, before the CLI starts;
  - [x] both device session homes (the vendor engine home and the key store), one copy of a
    session per device (the decision above);
  - [x] Gemini's `resume_paths` narrowed by a `{sid:N}` step;
  - [x] pi's resume by file (`{session_file}`), so a device whose data folder moved fails
    loudly instead of meeting the prompt;
  - [x] `run.ts`'s stale header items 3 and 5 (and 6 and 7).
- The case and normalization fold (research §3.6) is owed already, by `stage-batch-3.md`'s
  `untangle/device-runner` line; `untangle/device-case` (research §6 D) builds it, beside
  this PR, in `core/sync.ts`, which this PR does not touch.
- The live checks stay owed where they are: `device-shell.md`'s §9.3 `live:` line and
  `device-runner.md`'s cross-place `live:` line, at the founder's step 7b once A, B and C are
  deployed.

## Rejected

- **(U) staging every session of a device's homes**, as the sandbox does (research §3.1):
  §9.3 decided by id; the vendor home holds other live runs' transcripts; and it is the
  CLI's own signed-in home on the user's machine, so only what a TinyAssets run made leaves it.
- **A device copy of `storeResume`** (research §3.2): the hidden link this lane removes.
- **Reusing pi's old id with `--session-id`** (finding 3).
