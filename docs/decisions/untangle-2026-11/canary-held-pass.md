# canary-held-pass as built (2026-12-08)

`untangle/canary-held-pass`, owed by `canary-held-record.md` (#5957): a held pass the canary
owner's agent forges cannot make the full run pass. The research (2026-12-08, read at #5957's
head) found the owner's file was also where the canary decided whether to spend. The agent could
write a pass or a fail with a fresh `at` and hold the day as it liked. It could delete the file,
or restore an older one, and start a full run every ten minutes. And any failure after the run
began skipped the write at the loop's end, which also started a full run every ten minutes, with
no agent at all. The canary's own write could also lose to the agent's: it wrote with the etag
it had read, and a file tool's conflict is a 200 that `called` took as written.

## The rule

- **The record is the canary's own, in KV.** The full run's record is the key
  `deploy:canary:full-run` in the control namespace (`NAMESPACES.CONTROL`), beside the kit's
  other `deploy:` records. The canary reads and writes it through `Platform`'s Cloudflare client,
  with the deploy kit's token, which it already holds to read the control record and mint its
  key. It never reads or writes the canary owner's file. Only the token's holders write it:
  main-only jobs in the `production` environment. No Worker binding writes it. The canary
  owner's agents have no path to it.
- **Every full run that may have begun is recorded.** A throw out of the loop, out of its
  cancel (`run_cancel`) or out of `failedFields` (`readBack` since `canary-full-run.md`, which
  reads every run's receipt) writes `passed: false` before it propagates: with the run as
  `converse` last answered it, the move's answer and the cancel's, or with `run: null` when
  the first `converse` failed.
  The owner launches a run before it answers (`agentSubmit`: `launch`, then `settledWithin`), so a
  first `converse` that answered a 5xx, or whose held request dropped, may have started one. A
  new `client_send_id` cannot make a retry the same run: the owner keys a send by its key's
  client, and each canary mints a new key. The one exception is the doors' 4xx refusal of the
  first `converse` (`Refusal`, its status typed, never read from the message), a 4xx the owner
  answers before its launch, which today is every one the canary can meet: it spent nothing and
  writes nothing. Not every 4xx is answered before a launch (`agentSubmit` launches, then
  `fittedRun` can refuse `result_too_large` and `settledWithin`'s door `owner_suspended`, both
  403), but the canary's turn meets neither. A `Failure` still fails the check, and
  anything else still stops the canary. So a day holds one full run, however it ended, and the
  next canary holds that day. A record written so keeps no receipt and no calls, whatever was read
  before the throw, and prints `its receipt not kept (its canary threw)` and `its calls not kept`,
  with the cancel's answer where it gave one (since `canary-full-run.md`); one with no run prints
  `no run id known: its first converse failed`.
  - Changed by `canary-vendor-wait.md`: a run that waits for its vendor's stated reset is held
    until that reset, within its day, by `--full` too, so the first canary after it runs again.
- **The failure that ended a run stays the one thrown.** When that record's own write fails,
  the original error propagates, the write's failure named beside it, so a bug is never masked
  by the write (Fact 8).
- **The namespace comes with the control record.** `controlOf` answers the namespace beside the
  record, so the full run uses the one the keyed checks read, and no canary owner means no full
  run. `h2-probes.ts` reads its `control`.
- **A read that fails is the check's failure** (`failingAs(13, …)`), and so is the write of a
  run that ended. A record of the wrong shape still fails with 13 and the fixed line, now naming
  the key. A failed record's `run` may be null; a passed one's never is.
- **`putText` checks its own status**, as every other call of the client does (`#ok`), and
  `put` with it. `putOrStop` is gone, and so are the five hand checks of a put's status: the
  route record's three writes in `deploy.ts`, the restore record's (`offsite.ts`) and the
  rotation record's (`operator.ts`). Each stops where it stopped, with the client's
  `writing <key> failed (<status>, <codes>)`. Their own tails ("nothing is changed", "run routes
  again", "nothing is written into R2") are gone with them: every other refused call in the same
  steps already stopped with the client's line alone.

## Why KV, and what was rejected

KV is where the kit keeps its own records, written by the kit's token alone. It needs no Worker
change, no new op, door, secret or `forward` entry, and no split: one PR. It costs one KV read a
canary run and a write a full run, inside the included KV. And it holds the schedule (the
record's `at`) where the agent cannot reach it, which is what bounds the spend.

- An op storing the record in the owner's object: an op, a door, a migration and a split, every
  read an operator ask kept a year, for the same trust.
- The record signed under the operator ring, in the owner's file: a restored genuine pass still
  holds, deleting the file still spends, and the ring's `retire` would void the record.
- A GitHub Actions variable: a new secret or a new grant on the founder's token.
- An Actions artifact or cache: steps in two workflows, a zip reader or a dependency, and
  filters that are easy to get wrong.
- A workspace path the sandbox cannot write: none exists, and the files layer refuses no write
  by kind (`sync-ignore.ts`, "never a wall").
- An operator read of the held run: six parts and a split, and the agent still owns `at`, so it
  still picks when the full run is due, and deleting the file still spends.

## Left, and why

- **The old file stays in the canary owner's workspace, unread.** Code that removes it once
  would be a special case for one migration, and it is a test account's file.
- **KV can serve a copy up to about 60 s old** (`deploy.ts` `KV_READ_BACK`). A clock canary
  within a minute of the kit's `--full` can print the record before it once, or, where that
  stale copy is past its day, start one extra full run, at most one a deploy. That record is
  genuine, and it is one run: no read-back loop is added.
- The first canary after this merges finds no record, and runs one full run. A revert reads the
  owner's file again, whose last record is over a day old: one full run follows.

## Carried from #5957's review

- **The operator's silence has a type.** `askOperator` throws `Unanswered` at `WAIT_MS`, its
  message unchanged for the modes. In `canary.ts` one helper, `noResult`, reads an ask's
  failure as the doors' refusal by its code, as none for a `Failure` (an unreachable door) or
  `Unanswered`, or rethrows it (Fact 8). The move's catch and `probeState`'s use it, so a bug or
  a failed Cloudflare call stops the canary loudly, and its run is recorded. The mint's silence
  prints the owner's id by its tail, as the mint's own line does, never whole.
- **An engine prints through the contract's `SOURCE_ID`** (`engine`): `pi.2` and `4o-cli` print
  whole. `code` takes no hyphen again, as before #5957: its one hyphenated value was the engine.
- **The test's fake keys a run's starter by its run id**: each new `client_send_id` launches a
  run, and `run_status` answers only the key that started that run id. A later canary's run
  reads its receipt with its own key. The fake counts its launches, which a 4xx refusal makes
  none of.
- **A connection's yes or no prints through `flag`** (#5960's review 6237218572):
  `scope_matches` and `pays` are `boolean | null` (`ProbedConnection`), as `tried_now` is, so a
  letter-first slug in either prints `?`, never as a code.

## The tests that fail first

`deploy/guards/canary.test.ts`, each failing on main (#5957's `canary.ts`):

- "never passes the full run on a pass the canary owner writes to its own file, which it never
  reads".
- "runs one full run a day, whatever the canary owner's agent does to its files": the second
  canary, ten minutes on and the file deleted, holds the day.
- "records a full run that began however it ended, so the next canary holds its day".
- From #5961's review: "records a full run whose first converse failed after the owner launched
  it, so the next canary holds its day …"; "stops on the failure that ended a run whose record
  went unwritten, naming the write beside it". And a pin, "records nothing for a first converse
  the doors refused with a 4xx, which started no run".
- "prints an engine by the contract's source id, a dot and a leading digit too, fresh and held".
- "prints a move the doors never answer as unanswered, and stops on any other failure of its
  ask, the run recorded".
- "fails as unchecked (exit 7) …", which now holds the line to the owner's tail.
- "names why a full run was never placed …": a third connection whose `scope_matches` and
  `pays` are slugs prints `?` for both.
- #5957's held-record tests read the KV value, as does every full-run test.
