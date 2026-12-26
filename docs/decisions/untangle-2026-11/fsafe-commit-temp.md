# untangle/fsafe-commit-temp as built (2026-12-19)

The owed line of `sync-unwritable.md`: "`fsafe.ts` `commit` lets its temp file go where its
rename is refused, so `core/sync.ts` `committed` goes and every `safeWrite` caller gains it; it
moves the engines' install bundle and the template image, so it lands with the next image
build". Built from the research (Fact 14, 2026-12-19, read against `main` at `db37ff60d`),
summed up below with its sources.

## The research, in brief

- **The one write path** (`sandbox/runner/core/fsafe.ts` `safeStream`, of which `safeWrite` is
  the one-piece case): a temp file (`.ta-<random>`) made beside the path, its pieces appended,
  then `commit` sets its mode and owner on the descriptor and renames it over the path. Its
  doc said "a failure, or `abort`, removes what was written", and two of its four failures
  did: a refused mode or owner went through `failed` (close, `unlinkSync` the temp, throw),
  and a directory at the path unlinked it by hand before throwing `LinkRefused`. The other two
  threw with the temp left beside the path, one more at each try: its `close`, outside both
  (a close can report a deferred write's failure, such as `EIO`), and a refused `renameSync`
  (`EPERM`: over a file flagged immutable, or over another user's in a sticky folder).
- **Who worked around it**: #6141 gave the sync its own commit, `core/sync.ts` `committed`
  (`commit`, and on a throw `abort` then rethrow), for `fetchInto`'s `put` and `placeIn`, which
  had to spell `safeWrite` out as `safeStream`, `append` and `committed` to reach it. The
  install's `unpacked` (`core/install.ts`) gets it from its `finally` (`out?.abort()`, `out`
  still set when `commit` throws). Every other `safeWrite` caller kept the leak: the sync's
  `keepDefaults` and its state, the session store (`core/session.ts`), the layout's marker
  (`core/layout.ts`), and the device's (`desktop/runner/run.ts`, `signins.ts`).
- **Market leaders** (read 2026-12-19): git's `rename_tempfile` (`tempfile.c`, under every
  lock file's commit) deletes the temp file where its `rename` fails and returns the rename's
  error (its `errno` saved across the delete) [GIT1]. Syncthing's `performFinish` leaves its
  temp file "in place for reuse" when its rename fails, as its pulls reuse a temp file's
  blocks by its name [ST1]; ours is named at random and never reused, so one left is a leak.
- **The image**: the engines' install bundle (`build/bundle.mjs` `engines`) carries
  `core/install.ts` and so `fsafe.ts`, and the image's tag is the digest of its build's inputs
  (`template/image.ts`), so a change to `fsafe.ts` is a new recipe (`home-tmp-image.md`'s
  research): a paid build on `main`, then a pin PR.

## The design, as built

1. **`commit` lets its temp file go at any failure** (`fsafe.ts`): the mode and owner, the
   close, the look for a directory at the path and the rename are one `try`, whose `catch` is
   `failed`
   (close, its own failure dropped; unlink the temp; throw the error). The refusal is thrown
   as it was, by the same error (`syscall` `rename`, its code), so `Left`'s `refusal` reads it
   as before. Where the unlink itself is refused (a folder made read-only between the open and
   the rename), the first failure is still the one thrown, with the kept temp file named in
   its message, and the stream is settled, so a caller's later `abort` does nothing (the
   reviews' fixes below; `committed`'s `abort` threw the unlink's refusal instead).
2. **`committed` goes** (`core/sync.ts`): `fetchInto`'s `put` is `out.commit()`, and `placeIn`
   writes each marker and the copy by `safeWrite`, as before #6141.
3. **The recipe moves** (`sandbox/guards/template.test.ts` `RECIPE`, from `4efc0280…` to
   whatever the head's last fix leaves, the reviews' fixes below among it), and the tree's
   image tag with it. This PR
   neither builds nor pins it: the next pin does (owed below).

## How it was proved

- `sandbox/runner/core/fsafe-refusals.test.ts` (root suite, the write as uid 65534 by
  `asUser`): a sticky (1777) folder holding root's file; `safeWrite` over it throws `rename
  EPERM`, and the folder holds only root's file, as it was. On `main` it fails: the folder
  also holds `.ta-07e5a3d56fe958a56ca5be6f`.
- `sandbox/runner/core/sync.test.ts`'s sticky and session tests (#6141's), now held by
  `fsafe.ts` alone.

The mutation, applied by hand and restored from a copy: `renameSync` back after `commit`'s
`catch`, as `main` has it (`committed` gone). It failed the new `fsafe-refusals` test and
`sync.test.ts`'s "over another user's file in a sticky folder, is told and left, no temporary
file kept" and "its row marked unread and its copy another user's in a sticky folder: a resume
fails, named, the copy as it was and no temporary file kept" (3 of 73, on the PR's first
head, 5ef0f0cf7; the refused-unlink test the reviews added fails under it too).

Fixed (review 6149): where the rename is refused and letting the temporary file go is refused
too (its folder made read-only since the open), `failed` threw the unlink's refusal, so the
rename's was lost, and the file stayed though the doc said it goes. Now the first failure is
thrown, its message naming the kept file and why (Fact 8), as git's `rename_tempfile` returns
the rename's errno across the delete; `safeStream`'s doc says the file is kept then. Test,
written first: `fsafe-refusals.test.ts` "throws its rename's refusal where letting its
temporary file go is refused too" (as uid 65534, its own folder made 0555 between the append
and the commit) read `unlink EACCES false` on the PR's first head, and reads `rename EACCES
true`, one file kept, now. Mutation, at that fix's head: `failed`'s `try` around the close and
unlink removed, the test fails again with `unlink EACCES false`. (Since 6149a's fix, the close
is `closeToDrop`'s, and the `try` holds the unlink alone.)

Fixed (review 6149a): `failed` closed and unlinked in one `try`, so where `append`'s write
failed and its close failed too (a close can report a deferred write's failure, such as
`EIO`), the unlink was never tried and each retry kept another `.ta-` file. Now the close has
its own `try` and the file goes whether or not it succeeds; the file is named kept only where
the unlink itself is refused. A close that fails cannot be provoked in the root suite, so this
rests on review; the refused-unlink test above still holds it.

Fixed (review 6149b): `abort` closed with no `try` before its removal, the same shape, so a
close that threw kept the `.ta-` file and its error replaced the one that ended the write (in
`install.ts`'s `finally`, an `InstallRefused`). One `closeToDrop` now serves `failed` and
`abort`: the close's failure is dropped, as the file is let go next. A removal that is refused
still throws. The design's point 3 named fd4db3eb5's recipe; it names none now.

Fixed (review 6149c): where a write or commit failed and its removal was refused, the caller's
`finally { out?.abort(); }` (`install.ts` `unpacked`) tried the removal again, and its refusal
replaced the first failure and its kept-file note. The stream is now settled once committed or
once `failed` has tried the removal, and `abort` does nothing then. Test, written first: the
refusal test above calls `abort` after the failed commit; it threw `unlink EACCES` before, and
now reads `aborted 1`. Mutation: `abort`'s `settled` check removed, the test fails again.

Fixed (review 6149e): `sync.ts` `placeIn` wrapped a refused write in its own message, keeping
only the refusal's code, and the runner reports a failure's message, not its cause (`runner.ts`
`String(error)`). So the kept-file note never reached the report. The message now ends with the
refusal's own words, which name a kept temporary file where there is one. Test: the sticky
folder's refused rename (`sync.test.ts`) now also expects `it there: EPERM: ... rename` in the
reported message. Mutation: the old message restored, and the test fails.

Fixed (reviews 6149f, 6149g): `placeIn`'s doc and design point 1 above still said the temp file
always goes, and that the unlink's refusal is thrown; both now say what the fixes above made
true.

## Untangle check

- Found: `commit` let its temp file go at two of its four failures, by two spellings (`failed`,
  and an unlink by hand), and left it at the other two (the close and the rename). Fixed: one
  `try`, one `failed`.
- Found: `core/sync.ts` `committed`, a wrapper that existed only for that leak, and
  `placeIn`'s `safeWrite` spelled out to reach it. Fixed: both gone; `placeIn` calls
  `safeWrite`.
- Found: every other `safeWrite` caller left the temp file at a refused rename. Fixed by the
  same change; none needed an edit.
- Left: the install's `finally` (`out?.abort()`, `core/install.ts`) also covers a failure while
  a file streams, before any `commit`, so it stays; at a refused `commit` the stream is
  settled, so it does nothing (6149c's fix).
- The diff adds no shim, alias, copy of a value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

- [x] `sandbox-template.yml mode=build` on `main` builds the tree's image (this PR's recipe,
  the tag its build prints at this PR's merge, or the tag of whatever later recipe
  change rides the same build) and passes its standing checks; then its `passed-json`
  artifact, byte for byte, as `template/passed.json`'s new entry, the pin in
  `sandbox/wrangler.jsonc`, and a `deploy/platform.json` `forward.changes` entry naming the
  sandbox, in `template-pin.md`'s section for it (`land/template-pin-fsafe-commit-temp`). The
  build runs on `main` alone with the `production` environment's E2B key, and spends: a
  founder-approved dispatch. Done: run 50562968932 on main 303d1606f, with #6150's recipe,
  pinned as `template-pin.md`'s "The pin to s5b3331b3841fc566"; its live wait is owed there.

## Sources (read 2026-12-19)

- [GIT1] https://raw.githubusercontent.com/git/git/master/tempfile.c (`rename_tempfile`,
  `delete_tempfile`)
- [ST1] https://raw.githubusercontent.com/syncthing/syncthing/main/lib/model/folder_sendrecv.go
  (`performFinish`)
