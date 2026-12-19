# pairing-claim-retry as built (2026-12-19)

`untangle/pairing-claim-retry`, owed by #6121's review (6121d): a claim the owner's object
recorded, whose answer was lost on the way, was refused `expired_token` at its retry, so the
computer believed it was not paired while a device row stood that it did not know about. The
app's gone-message worked around it ("remove any computer you do not know, or one with this
computer's name that was never seen"). Also review 6121e's carry-over (Fact 17): the
`fact15-defaults.md` line on the five caps, true again. Read at main 8cf9e8ee2.

## Research (Fact 14), in short

The research is `ta-work/untangle/pairing-claim-retry.research.md`.

- **Where an answer is lost.** Between the object and the doors (the key's directory entry is
  then never written, nor a replaced device's deleted), or between the doors and the device; a
  Worker's handler is cancelled when its client goes, so the second can leave the first's
  writes undone too. `devicePoll` treats a poll with no answer as failed and polls again, with
  the same proof.
- **RFC 8628** (read 2026-12-19) says nothing of a token request after success: §3.5 defines
  the answers, and that a client stops at any error but `authorization_pending` and
  `slow_down`. **GitHub's** and **Microsoft's** device flows (docs read 2026-12-19) say nothing
  either, and give a code 15 minutes; a lost answer costs their user a new sign-in.
- **RFC 6749 §4.1.2** refuses a second use of an authorization code, and RFC 9700 §4.2.4
  repeats it, because a bearer code's second use may be a thief's. Ours is not a bearer code:
  every claim carries its pairing key's proof over the code's hash, and only the device holds
  that key, so a retry with that proof is the same device. RFC 9700 §4.14.2 names the same
  reasoning for a refresh token bound to its client.
- **Refresh-token rotation** is the same problem for a single-use token. Auth0's reuse interval
  answers a retried refresh token "to account for potential network concurrency issues" with
  newly issued tokens, not a replay of the lost ones.

## Decisions

1. **A claimed pairing stays until its device has its key.** The claim's unit sets the row
   `claimed`, naming the device it made (`device_pairings.device`), instead of deleting it.
   A poll of a claimed pairing is its device's retry: its proof is checked as any claim's
   (the row's key), and it is answered as the claim was, `{ paired, device_id, name,
   replaced }`, the doors' new key id unused. Same claim means: the same code hash (the row's
   key), the same pairing key's proof, and the row `claimed` with its device standing. A
   different key's proof is `invalid` (`NOT_DEVICES_CLAIM`), as before; a claim after the
   device was removed hears `expired_token`.
2. **A retry is keyed with a new secret, the same id.** The doors make a fresh key at every
   poll and answer the device's id with this poll's secret (`api-key.ts` `presentedKey`),
   writing `k:<device_id>` again, so the lost secret opens nothing. No secret is kept or
   derived: ADR-028's hash-only directory holds. A replaced device's revoke runs again,
   finding it gone, and its directory entry is deleted again.
3. **A claimed row ends by an event.**
   - The device's first attach (`Devices.attached`, which was `seen`): its key is in its
     hands. From then on a retry hears `expired_token`, so no retry rotates a key in use.
   - The device's removal (`Devices.remove`, beside its helper's and sync rows).
   - A restore's fence: a retry finds its device revoked, hears `expired_token`, and the row
     goes.
   - The device's cancel (`devicePairCancel`), which now revokes the device a claimed pairing
     made (`revoked` in its answer, whose directory entry the doors delete): a device that
     cancels a claim never kept its key.
4. **The app forgets its record once the device is kept.** `pair()` deletes `pairing.txt`
   after the keep, so its `finally` cancels only a pairing that made no kept device; at the
   app's start, a record beside a kept device (a quit between the keep and the forget) is
   forgotten, never cancelled. A lost answer, then a quit or a cancel before the retry, now
   revokes the device at the app's next cancel: no stray computer.
5. **`MAX_PAIRINGS` counts only pairings not claimed**, and only those give way. A claimed row
   names a standing device and goes with it, so there are at most `MAX_DEVICES` of them
   (`owner/guards/owner-bound.test.ts` counts both).
6. **Migration 55** makes `device_pairings` again, empty, as 54 did: `state` takes `claimed`,
   and `device` is set exactly while it is. The table is never exported (`FORWARD` null).
7. **One revoke.** `deviceRevoke`, a replacing claim and a cancel's claimed device each ran
   the same four steps; now one `revoke` (notices let go, the row and what is beside it gone,
   live runs settled `unknown`, the socket closed).
8. **One gone-message.** The helper passes the doors' `error` through (`{ ok: false, error }`)
   in place of its own "the pairing has ended", keeping `said` for its own failures; the app
   words the doors' answer in one place (`pairing.ts` `refused`), for its own poll and the
   helper's alike. `expired_token` now reads "This pairing has ended, and this computer is
   not paired. Pair again.": the poll hears it only when no device from its pairing stands
   unattached (pushed out before its claim, cancelled, erased, or its device removed or
   fenced), so there is nothing to remove.
9. **Rows rewritten.** `desktop-pairing.md`'s Left on a lost claim is corrected to point here;
   `fact15-defaults.md`'s five caps are true today (four built, each naming its log, the hook
   timeout owed); `limits-audit.md`'s worst case moves with the claimed rows (426.7 MB under
   half); `docs/commitments.md`'s `place-desktop` row names the pairing logs.

## Deploy order

The owner deploys before the doors (`deploy/handed.ts`). For one release, old doors with the
new owner key a retry under their fresh id while the object answers the device's own, so that
answer's key opens nothing (the link says `device_revoked`, and the app says the computer was
removed): no stray, for retries in a deploy's minutes. Old doors ignore the cancel's `revoked`,
leaving that device's directory entry, a routing hint the object refuses. The new answer field
is optional, so `contract/doors.json` needs no deploy-order entry.

## Mutation runs

Each mutation was applied by a script, its test file run once, and the file restored.

| # | Mutation | Test | Result |
|---|---|---|---|
| M1 | `claim`: an approved claim deletes its row (main's) | `owner/test/devices.test.ts` | fails (retry `expired_token`; cancel revokes nothing) |
| M2 | `claim`: a claimed row answered whatever its device | same | fails (fenced retry answered) |
| M3 | `attached`: the claimed row kept | same | fails (retry after attach answered) |
| M4 | `remove`: the claimed row kept | same | fails (row stands after a revoke) |
| M5 | `devicePairCancel`: a claimed device not revoked | same | fails |
| M6 | doors' cancel: the revoked key's entry kept | `doors/test/device.test.ts` | fails |
| M7 | doors' poll: the key under the fresh id, not the device's | same | fails (retry's key) |
| M8 | `pair`: claimed rows counted toward `MAX_PAIRINGS` | `owner/test/devices.test.ts` | fails (15 shown) |
| M9 | `pairingKey`: no key for a claimed row, so no proof checked | same | fails (another key retries) |

M1 is main's behaviour: the owner's and the doors' retry tests fail on main.

`desktop/app/pairing.ts`'s forget-on-keep and its one wording are proved only by the desktop
end-to-end test (Electron, CI only), whose gone and refused texts are unchanged in their
leading words.

## Owed

Nothing owed.
