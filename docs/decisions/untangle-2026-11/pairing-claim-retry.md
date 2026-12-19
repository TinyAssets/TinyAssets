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
  repeats it, because a bearer code's second use may be a thief's. A proof alone does not
  change that: a signature over a fixed text is the same at every poll (Ed25519 is
  deterministic), so a copied `{ device_code, proof }` is itself a bearer pair (review 6123).
  RFC 9449 (DPoP) answers a copied proof with server state (a seen-`jti` set within an `iat`
  window, or a server nonce), and RFC 9700 §4.14.2 binds a refresh token to its client
  instance or rotates it. RFC 7636 (PKCE) needs neither: the client makes a secret and sends
  its hash, and only the secret's holder can finish. Ours takes PKCE's shape on the key
  itself: the device makes its key's secret, sends its hash, and signs the code's hash and
  that hash (`claimMessage`). A retry, the device's own or a copy, is then answered only a key
  whose secret the device alone holds, and a copy with another hash fails the proof.
- **Refresh-token rotation** is the same problem for a single-use token. Auth0's reuse interval
  answers a retried refresh token "to account for potential network concurrency issues" with
  newly issued tokens, because its server holds the secret it minted. Ours holds no secret:
  the device made it, so a retry needs nothing newly issued, and is answered the same key.

## Decisions

1. **A claimed pairing stays until its device has its key.** The claim's unit sets the row
   `claimed`, naming the device it made (`device_pairings.device`), instead of deleting it.
   A poll of a claimed pairing is its device's retry: its proof is checked as any claim's
   (the row's key), and it is answered as the claim was, `{ paired, device_id, name,
   replaced }`, the key id the doors offered unused. Same claim means: the same code hash (the row's
   key), the same pairing key's proof, and the row `claimed` with its device standing. A
   different key's proof is `invalid` (`NOT_DEVICES_CLAIM`), as before; a claim after the
   device was removed hears `expired_token`.
2. **The device makes its key's secret; a retry is answered the same key.** The device's
   claim (`contract/src/device.ts` `deviceClaim`, the app's `#poll` and the helper's
   `#claim` alike) makes a secret once a claim, keeps it in memory, and sends the same body
   at every poll: `{ device_code, secret_hash, proof }`, the proof over the code's hash and
   that hash. The object checks the proof over both (`devicePairClaim`), the doors write
   `k:<device_id>` with that hash and answer only `{ device_id, name }`, and the device
   composes its key (`api-key.ts` `presentedKey`). A retry rewrites the same hash, so the
   lost answer's key is the retry's. A copied body claims a key the copier cannot present; a
   copy with the copier's own hash is refused `invalid`. No secret crosses the doors, and none
   is kept or derived there: ADR-028's hash-only directory holds, with no nonce or `jti` set.
   A replaced device's revoke runs again, finding it gone, and its directory entry is deleted
   again.
