# The dark deploy: what it changes

The kit is `platform/deploy/deploy.ts`. It runs from the manual workflow **Platform deploy
(manual, founder-approved)** (`.github/workflows/platform-deploy.yml`), on `main` only, in
three jobs:

1. **`plan`** prints what the run would change to the job summary, under the run's id, and
   keeps the same plan as the run's artifact `deploy-plan`. It holds only the Cloudflare
   token and the repo's variables, and changes nothing.
2. **`pair`** (modes `dark` and `routes`) checks the pinned E2B template with the runner this
   commit ships, unless E2B already holds their pair's tag (`deploy.ts --mode pair`: three
   throwaway sandboxes, up to about 50 minutes, the E2B key alone).
3. **`apply`** runs the mode with `--yes`, in the main-only `production` environment, held
   to that plan: before any change it makes the plan job's plan again from the live state,
   and stops, naming each difference, if anything changed between the jobs (the dispatch,
   a repository variable, or the account's state). It applies only its own run's plan. Then
   each line its own steps say, as each says it and before its change, must be that plan's
   line, or one the plan job left to it ("checked by the apply job before any change")
   with its answer in place of those words; any other line stops it there.

Starting a run with a mode other than `plan` is the approval. Do not add a required reviewer
to `production`: the uptime canary, the DR drill, deploy-prod and the host installs run there
on their own, and a reviewer would hold every one of them for a click.

**The go-ahead deploy** is the first `dark` run. It turns on the platform's storage, secrets,
Workers and control record (every gate closed), and nothing public: it moves no route,
so `tinyassets.io` keeps serving the old stack. The doors go live only with mode `routes`,
at the cutover.

## Before you run it

The setup is done but for the token's one scope below: Workers Paid, the `production`
environment limited to `main` with no required reviewer, its secrets (made by
`scripts/platform_setup.py`, every value set only where it is absent), the repository
variables, and both migration locks pinned. Later runs need only what follows.

**The Cloudflare token: one scope is owed, for the split stages' health read (step 4) and
mode `logs` (below).** Its
scopes are the one list in its entry below (`CLOUDFLARE_API_TOKEN`).
- **What the token holds.** `emergency-dns.yml` writes DNS records with it. The stage's first
  `routes` (run 45059834265, 2026-11-22) read and wrote the zone's DNS records with it. You
  added Zone WAF Edit on `tinyassets.io` on 2026-11-23.
- **How to check without reading the token.**
  - In the Cloudflare dashboard, My Profile → API Tokens lists each token's permissions and
    never shows its value.
  - The `routes` plan job's DNS listing proves the read: without it, the plan job stops with
    nothing changed.

Before the cutover only, not for `dark`: the AuthKit GitHub sign-in app (absent from the
login page today; Google is live), or a decision to drop GitHub sign-in; and the optional
Slack app (`INBOUND_SLACK_SIGNING_SECRET`). Mode `routes` enables E2B's lifecycle webhook
itself, after the routes.

What the kit reads, all from the store, never a host:

- `production` secrets: every secret a Worker's config requires (`secrets.required` in its
  `wrangler.jsonc`), the shared apps' signing secrets (`platform/doors/shared-apps.json`),
  the canary clock's three (`platform/contract/canary.json`: `PLATFORM_CANARY_TOKEN` and
  the pager's `PUSHOVER_USER_KEY` and `PUSHOVER_APP_TOKEN`, each set on the doors only when
  given); the platform canary and H2's probes mint their own keys (`deploy/probe-keys.ts`),
  and the apply job's own
  `GITHUB_TOKEN` (`actions: read`) is what the canary reads the off-account copy's nights
  with. The workflow's guard holds its apply job to that list. To replace a Pushover key,
  `gh secret set <name> --env production`, then dispatch `dark` with `rotate` naming it.
- The `production` secret `CLOUDFLARE_API_TOKEN`, one token with these scopes, each for the
  calls that need it (`deploy/cloudflare.ts`, and wrangler's from `deploy.ts`); the platform
  canary's calls (`canary.ts`, `probe-keys.ts`) are among them:
  - Account, Workers Scripts, Edit: the Workers, their secrets, versions and deployments
    (wrangler's `deploy`, `versions upload` and `versions deploy`; a rollback's deployment),
    and the egress custom domain (`wrangler triggers deploy` attaches it, `handback` detaches).
  - Account, Workers KV Storage, Edit: the namespaces, made if absent, and the records in them
    (the control record, rollout records, the probes' keys).
  - Account, Workers R2 Storage, Edit: the buckets, made if absent, their lock rules, and the
    operator's answers (modes `owner` and `rotation`, `operator.ts`).
  - Account, Queues, Edit: the queues, made if absent, the consumers wrangler's deploy adds,
    and the operator's messages.
  - Account, Workers Observability, Read (the API's Workers Observability Read, the least of
    the five groups Cloudflare's API schema lists for `telemetry/query`): mode `logs`' query,
    and the split stages' health read (step 4). Without it `logs` stops naming it, and a
    deploy skips the splits, its plan saying so, and goes from 0% to 100% as before.
  - Zone `tinyassets.io`, Zone, Read: finding the zone and its account (`/zones?name=`), the
    first call of every mode.
  - Zone `tinyassets.io`, Workers Routes, Edit: the zone's routes, which `routes` and
    `handback` change.
  - Zone `tinyassets.io`, DNS, Edit: `routes` lists the egress host's records (DNS Read would
    do) and makes a stage host's; `handback` deletes it and any record the custom domain left.
    Without it, `routes` on a stage host stops with only the route record written (add the
    record yourself, under mode `routes` below), and `handback` puts every route back, then
    fails loudly on the delete, naming the record: add the scope and run `handback` again.
  - Zone `tinyassets.io`, Zone WAF, Edit: the edge kill's two custom rules (`dark`, `routes`,
    `edge`); without it the plan job's listing stops every deploy with nothing changed.

  The account is the doors' zone's, read from the zone (`Cloudflare.zone`), so no account id
  is stored. To replace the token, make one with these scopes and
  `gh secret set CLOUDFLARE_API_TOKEN --env production`; each run reads it.
- The repository variables `OWNER_ISSUER` and `WORKOS_CLIENT_ID`.

More on two of them:

- **The migration locks.** The kit refuses to run unless each lock
  (`platform/owner/migrations.json`, and the sandbox Worker's
  `platform/sandbox/migrations/<class>.json`) marks the first deploy and pins every migration
  the code ships, in order, and its `born` is the schema they end at. Every lock marks its
  first deploy, so **the pull request that adds a migration pins it** (`node ci/kit/locks.ts
  pin owner HEAD` in `platform/`, naming the Worker, which also writes `born`, the schema a
  new object is born from); its Worker's migrations guard fails the PR until it does, so
  `main` is always pinned and a deploy pins nothing. From its merge a migration is frozen: a
  change to it is a new migration, even if no deploy has run it. A new Worker's lock marks its
  first deploy by the same command, on a branch from `main` with the commit it deploys, merged
  before that deploy: the workflow runs only from `main`, and the kit reads the lock there.
- **The sandbox's template is built** (`E2B_TEMPLATE` in `platform/sandbox/wrangler.jsonc`).
  The kit checks E2B has a ready build, and the `pair` job checks the pair.

## What mode `dark` changes

Each step reads before it writes. A failed listing or read stops the kit with its error.
It never counts as "absent".

1. **Checks, before any change.** The issuer's discovery must name `OWNER_ISSUER` exactly
   and an https JWKS, the key set the doors check the sign-in's token against. The E2B
   template must be ready. Then the callback is listed at WorkOS, and registered if missing
   (step 6, still before any Cloudflare change), and only then the early sign-in check:
   the WorkOS authorize URL the doors build (User Management's, for `WORKOS_CLIENT_ID` and
   the callback, with a throwaway challenge; not the doors' own `/authorize`) must answer a
   302 to AuthKit's sign-in on `OWNER_ISSUER`'s host. A `client-id-invalid` or
   `redirect-uri-invalid` page stops the kit, naming it. Mode `plan` cannot list the
   callback, so there a `redirect-uri-invalid` answer is left to the apply job, which
   registers the callback and answers that line; every other refusal still stops. Any miss stops the kit. The access token's exact `iss` and its
   `auth_time` only a real sign-in shows: the stage's first sign-in settles them (d3 §H).
   If its `502` names the issuer, it quotes the `iss` the token carries. Only a WorkOS
   value (`https://api.workos.com/...` or `OWNER_ISSUER`) becomes `token_issuer` in
   `upstreamFrom` (`deploy.ts`, one line), a change of its own.
2. **Storage, created only when its listing answered and lacks it:** the KV namespaces
   `platform/deploy/platform.json` titles, one for each binding the configs make, and the
   R2 buckets and the queues the Workers' configs name (a queue its producer's), each listed
   to its last page and made over Cloudflare's API (`deploy/cloudflare.ts`).
3. **Secrets, set only when the Worker's secret listing answered and lacks them** (or the
   account's Workers listing lacks the Worker), and only with the version step 4 deploys
   (`--secrets-file`, never `wrangler secret put`, which deploys the code already there at
   once). Values come from the environment's secrets: each
   Worker's `secrets.required` (its `wrangler.jsonc`), and on the doors, if set, each shared
   app's signing secret (`platform/doors/shared-apps.json`). A secret two Workers require
   (the routing keyring, the doors' and the owner's) is set on both or neither. The plan job
   holds no secret, so for an optional one the doors lack (a shared app's, the canary
   clock's) it says "if the run is given it", and the apply job says whether it is; so does
   the doors' rollout line, since a secret the run sets makes them forward-only (step 4).

   A held secret is never replaced unless `rotate` names it, so a run that changes no
   secret sets none, and leaves every Worker one a rollback can take back. **A value changed
   in `production` alone is never deployed:** Cloudflare lists a secret's name, never its
   value, and the kit keeps no hash, so it cannot tell the value changed. After changing one
   (a rotated `WORKOS_API_KEY`), dispatch with `rotate` naming it. A held keyring is never
   generated, and its old kids leave it only by mode `retire` (below). It is rotated only by
   adding a key: run `keyring-add` on your copy
   of the stored keyring, store the result, then run with `rotate` naming it. The
   kit refuses a rotated keyring with fewer than two keys, or whose active key is not among
   them; a shared one only one Worker holds (a run stopped between them) is set on both
   again as `production` holds it. **Residual:** Cloudflare never shows a held secret, so the kit cannot read the
   deployed keyring back. A two-key ring that dropped the deployed key would pass its check
   and make every sealed credential (or, for `FILES_KEYRING`, every chunk) unreadable. `keyring-add` keeps every old key by
   construction, so rotate only with it, on your copy of the stored keyring. Mode `rotation`
   then reads the deployed active kid back: every owner's answer names it, and a kid other
   than the stored ring's stops the run.
4. **Every Worker deployed with no public route,** each after the Workers it binds (`WORKERS`,
   `deploy/facts.ts`). None has a `workers.dev` or preview URL. A Worker's first deploy is
   `wrangler deploy`. Later deploys upload a version, then deploy it in **stages**
   (`platform/deploy/platform.json` `stages`, each `wrangler versions deploy`, which never
   touches a route): at each share in `shares` below 100 (0%, then the **splits**, 10% and
   50%) beside the version it serves, the new one listed first, then at 100%. Each deployment
   is read back before anything follows it, from Cloudflare's
   deployments listing, which can lag a deployment just made: it is read again every 2 s for
   up to a minute, never deployed again, and one that still reads back otherwise stops the run
   there, naming what it last read. At 0% only a request carrying Cloudflare's version override
   reaches the new version, and no override reaches a call between Workers, so only the doors
   are smoked: at every share below 100, once they hold their routes, the kit waits `soak_s`
   (a deployment takes a few seconds to reach every location) and runs the platform canary's
   doors checks with the override (`canary.ts --smoke`), each answer held to name the new
   version in `x-tinyassets-version`: the canary is the gate to the next share. A smoke failed
   by an override Cloudflare ignored (exit 16: a
   location the deployment had not reached yet) is held `soak_s` again and run again, whole,
   up to `smoke_retries` times; any other failure, or an ignored override past them, fails
   the smoke, which takes the run back (below).
   At a split real traffic meets the new version, every Worker's: each is held `hold_s`, after
   the doors' smoke so the count holds none of its requests, then its invocations over the
   hold are counted from Workers Logs, by version and outcome
   (`health.ts`). Once the new version answered `floor` of them, an error rate above its
   version before's by more than `margin_pct` points fails the read; under the floor its
   errors decide nothing, and the line says what did. A read that fails fails it too, never
   a pass. **A failed smoke or health read takes the run back in the same apply job**, by
   mode `rollback`'s rules over the run's own rollout record (below), runs the platform canary
   as `rollback` does, then stops the run red, its message the failure, each Worker's way back
   and the canary's answer: every Worker the run moved, callers first, to the version its
   rollout line in the plan names, stopping at the first that line says a rollback stops at,
   and going on past each it says a rollback leaves.
   A rollback that itself stops says so beside the failure (no canary, as in `rollback`), naming
   the Workers it took back and those left where they stand; `rollback` of the run takes the
   rest back. Any other stop (a deployment Cloudflare refused, or one read back otherwise) is
   not a verdict on the version, and leaves the run where it stands for `rollback`. The
   splits need the token's Workers Observability Read (above): before any Worker is deployed
   the plan counts the doors' invocations of any version over the last hour, by the splits'
   own query, and a token without it makes the plan say no Worker takes the splits this run,
   which then go from 0% to 100%; none counted (their cron runs within every hour) stops the
   run, since the splits' read would read nothing. The splits lengthen the apply job by
   about 15 minutes, 12 of them the holds, to about 20; its timeout is 50, set from that
   typical run, not from every bound, which passes it (`platform-deploy.yml`, the arithmetic
   beside it), and the first live run measures it.
   Before `routes` hands the doors their routes (every `dark` run until
   the cutover, and the cutover's own `routes` run, which hands them over after the Workers)
   no request reaches them, so the plan says each Worker is not smoked and the run goes
   through its shares with no soak. A Worker the run deploys first or whole, sets a secret on, or
   marks with a `forward` change goes to 100% at once, in its place in the order: it cannot
   serve beside its version before. Wrangler refuses a version
   upload with a pending Durable Object migration (read in wrangler 4.154's source). Name that
   Worker in `migrate` to deploy it whole; `migrate` takes only a Worker whose config declares
   Durable Object migrations. Each version is tagged with the commit's first 12 digits and, on
   a Worker with migration locks, `-m` and each lock's count (`-m3`; the sandbox's, by lock
   path, `-m2.1`), its message the whole commit: a rollback to a version whose counts are
   lower strands every object the newer one migrated. The doors name the version serving each
   answer in `x-tinyassets-version`.

   Before the first of them, the run keeps a **rollout record**, `deploy:rollout:<run id>` in
   the control namespace (a copy in the job summary): each Worker's version before the run
   and that version's tag, and what the run's version carries that the one before cannot
   take back. Its plan says, Worker by Worker, where a `rollback` of the run would stop, the
   lines a failed gate's rollback follows. A Worker serving two versions (a split: a run
   stopped between a Worker's stages by Cloudflare, a gate's rollback that stopped at a
   forward-only Worker, or the dashboard) stops the run before any deploy: end the split
   first, with `rollback` of the stopped run (below), then dispatch again.
5. **The edge kill's two WAF custom rules, kept off** (`edge_kill` in
   `platform/deploy/platform.json`; mode `edge`, below): each made, off, only when the zone's
   custom rules answered and lack it, first among them, and set back to the expression the
   tree renders when it holds another, then read back. The zone's other rules are left as
   they are. They are read with the checks too, before any change, and **a deploy stops while
   either is on**: its smoke and canary would be refused at the edge. They are the run's first
   Cloudflare change, after WorkOS's (step 6), so a zone at its plan's count of custom rules (5
   on Free) refuses one there and the run stops before any storage, secret or Worker, at most
   one of them made, off: free a rule, then dispatch again.

   **Then the control record, written only when the API answered that it is absent.** It starts
   with everything closed: outside access off, maintenance admitting no owner, inbound events
   off. It also holds your tier numbers and the sandbox's numbers, without which no sandbox
   starts (`sandbox_unconfigured`): E2B Hobby's, the lowest plan's, so they hold on any plan
   (a 3,600 s runtime ceiling, 10 sandboxes at once, and a 600 s renewal window). On a
   larger E2B plan, raise the first two to its own with mode `control` (Pro: 86,400 and
   100); E2B's API key cannot read them. It is `platform/deploy/control.json`, as is. If the
   record is there, the kit leaves it alone. If the read fails, the whole run stops.
6. **One WorkOS redirect URI, registered if WorkOS's listing lacks it:** the doors'
   callback (`signin.callback` in `platform/contract/identity.json`), with the checks in
   step 1, before any Cloudflare change, since the early sign-in check needs it. The kit
   never deletes one.
7. **E2B's lifecycle webhook** (`tinyassets-lifecycle`, found by its name, listed with the
   checks before any change): registered **disabled** at the doors' `hook` in
   `identity.json` if E2B's listing lacks it, its URL moved to that one when the identity's
   host has changed, with production's `E2B_WEBHOOK_SECRET`, the value a first deploy sets on
   the doors, so the two start equal. If E2B holds none while the doors hold the secret, the
   apply job stops before any secret or Worker: dispatch again with `rotate` naming
   `E2B_WEBHOOK_SECRET`, which sets both. After that its secret changes only with the
   doors' (`rotate` naming it): E2B never shows a hook's secret, so the kit cannot compare
   them. It is never disabled or deleted.
