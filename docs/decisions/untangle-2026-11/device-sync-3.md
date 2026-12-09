# device-sync-3 as built (2026-12-09)

`untangle/device-sync-3`, the research's part C (`device-sync.research.md` §6 C), the
device's half of a conversation's session across its places (`device-sync.md`, its owed
line). Built beside B (`untangle/device-sync-2`) and merged after it, on top of D (#5977). It
is built as the research set it, but for one decision the research did not settle: one copy
of a session per device, recorded with its traces and its proof in `device-sync.md`.

## As built

- **One `storeResume`, in the core** (research §3.2). `core/sync.ts` `storeResume(layout, run,
  rec, authority, session, folder, home, other, door)`: the run's session home
  (`SessionHome`, a folder and its lock), the place's one other home or none, and the sync
  agent's boundary (`ResumeDoor`: `fetch`, `took`, `known`). The sandbox passes its store, no
  other home (`null`), and its sync-agent jobs (`runner.ts` `resumeDoor`, its fenced and
  failure errors kept); the device passes the run's home, the engine's other home, and direct
  calls over its mirror under the sync's turn (`run.ts` `#resume`). The sandbox's own copy is
  gone.
- **A device's two session homes** (`run.ts` `sessionHomes`): the engine's vendor home, under
  a lock keyed to it (`core/session.ts` `withLocked`, as `withStore` keys the store's), and its
  key store (`storeHome`). A vendor run's home is the first, a key run's the second; a key
  run's own home is made from the store after the resume, as the sandbox's is.
- **Staging by id, from both homes, with an owed set** (research §3.1 (I)). `stageSessions`
  takes its sources (`SessionSource`: an engine, a home, the paths kept): the sandbox every
  engine's store by its `session_paths` (`storeSources`), as before; the device both homes of
  each engine, by the `resume_paths` of the ids the run owes and the owed set names. An id is
  owed from the moment its session can have bytes here (`#owe`): the start's is written to
  `state/sessions-owed.json` before its resume and CLI, and each its CLI's lines name
  (`readEvent`) as its line arrives, under the sync's turn, whole or not at all (`safeWrite`).
  So a runner stopped before its run's end (the app quit, a shutdown) leaves it owed: a vendor
  run's is sent by the device's next run, from the engine's home; a key run's from the store,
  once its own home is kept back into it (`reclaimHomes`, below: as the runner next opens, or
  before a later run's staging while its CLI's group may live), owed till then. A session
  another live run here writes (`Writing`) is that run's to stage: no other run's staging
  sends it mid-write or lets its id go. It returns the unsent copies, and an id stays owed
  while a copy of it in either home is unsent, or a key run's home here holds one (`unkept`),
  so the set holds the sessions with bytes unsent, those live runs write, and those a key
  run's home not yet kept back holds, no more. An entry is
  `{engine, sid}`, not the research's `{engine, home, sid}`: both homes are staged, and a
  session a resume moved between them stays owed by its id. A refused session's
  `ta.sync_refused` (`secret_bytes`) is the device's run event, as the sandbox's is.
- **A key run's home a stopped runner left, kept back as the runner opens** (`run.ts`
  `reclaimHomes`, from `DeviceRunner.open` and before each run's staging; review of
  7d33e7e0c). A key run's CLI writes in a home of its own, kept back into the store only at
  its run's end, so a runner stopped first stranded its turns there and the next staging
  dropped the owed id. A key run's home is now named by its engine and its run
  (`key-<engine>-<run>`, `keyHomeName`), and as the runner opens, each such home on disk is
  kept back into its engine's store (`keepHome`: a secret only by compare-and-swap, so a stale
  copy never wins) and dropped. An engine's own home (`engine-<id>`) is never one; one whose
  engine is not served here, or an earlier runner's (`run_<id>`, which names no engine), is
  left as it is, never guessed at.
  - The design check, against the review's first read (each run's staging reclaims the homes
    of runs not live here, under the store's lock and the sync's turn): the runner's open
    answers the same, with fewer parts. A runner that opens holds no run (`main.ts`), and one
    runner holds a layout (the app's single-instance lock; the app's runner or the protected
    install's helper's), so every key run's home it finds is a stopped runner's, and no set of
    live runs is needed. A runner leaves such a home only by stopping, so none appears while
    it runs. Both shapes would misjudge a second runner opened in one process on one layout,
    which nothing does. A reclaim that fails fails the runner's open loudly. The deferral
    (below) brought the review's shape back as well: a home whose group outlives the open is
    taken at a later run's staging, so each staging reclaims too, skipping the runs live here
    by id, and a reclaim that fails there fails that run.
  - Its engine by the home's name, not by its snapshot: the snapshot is the sandbox's on-disk
    format too (`state-format.json`), and a field added there is a format change, shipped in
    two deploys (`state-format.ts`). The name is the device's alone. `keepHome` needs no
    snapshot to keep sessions, and writes back no secret without one.
  - A stopped runner's CLI outlives it (review of acb9de3b8): `spawnBounded` starts each in a
    process group of its own, and nothing ends that group when the runner dies (a link
    replaced, a crash, an app quit), so a reclaim could keep a home under a CLI still writing
    it. Re-checked before building: ending the groups at a clean exit cannot cover a crash or
    a SIGKILL, and the sandbox's answer does not fit (its `recover` runs after a reboot, which
    ended every process, and each run there is a user whose processes all end with it). So
    the runner names each CLI as it spawns it (`state/clis/<run>`, the runner's own state,
    never a home the CLI writes), in the pid lock's form (`processLine`: its pid, the boot's
    id and its start; one process identity, not a second), with no await between spawn and
    record. As the runner opens, before any home is kept back, each named CLI's group whose
    leader is shown to be that very process (`groupLeft`, by the lock's `processNamed`: its
    pid, boot and start as named) is sent SIGTERM, then SIGKILL after `KILL_GRACE_MS`, each
    only while that still holds, and waited for only while its leader is still the CLI
    (`endGroup`: a group gone, or left with no leader, is waited on no longer). A group is
    gone when its record is of another boot, its leader is dead with no group of its id, or
    its leader's id is another process's (an id is never reused while a group of it is
    there). A clean exit stops its CLIs too (`DeviceRunner.halt`, from the entries' SIGTERM
    and the helper's close), and the next open confirms them gone. This ends a vendor run's
    left CLI as well, before the next run stages its session.
  - Never signal a group not shown to be the CLI's (review of 454486505). A group of the
    record's id with no leader may be the CLI's own, its leader gone while its children write,
    or another process's that took the id after the CLI's group ended (a daemon's `setsid`,
    fork and exit, in the same boot of a laptop that sleeps). Re-checked before building,
    against the review's way (a per-run marker in each CLI's environment, its descendants'
    too, checked on a member of the group): that needs a scan of the group's members and a
    read of another process's environment by system (`/proc/<pid>/environ`; on macOS a sysctl
    Node has no call for, `KERN_PROCARGS2`, or `ps`'s output parsed), and a member that clears
    its environment carries no marker. So nothing is signalled that the lock's identity does
    not show: a leaderless group, or a leader whose start is unread (`unknown`), is left
    alone, its run's home and record stay, said loudly, and a later reclaim takes them once
    nothing of the group is left, at the latest the next boot's (a record of another boot is
    gone). The same holds for a group that outlives its SIGKILL, so no open fails on one and
    no home is kept under it. A vendor run's group left so is not ended either, so the
    engine's next run may meet its writes, as before this PR.
  - A home left so keeps its sessions owed (review of 719f99ae3). A key run's session, owed,
    sits in its deferred home alone, so another conversation's run staged it from the engine's
    home and the store, found nothing unsent, and let the id go before the home was kept back.
    The rule: an id stays owed until the home holding it is kept back and staged. Re-checked
    before building, this being the reclaim's fifth round: the owed set cannot be derived from
    disk whole, since a vendor run's home is shared with the user's own CLI and only the set
    names which of its sessions are the device's. A key run's home can be: it holds its run's
    sessions alone (`makeHome`), and is there exactly until it is kept back (`keepHome`, then
    `dropHome`). So the let-go reads what is on disk, with no new state to keep in step: an id
    with a file in a key run's home here (`unkept`, by `KEY_HOME`) stays owed, and that home
    is never read as a source, so nothing is sent from under a CLI that may write. A live key
    run's home keeps its ids owed the same way, which `Writing` already does; the let-go of
    an id the store sent waits for the next run after its home goes. Chosen over the owed set
    kept in step by hand at each place a home is deferred or kept, which this round's case
    shows is easy to miss.
  - A home left so is kept back at the device's next run once its group is gone, not only at
    the next open (review of 98ff74557), which could be days, while a sandbox or another
    device resumed without its turns. Each run's staging calls `reclaimHomes` first, under the
    sync's turn. A run live in this runner is its own and is skipped by its id (`live`, the
    runner's runs from launch until after their end): its CLI's record is never read as left,
    and its home never kept back under it. Neither the record nor `left` could tell it apart,
    since a live run's CLI reads as a leader shown to be the CLI. A stopped runner's group
    that outlived its SIGKILL is signalled again at each staging, up to twice
    `KILL_GRACE_MS` under the sync's turn; such a group is one stuck in the kernel, and rare.
  - Its CLI is the run's before it is named (review of 454486505): `#spawn` holds it first, and
    a record that cannot be written (a full disk, an unwritable `state`) stops it and awaits its
    end before the run fails, so no CLI runs on with no runner and no record, and no home is
    kept under it.
  - One runner holds the layout by construction (review of 454486505): the app's host forks a
    runner only once the last one's exit is seen (`RunnerHost`), sending it SIGKILL past
    `END_MS` and awaiting its exit still, so a new runner's open never meets a run of the old
    one's, however busy its event loop is at its SIGTERM.
  - The residual: a runner killed (SIGKILL, a crash) between its CLI's spawn and its record, a
    few synchronous calls with no await, leaves that CLI unnamed, so the next open keeps its
    home back while it may still write.
  - `KEY_HOME`'s run form is the contract's (`RUN_ID`'s source, its anchors dropped), so the
    two cannot drift.
  - Found while building it, not fixed here: the pid lock reads Linux's `/proc` alone
    (`bootId`, `startOf`), so on macOS every lock the device takes fails, and with C every
    device run's staging and resume take one. Its own PR (the lock on macOS) is named in the
    PR body. The records here use the lock's exported identity alone (`bootId`, `alive`,
    `processLine`, `processNamed`), so its macOS forms cover them unchanged; a start it cannot
    read leaves a group `unknown`, never signalled and never taken for gone.
  - The sandbox has no such gap: its `recover` (`runner.ts`) keeps each rebooted run's home
    back into the store the same way (`keepHome`, `dropHome`), its engine named by the run's
    start document, before it starts the run again; and its staging reads its whole store by
    `session_paths`, never an owed id.
