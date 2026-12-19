# untangle/sync-unremovable as built (2026-12-19)

The owed line of `device-scratch-clear.md`: a sync-in removal in the workspace that its user is
refused (a run made a folder 0555 and the owner deleted its folder) threw, so every later run
failed at its sync-in until the user fixed the modes by hand. Built from the research (Fact 14,
2026-12-19, read against `main` at `bbd2e2f68`), summed up below with its sources.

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
  other `remove` calls of the sync are outside the workspace (its own `in/` and `out/`, an
  engine's store home), which no run writes.
- **Market leaders** (read 2026-12-19): Syncthing records a failed deletion as that item's pull
  error (`newPullError(file.Name, fmt.Errorf("delete dir: %w", err))`), kept a path at a time
  (`tempPullErrors`), syncs the rest and tries it again at the next pull [ST1]; git's
  checkout warns `unable to unlink '<path>'` and goes on (`unlink_or_warn`) [GIT1]; rsync ends
  a transfer that could not do everything with exit 23, "Partial transfer due to error" [RS1].
  None changes an entry's modes to force it.

## The design, as built

1. **One rule, in one place** (`core/sync.ts` `Left`): every removal of `theirs` and
   `goneFolder` goes through it (`left.remove`, `left.empty`). One its user is refused
   (`EACCES`, or `EPERM`: macOS's `uchg` flag, Linux's immutable flag, another user's entry in a
   sticky folder) leaves that entry as it is, no mode changed, logs the error once, and names
   the owner's path it was applying once (the folder or file their files no longer hold, or the
   one standing where theirs is); the sync goes on. Every other error is thrown (Fact 8).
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
   `reportUnremoved`, which `reportSync` (sync-out) and both sync-in callers call: the sandbox's
   sync agent prints sync-in's `Unremoved` (it printed `{ ok: true }`) and the runner tells it
   (`runner.ts`); the device tells it from `#syncIn` (`desktop/runner/run.ts`). The app says it
   (`doors/app/view.js`): the paths are gone from the owner's files, something there the sync
   may not remove stays, the run went on, their files are unchanged, and making it writable and
   deleting it there lets it go.
4. **The next sync while it is still there**: the feed's cursor moved past the removal, so the
   next sync-in does not apply it again: it is not told again, and nothing fails. A reset of the
   feed (the listing read again) applies the removal of each row still held, and tells each
   again while refused. An owner's file waiting at a path a left folder holds is taken at each
   sync-out (its row marked), so it is told at each sync-out until it can be put there. Nothing
   throws for it at any of them.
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
- `sandbox/runner/runner.test.ts` (root suite, a real sandbox run, its sync agent `ta-sync`): a
  run user's 0555 folder in a folder the owner deleted: the next run ends `exit_code: 0`, the
  event names the folder, the folder keeps its mode, and the synced file beside it goes.
- `desktop/runner/device.test.ts`: a device run whose workspace holds a folder the owner deleted
  that its user may not empty (0555 for a user; for root, whom no mode refuses, immutable,
  `chattr +i`): it ends `exit_code: 0`, the event names the folder, its mode as it was.
- `doors/guards/app-words.test.ts`: the words; an event not of its shape shown as it came; what
  the VM wrote never in the words.

Each mutation was applied with `sed`, its tests run once, and restored with `sed` (the
mutation, then the tests that failed):

- a refusal thrown again, main's behaviour (`Left`): the core's three, the sandbox's, the
  device's.
- nothing named for a refusal (`Left`): the core's three, the sandbox's, the device's.
- each refusal named, not each path once (`Left`): the core's synced test (three refusals).
- `EPERM` not a refusal (`Left`): the device's, as root (`chattr +i`); CI's desktop suite runs
  unprivileged, where the refusal is `EACCES`, so there none.
- a left file's row dropped in the walk (`goneFolder`): the core's synced test.
- a left file's row dropped at its own removal (`theirs`): the core's synced test.
- the owner's folder made where a file was left (`theirs`): the core's folder-of-its-file test.
- the walk's passed entry removed by plain `remove` (`goneFolder`): the core's synced test.
- the walk's unnamed entry removed by plain `remove` (`goneFolder`): the core's synced test.
- sync-out's report tells nothing (`reportSync`): the core's synced test.
- the sandbox's sync agent prints `{ ok: true }` again (`runner.ts`): the sandbox's.
- the sandbox runner tells nothing of sync-in (`runner.ts`): the sandbox's.
- the device tells nothing of sync-in (`run.ts`): the device's.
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
- Left: the sync's other `remove` calls (its own `in/`, `out/`, an engine's store home) keep
  throwing. Not owed: no run writes those folders.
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
