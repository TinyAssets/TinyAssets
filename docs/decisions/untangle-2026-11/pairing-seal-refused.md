# pairing-seal-refused as built (2026-12-19)

`untangle/pairing-seal-refused`, owed by `pairing-claim-retry.md` (Owed) and cited by
`desktop-pairing.md` (Left) and `pairing-store-order.md` (A quit mid-seal): **a device held
but never sealed strays at a quit**. The desktop app held the device its pairing claimed, and
opened its link, before the keychain kept its key; the link's first attach ends the pairing's
claimed row at the owner's object, so a quit before the seal landed (or after the keychain
refused it) left a device row in "Your computers" that no app could use, and nothing on the
computer to revoke it with. Read at main 0cfdf2083.

## Research (Fact 14), in short

The research is `ta-work/untangle/pairing-seal-refused.research.md`.

- **Every state, both sides.** The owner's claimed row is already the unconfirmed hold: it
  stands from the claim, and ends at the device's first attach (the first act only a holder of
  the key can do), its removal, a fenced retry, or the device's cancel, which revokes the
  device. The owner cannot tell a sealed key from an unsealed one: the secret is the device's
  alone (ADR-028's hash-only directory). Of eight quit points in the app's own keeper, the two
  strays are both a link attached before the key was durable; every quit before the attach
  leaves a claimed row the next start's end of the record revokes.
- **The helper already keeps before it links** (`helper.ts` `#claim`: `#keep`, then
  `#start`). Only the app's own keeper had the order reversed.
- **Electron's `safeStorage`** (docs read 2026-12-19): on macOS its calls "can block the
  current thread to collect user input"; the docs do not say how `encryptStringAsync` fails,
  so any rejection is a refusal (`Kept.keep`). Nothing says a later seal will succeed: the
  re-seal at each attach was a retry with no end.
- **WebAuthn Level 3** §7.1 (read 2026-12-19): the client makes and keeps the credential, the
  relying party stores it last, "If all the above steps are successful". **PostgreSQL's WAL**:
  changes are written "only after those changes have been logged ... flushed to permanent
  storage". The durable write comes before the act others rely on.
- **RFC 8628** ends an abandoned authorization by time (`expires_in`); `pairing-life.md`
  removed that lapse by the founder's answer, every pairing ending by an event. An owner-side
  expiry of an unsealed hold would need that window back, or a "kept" message from the device,
  which the first attach already is once it follows the keep.

## Decisions

1. **A pairing keeps its device before it holds it** (`pairing.ts` `pair`). The device its
   claim answered is recorded, then kept by its store (the keychain's seal, or the helper's
   keep), and only then held: attached, its link opened, the code and Cancel gone. So the first
   attach, which ends the claimed row, always follows a durable key, and a quit at any point
   before it leaves a claimed row beside the record, which the next start ends at the doors,
   revoking the device (`pairing-claim-retry.md` decision 4, unchanged). The owner side and
   the record are unchanged: the claimed row is the hold, its first attach the seal's
   confirmation.
2. **A keep that fails fails the pairing, loudly** (Fact 8), before the device is held, and
   the device is dropped (decision 3). A store that answers it did not keep the key fails the
   pairing in that store's own words (`DeviceStore.notKept`, data, not a branch): the
   keychain store's "This computer did not keep its key, so it was not paired: its keychain
   may be locked or its prompt refused, or its disk refused the write. Pair again once it can
   keep it." (its seal refused, or its file's write or rename failed: `Kept.keep` answers false
   for both and never throws; review 6136a), and the helper's "The protected
   copy did not keep this computer's pairing, so it was not paired. Pair again." (the helper
   says it is not paired), so no keychain is blamed where none was asked (review 6136). A keep
   that throws (the helper's connection lost, `HelperGone`) fails it as any failure before the
   held point does, said in its error's words, as every other ask of the helper is. This is
   `desktop-pairing.md`'s reason for "No keychain, no pairing", applied to a keychain that
   refuses now. Gone with it: the key held in memory for the run, the re-seal at each `online`,
   `Paired.sealed`, `#seal`, the view's `kept`, and the window's "Your keychain has not kept
   this pairing yet" line.
3. **One drop for any device answered but not held** (`#dropped`, which was
   `#claimCancelled`, the helper's alone). The store forgets what it kept of it, then the
   owner's object revokes it, each failure said apart, then the pairing is ended at the doors:
   the app's own poll's device and a helper's alike, so a Cancel during the seal (the keychain's
   prompt up, the code still shown) drops the key sealed meanwhile. A device answered is
   forgotten in the drop's first turn, before the code goes, so a draw while unpaired waits for
   that forget (`pairing-store-order.md` decision 4). The forget's failure now reads "the
   computer it had paired was not forgotten here", true of both stores.
4. **An Unpair while a pairing is under way waits for it to settle** (`unpair`): it cancels the
   pairing and resolves once its device is dropped. A sign-out unpairs first, so the drop's
   revoke runs while the sign-in stands; and an Unpair during the seal resolves after the key's
   forget, as `pairing-store-order.md` promised of an Unpair while the key seals.
5. **The held pairing's record forget checks nothing** (`#claimedHeld`). It is asked in the turn
   the device is held, and a Pair while a device is held asks nothing, so the record is that
   pairing's: the code check (`pairing-claim-retry.md` M25, an Unpair and a Pair during a slow
   keep after the held point) guarded a case the keep's move removes.

