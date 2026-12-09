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
  - Its subject is the device's notice subject, `<name> (<six>):`, never `Your sandbox:`, and
    its words name its TinyAssets folder. A count of none lets it go, and the run's events say
    none in the app's words for it (`sync-unnamed-clear.md`).
  - Its out-of-order mark is a new unexported table, `device_syncs (key_id, unnamed_at)`, the
    analogue of `sandbox_leases.unnamed_at`: a device's runs post from outboxes of their own,
    and an away run's batches land after a reattach. Not a column on `devices` (a logged
    table, so every mark would write a change-log line), nor the attach's socket state (a
    reattach resets it exactly when the delayed batches flush). `SYNC_AHEAD_MS` holds a
    device's start as a sandbox's.
  - One `syncReported(place, lease, at)` marks the place's own row, the lease's or the
    device's; there is no second method.
  - A revoke, or a helper's claim that replaces the device, lets the notice go and deletes the
    mark.

## How it was proved

- `owner/test/device-run.test.ts`, "a conversation's session across its places": a session
  named at the sandbox, the next run at a device is moved; refused there before its engine
  started, the sandbox's next run is not moved; at the device again it is, and its fork's new
  id kept there makes the device's next run not moved; back at the sandbox it moved. The
  device's start is read from its launch frame.
- `owner/test/device-run.test.ts`, "a device's sync report": some tells
  `Desk (<six>): files or folders in its TinyAssets folder …`; an earlier-started none landing
  later changes nothing; a later-started none lets it go; some again tells it; a revoke lets
  it go and deletes its mark; the sandbox's notice is untouched throughout.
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
  revoke keeping the notice.

## Owed

- [ ] The sandbox runner speaks protocol 9 (`runner-speaks.json`), passing the start's
  `session_moved` to the core, so it forks a moved pi session; `SandboxStart.session_moved`
  required once no owner from before it is served; the template's route probe gains a third
  turn per engine at another working folder, pi by `fork_argv`, so the deploy's `pair` job
  proves each engine's cross-place resume at its pinned version (research §6 B):
  `untangle/device-sync-2`, once this PR's Worker serves the stage.
- [ ] The device's half (research §6 C): staging by the run's session ids plus an owed set
  (`state/sessions-owed.json`); the fetch-in through `storeResume`, moved from the sandbox's
  `runner.ts` into the core, before the CLI starts; both device session homes (the vendor
  engine home and the key store); Gemini's `resume_paths` narrowed by a `{sid:N}` step; pi's
  resume by file (`{session_file}`), so a device whose data folder moved fails loudly instead
  of meeting the prompt; `run.ts`'s stale header items 3 and 5: `untangle/device-sync-3`,
  built beside B and merged after it (finding 2: no fetch-in before the place's runner forks),
  on top of D.
- The case and normalization fold (research §3.6) is owed already, by `stage-batch-3.md`'s
  `untangle/device-runner` line; `untangle/device-case` (research §6 D) builds it, beside
  this PR, in `core/sync.ts`, which this PR does not touch.
- The live checks stay owed where they are: `device-shell.md`'s `untangle/device-sync` line
  and `device-runner.md`'s cross-place `live:` line, at the founder's step 7b once A, B and C
  are deployed.

## Rejected

- **(U) staging every session of a device's homes**, as the sandbox does (research §3.1):
  §9.3 decided by id; the vendor home holds other live runs' transcripts; and it is the
  CLI's own signed-in home on the user's machine, so only what a TinyAssets run made leaves it.
- **A device copy of `storeResume`** (research §3.2): the hidden link this lane removes.
- **Reusing pi's old id with `--session-id`** (finding 3).
