# untangle/sync-unremovable as built (2026-12-19)

The owed line of `device-scratch-clear.md`: a sync-in removal in the workspace that its user is
refused (a run made a folder 0555 and the owner deleted its folder) threw, so every later run
failed at its sync-in until the user fixed the modes by hand. Built from the research (Fact 14,
2026-12-19, read against `main` at `bbd2e2f68`), summed up below with its sources. Review 6126
found the same throw in the sync's removals of a session's copy, and an `EPERM` no test ran:
both are in the rule now (cites of this branch marked "here").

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
  `:287`; `storeResume`'s copy the owner's files no longer hold, `:1285`; `gather`'s in the
  other home, `:1217`). A run's engine writes those homes, and at a device as the runner's own
  user, so a run that made `~/.claude/projects/<p>` 0555 failed every later resume and
  sync-out the same way (review 6126). Its other removals are of its own `out/<run>` and
  `in/<run>` (`layout.sync`), which no run reaches (the Untangle check below).
- **Node** (read 2026-12-19): the runners' Node 22 (`desktop/install/runtime.ts:17`,
  `sandbox/template/image.ts:107`) `rmSync` takes a file whose unlink is refused `EPERM` for a
  folder (`epermHandlerSync`, `_rmdirSync`) [NODE1]; the kernel refuses its `rmdir` with
  `EPERM` too, as its folder, sticky and immutable checks come before its `ENOTDIR`
  (`may_delete_dentry`) [LNX1], and `rmSync` then reads it as a folder, throwing `ENOTDIR` from
  `scandir` [NODE1]. So a refused file's `EPERM` reaches the sync as `ENOTDIR`.
- **Market leaders** (read 2026-12-19): Syncthing records a failed deletion as that item's pull
  error (`newPullError(file.Name, fmt.Errorf("delete dir: %w", err))`), kept a path at a time
  (`tempPullErrors`), syncs the rest and tries it again at the next pull [ST1]; git's
  checkout warns `unable to unlink '<path>'` and goes on (`unlink_or_warn`) [GIT1]; rsync ends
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
   `stageSessions` (`runner.ts:1695`, `:1710`, `:1857`); the device tells its own
   (`desktop/runner/run.ts:726`, `:628`, `:706`). The app says it (`doors/app/view.js`): the
   paths were removed or changed in the owner's files, something there the sync may not remove
   stays as it was, the run went on, a conversation resumed from one goes on from it, and making
   it writable and deleting it there lets it go.
4. **The next sync while it is still there**: the feed's cursor moved past the removal, so the
   next sync-in does not apply it again: it is not told again, and nothing fails. A reset of the
   feed (the listing read again) applies the removal of each row still held, and tells each
   again while refused. An owner's file waiting at a path a left folder holds is taken at each
   sync-out (its row marked), so it is told at each sync-out until it can be put there. Nothing
   throws for it at any of them. A session's copy left keeps its row as it was, so each later
   staging (a stale copy, marked) or resume (a copy gone from the owner's files, its row still
   marked) tries it again and tells it while refused. A resume reads the copy left, as its CLI
   reads any copy in its home: a turn the run adds is sent, so the owner's files hold that
   conversation again; one it adds none to is tried again by that run's staging. A copy left in
   the other home (`gather`) is synced as it is, so a staging passes it, and the next resume
   tries it again.
5. **Cut** (owed below): a sync write a run's read-only folder refuses (`fetchInto`'s
   `safeStream`, `safeDirs`) still throws. Its design is its own: what the row says so sync-out
   takes the owner's file once it can, without sending the place's stale copy over it.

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
  next staging; a copy the owner's files no longer hold at `storeResume`: told and left, its row
  not moved (`took` never called); a copy in the other home the owner's files hold as it is, at
  `gather`: told and left there.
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
  tells it, reads the copy left, and ends `exit_code: 0`.
- `doors/guards/app-words.test.ts`: the words; an event not of its shape shown as it came; what
  the VM wrote never in the words.

Each mutation was applied with `sed`, its tests run once, and restored with `sed` (the
mutation, then the tests that failed):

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
- a stale copy at a staging removed by plain `remove` (`stageSessions`): the core's staging
  test, the sandbox's store test.
- a gone copy at a resume removed by plain `remove` (`storeResume`): the core's resume test,
  the sandbox's store test, the device's resume test.
- a gone copy left at a resume has its row moved (`storeResume`): the core's resume test.
- the other home's copy removed by plain `remove` (`gather`): the core's gather test.
- sync-out's report tells nothing (`reportSync`): the core's synced test.
- the sandbox's sync agent prints `{ ok: true }` again (`runner.ts`): the sandbox's.
- the sandbox runner tells nothing of sync-in (`runner.ts`): the sandbox's.
- the sandbox runner tells nothing of a resume, or of a staging (`runner.ts`): the store test.
- the device tells nothing of sync-in (`run.ts`): the device's workspace test.
- the device tells nothing of a resume (`run.ts`): the device's resume test.
- the device tells nothing of a staging (`run.ts`): none. A device stages only its run's own
  and owed sessions, and reaches a stale copy of one only after a resume whose fetch over it
  is refused, the write owed below; the sandbox's same call is caught.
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
  (here `core/sync.ts:273`, `runner.ts:1860`, `run.ts:486`) and `in/<run>` (`core/sync.ts:1296`),
  under `layout.sync`, which no run reaches: in the sandbox `/var/lib/ta-sync` (`sandbox.ts:26`,
  `:34`), the `ta-sync` user's own 0700 folder (`sandbox/template/image.ts:11`); at a device
  `<data>/sync` (`desktop/runner/layout.ts:120`), outside a run's write reach (`confine.ts:209`:
  its workspace, home and scratch) and never grantable to one (`folders.ts:94`). A refusal there
  is the place broken, not a run's doing, so it throws (Fact 8). A `git grep` of `remove(` and
  `removeEmpty(` in `core/sync.ts` and its callers finds no other.
- The device test's `unremovable` makes a folder its suite's user may not empty by the one
  means that refuses each (a mode for a user, the immutable flag for root): a fact of the
  system, not a special case of the code.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Owed

- [ ] A sync write a run's read-only folder refuses (the owner's file into a folder a run made
  0555: `core/sync.ts` `fetchInto`'s `safeStream` and `theirs`' `safeDirs`, `EACCES`) throws,
  so every later run fails at its sync-in as a refused removal did. Its fix, designed from its
  own research: told and left, the owner's file taken once the place can hold it, never the
  place's stale copy sent over it (`untangle/sync-unwritable`).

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
