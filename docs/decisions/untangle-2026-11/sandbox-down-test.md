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
  the call throw a plain error. A slow one is bounded by the caller: a start by its lane's
  `LANE_CALL_MS`, a network re-apply by `inTime`. "Down" is therefore every call throwing.
- **Each caller's handling of a throw** (git grep of `sandbox.` in `owner/src`):
  - `start` (a run's) and `signin` (a sign-in's): `startOutcome`, a plain throw is
    `unanswered`, so the run or sign-in settles `unknown` (`start_lost`) and is stopped in
    case it launched; never replayed.
  - `network` (a policy write's re-apply to live leases): `networkOutcome`, read as failed and
    re-sent by the lane; until one lands, the lease's calls under the new generation are refused.
  - `cancel`, `release`, `signinCancel`: caught and logged at each caller (`Launcher.cancel`,
    `#sandboxRelease`, a lost sign-in's stop, a client's revoke, a narrowed network).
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

### How the tests reach it

The doors suite runs the doors' real entry beside the real owner Worker, whose `SANDBOX` is
the shared fake sandbox Worker (`ci/fake-sandbox.ts`), scripted by owner through `SANDBOX_LOG`.
Its script could make `start`, `signin`, `network` and `meter` throw, one by one, but not the
other six methods. A sandbox that is down fails every call, so the fake gains one switch,
`down`: every call is recorded, then throws as an unanswered binding does. No product code
changes for the test, and the owner suite's gate in front of the same fake is untouched.

## What the test proves (`doors/test/sandbox-down.test.ts`)

The owner's sandbox is down from its sign-up on.

1. Every door answers: the owner's app doors (a key connected, a key minted, each through the
   owner's object); the MCP door's `tools/list` and a `file_write`;
   `/api` with a key, its `file_read` (the MCP write read back) and `agents_list`; and
   `/hooks/inbound`'s capability URL, 202.
2. The run doors answer, not a crash: the app's `agent/submit` 200 with the run `unknown`
   (`start_lost`) at `sandbox`, an outside client's `converse` and `run_status` the same, as
   the tool's answer; each start asked of the sandbox once and stopped there.
3. A run is still placed on the owner's own AI app's agent: a schedule of `main` is handed to
   the owner's registered pull agent (`main:<agent>`, `running`, engine `pull`), its mail in
   that agent's mailbox, with no start asked of the sandbox.
4. A run is still placed on a paired computer: the app's run at `device:<id>`, `queued`, its
   launch frame down the link, with no start asked of the sandbox.

A mutation that drops the fake's `down` fails the run doors' case (the run `running`, not
`unknown`).

## Defects found

None in the doors or the owner: no door crashed with the sandbox down, so no product change.
In the tests, what this test needed of others' moved to `doors/test/support.ts` rather than
gaining another copy: the device-egress suite's pairing, attach and report
(`reportedDevice`), the `/api` call of the api-keys suite and of profiles' closure (`api`),
and doors-live's capability URL event (`hookEvent`). The MCP calls use the shared
`legacyPost` and `legacyTool`.
