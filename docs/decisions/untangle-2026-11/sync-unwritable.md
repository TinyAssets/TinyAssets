# untangle/sync-unwritable as built (2026-12-19)

The owed line of `sync-unremovable.md` (its design point 7): a sync write a run's read-only
folder refuses (the owner's file into a folder a run made 0555) threw, so every later run
failed at its sync-in until the user fixed the modes by hand, as a refused removal did before
#6126; and a resume's write of a session's latest copy into a home a run made read-only
(`placeIn`) fails the resume, named. Built from the research (Fact 14, 2026-12-19, read
against `main` at `0cfdf2083`), summed up below with its sources. Review 6141 found the
scan's take of a custom-kept file that stands dropping its row before a take that can be
refused, so a refused take lost the base and identity of what the place held (design point 3
now keeps it), and the words promising a refused owner's folder that no later sync makes
(they promise its files now).

## The research, in brief

- **Every write the sync makes where a run writes** (a `git grep` of `safeStream`,
  `safeWrite`, `safeDirs`, `symlinkSync`, `mkdirSync` and `renameSync` over `core/sync.ts`,
  `core/project.ts`, `runner.ts` and `desktop/runner/run.ts`): the sync agent is never root
  (`ta-sync` in the sandbox, the user at a device), and a run's user can make a folder it owns
  read-only (in the sandbox one it made; at a device any folder of the workspace or a vendor
  home). Five writes reach such a folder. `theirs`' owner's file (`fetchInto`'s `safeStream`:
  the missing folders by `safeDirs`, a temp file beside the copy, renamed over it at `put`),
  from sync-in and from sync-out (a conflict's take, the scan's take of a marked row).
  `theirs`' owner's folder (`safeDirs`). Sync-out's `keepDefaults`, the sync-ignore's defaults
  written where the file is missing. The agent's skills projection (`project.ts`, both places'
  sync-in, after `syncIn`): the last projection's links let go, the skills path's folder made,
  a link a skill, in `agents/<agent>/.agents/skills` (Codex and Gemini read it). And a resume's
  `placeIn` into a session home. A 0555 folder refuses `mkdir`, `open` and `symlink`
  (`EACCES`); a sticky folder holding another user's file, or a file flagged immutable,
  refuses the `rename` (`EPERM`). The first four threw, so the sandbox's sync agent exited
  non-zero and the device's `#syncIn` threw into the run's catch; the feed's cursor stayed
  before the page, so every later run met it again. A refused `rename` left `safeStream`'s
  temp file in the run's folder (`fsafe.ts` `commit` unlinks it only where the path is a
  folder), one more at each try. The sync's other writes are of its own `in/<run>` and
  `out/<run>` (`layout.sync`) and state (`layout.state`), which no run reaches (the Untangle
  check below).
- **What the place must hold after a refused file write**: the owner's newer version V2 is not
  here; the place holds its copy at V1, or nothing. The mirror's row is the base of the
  place's next write (`offer`'s `base`). Moved to V2 without the bytes, a run's change to the
  stale copy would be sent against V2 and land over the owner's newer file. So the base stays
  V1, and a change to the copy is sent against V1, a conflict the owner's commit keeps beside
  theirs (`.ta-conflict-`). Its identity must be what the place holds, or sync-out sends the
  copy again: after a conflict whose take is refused (`sentBeside`), the row still held V1's
  identity, so each sync-out would send the same copy again, a conflict copy each time. And it
  must be marked (`unread`), so it is taken once it can be. `main` took a mark only by the scan
  of rows the walk did not meet (`rowOut`), and kept a marked row a custom sync-ignore line
  keeps out before taking it, so a refused write's file, met by the walk, was never taken, nor
  a custom-kept one.
