# canary-key-choice as built (2026-12-07)

`untangle/canary-key-choice`. Stage deploy run 47770239837 (main b6c6fce6f) promoted every
Worker, and every canary check passed but one: `FAILED (exit 13) the full run: ... run
run_99c4... ended waiting (key_offered)`. The canary owner has a key and no plan. Since PL2
(#5879, 2026-11-29), the place rules hold such a run until the owner chooses that key:
plans run before any API key, and a key runs only by the owner's own choice. No person
answers for the canary owner, so its full run waits until the canary gives up.

## Research (Fact 14; the repo only, nothing live read)

- **The rule** (`owner/src/runs.ts` `#pick`). A key is acceptable when the agent is pinned
  to it (`places.sources`), or by a fallback for a name with no pin (`places.metered`
  `fallback`, `fallback_agents`), or by the owner's one-run move onto a key (`Moved.key`,
  ADR-040 decision 2: "that run, once"). Otherwise a run that a connected key could take
  waits with `KEY_OFFERED`, and the owner is told which key could take it.
- **How a real owner answers** (`doors/app/app.js` `runMoves`). The run's answer carries
  `key_offer`. The app asks "Use your key for this run, or whenever no plan can?". "This
  run" is `agent/move` with `key: true` (`runMove`). "Whenever no plan can" writes
  `places.metered.fallback_agents` (or `fallback`) with `policy/write`. Both doors take
  only the owner's live session (`owner/doors.json`: `runMove` and `policyWrite` are
  caller `session`). An agent or a key can ask with `policy_propose` (caller `account`),
  but only a session applies it (`policyApply`).
- **What the canary holds** (`deploy/canary.ts`, `deploy/probe-keys.ts`). Each run mints a
  full key of the canary owner's through the operator channel (`canary.key`): an outside
  client's full grant, made with the platform's reserved line (`probeKeyMint`). That
  key's caller is `account`, never a session. So the canary can neither move its run
  onto the key nor save a fallback. A key's run answers no choices (`Launcher.chosen`:
  none for an outside client's read), so the canary reads the wait from the run's `code`.
