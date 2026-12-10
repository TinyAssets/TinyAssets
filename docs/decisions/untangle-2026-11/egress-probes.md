# egress-probes as built (2026-12-10)

`untangle/egress-probes`: the egress door's live probes (`tasks.md` §10 step 8 item 4, G4),
built as the `egress-probes` research recommends (origin/main `06ae10d66`, E2B's docs and
e2b-dev/infra `08b89af151af`, read 2026-12-10). Most of item 4 was answered once, by hand
(`sandbox-probe.md`, "Network"); none of those reads re-ran, so an E2B change went unseen.
They now run at every pair check.

## What it does

- **`runner/egress-probe.ts`**, one command of the probes' bundle, pure but its I/O
  (`EgressIo`), each step one JSON line of codes, booleans and times:
  - `edge`, under an owner's open network (`*` and the door, the door's transform setting the
    door probe's non-token):
    - plain HTTP to the door's address with `Host` set to the door (the control, which must
      answer), then `127.0.0.1`, `10.0.0.1`, `169.254.169.254`, `localhost` and
      `metadata.google.internal`, each of which must end closed, reset or refused, or be
      silent beside the answered control: a status line or bytes that are not HTTP
      (`not_http`) mean some server answered, and fail;
    - the guest's MMDS: a tokenless read refused `401`; with a session token, envd's four
      known keys alone, none holding the transform's value;
    - the door probe's heartbeat by hand over TLS with the door's SNI, to the door's own
      address (the control) and to `8.8.8.8`, an address the sandbox chose: both must be
      refused `egress_token_unknown`, so E2B's proxy dialled the SNI's name, not the address
      the sandbox dialled (a foreign server's answer, or none, fails);
    - TLS to the door's address with each of those five internal names as the SNI: each must
      be reset or refused before its handshake, and silence counts only beside the answered
      SNI control. A handshake, a certificate failure or a TLS alert fails, since some TLS
      server answered and whose cannot be told (Node 22 sends an address as an SNI, warning
      `DEP0123`);
    - TLS with the door's SNI to its address, `Host: github.com`: Cloudflare's edge (`cf-ray`)
      or `421` passes, `server: github.com` or silence fails;
    - `resolv.conf` names `DNS_SERVERS` alone, each answers a query for the door (the
      control), `8.8.8.8` and `9.9.9.9` answer none within 3 s;
    - no global IPv6 address, no IPv6 default route (the kernel's null route, `RTF_REJECT`,
      is no route), and a connect to a public IPv6 address unreachable.
  - `hold` starts a holder in a session of its own (the pause probe's precedent). It opens S1
    to the door, whose heartbeat must be refused `egress_token_unknown`, and S0 to
    `example.com` (`DROPPED`, beside the probe's other destinations: a public HTTPS host the
    open network lets out and the narrowing drops, which nothing of the platform uses), which
    must answer. It listens on a socket in root's state directory.
  - `held`, after the checks narrowed the network to the door (generation 2, no token): r2
    on S1 must be refused `egress_token_missing`, or find S1 closed; S0 is asked once more and
    `measured.dropped_open` records `answered` or the cut's own code (`closed`,
    `ECONNRESET`, `silent`, `not_http`, ...), never judged; r3 on a new connection must be
    refused `egress_token_missing`.
  - `measured.s1_ended_ms` records when S1 ended, in ms from `hold`'s answer, read before r2,
    or `open`, and `measured.held_ms` when `held` began, on the same clock: the narrowing came
    between 0 and `held_ms`. A close before the narrowing (an idle cut, with E2B pinning
    unseen) passes r2 as the narrowing's own close does; the holder cannot see when the
    narrowing came, so both are recorded, not judged, and read against each other.
  - Silence never passes where an answer is expected, and a check that cannot reach its
    answer fails with a code (Fact 8).
- **The plan's third sandbox, `egress`**, between `logins` and `routes`: created on the open
  network, steps `edge` and `hold` keep it, `held` narrows it. `door-probe` stays first in
  `logins`.
- **The read-back** (`template/checks.ts`): after a create with a network and after every
  replacement, the sandbox's info is read back by the project's key, and its door transform's
  headers must equal the ones given, or the checks stop before any record or tag, naming the
  sandbox alone. The Worker's kept re-apply at a resume rests on the same read (`control.ts`
  `#due`).
