# narrow-open-flows as built (2026-12-10)

`untangle/narrow-open-flows`: an applied narrowing reaches new connections, and an open TCP
one may outlive it; the platform now says so. Built as the `egress-held` research's finding
2 and its PR B decide (read on origin/main `481e4656b`, #6012 merged; e2b-dev/infra
`08b89af151af`, e2b-dev/fc-kernels `82a58ea8` and cilium/cilium `f9c934bc`, read
2026-12-10). Its PR A, `untangle/egress-held`, fixes the forwarder's pooled sends and the
probe's `held` judgement, and shares no file with this one.

## The evidence

- **Live.** `sandbox-template.yml` mode `pair`, run 48480627761 (job 148927053327, main at
  #6012's merge, 2026-12-10): `held` recorded `dropped_open` `answered`, with S1 `open` and
  `held_ms` 713. S0, a connection to `example.com` opened under the open network, was still
  answered after the network was narrowed to the door: E2B cut no open flow. On the same run,
  r2 on S1 was refused `egress_token_unknown`, the old transform, and r3 on a new connection
  `egress_token_missing`, the new one: E2B pins a connection's transform too.
- **E2B's source** (`e2b-dev/infra` @ `08b89af151af`):
  - `api/internal/orchestrator/update_network.go` `UpdateSandboxNetworkConfig` refuses a
    sandbox that is not running (`409`) and has the node apply the config;
  - `orchestrator/pkg/server/sandboxes.go` `transitionEgress` replaces every nftables set in
    one flush (`network/slot.go` `UpdateInternet`) and publishes the new config. Nothing on the
    path flushes conntrack or closes a proxied connection;
  - `tcpfirewall/handlers.go` `domainHandler` reads the egress config once, when it accepts a
    connection, then only copies bytes (`tcpproxy.DialProxy`);
  - `network/firewall.go` accepts every established non-UDP packet ahead of the policy sets.
    Its comment and `firewall_established_test.go` hold that UDP is judged per datagram, so a
    stricter policy cuts an open UDP flow at once: **E2B cuts UDP and leaves TCP to its
    proxy's once-per-connection decision.**

## The market

What an established flow does after a rule narrows:

- **AWS EC2 security groups:** not interrupted. "Tracked connections are not immediately
  interrupted … continues to allow packets until existing connections time out"; a stateless
  network ACL cuts at once (AWS, security group connection tracking).
- **GCP Cloud NGFW / VPC firewall:** "enforces this change only on new connections. Existing
  connections persist." (GCP, firewall rules overview).
- **Calico (iptables, conntrack):** the conntrack state "will allow further packets"; the
  remedy is `conntrack -D` or the state's timeout (Tigera, host endpoints: conntrack).
- **Cilium (eBPF):** cut. `policy_can_egress` runs for `CT_NEW` and `CT_ESTABLISHED` packets,
  so the next packet is dropped and the flow stalls (`bpf/bpf_lxc.c` 881-915 @ `f9c934bc`).
- **Kubernetes NetworkPolicy:** undefined, left to the plugin (the docs say nothing).
- **OpenAI Codex cloud:** no in-place change; a task's container gets its internet access at
  set-up (`network-narrow-bound.md`'s sources).
- **E2B:** TCP not cut (judged at accept); UDP cut at once (per datagram) (e2b-dev/infra,
  above).

Stateful firewalls apply a narrowing to new connections and say so, offering a heavier tool to
cut; only per-packet enforcers cut. None leaves its owner believing a flow was cut when it was
not.

## The options

- **(a) The runner cuts the sandbox's open TCP sockets after an `applied` narrowing.**
  Feasible: E2B's guest kernels (6.1.102 and 6.1.158, x86_64 and arm64) have
  `CONFIG_INET_DIAG_DESTROY=y`, so root can `ss -K`. But the guest sees addresses and E2B judges
  names, so it would cut every non-loopback TCP socket: every signed-in CLI's vendor stream
  mid-answer, every git fetch and download, on narrowings that dropped nothing they used. It
  needs a new internal command (a protocol bump), a "narrows" fact on `NetworkReapply`, maybe
  `iproute2` in the image, and still leaves the seconds before the cut. Rejected.
- **(b) End and resume the live runs on a narrowed sandbox.** Rejected already
  (`network-narrow-bound.md` §4(b)): it stops every run on every narrowing.
- **(c) Say it honestly.** Chosen. The bound exists (`network-narrow-bound.md`): the runner
  ends every process of a run's or a sign-in's user at its end, so no flow outlives its
  holder. The allowlist is already no data boundary (`BOUNDARY_NOTE`: the resolver on every
  port), so (a) would close no exfiltration path, only an honest tool's open stream. It
  matches AWS and GCP, adds no special case, and stays true whatever E2B does ("may last").
  If a need appears, (a) is the known path and the costs above are its research.

## As built

1. **The owner is told** (`owner/src/network.ts` `BOUNDARY_NOTE`, every network plan's note,
   both modes): "A change to these hosts applies to new connections; one the sandbox already
   holds may last until it closes or the run or sign-in holding it ends."
   `owner/test/network.test.ts` holds it in each mode. "May": E2B judges UDP per datagram, so
   an open UDP flow is cut at once, and the note stays true if E2B ever cuts TCP too.
2. **The header is corrected.** E2B's transform sets the door's headers on every request as the
   network was when the request's connection opened, not "on every HTTPS request"; a request on
   a connection opened before a re-apply is refused like one through a stale network. A new
   point gives E2B's TCP/UDP split, the run and the bound.
3. **The owner-object spec** ("A change ends the egress streams it covers") gains the rule and a
   scenario: an applied narrowing lets a connection a run or sign-in holds to a dropped host go
   on until it closes or its holder ends, and refuses a new one.
4. **`network-narrow-bound.md`**: its ticked Owed line's cut half is answered by the run, and its
   two "unprobed" lines in Found and left are corrected (the cut is measured; E2B's update
   refuses a paused sandbox, as that Owed line already settled).

## Untangle (step 2 on the code touched, and its callers)

- Hidden link fixed: the owner-facing note and the spec said nothing of open connections,
  while E2B's behaviour (an outside fact) decided what a narrowing does to them. The fact is now
  stated once in the code (`network.ts`'s header, which the note cites) and once in the spec.
- Stale claim fixed: the header's "on every HTTPS request", which the run disproved.
- Kept: the name `BOUNDARY_NOTE`. The added sentence is another limit of what the allowlist
  bounds, and the name is cited by `contract/src/sandbox.ts`, the spec's probe record and the
  decision logs; a rename would move them all for no change in meaning.
- No shim, alias, copy of a value, one-caller parameter, test-only hook, optional binding or
  special case added.

## Owed

None. Every pair check keeps measuring `dropped_open`; if one ever records a cut, the note
stays true ("may last until it closes") and nothing is owed.

## Sources

- AWS: https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/security-group-connection-tracking.html
- GCP: https://docs.cloud.google.com/firewall/docs/firewalls
- Calico: https://docs.tigera.io/calico/latest/reference/host-endpoints/conntrack
- Kubernetes: https://kubernetes.io/docs/concepts/services-networking/network-policies/
- Cilium: `cilium/cilium` @ `f9c934bcfcf8f0461293d20638a7cfbfd406e460`, `bpf/bpf_lxc.c`
- E2B: `e2b-dev/infra` @ `08b89af151af03fd58f215de5f776412a35684e8` (files above);
  `e2b-dev/fc-kernels` @ `82a58ea8127a1ef3e9789e2df4d6382167dba1e8`,
  `configs/{x86_64,arm64}/6.1.{102,158}.config`
- Live: `sandbox-template.yml` mode `pair`, run 48480627761, job 148927053327
