# h2-codemode as built (2026-12-13)

`untangle/h2-codemode`, owed by `h2-keys.md`: research, as its own step (Fact 14), whether the
platform should turn the H2 probe owners' code mode on itself, or leave it the owner's one
setting, made at the stage's sign-in as "Weighed and not built" there leaves it. H2 (`tasks.md`
Step 8 item 1, the stage's first) waits on a person signing in as each of the two stage test
accounts and turning code mode on. The founder's rules: their own account is never part of the
platform's plumbing, and the shortest path to their own test (`tasks.md` §8, the stage's last
step). Research only: nothing is built here.

## Research (the repo only, nothing live read)

- **The switch.** Code mode is the owner policy's `codemode.on`, default `false`
  (`contract/src/policy-document.ts:225` `CODEMODE_DEFAULTS`), merged under the document at
  each read (`owner/src/policy.ts:136` `codemodeSettings`). Off is a recorded founder choice
  with its reason: call 10 (`founder-answers.md:87`), "off by default until its isolation probe
  (H2) passes", because in workerd one owner's looping script starved every other owner's
  object (`tasks.md:64-76`). Only H2's pass turns the default on, the value and `CODE_MODE_OFF`
  changed together (`policy-document.ts:218-230`, `codemode-off.md` 1, owner-object spec
  `codeRun`). So on-by-default is where the product is headed, and the gate to it is H2.
  Direction 2 and 3 say nothing of code mode's default.
- **Who writes the policy.** Only the owner, in a live session: `policyWrite` and
  `policyApply` are `session` doors (`policy.ts:725`, `:738`), and the owner-object spec holds
  every policy write to "a live session row" (`specs/owner-object/spec.md:352`). An agent or key
  only proposes (`policyPropose`, `policy.ts:710`, capability `propose_policy`,
  `contract/doors.json:141`), held as a card the owner answers yes to only in its session. The
  app's toggle is that write (`doors/app/app.js:1301-1334`, Connected apps, Code mode).
- **What the platform's line reaches in an owner.** The operator channel (`doors/src/operator.ts`)
  takes `owner.*` ops on any owner (state, tier, suspend, lift, admit, erase, rewrap, reseal)
  and four `canary.*` ops scoped by `canaryOwner` (`operator.ts:85`) to owners the control
  record's `canary` list names: `canary.key` mints a full probe key, `canary.revoke` revokes
  one, `canary.move` moves a probe run onto its key and `canary.state` reads the owner's notices
  and connections. The reserved caller's one
  widening of an owner is that probe key's grant (spec `:481`, `owner/src/door.ts:134`
  `widened`). None touches the policy. A full key the platform mints cannot either: it proposes.
- **Who H2 needs it on.** Both owners: A's scripts (probes 1, 3, 4, 5, 6, 7) and B's one call
  in probes 2 and 6 are `code` calls (`deploy/h2-probes.ts:101-127`, B at `:105` and `:116`).
  B's call is a script because probe 2 measures A's script against another owner's script in
  the shared code mode Worker, which a plain tool call would not.
- **Where an owner comes from.** A WorkOS sign-in admits it (`doors/src/authorize.ts:225`
  `admit`), as does the operator's `owner.admit`. The importer's line writes a policy, but only
  while an owner is `pending` (`owner/src/import.ts:8-10`), and is deleted at the cutover. The
  stage opened to both stage accounts on 2026-11-23 and the founder used it
  (`stage-findings-1.md:3-4`). An owner is admitted at its first sign-in
  (`doors/src/authorize.ts:225`), so at least one is admitted: anything done "at creation" no
  longer reaches it, and an erasure bars a name for good (`operator.ts:146`).
- **What a missed toggle does.** H2's first row says so: a probe owner's `code` call is refused
  `code_mode_off` with its reason through `/api` (`codemode-off.md` 2). Loud, not a silent pass.
- **Who is involved.** The stage accounts are test accounts, never the founder's own: the
  founder's main account never signs in to the stage (`tasks.md:130-131`), and every Step 8 item
  signs in with a stage account, the founder's own test too (`tasks.md:1027-1028`).

## Every way code mode could be on for the probe owners

1. **A person signs in as each stage account and turns it on (as now).** Widens nothing: the
   owner's own write, in its session. No special case. No real owner's policy can be touched.
   Costs one sign-in and one checkbox per account, about a minute each, once: the setting holds
   no secret and does not age, so H2's reruns need nothing more, and the stage's end erases
   both accounts. No build and no deploy stand before H2.
