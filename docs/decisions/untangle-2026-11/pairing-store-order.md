# pairing-store-order as built (2026-12-19)

`untangle/pairing-store-order`, from a merge-queue failure on main d8b630e46 plus #6122 (run
50494482948, job 155804126196, `test:app -w desktop`): "Unpair removes the computer at the doors,
then forgets its key" found `device.bin` on disk right after the window said "Pair this
computer", and the next test, "a kept pairing the keychain cannot open is forgotten", timed out:
its cut-short file was replaced or removed by the late write. Read at main d8b630e46.

## Research (Fact 14), in short

The research is `ta-work/untangle/pairing-store-order/research.md`.

- **Where a kept key is written.** `pairing.ts` `#seal` keeps it, from `pair` (awaited) and from
  the link's `online` while it is not yet sealed (not awaited), so two keeps can be in flight:
  the window shows "Online" before the pair's keep lands (corrected by
  `pairing-seal-refused.md`: `#seal` and the re-seal at `online` are gone; the pairing keeps its
  device once, before it holds it, so one keep at most is in flight and "Online" follows it).
  `#forget` forgets it, from Unpair (and
  so a sign-out), the link's `revoked` and a pairing not this account's; `#claimCancelled`
  forgets the helper's (now `#dropped`, any device answered but not held:
  `pairing-seal-refused.md`); the start forgets an unreadable seal before the pairing exists; a
  replaced pairing's keychain copy is its own file. `keychain.ts` `Kept.keep` seals
  (`safeStorage.encryptStringAsync`, which on macOS can wait on the keychain's prompt), writes
  `<file>.next` and renames it into place; `forget` removes the file.
- **What the header promised, and why it did not hold.** "Unpair ... then forgets the key", and
  `#seal`'s "no forgotten key outlives its Unpair". `Kept` ran no write after another, so a
  forget asked while a keep sealed removed nothing, and the keep's rename then put the key back;
  Unpair had already resolved and the window said unpaired. `#seal` noticed the change only
  after its keep and forgot again (a put-back), later. Two keeps at once shared `<file>.next`:
  the second's rename could fail (`ENOENT`, said "not kept") or land the older value last.
- **The same link one layer down (Fact 17).** `Kept` is also the sign-in's file (`account.ts`)
  and each setting's (`setting.ts`). `Setting.set` runs per window act, so two can cross: an
  off (forget) after an on (keep) could land first, and the next start read the older value;
  the sign-in's renewal keep and a 401's forget could cross the same way.
- **Precedent.** npm's `write-file-atomic` (README, read 2026-12-19): concurrent writes to one
  file "are put into a queue and serialized in the order they were called, using Promises",
  while "writes to different files are still executed in parallel". The order is the file
  writer's own contract, not its callers'.

## Decisions

1. **A kept file's writes run one at a time, in the order asked.** `Kept.keep` and
   `Kept.forget` (and so `open`'s forget and re-seal) each run after the write asked before it,
   landed or failed, in one `Serial` keyed by the file. A forget asked while a keep seals runs
   after it, so a keep asked before the forget cannot write after it, and two keeps of one
   `Kept` do not run at once on `<file>.next`. One `Kept` a file: `Owner.open` hands its `Kept`
   to the `Owner` rather than making a second for the file. This fixes the pairing's key, the
   sign-in and every setting at once, where the writes are.
2. **One `Serial`.** The device runner's keyed `Serial` (`runner/run.ts`) moves to its own module,
   `runner/serial.ts`, and is also the app's: `Kept`'s writes and the pairing record's chain
   (`#touched`, which was a hand-written copy of it). Its `before.then(work, work)` is now
   `before.then(work)`: what it chains on is a tail that never rejects, so the second `work` never
   ran (mutation M4's first form survived, which showed it).
3. **The pairing relies on the store's order, and drops its put-back.** `DeviceStore` says the
   keychain's keeps and forgets run one at a time in the order asked (`Kept`), and the helper's
   keep writes nothing. A seal asked for a device then unpaired, or paired again, is followed
   by the forget or the keep asked after it, so `#seal` only records whether the device it
   sealed, if still held, is sealed: the special case that forgot or kept again after its keep
   is gone. Corrected by `pairing-seal-refused.md`: `#seal` is gone too. The pairing keeps its
   device before it holds it, so no seal runs for a held device, and a keep refused fails the
   pairing.
4. **An unpaired draw waits for the last forget asked** (reviews 6132 to 6132d). While
   unpaired, `view()` waits for `#forgetting`, the store's last forget asked (`#storeForget`),
   landed or failed. The page paints only its latest render, so until that forget settles the
   window keeps its last paint, settings and engines too. Who asks a forget:
   - `#forget` (Unpair, and so a sign-out; a removal; a pairing not this account's) unpairs and
     asks its forget in one synchronous step, and resolves once it landed or rejects with its
     failure. The page's last paint is then the paired view drawn before it. Pressing its
     Unpair, where shown, does nothing more: `unpair` returns at once when nothing is held. So
     does its Sign out's Unpair, and the sign-out then ends while the forget is pending.
   - A cancel: `pair`'s catch draws unpaired at once, the code shown no more, while the
     helper's claim settles (up to `POLL_TIMEOUT_S`). If the claim answered a device,
     `#claimCancelled` then asks its forget, and draws wait for it. The page's last paint is
     the unpaired view throughout, while the helper may hold the claimed device. Main draws
     unpaired at once too. Waiting for the settle instead would hold the window for up to 30 s
     after Cancel and reverse `pairing-claim-retry.md` decision 3, which its test ("shows no
     code while the helper's claim settles") holds, so the code is as it is. Corrected by
     `pairing-seal-refused.md`: `#claimCancelled` is now `#dropped`. For a device already
     answered (the app's own poll's, its seal landed or refused, or a helper's), the drop
     asks its forget in its own first turn, before the code goes, so the first unpaired draw
     waits for it. Only a helper's claim still settling is as said here.
   - **The wait is new.** On main no draw waited for any forget, and the keychain's forget was
     a bare `rm`. The keychain's forget runs after any keep asked before it, and a keep can
     wait on a keychain prompt: the pairing's own, or one the link's re-seal of a key the
     keychain refused before raises (that re-seal is gone: a seal refused fails the pairing,
     `pairing-seal-refused.md`). The helper's forget is its answer, with no timeout short
     of the connection's close (`HelperGone`); the helper answers it at once (`helper.ts`
     `forget`).
   - **Why this trade.** Without the wait, a draw could say unpaired while a keep ahead of the
     forget still writes the key: the defect fixed here.
   - **A fourth "unpairing" state, not built.** It would only change the kept paint's words,
     and it needs a new view state, its words, the page's branch and an e2e fixture, for as
     long as a keep ahead of the forget, or the helper's answer, takes.
5. **Rejected.** A queue in `Pairing` alone: it orders the pairing's asks, but leaves the
   sign-in's and the settings' same race, and a store whose writes are not ordered for every
   caller. Holding `#paired` until its forget lands: the runner and a seal would then see a
   dropped device as held.

### The cases the lane named

- **Sign-out**: the window's sign-out awaits Unpair. An Unpair that asks a forget resolves
  once its forget landed, or rejects with its failure; one made while nothing is held (a forget
  already pending) returns at once. The sign-out goes on only when the Unpair resolves.
- **A revoke from the doors**: the link's `revoked` forgets as Unpair does; a draw while
  unpaired waits for that forget to land or fail, then says REMOVED.
- **Replacing a pairing**: the old keychain copy is its own `KeychainStore`'s file, forgotten
  once the new pairing holds its device; nothing else writes it then, and its `Kept` orders it.
- **A quit mid-seal**: the rename is atomic, so the key is either kept (the next start opens it
  paired) or not (the device held but never sealed strayed, as owed in
  `pairing-claim-retry.md`; corrected by `pairing-seal-refused.md`: the device is held only
  once kept, so a quit mid-seal leaves its claimed row, which the next start ends). A quit
  after an Unpair's revoke but before
  its forget lands leaves a key the doors refuse: the next start's link says REMOVED and forgets
  it.

## Tests

`desktop/runner/pairing-cancel.test.ts`, in Node, Electron's keychain stood in with a seam that
holds the next seal until the test lets it go, each kept file's landed keep (its rename) and
forget a step:

- A keep held, then a forget and a keep asked: the steps are the keep, the forget, the keep,
  and the file holds the later value (`Kept`, the settings' case).
- A forget that fails, a keep asked behind it: the keep is kept.
- The e2e's race, deterministic: the app's own poll pairs, its seal held; Unpair's revoke runs,
  the pairing unpaired, a view asked; then the seal is let go. When Unpair resolves, and when
  the view says `unpaired`, the steps hold the keep and then the forget, and none follows.
  Corrected by `pairing-seal-refused.md`: a device is no longer held while it seals, so this
  test is replaced by its "is dropped by an Unpair while its key seals": the seal lands,
  then the key's forget, then the revoke, and Unpair and the first unpaired draw come after.

## Mutation runs

Each mutation was applied by a script, `desktop/runner/pairing-cancel.test.ts` run once, and
the file restored. Every one fails it.

| # | Mutation | Fails |
|---|---|---|
| M1 | `Kept`: keep and forget not ordered (main's: the race) | 2: the order; Unpair early |
| M2 | `view`: unpaired without waiting for the last forget | the view says it early |
| M3 | `#seal`: main's put-back restored | a second forget after Unpair |
| M4 | `Serial`: a failed step's tail kept, not swallowed | a keep behind a failed forget |
| M5 | `#storeForget`: the forget not recorded for the view | as M2 |
| M6 | `unpair`: its forget not awaited | 2: Unpair early; a failed forget |

M4's first form, `before.then(work)` for `before.then(work, work)`, survived: the two are the
same, since `before` never rejects (decision 2).
