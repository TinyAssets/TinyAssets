# untangle/sync-unremovable as built (2026-12-19)

The owed line of `device-scratch-clear.md`: a sync-in removal in the workspace that its user is
refused (a run made a folder 0555 and the owner deleted its folder) threw, so every later run
failed at its sync-in until the user fixed the modes by hand. Built from the research (Fact 14,
2026-12-19, read against `main` at `bbd2e2f68`), summed up below with its sources. Review 6126
found the same throw in the sync's removals of a session's copy, and an `EPERM` no test ran:
both are in the rule now (cites of this branch marked "here"). Review 6126a found that a copy
the gather could not let go came back over a newer one once its row moved on: the sync now
keeps the hash of each copy it let go and could not remove (design point 5). Review 6126b
found that a resume then fetching the owner's version over such a copy failed, unnamed, where
its folder is read-only: that write now fails the resume naming the session and the path
refused (design point 6), and the device's staging report is held by a test. Review 6126c
found a copy placed before a refused folder marker: the markers now go first (design point 6).
Review 6126d found the rule's words missed `gather`'s move of a newer copy: they name it now.

## The research, in brief

- **The code** (cites at `bbd2e2f68`): the sync agent is never root (`ta-sync` in the sandbox,
  the user at a device). Every workspace removal it makes is in `core/sync.ts` `theirs` (a file
  gone, `:792`; a file where the owner's folder is, `:780`) and `goneFolder` (a folder not
  synced, whole, `:832`; the walk's entries, `:838`, `:846`, `:852`; each folder emptied and
  the folder itself, `removeEmpty`, `:844`, `:860`). `removeEmpty` throws every code but
  `ENOTEMPTY`, `EEXIST` and `ENOTDIR` (`fsafe.ts:578-591`), so a refused `rmdir` threw too.
  `theirs` is also sync-out's (a file saved beside the owner's, `:1665`; a marked row taken,
  `:1797`), so sync-out threw the same way, at every sync while the owner's file waited at
  such a path. The feed's cursor stayed before the page, so every later run met it again. The
  sync also removes a session's copy in a session home (here: `stageSessions`' stale copy,
  `storeResume`'s copy the owner's files no longer hold, `gather`'s in the other home). A
  run's engine writes those homes, and at a device as the runner's own
  user, so a run that made `~/.claude/projects/<p>` 0555 failed every later resume and
  sync-out the same way (review 6126). Its other removals are of its own `out/<run>` and
  `in/<run>` (`layout.sync`), which no run reaches (the Untangle check below).
- **Node** (read 2026-12-19): the runners' Node 22 (`desktop/install/runtime.ts:17`,
  `sandbox/template/image.ts:107`) `rmSync` takes a file whose unlink is refused `EPERM` for a
  folder (`epermHandlerSync`, `_rmdirSync`) [NODE1]; the kernel refuses its `rmdir` with
  `EPERM` too, as its folder, sticky and immutable checks come before its `ENOTDIR`
  (`may_delete_dentry`) [LNX1], and `rmSync` then reads it as a folder, throwing `ENOTDIR` from
  `scandir` [NODE1]. So a refused file's `EPERM` reaches the sync as `ENOTDIR`.
- **A copy let go but left** (review 6126a; the full research beside the brief):
  `device-sync.md:167-215` chose one copy of a session per device, because a copy whose hash
  differs from a row not unread reads as changes of its own (`fetchSessions`, `gather`,
  `stageSessions` by `synced`), and its trace 1 loses a run's turns exactly so. A refused
  let-go leaves that second copy, so once the row moves on (the home's copy sent) the gather
  moved it over the newer copy (`placeIn`) and a staging sent it against the newer row. The
  place must know which copy here it let go, by its hash. Considered: a second hash on the
  mirror's row (a schema change of the sync agent's database and its jobs, one slot a path for
  two homes, and the row is the owner's path's, not a copy's); `sessions-seen.json` (a cache
  `readSeen` drops on any error by design, keyed per owner path, written only at a staging);
  the copy's base found again (its mtime is a run's to set; the owner's history is a door read
  for each copy at every resume). Chosen: a record of each copy let go and left, its hash by
  its path here, in the place's state, which no run reaches, written by the let-go itself under
  its home's lock, which the home's two readers carry into each copy, so `synced` (the question
  every reader already asks) answers it, and no reader gains a branch.