- **Gemini's `{sid:N}`** (research §3.4). `resume_paths` takes `{sid}` or its first N
  characters (`{sid:N}`, N 1 to 99) in a path segment (`check.ts` `RESUME_SEGMENT`), a
  resume path's alone. Gemini's are `chats/session-*-{sid:8}.jsonl`
  and `chats/{sid}/`. A resume's paths are walked on disk by `keptFiles`, which enters only
  folders a kept path can be under.
- **Gemini's chats under each home's id for the agent's folder** (#5990's review, thread
  4851988040). Gemini CLI 0.66.0 keeps a session in `~/.gemini/tmp/<id>/chats/`, `<id>` the
  id its home's `projects.json` gives the working folder: the registry's, else one a
  `.project_root` marker names the folder for, else the folder's name as a slug, `-1`, `-2`
  ... past ids another folder holds (`projectRegistry.ts` `getShortId`, `claimNewSlug`).
  A device's vendor home is the user's own, so the agent `notes` there may get `notes-1`
  where the user ran Gemini in `~/notes`: a session gathered at the sandbox's `tmp/notes/`
  would sit in the stranger's project, and the run would read `tmp/notes-1/` and find nothing.
  - It is record data, `cli.session_folder`: `under` (the folder of ids), the `registry`
    (its file and key), the `markers` (their folders and file), the `slug` (its characters,
    join and fallback), its `cite`. The core reads it as one function, `engine.ts`
    `folderId`, with no engine's name in code (Direction 2). The record check holds the
    registry and the markers outside every synced and secret path.
  - The owner's files hold a session under a fresh home's id (the folder's name as a slug, a
    store's and a sandbox's, which keep no registry). Each write into a home (the fetch, the
    gather) puts it under that home's id for the run's folder (`homeRel`), never the
    source's; each read out of a home (the staging, the gather's source) maps it back
    (`ownerRel`), so one session is one path at the owner whichever home wrote it.
  - A copy placed under an id that is not a fresh home's gets the folder's markers, written
    as the CLI writes them claiming the id (`folderMarks`): the CLI then keeps that id
    (`findExistingSlugForPath`), and the copy maps back before the CLI has registered it.
