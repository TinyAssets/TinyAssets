# sandbox-down-test as built (2026-12-13)

`untangle/sandbox-down-test`, one of "the verifiers' smaller shape fixes" (`tasks.md` Step 5):
a workerd test with the sandbox binding failing, every door but the run doors answering, and
runs still placed on a main agent or a device (`placement.md` §7 extended it with the last
part). The intent is `engines-replan.md` §4.4 against Direction 8: when E2B or the sandbox
Worker is down, runs in the sandbox stop, and every other surface works with no sandbox and no
host of ours. The research came first (Fact 14), on main 144f95eba.

## Research

### What "the sandbox down" is to the Workers

- **Only the owner Worker binds the sandbox.** `owner/wrangler.jsonc` binds `SANDBOX` to
  `tinyassets-sandbox` (no entrypoint); the doors Worker binds no sandbox at all
  (`doors/wrangler.jsonc`, held by `guards/config.test.ts`), and reaches the sandbox line
  only as the consumer of the queues the sandbox Worker produces (`ring.ts`, `pager.ts`), which
  a down sandbox Worker simply stops sending to. `contract/identity.json` names no sandbox
  route: the sandbox's own door is `egress.tinyassets.io`, served by the doors.
- **The binding is RPC, not fetch** (`contract/src/sandbox.ts` `SandboxService`, reached only
  through `owner/src/sandbox.ts` `boundSandbox`). So there is no 5xx to read: a sandbox Worker
  that throws, is overloaded, cannot reach E2B past its own refusals, or is not there makes
  the call throw a plain error. A slow one is bounded only where a lane makes the call: a
  lane's start (`#laneLaunch`) and a network re-apply each wait to `LANE_CALL_MS` (`inTime`).
  A door's start waits on the binding unbounded (below, "A door's start and a sandbox that
  hangs"). "Down" is therefore every call throwing.