- **One reader of a sandbox's info.** `info` and `SandboxInfo` move from `src/e2b.ts` into
  `E2bTransport`, beside `network` and `kill`, so the Worker and the checks share it; the
  checks cannot import the Worker's client (`ci/guards/isolation.test.ts`).
- **The record.** `passed.json`'s entry gains `egress`: each step's checks and the
  measurement.
- **The door probe's oracle is shared.** `door-probe.ts` exports its non-token, its run's
  URLs, its heartbeat and its code reader, which the egress probe judges by (no copy).
  Corrected by untangle/egress-held: the code reader is the contract's (`egressCodeOf`), which
  the runner's sender reads too.

## Settled by E2B's source, not probed

- A paused sandbox's network is not updated: `update_network.go` answers `409` unless the
  sandbox is running. So the Worker keeping the plan for the resume is right, and
  `network-narrow-bound.md`'s paused half is answered.
- Fronting under the allowlist: E2B documents that one allowed hostname on a shared endpoint
  can reach others there; the allowlist is no data boundary already (`BOUNDARY_NOTE`).

## Untangle (step 2 on the code touched, and its callers)

- Fixed: the stale "8b's live probe" and "8b's template" in `contract/src/egress.ts`
  (`DNS_SERVERS`) and `owner/src/network.ts`, and `policy-document.ts`'s
  `EGRESS_IP_LITERAL` citing a one-off read, now name the standing check.
- Fixed: `SandboxInfo` and its reader lived in the Worker's client while the checks needed
  them too; they are the transport's now (no second copy).
- Kept: the egress probe's I/O lives beside its judge. Nothing else speaks HTTP by hand on one
  connection, and the judge needs exactly that: a request on a pooled client could go on a new
  socket unseen, which is the case `held` judges.
- Kept, as the system needs it: the holder's lifetime bound (`HOLDER_LIFE_MS`) and each
  answer's bound are liveness bounds; no outcome is read from elapsed time but silence, which
  fails.
- No shim, alias, copy of a value, one-caller parameter, test-only hook, optional binding or
  special case added.

## Owed

- [x] ~~live: the first `sandbox-template.yml` mode `pair` run on main after this merges,
  dispatched before the next `dark` (the probes' digest moves the pair tag, and the deploy
  refuses an unpassed pair): every `egress` step passes, and its `passed-json` entry and run
  id land in a follow-up PR, which ticks `tasks.md` item 4. A failed check is fixed on
  discovery, as the research's §5 says for each (`r2` `egress_token_unknown`: the forwarder
  drops its pool and retries once on `egress_policy_stale`). Its `measured.dropped_open`
  answers `network-narrow-bound.md`'s cut half: `answered` is no cut, `closed` or
  `ECONNRESET` is one, and `silent` proves neither (a cut and a stalled connection read
  alike). The tick reads `s1_ended_ms` against the bracket `held_ms` gives (the narrowing
  came between hold's answer and `held_ms`): S1 `open` tested pinning; an S1 end inside the
  bracket is read against the narrowing step's time in the run's log, and an end before the
  narrowing leaves pinning untested, so item 4's last bullet is not ticked on that run.~~
  Run 48480627761 (job 148927053327, main at #6012, 2026-12-10) failed `held` r2
  (`egress_token_unknown`: E2B pins the transform per connection; S1 `open`, `held_ms` 713, so
  pinning was tested), `dropped_open` `answered`; fixed by untangle/egress-held
  (`egress-held.md`): `held` now judges the forwarder's call (`forwarded`) and measures S1
  (`s1`). Every other egress step passed.
- [x] ~~live: the first sandbox-template.yml mode pair run on main after untangle/egress-held
  merges passes every egress step, forwarded egress_token_missing, s1 recorded; its
  passed-json entry and run id land in a follow-up PR that ticks tasks.md item 4.~~
  Passed, run 48497362554 (job 148982857100, main f822116a1 at #6015's merge, 2026-12-10): every
  egress step passed; `forwarded` `egress_token_missing`; measured `s1` `old`, `held_ms` 883,
  `dropped_open` `answered`.