- **pi's resume by its file** (`{session_file}`). pi's `resume_argv` is `--session
  {session_file}`: the core fills it with the one file of the session its `resume_paths` find
  in the run's session home, named where the run's home holds it (`engine.ts` `sessionFile`),
  and fails the run loudly at none or two. The invocation is told that session home
  (`sessions`: the sandbox's store, a device's vendor home or store, a recovery's live home),
  since the sandbox's run and the route probe make the run's home from the store after the
  invocation: looked for in the run's home, the sandbox's pi resume and the probe's second
  pi turn found none (the protocol-8 box test caught it on this branch).
  pi opens a path as it is, so a session file whose working folder is gone (a device whose
  data folder moved) fails with `MissingSessionCwdError`, exit 1, never the fork prompt of
  finding 2 that `--session <id>` met there. A resume argv carries `{sid}` or
  `{session_file}` (the record check).
- **`run.ts`'s header** says the run as built: items 3, 5, 6 and 7 (the hooks by
  `placesAt`, the shared vendor home at once, the two homes and `storeResume`, staging by id).

## How it was proved

- `desktop/runner/device.test.ts`, "a conversation's sessions at this device" (fake Claude
  Code and pi CLIs that keep sessions as their engines do; the owner's files by
  `sandbox/runner/test/sync-door.ts` `feedOf`):
  1. a vendor run's own session staged by its id, never another conversation's session, the
     user's notes or history in the shared home;
  2. a session whose staging the commit refused sent by the device's next run, of another
     conversation;
  3. a resume's session the owner's files hold fetched into the engine's home before the CLI
     starts (the fake exits 1 without it), its row taken: its turn sent with no conflict copy;
  4. a home copy holding changes of its own never replaced, sent as a conflict copy;
  5. a key run's session through the store the same way;
  6. a session holding a secret's bytes never staged, its `ta.sync_refused` posted;
  7. pi moved forks (`--fork`), its fork's session staged; pi not moved, whose file names a
     folder gone, exits 1, never `Aborted.`;
  8. vendor, key, vendor recalls the key run's turns (trace 1); an unsent vendor copy carried
     into a key run (trace 2); two differing unsent copies fail the run loudly, each copy
     left byte for byte, nothing staged, and another conversation's run then succeeds
     (trace 3); a move cut short ended at the next resume, and its two equal copies staged
     once at another conversation's run.