3. **A claimed row ends by an event.**
   - The device's first attach (`Devices.attached`, which was `seen`): its key is in its
     hands. From then on a retry hears `expired_token`, so the pairing answers nothing more.
   - The device's removal (`Devices.remove`, beside its helper's and sync rows).
   - A restore's fence: a retry finds its device revoked, hears `expired_token`, and the row
     goes.
   - The device's cancel (`devicePairCancel`), which now revokes the device a claimed pairing
     made (`revoked` in its answer, whose directory entry the doors delete): a device that
     cancels a claim never held its device. The protected install's helper claims on its
     own connection, so a cancel can cross a poll it already sent: the app waits for the
     helper's claim to answer before it ends the pairing (the code no longer shown, a new
     Pair waiting for it), and a device the helper got that way is dropped in Unpair's order
     reversed: forgotten by the helper, then revoked through the owner's session
     (`pairing.ts` `#claimCancelled`, now `#dropped`, the app's own poll's device's too:
     `pairing-seal-refused.md`), so the user is not told the computer was removed after
     their own cancel. The revoke runs whether or not the helper forgot, and each step that
     fails is said apart in the window, as Unpair's failure is (a revoke the doors answer 404
     is of a device gone already: the object's `revoked: false`). The message opens with what
     failed the pairing, the cancel or a failure's own words, then each step of the drop that
     failed too (review 6123i: a failed record write was said as a cancel). After a cancel,
     only the cancel's own error (the abort's reason, or a request it aborted) is the cancel;
     any other error the pairing caught is said beside it, "The pairing was cancelled
     (<error>)" (review 6123j). The pairing's record is
     ended as any unheld one's, so the pairing's end tries a failed revoke again while the
     claimed row stands; the message says so, and to remove the computer if it is still
     listed, since its link may have attached first. A cancel while the pairing was asked or
     the browser opened starts no claim at all (review 6123e). A claim that has not answered in 30 s
     (`POLL_TIMEOUT_S`; the helper's poll has no timeout of its own) is left to the pairing's
     end, which revokes the device a claimed row made; if that late poll then answers paired,
     the helper keeps a revoked device, and the app says REMOVED at its link's attach, the
     next start at the latest.
   - **The rule: a pairing holds its device at one point** (`pairing.ts` `pair`, `held`),
     the app's own poll and the helper's claim alike: the device answered, its record naming
     it (decision 4), and no cancel yet. Before it, a cancel or a failure (the record's write
     among them) drops the claim (a helper's device dropped as above)
     and ends the pairing at the doors. At it, the device is attached, the code and Cancel go
     (`changed`), and the pairing can be cancelled no more. After it, nothing is a cancel: a
     step that fails (the keep, the record's forget, a replaced pairing's forget) is that
     step's own failure, the device stays, and the doors' end never runs, so it never
     revokes a held device. Rounds 6123c to 6123f each found a cancel or a failure crossing
     a step; each is now a side of this one point: a cancel during the claim (6123c), the
     code hidden and a Pair waiting while it settles (6123d), a cancel before the claim
     starts (6123e), a device answered in the same turn as a cancel (dropped: the point reads
     the cancel), and a cancel or failure after it (6123f: no drop, no end).
4. **The pairing's record names what it is for, and only what it names removes it.**
   `pairing.txt` holds the pairing's device code from the ask, and its device's id from the
   claim's answer on, written before the app holds the device (`pair`). Both claimers know
   the id then: the app's poll composes the device from the doors' `{ device_id, name }`
   (`deviceClaim`), and the helper's claim answers `paired: { device_id, name, claimed_at }`
   (`helper.ts` `#claim`). Every write, read and removal of the record runs in one chain
   (`pairing.ts` `#touched`), so no touch comes between another's read and its removal. A
   removal takes only a record that names its caller: the pairing whose device is held
   forgets the one naming its code once the keep is done, sealed or not (`#claimedHeld`;
   corrected by `pairing-seal-refused.md`: the device is held only once kept, and its
   record forgotten then, with no check, since no Pair can come between), and
   the start forgets one naming the device it opened kept. Any other record is an unheld
   pairing's and is ended at the doors (by the next ask, or at the start), which revokes the
   device its claimed row made, as main's start ended any record. The start never waits on
   its touch of the record: as any end's, its failure is said in the app's output and the
   next start tries again, and the kept device opens (review 6123i). So a keep that fails
   leaves the record for the next start to end, which revokes the device only while its
   claimed row stands; an Unpair
   and a new Pair during a slow keep leave the new record (review 6123g; now a keep
   comes before the held point, so that Unpair cancels the pairing, `pairing-seal-refused.md`);
   and a record a quit
   left beside an older device that an Unpair could not forget is ended, not forgotten
   (review 6123h). The one cost: the helper keeps its device as it claims it, before its
   answer names the device to the app, so a quit in that moment leaves a record naming no
   device beside the helper's. It is ended, which revokes that device only if its link has
   not attached yet (the doors' cancel revokes only a claimed row's device); the helper's
   link then says REMOVED, loudly, and the owner pairs again. A device held but never sealed
   strayed at a quit: corrected by `pairing-seal-refused.md`, the device kept before it is
   held, so its link's first attach follows the keep, and a keep refused fails the pairing.
5. **`MAX_PAIRINGS` counts only pairings not claimed**, and only those give way. A claimed row
   names a device row, one a device row at most, so there are at most `MAX_DEVICES` of them:
   a restore's fence keeps the device row (revoked) and its claimed row, and `#count` counts
   that fenced row toward `MAX_DEVICES` too (`owner/guards/owner-bound.test.ts` counts both).
6. **Migration 56** makes `device_pairings` again, empty, as 54 did: `state` takes `claimed`,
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
   timeout owed); `limits-audit.md`'s worst case moves with the claimed rows (415.5 MB under
   half); `docs/commitments.md`'s `place-desktop` row names the pairing logs.

## Deploy order

