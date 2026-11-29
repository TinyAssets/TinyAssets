# device-egress as built (2026-11-29)

`untangle/device-egress` builds the owed line of `device-run.md` (#5885). The egress-host doors
are MCP, model calls, events, sync and decide. Each now admits a paired device's key plus the
run's secret, and the object resolves the run at `device:<id>` under its own lease. The
device's report route (`POST /device/report`) lands in the same change, so a device becomes a
place only once its runs can post.

The research came first (Fact 14) and is recorded here. The design was chosen from it and
checked against the intent, then built.

## Research (Fact 14), every source read 2026-11-29, code at #5885's head (9d91c7fec)

### 1. How a sandbox's call is known today, door by door

Every egress-host door finds its caller in the same two steps.

1. **The doors identify the call.** E2B's transform sets the egress token (`x-ta-sandbox`)
   outside the VM. The doors verify its MAC and expiry (`sandboxToken`) and read the network
   generation header. The token's owner, the SHA-256 of its secret and the generation then
   build one `SandboxToken`.
2. **The door adds what it presents.**
   - The MCP door, the model calls and decide add the run's secret, from the path or
     `x-ta-run`, or `<run>:<secret>` in `x-ta-decide`.
   - The event and sign-in doors add the runner's secret (`x-ta-runner`).
   - The sync doors use the sync token (`x-ta-sync`) beside the egress token.

The object resolves the lease by the token's hash (`Egress.lease`, `Files.leaseByToken`). Then:

- a run's doors take the run live under that lease, by its secret (`Runs.grantFor`, `#runAccount`);
- the runner's doors take the lease's runner secret (`#runner`);
- the sync doors take the sync lease, with the egress token as proof that the call came from
  inside the sandbox (`#syncer`).

A model call also checks two things. The token's generation must be the policy's, and the
lease's network must have been applied under it (`egress_policy_stale`,
`egress_network_stale`). That is the network E2B enforces at the sandbox's edge. A device has
no network TinyAssets applies: "A device run's other network traffic is the user's own
machine's" (ADR-040 decision 8). So neither check has anything to read for a device. What a
device's call may reach is still held at the door, per call: its run's grant, its connection's
sealed endpoints, and a connector's server only while the owner's egress lets it out
(`reaches`).

### 2. What a device's call carries instead

