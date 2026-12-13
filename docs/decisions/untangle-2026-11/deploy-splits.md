# untangle/deploy-splits as built (2026-12-13)

`untangle/deploy-splits` takes A2b-3 of the deploy-safety work, as `deploy-stages.md` owes it
in "The series" item 3 and its Owed line, `tasks.md` Step 5 item 15b, and the `gradual` row of
`docs/commitments.md` (founder call 15: "a percentage, the canary the promote gate, and a
rollback mode but across a Durable Object migration"). The 0% path was `untangle/deploy-zero`'s
(`deploy-zero.md`); the rollback mode and its forward-only stop were `untangle/deploy-rollout`'s.
The research came first (Fact 14).

## Research, in short

- Cloudflare's gradual deployments (`gradual-deployments/index.mdx`, production branch, read
  2026-12-13): two versions at most, a Durable Object runs one version, assigned by the shares,
  so listing the new version first keeps an object on it as its share rises; no health gate of
  Cloudflare's own ("monitor error rates ... then roll back"). Version overrides reach `fetch`
  only, never RPC (`version-overrides.mdx`), so only the doors are smoked, at every share.
- Workers Logs hold one invocation log per invocation, each with `$workers.scriptVersion.id` and
  `$workers.outcome` (Workers Logs page, "Invocation logs"); every Worker logs every invocation
  (`ci/kit/config.ts`, no sampling rate). `telemetry.query` counts them by version and outcome in
  one call (`view: "calculations"`, `groupBys`), and costs nothing per query (the pricing page).
- The schema's token groups for `telemetry.query` are now five (`cloudflare/api-schemas`, read
  2026-12-13); Workers Observability Read is the least. The kit said "Workers Observability
  Write, the one group" (`untangle/stage-logs`, read 2026-11-23): corrected here, in the
  checklist and in `vendor-limit-reset.md`'s read. `stage-logs.md`'s owed line to add Write is
  struck, pointing to the host-actions row (decision 6), and its logs dispatch owed anew.
- The GraphQL field `deploy-stages.md` planned to read (`workersInvocationsAdaptive`) still names
  no version dimension in the docs, and would take a second founder scope, Account Analytics
  Read. Workers Logs name the version, under the scope mode `logs` already owes.
- Market leaders (Argo Rollouts' analysis, Flagger's `request-success-rate`, AWS CodeDeploy's
  `Canary10Percent5Minutes`, Cloudflare's own Health Mediated Deployments; URLs and dates in the
  research) each step a weight, hold it, check an error or success rate, and abort on a failed
  check. Comparing against the version before over the same window cancels noise both see.

## Decisions

