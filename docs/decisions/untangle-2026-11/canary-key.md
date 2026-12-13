# canary-key as built (2026-12-01)

`untangle/canary-key`. The platform's canary (`platform-canary.yml`, every ten minutes) and the
kit's canary after `dark`, `routes`, `rollback` and `retire` read the canary owner's API key from
the `production` secret `TA_PROBE_KEY`. A person minted it: the founder signed in to the owner
app as the canary owner (a test account) and copied a key from the API keys screen. The stage's
keyed canary has been red for days because that key went stale: it was minted before its agent
was (`scoped-key-agent.md` 4). The founder's ask: no person's account in the platform's own
checks.

## Research (Fact 14; the repo only, nothing live read)

- **What the canary needs.** A key that writes, reads and removes the canary owner's files
  and runs its main agent through `/api`, as any client's key does (`canary.ts` `tool`). A
  full key does this (`app-key-grant.md` 1). Nothing else in the canary needs a person.
- **Why a stored key goes stale.** A key is live until revoked, but the platform revokes or
  outgrows keys by itself: a restore revokes every key (`restore.step`), and a key minted
  before a change of the key rules (`scoped-key-agent.md` 4) stays as that rule made it. A
  stored secret only a person can renew is red until that person comes back.
- **Who may mint today.** Only the owner in its own session (`keyMint`, caller `session`:
  `Keys.add` and `Grants.set` hold a `LiveSession` proof). The doors write the key's directory
  entry and show the secret once (`doors/src/api-keys.ts` `mintKey`).
- **The operator path** (`deploy/operator.ts`, `doors/src/operator.ts`): the kit, holding
  `OPERATOR_KEYRING` and the Cloudflare token, MACs one message onto the operator queue; the
  doors gate it (ring, shape, MAC, replay, window) and act on the owner through the platform's
  reserved binding (`bindPlatformFor`), whose doors are the owner object's `admission` class.
  The answer, with the message's args, is kept a year under a bucket lock
  (`platform.json` `bucket_locks`, `OPERATOR_LOG`): the channel's audit log. So no secret
  may ride an op's args or its answer.
