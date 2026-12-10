# egress-held as built (2026-12-10)

`untangle/egress-held`: PR A of the `egress-held` research (read on origin/main `481e4656b`),
which unblocks the deploy. The first pair run after #6012 failed `egress-probe held`. This PR
fixes the platform's path that the failure showed was wrong, and moves the probe's judgement
from E2B's behaviour to the platform's. PR B, `untangle/narrow-open-flows`, says honestly
what a narrowing does to open flows (the spec, the owner's note and `network-narrow-bound.md`).
It shares no file with this PR.

## The evidence

Run 48480627761 (`sandbox-template.yml` mode `pair`, job 148927053327, main at #6012,
2026-12-10 05:35Z), codes and counts only:

- `edge`: ok. Every check passed: `host_*` `closed`, `sni_*` `ECONNRESET`, `sni_redirect`
  `egress_token_unknown`, `fronting` `sni_edge`, the resolver pinned and the others silent,
  no IPv6.
- `hold`: ok. r1 `egress_token_unknown` (190 ms), `s0_open` `200`.
- `held`: failed. r2 `egress_token_unknown` (judged: should be `egress_token_missing`, or S1
  closed); r3 `egress_token_missing` (ok); measured `dropped_open` `answered`, `s1_ended_ms`
  `open`, `held_ms` 713.

E2B keeps a connection's transform as it was when the connection opened. A new connection
carries the new one. E2B's transforming proxy is closed source, so the run is the evidence.
Its open firewall judges a TCP connection once, at its accept (e2b-dev/infra `08b89af151af`:
`tcpfirewall/handlers.go` `domainHandler`, `network/firewall.go`
`addEstablishedAcceptRules`).

## What it does

- **`TRANSFORM_CODES`** (`contract/src/egress.ts`): the door's refusals of the headers E2B's
  transform sets: `egress_token_missing`, `egress_token_unknown`, `egress_token_expired`,
  `egress_lease_closed` and `egress_policy_stale`.
  - Each is decided from `x-ta-sandbox` and `x-ta-network-generation` before any byte goes
    upstream.
  - Never `egress_network_stale`: only the current transform carries that generation, so a
    fresh connection is refused the same.
  - `egressCodeOf`, the one reader of the door's `{error: {code}}`, moves here beside them,
    from `door-probe.ts`.
- **`trustedFetch` sends on a pool of its own** (`core/send.ts`): undici's `fetch` on an undici
  `Agent`. `undici` is pinned at `6.23.0`, the version Node 22.22.0's own `fetch` is, and the
  runner and probes bundle it.
  Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): the pool and
  `trustedFetch` are in the sandbox's shell, `runner/send.ts`.
  - A transform refusal is sent once more on a fresh pool. It is recognised by its status (`REFUSALS`'
    401 or 409) and its JSON code, read from a `clone()`.
  - A verify failure swaps the pool too, after its trust is reloaded, so there is one "stale
    connection" path.
  - The old pool is `close()`d, never `destroy()`ed, so another call's live stream on it runs
    to its end.
  - A refusal from a pool already swapped by another call swaps nothing, so concurrent
    refusals make one new pool and never close the pool a resend is going out on.
  - A second refusal is the caller's.
  - Each resend writes one log line, with its code only.
  - The rule is right whether or not E2B pins. When E2B pins, the resend carries the current
    transform. When it does not, the resend gets the same refusal, so a refusal costs one
    round trip.
