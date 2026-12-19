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
  the window shows "Online" before the pair's keep lands. `#forget` forgets it, from Unpair (and
  so a sign-out), the link's `revoked` and a pairing not this account's; `#claimCancelled`
  forgets the helper's; the start forgets an unreadable seal before the pairing exists; a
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

1. **A kept file's writes land in the order asked.** `Kept.keep` and `Kept.forget` (and so
   `open`'s forget and re-seal) each run after the write asked before it, landed or failed, in
   one `Serial` keyed by the file. A forget asked while a keep seals lands after it, so the
   forgotten value is never written back, and two keeps never share `<file>.next`. One `Kept` a
   file: `Owner.open` hands its `Kept` to the `Owner` rather than making a second for the file.
   This fixes the pairing's key, the sign-in and every setting at once, where the writes are.
2. **One `Serial`.** The device runner's keyed `Serial` (`runner/run.ts`) moves to its own module,
   `runner/serial.ts`, and is also the app's: `Kept`'s writes and the pairing record's chain
   (`#touched`, which was a hand-written copy of it). Its `before.then(work, work)` is now
   `before.then(work)`: what it chains on is a tail that never rejects, so the second `work` never
   ran (mutation M4's first form survived, which showed it).
3. **The pairing relies on the store's order, and drops its put-back.** `DeviceStore` says keeps
   and forgets land in the order asked: the keychain's by `Kept`; the helper's keep writes
   nothing. A seal asked for a device then unpaired, or paired again, is followed by the forget
   or the keep asked after it, so `#seal` only records whether the device it sealed, if still
   held, is sealed: the special case that forgot or kept again after its keep is gone.
4. **A draw never says unpaired while a forget asked is pending** (reviews 6132 to 6132b, which
   found each case a list of them missed; the rule replaces the list). While unpaired, `view()`
   waits for the store's last forget asked (`#storeForget`). Until it lands, the window holds
   whatever it drew last, settings and engines too, since the page paints only its latest
   render. `#forget` (Unpair, and so a sign-out, a removal, a pairing not this account's) asks
   its forget before it unpairs and resolves only once it landed. `#claimCancelled` asks its
   forget only once a cancelled claim settles.
   - **What the rule does not cover, and why the text changed, not the code.** A cancel draws
     unpaired at once, the code shown no more, while the helper's claim settles (up to
     `POLL_TIMEOUT_S`), before its forget is asked: the helper may hold the claimed device
     meanwhile. Main does the same. Making draws wait for that settle would freeze the window
     for up to 30 s after Cancel and reverse `pairing-claim-retry.md` decision 3, which its
     test ("shows no code while the helper's claim settles") holds.
   - **What the window holds** is whatever it drew last: the paired view after `#forget`'s
     cases (Unpair included, and a second press does nothing, since `unpair` returns when
     nothing is held), and the unpaired view after a cancel.
   - **The wait's bound is new.** On main no draw waited for any forget, and the keychain's
     forget was a bare `rm`. For the keychain, a forget lands behind any keep still sealing,
     whose bound is a keychain prompt: one the user asked for by pairing, or one they did not,
     raised by the link's re-seal of a key the keychain refused before. For the helper, it is
     its answer to the forget, with no timeout short of the connection's close (`HelperGone`);
     the helper answers at once (`helper.ts` `forget`).
   - **Why this trade.** Not waiting says unpaired with the key on disk. That is the defect
     fixed here: a sign-out that leaves a key, and a later write landing on what comes next.
   - **A fourth "unpairing" state, not built.** It would only change the held view's words,
     and it needs a new view state, its words, the page's branch and an e2e fixture, for a case
     reached only while a keychain prompt is open or the helper has not yet answered.
5. **Rejected.** A queue in `Pairing` alone: it orders the pairing's asks, but leaves the
   sign-in's and the settings' same race, and a store whose writes are not ordered for every
   caller. Holding `#paired` until its forget lands: the runner and a seal would then see a
   dropped device as held.

### The cases the lane named

- **Sign-out**: the window's sign-out awaits Unpair, which now ends once the key is gone.
- **A revoke from the doors**: the link's `revoked` forgets as Unpair does; the window says
  REMOVED only once the forget landed.
- **Replacing a pairing**: the old keychain copy is its own `KeychainStore`'s file, forgotten
  once the new pairing holds its device; nothing else writes it then, and its `Kept` orders it.
- **A quit mid-seal**: the rename is atomic, so the key is either kept (the next start opens it
  paired) or not (the device held but never sealed strays, as owed in `pairing-claim-retry.md`:
  `untangle/pairing-seal-refused`, unchanged here). A quit after an Unpair's revoke but before
  its forget lands leaves a key the doors refuse: the next start's link says REMOVED and forgets
  it.

## Tests

`desktop/runner/pairing-cancel.test.ts`, in Node, Electron's keychain stood in with a seam that
holds the next seal until the test lets it go, each kept file's landed keep (its rename) and
forget a step:

- A keep held, then a forget and a keep asked: they land after it, in order, the later value
  last (`Kept`, the settings' case).
- A forget that fails, a keep asked behind it: the keep lands.
- The e2e's race, deterministic: the app's own poll pairs, its seal held; Unpair's revoke runs,
  the pairing unpaired, a view asked; then the seal is let go. Unpair resolves, and the view
  says `unpaired`, only with the keep and the forget landed, in that order, and nothing is
  written after.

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