1. **The shares are data**: `platform.json` `stages.shares` `[0, 10, 50, 100]`, with `hold_s`
   60 (Flagger's default interval), `floor` 100 invocations and `margin_pct` 5. `stagesOf`
   refuses any other shape, naming it.
2. **At a split** each Worker is deployed (new first), read back, the doors smoked once they
   hold routes (the canary the promote gate, at every share below 100), then held `hold_s`
   from after the smoke, so the read counts none of the smoke's own requests, then its
   invocations over the hold counted from Workers Logs by version and outcome
   (`health.ts`). Errors are `exception`, `exceededCpu`, `exceededMemory`, `scriptNotFound`
   and `unknown`; `ok`, `canceled` and `responseStreamDisconnected` are fine (the Tail Workers
   page; the dashboard counts a client disconnect a success); any other outcome is an answer
   out of shape and stops the run. Once the new version answered `floor` invocations, an error
   rate more than `margin_pct` points above its version before's stops the run there, naming
   `--mode rollback --record <run>`, as a failed smoke does. Under the floor its errors decide
   nothing and the line says so: the smoke decided for the doors, the read-back alone for a
   bound Worker. A read that fails, refused included, stops the run: never a pass (Fact 8).
   (Corrected by `untangle/deploy-splits-rollback`, `deploy-splits-rollback.md`: a failed
   read or smoke now takes the run back in the same apply job, then stops it.)
   So does a read counting invocations of any version but the two a split serves, an answer
   out of shape: a version id Workers Logs name otherwise than `versions upload` did would
   leave the new version's count empty, read as under the floor (review 6319573124).
   The margin is whole points and the compare is in whole numbers (`health.ts` `above`):
   in floats 2 of 100 before and 7 of 100 new, exactly 5 points, read as more and stopped
   (review 6319755727). A count that is not a safe whole number (for example a fractional
   sample interval) is an answer out of shape and stops the read, with the rollback named
   at a split, no Worker deployed at decision 3's read; a sampled count summing to a whole
   number is read like any other. A version before with no invocations reads as 0 of 1
   (reviews 6319906466, 6320052290).
3. **Before any Worker is deployed the plan proves the read** (`taken`; in the apply job
   after its earlier changes: on routes the route and host records, then the WorkOS redirect
   URI, the edge rules, storage and the rollout record; no secret is set before it, each
   going up with its Worker's version): the doors' invocations of any
   version over the last hour. Not of the version they serve: before the cutover their only
   invocations are their cron's (every 10 minutes), so a version deployed minutes before had
   none, and a quick roll-forward would have stopped on a false message (review 6319165316).
   Skipping the splits while the serving version is younger than the hour was the other way;
   it drops the splits on exactly the roll-forward that follows a bad deploy, and proves less,
   so the read proves what it must: that the query reads and the logs flow. None counted stops
   the run, since the splits' read would read nothing. A token without the scope makes
   the plan say no Worker takes the splits this run, and every Worker goes from 0% to 100% as
   before. This departs from `deploy-stages.md` item 3 ("stops the run"): AGENTS.md Fact 4 keeps
   a host-only act to a row that blocks nothing, and stopping every deploy until the founder
   edits a token would block on it. It is no silent pass: the plan says which shares the run
   takes and why before any Worker is deployed, and the apply job holds that line. The same
   skip, saying why, holds while the doors serve no version yet.
4. **One query shape for both reads**: the count filters by Worker and log type alone, each
   an `in` of one value (the schema's filter leaf: "in, not_in (comma-separated values)",
   https://raw.githubusercontent.com/cloudflare/api-schemas/main/openapi.json, read
   2026-12-13), never by version; the versions are read from the groups. The first build
   filtered a split's read by its two versions comma-joined, a value the plan's read never
   sent, so a misread of it would have counted every split as none, "under the floor", an
   empty read taken as a pass (review 6319165316). Now the plan's read sends the split's query
   and proves it reads invocations, so a split's zero is Cloudflare's count, not the filter's,
   and stays "under the floor": a quiet Worker before the cutover answers none in a minute.
5. **The apply job's timeout rises from 30 to 50 minutes**, the arithmetic beside it in
   `platform-deploy.yml`: an apply took 3 to 5 minutes (runs 49011546908 to 49069307961; in
   49069307961 the kit's deploys of six Workers through 0% and 100% with the doors' soak and
   smoke took 96 s, the canary after them 3 min). The splits add, for six Workers: holds
   6 x 2 x 60 s = 12 min; two more `versions deploy` calls each with their read-backs,
   12 x about 4 s; the doors' soak and smoke at 10% and 50%, 2 x (30 s + a few); 13 count
   reads of about a second. About 20 minutes typical, past 30 with little room. Every bound
   passes 50. A read-back (`READ_BACK`) is up to 65 s. A smoke is 11 requests, each up to
   `canary.ts` `REQUEST_MS` (30 s): the side 1 (`sideOf`), the challenge 2, the app 2, the
   client document 1, the egress host 1 and the sign-in 4 (the issuer's discovery, its JWKS,
   the doors' `/authorize`, WorkOS's authorize). That is 330 s, held `soak_s` first and run
   again once (`smoke_retries`), so 12 minutes a share. The splits: 12 + 13 (12 read-backs) +
   24 (two shares) = 49 minutes. The stages before them: 6.5 (six uploads' rereads,
   `uploaded`) + 13 (12 read-backs at 0% and 100%) + 12 (the doors' 0%) = 31.5 minutes. About
   80 minutes with the rest of the apply. So 50 is set from the typical run, with room for a
   slow one, under the canary keys' hour (`PROBE_KEY_S`, held by `canary.test.ts`); the first
   live run measures it (Owed).
6. **The founder's scope is a host-actions row** (`docs/host-actions.md`, "Workers Logs read on
   the deploy token"), which blocks nothing (Fact 4) and replaces `stage-logs.md`'s owed
   instruction to add Write for the same act; deleted when this log's live check closes.
7. **The kit's telemetry call answers a refusal as data** (`Cloudflare.telemetry`), so mode
   `logs` still throws it and the plan's read can skip on it; each names the scope.
8. **A rollback from a split** is mode `rollback` as it stands: real requests reached the new
   version and objects Cloudflare assigned it may have migrated, so only a stop at 0% is taken
   back whatever it carries (`rollbackAsk`, unchanged; the new test proves the migrating owner
   stops it). `checklist.md` says so. (Since `untangle/deploy-splits-rollback`, these rules
   are `rollbackOf`'s, which mode `rollback` and a failed gate's rollback both call.)

## Left, each with its reason

- **Both versions of one Worker serve together for a hold**, so an old entry can call a new
  Durable Object. A method removed or changed under the old entry breaks it; the gate sees the
  new object's exceptions on the new version. Expand, then contract, is the rule, and review
  catches a missed one, as for the forward mark.
- **The comparison counts per version, not per route**: a fault on a rare route under 5 points
  passes the gate; the smoke covers the doors' routes, and the floor keeps a quiet Worker's few
  invocations from deciding.

## Owed

- [x] `untangle/deploy-splits-rollback`: a split's failed health read or smoke takes the run
  back, in reverse deploy order, by `rollbackAsk`'s rules, in the same apply job. Its own
  change: the apply job holds every line to the plan, and a rollback's lines name versions only
  the failure shows, so the plan must learn to say a rollback it may take. Until then each stop
  names `--mode rollback --record <run>`. Its first item, from review 6319728856: the test
  world's `counted` ignores the query's `timeframe`, so each `logged` entry gets a time and only
  those in `[from, to)` count, and the any-version pre-check test runs with `--yes` through the
  splits while `older-doors` sits in the hour. Done in `untangle/deploy-splits-rollback`
  (`deploy-splits-rollback.md`), at 0% too.
- [ ] live: once the host-actions row "Workers Logs read on the deploy token" is done, the
  next deploy's plan says "Workers Logs hold invocations of tinyassets-doors over the last
  hour", each held Worker's line names 10% and 50%, and its summary shows each split's counts,
  read back; then the row is deleted. Until then each plan says "no Worker takes the split
  stages (10%, 50%) this run".
- [ ] live: that first deploy through the splits is measured: its apply job's minutes against
  decision 5's 20 typical, and the timeout set from what it took.
