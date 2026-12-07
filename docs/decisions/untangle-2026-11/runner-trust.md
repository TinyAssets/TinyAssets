# runner-trust as built (2026-12-07)

`untangle/runner-trust`. Builds Q1 and Q3 of the `runner-path` research (2026-12-07), which
followed `run-lost`: the stage canary's full run (Actions run 47788031864, main 7aed3b1d5)
ended `unknown (lost)` with no text, its sandbox started and no post of its runner ever taken.
Research cause 1a: Node's TLS through E2B's re-signing proxy to `egress.tinyassets.io`.

## Research (Fact 14)

- **E2B's docs**, "Internet access", "TLS certificates" and "Proxy CA certificate after
  resume" (https://docs.e2b.dev/network/internet-access, read 2026-12-07): the egress proxy
  re-signs HTTPS to hosts with transform rules with E2B's CA, which E2B adds to the system
  bundle `/etc/ssl/certs/ca-certificates.crt` at every start and resume. For Node: "export
  NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt". The CA is made per node and can
  change at a resume on another node or a proxy restart; long-running processes reload it.
- **E2B's envd** (`e2b-dev/runtime` at `4b30857`, `packages/envd/internal/host/cacerts.go`):
  `Install`, called from `POST /init` at every start and resume, rewrites the bundle before
  `/init` answers. The `/usr/local/share/ca-certificates/e2b-<sha256>.crt` files are written
  after, by a background loop, which removes the legacy file the loader trusted. History:
  `0c4ad6b8` (2026-07-21) wrote the legacy file from a goroutine after the bundle; `412a1077`
  and `d4072ba6` (2026-10-23) retired it. The pinned template was built 2026-11-28.
- **Node** (https://nodejs.org/docs/latest-v22.x/api/cli.html, `tls.html`):
  `NODE_EXTRA_CA_CERTS` is read once at launch, and a missing file is one warning, then
  ignored. `tls.setDefaultCACertificates` (v22.19.0) and `tls.getCACertificates` (v22.15.0)
  exist in the template's v22.22.0 (`template/image.ts`) and this repo's v22.23.5.
- Weighed and rejected (the research's table): installing the CA at build time (it is made at
  runtime, per node); a "file exists" check on the legacy path (envd deletes it);
  `--use-system-ca` (depends on the bundled OpenSSL's search paths and hash links envd does not
  keep, and caches after first load); a "CA present" check on the bundle (always present).

## Built

- The loader trusts E2B's documented bundle; the run's job reloads it at `renewed` (Node's
  bundled CAs and the file's), the one process that lives across a resume.
- `Poster`'s `#post` names a send's failure by its code (`failureOf`, `core/send.ts`) in the
  job's log, once a kind, and nothing of the request.
- The pair check's `door-probe`, first in the `logins` sandbox: one heartbeat by the runner's
  own send, under the loader's trust, to the real event door through a transform setting a
  value that is no token; it passes on 401 `egress_token_unknown` alone (`doors/src/egress.ts`
  `sandboxToken` refuses it at the MAC check, before any object), and `passed.json` records
  its round trip (Q2's bound).
- Verified here, which the research left open: `setDefaultCACertificates` reaches the global
  `fetch`. The renewal test's posts verify the second CA with the reload and time out without
  it.

## Problems, under the fix that removes each

- Trust E2B's documented bundle, named once (the loader), reloaded where a process outlives a
  resume.
  - `sandbox/template/ta-runner:78` trusted the legacy CA file envd no longer writes.
  - `runner/test/layout.ts:91` (`EGRESS_CA`) copied that path, threaded through
    `test/harness.ts:251` into `test/box.sh` (`CA_AT`): a hidden link. The harness now reads
    the path from the shipped loader (`TRUST`).
  - `test/box.sh:45` copied a bundle only `if [ -f ... ]`: a box without one passed silently.
    The box's `/etc` is already an overlay of the host's, so the copy goes; a test that needs a
    CA writes the box's bundle (`Box.trust`).
  - Stale comments: `sources/src/run-env.ts:13`, the loader's header.
- Name every failed send: `core/frames.ts` `#post`'s bare `catch {}` swallowed the TLS code.
- Probe the real hop at every pair: no check crossed VM, proxy and real door (the `logins` and
  `routes` networks carry no transform, and the route probe's door is a loopback server).

## Left

- Q2 (`launch` answers once the job's first post is taken or refused) and Q4 (`lost` names its
  rule): the research's build order; Q4 is on `untangle/run-lost-signals`.
- The pair check is skipped when E2B already holds the pair's tag, so it never sees an
  E2B-side change such as envd's; Q2's runtime check is the guard for that.
- A CLI process that lives across a renewal onto another node keeps the trust it started with.
  A CLI that fails across a renewal is resumed once from its session in a new process (which
  reads the new bundle), but a hooked run's is not. Owed below, research first.
- `reloadTrust` logs an unreadable bundle and keeps the trust it had, as Node does at a start:
  its posts then fail by name and the job lapses, rather than its runner dying mid-run.

## Owed

- [ ] live: the next pair check on the current pin (the old loader) fails `door-probe` with a
  TLS code, the confirming read of run-lost's cause 1a; then `sandbox-template.yml` `build`
  of this tree's image passes every standing check, `door-probe` among them, and its pin PR
  (`wrangler.jsonc` `E2B_TEMPLATE`, `passed.json`) lands. Until then an apply refuses, as for
  any image change (`deploy.ts` `pinnedTree`).
- [ ] untangle/runner-first-post: research Q2, `launch` answers the job's first post, its bound
  from `passed.json`'s `door` round trip; a runner protocol bump in two deploys.
- [ ] untangle/engine-trust-resume: research, then build, how an engine's CLI that lives
  across a renewal onto another node trusts that node's proxy CA (a hooked run's CLI is never
  restarted).