- **A refused write into a session home** (review 6126b; the full research beside the brief):
  a resume writes a session's copy where its CLI reads it by `placeIn`, whose `safeWrite`
  (`safeStream`) makes a temp file beside the copy and renames it over. A folder a run made
  read-only refuses the temp file, so the resume threw its raw `EACCES` or `EPERM`, naming
  only the temp file. It is reached two ways, as design point 4 says. `storeResume` writes the
  owner's version it fetched, once the owner's files hold a newer version of a copy left, its
  row moved on or only marked unread: `fetchSessions` fetches over a held copy whose row is
  marked, and design point 5 over a let-go copy behind its row. `gather`, before that, moves
  the place's other home's copy holding changes of its own (a run's, unsent) over it, whatever
  the owner's files hold (review 6126d). The CLI resumes whatever its home holds, and a
  stale copy resumed gains the run's turns, so its staging sends it against the newer row
  (trace 1): a resume may never go on from it. Considered: one rule for every write into
  a home a run can make read-only, told and left, the workspace's (`fetchInto`, `theirs`'
  `safeDirs`) and a session home's alike. Its outcome differs by place: a workspace file left
  stale needs a row saying what the place holds, so sync-out sends a change to it as a
  conflict (`untangle/sync-unwritable`'s own design), and a session copy left stale is resumed
  as current, the loss itself. So it would be one predicate with a branch per place, and the
  predicate is already one (`refusal`). A write in place, not a temp file and a rename: an
  immutable folder or a read-only copy refuses it too, and a crash leaves half a session.
  Chosen: the resume fails, named, as `gather`'s two-copies case already does: `placeIn`, the
  one place a resume writes a copy into a home, turns its user's refusal into an error naming
  the session, the path and the code, and saying a resume once the folder is writable puts
  the latest there. The run ends `exit_code: 1` with `ta.runner_error`. What the home took
  before it still has its row moved, and the run's `in/` goes, in a `finally`.
- **A copy and its folder markers** (review 6126c): `placeIn` writes, beside the copy, the
  markers its CLI would write claiming the copy's folder id for the run's working folder
  (`engine.ts` `folderMarks`, each missing one; Gemini's `.project_root` in `tmp/<id>/` and in
  `history/<id>/`, another folder than the copy's). It wrote the copy first, so a refused
  marker left the copy placed but not taken: its row unmoved, and the error ("the copy there
  is not resumed in its place", naming the copy) false. Considered: making "placed" mean the
  copy and its markers, recording a copy placed before a refused marker as taken; but the
  resume still fails, and the next resume finds a copy taken with a marker missing, which
  `folderMarks` writes then anyway. Chosen: the markers first, then the copy, the error
  naming the path refused. A refusal then places no copy, so nothing is half done. A marker
  written before a refused copy claims for the working folder the id under which the copy is
  placed (`mine?.rel ?? homeRel(...)` in `gather` and `storeResume`): for a copy the home
  lacks, `homeRel`'s, the id `folderId` gives the working folder; for one it holds, as at every
  refused write over a copy left (the core's Gemini test), that copy's own id. Either is what
  the copy's placing would claim; an id `folderId` picks anew (`<fresh>-1`) is found again by
  the next `folderId` through that marker.
- **Market leaders** (read 2026-12-19): Syncthing records a failed deletion as that item's pull
  error (`newPullError(file.Name, fmt.Errorf("delete dir: %w", err))`), kept a path at a time
  (`tempPullErrors`), syncs the rest and tries it again at the next pull [ST1]; git's
  checkout warns `unable to unlink '<path>'` and goes on (`unlink_or_warn`), and a file it
  may not create is that entry's error, never marked up to date (`write_entry`) [GIT1]; rsync ends
  a transfer that could not do everything with exit 23, "Partial transfer due to error" [RS1].
  None changes an entry's modes to force it.

## The design, as built

1. **One rule, in one place** (`core/sync.ts` `Left`): every removal the sync makes where a run
   writes goes through it (`left.remove`, `left.empty`): the workspace's (`theirs`,
   `goneFolder`) and a session home's (`stageSessions`, `storeResume`, `gather`). One its user
   is refused (`refusal`: `EACCES`, or `EPERM`: macOS's `uchg` flag, Linux's immutable flag,
   another user's entry in a sticky folder, which Node 22 throws as `ENOTDIR` from `scandir` for
   a file) leaves that entry as it is, no mode changed, logs the error once, and names the
   owner's path it was applying once (the folder or file their files no longer hold, the one
   standing where theirs is, or the session's path); the sync goes on. Every other error is
   thrown (Fact 8), an `ENOTDIR` from any other call among them.
   `fsafe.ts` is untouched: `remove` stays main's plain `rmSync`, and nothing walks the
   workspace to free a tree (review 6102c), so the engines' install bundle and its recipe
   (`template.test.ts`) are as on `main`.
2. **The rows follow what is there**: only an entry that went drops its mirror row, so sync-out
   never sends a left file back as new, and a refused file removal keeps its row (on `main`
   the throw came before the row's drop). A folder left where the owner's
   file is wanted is marked, as one kept for unsent files already was; a file left where their
   folder is wanted leaves the folder unmade, the files under it held as on a file's way
   (`onFile`).
3. **Told by the run's events**, the channel the scratch's `uncleared` uses:
   `ta.sync_unremoved` (`count`, `paths`, the first 100), built by one function,
   `reportUnremoved`, which `reportSync` (sync-out) and each place's callers of sync-in, the
   resume and the staging call: the sandbox's sync agent prints sync-in's `Unremoved` (it
   printed `{ ok: true }`) and the runner tells it and the root's `storeResume` and
   `stageSessions` (`runner.ts` `runCommand`); the device tells its own (`desktop/runner/run.ts`
   `#syncIn`, `#resume`, `#stage`). The app says it (`doors/app/view.js`):
   where the run ran, the sync tried to remove these paths and may not, something there it may
   not remove stays as it was, the run went on, a conversation resumed from one goes on from
   it while neither the owner's files nor another copy of it on that computer holds a newer
   version, and once one does its resume fails, saying so, until that folder is writable
   (point 6); making it writable and deleting it
   there lets it go. It names no reason the sync
   tried (the owner's removal, a stale copy, a second copy of a session), and no one who can
   (no run reaches the sandbox's store).
4. **The next sync while it is still there**: the feed's cursor moved past the removal, so the
   next sync-in does not apply it again: it is not told again, and nothing fails. A reset of the
   feed (the listing read again) applies the removal of each row still held, and tells each
   again while refused. An owner's file waiting at a path a left folder holds is taken at each
   sync-out (its row marked), so it is told at each sync-out until it can be put there. Nothing
   throws for it at any of them. A session's copy left keeps its row as it was, so each later
   staging (a stale copy, marked) or resume (a copy gone from the owner's files, its row still
   marked) tries it again and tells it while refused. A resume reads the copy left while
   neither the owner's files nor the place's other home holds a newer version of it, as its
   CLI reads any copy in its home: a turn the run adds is sent, so the owner's files hold that
   conversation again; one it adds none to is tried again by that run's staging. Once the
   owner's files hold a newer version (its row moved on, or only marked unread), a resume in
   its home fetches that over it; once the other home holds a newer copy (a run's, unsent),
   the resume's `gather` moves that over it. While its folder is read-only either write fails
   the resume, named (point 6), at every resume until the folder is writable. A copy left in
   the other home (`gather`) holds nothing of its own (design point 5), so a staging never
   sends it and lets it go again, and the next resume never moves it and lets it go again,
   whatever the row has become since.
5. **A copy let go, by its hash** (`core/sync.ts` `sessionsLetGo`, `letGo`): each session
   copy the sync let go and could not remove has its hash kept, by its path here, in the
   place's state (`layout.state`, which no run reaches), written by `letGo` under the copy's
   home lock and dropped when a later let-go goes. The home's readers (`hashedIn`,
   `storeSessions`) carry it into each copy (`letGo`), and `synced` says a copy holds nothing of
   its own when its hash is its row's or the one let go. So, whatever the row since: `gather`
   never moves such a copy (it lets it go again), and moves a run's change over one; a staging
   never sends one (it lets it go again); the carry-out never carries one; and `storeResume`
   names one whose hash is not its row's as none (`have`), so the owner's version is fetched
   over it, never the CLI resuming it to be sent against the newer row (where its folder is
   read-only, the resume fails: point 6). A copy a run changed
   since is a run's change, as any. A record whose copy a run changed or a fetch replaced
   matches nothing; one whose copy returns to that hash names a version the owner's files
   held, so treating it as let go loses nothing.
6. **A refused write into a session home fails the resume, named** (`core/sync.ts`
   `placeIn`): the one place a resume writes a session's copy into a home (`storeResume`'s
   fetched version, `gather`'s move). A write its user is refused (`refusal`) fails the resume
   with an error naming the session, the path and its code, saying the copy there is not
   resumed in its place and that a resume once the folder is writable puts the latest there;
   no mode is changed. The run ends `exit_code: 1` with `ta.runner_error`, as a resume of two
   copies holding changes of their own does. `storeResume` removes the run's `in/` and moves
   the rows of what its home took before the failure in a `finally`. The copy's folder
   markers are written before it, so a refused write, a marker's or the copy's, places no
   copy, and the error names the path refused (review 6126c).
7. **Cut**, since built (`sync-unwritable.md`): a sync write a run's read-only folder refuses
   is told and left by this rule, which moved to `core/left.ts`, its report `Unmade` and its
   events told by `reportUnmade`; a resume's refused write still fails it, named (point 6).

## How it was proved

- `sandbox/runner/core/sync.test.ts` (root suite, the sync run as uid 65534 by `asUser`): a
  folder gone from the owner's files, not synced, holding a 0555 folder of 4000 folders, while a
  second uid-65534 process swaps a folder of it for a link to 4000 of the user's read-only
  folders the moment a mode in it changes: sync-in completes, returns and tells the folder
  (`ta.sync_unremoved`), every mode as it was, and the next sync-in tells nothing. A synced
  folder gone, its read-only folder holding a synced file, a `node_modules` and a name not
  UTF-8: told once, the file's row kept, told again (the file) at a reset, the owner's file at
  that path marked and told at the sync-in and again at sync-out, which sends nothing of what is
  left. A file of a read-only folder where the owner's files make a folder: told, its row kept.
  A folder gone holding a root-owned sticky (1777) folder with root's file, and another holding
  one with root's empty folder: each unlink or `rmdir` refused `EPERM` (Node's `ENOTDIR` for the
  file), both told and left, modes as they were, the next sync-in telling nothing.
- The same suite, as uid 65534, a session home's folder 0555 (`.claude/projects/main`): a
  stale copy at `stageSessions` (its row's hash, marked): told and left, and told again at the
  next staging, then, its folder made writable, let go at the next with no record left of it;
  a copy the owner's files no longer hold at `storeResume`: told and left, its row not moved
  (`took` never called); a copy in the other home the owner's files hold as it is, at
  `gather`: told and left there. Review 6126a's case: a copy the gather left in the other home,
  then the run's newer copy in its home and the row moved to it: the next resume keeps the
  newer copy (the left one neither moved nor fetched over it, and let go again), the next
  staging sends neither and lets the left one go again, and a resume whose own home holds the
  left copy fails while its folder is read-only, naming the session and the copy, the copy as
  it was, the run's `in/` gone, and the session's file it put in its own writable folder
  before the failure reported taken (review 6126b); its folder writable again, it fetches the
  owner's version over it. A Gemini session (review 6126c), the home's registry giving the
  working folder its own id, its row marked unread and its `history/<id>/` folder read-only:
  the resume fails naming that marker, the copy as it was and nothing taken, the tmp marker
  written before it left (`tmp/<id>/` is writable); writable again, the next resume writes
  the history marker and the copy, and takes it, both markers then naming the folder.
- `sandbox/runner/runner.test.ts` (root suite, a real sandbox run, its sync agent `ta-sync`): a
  run user's 0555 folder in a folder the owner deleted: the next run ends `exit_code: 0`, the
  event names the folder, the folder keeps its mode, and the synced file beside it goes. The
  store's session folder flagged immutable (no run reaches the store, and no mode refuses its
  root), one session stale and one gone from the owner's files: a resume of the gone one tells
  it, the staging tells both, both stay, and the run ends `exit_code: 0`.
- `desktop/runner/device.test.ts`: a device run whose workspace holds a folder the owner deleted
  that its user may not empty (0555 for a user; for root, whom no mode refuses, immutable,
  `chattr +i`): it ends `exit_code: 0`, the event names the folder, its mode as it was. A
  synced Claude Code session the owner deleted, its vendor-home folder made so: its resume
  tells it, reads the copy left, and ends `exit_code: 0`. Review 6126b's case: a key run
  resumes a session whose synced vendor-home copy is in such a folder: the gather leaves it,
  told at the resume and again at the run's staging (the device's staging report), and the
  run's turn moves the row on; a vendor-login run then resumes it: it ends `exit_code: 1`, its
  `ta.runner_error` naming the session and the copy, which stays as it was and is not
  resumed; once writable, the next resume recalls the newer version and sends its turn. A
  synced session the owner's files then hold newer (its row only marked unread, review
  6126c), its vendor-home folder so: its resume fetches the newer version, its write over the
  copy is refused, and it fails naming the session and the copy, which stays as it was; once
  writable, the next resume puts the newer version there and recalls it. A copy the gather
  left (review 6126d), the run's newer copy in the store unsent (the door refusing its
  staging), the owner's files holding nothing newer: a vendor-login resume's `gather` moves it
  over the copy left, refused, and fails named, the copy as it was; once writable (and the
  door accepting it), the next resume moves the newer copy in and recalls it, and that run's
  end sends it with its turn.
- `doors/guards/app-words.test.ts`: the words; an event not of its shape shown as it came; what
  the VM wrote never in the words.

Each mutation was applied with `sed`, the test groups chosen for it (`mutate.py`'s, beside
the brief) run once, and restored with `sed` (the mutation, then the tests of those groups
that failed):

- a refusal thrown again, main's behaviour (`refusal`): the core's gone-folder and session
  tests, the sandbox's two, the device's two.
- nothing named for a refusal (`Left`): the same six.
- each refusal named, not each path once (`Left`): the core's synced test (three refusals).
- `EPERM` not a refusal (`REFUSALS`): the core's sticky-folder test (root's empty folder),
  the device's workspace test as root.
- Node 22's `ENOTDIR` from `scandir` not a refusal (`refusal`): the core's sticky-folder test
  (root's file), the sandbox's store test, the device's resume test as root.
- a left file's row dropped in the walk (`goneFolder`): the core's synced test.
- a left file's row dropped at its own removal (`theirs`): the core's synced test.
- the owner's folder made where a file was left (`theirs`): the core's folder-of-its-file test.
- the walk's passed entry removed by plain `remove` (`goneFolder`): the core's synced test.
- the walk's unnamed entry removed by plain `remove` (`goneFolder`): the core's synced test.
- every session let-go by plain `remove` (`letGo`): the core's session tests, the sandbox's
  store test, the device's resume test.
- a stale copy at a staging removed by plain `remove` (`stageSessions`): the core's staging
  and row-moved-on tests, the sandbox's store test.
- a gone copy at a resume removed by plain `remove` (`storeResume`): the core's session tests,
  the sandbox's store test, the device's resume test.
- a gone copy left at a resume has its row moved (`storeResume`): the core's resume test.
- the other home's copy removed by plain `remove` (`gather`): the core's gather test and its
  row-moved-on test.
- `synced` ignores a copy let go (`synced`): the core's row-moved-on test.
- nothing kept of a copy let go and left (`letGo`): the core's row-moved-on and staging tests.
- a copy's record kept once its let-go went (`letGo`): the core's staging test.
- a staging lets a let-go copy stay (`stageSessions`): the core's row-moved-on test.
- a resume names a let-go copy behind its row as held (`storeResume`): the row-moved-on test.
- `hashedIn` reads no record: the core's row-moved-on test.
- `storeSessions` reads no record: the core's row-moved-on test.
- sync-out's report tells nothing (`reportSync`): the core's synced test.
- the sandbox's sync agent prints `{ ok: true }` again (`runner.ts`): the sandbox's.
- the sandbox runner tells nothing of sync-in (`runner.ts`): the sandbox's.
- the sandbox runner tells nothing of a resume, or of a staging (`runner.ts`): the store test.
- the device tells nothing of sync-in (`run.ts`): the device's workspace test.
- the device tells nothing of a resume (`run.ts`): the device's resume test.
- the device tells nothing of a staging (`run.ts`): the device's 6126b test. Round two's
  reason for its survival was false: a device's staging takes both of its engine's homes for
  every owed session (`run.ts` `#stage`), so `gather`'s copy left in the other home is told
  again there (review 6126b).
- a resume's refused write thrown as it came (`placeIn`): the core's row-moved-on and Gemini
  tests, the device's 6126b, marked-unread and gather-move tests.
- a failed resume's `took` dropped (`storeResume`): the core's row-moved-on test.
- a failed resume's run `in/` kept (`storeResume`): the core's row-moved-on test.
- a session's copy written before its folder markers (`placeIn`): the core's Gemini test.
- the refusal named as the copy, not the path refused (`placeIn`): the core's Gemini test.
- the app has no words for it (`view.js`): the words' test.

## Untangle check

- Found: a refused removal threw from eight call sites in two functions, with no rule saying
  what a refusal means. Fixed: one rule, `Left`, every removal of `theirs` and `goneFolder`
  through it.
- Found: `removeEmpty` threw a refused `rmdir` while returning false for a folder not empty, so
  "not gone" had two answers for one question. Fixed: `left.empty` answers both as not gone, the
  refusal told.
- Found: `theirs` dropped a file's row right after its removal, so once a refusal no longer
  threw, the row of a file still there would have gone. Fixed: the row goes only when the
  removal went.
- Found: sync-in reported nothing, so the sandbox's sync agent printed `{ ok: true }` and the
  device returned nothing. Fixed: it returns `Unremoved`, told by the one `reportUnremoved`.
- Left: the sync's functions each take `(client, place, mirror, select)`, and now `left`; one
  per-sync object would shorten them. Not owed: a rename of every signature in the sync with no
  behaviour of its own, which nothing else here needs.
- Found (review 6126): the sync's removals of a session's copy (`stageSessions`, `storeResume`,
  `gather`) threw a refusal, though a run's engine writes those homes, at a device as the
  runner's own user. Fixed: through `Left`, so it is the one place for every removal the sync
  makes where a run writes, told by the same `reportUnremoved` at both places' callers.
- Found: Node 22 throws a refused file's `EPERM` as `ENOTDIR` (the research), so the rule's
  `EPERM` met only a refused folder, and no CI test ran either. Fixed: `refusal` names it, and
  the core's sticky-folder test (uid 65534) runs each.
- Outside the rule, each for its reason: the sync's other removals are of its own `out/<run>`
  (here `stageSessions`, `runner.ts` `runCommand`, `run.ts` `run`) and `in/<run>`
  (`storeResume`),
  under `layout.sync`, which no run reaches: in the sandbox `/var/lib/ta-sync` (`sandbox.ts:26`,
  `:34`), the `ta-sync` user's own 0700 folder (`sandbox/template/image.ts:11`); at a device
  `<data>/sync` (`desktop/runner/layout.ts:120`), outside a run's write reach (`confine.ts:209`:
  its workspace, home and scratch) and never grantable to one (`folders.ts:94`). A refusal there
  is the place broken, not a run's doing, so it throws (Fact 8). `letGo`'s drop of a record is
  in `layout.state`, which no run reaches either. A `git grep` of
  `remove(` and `removeEmpty(` finds no other removal the sync makes.
- Found (review 6126a): a copy the sync let go and could not remove read as a run's change
  once its row moved on, so the gather moved it over the newer copy and a staging sent it
  against the newer row (`device-sync.md`'s trace 1 again). Fixed: its hash kept, so `synced`,
  the one question every reader asks, says it holds nothing of its own.
- Found (review 6126b): a resume fetching the owner's version over such a copy, its folder
  read-only, threw the temp file's raw `EACCES`, naming neither the session nor why, and the
  words and design points 3 and 4 said a resume goes on from a copy left. Fixed: `placeIn`
  fails the resume naming both, and the words and points say when a resume goes on and when
  it fails. The workspace's refused write, a different outcome, stays owed with its design.
- Found (review 6126b): the log's research cited this branch's lines, which each push moves.
  Fixed: it cites functions.
- Found (review 6126c): design point 4, the research and `storeResume`'s comment said a
  resume reads a copy left while its row has not moved on, false for a row only marked
  unread, which `fetchSessions` fetches over too. Fixed: all three state the words' rule,
  once the owner's files hold a newer version. Review 6126d found that rule missed `gather`'s
  move of a newer copy from the other home here (`placeIn`, refused the same way while the
  owner's files hold nothing newer): the words, design points 3 and 4 and `storeResume`'s
  comment now name it, and a device test holds the case.
- Found (review 6126c, from `main`'s resume): `placeIn` wrote a copy before its folder
  markers, so a refused marker left the copy placed and untaken. Fixed: the markers first,
  the error naming the path refused.
- The device test's `unremovable` makes a folder its suite's user may not empty by the one
  means that refuses each (a mode for a user, the immutable flag for root): a fact of the
  system, not a special case of the code.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Owed

- [x] ~~A sync write a run's read-only folder refuses (the owner's file into a folder a run made
  0555: `core/sync.ts` `fetchInto`'s `safeStream` and `theirs`' `safeDirs`, `EACCES`) throws,
  so every later run fails at its sync-in as a refused removal did. And a resume's write of a
  session's latest copy into a session home (`placeIn`, from `storeResume` and `gather`) where
  a run made the folder read-only fails the resume, named (design point 6), at every resume
  until the owner makes it writable. Its fix, designed from its own research: told and left,
  the owner's file taken once the place can hold it, never the place's stale copy sent over
  it, and a resume going on if that design allows it (`untangle/sync-unwritable`).~~ Done:
  `sync-unwritable.md`. The workspace's writes and the skills projection's are told
  (`ta.sync_unwritten`) and left through this rule, now in `core/left.ts`, the owner's file
  marked at its base and taken by a sync-out once it can be; the resume stays failed, named,
  as its research found that going on from the copy left loses or forks the conversation.

## Sources (read 2026-12-19)

- [ST1] https://raw.githubusercontent.com/syncthing/syncthing/main/lib/model/folder_sendrecv.go
  (`deleteDir`, `newPullError`, `errDirNotEmpty`)
- [GIT1] https://raw.githubusercontent.com/git/git/master/entry.c (`unlink_entry`,
  `remove_or_warn`) and https://raw.githubusercontent.com/git/git/master/wrapper.c
  (`warn_if_unremovable`)
- [RS1] https://download.samba.org/pub/rsync/rsync.1 (EXIT VALUES, 23)
- [NODE1] https://raw.githubusercontent.com/nodejs/node/v22.x/lib/internal/fs/rimraf.js
  (`rimrafSync`, `_rmdirSync`, `notEmptyErrorCodes`)
- [LNX1] https://raw.githubusercontent.com/torvalds/linux/master/fs/namei.c
  (`may_delete_dentry`)