- **The device's key.** It is the ADR-028 key the pairing handed the device
  (`ta_key_<id>_<secret>`). The doors verify it against the directory's entry, as `/device` does
  (`verifiedKey`: the entry's hash of the secret, constant-time). The directory is KV, and a
  revoke's delete lags it by up to 60 s. So the object checks that the device's row still
  stands at every call, strongly consistent, as `#device` does at the socket. A revoke deletes
  the row first, so the key reaches nothing at once.
- **The run's secret.** A device's runner and its CLIs run as one user (`device-runner.md` §3).
  The sandbox splits the runner's secret from a CLI's secret only because those are different
  users on one VM. On a device the run's own secret is both: the events post presents it as the
  MCP door does (`x-ta-run`).
- **The key travels in its own header, `x-ta-device`.** It is never `Authorization`, which a
  model call's placeholder key holds and the gateway strips. The CLI does not know about the
  header: the device's runner adds it on the way out, on loopback. The doors only take it.
  How the runner adds it is the device shell's (owed).

### 3. Two credentials, each useless alone

| Held | Reaches |
|---|---|
| The device's key alone | Nothing a run can reach. Every device-kind token carries a run's secret (the parser refuses one without it), and the object resolves no lease without a run whose grant holds that secret. The key's other doors are the device's own: its socket and its report. |
| A run's secret alone | Nothing from a sandbox or another device. The object takes it only under the run's own place: a sandbox token resolves a sandbox lease, where a device's run is never live, and a device token resolves only a run at `device:<that key's id>`. |
| Both, after the run settles | Nothing. The settle deletes the grant, so `grantFor` finds none. |
| Both, after a revoke | Nothing. The revoke deletes the device's row in its unit and settles its runs, so their grants go too. |

### 4. A device run's lease, at each door

`device-run.md` made a device run's lease its own row's (`lease_id`, `epoch`, `beat_at`). The
object reads it as the lease a sandbox's call would resolve (`LiveLease`). Its authority is
the owner's, and it expires `LEASE_TTL_S` past the run's last heartbeat. The run may also be
`away`: its outbox's posts are taken when it comes back (ADR-040 decision 7), and a post brings
it back to `running` (`Runs.events`).

- **MCP, decide and model calls:** the run named in the path, live at the device, by its secret.
- **Events:** the same.
- **Sync:** the run whose grant holds the presented secret, live at the device.
  - The device's sync writes as the owner's own leases do (`lease:<epoch>`), with the owner's
    trees.
  - Its sync is bound to its own run's lease in one place (review 6103966285; below).

### 4a. Where a sync's lease is bound, asked again (review 6103966285)

The first draft bound a sync to its caller's lease in two halves:

- the object's `#syncer` compared the lease a request named with the caller's own;
- the files plane fenced the commit by any live lease of that id and epoch (`#fenced`, and for
  a device any live device run's).

Only the first half tied the sync to its caller. With it removed, device A's run could commit
naming device B's run's lease, or a client's sandbox lease, and write as that lease's writer.
The sandbox path had the same split: `#syncer` held its own request to its own lease, and the
files plane took any live sandbox lease. It was never open, because `#syncer` ran first in the
same unit. But the binding lived in the bind step, and the files plane trusted whatever lease
it was named.

Now it lives in one place. The sync binding resolves the caller's own lease in the door's unit
(`#syncer`) and hands it on as the call's `readable`: its id, its epoch and whose it is. The
files plane fences every sync request by exactly that lease (`Files.#syncLease`): the
commit, the upload's begin, its chunks and its abort. A request naming any other lease is
`sync_fenced`, the same for a sandbox and a device. The files plane no longer reads a device's
lease, nor is it handed a read of the runs' rows: the first draft's `DeviceLease` dependency
goes. A commit by the owner itself (the `lease` caller as the owner, no `readable`) keeps the
live sandbox lease it names, as before.

### 5. The report's route

It is the same shape as `/device`: `POST` on the doors' public host, with the device's key as
its bearer.

- It is for a native client only: no `Origin` but Chromium's `null`.
- Its body is held to `DEVICE_REPORT_MAX` bytes at the doors, derived from the bounds a
  report is held to, never a literal (review 6103966285): `RUNS_CEILING` runs, each at its
  widest (`{"run_id":"<RUN_ID_CHARS>","epoch":<the widest whole number>},`), `ENGINE_SIGNINS`
  sign-ins at an engine id's widest (`SOURCE_ID`, 64), and the report's own fields. A
  contract guard holds each width to its grammar.
- A key the directory does not hold is answered `401`.

### 6. The edge kill, asked again

#5877 asked whether `/device*` can leave `edge_kill.left`, and #5885 asked again with the
commands. This PR asks a third time, with the device's egress.

- The device's egress is on the egress host, which `edge_kill.all` closes with the sandbox's,
  and which `outside` never covered.
- Its report is under `/device*`, the owner's own computer's door.
- Every caller there is the owner's own authority. A device key binds only the owner's
  account (`device-door.md`).

So `outside`, which closes the doors whose callers are outside the owner, still has no reason
to reach it, and **`/device*` stays in `left`**. The kill's `why` names the report again.

### 7. What the founder's first real desktop run will need

This lane is the last of the platform's half. After it, a device is a place once it reports.
The device's own half is `untangle/device-shell`, owed in `device-runner.md`. Its runner has to:

- answer `signin-check` with its report;
- launch from `launch` as the user in the workspace folder;
- add `x-ta-device` to every call its CLIs make to the egress host, on loopback;
- post events with the run's secret;
- sync by the device's key and that secret;
- stop from `cancel`;
- keep its outbox while away;
- reattach when its runner restarts or its capacity or sign-ins change.

The desktop app has to host that runner. The first run is then the founder's own, live: pair,
report, place a run, watch it finish.

## Checked against the Direction and the founder

- **2:** this is one MCP door for every engine. A device's run reaches the owner through the
  same egress-host doors as a sandbox's, under another credential, and no provider code is
  added.
- **8:** with no device paired, every door answers as before. A device's call is refused
  unless its row stands and its run is live.
- **Fact 11:** the doors' routes are unchanged (`/device*` already covers `/device/report`).
  The egress host is the one host the device's runs call.
- **The founder (2026-11-28): no API key reaches the device.** A device's key run calls its
  model through the egress door with a placeholder key, as a sandbox's does. The gateway
  injects the sealed key.

## Decided and built, each fix above what it removes

- **One caller step at the egress door** (`doors/src/egress.ts` `callerOf`, `runBound`). It
  takes a sandbox's egress token or a device's key (`DEVICE_HEADER`) and builds the binding
  every door then takes. A call that carries both is refused.
  - Removes: the identity step read at each door by itself (`sandboxToken`); it is one step
    now, which the sandbox's sign-in doors alone call past.
- **A device's run's tokens** (`contract/src/binding.ts` `device`, `device_sync`; the
  `device_token` handed shape): the device, its key's hash and the run's secret, never a
  token without the secret.
  - The egress, run and sync bindings each take their device kind beside their sandbox kind.
- **The object resolves a device's run** (`owner-do.ts` `#deviceLease`; `runs.ts`
  `deviceLease`): the device's row standing, then the run live at the device whose grant holds
  the secret, under its own lease. Every caller reads it: `Egress.lease`, `#runAccount`,
  `#runner` and `#syncer`.
- **A device's model call has no generation to hold** (`egress.ts` `open`). The checks of the
  sandbox's network apply to a sandbox's token alone. The per-call checks stand for both: the
  run's grant, the connection's sealed endpoints, and `reaches`.
- **The files plane fences every sync by its caller's own lease** (`files.ts` `#syncLease`;
  `owner-do.ts` `#syncer`, `Readable`'s `epoch` and `authority`), as §4a says.
  - Removes: `#syncer`'s second copy of the check, against the request, and the files plane's
    "any live lease" for a sync caller.
- **The doors take a key from any header they are handed** (`api-keys.ts` `verifiedOf`), as
  `verifiedKey` takes the bearer's.
- **The report's route** (`doors/src/device.ts` `report`, `doors.ts`), as §5 says.
- **The edge kill's `why`** names the report again.
- **The device tests' fixture is one module** (`owner/test/device-support.ts`), which the
  device-run and the device egress tests share.

## Bounds of what the device controls, new here

| Input | Bound |
|---|---|
| `x-ta-device` | a key of `parseKey`'s grammar (`ta_key_<16 hex>_<secret>`), verified against its directory entry, else `device_key_unknown` |
| The run's secret (path or `x-ta-run`) | 64 hex (`secretOf`), else `run_secret_missing`; the token's parser holds its SHA-256 to 64 hex |
| A model call's, decide's body | `EGRESS_BODY_MAX`, as a sandbox's |
| An events post | `EVENTS_BODY_MAX`, `EVENT_FRAMES_MAX`, `FRAME_UNITS_MAX`, as a sandbox's |
| A sync call | `SYNC_BODY_MAX` and `MAX_SYNC_OPS`, as a sandbox's |
| The report's body | `DEVICE_REPORT_MAX` at the doors, derived from `RUNS_CEILING` runs at `REPORT_RUN_BYTES` (`RUN_ID_CHARS`, the widest epoch), `ENGINE_SIGNINS` sign-ins at `REPORT_SIGNIN_BYTES` (`SOURCE_ID`'s 64) and the report's own fields at their widest; then `deviceReportRequest`'s bounds (`device-run.md`) |

