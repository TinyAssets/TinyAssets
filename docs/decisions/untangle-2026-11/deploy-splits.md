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
  checklist and in `vendor-limit-reset.md`'s read. `stage-logs.md`'s owed line still names
  Write, which still serves; an open owed line is not reworded, and its live check closes it.
- The GraphQL field `deploy-stages.md` planned to read (`workersInvocationsAdaptive`) still names
  no version dimension in the docs, and would take a second founder scope, Account Analytics
  Read. Workers Logs name the version, under the scope mode `logs` already owes.
- Market leaders (Argo Rollouts' analysis, Flagger's `request-success-rate`, AWS CodeDeploy's
  `Canary10Percent5Minutes`, Cloudflare's own Health Mediated Deployments; URLs and dates in the
  research) each step a weight, hold it, check an error or success rate, and abort on a failed
  check. Comparing against the version before over the same window cancels noise both see.

## Decisions

1. **The shares are data**: `platform.json` `stages.shares` `[0, 10, 50, 100]`, with `hold_s`
   60 (Flagger's default interval: six Workers times two splits is 12 minutes, inside the
   apply job's 30 minutes beside the 3 to 5 minutes recent applies took), `floor` 100
   invocations and `margin_pct` 5. `stagesOf` refuses any other shape, naming it.
2. **At a split** each Worker is deployed (new first), read back, held `hold_s`, the doors
   smoked once they hold routes (the canary the promote gate, at every share below 100), then
   its invocations over the hold counted from Workers Logs by version and outcome
   (`health.ts`). Errors are `exception`, `exceededCpu`, `exceededMemory`, `scriptNotFound`
   and `unknown`; `ok`, `canceled` and `responseStreamDisconnected` are fine (the Tail Workers
   page; the dashboard counts a client disconnect a success); any other outcome is an answer
   out of shape and stops the run. Once the new version answered `floor` invocations, an error
   rate more than `margin_pct` points above its version before's stops the run there, naming
   `--mode rollback --record <run>`, as a failed smoke does. Under the floor its errors decide
   nothing and the line says so: the smoke decided for the doors, the read-back alone for a
   bound Worker. A read that fails, refused included, stops the run: never a pass (Fact 8).
3. **Before any change the plan proves the read** (`taken`): the doors' invocations of the
   version they serve over the last hour. None counted stops the run, since their cron runs
   every 10 minutes and the splits' read would read nothing. A token without the scope makes
   the plan say no Worker takes the splits this run, and every Worker goes from 0% to 100% as
   before. This departs from `deploy-stages.md` item 3 ("stops the run"): AGENTS.md Fact 4 keeps
   a host-only act to a row that blocks nothing, and stopping every deploy until the founder
   edits a token would block on it. It is no silent pass: the plan says which shares the run
   takes and why before any change, and the apply job holds that line. The same skip, saying
   why, holds while the doors serve no version yet.
4. **The kit's telemetry call answers a refusal as data** (`Cloudflare.telemetry`), so mode
   `logs` still throws it and the plan's read can skip on it; each names the scope.
5. **A rollback from a split** is mode `rollback` as it stands: real requests reached the new
   version and objects Cloudflare assigned it may have migrated, so only a stop at 0% is taken
   back whatever it carries (`rollbackAsk`, unchanged; the new test proves the migrating owner
   stops it). `checklist.md` says so.

## Left, each with its reason

- **Both versions of one Worker serve together for a hold**, so an old entry can call a new
  Durable Object. A method removed or changed under the old entry breaks it; the gate sees the
  new object's exceptions on the new version. Expand, then contract, is the rule, and review
  catches a missed one, as for the forward mark.
- **The comparison counts per version, not per route**: a fault on a rare route under 5 points
  passes the gate; the smoke covers the doors' routes, and the floor keeps a quiet Worker's few
  invocations from deciding.

## Owed

- [ ] `untangle/deploy-splits-rollback`: a split's failed health read or smoke takes the run
  back, in reverse deploy order, by `rollbackAsk`'s rules, in the same apply job. Its own
  change: the apply job holds every line to the plan, and a rollback's lines name versions only
  the failure shows, so the plan must learn to say a rollback it may take. Until then each stop
  names `--mode rollback --record <run>`.
- [ ] live: the founder adds Workers Observability Read (Account, Workers Observability, Read)
  to the `CLOUDFLARE_API_TOKEN` token (`checklist.md`, "Before you run it"); then the next
  deploy's plan says "Workers Logs hold invocations of tinyassets-doors's version ...", each
  held Worker's line names 10% and 50%, and its summary shows each split's counts, read back.
  Until then each plan says "no Worker takes the split stages (10%, 50%) this run".
