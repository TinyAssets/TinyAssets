# device-case as built (2026-12-08)

`untangle/device-case` (#5977), owed by `stage-batch-3.md` (named there for
`untangle/device-runner`, which merged without it). A device place on a disk that holds two
owner names as one entry (a Mac's folds letter case, and accents written as one code point or
two) now keeps the first name's file, holds the other and reports it at every sync-out, and
never changes the owner's files or loses the device's own through the fold.

## Research (2026-12-08, main at 86bcfd3da)

The research (`device-case.research.md`, replacing `device-sync.research.md` §3.6 and its
PR D) found main's "no overwrite" an accident of one early return in `theirs`, holding only
for two files in one folder at a path sync-out sends. Elsewhere main:

- wrote a file under a folder name the disk folds into the other folder, so the owner gained
  a duplicate (`Docs/b.md` beside `docs/b.md`);
- overwrote the kept file at a path a custom sync-ignore line keeps out, and said `held_back`
  of a change that was not the device's;
- for an owner file folding onto the device's folder, removed what sync-out never sends
  (`node_modules`, links) at every sync;
- sent a local rename in case alone as a new file, leaving both names at the owner;
- lost both names when a feed page wrote the new name before removing the old (a sandbox's
  `mv`), or after a reset.

None of it was reported.

## As built

- **One question, asked of the disk:** `foldedOnto(place, path)` in `core/sync.ts`. It takes the
  real path of the deepest part of the path the disk holds and compares it with the
  workspace's own real path joined to that part as asked. At the first name they differ in,
  both must be one entry (`lstat` dev and ino) for a fold. Any other difference is a link on
  the way, which keeps today's handling. No fold table copies a disk's rule.
- **A link where that part ends is never a fold,** and its target is never resolved: the
  walk never follows one, and a link into a folder the sync agent may not search made the
  real path throw (EACCES) at every later sync (review of 0b9924023). It is read as a
  link, as on any disk: a synced file a link replaced has its removal sent. A folded name
  whose kept entry is a link gets that same handling, not a hold.
- **A hold is the marked mirror row** `mark()` already writes (`{...NOTHING, unread: true}`).
  There is no new table, and the mirror's format does not change. `theirs` asks first: a file
  is held, a folder returns (each file under it is held by its own path), and gone lets the
  hold go.
- **Reported at every sync-out while held:** `rowOut` gains `held`. `SyncReport` gains
  `collided` (the first `LISTED`) and `collided_count`, and `reportSync` pushes
  `ta.sync_collided` whenever the count is above none. There is no zero event: no owner notice
  waits on its end. The app says it in words (`doors/app/view.js`).
- **The removal scan reads only the rows the walk did not meet** by name: the reset's seen set,
  renamed (`seenBegin`, `seen`, `unseen`), its statements prepared once, its temporary table
  outside the mirror's schema. Each walk's begin lets the last one's go, so there is no end
  call. `carryOut` marks its walk the same way, so `rowOut` means one thing to both callers. A
  file offered and then removed before the scan has its removal sent by the next sync, not
  this one.
- **A feed page's removals are applied before its arrivals**, so a rename in case alone ends
  renamed at sync-in.
- **Proof on folding disks:** `desktop/runner/fold.test.ts` (T1-T11) on two APFS images
  `hdiutil` makes, one case-insensitive and one case-sensitive. The new `fold-disk` job in
  `platform-desktop-macos.yml` runs it. Each image is probed first, so a disk that does not
  fold fails loudly. The stand-in owner moved from `core/sync.test.ts` to
  `sandbox/runner/test/sync-door.ts` (moved, not copied), and `sync.test.ts` gains L1-L3.

## Settled in the build

- **A hold is reported before a custom line's `kept`.** The research's sketch of `rowOut` read
  custom paths first, but its T11 reports such a hold, and its finding names `held_back` for a
  fold as wrong. So a held row whose name folds is `held` whatever line keeps it; every other
  custom path is `kept` as before.
- **The layer table names one new edge:** "the device runner's tests" (`ci/kit/layers.ts`) may
  import `sandbox/runner/test/sync-door.ts`, as "the desktop app's tests" may import
  `doors/test/e2e-doors.mjs`. It is one named stand-in, moved, not copied. The whole-tree
  isolation guard holds it.
- **No hook timeout:** the timeouts guard refuses any. Each image is made in hooks of its own,
  within the class's hook budget (never under 10 s).
- **The off-macOS skip** is the hygiene gate's "new skip". The PR body says why
  (`Test-Removal:`), since the gate has no environment-guard reading for platform tests (owed
  below).

## Limits

- **Linux casefold:** on Linux `realpath(3)` returns a name as asked, so a `chattr +F`
  (casefold) folder at a Linux device is not seen. There the sync behaves as main did: a leaf
  fold hidden and never overwritten, a folder fold as the research's finding 1 says. Devices
  are Linux and macOS (`desktop/install/system.ts`), and the data folder is the app's own, so
  a casefold folder there is one a user sets deliberately.
- **An empty owner folder that folds** is no file and holds nothing, so it is not reported.
- **No migration:** no device has synced yet (the founder's first device run is owed in
  `device-runner.md`). A name an earlier device sync hid would surface at the owner's next
  change to it.

## Owed

- [ ] live: after the desktop release that carries #5977, the founder's Mac, with `Notes.md`
  and `notes.md` in the owner's files: the run's events name the held and the kept name, and
  the owner's two files are unchanged after the run.
- [x] `process/platform-env-skips`: `scripts/platform_tests.py` counts a new file's
  environment-guarded skip (`describe.skipIf(process.platform !== "darwin")`, which runs in
  its own job) as tampering, with only `retired`, `consolidated` or `wrong` to say why, unlike
  the Python gate's environment guards (`runs-in=`). It takes the next free slot,
  process-first, ahead of product work.
  - The gate counts an exact-form platform guard apart, and `legs.test.ts` proves its
    `runs-in=` job runs the file on that platform's runner. `fold.test.ts` names
    `platform-desktop-macos.yml:fold-disk` (`platform-env-skips.md`).