- **A resume going on from the copy left** (`placeIn` refused), traced against the rows: a
  copy whose row is marked unread goes on from a conversation missing the owner's newer turns,
  and its own turns land in a conflict copy no resume reads; a copy the sync let go and could
  not remove, behind its row (#6126 review 6126a), is sent against the newer row and lands
  over it (`device-sync.md`'s trace 1); `gather`'s move of the other home's unsent copy
  refused leaves two unsent copies that differ, which no staging sends and every later resume
  fails on. Going on needs a base per copy, where the row is the owner's path's, one for both
  homes: a second mirror. So the design does not allow it, and the resume stays failed, named
  (`sync-unremovable.md` design point 6).
- **Market leaders** (read 2026-12-19): Syncthing makes a file it may not write that item's
  pull error (`newPullError`), kept a path at a time, syncs the rest and tries it again at the
  next pull; where its final rename fails it leaves its temp file "in place for reuse"
  (`performFinish`), its temp files reused by block [ST1]. It changes a mode for a deletion or
  a conflict move in a folder not writable to it, `mode|0700` for the call, then back
  (`inWritableDir`) [ST2]: rejected here for #6102's reason, as a run's process can swap that
  folder for a link between the look and the `chmod`. Ours are never reused, so one left is a
  leak. git makes a file it may not create at checkout that entry's error, never marked up to
  date, so the next checkout tries it again (`write_entry`) [GIT1]; rsync ends with exit 23,
  "Partial transfer due to error" [RS1].

## The design, as built

1. **One rule, in one place** (`core/left.ts` `Left`, moved out of `core/sync.ts`): every
   change the sync makes where a run writes goes through it, a removal (`remove`, `empty`) or
   a write (`unwritten`, called in the `catch` of each write). One its user is refused
   (`refusal`) leaves what is there, no mode changed, logs the error once, and names the
   owner's path it was applying once; the sync goes on; any other error is thrown (Fact 8).
   `refusal` now asks that the error be a system call's (`syscall` set), so a door's code of
   the same letters is never read as one.
2. **One report, two events**: `Unmade` (`unremoved` and `unwritten`, each the first 100
   paths, and their counts), returned by `syncIn` (its `Left`), `syncOut` (`SyncReport`),
   `stageSessions` and `storeResume`, told by one `reportUnmade` as `ta.sync_unremoved` and
   `ta.sync_unwritten`, at the callers #6126 made tell (`runner.ts` `runCommand`, `run.ts`
   `#syncIn`, `#resume`, `#stage`). The app says it (`doors/app/view.js`): where the run ran,
   the sync tried to write these paths and may not, a folder on the way being one it may not
   write, and it never changes a mode to force it; what is there stays, the run went on, it is
   never sent over the owner's newer version, a change to it goes beside theirs, and once the
   folder is writable a later sync puts their files there (a folder of theirs holding none is
   made at a reset alone: point 4).
3. **The owner's file refused** (`theirs`): marked at its row's base, its identity what the
   place holds (the copy sent, where a conflict's take is refused; the row's otherwise; none
   with no file), so sync-out never sends that copy as it is, and sends a change made to it
   against its base, a conflict kept beside the owner's newer file. Sync-out takes each marked
   file: one the walk meets, before its offer (`syncOut`), and one it does not, custom-kept or
   not (`rowOut`'s `take`). The scan's take of a file that stands (a custom-kept one) keeps its
   row, so a take refused again leaves it as it was; only a row of nothing here goes first, as
   on `main` (review 6141). A file holding changes of its own is offered first, so the commit
   keeps it beside theirs, and taken then. While refused it is told at each sync-out.
4. **The owner's folder refused** (`theirs`): told; it is made by no later sync but a reset,
   and each file under it is its own change, told and marked as point 3 says.
5. **The sync-ignore's defaults refused** (`keepDefaults`): told, the defaults applying as
   read, and tried again at each sync-out.
6. **The projection shares sync-in's `Left`** (`project.ts`; the sandbox's sync agent's `in`
   job prints its report, the device's `#syncIn` tells it): a skills path's folder or a link
   it may not make, or a last projection's link it may not take away, is told by the owner's
   path (`/workspace/...`) and left; a link left stays in `made`, for the next projection to
   take away; each sync-in projects anew, so what was refused is made once it can be.
7. **A refused commit lets its temp file go** (`core/sync.ts` `committed`): `fetchInto`'s
   `put` and `placeIn` commit through it, so a refused rename (an immutable file, another
   user's in a sticky folder) leaves no temp file at each try. `fsafe.ts` is untouched, as the
   engines' install bundle imports it (`sandbox/template/image.ts`), so a change there moves
   the image (owed below).
8. **A resume's refused write still fails the resume, named** (`placeIn`, the research): its
   temp file now let go (point 7).

## How it was proved

Each new test fails on `main`'s code (its refused write thrown: the first mutation below; the
resume's, its temp file kept: the last), but the door's, which holds this branch's new catches
to a system call's refusal (the seventh).

- `sandbox/runner/core/sync.test.ts` (root suite, the sync as uid 65534 by `asUser`), a run's
  folder made 0555 holding a synced file the owner's files then change, a new file of theirs,
  one a custom line keeps out, and a new folder of theirs: sync-in tells all four and goes on,
  each file's row marked at its base (V1's identity, or none), and the next sync-in tells
  nothing. Sync-out sends only the sync-ignore and tells the three files; the run's change to
  the synced file is sent once against its base (a conflict), its row then the copy sent's,
  and the next sync-out sends nothing. Each row is as it was after each sync-out, and the
  custom line then removed, the kept file is not sent (review 6141). Writable again, sync-out
  takes all three, rows at V2.
  A root-owned sticky (1777) folder holding root's synced file: the rename refused `EPERM`,
  told, marked, the folder holding only that file. The sync-ignore's `.ta` folder 0555: told
  at each sync-out, the rest sent. A door's refusal whose code is `EACCES`: thrown, the sync
  refused. A session whose row is marked unread, its copy root's in a sticky folder: the
  resume fails, named with `EPERM`, the copy as it was, no temp file left.
- `sandbox/runner/core/project.test.ts` (root suite, as uid 65534): the skills folder 0555
  holding a last projection's link, and another skills path's parent 0555: the link it may
  not take away, the link it may not make and the folder it may not make each told by their
  `/workspace` path, the link left kept in `made`; writable again, the next projection makes
  both and tells nothing.
- `sandbox/runner/runner.test.ts` (a real sandbox run, its sync agent `ta-sync`): a Codex run's
  synced file's folder and its `.agents/skills` made 0555 by the run's user, the owner's file
  then newer: the next run ends `exit_code: 0`, sync-in tells the file and the skill's link,
  sync-out the file again, the file the run's and its folder's mode as it was.
- `desktop/runner/device.test.ts`: a Gemini run at a device whose workspace folder and
  `.agents/skills` its user may not write (0555 for a user, `chattr +i` for root): it ends
  `exit_code: 0`, sync-in tells the owner's file and the skill's link, sync-out the file
  again, each folder as it was.
- `doors/guards/app-words.test.ts`: the words; an event not of its shape shown as it came; the
  sync's paths never in the words.

Each mutation was applied by `mutate.py` (beside the brief) alone, the test groups chosen for
it run once, and the file restored; every one failed its groups:

- a refused write thrown, as `main` (`Left`): the core's folder, sticky and sync-ignore tests
  and the projection's, the sandbox's, the device's.
- the owner's refused file not marked (`theirs`): the core's folder test and sticky test.
- its row's identity not the copy sent's (`theirs`): the core's folder test.
- no take of a marked file the walk meets (`syncOut`): the core's folder test.
- a marked row a custom line keeps out kept, never taken (`rowOut`): the core's folder test.
- a refused owner's folder thrown (`theirs`): the core's folder test.
- a door's code read as a refusal (`refusal`): the core's door test.
- a refused commit's temp file kept (`committed`): the core's sticky and session tests.
- a refused sync-ignore default thrown (`keepDefaults`): the core's sync-ignore test.
- a link the projection may not take away forgotten (`project`): the projection's test.
- a refused link thrown (`project`): the projection's, the sandbox's, the device's.
- a refused skills folder thrown (`project`): the projection's test.
- no `ta.sync_unwritten` (`reportUnmade`): the sandbox's, the device's.
- the sandbox's projection given a `Left` of its own, untold (`runner.ts`): the sandbox's.
- the device's projection given a `Left` of its own, untold (`run.ts`): the device's.
- the app has no words for it (`view.js`): the words' tests.
- a resume's refused placement keeps its temp file (`placeIn`): the core's session test.
- the scan's take drops a standing file's row (`syncOut`, review 6141): the core's folder test.
- the words promise the folder again (`view.js`, review 6141): the words' test.

## Untangle check

- Found: five writes where a run writes threw a refusal, with no rule saying what a refused
  write means, beside #6126's rule for a removal. Fixed: the one rule, `Left`, says both, in
  its own module, and each write names its path through it.
- Found: two reports for one question (`Unremoved` and a second for writes would be). Fixed:
  `Unmade`, one report and one `reportUnmade`, every caller #6126 made tell telling both.
- Found: the projection ran after sync-in with no report of its own, throwing a refusal.
  Fixed: it shares sync-in's `Left`, so a sync-in tells one report.
- Found: `refusal` read any error's code, a door's too. Fixed: a system call's only.
- Found: a mark was taken only where no file stands, so a marked file the walk met, or one a
  custom line keeps out, was never taken. Fixed: sync-out takes every marked row.
- Found (review 6141): that take of a custom-kept file that stands went through the scan's
  drop of its row, which `main` kept for a row of nothing here, so a refused take forgot what
  the place holds. Fixed: the scan drops a row only where no file stands. Every other take
  (sync-in's, the walk's, a conflict's) passes the row or the copy sent, and drops nothing.
- Found: `placeIn` and `fetchInto`'s `put` left a temp file at each refused rename. Fixed:
  `committed`, the one commit both use; the same fix in `fsafe.ts`, which would make it go,
  is owed with the next image build.
- Outside the rule, each for its reason: the sync's writes into its own `in/<run>`,
  `out/<run>` (`layout.sync`) and state (`layout.state`, `letGo`'s record, `keepSeen`), and
  the carry, which no run reaches (`sync-unremovable.md`'s Untangle check): a refusal there is
  the place broken, thrown (Fact 8). The run's home made from the store (`session.ts`) is the
  runner's, not the sync's.
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook or
  optional binding.

## Owed

- [x] `fsafe.ts` `commit` lets its temp file go where its rename is refused, so `core/sync.ts`
  `committed` goes and every `safeWrite` caller gains it; it moves the engines' install bundle
  and the template image, so it lands with the next image build
  (`untangle/fsafe-commit-temp`). Done: `fsafe-commit-temp.md`; the image pin follows.

## Sources (read 2026-12-19)

- [ST1] https://raw.githubusercontent.com/syncthing/syncthing/main/lib/model/folder_sendrecv.go
  (`newPullError`, `performFinish`)
- [ST2] https://raw.githubusercontent.com/syncthing/syncthing/main/lib/model/util.go
  (`inWritableDir`)
- [GIT1] https://raw.githubusercontent.com/git/git/master/entry.c (`write_entry`)
- [RS1] https://download.samba.org/pub/rsync/rsync.1 (EXIT VALUES, 23)
