# network-answer as built (2026-11-22)

Owed by #5750 (`start-answer.md`): the owner's network re-apply (`launch.ts` `reapply`, an
egress policy write reaching a live lease's sandbox) read the sandbox Worker's answer
unchecked. An answer out of `NetworkApplied`'s shape fell to `networkAnswered`'s `failed`
branch, so it was tried again, but no cause was logged, and a refusal was logged as "did not
reach the sandbox".

## Research (before the build)

1. **What a re-apply does** (`sandbox/src/control.ts` `network`). On the Worker's serial chain
   it reads the lease's sandbox from E2B and replaces its network whole, the live egress token
   and the launched jobs' vendor hosts kept, never with an older network (`newer`). It answers
   `applied`, `at_resume` (paused: kept on the row, applied as it resumes) or `lost` (no sandbox
   of that lease). Its only faults are plain errors (its request check, an E2B error); the
   only refusal it can cross is the runtime's `object_overloaded`, thrown before the call runs.
   It launches nothing.
2. **What the egress design says a failure means** (E2, `untangle-2026-11-remaining-build.md`
   §M item 2; `egress.ts` header; `files.ts` `networkAnswered`). A failure, `lost` or no
   answer clears the send (`network_pending`); the lane sees the lease behind the current generation and sends it again past
   `NETWORK_RETRY_S`. Meanwhile egress is fail-closed: a call carrying the old generation is
   refused `egress_policy_stale`, one carrying the new one `egress_network_stale`, since only
   E2B's transform sets that header. No answer within `LANE_CALL_MS` records nothing, as the
   send may still land.
   Corrected by untangle/egress-held (`egress-held.md`): the fail-closed refusals also fall on
   a call on a connection opened before the re-apply, since E2B keeps a connection's transform
   as it opened; the sandbox's sender sends that call once more on a fresh connection.
3. **Retried, or the sandbox stopped?** A start's lost answer stops its job because the job may
   be running unwatched (`startOutcome`). A re-apply has no job: whatever a lost one did, the
   sandbox holds either the old network or the new one, and sending the same plan again is
   safe (a whole replace, never a rollback). The gateway refuses the lease's calls until one
   lands. So a lost re-apply is retried, and nothing is stopped: the rule the code already had.
   What a failure changes is only the log.
4. **The classifier to share.** `startOutcome`'s reading of a call (a returned answer against
   the contract, a refusal the contract reads, one it does not, a plain throw) is not about
   starts; what each means is. A copy for the network would be two tests of one shape.

## As built

1. **One reading of a sandbox call** (`owner/src/sandbox.ts` `sandboxAnswer`): `answered`,
   `refused`, `malformed` with its cause (a refusal's code, or the contract's own fields and
   only the names of the answer's keys, a value as it came only in a contract code's shape,
   else its type: a Worker bug's field may hold hosts or a token) or `unanswered` (a plain
   throw). `startOutcome` is now its start reader (same outcomes, same log lines), and
   `networkOutcome` its re-apply reader.
2. **The re-apply reads it** (`launch.ts` `reapply`): `applied` and `at_resume` as answered;
   `lost`, a refusal, an answer out of shape and no answer all `failed`, each but `lost` (no
   sandbox of that lease) logged as itself; late still records nothing.
3. **The answer's states are the contract's** (`contract/src/sandbox.ts` `NETWORK_STATES`,
   which `NetworkApplied` is typed from), as `START_CODES` is for a start: the owner reads the
   list, never a copy of it.

## Found and left (review)

- While re-applies keep failing, the sandbox keeps its old network: E2B's `allowOut` still
  reaches a host the owner's new policy dropped. Only the egress door fails closed (an
  API-key run's model calls); a signed-in run's CLI, git and every tool's direct call never
  cross it. The lane retries every `NETWORK_RETRY_S` with no bound but the lease's life, which
  each runner batch renews (`LEASE_TTL_S`), and the policy write answers `ok` with nothing
  telling the owner the narrowing is not in force. A failure that repeats (a terminal refusal,
  another version's answer, E2B refusing the plan) leaves it so for the run's whole life: a
  Fact 8 gap E2 left and this change does not move. Its fix needs a bound with a reason
  (Fact 15) and an owner-facing fact, a design this change does not settle (Fact 14).

## Owed

- [x] A narrowed egress policy not yet in force on a live sandbox: research first what bounds
  it and how the owner is told (the lease's `network_generation` behind, the write's answer or
  status naming it; past a bound with a recorded reason, the lease's runs stopped), then build
  it (`untangle/network-narrow-bound`).
