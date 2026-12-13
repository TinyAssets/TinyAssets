# h2-keys as built (2026-12-06)

`untangle/h2-keys`, owed by `canary-key.md`. H2's probes (`platform/deploy/h2-probes.ts`, mode
`h2`, the live stage's first step: `tasks.md` §5 and Step 8 item 1) read four `production`
secrets a person made: `TA_PROBE_KEY` and `TA_PROBE_KEY_B` (two owners' API keys, minted in the
owner app), `TA_PROBE_KEY_ID` (the first key's id) and `TA_PROBE_APP_TOKEN` (owner A's own
first-party app token, for the revoke probe). The founder's rule: no person in the platform's
plumbing. The canary already mints its own key each run (`canary-key.md`).

## Research (Fact 14; the repo only, nothing live read)

- **What each probe needs** (`h2-probes.ts` as it was):
  - 1, 3, 4, 6 (A's scripts), 7 (A's script whose caller leaves): owner A's key, whose grant
    serves `code`. A full key does.
  - 2 and 6 (another owner's call meanwhile): owner B's key, a second owner object.
  - 5, while A's script loops tool calls: an owner app read of A's (`/app/api/keys/list`, with
    the app token) timed, then A's key revoked (`/app/api/keys/revoke` with its id), and the
    script's next call refused.
- **Where the revoke acts.** The app's `keys/revoke` (`doors/src/api-keys.ts` `revokeKey`) calls
  the object's `grantRevoke`, which is `revokeClient` in one unit (`owner/src/grants.ts`), then
  deletes the key's directory entry. The canary mint's retire (`probeKeyMint`) calls the same
  `revokeClient`, and the doors delete the entries too (`doors/src/operator.ts` `canaryKey`).
  A script's call is refused by the object's grant check on that call, whatever path revoked
  it; the app's session plays no part in the revoke's reach.
- **What the app read measures.** Whether A's object serves another caller while A's script
  loops tool calls (`tasks.md` §5: "a revoke, an owner app read and the alarm reach the owner
  object promptly"). The app's `keys/list` is one read of A's object (`keyList`); a read by
  another of A's keys (`agents_list` through `/api`) is one read of the same object, by another
  client, as the app is.
- **What an app session is.** The object mints it at sign-in (`owner/src/sessions.ts`); the
  doors forward it only on the owner surface with the cookie and the first-party token
  (`doors/src/session.ts`), and it is the proof every widening takes (`owner/src/door.ts`
  `LiveSession`): keys, grants, model sources, policy. An operator door minting one would hand
  the operator channel an owner's whole interactive authority, logged a year, for a probe that
  needs one revoke.
- **What the operator channel already does** (`canary-key.md` decisions 1 to 4): `canary.key`
  mints a full key for an owner the control record's `canary` list names, from its id and its
  secret's hash alone, and retires that owner's probe keys an hour old. Its args and answer are
  the audit log, so no secret rides it.
- **Which owners.** The control record's `canary` list holds the platform's test accounts, in
  the order `canary+=` added them; the stage lists its two (`checklist.md`, the stage's step 4).
  The canary runs as the first. H2 needs two owner objects: the first two.
- **Code mode.** Each probe owner turns code mode on in its owner app before H2
  (`codemode-off.md` 1): the owner's policy, written in its session (`policyWrite`). It is one
  setting of the account, made when the founder first signs in as it (the stage's step 5, where
  it also connects the canary's model source, `canary-key.md` "Weighed"); it holds no secret and
  does not age. Not in this change's scope (below).

## Decided

1. **H2 mints its keys through `canary.key` each run, as the canary does; nothing is stored.**
   It reads the control record fresh, refuses to run unless the record admits owners and its
   `canary` list names two, and mints, for the first, A's probe key and A's reader key, and for
   the second, B's key. Each secret lives in the run's memory; only ids and hashes cross the
   operator channel. The four `TA_PROBE_*` secrets go from the code and the workflow, and a
   guard (`ci/guards/environment.test.ts` `RETIRED_SECRETS`) fails any workflow or action that
   names one again.
2. **The revoke probe revokes A's key through a new op, `canary.revoke`, not an app session.**
   The doors take it only for an owner the control record names a canary owner, as
   `canary.key`; the object's `probeKeyRevoke` (the reserved caller's, class `admission`)
   refuses any key not named `PROBE_KEY_NAME`, so the platform revokes only its own probe keys,
   and revokes it as the owner's revoke does (`revokeClient`); the doors delete its directory
   entry. Its answer is the key's id and the object's own revoke time in ms (`revoked_at_ms`,
   from the grant's stamp, the one each call's admission is held to; the key row's is whole
   seconds), so the row reads when the revoke landed in the object, to the millisecond as the
   old probe's own clock did, not when the queue answered. A redelivery revokes nothing again
   and answers the same time. Its args are the key's id alone.
3. **The app read becomes a read by A's second key**, timed during A's script: one read of the
   same object by another client.
4. **H2 revokes every key it minted when it ends**, pass or fail (A's is revoked by probe 5
   already, and a second revoke answers the same). A key it cannot revoke sets exit code 1, and
   what failed first still ends the run. A script started and awaited later has its failure
   handled when it starts, so an earlier failure never ends the process mid-cleanup. A run that
   crashes leaves keys the next mint for that owner retires once an hour old (`PROBE_KEY_S`), as
   the canary's. A guard runs `main` over a fake account (`deploy/guards/h2-probes.test.ts`).
5. **One module mints and revokes the platform's probe keys** (`deploy/probe-keys.ts`): the
   platform's account from the Cloudflare token, the control record, `canary.key` and
   `canary.revoke`. The canary and H2 both use it; the canary's three private copies go
   (`canary.ts`'s one edit, kept to its key section and imports beside the open #5912's hunks).
6. **Mode `h2` reads the Cloudflare token and `OPERATOR_KEYRING`**, as every other mode that asks
   the operator channel (`owner`, `restore`, `erase`), and the kit no longer imports
   `h2-probes.ts` for its row: the probes import the kit's helpers, as the canary does. The
   token's name has one owner, the kit's `CLOUDFLARE_TOKEN` (`deploy.ts`), which every mode's
   row, the canary's `INPUTS` and `probe-keys.ts` read: `probe-keys.ts` cannot own it, since
   the kit cannot import a module that imports the kit while `h2-probes.ts` is the entry.

### Weighed and not built

- **An operator door that mints an owner's app session.** Hands the channel every widening an
  owner's session makes, for one revoke the key path proves the same way.
- **A revoke through the next mint's retire.** It retires only keys an hour old; the probe
  needs one revoked now, mid-script.
- **A reader through A's probe key itself.** A different client is what the app read was.
- **Turning code mode on through the operator channel.** A second widening of the platform's
  line (an owner's policy, a session's alone today), for a setting made once per test account
  in the sign-in the stage already needs, which does not age, and which H2's own pass makes the
  default. Owed below for the founder's call, not built here.

## Problems, under the fix that removes each

- The platform's probes mint what they need each run.
  - `h2-probes.ts` read `TA_PROBE_KEY`, `TA_PROBE_KEY_B`, `TA_PROBE_KEY_ID` and
    `TA_PROBE_APP_TOKEN`, made by a person and stored by hand; the revoke probe was skipped when
    the last two were unset, a pass-shaped skip.
  - `platform-deploy.yml`'s apply job held the four.
- One module for the platform's probe keys.
  - `canary.ts` held `platformOf`, `recordOf` and `probeKey` privately; H2 needs each.
  - `deploy.ts` imported `h2-probes.ts` for its row's input names, so `h2-probes.ts` could not
    import the kit's helpers without a cycle.
- The doors' canary ops share one scope check (`canaryOwner`), so `canary.key` and
  `canary.revoke` cannot drift.

## As built

- `contract/src/operator-message.ts`: `canary.revoke`, args `key_id`.
- `contract/doors.json`, `owner/doors.json`, `contract/src/owner-doors.ts`: `probeKeyRevoke`,
  class `admission`, the reserved caller's, in the grants module; `requests.ts` and
  `door-map.ts` regenerated.
- `owner/src/grants.ts`: `probeKeyRevoke`.
- `doors/src/operator.ts`: `canary.revoke`; `canaryOwner`, the two ops' one scope check.
- `deploy/probe-keys.ts`: `platformOf`, `controlOf`, `mintProbeKey`, `revokeProbeKey`, over a
  `ProbeWorld` (env, fetch, clock). `deploy.ts`: `CLOUDFLARE_TOKEN`.
- `deploy/canary.ts`: its key section uses them.
- `deploy/h2-probes.ts`: mints its three keys, probes, revokes them; no stored input.
- `deploy/deploy.ts`: mode `h2` reads the token and the ring; no import of `h2-probes.ts`.
- `platform-deploy.yml`: the four secrets go. `ci/guards/environment.test.ts`:
  `RETIRED_SECRETS`.
- `cutover.json`: the two edits' import names go with the import; H2's guard is deleted with
  its probes.
- `checklist.md`, `tasks.md`: H2 stores nothing. The owner-object spec's grant rule: the
  reserved caller may revoke its own probe keys.
- Tests: `owner/test/admit.test.ts` (the revoke, by the platform's line alone, of its own
  keys alone), `doors/test/operator.test.ts` (`canary.revoke` on a real owner object),
  `deploy/guards/probe-keys.test.ts` (the revoke's ask and answer), `deploy.test.ts` (mode
  `h2`'s inputs), `canary.test.ts` (its messages).

## Owed

- [ ] live: H2 on the stage (Step 8 item 1) mints its three keys and revokes them, and its
  revoke row names the object's revoke time in ms.
- [x] ~~`untangle/h2-codemode`: research first whether the platform should turn the probe
  owners' code mode on itself (the founder's call), or leave it the owner's one setting at the
  stage's first sign-in, as "Weighed and not built" leaves it.~~ Researched (`h2-codemode.md`):
  it stays the owner's one setting, turned on by a person signed in as each stage test account.
  Every path that removes the step widens the platform's line into an owner's policy, adds a
  special case, or reverses call 10 before H2, and each needs a build and a deploy first.
  Widening the line or reversing call 10 is the founder's; neither is recommended. No build
  follows.
