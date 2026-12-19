# pairing-life as built (2026-12-19)

`untangle/pairing-life`, owed by `limits-guard.md` (Owed; "The five caps no platform fact stood
behind"): `PAIR_S` removed by the founder's answer of 2026-12-19 (comment 7859944169 on
#6069), with research section 11 of `limits-guard.research.md` and its review-6069m addendum.
A pairing's life is its row's. Read at main 94b08afa8.

## Research (Fact 14), in short

The research is `ta-work/untangle/pairing-life.research.md`.

- **What held a pairing to 900 s.** `PAIR_S` minted the `pair` token's expiry and the row's
  `expires_at`. `devicePoll` stopped at `expires_in`, and `claim` answered `expired_token` past
  it. Removing the lapse alone would leave two holes. An approved pairing nobody claims would
  stand for good, because the owner's deny and list reached only `pending` rows. And any process
  that copied the code could claim it, because only a helper's pairing needed a proof.
- **RFC 8628** (read 2026-12-19). §3.2 makes `expires_in` REQUIRED, and §3.5 sets no ceiling on
  the interval. RFC 8628 keeps a fixed life against guessing (§5.1) and phishing (§5.4), both
  risks of a flow anyone starts and anyone answers. Here only the owner's token asks and only
  the owner's session answers. Our own desktop is the only client.
- **RFC 7009** (read 2026-12-19) is how a client ends a credential. It POSTs the token itself
  and gets 200 whether or not the token was valid. The cancel door takes this shape.
- **GitHub, Google and Microsoft** use 900 s, 1800 s and 15 minutes. None is a setting, and each
  is an open flow.

## Decisions

1. **Every pairing names a key, and its claim proves it.** `devicePair` requires `key` (an
   Ed25519 public key) and takes `helper: true` when it is the protected install's helper's key.
   `devicePairClaim` refuses any poll that lacks that key's signature over the code hash
   (`claimMessage`, checked by `keySigned`, which was `helperSigned`), whatever the row's state.
   The keychain app makes a fresh pair at each ask (`desktop/app/pairing.ts`). It holds the
   private half in memory only. The 6069m addendum said "in the keychain", but the key serves
   only the poll that asked. A pairing cut short by a quit is cancelled, not resumed, so no
   store is written. `HELPER_KEY` and `HELPER_SIGNATURE` were renamed `PAIRING_KEY` and
   `KEY_SIGNATURE`.
2. **The row is the code's life.** `PAIR_S`, `expires_at` and `expires_in` are gone. The `pair`
   token is minted with no expiry of its own. `LEASE_LIVED` was renamed `ROW_LIVED`, because it
   now covers a lease's tokens and a pairing's code alike, and each lives while its row stands.
   `pairCode` refuses a `pair` token that carries any expiry, and `mintToken` refuses
   `ROW_LIVED` for a socket ticket. Migration 54 makes `device_pairings` again, empty, with
   `key` and `helper` in place of `helper_key` and no `expires_at`. The table is never
   exported, and a pairing in flight at the migration is paired again. The table is a rowid
   table now. Its rowid is the order of asking, which a whole second's `created_at` cannot
   separate (the doors' test asked 17 pairings in one second).
3. **Every unclaimed pairing ends by an event.**
   - Its claim.
   - The owner's withdrawal. `devices/answer` with `approve: false` reaches pending and approved
     pairings. The list shows both, each with its `state`, and the app's devices page shows
     approved ones under "Approved, not yet claimed" with a Withdraw button.
   - Its device's cancel, at a new door beside the token door, `DEVICE_CANCEL_PATH`
     (`/device/cancel`, the UNBOUND door `devicePairCancel`). The doors check the code's MAC
     and the object deletes the row. The answer is 200 `{}` whether or not the row stood, and a
     code that does not verify gets `invalid_grant`.
   - An erasure.
   - A new pairing past `MAX_PAIRINGS`, which deletes the oldest. It is never refused, and
     `TOO_MANY_PAIRINGS` is gone.
4. **The app records and cancels.** The app writes the device code to `pairing.txt` in its
   data, mode 0600; the code claims nothing without the key. It cancels that pairing at the
   doors when `pair()` ends, however it ends, when the app next starts, and before it asks
   another. If the doors do not take the cancel, the record stays and the next ask says so
   (`NOT_ENDED`).
5. **The interval is held at `LINK_PING_S`, 30 s, on both sides.**
   - The row's `slow_down` uses `MIN(interval + ?, LINK_PING_S)`.
   - `devicePoll` caps its first wait, its wait after a `slow_down` and its wait after a poll
     with no answer.
   - `LINK_PING_S` moved from the no-cap table to a technical-ceiling row. A linked device
     already pings at that cadence, and RFC 8628 sets no ceiling.
   - `desktop-pairing.md` now says the poll ends only by an answer or the owner's cancel.
6. **Deploy order (`deploy/guards/handed.test.ts`).** The owner deploys before the doors, so
   for one release the owner still takes what the doors' version before hands, and still
   answers what it reads.
   - `devicePair`'s `key` is optional in `contract/doors.json`. The handler still refuses a
     pairing with no key, so a pairing asked through the old doors during the deploy fails,
     and says why.
   - `helper_key` is `dropped`: it is taken and left out.
   - The answer keeps `expires_at`, marked `unread`. Its value is `ROW_LIVED`, the code's
     expiry as minted. The new doors never forward it.
   - Owed below.
7. **Rows rewritten.**
   - The `PAIR_S` row is gone.
   - The `MAX_PAIRINGS` row now says the oldest gives way, and the `MAX_DEVICES` row says a
     claim is refused.
   - The `ROW_LIVED` row covers the pairing's code.
   - `POLL_MAX` now reads "its key's `proof`".
   - The comments at `limits.ts` and `schema.ts` migration 37 no longer rest on `PAIR_S`.
   - The doors read no field of `devicePairCancel`'s answer, so `contract/doors.json` declares
     none (`guards/answer-reads.test.ts`).
   - Found on the way and fixed here (Fact 17): the poll's body check compared sorted keys by
     hand, a key-set test outside `contract/src/checks.ts` that the kernel guard refused. Both
     doors now use `keyed`.

## Notes

- **Migration number.** #6096 (`untangle/vendor-limit-move-2`, not merged) also takes migration
  54. Whichever of the two merges second renumbers its migration to 55, along with its `FORWARD`
  entry and the comments that name it, and pins its lock again from main's
  (`node ci/kit/locks.ts pin owner HEAD`). If that is this branch, its 55 is the pairings'
  rebuild: `owner/src/schema.ts` (the migration and the line on migration 37), the
  `EXPORT_SHAPE` count in `owner/guards/migrations.test.ts`, and this log's decision 2.

## Mutation runs

Each mutation was applied with `sed`, its test run once, and the file restored with `sed`.

| # | Mutation | Test | Result |
|---|---|---|---|
| M1 | `devicePoll`: `slow_down` wait not capped | `contract/guards/device-poll.test.ts` | fails (waits 35, 35) |
| M2 | `devicePoll`: failed-poll wait not capped | same | fails (waits 60, 120) |
| M3 | claim SQL: `interval + ?` with no `MIN` | `owner/test/devices.test.ts` | fails (interval 40) |
| M4 | `pair`: no slot given up past `MAX_PAIRINGS` | same | fails (17 rows) |
| M5 | `answer`: reaches `pending` only | same | fails (withdraw) |
| M6 | `pairings`: lists `pending` only | same | fails |
| M7 | `cancel`: deletes nothing | same | fails (`slow_down`, not `expired_token`) |
| M8 | `devicePairClaim`: proof checked only with no row | same | fails (copy claims) |
| M9 | `pairCode`: takes a `pair` token with an expiry | `doors/test/binder.test.ts` | fails |
| M10 | doors: `/device/cancel` not routed | `doors/test/device.test.ts` | fails (405) |
| M11 | audit: `LINK_PING_S` row's figure 31 | `ci/guards/limits.test.ts` | fails |

`desktop/app/pairing.ts`'s record and cancel are proved only by the desktop end-to-end test
(Electron, CI only). It asks, quits, starts again, and finds the pairing gone from the owner's
list.

## Owed

- [ ] live: once the stage serves no doors version before this PR, take out `devicePair`'s
  `expires_at` and its `dropped` `helper_key`, and require its `key` (`contract/doors.json`,
  `owner/src/devices.ts` `PairRequest` and `devicePair`), as `deploy/handed.ts` says.

The `limits` row of `docs/commitments.md` stays owed on the other limits lines.