- **The operator channel** (`doors/src/operator.ts`). Every op is MAC'd under
  `OPERATOR_KEYRING` and kept a year in the operator bucket. `canary.key` and
  `canary.revoke` act on an owner only when the control record, read fresh, names it a
  canary owner (`canaryOwner`). They reach the owner object through the platform's
  reserved caller, whose doors are class `admission` (`owner/src/door-steps.ts`: only the
  platform's doors read no admission). Those doors skip the bind step's admission and
  restore holds, so each one that must respect them checks them itself (`admissionSet`
  calls `refuseRestoring`).
- **What moving a run needs** (`owner/src/launch.ts` `move`). The waiting run's turn is
  taken with the `Moved` given. No session proof is read: the session is only who
  `runMove` admits. `Runs.movable` checks that the run waits for a place.
- **The canary owner's source.** `x5.md` 2 and 3 record it as a free tier's key that the
  founder connected once while signed in as the canary owner, a test account. Only a
  session can connect a source (`doors/src/connect.ts`). The platform keeps whether a key
  pays for a priced model (`connection_credit`). A key that pays for nothing is served
  only its source's free models (`auto.ts`, `pickable`). That is stage state, which this
  research does not read. Nothing here was read live, and no credential was searched or
  printed.
- **Others that start a run as a canary owner.** None: `deploy/` starts runs only in
  `canary.ts` `fullRun`.

## Candidates

1. **The canary moves its run onto the offered key** through a door its minted key may
   call, as an owner taps "This run". The key cannot: `runMove` takes only the owner's
   session. It should not be able to, either. Letting a key's caller move a run onto a key
   would let any full-grant key, and any agent holding one, spend the owner's key. That is
   the product rule broken for every real owner. A check for the probe key's name in
   `runMove` would be a special case in the run doors.
2. **A one-time owner setting**: `places.metered.fallback_agents: ["main"]` on the canary
   owner, saved in the stage app with the canary waiting until it is set. Someone must
   sign in to the stage app, and the production one, as the canary owner. Today that can
   only be the founder, who holds that test account's sign-in (`x5.md` 3). They would
   repeat it whenever the record names another canary owner. That keeps a person in the
   platform's plumbing, which `canary-key.md` 6 removed for the key. It also widens more
   than the canary needs: a saved fallback lets every run of the canary owner's `main`
   spend on the key, including unattended ones (a schedule its starter agent might make).
3. **An operator op, limited to canary owners, that saves that fallback.** No person is
   needed, but it is the same lasting widening as 2. It also needs a policy write from the
   platform's line, and `Policy.write` takes only a session today. That is a second kind
   of platform widening, on the policy boundary.
4. **(Found here) An operator op, limited to canary owners, that makes the one-run move:
   `canary.move`.** It is candidate 1's act, "this run, once", sent through candidate 3's
   channel. When the full run answers `waiting` with `key_offered`, the canary asks the
   doors `canary.move` with the run's id. The doors check the control record as
   `canary.key` does, and the owner object's reserved door `probeRunMove` takes the run's
   turn with `{ place: null, key: true }`. That is the same `Launcher.move` that "This
   run" calls, and the place rules see an ordinary `Moved`. Nothing is kept: the next
   day's run waits for the offer again, and the canary moves it again.

## Decided: 4, `canary.move`

- **No special case in the place rules.** `#pick` is unchanged: the move is a `Moved`, and
  `#pick` already honours one. The run doors are unchanged too. A key's caller still
  cannot move a run onto a key, so the product rule holds for every owner.
- **A real owner's flow is unchanged.** The app's offer, `runMove` and `policyWrite` are
  untouched.
- **Nothing spends what no person chose.** The canary moves only its own full run, once a
  day and once each deploy. That run was decided to run on this key (`x5.md` 2, d3 §J3), and a person connected
  the key for it (`x5.md` 3). No lasting setting lets any other run of the canary owner's
  use the key, so unattended runs never can. The door holds that limit itself:
  `probeRunMove` moves only a run waiting for the key its turn offered
  (`Runs.keyOffered`), never one waiting for room, a preference or a pinned plan. The op
  is refused for any owner the control record does not name a canary owner, as
  `canary.key` is. The key is recorded as a free tier's. If it could pay, its cost is one
  short turn a day and one each deploy (the kit's canary runs with `--full`), which the
  owner's own caps bound when set.
- **The fewest new parts.** One op beside `canary.key` (`OPERATOR_OPS`, the doors' `OPS`),
  using the same `canaryOwner` check. One reserved door in the runs module, whose move
  body `runMove` now shares, so the move lands in one place. One call in the canary.
  `KEY_OFFERED` moves to the contract (`placement.ts`) because the canary reads it from a
  run's `code`, and the kit may import only the contract.
- **Direction 8.** The canary runs on GitHub's runners and the op through Cloudflare's
  queue. No host is involved.
- **The reserved door holds what the bind step skips for its class.** A platform move must
  never start a run that the owner's own move could not. Every launch's admission already
  refuses an owner that is not admitted (`Runs.admit`), so that needs nothing new. The
  restore hold is the bind step's alone, so `probeRunMove` refuses while a restore holds
  the owner (`refuseRestoring`), as `admissionSet` does. Making the door class `work`
  instead would mean loosening the both-ways rule in `door-steps.ts` that keeps the
  platform's doors classed apart. That guard catches a misclassified platform door, so it
  stays.
- **No founder decision is needed.** The product rule is unchanged for owners, and no new
  spend or outward act is added. The platform's line already acts as the canary owner for
  its key (`canary-key.md` 4). This is the same scope, the control record's `canary`
  list, for the full run that rule decided.

### Weighed and not built

- 1, 2 and 3, for the reasons above.
- **Moving every waiting full run, not only `key_offered`.** The door refuses a run that
  waits for room (`tier_sandboxes`) with `run_not_movable`, since it is not waiting on a
  key offer (`Runs.keyOffered`), so the full run would fail at once instead of waiting its
  ten minutes for room.
- **Asking `canary.move` before the first `converse`.** There is no run to move yet, and a
  canary owner given a plan would have its run moved onto the key needlessly.

## Problems, under the fix that removes each

- The canary owner answers the key offer as the platform, for its own run, once.
  - `canary.ts` `fullRun` waited out a run held for a choice no person would make, and
    failed red each day after ten minutes (exit 13).
- One move body, whoever may move.
  - `runsDoors.runMove` held the move's seed, turn and answer inline. `probeRunMove` would
    have copied them, so both now call `moveRun`.
- A run's wait codes that a client reads belong to the contract.
  - `KEY_OFFERED` was defined only in `owner/src/runs.ts`, so the kit could not read the
    code the doors answer it. It now lives in `contract/src/placement.ts`.

## Left

- `doors/app/app.js` `WAITS` keys every wait code by its literal string, and the starter
  `schedule` skill names two of them in prose. The app is served as written, with no build
  that imports the contract. Pre-existing, and outside this change.
- `probeKeyMint` and `probeKeyRevoke` skip the restore hold too. A key minted
  mid-restore gets a directory entry whose owner row the restored object lacks, so the
  key is refused (401). No harm is done, and nothing builds on it.

## Owed

- [x] live: the next stage deploy's canary passes the full run (exit 0), its line naming
  the run answered on its engine after the canary moved it onto the canary owner's key.
  - Met by stage deploy 48024760976 (2026-12-08): "the full run passed: run ... answered on pi,
    moved onto the canary owner's key".
