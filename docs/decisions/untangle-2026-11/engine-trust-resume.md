# engine-trust-resume as built (2026-12-07)

`untangle/engine-trust-resume`. Builds Q2 of the `runner-first-post` research (2026-12-07),
after `runner-trust.md` (#5941), and that PR's review notes (review 6221485303).

## Research (Fact 14)

- E2B re-signs only HTTPS to hosts with transform rules
  (https://docs.e2b.dev/network/internet-access, read 2026-12-07): ours is the egress door,
  so a CLI meets E2B's CA on its MCP door, its connectors and, on a key, its model calls. A
  vendor-login run's model calls go to the vendor directly and are never re-signed.
- The CA is made per node; a resume on another node, or that node's proxy restarting, changes
  it, and E2B rewrites the bundle at each start and resume, leaving it untouched when it has
  not changed. Its rule for long-running processes: reload the CA after a resume.
- No engine's CLI reloads its trust in-process (Claude Code: bundled set, OS store and
  `NODE_EXTRA_CA_CERTS`, read at its start; gemini-cli and pi: Node, at start; codex: its
  roots built once, unverified). Engines run unmodified (Direction 2), and no variable that
  loads code may reach a CLI (`CODE_LOADING_ENV`), so for a CLI "reload" means "start again".
- The silent case was a vendor-login run (Claude Code on the owner's subscription): its model
  calls kept working while its TinyAssets MCP and connector calls failed verification, as
  tool errors, the CLI exiting 0, so the runner's resume rule never fired.

## Built

- A run's job notes the trust bundle's digest (`core/send.ts` `trustDigest`: the certificates
  in the file `NODE_EXTRA_CA_CERTS` names, the loader's one path, which the CLI is handed by
  `RUN_BASICS`) as it starts each CLI. At `renewed`, a live CLI whose bundle changed is stale,
  and one back on the bundle it started under is stale no more. A stale CLI is stopped
  (`Bounded.stop`, as a cancel stops it, but not cancelled) between a tool's end and its next
  model call, and the attempt loop's existing rule takes over: cut by the renewal, it is
  resumed once from its session in a new process, which reads the new bundle (`ta.resumed`).
  Runner-only: no protocol, contract, record or state-format change.
- The rule, the same for every engine (`stepEnded`, reviews 6222473439 and 6222837512): the
  stop is at the first line after a tool call that is neither another tool call nor the
  model's answer (a result or a usage report). A CLI that answers after its tool call is
  finishing, and exits untouched whatever lines then close it (pi's `agent_end`); one that
  never calls a tool again is never stopped, its model calls on the old CA failing loudly by
  themselves (the existing resume rule). Each engine's stop line, by its record's matchers:
  - Claude Code: every assistant line reads as a tool call (`type: assistant`), its text and
    its answer too, and a record's path cannot look inside its content (`valueAt`); its
    tool's result is a `user` line, so the stop is there, after the tool ran. Its answer is
    followed by `result`, never stopped; its text before a tool call is skipped over.
  - codex: its tool call is an item's `item.completed`, printed once the item ran; the line
    after it (the next item's `item.started`) is the stop. A message between (its answer's
    kind) puts the stop after its next tool call.
  - gemini: `tool_use`, then the stop at its `tool_result`.
  - pi: `tool_execution_start`, then the stop at `tool_execution_end`, or at its first
    `tool_execution_update` when its tool streams partial results (Left).
- The cost: the tool call the CLI made since the renewal, on the old CA, failed loudly at TLS
  before reaching the door, a tool's error its resumed session sees in its history.
- No CLI starts while a renewal pauses the sandbox (`state.renewing`, set as `renewing` is
  heard, to `renewed`; the job's log says it waits), so the bundle its digest is taken of is
  the one it reads as it starts.
- A run it stopped that cannot resume (a hooked run's CLI never starts again; nor one resumed
  once already, or with no session) ends with a fixed text, `trust_moved: ...`
  (`runner.ts` `TRUST_MOVED`), as its `ta.runner_error` event, the run settling `failed`
  (`exit`). The owner's `runEvents` reads a run's error only from its engine's error events
  and a `ta.refused` code (`RUN_REFUSALS`, refusals before a CLI starts), so the reason
  reaches the owner as the run's event the app shows, never as VM prose in the error column;
  the owner's code and the contract were out of this PR's reach (Direction: runner-only).
- A bundle with no certificate, or none at all, at `renewed` leaves the CLI as it is, as the
  send's reload keeps the old trust then (`runner-trust.md`): a CLI restarted under it would
  trust less.
- One reader of the bundle (`certificates`) for the send's reload and the digest, so the two
  cannot disagree about what it holds.
- Review 6221485303's notes: `hookTools`'s `send` is required, so no caller takes a default
  by omission: the decide helper and the desktop pass `fetch`, and the run's job passes its
  `sendWith` into the `http` hook's start check (`core/checks.ts` `startCheck`), the one call
  of the job's that bypassed its reload. `send.ts`'s docstring and `runner-trust.md` no longer
  say the decide check is made again at a resume: it is made once per `run` command, before
  its CLI. `platform/package.json` `engines` is `>=22.19` (`setDefaultCACertificates`), with
  the lockfile's root entry and `platform/deploy/checklist.md`'s floor. The sync agent's
  failure names its status alone; its stderr is in the job's log as it comes.
- Box tests ("the egress proxy's CA across a resume"): a long-lived Claude Code CLI held at
  its tool's call to the run's MCP door across the renewal, then making it (`FakeCli.late`)
  and printing its result (`FakeCli.lateLines`). Across another node's CA it is stopped at
  that result and resumed, and its call is taken; hooked, the run ends by `trust_moved` and
  the CLI never starts again; across the same bundle, or back on it at a second renewal, it
  is left alone. A Claude Code, codex, gemini or pi CLI that answers across the CA exits
  untouched, its run completing; a codex, gemini or pi CLI that goes on to a tool is stopped
  at the line after its tool call and resumed; Claude Code's text before its tool call is
  no stop. No CLI starts between `renewing` and `renewed`. The run's job's posts reload
  across a CA of another name and across one of the same name.

## Problems, under the fix that removes each

- A CLI restarts when the trust it started under is gone; the existing resume rule does the
  rest.
  - `runner.ts` `runCommand`: a live CLI kept the old node's CA for the rest of its run, its
    MCP and connector calls failing verification silently.
- A CLI is stopped only between a tool's end and its next model call.
  - At `renewed`, a CLI only exiting was stopped and resumed for a turn nobody asked for, or
    its hooked run failed by `trust_moved` (review 6222473439). Stopped instead at its next
    event of a kind other than an answer, a finished pi run was stopped at its `agent_end`
    (review 6222837512). At its next tool call, a finished Claude Code run would have been
    stopped at its answer, an assistant line its record reads as a tool call.
- A stale CLI back on the bundle it started under is stale no more.
  - `stale` was only ever set, never cleared at a later renewal (review 6222837512).
- No CLI starts across a pause.
  - `trusted` was read before the CLI's spawn, the CLI reading the bundle later: a pause
    between left its digest of the old bundle while it read the new one (review 6222837512).
- Every call of the run's job to the doors goes by its own send.
  - `core/decide.ts:85` `hookTools(..., send: Send = fetch)`: an optional binding three of its
    four callers took, among them `core/checks.ts:40`'s start check inside the job.
- One reader of the bundle.
  - `send.ts` `reloadTrust` parsed the bundle inline; the digest would have been a second.
- The test's run environment is the one the lease makes.
  - `runner.test.ts` `config()` claimed `runEnv`'s environment but copied
    `inherit: ["PATH", "LANG"]`, dropping `NODE_EXTRA_CA_CERTS`: a CLI in the box tests could
    not trust the doors' CA at all. It takes `runEnv`'s `inherit` (`RUN_BASICS`).
- The same-name case exercises the issuer lookup by name.
  - `test/harness.ts` `authority`: OpenSSL 3 gives the door's certificate an authority key id
    by default, so a CA of the same name was refused by key before any signature check, and
    failed as one of another name does (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). The door's
    certificate carries none, so a CA of the same name is tried and refused by its signature
    (`CERT_SIGNATURE_FAILURE`): without that code in `UNTRUSTED`, the job never reloads.
- Text that overstated: `send.ts`'s `sendWith` docstring and `runner-trust.md`'s Built (the
  decide check "made again as the job resumes its CLI").
- Doubled log: `runner.ts` `syncAgent` threw the agent's stderr, already in the job's log.
- A declared floor below the code: `platform/package.json` `engines` admitted 22.18.

## Left

- A proxy restart with no resume changes the CA under every process with no `renewed` to
  compare at; the runner's own sends reload on a verify failure, a CLI does not. E2B's
  `envd` writes the bundle only at a start or resume, so no process can trust that CA until
  the next resume anyway: E2B's to fix (Owed, below).
- Where a stream shows no tool's end, the stop can cut a tool partway, its side effect
  unknown to the resumed session: pi's tool that streams partial results (its `bash`) prints
  `tool_execution_update` before its end (pi-mono `packages/agent/src/types.ts`, read
  2026-12-07), and a step of several tools at once is stopped at the first one's result. No
  record names a tool's end; kept, for a CLI that would otherwise lose its doors for the rest
  of the run.
- `harness.ts` `startDoc`'s default `config.inherit` (`PATH`, `LANG`) is a minimal fixture,
  never claimed as the lease's; tests that need the lease's environment use `config()`.

## Owed

- [ ] live: the founder decides whether to send E2B this one-line request (outward-facing,
  not sent): "Please keep a sandbox's egress-proxy CA the same across its pauses and resumes
  (one per team or per sandbox, not per node), so a process in it never meets a CA it did not
  start under."
- [ ] `untangle/runner-reason-receipt`: carry the runner's fixed `trust_moved` reason into
  the run's receipt error, so `run_status` and the canary's failed line (`deploy/canary.ts`
  `failedLine`) show it, not `ended failed (exit)` alone (review 6222837512).