## Rejected

- **The device's key in `Authorization`:** a model call's placeholder key is there, and the
  gateway strips every inbound credential.
- **A runner's secret for a device:** a device's runner and its CLIs are one user, so a
  second secret would protect nothing.
- **A `device_leases` table or a sandbox lease row for a device's run:** the run's own lease
  already holds both (`device-run.md`). The files plane fences by the lease the binding
  resolved, so it needs neither.
- **Handing the files plane a read of the runs' leases** (the first draft's `DeviceLease`):
  it fenced by any live lease, and it was a second place the binding lived.
- **A network generation for a device:** TinyAssets applies no network on a device, so a
  generation there would prove nothing.

## What the recorders show

- **rpc:** unchanged. No door is added.
- **rv:** the sync doors fence by the caller's own lease in the files plane (§4a), after the
  request's fields are read. A sandbox's malformed sync request (a field missing, extra or of
  the wrong type, a body not an object) is now refused `invalid` where the bind step fenced
  it, and a call with no request at all is `invalid` where it threw a `TypeError`. A
  well-formed request under another lease is `sync_fenced` as before, and the chunks door
  fences before it reads the upload, as the others do. The owner's own commit answers as
  before.
- **wire:** a doors route is served (`/device/report`), and the egress doors take a device's
  key.