- **Who holds what.** The deploy's apply job holds the Cloudflare token and
  `OPERATOR_KEYRING`. `platform-canary.yml` holds neither (`rollback-canary.md`: "giving an
  outside-in check the deploy token to read one record widens it for no gain"); it holds
  `TA_PROBE_KEY`, E2B's key and the job's token.
- **How the canary owner is admitted.** By the control record's `canary` list while
  `ordinary` is `canary` (`contract/src/control.ts` `ordinaryClosed`), set with mode
  `control` (`canary+=<id>`); the checklist keeps the canary owner listed when it opens to
  all. The list is the gate's test accounts (on the stage, both stage accounts), so it says who
  may be a canary owner, not which one the canary runs as.
- **Writing a GitHub secret from a run.** `GITHUB_TOKEN` cannot write secrets. The only other
  GitHub token is `PLATFORM_CANARY_TOKEN`, the founder's own fine-grained token: a person's.

## Decided

1. **Each canary run mints its own short-lived key through the operator channel; no key is
   stored.** The canary (`canary.ts`) makes the key itself (`newKey`, the key format now one
   module, `contract/src/api-key.ts`), keeps the secret in memory, and asks the doors
   `canary.key` with only the key's id and the SHA-256 of its secret, what the directory stores
   anyway. The doors read the control record fresh, refuse an owner its `canary` list does not
   name, have the owner's object mint a full key in one unit (`probeKeyMint`), and write the
   key's directory entry with that hash. Neither the message, the audit log, the answer nor any
   line printed holds the secret.
2. **The key lives an hour.** Each mint retires, in its unit, the owner's probe keys minted an
   hour or more before (`PROBE_KEY_S`), revoked as the owner's own revoke revokes one, and the
   doors delete their directory entries. An hour is past the longest job holding one (the
   apply job's 50 minutes since `untangle/deploy-splits`, the canary's 20; a guard holds the
   two to it). So the platform holds
   a handful of live probe keys at once, whatever runs concurrently, and a run that crashes
   leaves nothing stored: its secret died with the job.
3. **The probe keys are the platform's, by a reserved name.** The object mints them named
   `PROBE_KEY_NAME`, and refuses that name at the owner's own mint, as it refuses the
   platform's reserved caller as an owner. A retire finds them by it. No column: `owner_keys`
   is unchanged (no migration).
4. **The control record's `canary` list scopes the mint; the token holder is trusted.** The
   owner's object takes `probeKeyMint` from the reserved caller alone, and the doors ask it
   only for an owner the control record, read fresh, names in `canary`. The list is no bound
   on the operator: whoever holds the ring and the Cloudflare token can edit the record, and
   could already deploy any Worker, so that holder is trusted as before. What the list does is
   scope the op to the owners named there, so the canary path never mints for another owner,
   and the operator log records every mint by owner (its message names the owner, kept a
   year). The act is an audited op rather than a person's sign-in.
5. **The canary reads the control record itself**, as `rollback-canary.md` weighed and left
   only for want of the token: now that its workflow holds the token to mint, the one rule
   (keyed checks wait exactly while the record admits no owner, `closedToAll`) lives in the
   canary, and `deploy.ts`'s read and the `--closed` flag go. The workflow's runs now wait while
   the record is closed, as the kit's do.
6. **Which owner: the first the control record's `canary` list names.** The canary already
   reads the record fresh, and the list already holds the canary owners' ids, so no setting
   names one again and nobody stores anything. With several (the stage lists its two
   accounts), the canary mints for the first alone, by the list's order: the order mode
   `control`'s `canary+=` added them in, which an edit keeps (`+=` appends a new owner and
   leaves a listed one where it is, `-=` takes one out).
   One owner a run, not each: the full run runs on the model source connected to that owner,
   and a second owner's would boot a second sandbox a day for nothing the first does not
   check. To make another listed owner the canary owner, the operator moves it first with mode
   `control` (`canary-=<first> canary+=<first>`). A record that admits owners but lists none
   (`ordinary: "all"`, `canary: []`) names no canary owner: the keyed checks fail unchecked
   (exit 7), loudly. `TA_PROBE_KEY` leaves the canary. The founder does nothing: their account
   is a user's, never part of the platform's plumbing.
7. **`platform-canary.yml` holds the Cloudflare token and `OPERATOR_KEYRING`, in its canary
   step alone** (not the install or the alarm). It runs only this repository's `main`, in the
   `production` environment, as the apply job does with the same two.

### Weighed and not built

- **The deploy run writes a fresh `TA_PROBE_KEY` into GitHub.** No token a run holds may write
  secrets but the founder's own (`PLATFORM_CANARY_TOKEN`), a person's account; and the canary
  would still read a stored key between deploys.
- **A key minted at the run's start and revoked at its end, two ops.** A crashed run's key
  would never be revoked, and a second op and owner door would do what the next mint's retire
  does.
