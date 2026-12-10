# box-network as built (2026-12-07)

`untangle/box-network`. PR A of two from the `box-network` research (2026-12-07, code read at
main 72c265f42, #5945 merged; the coordinator's, not in the repo). It changes test files
only. PR B, `untangle/sandbox-door-forwarder`, then builds the sandbox's forwarder on this
harness (owed below).

## Why

The sandbox's forwarder (`door-forwarder.md`, owed) sends every CLI call to the real
`https://egress.tinyassets.io` from a fixed port below `ip_unprivileged_port_start`. No test
box could run that path:
- `startDoc` put every URL at the fake doors' `http(s)://127.0.0.1:<port>`, so `relocated`
  moved nothing, and no box resolved the egress host (its `resolv.conf` is empty).
- Every box shared the host's network, and runner test files run in parallel, so a fixed
  port would collide across boxes.
- That sysctl belongs to the network namespace. Docker sets it to 0 in a container's, so a
  forwarder's start check would fail on a dev host in one, and pass where E2B's would not.
- Outside the CA-resume tests, no runner post went over TLS to the real host name.

## Decided: the box gets the network itself

As E2B's VM has its own network, resolver and trust bundle, a test box now has all three.
Nothing in the product changes, and there is no test-only parameter.

- **A network per box.** `UNSHARE` gains `--net`, and every command enters it (`#enter`'s
  `-n`). `box.sh` brings its loopback up with `test/loopback.pl`: perl's `SIOCGIFFLAGS` and
  `SIOCSIFFLAGS` ioctls on `lo`, since the host need have no iproute2 and perl is already
  each box's init.
- **The egress host on its loopback.** `#layout` writes the box's own `/etc/hosts`
  (`127.0.0.1 localhost`, `127.0.0.1 <EGRESS_HOST>`), made anew as `resolv.conf` is.
- **The doors in the box.** `Box.serve(port, server)`: a short-lived helper,
  `nsenter -t <init> -n -- node -e LISTEN <port>`, binds `127.0.0.1:<port>` in the box's
  network as root and hands the listening socket back over IPC. The test listens on it with
  a `net.Server` whose connections go to `server` (`emit("connection")`). So the `Doors`
  closures the tests script stay in the test process, and no relay runs in the box. The box
  closes what it holds at `remove`.
- **TLS for the real name.** `authority` signs `DNS:<EGRESS_HOST>` (and names it as CN).
  `runner.test.ts` makes one CA per file (`proxy`), each box trusts it (`Box.trust`), and
  `Doors.listen(box, tls)` serves HTTPS on the egress origin's port in that box. The
  CA-resume tests keep their own pairs.
- **The real URLs.** `startDoc(engine, over)` uses `runUrls(run, secret)` and
  `Sandbox.login(doc)` uses `signinUrls(id)`, the contract's own. Neither takes the doors
  any more, and `Doors.origin` is gone: `:132`, `:752` and `:912` read `EGRESS_ORIGIN`. The
  pure invocation tests' literal `https://egress.tinyassets.io` URLs, copies of
  `contract/egress.json`'s host, now come from `runUrls` and `EGRESS_ORIGIN` too.
- **`managed.test.ts`** serves claude-fake's server into its box at the same port number
  (`box.serve`), so the fake's origin, which the managed file's decide URL and
  `ANTHROPIC_BASE_URL` both name, holds inside. claude-fake is unchanged; the desktop's
  policy probe shares it.
- **The preflight** (`root-tests.mjs`) makes its own box with `--net`, enters it with `-n`,
  and runs `loopback.pl` there. A host that lets root make a network but not set it up (no
  `CAP_NET_ADMIN`) refuses, exit 2, and names the step. It never skips.

### Found while building

- **A server tracks injected connections only once it listens.** The research said
  `Doors.secure`'s `closeAllConnections` "should hold" for injected sockets. Measured here: an
  `http.Server` that never called `listen` sets up no connection list, so
  `closeAllConnections` drops nothing, and a resume test would keep a connection on the old
  CA. A server that listens tracks every connection, injected ones too. So `Doors.listen`
  keeps its host-loopback listen (port 0), as the research's own measured `inject.mjs` did,
  and `Box.serve` says its `server` listens already. claude-fake's does.
- **`behindProxy` no longer makes a second `Doors`.** It closed the doors and listened anew
  with the first node's certificate. With the doors already HTTPS in the box, that would bind
  443 there twice. It now calls `doors.secure(first.tls)` and trusts the first node's CA,
  which is what a resume onto another node does, so the shared `files` hand-over goes too.
- **Node accepts a certificate by its CN when it has no DNS name.** A mutation that put only
  `IP:127.0.0.1` in the certificate's names, keeping CN the egress host, passed. Main's own
  certificate (CN and name both `127.0.0.1`) is refused, exit 5 in the guard below.

## The guard

`runner/test/box.test.ts`, "a test sandbox's network is its own". Two boxes; in them:
- `getent hosts <EGRESS_HOST>` gives `127.0.0.1`;
- a Node `fetch` of `${EGRESS_ORIGIN}/x`, under the box's trust bundle, reaches the server
  the test served into that box at 443, and the other box's at the same port reaches its own;
- with the trust bundle gone, the certificate is refused;
- a host listener the test did not serve in is refused (`ECONNREFUSED`);
- `ip_unprivileged_port_start` reads 1024, a pool user is refused port 711 (`EACCES`), and
  root binds it.

The preflight's guard gains a case: perl refusing `loopback.pl` makes the suite refuse, exit 2.
`/etc/hosts` joins the box's own `/etc` files in "sees no host path".

On main's harness the guard fails at its first assertion. Mutations, each failing it:
- drop `--net` from `UNSHARE`: the second box cannot serve 443 (`EADDRINUSE`);
- drop the `/etc/hosts` write: `getent` finds nothing;
- drop `box.sh`'s loopback step: the fetch reaches nothing;
- main's `IP:127.0.0.1` certificate: refused;
- drop the preflight's loopback step: its perl case is not refused;
- drop `managed.test.ts`'s `box.serve` (a `large` test): all three trials fail.

The runner's existing tests, now on the real URLs and verified TLS, are this harness's
regression net.

## Size

One `openssl` CA per test file, not per test, and one Node start per `serve`. Measured on the
build host, `npm run test:root -w sandbox` whole: main 72c265f42 210 s (398 passed), this
branch 223 s (400 passed), about 6% more, at a load of 2 to 4 on four cores. The runner
project's medium budget is set by its slowest test (11.6 s, `budgets.json`), which this does
not touch.

## Rejected (the research's reasons)

- The forwarder's upstream from data: a product parameter only tests use, every start
  steering a root process's calls, and the fixed port still colliding.
- Serial runner files: fixes the collision alone, and lengthens the runner leg.
- A per-box port or `127.x.y.z` address: the fixed origin made a test-only parameter.
- A veth or slirp link: interfaces in the host's network, a machine-wide change.
- A TCP-to-Unix relay in the box: a process production lacks, for nothing injection does not
  give.

## Left, with reasons

- What no box proves: E2B's kernel value of the sysctl, its resolver, and its transform on the
  forwarder's own calls. The pair check's legs (owed below) prove them on the real VM.

## Owed

`door-forwarder.md`'s open line stands; PR B ticks it. The research adds to it:

- [x] untangle/sandbox-door-forwarder: also, on this harness: `startCheck` gets the moved
  decide URL (`runner.ts`'s `decideDoor(start.urls.mcp)`; `hookTools` stays the runner's own);
  the sync agent keeps the loader's trust variable, named once in `core/send.ts`, when
  `RUN_BASICS` loses it, and `core/session.ts` `engineEnv` may lose it; the dead CA data goes
  (`sources/records/pi.json`'s decide template, `core/checks.ts`, `core/decide.ts`) and the
  tests pinning it change (`sources/guards/sources.test.ts`, `runner.test.ts`);
  `Forwarder.open` takes its port as data from its two callers (the sandbox's fixed port from
  `core/layout.ts`, 0 for the device); the route probe builds its start on the real URLs and
  runs `invocation` on `relocated(start, <fixed origin>)`, its capture server binding the
  fixed port and answering MCP, `routeVerdict` requiring the CLI's `tools/list`; a door-probe
  leg opens the forwarder at the fixed origin and expects the real door's 401
  `egress_token_unknown`. Its test that fails first is `runner-door-endpoint`'s: a long-lived
  fake CLI with no `NODE_EXTRA_CA_CERTS` calls its MCP URL across `renewing`, a CA swap and
  `renewed`, on `http://127.0.0.1:<fixed port>`, with no `ta.resumed` and the same pid.
  - Built by untangle/sandbox-door-forwarder; `sandbox-door-forwarder.md` records it, and its
    one open line is the template pin.
  - Corrected by untangle/sandbox-sender-place (`sandbox-sender-place.md`): the trust
    variable (`TRUST_ENV`) is named once in `runner/send.ts`, not `core/send.ts`.