8. **The platform's canary** (Fact 11, `deploy/canary.ts`) runs against
   `tinyassets.io/mcp`. No route moves, so the old stack still answers: it reads the platform
   dark, checks that the old stack still answers `/mcp` and that E2B holds the pinned
   template and the doors' hook, disabled, and says the doors' checks wait for `routes`.

## What it does not change

- No DNS record and no route on `tinyassets.io`. The live connector keeps serving everyone.
- No owner data. No connector re-authorizes.
- No rate limit, and no WAF rule that acts: the edge kill's two rules are made off. The
  platform sets no number on any caller. Cloudflare's
  own DDoS protection is in front of every Worker.

## Later steps, each its own approved run

- **Mode `routes`: the cutover's routes.** It does everything `dark` does. Then it hands
  the doors' routes over (`routes` in `platform/contract/identity.json`, on its `host`) one
  route at a time, through Cloudflare's routes API, so no path is ever served by nothing:
  - A pattern another Worker holds is moved to the doors in place (`PUT`, one change). Today
    those are the old proxy's (`tinyassets-mcp-proxy`) `mcp*`, `api*` and `app*`, so the old
    proxy is left with no route.
  - A pattern nobody holds is added (`POST`).
  - Cloudflare sends each URL to the most specific pattern that matches (its routes page).
    So the old proxy's narrower `.well-known/oauth-protected-resource*` and
    `.well-known/oauth-authorization-server*` would keep their paths from the doors'
    `.well-known/oauth-*`. Each is deleted only after the doors' wider pattern exists, so
    its paths pass straight to the doors.
  - A narrower doors pattern under another Worker's wider one would not take its paths:
    Cloudflare's known issue "Route specificity" sends `x/*` URLs to another Worker's `x*`.
    So the doors take `app*` and `api*` whole, which a route matches against the query too
    (`/app?upgrade=1`), and the website serves no path under a doors pattern
    (`doors/guards/identity.test.ts`).
  - A refused change stops the run and says which steps are done.

  On a `host` under the zone (the stage's) the zone's routes hold none of its patterns, so
  each is added and the old proxy's are left as they are. Such a host also needs a proxied
  DNS record, or its routes take nothing (Cloudflare's routes page). Right after the route
  record is kept, and before anything is deployed, `routes` makes `AAAA <host> 100::`,
  proxied, and writes it into the route record. A placeholder like it there already (an
  earlier `routes` run's, or yours) is left. Any other address record on the host stops
  the run before any change. A refused make (a token without DNS Edit) stops the run with
  only the route record written: add the record yourself (Cloudflare → `tinyassets.io` →
  DNS → Records → Add record: `AAAA`, the host's first label, `100::`, Proxied) and run
  `routes` again (Re-run all jobs, or a new dispatch): the route record it keeps has the
  host bare, so it keeps your record as the handover's, and its handback deletes it. The
  zone itself holds the site's record, so on it nothing is made.

  It then adds the egress custom domain (`host` in `platform/contract/egress.json`;
  `wrangler triggers deploy`), waits up to ten minutes for the egress door's own refusal on
  the host, a fresh connection each attempt (the host has no TLS for its name until Cloudflare
  issues its certificate, about two minutes on the stage, and Cloudflare's own error pages do
  not count), and stops naming the last failure's cause if
  it does not,
  enables E2B's lifecycle webhook at the doors' path on the host now that the doors serve
  it, and runs the
  platform's canary on the doors' side with the full run (`--side doors --full`, below). The same
  `triggers deploy` sets the doors' Cron Trigger, the canary's clock. Every connector then
  signs in again once.

  Before any change, `routes` keeps a **route record** in the KV namespace named by
  `platform/deploy/platform.json` (`namespaces.titles.CONTROL`). It holds
  the before-state of everything `routes` changes that `dark` does not:
  - every route of the zone as it read them, and the handover's changes;
  - the egress custom domain's Worker, or none;
  - the doors' host, whether it held its DNS record, and the one `routes` made;
  - whether E2B's lifecycle webhook was held, and enabled.

  It also holds the zone, the run id and the time, and no secret. The job summary names its
  id (the run's, which heads the plan) and holds a copy. If the record cannot be written, the
  run stops with nothing changed. The handover has one record, the state before its first
  `routes` run: while the namespace holds a route record of the host, every `routes` run (a
  re-run attempt, or a later dispatch) keeps the oldest as it is and writes none, and its plan
  names the id to hand back. Re-run all its jobs, not the apply job alone: once an attempt has changed
  anything, the live state no longer plans what the first plan job showed, and the apply job
  stops before any change.

  `routes` also stops before any change while `egress.tinyassets.io` is another Worker's
  custom domain or holds an address record (A, AAAA or CNAME). Run from the workflow,
  wrangler's custom-domain deploy replaces either, and no handback could give it back. The
  plan job shows this stop too.
- **Mode `handback`: the routes' rollback.** Dispatch it with `record` set to the id every
  `routes` plan names, the host's first `routes` run's. A record kept after it (a kit before
  2026-11-22 wrote one each `routes` run, holding the handover's own state as its before) is
  refused, naming the first. Its plan job reads the record and the zone and changes nothing,
  so run it once right after `routes`, to see what a handback would do. The apply job puts
  back what `routes` changed, in reverse order:
  1. E2B's lifecycle webhook is disabled, unless the record has it enabled before. A hook
     `routes` registered is disabled, never deleted: a disabled hook sends nothing.
  2. The doors' egress custom domain is detached, unless the record has it attached before.
  3. The zone's routes go back as the record has them (the doors' patterns back to
     `tinyassets-mcp-proxy`), one change at a time, so no path the record served is ever
     served by nothing: the old proxy's deleted narrower routes are added back, `mcp*` is
     moved back in place, then the doors' added routes are deleted, each only while it is
     still the doors'.
  4. If the detach left the DNS record the attach made, that record is deleted: only it,
     matched exactly as the record holds it. A second `routes` after the rollback is then
     not stopped by it. This comes last, since the record serves no one, so a refused
     delete never holds the routes back. If `routes` stopped before it recorded the
     attach's DNS record, none is deleted, and the read-back holds the host to no address
     record, as it was before `routes`. A record left there is named for you to delete by
     hand.
  5. The DNS record `routes` made on the doors' host, if it made one, is deleted the same
     way: only it, as the record holds it. A record the host held before is left.

  It changes no other route. Before any change, it holds the zone to the record. If a
  route the record or the handover holds was changed by someone after `routes`, or the egress
  host is another Worker's custom domain, it stops, naming each difference, with nothing
  changed. Put each back by hand as the record has it, then run it again. Its plan job
  shows this stop too.

  After its changes it reads each back, and stops, naming each difference,
  unless they are the record's. A rerun changes only what is not back yet, and a killed run
  is simply run again. Read back, it ends the handover: it deletes every route record of the
  host, the one it names last, each copied into its job summary first, so the next `routes`
  records the host afresh. A handback run after that finds no record and stops.

  It doesn't run the handles canary. Until the old stack is up, the routes it gave back
  serve nothing, so the canary would fail a correct handback. The order is:
  1. the handback;
  2. restart the old stack on its untouched volumes: dispatch **Restart daemon**
     (`restart-daemon.yml`; the daemon unit's `up -d` starts the tunnel), then on the droplet
     `sudo systemctl start daemon-watchdog.timer tinyassets-watchdog.timer`, and, while
     `deploy-prod.yml` is still in the tree, `gh workflow enable deploy-prod.yml` (the window
     stopped all three before its backup). That reopens its
     deletion requests while the platform still holds every admitted owner, so an owner who
     asks the old stack to delete them is also erased on the platform (mode `erase`) before
     any later `routes`;
  3. the handles canary (Fact 11) for the old side: dispatch **Handles canary**
     (`handles-canary.yml`). Its token is a `production` secret no machine
     holds, so it runs there. It is the old stack's own `--assert-handles` check, and changes
     nothing.

  The run's last line says so.

  It leaves what `dark` made: storage, secrets, the Workers, the control record and the
  WorkOS redirect URI. They serve no one without the routes, the domain and the hook.
- **Mode `rollback`: a deploy's Workers taken back.** Dispatch it with `record` set to the
  id a `dark` or `routes` run's summary names. Its plan job reads the rollout record and
  each Worker's deployment and changes nothing. The apply job takes the Workers back to the
  versions they served before the run, callers first (the postmaster, then the doors, then
  the owner, ...), each a deployment of that one version, read back, then runs the canary.
  It touches no route (that is `handback`'s), no secret and no storage. It stops at the
  first Worker the run made **forward-only** that something reaches, which stays on the
  run's version with every Worker before it in the deploy order, each named. A Worker
  nothing reaches (no Worker binds it, and it serves no route, workers.dev or preview URL,
  cron or queue: `facts.ts` `UNREACHED`, the postmaster) runs no request, so it stops none:
  it goes back where it can, and is left alone where it cannot. The plan's line for each
  Worker says which, from the same rule (`deploy.ts` `rollbackAt`). The facts fail to load
  on a config key they neither read nor know to reach nothing (`unreachedOf`). A Worker the
  run never touched is named and left (`touched`): one serving its version before alone, or
  one the run was to make first that serves nothing, as before the run.
  What makes a Worker forward-only:
  - the run deployed it first, or whole (`migrate`): there is no version to go back to, or
    Cloudflare rolls back across no Durable Object class change;
  - the run set its secrets: its version before holds the old values, and Cloudflare
    refuses that deployment (10220) unless forced, which the kit never does;
  - its version's `-m` counts are higher than its version before's tag names, or that tag
    names none: every object the newer version migrated would refuse to start;
  - its version's `-f` count is higher than its version before's tag names: a change in
    `platform.json` `forward` says its version before cannot read what it writes, or answer
    what sandboxes, open pages or queued messages send it. Its author adds that change in
    the same pull request, and its reviewer finds one missing.

  A Worker a stopped run left at 0% beside its version before is taken back whatever its
  version carries: at 0% it served only requests with an override for it, and Cloudflare
  assigns no Durable Object a version at 0%, so no object ran its migrations. One left at a
  split (10% or 50%) is taken back only by the rules above, as at 100%: its share sent real
  requests to it, and an object Cloudflare assigned it may have migrated. A deploy's failed
  smoke or health read runs this same rollback, of its own record, in its apply job (above);
  this mode finishes one that stopped.

  With no Worker to take back it changes nothing. Then roll forward with a fix, or close
  the gates (mode `control`). Before any change it holds the record whole to Cloudflare,
  which only the deploy's token writes (other Workers can write the KV record): its Workers
  are this tree's, in its deploy order; each Worker serves only its version before or ones
  tagged with the run's commit (else a deploy since stops it, named); the record's tags and
  counts are Cloudflare's tags; and each version it takes a Worker back to is one the
  Worker's Deployments show serving alone just before a deployment of the run's commit.
  Any difference stops it, named, with nothing changed. So does a version it would take a
  Worker back to whose commit holds no `contract/handed.json`, or whose code is unknown:
  every later plan reads what each Worker serves, so none could deploy forward from it.

  **A rollback by hand** (the dashboard's Deployments, Rollback, from a phone) follows the
  same rules, which Cloudflare cannot know: never to a version whose tag's `-m` or `-f`
  counts are lower than the live version's, nor past a run that set the Worker's secrets
  (the dashboard asks to confirm changed secrets: refuse), nor to a commit without
  `contract/handed.json` (the kit then plans nothing until the Worker serves one it tagged),
  and callers first, the doors before the owner. The run's rollout record names each version before; its Deployments
  show the same one just before the run's.
- **The platform's canary** (Fact 11, d3 §J2): `deploy/canary.ts`, run by **Platform canary**
  (`platform-canary.yml`) and by the kit after each mode. It checks the platform from
  outside, through the public routes, and changes nothing but one file in the canary owner's
  workspace. Each side's record is data (`scripts/canary_handles.json`): the doors' handle
  set is held to their tool table by a guard, the old stack's to its own canary's list.
  - **Which side serves.** The doors serve when the resource document on their host (the
    identity's) names their own origin as its authorization server; else the old stack,
    when the one on the zone names AuthKit. A host under the zone that the doors do not
    serve yet has no DNS record and answers nothing. While the old stack serves, the
    platform is **dark**: the canary checks that the old stack still answers the zone's
    `/mcp` (its anonymous `401` carries a body, the doors' none, so a `routes` or `handback`
    stopped partway is exit 10) and that E2B holds the pinned template and the hook,
    disabled. The doors' checks wait, named.
  - **The doors' checks:** the anonymous challenge and resource document; `/app` and
    `/app?upgrade=1` with their CSP; the first-party client document; the egress host's
    refusal; the sign-in's start (the doors' `/authorize` to WorkOS, WorkOS to AuthKit, the
    issuer's JWKS); E2B's template and the hook, enabled at the doors' path; **the
    off-account copy**: read with the job's own token, a night of `offsite-copy.yml` must
    have passed inside two and a half days once the copy is configured (exit 15, enough alone to page). While the
    newest night found no setting stored, it waits and says "not configured". Then, with
    a key of the canary owner's it mints for itself: the handle set (one read-only `GET
    /api/tools/<name>` a name: each doors tool `405`, each old-only handle `404`), a file
    written, read and removed in the owner's workspace, and **the full run**: one short turn
    of the owner's main agent on the model source connected to it, which asks its engine for
    a shell command printing the digest of a fresh nonce and a TinyAssets `collection_write`
    of that digest to a private row. A run it stopped waiting on it cancels first, so none
    writes later once the cancel answers 200; then it reads the run's receipt, then reads
    the digest back from that row
    and removes that row alone, by its etag, so two canaries never touch each other's; it
    passes only with all of these (`canary-full-run.md`). Once a day (its record is
    the key `deploy:canary:full-run` in the control namespace, which only the kit's token
    writes, and every full run that began is recorded; a failed day stays red until a full
    run passes; dispatch with `full` to run it now). The kit's canary after each mode runs it now
    (`--full`), so a deploy proves its own full run and never fails on a held day's red. A full
    run that ended `vendor_limit` with a reset its vendor stated, after the run settled and
    still ahead, waits (exit 0, never a pass, the line naming the reset and that the answer
    path is unproven), and every canary before that reset, the deploy's too, waits on its
    record without a run. A `limit=upstream` run with no reset (its vendor's upstream
    provider, as the gateway read it) waits too, for up to a day after the record's
    `unproven_since` (the first full run since the last pass), and holds nothing, so every
    canary boots a sandbox until that day passes; past it, it fails. Any other with no such
    reset (`limit=unknown`, or `account`) fails. A deploy's canary takes a held record it
    cannot read, or of the wrong shape, as none (its line names one it cannot read), but then an
    upstream refusal fails (`canary-vendor-wait.md`, `canary-upstream-wait.md`). Otherwise
    it boots one sandbox a day, and one each deploy. That source is a key
    and the owner has no plan, so the run waits for the owner's choice of the key
    (`key_offered`). The canary answers it for that run alone through the operator channel
    (`canary.move`, only for an owner the record names in `canary`), as the owner's "This
    run" would. Nothing is saved to the owner's policy
    (`docs/decisions/untangle-2026-11/canary-key-choice.md`). A failed run's line prints its
    error's size, never its text (the job's log is public; the receipt keeps it), and ends
    with its owner's state, read the same way (`canary.state`): its notices' types, each
    connection's state, and the run's refused calls by status, the reset its vendor stated
    and whose limit refused them (`limit=`), as codes, counts and times
    (`bring-forward-live.md`, `canary-codes-only.md`, `vendor-limit-reset.md`).

    **The canary's key: no person mints it, nothing stores it.** Each run, the canary (the
    workflow's and the kit's after each mode alike) reads the control record with the
    deploy kit's `CLOUDFLARE_API_TOKEN`, makes a key, and asks the doors `canary.key` through
    the operator channel (`OPERATOR_KEYRING`) for the first owner the record's `canary` list
    names (the order `canary+=` added them in), with the key's id and its secret's hash alone.
    The doors mint it only for an owner the record names in `canary`, and retire that owner's canary keys an hour old; the secret lives in the
    run's memory alone (`docs/decisions/untangle-2026-11/canary-key.md`). The keyed checks
    wait, minting nothing, only while the control record admits no owner (the dark record's
    `ordinary: "canary"` with `canary: []`, or `ordinary: "none"`): no canary owner can sign
    in or pass the gate then. Otherwise a key it cannot mint fails (exit 7), since an
    unchecked check is not a pass. A closed gate (`503`) is named too. The handle set
    assumes the canary owner keeps the default tool profile (every tool): a narrowed one reads as drift.
    Code mode's switch plays no part: `/api` answers a GET of a withheld `code` 405, as a
    served one.
  - **Its clock and alarm.** The doors' Cron Trigger dispatches the workflow every ten
    minutes with `PLATFORM_CANARY_TOKEN`; without the token it dispatches nothing. A failed
    dispatch pages Pushover directly at `:00` and `:30`. The workflow's own hourly schedule
    is the watchdog: it also fails when no run was dispatched in 30 minutes. Until
    `production` holds the token, the schedule runs nothing. The alarm
    (`deploy/alarm.ts`) acts only once `production` holds `PLATFORM_CANARY_TOKEN` and the
    doors serve `/mcp`: two reds in a row (or the clock stopped, or the off-account copy
    overdue) open the `platform-down` issue and page, re-paging at 1 h, 4 h and 24 h until
    someone comments; green closes it.
  - **After `routes`, in this order:**
    1. **The `routes` run's own canary** (`--side doors`): the doors answer `/mcp` and its
       document, and the old stack doesn't. It says the keyed checks wait: the dark control
       record admits no one, so no canary owner exists yet. Every mode's canary says the same
       until step 3, and from step 3 each mints its key for the record's canary owner.
    2. **Disable the old pager:** `gh workflow disable uptime-canary.yml` (the manifest's
       `routes` phase). Its old-stack probes would page on every run against the doors.
    3. **Open the control record for the canary owner, both gates:** `outside: "on"`,
       `ordinary: "canary"` and `canary: ["<the canary owner's WorkOS user id>"]`. The keyed
       `/api` passes only with `outside` on (`gateClosed`'s outside gate), so with it off,
       the keyed checks get a `503`. With `ordinary` still `canary`, this admits no one but
       the canary owner, inside or out.
       - Read the canary owner's WorkOS user id (`user_…`) from WorkOS before its first
         sign-in. The doors name an owner by that id as it stands. List it first in
         `canary`: the canary mints its key for the first owner listed.
       - Its first sign-in is then admitted automatically: the gate admits the listed id,
         and the doors admit a new owner at sign-up.
    4. **Create the canary owner** (tester B, signing in through the doors). Mint it no
       key: the canary mints its own each run. In the owner app, connect the free-tier model key
       (for example a Google AI Studio key) as the owner's model source: the full run runs
       on it. The key goes into the app's connect form alone, never a GitHub secret: only
       the owner's own session can connect a source (`doors/src/connect.ts`).
    5. **Dispatch Platform canary with `full`.** Every check passes, the full run among them.
    6. **Arm it:** store the fine-grained GitHub token (this repository, Actions read and
       write) as the `production` secret `PLATFORM_CANARY_TOKEN`, then run `dark`, which
       sets the doors' copy. From then the clock runs and the alarm pages.
  - **After `handback` and the old stack's restart:** dispatch **Handles canary**. The
    platform's canary reads the platform dark again, and its alarm stands down.
- **The live stage: `routes` at `stage.tinyassets.io`, before the cutover** (d3 §H,
  `docs/decisions/untangle-2026-11/stage.md`). While `identity.json`'s `host` names the
  stage's host, `routes` serves the doors there and nothing else moves: the old stack keeps
  `tinyassets.io`. In this order:
  1. **`routes`, plan then apply.** The plan shows the route record, the host's DNS record
     to make (`AAAA stage.tinyassets.io 100::`, proxied), everything `dark` does, every
     doors route added on the stage host and none of the zone's touched, the egress custom
     domain, and the hook moved to the stage host's path and enabled. Its canary checks the
     doors on the stage host, the keyed checks waiting while the record is closed.
  2. **`handback`'s plan job once**, read-only, to see what a handback would do.
  3. **The first sign-in, with the gate closed.** It settles what only a real sign-in through
     the doors shows: User Management's `authenticate` takes the API key as the client's
     secret, and the access token's `iss` is `upstreamFrom`'s `token_issuer`, with a fresh
     `auth_time`. Sign up with each stage account at `https://stage.tinyassets.io/app`, an
     address that is not your main one (a plus-alias works).
     - **Pass:** the browser ends at `…/app/signed-in`, saying "TinyAssets is in
       maintenance." (`temporarily_unavailable`, which is expected). The closed gate refused
       it after every check passed (the client, the callback, the token's signature, `iss`,
       `client_id`, `sub` and `auth_time`), and no owner was made.
     - **Fail, at `/authorize`, a `400` page:** the doors could not read their own app's
       client document.
     - **Fail, at `error.workos.com` or another error page:** WorkOS refused the doors'
       client or the callback.
     - **Fail, at `/oauth/upstream/callback`, a `502` page** naming the check that failed
       (the token endpoint's status and error code, `auth_time`, `client_id`...), the same
       line in the doors' log. On the issuer it quotes the `iss` the token carries. Only a
       WorkOS value (`https://api.workos.com/...` or `OWNER_ISSUER`) becomes `token_issuer`
       in `upstreamFrom` (`deploy.ts`, one line), a change of its own, then `routes` again.
     - **Fail, at `…/app/signed-in`, saying "The sign-in is too old to use: sign in again.":**
       `auth_time` is more than 600 s old or ahead of the clock, so `max_age=0` did not force
       a fresh sign-in. Any other refusal the page says in words, WorkOS's own after "The
       sign-in was refused:".

     If sign-up is closed, make the two users in WorkOS → Production → Users instead.
  4. **Open the gate to the stage accounts alone** with mode `control`: their two WorkOS
     user ids (`user_…`) as `canary`, `outside` on, `ordinary` still `canary`. A sign-in by
     any other id is refused at the gate, with no owner made.
  5. **Each account signs in.** Run the platform's canary: it mints its own key for the
     first account step 4 listed. H2's probes mint theirs for the first two (mode `h2`).
  6. **The end:** each stage account's own erasure in the owner app, then `handback` of the
     stage's route record, the one the next `routes` plan or a refused handback names. It
     deletes the stage host's routes and DNS record, detaches the
     egress domain and disables the hook; the old stack never stopped, so its last line's
     restart does not apply. Then empty the OAuth namespace (`OAUTH_KV` in `platform.json`'s
     titles) and close the control record. The platform's canary reads the platform dark
     again: the stage host answers nothing.
- **Optional: a WAF rate-limiting rule of your own.** The platform sets no number on any
  caller. If you ever want a per-IP backstop at the edge, make one zone rule in the
  dashboard (Free allows one, Pro two), with your own number. It is your setting, recorded
  as such. The zone's plan is **unverified** here.
- **Mode `h2`: H2's probes alone**, once the control record names two canary owners. They
  deploy nothing and store nothing: each run mints its keys through the operator channel for
  the record's first two canary owners (`deploy/h2-probes.ts`, `canary.key`), revokes the
  first owner's probe key mid-script for the revoke probe (`canary.revoke`), and revokes the
  rest when it ends (`docs/decisions/untangle-2026-11/h2-keys.md`). Each probe owner first
  turns code mode on in its owner app (Connected apps, Code mode): it is off by default until
  H2 passes, and a probe's `code` call is refused `code_mode_off` until its owner turns it on.
  It prints one row per probe.
- **Mode `logs`: the Workers' own error and warn lines**, when a run settles `unknown` or a
  sign-in is refused and only the Workers' logs say why. Dispatch it with `minutes` (none: the
  kit's default, `logs.ts` `MINUTES`; at most the 7 days Workers Logs keep), and, if you want, `worker` (one folder under
  `platform/`) and `filter` (text each line holds, any case). The plan job prints each line,
  oldest first: its time, Worker, level and message, then the error, its stack and its source
  as logged. Each line is redacted first (bearer and basic credentials, values named as
  tokens, secrets, keys, keyrings or authorization, JWTs, email addresses, and any long run of
  base64 or hex, such as a key or a sealed route), then cut to its bound, and the printout
  stops at its own (`logs.ts`). It changes nothing and has no apply job. The job's log is
  public and a line may quote an owner's content, which no redaction by shape takes out, so it
  reads only while the control record admits no owner but its canary (the stage's accounts),
  and the stage's end deletes it; after that, read the Workers' logs in the dashboard. **Its one owed step is
  yours:** the query (Workers Observability's `telemetry/query`) takes the one scope of the
  token's list (`CLOUDFLARE_API_TOKEN`, above) the deploy token lacks; until it is added, the
  mode stops naming it. Add it in My Profile, API Tokens, edit. The same scope lets a deploy
  take the split stages (step 4), which until then it skips, its plan saying so.
  `wrangler tail` is no fallback: it streams only what is logged after it starts.
- **Open the gates with mode `control`** when you are ready (the cutover's Step 14): canary
  owners first (`set`: `outside=on canary+=<owner>`), then everyone (`ordinary=all`), and
  `inbound=true` for `/hooks/inbound`. The plan job shows each field's old and new value; the
  apply job writes only a record `parseControl` takes, keeps the one it replaces as
  `deploy:control:<run id>` (put it back with `replace`), and reads the write back. It edits
  KV itself, never through the doors, so `outside=off`, the kill switch, works when they
  don't. A missing or malformed record is shown as it is; `replace` gives the whole record.
  **A kill flipped while KV is down reaches no kept copy.** While KV can't be read, each reader
  serves the copy it last served (the doors' per-location cache, the owner's and the
  sandbox's objects' own row), `outside=on` included, until KV answers again; the mode's own
  read and write go to KV, so they fail too. The kill that needs no KV is the edge kill,
  next; mode `handback` reads its route record from KV too.
  **A record no reader takes whole** (written outside this mode: the dashboard's KV editor,
  wrangler, another Worker; or one whose shape a deploy moved) is read a part at a time: each
  gate it holds readable applies, so a kill flip beside a typo still kills; a gate it holds
  unreadable is closed, and a `signins` that doesn't read switches every vendor sign-in off;
  the tiers and sandbox numbers it holds unreadable are each reader's copy's. A text that is
  not JSON holds no gate to read, so each reader serves its copy whole, its gates as they were
  (the founder, 2026-11-29): a kill written so closes nothing, so kill with this mode
  (`--replace`) or the edge kill, never by hand. Either way new authorizations, first
  sign-ins, new API keys and vendor sign-ins wait, and the doors' clock fails its ticks and
  pages you twice an hour, until `replace` mends it. **A change to the record's shape** writes the record in its new
  shape first (`replace`, from the tree that moves it), then deploys: meanwhile the readers
  before it serve their copies' moved part, and the deploy's plan stops on a record its
  readers would not take whole.
- **The edge kill: mode `edge`, or a rule's switch in the dashboard.** Two WAF custom rules on
  the zone, each a Block, which Cloudflare runs before any Worker, so they stop requests while
  the doors, KV, the Durable Objects and GitHub are all down. `TinyAssets kill: outside`
  blocks the doors' outside paths on the doors' host (the ones `edge_kill.outside` names,
  which `outside=off` and `inbound=false` close) and leaves up your app, its sign-in and
  E2B's hook. `TinyAssets kill: all` blocks every doors path and the egress host, so running
  sandboxes lose their way out and E2B's lifecycle hook is refused too. `dark` and `routes` keep both off (step 5).
  - **From GitHub:** dispatch `edge` with `kill` set to `outside`, `all` or `none` (both off).
    The plan job names each rule it turns on or off, or makes if the zone lacks it; the apply
    job turns the asked one on before the other off, then reads both back. It turns one on
    only while the doors hold every route of theirs on their host: before `routes`, those
    paths are another Worker's (the old stack's, on the zone).
  - **From the dashboard, a phone's browser included,** with no GitHub and no host: the zone's
    Security rules page, the rule's switch. Turn it off the same way, or with `edge` and
    `kill` `none`.
  - **What a blocked caller sees:** Cloudflare's own 403 page, not a JSON error: a body of
    our own is Pro's, a spend. A connection already open is not cut.
  - **While either is on,** `dark` and `routes` stop before any change: their smoke and canary
    would be refused at the edge. To deploy a fix behind a kill, close the record (`control`,
    `outside=off`), turn the edge kill off, then deploy. The scheduled canary fails while
    one is on, and pages.
  - **Each rule's expression is the tree's,** rendered from `identity.json`'s routes and host
    and the egress host, split by `edge_kill` in `platform.json`. A deploy sets a rule back to
    it when it differs (the cutover's change of host among them) and leaves the zone's other
    rules alone. On the Free plan the two take 2 of its 5 custom rules.
- **Mode `owner`** asks the doors one op for one owner through the operator channel (`owner`
  and `act`: `state`, `tier=<tier>`, `suspend=<reason>`, `lift=<reason>`, `admit`, `rewrap`
  or `reseal`) and prints their answer between the owner's state before and after it, or
  stops on their refusal. `state` alone only reads. `admit` refuses an owner the platform
  admitted before whose object is pending (its state lost): mode `restore` brings it back. `rewrap` and `reseal` are one owner's
  key rotation sweep (`FILES_KEYRING`, `GATEWAY_KEYRING`): they change no meaning, only the
  kid a blob is under, and answer `left`, what is still under another kid (a restore's hold
  counts), so run one again until `left` is 0. It needs `OPERATOR_KEYRING` in `production`.
- **Rotating `FILES_KEYRING` or `GATEWAY_KEYRING`, and retiring the old kid,** your steps in
  order. Only steps 5 and 6 are irreversible, and only if the old ring file is lost: keep it
  offline, and the retired key can always go back under its own name.
  1. `keyring-add` on your offline copy of the stored ring, store the result as that
     `production` secret, then dispatch `dark` with `rotate` naming it. The new kid is active;
     every old one still opens.
  2. Dispatch **`rotation`** with `keyring` naming it, again until a run says the pass swept
     every owner to `left` 0. Each run asks every owner the directory lists, a page of 100 at
     a time, and stops by itself after 20 minutes. Its progress is kept in the control
     namespace (`deploy:rotation:<keyring>:<active kid>`), so a run again goes on where it
     stopped. An owner held by a restore, or with a blob that no longer opens, stays owing,
     named with its restore step; the next run asks it first. Every answer must name the
     stored ring's active kid, or the run stops: then the deployed ring is not the one you
     stored. It refuses while the doors hold `IMPORT_KEY` (the import window).
  3. **`GATEWAY_KEYRING`:** go on once one pass has swept. **`FILES_KEYRING`:** the off-account
     copy keeps versions under the old kid for 22 days after the first night that copies the
     rewrapped roots: wait 23 days after that night. Mode `retire` reads that night from the
     copy's own runs and says the date. A restore from the copy may put roots under the old
     kid back, which the next night copies again for another 22 days, so it is recorded in the
     control namespace (`deploy:offsite:restore`) and restarts this step: dispatch `rotation`
     for a pass begun after it, then wait 23 days after the night that follows that pass.
     Don't retire `FILES_KEYRING` before the copy's lifecycle rule is seen deleting a hidden
     version live (the copy's first nights, `tasks.md`).
  4. `keyring-retire` on your copy: it writes `<file>.retire`, the active key alone, and leaves
     your file as it is. Keep the old file offline.
  5. Store `<file>.retire` as the `production` secret.
  6. Dispatch **`retire`** with `keyring`. Its apply job checks the record and the copy, then
     names the words, `retire-<keyring>-<kids>`, and changes nothing. Dispatch it again with
     `confirm` those words: it sets the stored ring on the keyring's Workers, then runs the
     canary.
- **Rotating `ROUTING_KEYRING`, and retiring the old kid,** your steps in order. The owner
  mints each sandbox's tokens and seals its route under the active kid, and the doors, deployed
  after it, verify and open them under any kid they hold. So a new key reaches both before it
  is made active, or the doors would refuse what the owner minted between its deploy and
  theirs. The kit cannot check this order (it never sees a held secret): keep it.
  1. `keyring-stage` on your offline copy of the stored ring: the new kid is added, the old
     one stays active. Store the result, then dispatch `dark` with `rotate` naming it.
  2. `keyring-activate` on the same copy: the new kid is made active. Store it, then dispatch
     `dark` with `rotate` naming it again. The owner now mints under the new kid; every older
     one still verifies.
  3. Nothing sweeps the old kid's values: each sandbox's route is in its E2B metadata, set
     once at its create, and E2B keeps a paused sandbox indefinitely; its lease's tokens are
     minted no earlier. So the old kid is in use until every sandbox created before step 2 is
     killed (an erasure, or by hand). Keeping it costs nothing: retire only when you need to.
  4. `keyring-retire` on your copy, then store `<file>.retire` as the `production` secret.
  5. Dispatch **`retire`** with `keyring` `ROUTING_KEYRING`. Its apply job lists every
     sandbox E2B holds, running or paused, and stops, changing nothing, while any route among
     them does not open under the stored ring. Otherwise it names the words,
     `retire-ROUTING_KEYRING-but-<kid kept>`; dispatch it again with `confirm` those words: it
     sets the stored ring on the doors, then the owner, then runs the canary.
- **Later deploys change the Workers one after another, never at once.** The kit deploys
  them in turn, each after the Workers it binds (`WORKERS` in `deploy/facts.ts`), so
  between two of them old and new versions serve together. A change to a contract between
  them needs either an order in which each step is compatible with both sides, or a
  maintenance window (the control record's maintenance gate closed for the run). Egress PR
  3a (admit, then reserve) is such a change: the open request lost its `model` and `tier`, and
  `EgressGateway.forward` takes a `reserve` callback in place of its metering, so a new
  gateway behind old doors answers `internal` (settled `failed`, nothing sent) and a new
  owner refuses an old door's open. It ships in the first deploy, where nothing serves yet; a
  later change of that kind takes the window.

## The import window's credentials

The importer's runner, **Import window (manual)** (`.github/workflows/import-window.yml`,
tasks.md §9 item 7), runs each mode on the run's own **import host**: a Droplet,
`tinyassets-import-<run>` in `sfo3` (`s-4vcpu-8gb`, about $0.07 an hour, $1.71 a day), that
`census` makes and `clean` destroys, one at a time. It never reaches the production droplet.
The host reads the backup from the primary store with a read-only key, and leaves for
Cloudflare through one **reserved IP**, which the job's two Cloudflare tokens are pinned to. Before any
copy, and before any mode hands it a credential, the workflow checks from a container on the
host that Cloudflare sees that address, and that no container on the host reaches the
metadata service (it serves the host's `user_data`, which holds its private SSH key; the
host's boot script drops it for Docker's containers).

It reads these `production` secrets. Every mode needs `DO_SSH_KEY` (already set),
`IMPORT_DO_TOKEN` and `IMPORT_RESERVED_IP`. `census` needs the Spaces pair too, `bundle` the
exclusion list, `stage`, `verify`, `wipe`, `dlq` and `close` the R2 pair, the API
token and `IMPORT_KEY`, `admit` the Spaces pair and those four, and `offsite` the Spaces pair
and the R2 pair. A mode that lacks one
stops before any step and names it. The account id is no secret: the seven Cloudflare modes
read it from the repository **variable** `CLOUDFLARE_ACCOUNT_ID` (step 0), held to 32 hex
digits. The real window's `close` alone also reads `IMPORT_DOORS_API_TOKEN`, on the runner,
never on the host, to delete the doors' `IMPORT_KEY`; no token of the deploy kit's is read.
**Make them before the rehearsal, keep them through the window, and revoke them after it.**
Use the checkout for the window. From its root, install the platform dependencies with
`npm ci --prefix platform` if needed (Node 22.19 or later). Running
`node platform/deploy/facts.ts --import` prints the names from the Workers' `wrangler.jsonc`
files and `platform/deploy/platform.json`.
Use the values of the fields below when selecting resources in Cloudflare.

Each `admit` first reads the old broker's current off-host deletion jobs itself, finished or
not, and compares them with the original owners of this run's bundles
(`i-deletion-withhold.md`). It names each match by bundle ordinal, discards it and admits
none of them, then admits the rest. A failed read admits no one. No `admit` runs on an older
read, so there is nothing to rescan by hand.

**The window's gate comes first, and opens the window.** Before Stripe's endpoint or the old stack
is touched, run `node --no-warnings --experimental-strip-types platform/ci/window.ts` on a checkout
of main: it refuses while a row of `docs/commitments.md` is owed, `ci/guards/rules.ts` owes the
cutover guard a row, or a manifest entry is marked `anchors`. `python3 scripts/commitments.py`
names each owed row. The window may open only when it prints `the window may open: ...`; any other
output, or none, is a refusal. From this run until the real census, nothing merges to main: the
census checks out main and runs the same gate first, before any host is made, as the runner's
backstop inside the window this run opened. A census refusal means the handback's step 2 above (no
`routes` has run).

**The old stack stops taking requests before the window's backup.** At the real window's
opening, once Stripe's endpoint is disabled and before the full backup, run
`gh workflow disable deploy-prod.yml`, then on the droplet
`sudo systemctl stop daemon-watchdog.timer tinyassets-watchdog.timer`, then
`sudo docker stop tinyassets-tunnel`. Each of the three would start the tunnel again: a
deploy's `up -d`, and each watchdog's restart of `tinyassets-daemon.service`, whose `up -d`
names the tunnel. So does a reboot (that unit at boot): after one, run the two stops on the
droplet and the check again. Then check that
`curl -s -o /dev/null -w '%{http_code}' https://tinyassets.io/mcp` no longer answers `401`
(the old stack's anonymous answer). From then until `routes`, no request reaches the old
stack, so no deletion request can arrive after an `admit` has read the jobs. At `routes`, the
doors' erase door takes them. The canaries' old side reads red from the stop, as expected. A
rehearsal stops nothing. A handback's restart is its step 2 above.

**Then every box sleeps, its snapshot published, before the backup.** The stop ends requests,
not the boxes' work. A box mid-turn finishes, stops once no work runs, and its snapshot is
published 15 minutes after the stop (`SNAPSHOT_QUIET`, `tinyassets/broker/owner_volumes.py`), or
at once when its newest is a day old; a scheduled wake can still start one. The backup pins
each owner's published snapshot alone, so the census refuses an owner whose volume row still
holds work (`pending_work`). The old broker's readiness cannot show it: it skips `running`.
The drain read and the backup are one dispatch: `gh workflow run install-host-services.yml -f
run_backup=true` (it installs what every deploy installs, then its backup step reads, then
backs up). Its log's `drain read:` lines, printed right before the backup starts, are each a
work kind and how many boxes hold it; a box never run, or an erased one's, holds none the
census counts (`platform/import/survey.ts` `noImage`). The backup publishes the newest
manifest, the one `census` copies. A read that lists a kind means dispatch again once the
boxes sleep (a snapshot is published 15 minutes after a box stops); one that lists none says
no box held work just before the backup, and the census's `pending_work` says whether the copy
does.
The read is that step's script, the one copy of it; at the window it can also be run by hand
on the droplet, then `sudo systemctl start tinyassets-backup.service` at once. A line that does
not clear (a box still `running`, a `restore` or `evict`, a lifecycle fault) stops the window:
go to the founder. A wake between the read and the backup shows as `pending_work` in the
census, whose words say so: read again, and back up again. A rehearsal stops nothing, so its
backup is drained only while no box wakes; one that never sleeps without the stop waits for
the window. A fresh backup needs a fresh copy: `clean` the run, then `census` again.

**A census's refusals are settled from its log, by what each is, never its name.** The
report's `described` counts each `unknown_entry`, `unknown_center` and `orphan_row` by its
code, its level and its shape. The level is the entry's name when a platform rule gives that
name elsewhere (a platform file out of place), else `<level>/#` (a name that is not UTF-8, one
made from a platform file's name, or at the shared root, a sessions folder or an account any
name no rule gives). Each `unknown_center` is a folder holding a center's files that no centers
list names. The shape is words from closed lists (`platform/import/describe.ts`): the name's
kind (whether a platform rule or an owner's rule gives it, never which name; the platform name
a refused entry's name is made from, never an unknown center's, and its suffix's family; or a
generic shape), what it is (a file's size and, for a SQLite store, which ruled store's tables
it holds; a folder's contents and the rules its top names match), its age against the backup,
and an orphan row's actor's kind. It holds no name an owner may have chosen, a rule's
included: the one name it may say is a platform rule's, which the census prints anyway. It
holds no path, no content and no digest. Settle each from it: a platform file the rules do
not name is ruled in `platform/import/rules.ts` with its reason, from the old code that
writes that shape, and the census runs again; anything else (an owner's own file under a name
the census reads as the platform's, a folder holding a center's files) is settled in the
window's decision log by its count and kind, never its name. Until then the census refuses
its owner.

Only an entry its shape cannot settle needs a read on the host, by a person with its key. The
per-owner table names each by its digest and, on a `place` line, where it is in the
run's copy. On the host (`ssh root@<IMPORT_RESERVED_IP>` with the deploy key; trust the host key
whose SHA-256 is the hex of the Droplet's `ta-hostkey-<hex>` tag, as `host.py pin` does), run
`grep -P '\tplace ' /var/tmp/ta-import-<run>/census/census.private.tsv`: each line is the
owner's key (`fleet` at the shared root), `place` and the problem's place, then the entry's
path from `/var/tmp/ta-import-<run>`, as JSON text (`data/_data/...` is the shared layer,
`mnt/<uid>/...` an owner's image), or `hex:` and its bytes when it is not UTF-8. An image is
mounted only while a job runs: to read one, mount it read-only with the census's own options
(`platform/import/backup.ts` `MOUNT_OPTIONS`, from the run folder:
`mount -t xfs -o ro,norecovery,nosuid,nodev,loop,nouuid <uid>.img mnt/<uid>`), and `umount` it
after, as the next job refuses an image a loop device still holds. Settle it as above.

An `orphan_row` at `shared/<store>/<table>/#<digest>` is settled the same way: rows of a shared
table whose rows are each an owner's (`rules.ts` `RowOwner`) that name an actor no imported
owner answers to (`shared_rows` counts them), its shape saying which kind of actor and, for a
universe, why its records reach no one. Read on the host, its `place` is the store; the digest
is the first 12 hex of the SHA-256 of the actor column's value (`publisher` in
`.published/.runs.db`), so a read-only `GROUP BY` of that column finds it. A `universe:<id>` row
is refused when no image's `universe_owner` record of `<id>` held when it was published, or two
holders' did: read those records in the images. A record holds for its own image's owner
when it names them, and for an erased person when it names `deleted:<fingerprint>` (what an
erasure leaves on a universe that outlived its owner) whose fingerprint is the first 16 hex
of an erasure fact's digest: that universe's rows are withheld, counted in `shared_rows`
`withheld`, never refused. A record naming anyone else counts for no one. An actor the old
stack charged in a way the census does not read yet is ruled in `survey.ts` `attributeOwned`
and the census runs again; anything else goes in the decision log by its count, and the
window does not open while one is refused.

| `production` secret | What it is | Scope |
|---|---|---|
| `IMPORT_RESERVED_IP` | One reserved IPv4 in `sfo3` (step 1). | Every run's import host is given it in turn. Free while assigned, $0.01 an hour while not. |
| `IMPORT_DO_TOKEN` | A custom-scope DigitalOcean token (step 2). | Droplet create, read and delete; image read; SSH key read; tag create and read (the `tag_name` filter and a Droplet's `tags` need `tag:read`); reserved IP read and update. An expiry just after the window. It is not the DR drill's `DIGITALOCEAN_TOKEN`. |
| `IMPORT_SPACES_ACCESS_KEY_ID` and `IMPORT_SPACES_SECRET_ACCESS_KEY` | A limited-access Spaces key (step 3). | **Read** on `workflow-backups-jonnyton-sfo3` alone, the bucket the nightly backup writes. |
| `IMPORT_EXCLUSION_LIST` | Your principal and every canary owner's (step 4), one a line (`#` starts a comment). They start fresh: backed up, never imported. | none |
| `IMPORT_R2_ACCESS_KEY_ID` and `IMPORT_R2_SECRET_ACCESS_KEY` | The S3 key pair of one Cloudflare API token, made through the API (step 5). | Workers R2 Storage Bucket Item Write on `staging_bucket` and `final_backup_bucket` (the off-site copy), Workers R2 Storage Bucket Item Read on `files_bucket`: it can never write the live files bucket. The reserved IP only; an end date. |
| `IMPORT_CLOUDFLARE_API_TOKEN` | One account API token (step 6). | Account · Queues · Edit (send to the producer bound as `IMPORTS` in `platform/doors/wrangler.jsonc`, add and use the HTTP pull consumer of `dead_letter_queue`), Account · Workers KV Storage · Edit (list `directory` and delete a rehearsal's records). The reserved IP only; an end date. |
| `IMPORT_KEY` | 32 random bytes, base64url (step 7). | The same value as the doors' Worker secret `IMPORT_KEY` |
| `IMPORT_DOORS_API_TOKEN` | One account API token (step 8). | Workers · Editor on the doors' Worker named by `doors` alone (Specified Workers): deleting and listing its secrets. No IP filter (GitHub's runner uses it); an end date. |

**Never give one of them a name another job reads.** Every `production` job reads its
secrets by name from the one environment, so an import token stored as
`CLOUDFLARE_API_TOKEN` would replace the deploy kit's own token in the platform deploy's
apply job.

The steps, on your own computer, with your own `gh` login. `gh secret set <name> --env
production` asks for the value and does not show it, so no value enters the chat or a
command line. **Reserve the IP first:** the job's two Cloudflare tokens are minted against it.

0. **The account id, a repository variable (not a secret).** Cloudflare dashboard → Workers &
   Pages → Account details → Account ID, then `gh variable set CLOUDFLARE_ACCOUNT_ID` with its
   32 hex digits. A variable is shown in logs; the id is not a secret (the deploy logs print
   it). It stays after the window, for `cloud-only-preflight.yml` reads it too.
1. **The reserved IP.** DigitalOcean → Networking → Reserved IPs → Reserve an IPv4 in
   `sfo3`, assigned to nothing. Then `gh secret set IMPORT_RESERVED_IP --env production`
   with its address.
2. **`IMPORT_DO_TOKEN`.** DigitalOcean → API → Tokens → Generate New Token → Custom Scopes,
   named `tinyassets-import-window`, with the scopes above and an expiry just after the
   window. Then `gh secret set IMPORT_DO_TOKEN --env production`. The deploy key
   (`DO_SSH_KEY`'s public half) must be registered under Settings → Security → SSH Keys;
   `census` refuses, naming it, when it is not.
   - *Optional, not built:* `DO_SSH_KEY` is also the production droplet's login key. The
     workflow cannot reach that droplet (it holds no address for it, the pin would not
     match, and the host guard refuses), but a separate `IMPORT_SSH_KEY`, registered in
     DigitalOcean for the import hosts alone, would keep that key off this job. It costs one
     more step here and a one-line change in the workflow.
3. **The Spaces read key.** Spaces Object Storage → Access Keys → Create Access Key →
   Limited Access → `workflow-backups-jonnyton-sfo3` → **Read**. Spaces keys take no IP
   condition and no end date, so it is revoked by hand after the window. Then
   `gh secret set IMPORT_SPACES_ACCESS_KEY_ID --env production` and
   `gh secret set IMPORT_SPACES_SECRET_ACCESS_KEY --env production`.
4. **The exclusion list,** set after the run's `census`, which needs none, and before its
   `bundle`. The old stack's owners that start fresh, one a line
   (`openspec/changes/owner-daemon-in-box/design.md`, "Canary owners"):
   - your WorkOS user id (`user_…`, WorkOS → Users);
   - the core canary's, the Actions variable `TINYASSETS_CANARY_USER_ID` (the
     repository's or the `production` environment's);
   - **the literal line `canary` whenever the census report's `owners.not_authkit` (owners
     whose principal is no WorkOS id) is 1**, as the rehearsal `reh2`'s was: the probe service
     principal's owner, whose box its `/mcp` reaches (`tinyassets/auth/provider.py`
     `CANARY`). At 0 the backup holds no `canary` box: leave the line out. Above 1 it holds
     an owner no line names,
     which `bundle` imports unless it is erased or pending erasure: stop and find whose it is
     first. At 1, if `bundle` refuses the list while the other two lines are right, that one
     owner is not `canary`: stop the same way.

   Then `gh secret set IMPORT_EXCLUSION_LIST --env production`. An empty list stops
   `bundle`, and so does a name that is no owner in the backup, before anything is
   written.
5. **The R2 key, through Cloudflare's API.** The dashboard's R2 token form gives one
   permission to every bucket it names, which would let the key write the live files bucket,
   every user's file chunks. One API token with bucket-level policies cannot. You need:
   - **A short-lived token that may make tokens.** My Profile → API Tokens → Create Token →
     the "Create Additional Tokens" template (User · API Tokens · Edit), with a TTL ending
     today. Delete it after this step.
   - **Three values:**
     - the account id (Cloudflare dashboard → Workers & Pages → Account details);
     - the reserved IP from step 1. A job's container leaves through Docker's default bridge,
       which has no IPv6, and the import host routes through the reserved IP's anchor
       gateway, so Cloudflare sees that address. Never the droplet's: that puts the window
       back on the live host;
     - an end date just after the window, for example `2026-12-31T00:00:00Z`.

   In Git Bash from the repository root, `read -rs` takes the bootstrap token without showing
   it, and curl reads its header from a file descriptor, so the token is in no command line:
   ```sh
   read -rs BOOT
   acct='<account id>'; ip='<reserved IPv4>'; until='<end date>'
   api=https://api.cloudflare.com/client/v4
   auth() { printf 'Authorization: Bearer %s\n' "$BOOT"; }
   groups="$(curl -sS -H @<(auth) "$api/user/tokens/permission_groups")"
   group() { printf %s "$groups" | python -c "import json,sys; print(next(g['id'] for g in json.load(sys.stdin)['result'] if g['name'] == sys.argv[1]))" "$1"; }
   write="$(group 'Workers R2 Storage Bucket Item Write')"
   rd="$(group 'Workers R2 Storage Bucket Item Read')"
   resp="$(python -c 'import json,sys
   w, r, a, ip, t, facts = sys.argv[1:]
   names = json.loads(facts)
   b = "com.cloudflare.edge.r2.bucket." + a + "_default_"
   print(json.dumps({"name": "tinyassets-import-window-r2", "expires_on": t,
                     "condition": {"request_ip": {"in": [ip + "/32"]}},
                     "policies": [
                       {"effect": "allow", "permission_groups": [{"id": w}],
                        "resources": {b + names["staging_bucket"]: "*",
                                      b + names["final_backup_bucket"]: "*"}},
                       {"effect": "allow", "permission_groups": [{"id": r}],
                        "resources": {b + names["files_bucket"]: "*"}}]}))' \
     "$write" "$rd" "$acct" "$ip" "$until" "$(node platform/deploy/facts.ts --import)" \
     | curl -sS -X POST -H @<(auth) -H 'Content-Type: application/json' --data @- \
         "$api/user/tokens")"
   printf %s "$resp" | python -c "import json,sys; d=json.load(sys.stdin); sys.stdout.write(d['result']['id'] if d.get('success') else sys.exit('refused: ' + str(d.get('errors'))))" \
     | gh secret set IMPORT_R2_ACCESS_KEY_ID --env production
   printf %s "$resp" | python -c "import hashlib,json,sys; sys.stdout.write(hashlib.sha256(json.load(sys.stdin)['result']['value'].encode()).hexdigest())" \
     | gh secret set IMPORT_R2_SECRET_ACCESS_KEY --env production
   unset BOOT resp
   ```
   **Confirm, as you mint it, how R2 derives the S3 pair from a token.** This step takes the
   Access Key ID to be the token's `id`, and the Secret Access Key the SHA-256 (hex) of its
   `value`, from R2's authentication docs as recalled. No session here could reach
   developers.cloudflare.com to read them again. Check also that Bucket Item Write lists and
   deletes as well as writes: `stage` puts, `verify` reads answers, `wipe` lists and deletes
   `<run>/`, and `offsite` puts and reads back. If either is not so, stop and say so before
   the rehearsal. A wrong key fails loudly at its first request, with nothing written.
6. **The API token.** My Profile → API Tokens → Create Token → Custom token, named
   `tinyassets-import-window`. Account resources: this account only; the two permissions
   above. Cloudflare scopes them to the account, not to one queue or namespace, so the job's
   own filters are the guard (`wipe` deletes only the run's `o:rehearsal-<run>-` records). Narrow
   it where the form allows:
   - **Client IP Address Filtering:** Is in, the reserved IP from step 1;
   - **TTL:** an end date just after the window.

   Then `gh secret set IMPORT_CLOUDFLARE_API_TOKEN --env production`.
7. **`IMPORT_KEY`, in both places from one value,** in Git Bash from `platform/`, with
   wrangler's own Cloudflare login:
   ```sh
   k="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
   printf %s "$k" | gh secret set IMPORT_KEY --env production
   printf %s "$k" | npx wrangler secret put IMPORT_KEY --config doors/wrangler.jsonc
   unset k
   ```
   Without the doors' copy, the consumer drops every import message. `secret put` deploys at
   once: run it only while the doors serve one version (their Deployments in the dashboard),
   and while no deploy runs. A version uploaded before a secret changes keeps the secrets of
   the version before it, so a deploy running across the put, or across the window's close,
   undoes it; the close itself refuses while the doors are split.
8. **`IMPORT_DOORS_API_TOKEN`.** Manage Account → Account API Tokens → Create Token → Custom
   token, named `tinyassets-import-window-doors`: Workers · Editor, resources Specified Workers
   → the Worker named by `doors` alone (Cloudflare's per-Worker roles, 2026-09-15; Editor
   manages a Worker's secrets), with a TTL just after the window. Then
   `gh secret set IMPORT_DOORS_API_TOKEN --env production`. Confirm, as you mint it, that the
   form scopes the token to that one Worker; if it cannot, stop and say so, rather than hand
   the window a token that edits every Worker.

The final backup bucket (`platform/deploy/platform.json`, `buckets.unbound.final_backup`)
is made by the deploy kit's `dark`, with the other
buckets. **In the window, after its census,** run `offsite`: it copies the final backup the
window's copy was made from (its manifest, archive and every pinned snapshot) there, and reads
each back against the manifest. Keep that bucket through the 14-day hold. **Run it before the
next nightly backup (03:00 UTC), or with the backup timer stopped:** `offsite` refuses once a
newer manifest than the copy's is on the store, and that run's final backup is then copied by
no one (census a new run first).

**A host that fails is still cleaned.** `clean` destroys the run's Droplet once it is held to
its name, tags and kind, even when its set-up never finished, its key tag is not one, or it lost
the reserved IP: that host is never reached, and its disk (the copy) goes with it. It destroys
nothing when the host's own clean refuses, nor any Droplet not so held: delete such a one by
hand (DigitalOcean → Droplets → the `import-window` tag), as the summary names it. The kind is
census's tag `ta-kind-rehearsal` or `ta-kind-window`: clean the window's run with `rehearsal`
false and its confirm, as it was made; a rehearsal-kind dispatch is refused before the host is
reached or destroyed.

**After the admit, before `routes`,** run `close` with rehearsal false and its confirm. It
refuses at once while the run's `bundle` held an owner, excluded or not, whose published app
no door serves after `routes` (`published_app`, its count `held`; founder call 7): no rerun
lifts it, only `untangle/s6-app-serving-3` serving the app and no longer holding its slug. It
passes only when every owner the staging bucket holds an index of, in any run, has its
directory record (admitted) or no index left (discarded by its run's `wipe`). Then it deletes the
doors' copy of `IMPORT_KEY` itself, since a replayed admit is accepted by design, and from then
on the kit's `rotation` runs. An owner left behind is named by run and bundle ordinal, and
nothing is changed. The window stays open, and `rotation` keeps refusing, until it is admitted:
in this run once it verifies, or imported again in a later run and admitted there. A
rehearsal's `close` only checks, after its `wipe`, and keeps the key for the window. Nothing
else deletes the key; if it is ever needed again, step 7's second line sets it again.
**After the window,** revoke everything and leave nothing billing:
- run `clean` for every run, which destroys its import host, and confirm in DigitalOcean that
  no Droplet tagged `import-window` remains (every dispatch's summary names each one and its
  age, and warns past 7 days);
- release the reserved IP (Networking → Reserved IPs → Release);
- revoke `IMPORT_DO_TOKEN` (API → Tokens), the Spaces read key (Spaces → Access Keys), and
  the three Cloudflare tokens (API Tokens), even those that also end on their own date;
- delete the `production` secrets above (`gh secret delete <name> --env production`). The
  `CLOUDFLARE_ACCOUNT_ID` variable stays: it is no credential, and other workflows read it.

## The off-account copy

**Off-account copy (nightly)** (`.github/workflows/offsite-copy.yml`, `deploy/offsite.ts`; d3
§G) copies the files bucket every night at 05:37 UTC to a Backblaze B2 bucket outside the
Cloudflare account, so the loss of that account loses no owner. The bucket holds only
ciphertext and wrapped keys: every chunk and generation is sealed under its owner's data key,
and each generation's root carries that key wrapped under `FILES_KEYRING`, which stays in the
Worker and in `production`. The copy keeps every object at its own key, so a restore is a byte
copy back.

**It is dark until all seven settings below are stored.** Until then each night notes "not
configured" and copies nothing. A night with only some of them fails, naming what is missing,
so store all seven at one sitting. From then on, any error fails the night: a key with more or
less than its capabilities, a bucket without its lock or lifecycle rule, rclone's own failure,
or a check that finds an object missing or different.

| Setting | What it is | Scope |
|---|---|---|
| `OFFSITE_BUCKET` (repository variable) | The B2 bucket's name (step 2) | none |
| `OFFSITE_B2_KEY_ID`, `OFFSITE_B2_APPLICATION_KEY` | The write key (step 4) | `listBuckets,listFiles,writeFiles` on the bucket alone: it adds and hides, and can't delete or read |
| `OFFSITE_B2_READ_KEY_ID`, `OFFSITE_B2_READ_KEY` | The read key (step 4) | `listBuckets,listFiles,readBucketRetentions,readFiles` on the bucket alone: the nightly byte check, the bucket's lock, and a restore |
| `OFFSITE_R2_ACCESS_KEY_ID`, `OFFSITE_R2_SECRET_ACCESS_KEY` | The S3 pair of one Cloudflare API token (step 5) | Workers R2 Storage Bucket Item Read on the `BLOBS` bucket in `platform/files/wrangler.jsonc` alone. No IP condition: GitHub's runners have no fixed address |

The account id is the repository variable `CLOUDFLARE_ACCOUNT_ID` (the import window's step 0).

**The 22 days, and the erasure.** The bucket keeps each version 22 days, locked in compliance
mode from its upload, and its lifecycle rule deletes a version 22 days after it is hidden or
replaced. An erased owner's objects leave R2 at the wipe, and the first night that passes hides
them. So they are gone from the copy by the wipe plus at most a week for the hide, 22 days and
the lifecycle's daily pass: inside the 30 days the erase answer names (`complete_at`), as long
as a night passes at least once a week. Once no night has passed in two (and half a day for a
late schedule), the platform's canary pages (`deploy/offsite.ts` `watch`), with four days left
to fix it: a red night is an alarm, not a breach.

**A mass deletion fails the night, after it is hidden.** A night that hides more than a tenth of
the copy (at least 100 objects) hides them all and then fails, naming the count. Nothing is lost:
each hidden version stays 22 days, and rclone's `--b2-version-at` reads it back. The copy never
holds a deletion back, because an erasure must reach it within the week.

The steps, on your own computer (about $0.50 a month at today's size):

1. **The account.** backblaze.com → Sign Up → B2 Cloud Storage, then Account → Billing → add a
   payment method.
2. **The bucket.** Buckets → Create a Bucket: name `tinyassets-offsite-` and 8 random lowercase
   letters and digits; Files **Private**; Default Encryption **Disable** (the objects arrive
   encrypted); Object Lock **Enable**.
3. **Its two rules.** On the bucket, Object Lock → Default Retention → **Compliance, 22 days**.
   Lifecycle Settings → **Keep prior versions for this number of days: 22**. A compliance lock
   can't be shortened, and nothing under it can be deleted before its time.
4. **The two keys,** with Backblaze's `b2` command line (`pip install b2`) signed in with the
   master key (`b2 account authorize`). The web form's "Write Only" doesn't say whether it
   leaves out `deleteFiles`, so make each with its exact list:
   ```sh
   b2 key create --bucket <bucket> tinyassets-offsite-write listBuckets,listFiles,writeFiles
   b2 key create --bucket <bucket> tinyassets-offsite-read listBuckets,listFiles,readBucketRetentions,readFiles
   ```
   Each prints a key id and a key. Store them with `gh secret set OFFSITE_B2_KEY_ID --env
   production` and `OFFSITE_B2_APPLICATION_KEY` (the write key), and `OFFSITE_B2_READ_KEY_ID`
   and `OFFSITE_B2_READ_KEY` (the read key), pasting each at the hidden prompt. Then sign the
   command line out (`b2 account clear`).
5. **The R2 read key,** through Cloudflare's API, as the import window's step 5 makes its
   key. Use the same checkout with its platform dependencies installed. From the repository root,
   make one read policy with no condition or end date:
   ```sh
   read -rs BOOT
   acct='<account id>'
   api=https://api.cloudflare.com/client/v4
   auth() { printf 'Authorization: Bearer %s\n' "$BOOT"; }
   rd="$(curl -sS -H @<(auth) "$api/user/tokens/permission_groups" | python -c "import json,sys; print(next(g['id'] for g in json.load(sys.stdin)['result'] if g['name'] == 'Workers R2 Storage Bucket Item Read'))")"
   resp="$(python -c 'import json,sys
   r, a, facts = sys.argv[1:]
   print(json.dumps({"name": "tinyassets-offsite-read",
                     "policies": [{"effect": "allow", "permission_groups": [{"id": r}],
                                   "resources": {"com.cloudflare.edge.r2.bucket." + a
                                                 + "_default_" + json.loads(facts)["files_bucket"]: "*"}}]}))' \
     "$rd" "$acct" "$(node platform/deploy/facts.ts --import)" \
     | curl -sS -X POST -H @<(auth) -H 'Content-Type: application/json' --data @- \
         "$api/user/tokens")"
   printf %s "$resp" | python -c "import json,sys; d=json.load(sys.stdin); sys.stdout.write(d['result']['id'] if d.get('success') else sys.exit('refused: ' + str(d.get('errors'))))" \
     | gh secret set OFFSITE_R2_ACCESS_KEY_ID --env production
   printf %s "$resp" | python -c "import hashlib,json,sys; sys.stdout.write(hashlib.sha256(json.load(sys.stdin)['result']['value'].encode()).hexdigest())" \
     | gh secret set OFFSITE_R2_SECRET_ACCESS_KEY --env production
   unset BOOT resp
   ```
   Delete the bootstrap token after this step.
6. **The bucket's name, last:** `gh variable set OFFSITE_BUCKET` with its name. The next night
   copies.

**The first copied nights** show, in the run's summary, both sides' counts and bytes and how
many objects were compared byte for byte.

**The monthly drill.** On the 1st of each month a second night runs at 06:37 UTC and then
drills a restore from the copy (`deploy/offsite.ts` `drill`): every object R2 held when that
night began is downloaded from both sides and compared byte for byte, and the copy is read as a
copy back reads it at the oldest time it takes (21 days back), naming how many objects it would
write, every namespace marked erased left out and the marks read whole. It writes nothing. A
failed drill fails that night's copy job, as a red night does. Dispatch **Off-account copy (nightly)** with `drill` ticked for one by hand.

## A restore from the copy

Mode `copyback` of **Platform deploy** writes back into the files Worker's `BLOBS` bucket the
objects of one owner's namespace that R2 lacks, as the copy holds them now or held them at `at`, a time in the
last 21 days, and never replaces one R2 holds (`deploy/offsite.ts` `copyBack`). Use it when R2
lost an owner's objects: a mistaken deletion, or a restore whose chunks step names chunks
missing.

- **Erasures first.** The namespace is the one the owner's own object names (`restore.source`
  through the operator channel). The doors refuse that for an erased owner, or one being
  erased, so nothing of it is read or written. Then the run reads the erasure marks
  (`e/<ns>`, one per namespace the files Worker deleted on purpose, made before its delete and
  never deleted) from R2 and from the copy, and refuses a marked namespace. It stops, writing
  nothing, when they can't be read, or when the copy at `at` held a mark it no longer holds (a
  night copied a bucket that lost them).
- **Only what the owner's object names.** A chunk or generation no row of it names (one its
  own collection deleted, a redaction's bytes, a pruned generation) is never written back:
  nothing would delete it again. Should a row be collected during the run, the run stops
  after the write, naming how many; then restore the owner (mode `restore`), whose sweep
  deletes them.
- **The restore record first.** Before the first byte the run writes `deploy:offsite:restore`.
  That restarts a `FILES_KEYRING` retirement's gate: dispatch `rotation` for a pass begun after
  it.
- **Not here: a lost object, or any owner after an account loss.** Then no object names a
  namespace, and the run refuses. After an account's loss, use mode `recover` (below); a lost
  object with the account intact is restored from R2 ("A lost object", below).

The steps:

1. **The R2 write key, for this restore alone,** as step 5 above makes the read key, with
   **Workers R2 Storage Bucket Item Write** in place of Item Read, the name
   `tinyassets-offsite-restore`, and an end date: add `"expires_on": "<tomorrow>T00:00:00Z"`
   beside `"name"`. Store its pair as `OFFSITE_R2_WRITE_ACCESS_KEY_ID` and
   `OFFSITE_R2_WRITE_SECRET_ACCESS_KEY`. The run also reads `OFFSITE_BUCKET` and the read key
   the nights use.
2. **Dispatch `copyback`** with `owner`, and `at` (`2026-11-01T00:00:00Z`) for the copy as it
   stood then; none reads it as it stands. A deletion more than a night old is hidden in the
   copy as it stands, so give a time before it. The apply job names the namespace, how many
   objects it wrote, and that each read back byte for byte. Nothing lacking, nothing is written
   or recorded.
3. **Should the owner's database go back too,** dispatch `restore` with a generation of that
   namespace (above).
4. **Revoke the key** (My Profile → API Tokens), and `gh secret delete` both halves
   `--env production`.

Never copy back by hand. A copy back that records nothing lets mode `retire` pass while R2 and
the copy still hold roots under a retiring kid of `FILES_KEYRING`.

## A lost object

An owner the platform admitted whose object lost its state (pending, naming no namespace) is
restored from R2 by mode `restore` (`docs/decisions/untangle-2026-11/r8-lost-object.md`):

1. **Dispatch `restore` with `owner` and no `generation`.** It finds the owner's namespaces:
   every namespace R2 holds (`restore.namespaces`) located from its newest generation
   (`restore.locate`), and names each that names the owner with its newest generation and its
   time, newest first. A namespace naming an owner the directory records erased the doors
   delete whole on the way, its mark first: its owner's erasure never reached it.
2. **Dispatch `restore` again with the generation you choose.** Before the owner is admitted,
   every other namespace naming it is held by the one restored (`restore.hold`), so its erasure
   takes them all. A run cut short goes on when dispatched again.

Mode `erase` of a lost object finds its namespaces the same way first, and refuses while R2
holds one naming it, since its erasure would mark none: restore it, then erase it.

A lost object whose namespace R2 lost too is restored by no mode yet: `copyback` needs an object
that names the namespace, and `recover` would begin every owner (`untangle/r8-lost-copy`,
`tasks.md`).

## A restore after the account's loss

Mode `recover` of **Platform deploy** restores every owner into a new Cloudflare account from
the copy (`deploy/offsite.ts` `recover`; `docs/decisions/untangle-2026-11/r8-locate.md`). No
object names a namespace there, and every erasure record but the marks went with the account.

- **Erasures first.** The run reads the marks as a copy back does, and stops on the same
  refusals. Then, after the restore record, it writes every mark R2 lacks back first, so the
  new bucket holds every erasure again. A marked namespace is never written.
- **Each namespace with a root.** Every other namespace the copy held at `at` and of which it
  held a generation's root is written back whole and read back byte for byte. One with no root
  is left out: nothing could open its chunks. So is one a marked namespace holds (`o/<ns>/h/`,
  another namespace of the same owner): its owner's erasure took it.
- **Held namespaces.** One a written namespace holds is written back with it, but not located
  or begun: the holder's owner holds it again once restored, so its erasure takes it.
- **Its owner, from its own generation.** Each namespace's owner is read from its newest
  generation's header in the files Worker (`restore.locate`, addressed to the platform, a page
  of namespaces a message). One naming an owner this account's directory records erased (one
  erased between a run cut short and this one) the doors delete whole, its mark first, and the
  run says how many. Two namespaces naming one owner stop the run before any restore begins:
  find which is the owner's before you go on. A cycle of holds (a restore from one of an
  owner's namespaces to another under way at the loss) begins its least, which holds the rest.
- **Each owner's restore begun.** `restore.begin` from that generation, so every written
  namespace is named by an object, whose erasure deletes it. The run names each one begun, and
  the `restore` dispatch that carries it on. One the doors refuse or don't answer stops the run
  once the rest are begun, named. Its namespace is first held by the owner's own
  (`restore.hold`): an owner who signed up in the new account before the run is refused (it is
  not empty), and would otherwise hold a second namespace its erasure never took. To restore
  it from that one, dispatch `restore` with that namespace's generation: its pin holds it by
  the owner's own, and its wipe the owner's own by it. Keep the new account's maintenance gate
  closed (`ordinary`: none) until `recover` begins every owner: an owner erased before a run
  again is erased by it, but only once that run comes.
- **Before it, no night.** A night refuses to copy a bucket that lacks a mark the copy holds,
  copying nothing (`copy`): the sync would hide every mark. So the nights stay red in the new
  account until `recover` has run. Run it at once.
- An erasure begun in the day before the loss is not yet in the copy
  (`r8-account-loss.md` item 6).

The steps:

1. **A dark deploy of the new account,** then the copy's settings and keys for it, as above,
   and the R2 write pair of step 1 of "A restore from the copy".
2. **Dispatch `recover`,** with `at` before the loss (none reads the copy as it stands). It is
   cut short past 20 minutes of asks, or by the job's 50, or stopped: dispatch it again with
   the same `at` (with none, the time its restore record names). Once the marks are back a
   night copies again and hides in the copy what R2 does not hold yet, so the copy as it
   stands then lacks it. What R2 holds is not written again, and a begin asked again answers
   as it stands.
3. **Dispatch `restore`** for each owner the run names, with the generation it names.
4. **Revoke the write key,** as step 4 above.

## Registrations you make by hand at the providers

Each source's redirect URI is its own callback, as the doors derive it (`connect.ts`,
`redirectFor`); a key exchange's provider takes any callback.

| Source | Redirect URI to register | How the provider matches it |
|---|---|---|
| `openrouter` | nothing to register | any callback |