- **A `production` secret naming the canary owner** (this PR's first head). A second record
  of an id the control record already holds, and one a person would have to store.
- **A key for each canary owner.** Doubles the keyed checks and the daily full run, and fails
  red on a test account with no model source, for no check the first owner's run lacks.
- **A platform-made canary owner (no WorkOS user).** Its full run needs a model source, which
  only the owner's own session connects (`doors/src/connect.ts`), so a person would still sign
  in once as it.
- **A column marking platform keys.** A migration with its triggers for what a reserved name
  says.
- **H2's probes** (`h2-probes.ts`, mode `h2`) keep their own keys: they are the founder's one
  measurement, not a standing check, and their revoke probe needs an owner's own app session
  (`TA_PROBE_APP_TOKEN`), which no operator act can stand in for. `TA_PROBE_KEY`,
  `TA_PROBE_KEY_B`, `TA_PROBE_KEY_ID` and that token stay H2's alone, a separate owed item
  (below): to be automated the same way, its two owners' keys minted through `canary.key`.

## Problems, under the fix that removes each

- The platform's checks mint their own credential, so none ages in a store.
  - `canary.ts` read `TA_PROBE_KEY`, a key a person minted in the owner app and stored by hand,
    which went stale on the stage (its agent came after it) and would on every restore.
  - The key format (`ta_key_<id>_<secret>`, the secret stored as its SHA-256) lived in the doors
    alone (`doors/src/api-keys.ts`); the kit now makes a key, so it is the contract's.
- One rule for when the keyed checks wait.
  - `deploy.ts` `canary` read the control record and passed `--closed`; the workflow, without the
    token, failed a closed record's keyed checks instead. The canary reads it, every run.
- A widening the platform makes is scoped to the owners the control record names.
  - `Keys.add` and `Grants.set` took only an owner's live session; they take the platform's
    line too, for the probe mint alone (`probeKeyMint`, the reserved caller's).
  - The first `widened` (CI, `owner/test/proofs.test.ts`) held a proof to the kind the proof
    itself claimed: a call with none threw a `TypeError` reading it, and a forged one was
    refused naming the kind it forged. It now takes the platform's line only where a minted
    proof says so, and holds anything else to a session, as `proven` did.
- Revoking a client was two copies' worth of steps.
  - `grantRevoke`'s revoke, end and eviction is `revokeClient`, which the probe mint's retire
    calls too.

## As built

- `contract/src/api-key.ts`: the key format, made (`newKey`, with its hash), read (`parseKey`)
  and its secret's hash (`secretHash`); the doors and the kit import it.
- `contract/src/operator-message.ts`: `canary.key`, args `key_id` and `hash`.
- `contract/doors.json`, `owner/doors.json`: `probeKeyMint`, class `admission`, the reserved
  caller's, in the grants module (only the object imports `grants.ts`, so the door that
  revokes the old keys lives beside the revoke).
- `contract/src/limits.ts`: `PROBE_KEY_S`, which the owner retires by and the canary's guard
  holds the jobs' timeouts under.
- `owner/src/keys.ts`: `PROBE_KEY_NAME`, which the owner's mint refuses; `Keys.add` takes the
  platform's line too. `owner/src/door.ts`: `widened`, the one check of a widening either the
  session or the platform's line makes, since only `door.ts` reads a proof's kind.
  `owner/src/grants.ts`: `probeKeyMint`; `Grants.set` takes the platform's line, receipted with
  no session; `revokeClient`.
- `doors/src/operator.ts`: `canary.key`.
- `deploy/canary.ts`: the control record read, and the probe key minted, once a run, before the
  keyed checks; exit 7 is now "no probe key".
- `deploy/deploy.ts`: `canary` runs the canary alone, with its side.
- Workflows: `platform-canary.yml`'s canary step holds the token and the ring; the apply job
  already held both.
- `deploy/checklist.md` and `tasks.md` step 13: list the canary owner first in `canary`; no key,
  no secret.

## Owed

- [x] live: after the next `dark` deploys the owner and the doors, the stage's Platform canary
  passes its keyed checks with a key it minted for the record's first canary owner.
  - Met by stage deploy 48024760976 (2026-12-08), a `routes` run that deploys both: the keyed
    checks passed with a key minted for the record's first canary owner through the
    operator channel.
- [x] `untangle/h2-keys`: H2's probes mint their two owners' keys through `canary.key` as the
  canary does, so `TA_PROBE_KEY`, `TA_PROBE_KEY_B` and `TA_PROBE_KEY_ID` go; its revoke probe's
  owner app session (`TA_PROBE_APP_TOKEN`) needs its own research. Done (`h2-keys.md`).