## Each quit point, as built

| Quit at | Next start | Result |
|---|---|---|
| asked, polling | ends the pairing | clean |
| claim answered, record not naming it | ends it: the claimed row's device revoked | clean |
| record naming it, keep in flight or refused | ends it: revoked (no link has attached) | clean |
| kept, before the record's forget | forgets the record, opens paired | clean |
| held | opens paired | clean |

What stays: a computer whose app never starts again stays in "Your computers" (a never-seen one
if it quit before its keep), the owner's Remove its end, as any computer uninstalled.

## Tests

`desktop/runner/pairing-cancel.test.ts`, in Node, Electron's keychain stood in (now able to
refuse a seal, as the e2e's `KEYCHAIN_LOCKED` does), each opened link a step:

- A key the keychain refuses: the pairing fails in the keychain store's words, the key's file
  forgotten, the device revoked, the pairing ended, no link opened, the view unpaired.
- A helper that does not keep its device: the pairing fails in the helper store's words, and
  the device is dropped (review 6136; on beb99923b it said the keychain's words).
- A seal held: no link opens and the view says `pairing`; a quit then, and the next start ends
  the pairing at the doors.
- An Unpair while the key seals: once the seal lands, the key is forgotten, the device revoked
  and the pairing ended; the Unpair resolves after the forget and the revoke, and the first
  unpaired draw comes after the forget.
- An Unpair during the helper's keep: the helper forgets and the owner revokes before the Unpair
  resolves, the pairing ends, and a Pair asked meanwhile asks after it.

Each fails on main 0cfdf2083 (a refused seal resolves paired; the view says `paired` while the
key seals, its link opened; an Unpair during the seal revokes the held device after its keep;
the helper's first pairing resolves). Replaced: "leaves a newer Pair's record, an Unpair and a
Pair coming during its keep" (its Unpair now cancels a pairing not yet held: the fourth test)
and "an Unpair while the key still seals" (its device was held while sealing: the third).

`desktop/test/app.e2e.mjs` (Electron, CI only): "a key the keychain refuses to seal pairs
nothing, and says so; signing out unpairs a computer paired": on the locked keychain the
owner's approval ends in the keychain store's words, nothing is written, and the owner's app
lists no computer; then, on a keychain that seals, a pairing and a sign-out leave none,
keeping the sign-out's unpair proved (its mutation in `desktop-pairing.md`).

## Mutation runs

Each mutation was applied by a script (`ta-work/untangle/pairing-seal-refused-src/mutate.py`),
each new test run alone against it (a failing test can leave its pairing's end running into
the next, so the file's own run overcounts), and the file restored. Every one fails one at
least; the whole file fails under each too.

| # | Mutation | Refused seal | Link once kept | Unpair while sealing | Helper's keep |
|---|---|---|---|---|---|
| M1 | `pair`: the device held and linked before its keep (main's order) | fails | fails | fails | fails |
| M2 | `pair`: a refused keep held anyway | fails | | | |
| M3 | `pair`: the cancel not read after the keep | | | fails | fails |
| M4 | `unpair`: a pairing under way cancelled, not waited for (main's) | | | fails | fails |
| M5 | `#dropped`: only a helper's claim dropped (main's `#claimCancelled`) | fails | | fails | |
| M6 | `pair`: the code gone before the drop's forget is asked | | | fails (the first unpaired draw before the forget) | |
| M7 | `#dropped`: the revoke skipped, the pairing's end alone revoking | fails | | fails | fails |

M7 also fails the six older drop tests (each names the revoke's step).

M8 (review 6136), `pair`: one fixed message for any store's refused keep (beb99923b's): fails
"fails in its store's own words when the protected copy does not keep its device".

## Corrections to the shared logs

Each line below carries a note "corrected by `pairing-seal-refused.md`" saying what changed.

- `pairing-claim-retry.md`:
  - Owed: `untangle/pairing-seal-refused` ticked and struck, with what was built.
  - Decision 3: `#claimCancelled`, now `#dropped`.
  - Decision 4: "once the keep is done, sealed or not" (`#claimedHeld`'s check gone); the
    Unpair and Pair during a slow keep (review 6123g); its closing stray.
- `desktop-pairing.md`:
  - The design, "One keychain module" (review 6136): what a refused seal means is each caller's.
  - The design, "A key the keychain refuses to seal": a refused seal fails the pairing.
  - Left, "A claim answered once and lost": its one case left.
- `pairing-store-order.md`:
  - Research, "Where a kept key is written": `#seal` and its re-seal at `online` gone, the
    device kept once before it is held (review 6136a); `#claimCancelled`, now `#dropped`.
  - Decision 3 (review 6136): `#seal` gone.
  - Decision 4, "A cancel" (review 6136): the drop's forget asked before the code goes.
  - Decision 4, "The wait is new": the re-seal's prompt gone.
  - The cases, "A quit mid-seal": the claimed row the next start ends.
  - Tests, "The e2e's race, deterministic" (review 6136): replaced by this log's third test.
- `platform/desktop/app/keychain.ts` `Kept.keep` (review 6136): its doc no longer says every
  caller holds a refused secret in memory.

## Owed

- [ ] A pairing on a real macOS keychain whose prompt the owner refuses says its keychain did not
  keep its key and leaves no computer in Your computers; one allowed is paired and kept
  (`live:` the founder's first run on their own computer, with `desktop-pairing.md`'s Owed
  line).