2. **A new operator op writes one canary owner's `codemode.on`.** Scoped by `canaryOwner` as the
   other `canary.*` ops, so no listed-out owner is reached; but whoever holds the ring and the
   Cloudflare token can list any owner (`canary-key.md` 4), and this would be the first time the platform's line writes
   an owner's policy, a session's alone today (spec `:352`). Costs a contract op, an owner door
   of the reserved caller's, regenerated door maps, the `rpc` recorder's move, tests, spec and
   checklist edits, then a deploy to the stage before H2 can run. And its one use ends at H2's
   pass, which turns the default on for everyone: dead code the day it is used. Longer to the
   founder's test than option 1, not shorter.
3. **Canary owners get it at creation, as data.** An `if` on the control record's `canary` list
   inside the admit or the policy's default: a special case, and a hidden link from the gate's
   list to a product setting, whatever the timing. It cannot reach a stage account already
   admitted short of erasing it, which bars its name for good.
4. **H2 turns it on with the keys it mints.** A key only proposes; the yes is a session's. To let
   H2 apply its own proposal, either every key gains policy writes (every real owner's keys), or
   the probe key's name does (a special case on `PROBE_KEY_NAME`, and a widening of the probe
   key beyond a full grant). The founder could also answer H2's card on the approve page: that
   is option 1 with more steps.
5. **Code mode on by default for every owner now.** One value and its refusal's reason,
   changed together, plus a deploy. Removes the step. Widens no line and adds no special case.
   But it reverses call 10 before the probe call 10 waits on: "on after H2 proves it" becomes
   "off again if H2 fails", a gate kept by memory instead of code, and its failure is silent,
   where today's is a loud first row. Before Step 14 only canary owners are admitted, so no real
   owner meets it until the gates open; every migrated owner meets it at the cutover if nobody
   turned it back. Product default and a founder call: the founder's alone.
6. **The importer's line.** Writes a policy only while an owner is `pending`, and only from the
   old stack's backup; a stage account is admitted at its first sign-in, and the backup's
   policies are real owners', not a probe's setting. Closed.

## Decided

1. **Code mode stays the owner's one setting; the platform turns it on for no one.** Each probe
   owner's code mode is turned on in its owner app, by a person signed in as that stage test
   account, as `checklist.md`'s mode `h2` already says. Checked against the intent: the
   founder's own account is never involved (option 1 uses only the stage's test accounts); it
   is the shortest path to H2 and so to the founder's own test, since every alternative that
   removes the step needs a build or a deploy first; it widens no line, adds no special case,
   and touches no real owner. Choosing it changes no product default and widens nothing, so it
   is within the agent's call (Fact 4). The two that would remove the step, option 2 (the
   platform's line into an owner's policy) and option 5 (amending call 10), are the founder's,
   and this research recommends neither.
2. **No build follows.** Nothing is owed but H2 itself, already owed live in `h2-keys.md`.

## For the founder

Leave it as it is: before the code-mode check runs, sign in once as each of the two stage test
accounts and tick "Code mode" under Connected apps, about a minute each, never with your own
account. Having the platform tick it by itself would mean either giving the platform a new power
over account settings or switching code mode on for everyone before the check that proves it
safe; both take longer to build and ship than the two clicks, and both stop mattering the moment
the check passes. No step leaves your list and none is added, nothing changes for real users,
and a forgotten box shows in the check's first line rather than failing quietly. If you would
rather never sign in for this, the one choice that removes it is turning code mode on for
everyone now, while only test accounts can sign in: that is yours to make, and I recommend
against it.

## Problems, under the fix that removes each

- The docs say code mode is off by default wherever they name its default (`codemode-off.md` 4).
  - `deploy/checklist.md:468` said the canary's handle set "assumes the canary owner keeps the
    default policy (every tool, and code mode on)". The default has been off since #5737, and
    the handle check asks each route with a GET, which `/api` answers `405` for a withheld
    `code` as for a served one (`doors/src/api.ts:35-43`): code mode plays no part in it.
  - `specs/owner-object/spec.md:514` said `code` is served "only while the owner's policy has
    `codemode.on`, its default", against the same spec's `codeRun` requirement (`:1134`, off by
    default until H2 passes).

### Weighed and not built

- **Options 2 to 6 above,** each for the reason under it.
- **A host-actions row for the toggle.** The checklist's mode `h2` and `tasks.md`'s H2 line
  name it already, where the founder runs the stage.

## As built

- This log. `h2-keys.md`: its owed `untangle/h2-codemode` ticked.
- `deploy/checklist.md`, `specs/owner-object/spec.md`: the two stale lines above.

## Owed

Nothing owed: H2's live run is owed in `h2-keys.md`.