- **The probe judges the platform** (`egress-probe.ts`):
  - `hold` now ends by opening the real forwarder (`forward.ts` `openForwarder`, injected as
    the door probe injects it) and warming its pool with the door probe's MCP `initialize`
    through it (`fwd_warm`, `egress_token_unknown`).
  - `held` first calls through that same forwarder (`forwarded`, judged): it must answer
    `egress_token_missing`.
  - The raw request on S1 becomes the measurement `s1` (`old`, `new`, or the cut's or
    answer's own code), recorded and never judged, as `dropped_open` is.
  - r3 is unchanged. The recorded entry carries `forwarded` and `s1` as `entry()` passes the
    checks and the measurement through.
- **`failureOf` moves to `core/failure.ts`.** The device's runner bundle imports
  `frames.ts` and `sync.ts`, which named a failure through `send.ts`, so without the move it
  would have carried the sandbox's sender and undici.

## Measured

| Bundle | Before (bytes, gzip -9) | After (bytes, gzip -9) |
|---|---|---|
| runner (`runner.mjs`, shipped inside the sandbox Worker) | 554,642 / 141,486 | 2,114,695 / 465,753 |
| probes (`probes.mjs`) | 5,569,060 / 819,787 | 6,341,763 / 982,066 |
| sandbox Worker, wrangler dry run (Total Upload / gzip) | 693.44 KiB / 180.35 KiB | 2217.10 KiB / 500.22 KiB |
| device runner (`desktop/build/runner.mjs` `build`) | 767,800 | 768,324 |

The Worker's gzip is about 5% of the paid plan's 10 MB script ceiling (16% of the free
plan's 3 MB). No size gate trips. The coordinator accepted the growth.

## Side effect

Under the door probe's non-token, `egress_token_unknown` is a transform refusal. So both of
`door-probe`'s legs, and the egress probe's `fwd_warm`, are now sent once more on a fresh
connection. Their answers stay `401 egress_token_unknown`. Their `ms` in `passed.json` hold
one more handshake each. This is expected, not a regression. `fwd_warm`'s resend leaves the
forwarder's new pool holding a connection opened under the open network, which is the one
`forwarded` must get past.

## Untangle (step 2 on the code touched, and its callers)

- Fixed, a hidden link: r2 encoded a belief about E2B as a platform property. Now `held`
  judges the platform's path (`forwarded`) and measures E2B (`s1`).
- Fixed, a hidden link: `runner.ts` `forwarderAfresh`'s reason ("Node's fetch keeps its
  pool …"). The restart at `renewed` stays, for another reason: the pool is the forwarder
  process's own, and `renewed` runs in another process.
- Fixed, a copy: the door's answer shape was read in `door-probe.ts` alone. It is now
  `egressCodeOf` in the contract, read by the sender and both probes.
- Fixed, a needless link: the device's bundle reached `send.ts` through `failureOf`
  (`core/failure.ts` now).
- Covered with no other change: a new lease on a running sandbox replaces the token under the
  forwarder's pooled sockets (`control.ts` `#ensure`). That case is `egress_lease_closed` in
  `TRANSFORM_CODES`.
- Kept: `Forwarder` (core) is unchanged. Its `send` is injected, and the place's sender
  carries the rule.
- Kept, as the system needs it: `warmed` in `send.test.ts` yields one event-loop turn, because
  undici takes a connection back into its pool on the turn after its answer was read. That
  is an event the test cannot observe.
- Not added: a resend counter for the probe (a test-only hook), or a second list of the codes.
- Found and owed (Fact 17), a misplacement that predates this PR: `trustedFetch`, `sendWith`,
  `TRUST_ENV` and `reloadTrust` are the sandbox's sender. A device sends by its app's
  `net.fetch`. They sit in the runner's core, which `runner-core.md` keeps to what a run on
  the user's own computer runs unchanged, and whose `send.ts` header puts a place's sending
  in its shell. Moving them to the sandbox's shell, beside `forward.ts`, is its own PR, right
  after this one.

## Sources

- The `egress-held` research (outside the repo), which supersedes the `egress-probes`
  research's §2.7 and §5.
- E2B, `e2b-dev/infra` `08b89af151af`: `api/internal/orchestrator/update_network.go`,
  `orchestrator/pkg/server/sandboxes.go`, `orchestrator/pkg/sandbox/network/{slot,firewall,
  egressproxy}.go`, `firewall_established_test.go`, `orchestrator/pkg/tcpfirewall/handlers.go`.
- Node v22.22.0 `deps/undici/src/package.json` (undici 6.23.0). From undici v6.23.0's docs:
  `Client.md` (keep-alive defaults) and `Dispatcher.md` (`close` waits for enqueued requests;
  `destroy` aborts them).
- The Anthropic TypeScript SDK README: a 409 is retried by default, so without the resend an
  SDK's retries went out on the same pooled socket.

## Owed

- [x] ~~live: the first sandbox-template.yml mode pair run on main after untangle/egress-held
  merges passes every egress step, forwarded egress_token_missing, s1 recorded; its
  passed-json entry and run id land in a follow-up PR that ticks tasks.md item 4. It ticks
  "the resend proven live" only when `s1` reads `old` (pinning still live) and `held_ms` is
  under undici's 4 s idle bound, so the warmed socket was still pooled.~~
  Passed, run 48497362554 (job 148982857100, main f822116a1 at #6015's merge, 2026-12-10): every
  egress step passed; `forwarded` `egress_token_missing`; measured `s1` `old`, `held_ms` 883,
  `dropped_open` `answered`. `s1` `old` with `held_ms` under 4 s: the warmed socket was still
  pooled and still pinned, so the resend is proven live.
- [x] untangle/sandbox-sender-place: the sandbox's sender (`trustedFetch`, `sendWith`,
  `TRUST_ENV`, `reloadTrust`, the pool) moved from `runner/core/send.ts` to the sandbox's
  shell beside `forward.ts`, its tests with it; `core/send.ts` keeps the core's `Send`,
  `SendInit` and `Fetch`. Done (#6020).
