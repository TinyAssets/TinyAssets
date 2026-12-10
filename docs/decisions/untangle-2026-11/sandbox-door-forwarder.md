# sandbox-door-forwarder as built (2026-12-07)

`untangle/sandbox-door-forwarder`: PR 2 of the `runner-door-endpoint` research
(`door-forwarder.md`) and PR B of the `box-network` research. It ticks both their open lines.
It needs untangle/runner-protocol-7 (#5949) merged and deployed first.

## What it does

No engine's CLI holds the egress proxy's CA any more. Each sandbox runs one door forwarder,
and every door URL a CLI holds points at it.

- **The forwarder.**
  - `ta-runner forward` (`runner.ts`, `forward.ts` `openForwarder`) runs as root on
    `127.0.0.1:711`. That is `SANDBOX.doorsPort`, a port below
    `net.ipv4.ip_unprivileged_port_start`, so no run user can bind it first.
  - Its start reads that sysctl and refuses a port that is not below it (Fact 8).
  - It sends by `trustedFetch`, with no credential of its own: E2B's transform adds the egress
    token outside the VM.
  - A run is live only while its job is.
- **Its start.** `startJob` (behind `launch`, `login-launch` and `recover`) starts the
  forwarder before any CLI, under a lock. It waits for the forwarder's `listening`, and if
  that never comes it fails, naming the end of the forwarder's log. The job itself starts it
  again, where none answers, before its start check and before each start of its CLI, a
  resume's too (`runCommand`): a `renewed` in another process can stop it, then find no live
  run yet, between a launch's `startJob` and that run's state.
- **The CLI's doors.** `runCommand` runs its CLI on `relocated(start, DOORS)`, at the first
  start and at the resume. `startCheck` asks through the moved decide URL, as the CLI's hook
  will. The runner's own posts, its sync and `hookTools` keep `start.urls`.
- **`Forwarder.open` takes its port as data** (`Layout.doorsPort`): 711 in the sandbox, 0 on
  the device.
- **The forwarder's strip list** is `PLACE_CREDENTIALS` (`contract/src/egress.ts`).
- **The trust variable leaves the CLI's env.**
  - `NODE_EXTRA_CA_CERTS` leaves `RUN_BASICS`, and so `engineEnv` and every CLI's env.
  - It leaves the decide helper's `env -i` (`core/decide.ts`, `core/checks.ts`, pi's decide
    template).
  - The sync agent keeps it, named once as `TRUST_ENV` in `core/send.ts`.
    Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): `TRUST_ENV` is in
    `runner/send.ts`.
- **The route probe** runs each CLI on the forwarder's origin. Its capture server binds the
  fixed port and answers MCP (`mcpReply`), and `routeVerdict` requires the CLI's `tools/list`
  (`mcpListed`).
- **The door probe** has a second leg: it opens the forwarder (`openForwarder`) and posts an
  MCP `initialize` to the probe run's door through it, expecting the same 401
  `egress_token_unknown`. The pair check's entry records the leg's time.

## Found while building

- **An internal command is a new protocol.** `forward` joins `INTERNAL_COMMANDS`, and the
  frozen protocol record moves to 7. The Worker had to speak 7 before any runner did, so the
  expand step went first as its own PR (#5949: `protocol.json` "7", `speaks.json` `[5, 6, 7]`),
  as #5857 and #5860 did for 6. This PR moves the runner to 7 and the Worker to `[6, 7]`.
  The base-branch guard (`deploy/guards/handed.test.ts`) was red here until #5949 merged
  (3b2b41005).
- **Dropping the connection pool at `renewed` restarts the forwarder.** Node's `fetch` pool is
  not the runner's to empty: no API of `fetch` drops it. So `renewed` stops the
  forwarder and starts it again while a run lives (`forwarderAfresh`). A call in flight at that
  moment fails, as it would have under the old CA.
  Corrected by untangle/egress-held (`egress-held.md`): the forwarder's sends have a pool of
  their own (`trustedFetch` on undici's `Agent`), and a refusal of the transform's headers
  (`TRANSFORM_CODES`) is sent once more on a fresh one. The restart at `renewed` stays, for
  another reason: the pool is the forwarder process's own, which `renewed` cannot reach.
- **`adopt` stops the forwarder.** Otherwise a runner adopted onto a box would leave the
  earlier runner's forwarder serving its runs, with the earlier code's `live`.
- **Stopping the forwarder waits for its port to close** (`forwarderDown` polls). A `SIGKILL`
  returns before the kernel frees the port, and the next start would find something
  answering.

## Problems found, each fixed here

- The forwarder's test held its own copy of the place credential headers. It now reads
  `PLACE_CREDENTIALS`.
- `door-forwarder.md` said the device gains the hang-up abort. Only the device's runner on
  the app's `net.fetch` gains it: under the helper, `relayedFetch` reads no signal.
- No test cut a CLI's call in the middle of its stream. One now does.
- `Box.serve` took a server that had not listened, whose connections it then could not track.
  It now throws.
- `box.test.ts` named port 443 beside the harness's `DOORS_PORT`. The harness exports it.
- `send.test.ts` and `forwarder.test.ts` named the trust variable as a literal. They read
  `TRUST_ENV`.

## Left, with reasons

- The template is not rebuilt or pinned here. The route probe's new MCP rule and the door
  probe's second leg run only at a pair check, on throwaway sandboxes (a founder-approved
  `sandbox-template.yml mode=build`), and a pin moves the sandbox forward
  (`template-pin.md`). So that is its own PR.
- The loader (`template/ta-runner`) still exports the trust bundle. The runner and its sync
  agent read it; only the CLIs stopped being handed it.

## Owed

- [x] land/template-pin: the pair check on this tree's runner and probes, as `template-pin.md`
  built it (a founder-approved `sandbox-template.yml mode=build` on main, every route probe
  passing `tools/list` through the forwarder and the door probe's forwarded leg passing), then
  `passed.json` and the sandbox's pin moved to that run's tag, as its own PR.
  - Run 47937474384 on main a44b8d743: this PR moves no image input, so the tag stays
    `s17d0baa06d4a3de1` and E2B's ready build of it was checked, not rebuilt. All 12 route probes
    passed with `mcp: true`; the door probe answered in 407 ms and through the forwarder in 42 ms.
    `passed.json` gains that run's entry, and the pin in `sandbox/wrangler.jsonc` stays
    (`template-pin.md`, the pair for the forwarder).
