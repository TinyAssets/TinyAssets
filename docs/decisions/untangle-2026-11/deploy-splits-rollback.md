# untangle/deploy-splits-rollback as built (2026-12-13)

`untangle/deploy-splits-rollback` takes the line `deploy-splits.md` owes (and `deploy-stages.md`
"The series" item 3 first named): a split's failed health read or smoke takes the run back, in
reverse deploy order, by mode `rollback`'s rules, in the same apply job, with review 6319728856's
test-world `timeframe` first. The research came first (Fact 14).

## Research, in short

- **The plan already names the rollback.** Before any deploy the rollout step says each Worker's
  version before and whether a rollback takes it back there or stops at it (`rolledLine`, held in
  the apply job like every line), all known at plan time. What it did not say is that a failed
  gate runs that rollback. The rollback's decision, reads and actions were one step,
  `rollbackAsk`, which nothing else could call.
- **Market leaders take back on their own.** Argo Rollouts' failed analysis "causes the Rollout to
  abort, setting the canary weight back to zero", and a metric whose provider errors
  `consecutiveErrorLimit` times (default 4) counts as `Error`, which aborts too
  (argo-rollouts.readthedocs.io, features/analysis, read 2026-12-13); Spinnaker's canary below the
  marginal threshold "fails immediately" (spinnaker.io best practices, read 2026-12-13); AWS
  CodeDeploy rolls back "when a deployment fails or when a monitoring threshold you specify is
  met", redeploying "the last known good revision as a new deployment" (CodeDeploy user guide,
  read 2026-12-13). Cloudflare has no automatic rollback: monitor, then "Roll back to a previously
  stable version", each a new deployment at 100% (gradual-deployments and rollbacks pages, read
  2026-12-13). Each still reports the deployment failed.
- **The test world counted every logged version in every window.** `counted` read `timeframe`
  only for its length, so two tests worked around it (review 6319728856).

## Decisions

1. **The test world's time.** `Deployed` records the clock at each deployment (a held account's
   first, from always); a `logged` version counts in a query's `[from, to)` only while a
   deployment listed it then, 0% too (Workers Logs record the requests that carry a version
   override, gradual-deployments page "Version overrides", read 2026-12-13; review 6322511114),
   and a `kept` one only while it served (`since`, `until`).
   The two-run smoke test deletes nothing, and the any-version test deploys with `--yes` through
   the splits while `older-doors` sits in the hour.
2. **One rollback, two callers.** `rollbackOf` is mode `rollback`'s whole decision before any
   change (the record read and held to Cloudflare, each Worker's way back, callers first, the
   forward-only stop, the unknown-code stop), and `rollBack` its action (each a deployment, read
   back). Mode `rollback` says `rollbackOf`'s lines and applies, then its row's after-step runs
   the platform canary; a deploy's failed gate (`takenBack`) calls the same two over the run's
   own record, `deploy:rollout:<run id>`, then the same row's after-step itself
   (`MODES.rollback.report.after`), so the two cannot drift: `--mode rollback --record <this
   run>`, at once. (As first built it ran no canary; review 6322511114 found the gap: the kit
   runs the canary after every rollback.) The record, not the run's in-memory read, because a re-run
   attempt keeps its first attempt's record while its own read sees that attempt's versions.
3. **The gates trigger it, at every share below 100.** A throw of `smoke` or `healthy`, a read that
   fails included (Argo's `Error` aborts too, and real traffic is on an unread version), takes the
   run back. A 0% smoke is a gate too: a trigger at splits alone would be a special case, and the
   rules already take a 0% split back whatever it carries. A deployment Cloudflare refused or read
   back otherwise is no verdict on the version and still stops for `--mode rollback`: a rollback
   through the API that just failed would mostly fail too.
4. **The plan says it before any change.** Each Worker's staged line ends "a failed smoke / health
   read takes the run back in this job, in the reverse of the deploy order, as each Worker's
   rollout line says, then stops it". With the rollout lines said before it, every change the
   rollback makes is named by approved lines, so the apply job's hold stands as it is: no branch,
   no second path.
5. **It stops red, saying everything.** A stopped run reports only its message (`main`), so the
   message is the gate's failure, then "the run took itself back by the rollout record ...:",
   each line of the rollback, and the canary's answer ("then the platform canary passed" or its
   failure, "and stops"). A rollback that itself stops is named beside the failure, with no
   canary, as mode `rollback` runs none after a stop; a
   deployment refused midway names the Workers taken back and those left where they stand, and
   `--mode rollback --record <id>` to take the rest back (mode `rollback` gains this too). A
   half-rolled deploy is never reported as the gate's stop alone (Fact 8).
6. **The apply job's timeout stays 50.** A rollback adds to the stages already run (the doors
   come last, so a pass failed at the doors' 50% smoke had one deployment left, and the rollback
   makes up to six): `rollbackOf`'s reads, then a deployment and read-back per Worker taken
   back, about 4 s each typical, up to 65 s (`READ_BACK`), under half a minute for six typical
   and about 6.5 minutes at most; then the canary a passing run ends with too (3 minutes in run
   49069307961, `deploy-splits.md` decision 5; spawned inside the apply job with no timeout of
   its own, `canaryExit`, so the job's 50 minutes bound it). 50 holds because it is set from the
   typical run of about 20 minutes, not from every bound; the arithmetic beside the timeout says
   so (review 6322594831).

## Behaviour changed on purpose

- A failed smoke (at 0%, 10% or 50%) or health read no longer leaves the run split: the run takes
  itself back by its record, runs the platform canary and stops; its message names each Worker's
  way back and the canary's answer.
- Mode `rollback` stopped midway names who it took back and who is left.

## Left, each with its reason

- **A stop of a Cloudflare read or deployment stays manual** (decision 3).

## Owed

None: every item of the owed line is built and tested here. The live checks of the splits stay
owed in `deploy-splits.md` (the host-actions row, then the first measured deploy), and a live
failed gate is not something to stage: the tests' world proves the path.