- **Each caller's handling of a throw** (git grep of `sandbox.` in `owner/src`):
  - `start` (a run's) and `signin` (a sign-in's): `startOutcome`, a plain throw is
    `unanswered`, so the run or sign-in settles `unknown` (`start_lost`) and is stopped in
    case it launched; never replayed.
  - `network` (a policy write's re-apply to live leases): `networkOutcome`, read as failed and
    re-sent by the lane; until one lands, the lease's calls under the new generation are refused.
  - `cancel`, `release`: caught and logged in `Launcher.cancel` and `#sandboxRelease`.
  - `signinCancel`: caught and logged in `Launcher.stopSignin`, which every sign-in stop goes
    through (a sign-in's start lost, out of shape or late; its runner's page refused or past
    its deadline; a client's revoke; a narrowed network; the owner's own stop), answering
    `{cancelled: false}`. Until this PR the owner's stop door (`signinCancel`) returned the
    stop's promise as it was, so the door threw the sandbox's error; the other four each
    caught it with a copy of their own.
  - `meter`: caught in `SandboxTime`, read again later.
  - `signinInput`: a hosted sign-in's pasted code, which exists only for a sign-in whose start
    answered; down, none did. One the sandbox drops mid-sign-in fails its door loudly: the
    hosted sign-in is a sandbox door, as the run doors are.
  - `unwait` (`sandboxRung`, the ring consumer's door) and `erase` (the erasure's step): they
    throw on, and their callers retry (the queue's retry; the erasure's resumable steps). Both
    must reach the sandbox Worker to do their job, and neither answers a person.
- **Which doors depend on it.** Only the run doors (`converse`, `run_start`, the app's
  `agent/submit` and `agent/run` now, and the lanes' mail and schedule runs) and the hosted
  sign-in, when the run lands in the sandbox. Files (manifest in the object, bytes in R2),
  rooms, the board, mail, agents, keys, hooks, the app's pages and code mode never call it.
- **Placement** (`owner/src/runs.ts` `#pick`, ADR-040 decision 3, `place-rule.md`,
  `place-unattended.md`, `device-run.md`): the platform's orders put the sandbox last
  (`contract/placement.json`: attended `main_push, device, sandbox`; unattended `main_push,
  main_pull, device, sandbox`). A main place (`main:<agent>`) is a hand-off as mail; a device
  place is a launch down its link. Neither path calls `SANDBOX`, and choosing reads no sandbox
  state but the owner's own lease rows. An outside client's run takes only its sandbox.

### A door's start and a sandbox that hangs (researched after review, on 76ce1270b)

- **A door's start has no bound.** A door's run (`agentSubmit`, which the app's `agent/submit`
  and MCP's `converse` reach; `agentRun` now, `run_start`; the owner's "Move to…") is started
  in `Launcher.#launched`, which awaits `#start` as it is. `startOutcome`'s `bound`
  (`LANE_CALL_MS` from the first send) limits only its re-sends of a transient refusal, not a
  call that never returns. So a sandbox Worker that hangs, rather than throwing, keeps that
  door's request open for as long as the runtime holds a hung RPC, which this research did
  not establish.
- **The run is not stuck.** It is `queued` at `sandbox`, and `Runs.lost` (at each lane pass)
  settles it `unknown` (`lost`) once `LEASE_TTL_S` (60 s) passes after its admission with no
  report of its runner's, then stops it.
- **The lane's bound is not a door's as it stands.** `LANE_CALL_MS` is what is left of a
  pass's hung timeout (`LANE_HUNG_S - LANE_PASS_S`, 15 s), a reason a door does not have. At
  it the lane does not settle the run: it stops waiting, the start stays fenced, its answer is
  recorded when it comes, and one that never comes is `Runs.lost`'s.
- **So it needs choices, not a patch.** A door's bound needs its own reason and number (what
  the owner's app and MCP clients wait on a tool call), and a rule for the run at it: answered
  `queued` as the lane leaves it, the late answer still recorded; or settled `unknown`
  (`start_lost`) and stopped as a lost start is, which would stop a start that was only slow
  (a cold create). How long workerd holds a hung RPC is a fact to read first. Not built here:
  owed below, research first.

### How the tests reach it

The doors suite runs the doors' real entry beside the real owner Worker, whose `SANDBOX` is
the shared fake sandbox Worker (`ci/fake-sandbox.ts`), scripted by owner through `SANDBOX_LOG`.
Its script could make `start`, `signin`, `network` and `meter` throw, one by one, but not the
other six methods. A sandbox that is down fails every call, so the fake gains one switch,
`down`: every call is recorded, then throws as an unanswered binding does. No product code
changes for the test, and the owner suite's gate in front of the same fake is untouched.

## What the test proves (`doors/test/sandbox-down.test.ts`)

The owner's sandbox is down from its sign-up on, except in case 5.

1. Every door answers: the owner's app doors (a key connected, a key minted, each through the
   owner's object); the MCP door's `tools/list` and a `file_write`;
   `/api` with a key, its `file_read` (the MCP write read back) and `agents_list`; and
   `/hooks/inbound`'s capability URL, 202.
2. The run doors answer, not a crash: the app's `agent/submit` 200 with the run `unknown`
   (`start_lost`) at `sandbox`, an outside client's `converse` and `run_status` the same, as
   the tool's answer; each start asked of the sandbox once and stopped there.
3. A run is still placed on the owner's own AI app's agent: a schedule of `main` is handed to
   the owner's registered pull agent (`main:<agent>`, `running`, engine `pull`), its mail in
   that agent's mailbox, with no start asked of the sandbox. A schedule, not mail (review of
   cd9e6e774): a pull agent takes only unattended work, and among the doors' ways in only a
   schedule is unattended with the owner's authority. The owner's own mail is attended
   (`ledger.ts`, `attended` when no client sent it), whose order has no `main_pull`, and an
   outside client's mail takes only the sandbox (`runs.ts` `#pick`). The owner Worker is an
   auxiliary Worker in this suite, out of a fake clock's reach, so the case waits for the
   schedule's alarm in real time, its `at` three seconds ahead: `schedule` refuses an `at`
   not ahead when the owner reads it, and three seconds is an order past one door call's hop on
   CI's slowest runners, while the case stays within a third of the doors' budget (14 s).
4. A run is still placed on a paired computer: the app's run at `device:<id>`, `queued`, its
   launch frame down the link, with no start asked of the sandbox.
5. A hosted sign-in begun while the sandbox was up, then stopped by the owner once it is down,
   answers `signin/cancel` 200 `{cancelled: false}`, its row ended and the stop asked of the
   sandbox once.

A mutation that drops the fake's `down` fails the run doors' case (the run `running`, not
`unknown`). Without `Launcher.stopSignin` in the owner's stop door, case 5 fails: the
sandbox's error is thrown out of the doors' app route (`app.ts` `surface`), uncaught.

## Defects found

Found and fixed (review of 76ce1270b): the owner's sign-in stop door (`signins.ts`
`signinCancel`) returned `stopAfter`'s promise with the sandbox's rejection in it, so with the
sandbox down the owner's Stop ended the row and freed the lease, then threw the sandbox's
error. Every sign-in stop now goes through one `Launcher.stopSignin`, which catches and logs it,
as `Launcher.cancel` does a run's, and answers `{cancelled: false}`; the four callers' own
catches went with it.

Found and fixed while researching case 3: `owner/test/agent-mail.test.ts` called the owner's
own mail run "unattended" two lines above its assertion that it is attended.

In the tests, what this test needed of others' moved to `doors/test/support.ts` rather than
gaining another copy: the device-egress suite's pairing, attach and report
(`reportedDevice`), the `/api` call of the api-keys suite and of profiles' closure (`api`),
and doors-live's capability URL event (`hookEvent`). The MCP calls use the shared
`legacyPost` and `legacyTool`.

## Owed

- [ ] A run door's start bounded against a sandbox Worker that hangs, research first: the
  bound's own reason and number, what the run is at it, and how long workerd holds a hung RPC
  ("A door's start and a sandbox that hangs", above; `untangle/door-start-bound`).