- None of these is macOS-only: each runs on Linux in CI, as the rest of `device.test.ts`.
- `sandbox/runner/core/sync.test.ts`: Gemini's `{sid:N}` matches only the conversation's
  chats and its subagent folder, by name and on disk (`keptFiles`). The id a home gives a
  folder: a fresh home's slug; the registry's own; past a name another folder holds by the
  registry or a marker; one a marker names; a registry the CLI would reset read as empty; a
  home's copy mapped to the owner's path and back.
- `desktop/runner/device.test.ts`, Gemini's chats: a vendor home whose registry gives the
  agent's name `main` to another folder ends with the fetched session under `main-1`, which
  a fake Gemini that names its folder as 0.66.0 does reads; the other project's folder is
  byte for byte as it was; the turn goes back to the owner's one path, `tmp/main/`.
- `sources/guards/sources.test.ts`: a session folder that is not the session paths' id
  folder, a marker or registry inside a synced path, and a slug a pattern would read are
  refused.
- `sandbox/runner/runner.test.ts` (`npm run test:root -w sandbox`): a sandbox's pi resume
  from the owner's files runs `--session` with the run's home's copy; the resume tests through
  the core's `storeResume`; pi resumes by its file, and fails loudly at none or two.
- Failing first: on main, ten of the first eleven device tests and both Gemini tests fail.
  pi's not-moved test passes there, since main fetches no pi session; its mutation shows it.
  The two cut-short tests, added after that run, each assert a session staged, which main
  never does at a device.
