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
  workspace's own real path joined to that part as asked; where they differ, it is a fold.
  No fold table copies a disk's rule. A link on the way never reaches the real path (the
  link-on-the-way bullet below), so the first build's check that the two names are one entry
  (`lstat` dev and ino), which told such a link from a fold, could no longer differ and is
  gone (`fix/sync-link-on-path`). A real path out of the workspace (`..`), or one refused
  (EACCES), is no fold: only a writer during the sync, swapping a part for a link after
  `entryOf` looked, makes either, so no test reaches it without one.
- **A link where that part ends is never a fold,** and its target is never resolved: the
  walk never follows one, and a link into a folder the sync agent may not search made the
  real path throw (EACCES) at every later sync (review of 0b9924023). It is read as a
  link, as on any disk: a synced file a link replaced has its removal sent. A folded name
  whose kept entry is a link gets that same handling, not a hold: on a folding disk, the
  device's link at the folded name is replaced by the owner's file (renamed over it, never
  written through it), the link's target is never written, and only the link entry is lost.
  That is main's rule for a link at the owner's own path.
- **A link on the way is the walk's too** (`fix/sync-link-on-path`, from #5977's review
  6252121537; pre-existing on main). `entryOf` looks at a path's parts from the workspace
  down, one `lstat` each, never following a link. A part on the way that is a link, or a
  folder the sync agent may not search, puts the path `behind` it. An `lstat` past such a
  folder is refused (EACCES). The sync makes its folders searchable and never changes a mode,
  so that folder is a run's: a run user's own (`0700`) in a sandbox, and at a device, whose
  runs are the sync's own user, one a run made unsearchable. The sync changes no run's mode
  to look in it. `rowOut`
  passes a `behind` row: L1's "neither removed nor held", every other change still sent, and
  a move carries. `theirs` leaves the entry untouched and holds the owner's file as a fold's
  is held, without the report, until the path is its own again; then sync-out's scan takes
  it. An owner's folder is on the way to its files, so where a reset or the feed names one
  at the link's own path, the link stands as one on the way does: left as it is, each file
  under it held (review of `0a0670ca5`: `safeDirs` refused the link, and that failed every
  sync-in while it stood). The owner's file at a link's own path is still renamed over the
  link, as above. Before, one `lstat` of the whole path followed the link. Into a folder the
  agent may not search, it threw (EACCES) at every sync-out, carry and sync-in while the
  link stood, and an owner's removal could reach `remove` through the link. Main left a link
  on the way at sync-in to `fsafe.ts`'s refusal, which failed the whole sync-in; the hold
  replaces it.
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
- [x] `fix/sync-link-on-path`: a synced folder a link replaced (a link on the way, into a
  folder the sync agent may not search) threw at every sync-out, carry and sync-in (#5977's
  review 6252121537, thread 4849914254); and the folded-link nit (thread 4849914258).
