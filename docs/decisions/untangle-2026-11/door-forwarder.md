# door-forwarder-core as built (2026-12-07)

`untangle/door-forwarder-core`. PR 1 of two from the `runner-door-endpoint` research
(2026-12-07, code read at main 3da9f63a5), which followed #5943 (`untangle/engine-trust-resume`)
and its three blocking reviews.

## The research's choice

No engine's CLI ever holds the egress proxy's CA. Each place runs one loopback door forwarder,
and every door URL a CLI holds (its MCP door, its connectors, its model base URL, decide)
points at it. Only the runner's own process speaks TLS to the doors, so a CA change at a
resume onto another node meets one trust consumer, `core/send.ts`'s reload, and no CLI.
Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): the reload is the
sandbox's sender's, in its shell (`runner/send.ts`).

- The device already runs this shape (`device-shell.md` §6). So the build shares the device's
  forwarder and `relocated`; it writes no new one.
- The pinned CLIs pass over plain HTTP on loopback. The template's route probe proves the
  model base URLs (`passed.json`, tag `s17d0baa06d4a3de1`). The research's local stub run of the
  four pinned CLIs proves MCP, and shows each calls `POST`, a standing `GET` (an SSE stream),
  and `DELETE` (codex, pi) at its end.
- Weighed and rejected: #5943's per-engine step-end matchers, which drift with every CLI
  release and still fail the first call after a renewal; a ceiling until E2B offers a stable CA,
  which stays silent; a CONNECT proxy, or a TLS-intercepting one, either of which keeps a CA in
  every CLI.

## PR 1: the forwarder in the runner's core

- **`core/forwarder.ts`** (moved from `desktop/runner/forwarder.ts`): `Forwarder`, `callRun` and
  `relocated`.
  - `Forwarder.open(headers, send, live)`: the place's credential is data. The device puts on
    `x-ta-device`; the sandbox will put on nothing, since E2B's transform adds the egress token
    outside the VM.
  - It strips every place's credential header a caller sets: `x-ta-device`, `x-ta-sandbox`,
    `x-ta-network-generation`, `x-ta-runner` and `x-ta-sync`. The device's copy stripped only the
    first two.
  - It passes any method. A body is read whole, bounded at `EGRESS_BODY_MAX`; the answer streams
    back as it comes, by `pipeline`, which also ends the upstream body when the CLI's connection
    closes.
  - An upstream call is aborted when the CLI hangs up, by an `AbortController` tied to the
    answer's `close`. The device's copy destroyed only an answer already begun, and only at its
    socket's close (a keep-alive socket outlives a call), so a model call the CLI had given up on
    ran on.
- **`core/send.ts`**: `trustedFetch`, the runtime's `fetch` by any method that reloads the trust
  bundle and sends once more on a TLS verify failure. `sendWith(headers)` is `trustedFetch` with
  headers put on. The `Fetch` type moves here from the device's forwarder.
  Corrected by untangle/egress-held (`egress-held.md`): `trustedFetch` sends on a pool of its
  own (undici's `fetch` and `Agent`), and a refusal of the transform's headers
  (`TRANSFORM_CODES`) is sent once more on a fresh one; `failureOf` moved to `core/failure.ts`,
  so the device's bundle carries none of the sandbox's sender.
  Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): the sender
  (`trustedFetch`, `sendWith`, `TRUST_ENV`, the reload and the pool) moved to the sandbox's
  shell, `runner/send.ts`; `core/send.ts` keeps the core's `Send`, `SendInit` and `Fetch`.
- **The device** imports the forwarder and `Fetch` from the core and opens it with
  `{ [DEVICE_HEADER]: key }`. It still sends by its app's network (`net.fetch`, or the helper's
  relay), which needs no reload. Its behaviour is otherwise the same.
- **Tests**: the device's forwarder tests move to `core/forwarder.test.ts`, joined by a standing
  `GET`'s events passed as they come, a `DELETE`, a hang-up aborting the upstream, and a verify
  failure sent once more through `trustedFetch` with the trust read again.

### Request bodies are buffered, not streamed

The research settles this, against the brief's "streaming request and response bodies". The
resend after a verify failure needs the body whole: a verify failure comes before any byte
is sent, but a half-read stream cannot be sent again. The CLIs' requests are whole JSON
documents, bounded as the egress door bounds them. Answers stream.

## Problems found (untangle step 2), with the fix above each

- Move the forwarder into the core, with the place's credential as data, so the device and the
  sandbox share one.
  - `desktop/runner/forwarder.ts` named `DEVICE_HEADER` and took a `key`: the sandbox would have
    needed a second forwarder or a place flag.
  - Its strip list held only the device's and the sandbox's token headers; a CLI could forge
    the runner's, the sync agent's or the generation header through it.
  - `relay.ts` imported the `Fetch` type from the device's forwarder, a module it does not use.
- Split `sendWith`'s reload into a trusted `fetch` for any method, so a forwarded `GET` or
  `DELETE` meets a new CA as a post does.
  - `sendWith`'s `Send` was `POST` with a string body only.
- Abort the upstream at the CLI's hang-up, in the shared code, so the device's runner on the
  app's `net.fetch` gains it too; under the helper it does not, as `relayedFetch` reads no signal.
  - The device's forwarder kept a call upstream alive after its CLI had gone, until the doors
    answered.

## Left, with reasons

- The device's `send` (`device.ts` `#launch`) puts its key and the run's secret on by hand, over
  its app's `fetch`, beside `sendWith`. Kept: it sends by Chromium's network, which no Node
  trust reload reaches, and a `fetch` parameter on `sendWith` would serve that one caller.
- The forwarder still listens on a port of the system's choosing. The sandbox's fixed privileged
  port comes with its one caller, in PR 2.

## Owed

The one open line for "no CLI holds the proxy CA": `runner-trust.md`'s and
`engine-trust-resume.md`'s engine-trust lines point here. untangle/door-forwarder-core (#5945)
built the shared forwarder; the sandbox's part is owed.

- [x] untangle/sandbox-door-forwarder: the sandbox's forwarder, one per sandbox: a detached
  `ta-runner forward` as root on a fixed loopback port below
  `net.ipv4.ip_unprivileged_port_start`, checked at its start (Fact 8), started by `launch`,
  `login-launch` and `recover` before any CLI, sending by `trustedFetch`, and dropping its
  connection pool at `renewed`; `runCommand` runs its CLI on `relocated(start, …)` at both the
  first start and the resume, and keeps `start.urls` for its own posts, sync and `hookTools`;
  `NODE_EXTRA_CA_CERTS` leaves `RUN_BASICS` (`sources/src/run-env.ts`) and the decide helper
  (`core/decide.ts` `helperCommand`, `core/checks.ts`); the route probe uses `relocated`, its
  capture server answers MCP, and `routeVerdict` requires the CLI's `tools/list` on the
  loopback MCP door; then the pair check on the new runner, and the pin.
  - Built by untangle/sandbox-door-forwarder; `sandbox-door-forwarder.md` records it, and its
    one open line is the template pin.