The owner deploys before the doors (`deploy/handed.ts`). Between the two, the old doors
pass no `secret_hash`, and the new owner refuses their claims `invalid`; the old doors also
refuse a new client's body, whose fields they do not key (`invalid_request`). So nothing is
claimed in that window, and nothing strays. The cost is the pairing: a poll answered either
refusal is no pending answer, so `devicePoll` returns it, the app's `#poll` (or the helper's
claim, whose error the app words) ends in "TinyAssets refused the pairing", `pair()` ends
the pairing at the doors (it never held a device), and the owner pairs again once the doors are
deployed: only a pairing approved in the deploy's minutes. Old doors ignore the cancel's
`revoked`, leaving that device's directory entry, a routing hint the object refuses. The new
answer field is optional, so `contract/doors.json` needs no deploy-order entry.

A client from before this change claims with `{ device_code, proof }`, which the new doors
refuse `invalid_request`. The desktop app has no published build, but the protected install's
release 1 (`desktop-v1`, each asset downloaded once) does: its helper cannot pair against the
new doors until it is installed again from a release dispatched after this merge. A helper
already paired is unaffected: the link and the report are unchanged.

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
| M10 | `claimMessage` over the code's hash alone (the first build's) | `doors/test/device.test.ts` | fails (a copy with another hash is answered, and its key written) |
| M10o | the same | `owner/test/device-run.test.ts` | fails (another hash beside the proof is claimed) |
| M11 | doors' poll: an entry with a hash other than the signed one | `doors/test/device.test.ts` | fails (no key opens) |
| M12 | `devicePairClaim`: the proof checked over a fixed hash, not the poll's | `owner/test/device-run.test.ts` | fails |
| M13 | `pair`: a cancelled helper's claim not waited for | `desktop/runner/pairing-cancel.test.ts` | fails (the helper keeps the device; the cancel then revokes it under it) |
| M14 | `#claimCancelled`: the owner revokes before the helper forgets | same | fails (order) |
| M15 | `#claimCancelled`: a failed revoke only logged (6d94dce20's) | same | fails (the cancel's message says nothing of the computer left) |
| M16 | `pair`: the code shown until the helper's claim settles (6d94dce20's) | same | fails (the view still says `pairing`) |
| M17 | `pair`: a Pair during that wait not waiting for it (6d94dce20's) | same | fails (the second Pair asks nothing) |
| M18 | `#claimCancelled`: a helper that did not forget stops the revoke (57f0fd3e8's) | same | fails (no revoke; the message names no step) |
| M19 | `pair`: a claim started after a cancel while the browser opened (main's) | same | fails (the helper claims; the pairing never settles) |
| M20 | `claimed`: an already-aborted signal not read | same | survives: `pair` checks the cancel before it starts a claim, so no aborted signal reaches `claimed` today; the check keeps `claimed` true to its own doc |
| b32 | `pair` as at b32cd1fdf (the catch reads the cancel alone, the `finally` ends whatever is held) | same | fails 3 (a Cancel during a failing replaced-pairing forget drops the held device; a failed record forget ends the pairing; a device answered in the cancel's turn is kept) |
| M21 | `pair`: the held point leaves Cancel live (`#cancel` kept) | same | fails (the Cancel reaches the helper after the device is held) |
| M22 | `pair`: the pairing's end run whether or not it holds its device (b32cd1fdf's `finally`) | same | fails (the record is read to end it) |
| M23 | `pair`: the keep and the record's forget before the held point (b32cd1fdf's order) | same | fails (a failed record forget ends the pairing) |
| M24 | `pair`: the held point not reading the cancel | same | fails (a device answered in the cancel's turn is kept) |
| M25 | `#claimedHeld`: the record forgotten whichever pairing it names (e9923ad14's) | same | fails (an Unpair and a Pair during a slow keep lose the new Pair's record) |
| 553 | `pairing.ts` as at 553d38516 (the start forgets any record beside a kept device) | same | fails 2 (a record naming no kept device is forgotten, not ended; the other only because its record never names the device) |
| M26 | `open`: the start forgets a record whatever it names | same | fails (an Unpair that could not forget, a Pair, a quit: its pairing is never ended) |
| M27 | `pair`: the record never names the device | same | fails (a quit before the forget: the start ends the kept device's pairing) |
| fea | `pairing.ts` as at fea047f1c (the start awaits its forget; the drop's message says cancelled) | same | fails 2 (a failed forget fails the start; a failed record write is said as a cancel) |
| M29 | `open`: the start waits on its touch of the record | same | fails (the start fails with the forget) |
| M30 | `pair`: the drop's message opens "The pairing was cancelled" whatever failed it | same | fails (the write's error is not said) |
| M31 | `#leftover`: the start forgets the record whatever device it names (M26 on this shape) | same | fails (an Unpair that could not forget, a Pair, a quit: its pairing is never ended) |
| d58 | `pairing.ts` as at d585735b9 (after a cancel, the message reads the cancel alone) | same | fails (a record write failing after the cancel is said nowhere) |
| M32 | `pair`: every error after a cancel taken as the cancel's own | same | fails (the write's error is not said) |
| M33 | `claimed`: cancelled with an error of its own, not the cancel's reason | same | fails (every cancel during a claim reads "The pairing was cancelled (The pairing was cancelled)"; the tests after the first fail with it) |
| M28 | `pair`: the ask's record written outside the chain | same | survives: every Pair ends the record in the chain before it writes, so its write follows every touch queued before that end, and a touch queued after it finds no older pairing's record, only this one's or none; the chain keeps the rule true by construction |
| M8 | `pair`: claimed rows counted toward `MAX_PAIRINGS` | `owner/test/devices.test.ts` | fails (15 shown) |
| M9 | `pairingKey`: no key for a claimed row, so no proof checked | same | fails (another key retries) |

M1 is main's behaviour: the owner's and the doors' retry tests fail on main. M10 is the first
build's: the doors' copied-body test (`gives a poll's body copied and sent again after its
claim no key`) fails on it.

The protected install's root trials (`desktop/test/root.mjs`, run here as root in a mount
namespace, not Electron) check that the helper's poll carries its proof over the code's hash
and its secret's hash, and that its report and link bear a key whose secret hashes to that
poll's: all 26 trials ok.

`desktop/app/pairing.ts`'s forget-on-keep and its one wording are proved only by the desktop
end-to-end test (Electron, CI only), whose gone and refused texts are unchanged in their
leading words. Its cancel of a helper's claim (decision 3) is proved in Node, Electron's
network and shell stood in (`desktop/runner/pairing-cancel.test.ts`, review 6123c): a device
the helper's poll already sent was answered is forgotten by the helper, then revoked, then
the pairing ended; a revoke that fails, or a helper that does not forget, is said apart in
the cancel's message, the revoke run either way; the code is shown no more while the claim
settles, and a Pair meanwhile asks once it has; a cancel while the browser opens starts no
claim; a claim cancelled before any answer only ends the pairing; a device answered in the
cancel's turn is dropped; and once the device is held (review 6123f), a Cancel while a
replaced pairing's forget fails drops nothing, the app's own poll whose record's forget
fails never ends its pairing, and an Unpair and a new Pair during a slow keep leave the new
Pair's record (review 6123g); at the start, a record naming no kept device is ended (an Unpair
that could not forget, a Pair, a quit), and one naming the device kept is forgotten (a quit
before its forget, review 6123h); a kept device whose record's forget fails opens, the
failure said; and a pairing whose record write fails, its revoke failing too, says the
write's error first (review 6123i); and a record write failing after a cancel in the claim's
own turn is said beside the cancel (review 6123j).

## Owed

- [x] ~~`untangle/pairing-seal-refused`: **a device held but never sealed strays at a quit**,
  whether the keychain refused the seal (locked, its prompt refused) or the keep threw. The
  app holds the device for its run, and its link's first attach ends the claimed row, so a
  re-seal that keeps failing, then a quit, leaves the device's row in "Your computers" (seen
  in that run, or never seen if the quit came before the attach) with nothing on the
  computer that names it: the next start's end of a record left finds no claimed row to
  revoke, and a record forgotten after a refused seal leaves nothing to end. Pre-existing for
  the refused seal: the decided design at `desktop-pairing.md` (A key the keychain refuses to
  seal). Two candidate fixes, to choose between by research first (Fact 14: how Electron's
  `safeStorage` and the OS keychains fail and recover, and what other device-pairing clients
  do with a credential they cannot store): record the device's id (no secret) so the next
  signed-in start revokes it, as Unpair does, which covers both; or refuse a pairing whose
  seal is refused or whose keep throws and revoke it at once, the reason the same log gives
  for a computer with no keychain.~~ Built in `pairing-seal-refused.md`, the second, sharpened
  by its research: the device is kept before it is held, so its link (whose first attach
  ends the claimed row) opens only once the key is kept, and a keep refused or thrown fails
  the pairing, which drops the device (forgotten, revoked, the pairing ended). The first
  was rejected: it needs a signed-in start, and recovers a stray rather than preventing it.