## How it was proved

- `doors/test/device-egress.test.ts`, run in workerd through the doors, the owner and the
  gateway, against the fake Groq. A paired, reported device takes a key run.
  - That run's model call reaches its provider by the device's key beside the run's secret,
    with no generation.
  - Its MCP door answers it, and its event door settles it.
  - The secret alone, the key with another secret, the key with no secret, an unknown key,
    and a sandbox's token beside the key are each refused.
  - After a revoke the key is unknown at the doors. While the directory still holds it, the
    object refuses it.
- `owner/test/device-egress.test.ts`:
  - a device's run's calls are held to its grant;
  - its events renew it, and bring an away one back;
  - once it settles, the key and the secret reach nothing;
  - none of these reaches it: the key with another run's secret, its secret from another
    device, its secret under a sandbox's token, a token with no secret;
  - its revoke refuses it at once;
  - its sync reads the feed and commits under its run's lease, at its epoch alone, and its
    run's token is refused at the sync doors.
- `doors/test/device.test.ts`: the report through the doors, as `device-run.md`'s first draft
  proved it.
- Mutations, each applied alone, each failing its test: the device's key never read at the
  egress door; a sandbox's token beside a device's key taken; a revoked device's row not
  checked; a device's run found by any secret, or at any device; a device's model call held to
  a network generation; a device's sync fenced as a sandbox's alone; a device's run's secret
  not needed at its event door; the report unrouted. After review 6103966285: a sync fenced by any live lease rather than its caller's own (a
  second run's at the device, a sandbox's, and a sandbox naming a client's: three tests fail);
  the report's cap a literal again (the doors' report at every bound's ceiling, and the
  contract's `guards/device.test.ts`); a run's width off its grammar (the guard).
- `owner/test/device-egress.test.ts` "a sandbox's sync": a sandbox's sync token naming another
  live sandbox lease (a client's) is fenced, as a device's naming another run's is.
- `doors/test/device.test.ts`: a report at every bound's ceiling, at every field's widest,
  passes the doors' cap, and one byte past it is `413`.

## Owed

- [x] The device shell's half (§7): the runner's loopback forwarder that adds `x-ta-device`,
  its sync agent by the device's key and the run's secret, its report, launch, cancel and
  outbox, hosted in the desktop app: `untangle/device-shell`. Done in `device-shell.md`.
- [ ] The founder's first desktop run, live: pair, report, place a run, watch it finish
  (`live:` the founder's first device run).
