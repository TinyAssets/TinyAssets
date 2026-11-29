# revoked-sandbox-notices as built (2026-11-29)

`fix/revoked-sandbox-notices`, owed by `sync-unnamed-clear.md` (#5889). When the owner revokes
an outside client, its sandbox's state notices are never let go: no later run there can read
them gone. Its events stay too.

## Research (read 2026-11-29, main after #5889)

- **What a revoke ends** (`grants.ts` `revokedWith`, in one transaction):
  - the client's key (`Keys.revoked`);
  - its sandbox's sign-ins as its runner reported them, and those the owner started there,
    each ended and its lease given back (`Launcher.clientRevoked`, `Runs.clientRevoked`);
  - its key's agents (`Ledger.removeKeyAgents`);
  - before that, its runs, wakes and held registrations (`endClient`).

  No sandbox of the client's lives on, and none can start: its grant is gone.
- **Every notice that names a client**, each by its 64-hex id (`HEX64`, `outsideClient`):
  - **states**, all made false by the revoke, since no run there will read them gone:
    - `sync_unnamed`: `<client>'s sandbox:`;
    - the placement states `model_chosen`, `preference_unmet`, `model_unranked` and
      `place_waiting`: `runsOf`'s `<agent> (..., in <client>'s sandbox):`;
    - `definition_command_dropped`: `<agent> (in <client>'s sandbox):`;
  - **events**:
    - `vendor_limit`: `<agent> (in <client>'s sandbox): ...`. Its words say what holds the
      client's schedules, which went with the client.
    - `signin_required` and `signin_lapsed`: "sign in ... inside `<client>`'s sandbox". That is
      advice the owner can no longer follow.
    - `network_unconfirmed`: "client `<client>`'s sandbox ... was stopped". It is a record of a
      sandbox that has now ended for good.
    - `held_request_evicted`: "a held call of `<client>`", "an agent registration of
      `<client>`", "a proposal of `<client>`". These are about cards, which went with the
      client (`endClient`).
  - `signins_revoked`, the revoke's own notice, is told in the revoke's unit, after the rest.
- **Where a refusal in that sandbox stays on record.** Each run keeps its own row: its state,
  code, error and result (`runs`, Past runs, `runList`). A notice is only the owner's pointer at
  it. So letting a notice go loses no record of what happened.
- **What names a client without its id.** `sync_ignore_changed` names an outside client
  writer by the owner's name for it, or 12 hex characters of its id. That is a write to the
  owner's own files, which outlives the client, so it stays.

## Decided

1. **A revoke lets go of every notice of the client's sandbox**, states and events alike
   (`Notices.forgetSandbox`). The sandbox has ended, so every notice of it is moot: a state is
   now false, and an event's advice can no longer be followed. The runs keep their own record.
   - **One path wherever a client is revoked** (review 6105224408's Important). The owner's
     revoke (`grants.ts` `revokedWith`) and a restore's fence (`restore.ts` `fence`) both call
     `clientGone`: the key revoked, with its key's agent, and the sandbox's notices let go.
     Round 1 put the drop in `Launcher.clientRevoked`, which the fence never calls, so a
     restored generation's notices of a fenced client's sandbox stayed false for good.
   - Each caller keeps only its own part. The revoke ends the sign-ins its runner reported, and
     those the owner started there (`Launcher.clientRevoked`, which tells `signins_revoked`).
     The fence has no such sign-ins: a generation holds neither a client's sandbox nor its
     sign-ins.
   - **`signins_revoked`'s own words hold `client <id>'s sandbox`**, so the drop runs before
     it: `revokedWith` calls `clientGone` first.
   - **The match is the sandbox's subject, built from the client's id:** `<client>'s
     sandbox`, as every notice of a client's sandbox names it (`runsOf`, `sync_unnamed`'s,
     `definition_command_dropped`'s, `vendor_limit`'s, the sign-ins', `network_unconfirmed`'s).
     The id is checked to be one (`HEX64`). So the owner's own notices ("your sandbox", "Your
     sandbox:") never match, nor another client's, and no notice's words can hold the subject
     by chance (the coordinator's ask, 2026-11-29).
   - It uses no list of types, and no kind column read beside the callers.
   - **Left:** a card's `held_request_evicted`, which names the client and no sandbox
     ("a held call of `<client>`"). It is about a card the client asked for, not its sandbox:
     a past eviction, as true after the revoke as before.
2. **No schema change.** The notice's own words already hold the subject.

**The tests:**
- `place-rule.test.ts`: a client's run waits, so its sandbox has a placement state. With a
  sign-in event of its sandbox, notices of the owner's own sandbox and of another client's, and a
  card's eviction naming the client, the revoke takes the sandbox's two and leaves the other
  three.
- `restore.test.ts`: a generation holding a notice of its client's sandbox and one of the
  owner's, restored, keeps only the owner's.

## Also here

- `sync-unnamed-clear.md` corrected:
  - 14 and 43: `reportSync` is the runner core's since #5888, called by the sandbox's runner
    and by a computer's `DeviceRun.run`.
  - 2: a computer's run's report is left out of the notice, not absent.
  - Its owed `untangle/device-sync` line: a device's run reports `ta.sync_unnamed` today, the
    object leaves it out (`row.place !== "sandbox"`), and the device's own subject is all that
    is left to add.
  - Its owed `fix/revoked-sandbox-notices` line ticked.

## Rejected

- **A kind column** (states and events recorded at write time), letting go only the states.
  It is a migration, and it still matches the subject in the words. And it leaves the events,
  whose advice ("sign in inside `<client>`'s sandbox") the owner can no longer follow.
- **A `client` column set by each caller.** That is a parameter on every notice path for the
  few callers that name a client. The id in the words is that same fact, already there.