- The review of 719f99ae3: a key run cut short whose CLI leaves a child in its group past
  the SIGTERM ending its leader (a background child); the next open defers its home without
  waiting out `KILL_GRACE_MS`; another conversation's run then leaves the session owed. It
  failed on 719f99ae3.
- The review of 98ff74557: in that test, once the group is gone, the device's next run, with
  no new open, keeps the home back and sends the session's last turn; it failed on
  98ff74557. A live key run's CLI runs on, named, and its home stays its own, through another
  run's staging.
- The review of 454486505: a dead CLI's id that is now another process's leaderless group (a
  `setsid` child that exits after forking) is not signalled, and its run's home and record
  stay until a later open finds nothing of that group left, which keeps the home back; a
  leader whose start is unread is not signalled and its record stays; a CLI whose record
  cannot be written is stopped and ended before its run's end; the app's host forks a new
  link's runner only once the old one's exit is seen, and sends one that has not exited by
  `END_MS` SIGKILL, awaiting its exit still (`desktop/runner/host.test.ts`); `processNamed`
  tells a process as named, gone or not known (`pid-lock.test.ts`). The four new device and
  host tests each failed on 454486505.
- The review of acb9de3b8: the cut-short runner is a process of its own, killed (SIGKILL), as a
  quit or crash leaves it. A key run's CLI still writing when the next runner opens is ended
  first, and the store holds its last write as the open returns; a record whose id another
  process now holds, or of another boot, signals nothing; `halt` stops a live run's CLI. Each
  failed on acb9de3b8.
- The review of 7d33e7e0c: a key run cut short after its CLI named its session; the next
  runner's open keeps its home back and drops it, and another conversation's run sends the
  session; the engine's home and an earlier runner's home (`run_<id>`) stay as they are. It
  failed on 7d33e7e0c.
- The review of e9e458396: a run cut short after its CLI named its session, and another
  conversation's run then sending it; a session another live run writes neither sent nor let
  go until that run's end sends it, its id gone at the next run; `{sid:8}` in an argv refused
  by the record check. Each failed on e9e458396.
- Each mutation was run once against its test and failed it (the PR's body holds the table):
  (U) staging the whole home; staging none; no owed set; skipping the fetch; pi by `--session
  <id>`; no let-go of a synced copy; a let-go regardless of hash; two unsent copies with no
  refusal; both staged; equal copies refused as two; equal copies held back as two; Gemini's
  whole chats tree; a reported id owed only at the run's end; no `Writing` guard; the device
  gathering from no other home; the placeholder scan blind to `{sid:N}`; no reclaim as the
  runner opens; a left home dropped, never kept back; the engine's own home taken for a key
  run's; an earlier runner's home dropped; a key run's home named by its run alone; the
  CLI's group never recorded; left CLIs not ended before the homes are kept back; the group
  signalled, never waited for; a leader's id another process holds taken for the CLI; `halt`
  stopping nothing; `KEY_HOME`'s run form drifted from `RUN_ID`'s; a leaderless group
  signalled; a leader not shown to be the CLI signalled; a left group's home kept back anyway;
  a left group's record removed; an unread start taken for gone; the start compare dropped; a
  CLI left unowned when naming it throws; an unnamed CLI stopped with its end not awaited; the
  host forking without the old runner's exit; the host never sending SIGKILL at its bound; the
  host forking at its bound without awaiting its SIGKILL's exit; no key run's home read as a
  reason to keep an id owed; a group waited on while it has no leader; no reclaim before a
  run's staging; a live run's CLI record not skipped; a live run's home not skipped; the
  device's runner naming no run live.
