# engine-trust-resume, tried and withdrawn (2026-12-07)

`untangle/engine-trust-resume` (#5943). It tried to build Q2 of the `runner-first-post`
research: how a run's CLI that lives across a renewal onto another node trusts that node's
proxy CA. Three reviews in a row blocked the shape, each by a stream line, so the CLI-restart
mechanism was removed and the research reopened (Fact 14). #5943 carries only the parts
reviews passed (Kept).

## Research (Fact 14)

- E2B re-signs only HTTPS to hosts with transform rules
  (https://docs.e2b.dev/network/internet-access, read 2026-12-07): ours is the egress door,
  so a CLI meets E2B's CA on its MCP door, its connectors and, on a key, its model calls. A
  vendor-login run's model calls go to the vendor directly and are never re-signed.
- The CA is made per node; a resume on another node, or that node's proxy restarting, changes
  it, and E2B rewrites the bundle at each start and resume, leaving it untouched when it has
  not changed. Its rule for long-running processes: reload the CA after a resume.
- No engine's CLI reloads its trust in-process (Claude Code: bundled set, OS store and
  `NODE_EXTRA_CA_CERTS`; gemini-cli and pi: Node; codex: its roots built once, unverified).
  Engines run unmodified (Direction 2), and no variable that loads code may reach a CLI
  (`CODE_LOADING_ENV`), so for a CLI "reload" can only mean "start again".
- The silent case was a vendor-login run (Claude Code on the owner's subscription): its model
  calls kept working while its TinyAssets MCP and connector calls failed verification, as
  tool errors, the CLI exiting 0, so the runner's resume rule never fired.

## Tried

Both shapes noted the bundle's digest (`NODE_EXTRA_CA_CERTS`'s certificates, SHA-256) as the
job started each CLI, compared it at `renewed`, and stopped a live CLI whose bundle changed,
so the attempt loop's resume rule would start it again under the new bundle (a hooked run
ending by a fixed `trust_moved` reason instead). They differed in where the stop fell.

1. At `renewed`, then answer-based: a CLI whose last line was its answer (a result or usage
   kind) was left until its next line of another kind.
2. Step-based: a stale CLI stopped at the first line after a tool call that was neither
   another tool call nor an answer ("between a tool's end and its next model call").

## Blocks, each by its failing stream

- Review 6222473439 (the stop at `renewed`): a Claude Code CLI that printed `result` and is
  only exiting still has no exit code at `renewed`: stopped, its finished task was resumed
  for an unasked turn, or its hooked run failed by `trust_moved`.
- Review 6222837512 (answer-based): pi closes with `message_end` (its answer), then
  `agent_end` (kind `event`, no matcher names it): a finished pi run was stopped at
  `agent_end`, then resumed or failed. Before the step-based build, its builder found the
  same for "stop at the next tool call": Claude Code's record reads every `assistant` line as
  a tool call, its answer's too (`valueAt` cannot look inside `message.content`).
- Review 6223859232 (step-based): Claude Code runs with `--include-partial-messages`, and
  prints each `assistant` line when its content block ends, before that message's closing
  `stream_event` lines (`content_block_stop`, `message_delta`, `message_stop`, kind `event`):
  a finished run's answer line, then `message_delta`, met the rule, and it was stopped before
  its `result`. Codex's tool `item.completed` is followed, after its next model call, by the
  next command's `item.started` (kind `event`): the stop killed that command as it started.
  And the digest was taken at the spawn, while a Node CLI reads the bundle at its first TLS
  connection: a renewal between the two marked a CLI stale that trusted the new CA.

Each fix was a rule over stream lines, each engine's stream a new exception: a patch's shape.
The box tests passed every time because the fake's lines (`SHAPES`) held none of the lines
that broke it. What the three share is that a CLI holds the proxy CA at all.

## Kept (in #5943, which reviews passed)

- Review 6221485303's notes on #5941: `hookTools`'s `send` is required, so no caller takes
  a default by omission: the decide helper and the desktop pass `fetch`, and the run's job
  passes its `sendWith` into the `http` hook's start check (`core/checks.ts` `startCheck`),
  the one call of the job's that bypassed its reload. `send.ts`'s docstring and
  `runner-trust.md` no longer say the decide check is made again at a resume.
  `platform/package.json` `engines` is `>=22.19` (`setDefaultCACertificates`), with the
  lockfile's root entry and `platform/deploy/checklist.md`'s floor. The sync agent's failure
  names its status alone; its stderr is in the job's log as it comes.
- The test's run environment is the one the lease makes: `runner.test.ts` `config()` claimed
  `runEnv`'s environment but copied `inherit: ["PATH", "LANG"]`, dropping
  `NODE_EXTRA_CA_CERTS`; it takes `runEnv`'s `inherit` (`RUN_BASICS`).
- The same-name case exercises the issuer lookup by name: OpenSSL 3 gives a certificate an
  authority key id by default, so a CA of the same name was refused by key and failed as one
  of another name does (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). The harness's door certificates
  carry none (`authority`), and the run's job's posts reload across a CA of another name and
  across one of the same name, refused by its signature (`CERT_SIGNATURE_FAILURE`).
- Review 6221825897's notes on #5942: `runner-trust.md` says cause 1a is left unconfirmed,
  with the build's `door-probe` pass as the evidence; `template-pin.md` names `-f3`.

## Left

- A CLI that lives across a renewal onto another node keeps the trust it started with: its
  MCP and connector calls fail verification for the rest of its run (Owed, below).
- A proxy restart with no resume changes the CA with no `renewed` to compare at, for a CLI
  and for the runner's own processes alike: E2B writes the bundle only at a start or resume,
  so the send's reload has no new CA to read until then (Owed, the E2B request).

## Owed

- [x] untangle/engine-trust-resume: research, then build, a CLI's door traffic (its MCP door,
  its connectors and, on a key, its model calls) through a runner-local endpoint, so that no
  CLI holds the proxy CA and only the runner's own send, which reloads it, meets E2B's proxy.
  Superseded: the forwarder builds it, untangle/door-forwarder-core (#5945) then
  untangle/sandbox-door-forwarder, whose one open line is `door-forwarder.md`'s.
- [ ] live: the founder decides whether to send E2B this one-line request (outward-facing,
  not sent): "Please keep a sandbox's egress-proxy CA the same across its pauses and resumes
  (one per team or per sandbox, not per node), so a process in it never meets a CA it did not
  start under."
