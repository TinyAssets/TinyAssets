The clean-sheet platform's remaining work (ADR-032 to ADR-037). This file holds only what
isn't built. An item is ticked in the PR that lands it and then shrinks to one line, kept only
where something cites it: the code, the specs, the ADRs and the PRs hold how it was built. The
text before this cut, with every slice's as-built record and review rounds, is
`git show de098f01a:openspec/changes/clean-sheet-platform/tasks.md`.

Pointers: `d2 B<n>` is fix B<n> of the untangle's wave-2 log,
`docs/decisions/untangle-2026-11-wave-2.md`, and `d2 §X` a section of it; `d3 §X` is a section
of the untangle's log of the whole remaining build (2026-11-11),
`docs/decisions/untangle-2026-11-remaining-build.md`, and `list3 P<n>` a problem in that build's
`plan` review; its R1–R8 are not lane R's PRs R1–R9, whose R5 is `R5r`. An id with a colon,
such as `d2:N56`, is a problem in a listing those logs cite.
§10 is the order of the work; §9 is the cutover window; the founder's open questions are at the
end.

## 1. Verify the unverified facts

- [x] E2B p50/p95 resume for a 1 GiB sandbox, measured live: p95 706 ms, so E2B stays
  (`e2b-resume-measurement.md`). What is still unmeasured is §10 step 2.

## 2. Doors and identity

- [x] 2.1 The doors Worker (`platform/doors`): the binder, our authorization server, the MCP
  door, `/api` and the owner surface.
- [x] Live AuthKit wiring: WorkOS User Management (`doors/src/oidc.ts`), set up by the deploy
  kit. The stage's first sign-in is its live proof (§10 step 8).
- [x] The owner's sign-in and session cookie, owed by 3.5 (the binder; `owner/src/sessions.ts`).
- [ ] DNS, routes and deploy: mode `routes` hands the doors `identity.json`'s `routes` (d3 §J1:
  the doors take `app*` and `api*` in place, as `mcp*`, and the old proxy is left with no
  route), then the handles canary (Fact 11). Every existing connector re-authorizes once, since
  the issuer moves from AuthKit to `https://tinyassets.io`. Built, not run
  (`platform/deploy/deploy.ts`, `platform/deploy/checklist.md`); it runs in the window (§9).
- [x] `/hooks/inbound`: capability URLs, and shared apps as data (`doors/shared-apps.json`;
  `doors/src/inbound.ts`, `owner/src/inbound.ts`).
- [x] Owner admission and erasure: the `admission` row, and `admissionSet` from the platform
  caller alone (`owner/src/admission.ts`).
- [x] The key store (`owner/src/keys.ts`, `keys/list`).
- [x] Owed by 6.1: the file door's bytes, streamed by the binder (`doors/src/file-bytes.ts`).
- [x] The owner app, served by the doors at `/app` (`doors/app/`, `doors/src/pages.ts`).

## 3. Owner object

- [x] 3.5 Policy, grants and sessions (`owner/src/policy.ts`, `grants.ts`, `sessions.ts`).
- [x] 3.6 The schedule: one table, run as jobs on the Agents SDK Lifecycle queue
  (`owner/src/schedule.ts`).
- [x] Append-only migrations from the first deploy: the locks (`owner/migrations.json`,
  `sandbox/migrations/`), their kit and command line (`ci/kit/locks.ts`) and the deploy kit's `lockRefusal`.
- The owner's action decision, which waited for the gateway's binding gate ADR-034 removed,
  is R5's (d3 §N), its slices in §10 step 4.

## 4. Gateway

- [x] G1 `platform/gateway`: the keyring, sealing, the OAuth exchanges and raw forwarding.
- [x] G2 The owner side: model connections and spend (`owner/src/connections.ts`, `usage.ts`).
- [x] G3 The connect doors (`doors/src/connect.ts`) and the source records (`platform/sources/`).
- [x] G4 The egress door, the sandbox's identity, its charge and its network document
  (`doors/src/egress.ts`, `owner/src/egress.ts`, `gateway/src/meter.ts`,
  `contract/src/api-rules.ts`). Its live probes are §10 step 8.

## 5. Agent

- [x] Erasure's order: mark, end every run, wipe. The erasure door closed the crash window
  with the directory's outside record (`doors/src/erase.ts`, `owner/src/erasure.ts`).
- [ ] H2 live, narrowed to code mode (`platform/deploy/h2-probes.ts`), first on the live stage
  (§10 step 8), since code mode ships off until it passes (the founder, 2026-11-21;
  `untangle-2026-11/founder-answers.md` call 10; `codemode-off.md`): its probe owners turn it
  on in their own policy first, and its pass alone turns it on by default (`CODEMODE_DEFAULTS`
  and `CODE_MODE_OFF`, changed together). It probes a script past its
  interrupt budget against the Worker's `cpu_ms`; one owner's script computing to its budget against
  another owner's; whether `exchange` calls count as subrequests of the owner object or of the
  code mode Worker; whether a script whose caller waits runs 10 minutes of tool calls back to
  back, no clock of ours ending it, and whether the owner object's limit on one invocation then
  binds; whether a script whose caller leaves stops (the owner Worker's log); and, while a
  script loops tool calls, whether a revoke, an owner app read and the alarm reach the owner object promptly and the script's next call is refused (in
  workerd every other call starved, other owners' objects too); and eight scripts at the VM
  memory cap at once, each ending by its own value or memory alone (`fact15-caps-2.md`).
  Mode `h2` is cutover-only (d3 §A5).
- [ ] 0c (live, slice L): the dark deploy. The first `dark` ran and stopped at the sandbox
  Worker; the migration lock holds its `first_deploy`. What is left is the dark redeploy of the
  untangled build (§10 step 7).

## 6. Files and sandbox

- [x] 6.1 The trusted file plane: the manifest in the owner's object and the files Worker
  (`owner/src/files.ts`, `platform/files`). Its create-once put on the live bucket is still
  unprobed: §10 step 7.

## 7. Wakes and outside agents

- [x] Wakes and doorbells (slice W): wake kinds as data (`contract/wake-kinds.json`), one
  doorbell (`owner/src/wakes.ts`, `gateway/src/doorbell.ts`), MCP Events at the MCP door
  (`doors/src/events.ts`). By choice, not built: a verification cache (each subscribe verifies
  again) and retries of a `5xx` (the wake settles failed; the next change rings).
- [x] Slice BRAIN, the doors half of the shared brain (`doors/src/instructions.ts`,
  `contract/apps.json`, `platform/plugins/`).
- [ ] **Owed by BRAIN, live**, on the stage (§10 step 8). Proof is observed tool calls and
  `writer` values, never an agent's say-so; the user only connects, signs in and answers.
  1. **DCR on** (`DCR_ENABLED: "true"`). For each `dcr` app (Grok via Cursor's backend, Gemini,
     Muse, Cursor) the founder's first connect is refused and logged once as `dcr_refused`, with
     its `client_name` and `redirect_uris`. Record those in `apps.json` with the date, and
     redeploy. Confirm Claude's and ChatGPT's CIMD hosts and redirects in their first grant rows
     (`vendor_verified` 1).
  2. **MCP-first onboarding** (`ui-test`, Claude.ai, a fresh account): "help me plan this
     week", then "what can you do?". Pass: `/workspace/USER.md` is read first; the task is
     done, then the onboarding questions come in one message; `USER.md` gains the answers and
     `Onboarded:` with Claude's client as `writer`; "ChatGPT" gets its `connect_url`.
  3. **The second vendor:** ChatGPT connected; a fresh conversation that needs the profile reads
     `USER.md`, runs no onboarding, and `agents_list.apps` shows both.
  4. **Write-back and check-first, both ways:** a nonce preference said in A is a new `USER.md`
     version with A as `writer`; B, asked without naming TinyAssets, calls `search` or `fetch`
     first and uses it. Then B to A.
  5. **Collision:** A and B make the same board item by one key: one `doing` row, and the other
     reports it taken.
  6. **The offer, once:** Claude offers an unconnected Grok once, with `connect_url#grok`, records
     it in `USER.md` and never offers again; a no records "Don't suggest connecting grok".
  7. **Goals:** a nonce outcome told to ChatGPT becomes a `status: draft` goal page and a board
     row naming it; a fresh Claude.ai conversation reads the goals index first and sets
     `status: stable`.
  8. **Layer ablation** (20 prompts each: direct, indirect, negative): connector only, with
     instructions, with the plugin. Record the check rate, false triggers, the approval prompts
     each write-back costs (`file_append` against `file_edit`), and whether claude.ai shows the
     `instructions`. This step sets the instructions' wording (d3 §A9).
  9. **By the founder's hand:** Grok Bot, Meta Muse, Claude Duet and Gemini, steps 2 to 6 each,
     once step 1 has recorded their redirects.
  10. **Codex CLI and Claude Code locally**, two agents on one repository: claims keyed
     `repo:<name>:<area>`, one `doing` row, and the other stops.

## 8. Founder live test

- [ ] The founder's own test, last on the live stage (§10 step 8), with a stage account: the founder's
  main account never signs in to the stage and starts fresh at the cutover (d3 §H). Fixes land
  in the new stack only. It covers what only a real account shows:
  - a completed sign-in on each vendor, and how long a real sign-in with 2FA takes, which sets
    Claude's 600 s bound if that is too tight (`limits-audit.md`);
  - Gemini loading its `{system}` settings on a run past the sign-in;
  - onboarding writes `SOUL.md` and `USER.md`; "remember X" lands in knowledge and is recalled
    on another engine; a brief the agent made posts to the owner's room with main; a main
    agent finds the knowledge with `search` and `fetch` (ChatGPT deep research, `ui-test`);
  - a wake-up pasted for a really registered main agent;
  - a sandbox-down drill.

## 9. Cutover window

The window is d3 §D steps 10 to 15, in this order. What the cutover deletes, edits, moves and
takes down is `platform/cutover.json`, the cutover's manifest in its three phases (d2 B24,
d3 §A10), held to the tree by `ci/guards/cutover.test.ts`.

- [ ] **The importer** (`import_research.md`; `platform/import/`, run on each run's disposable
  import host from the verified backup copy). It is deleted in the cutover's deletion change,
  with everything of the import window, as the manifest lists it.
  - [x] 1. The census (`census.ts`, #5461).
  - [x] 2. The bundle builder (`bundle.ts`, #5461).
  - [x] 3. The owner object's import doors (`owner/src/import.ts`, #5475).
  - [x] 4. The doors' import consumer (`doors/src/import/`, #5475).
  - [x] 5. `importCheck`, `importDiscard`, and the job's `verify`, `wipe`, `admit` and `dlq`
    (#5477).
  - [x] 6. The deploy kit's route record and mode `handback` (#5467).
  - [ ] 7. A dark rehearsal under `rehearsal-` names, measured, verified and wiped (the founder
    approved it on real data, 2026-11-07). Its runner is built: **Import window (manual)**
    (`import-window.yml`, slices 7a to 7e, #5479, #5486, #5487, #5488, #5490). `census` and
    `bundle` may run once the credentials are right; `stage`, `verify`, `wipe` and `admit` wait
    for the untangled build's dark redeploy (d2 §G3) and run on the stage (§10 step 8). It also
    owes:
    - the time a discarded object takes to be evicted, measured and written into the window's
      steps, since a re-import before then answers `busy`;
    - the window's credentials, made as a founder step (`platform/deploy/checklist.md`, "The
      import window's credentials"), and the Spaces read key, already asked (d3 §E7);
    - the dead-letter reader's limit noted: a message returns about 100 times before the pull
      consumer's `max_retries` drops it.
  - [x] 8. Onboarding tells imported owners what came across (#5463). The text is in the
    importer's README, out of the starter (d2 B20).
- [ ] **Step 10. Backup, census, off-site copy.**
  - Before it opens: `ci/guards/rules.ts` owes the cutover guard nothing (`manifest-content.md`),
    no row of `docs/commitments.md` is owed (`commitments-table.md`), and no manifest entry is
    marked `anchors`. The window's gate (`platform/ci/window.ts`) refuses while any is: the
    founder's run of it, before Stripe or the old stack is touched, opens the window
    (`checklist.md`), and the real census runs it first, before any host, as the runner's
    backstop inside the open window (`window-owed-check.md`).
  - The old platform's billing is turned off as the window opens (off without its Stripe
    secrets); every open Checkout Session completes or expires and its webhook is applied; then
    Stripe's endpoint (`/app/billing/webhook`) is disabled. No paid subscription exists (the
    founder; d2 B13), and a billing door is later work (§10 step 19).
  - The old stack stops taking requests, deletions included, until `routes` (`live:` the
    founder, once Stripe's endpoint is disabled: `gh workflow disable deploy-prod.yml`, then
    on the droplet `sudo systemctl stop daemon-watchdog.timer tinyassets-watchdog.timer`, then
    `sudo docker stop tinyassets-tunnel`; `checklist.md`, "The
    old stack stops taking requests before the window's backup"; `i-deletion-withhold.md`).
  - Every box asleep with its snapshot published, read from `owner_volumes` on the droplet
    until it holds no work the census counts (`pending_work`; `checklist.md`, "Then every box
    sleeps"); then the full backup by hand, then the census on that copy. Any paid owner or
    Stripe id it counts is raised before the window, and any edge case (digest-only
    tombstones, live capability URLs, unacked mail, an owner past 30,000 entries) stops it
    loudly and goes to the founder (the founder, 2026-11-07). The window is not announced. The
    exclusion list and tester B are owed from the old stack's records and
    `docs/host-actions.md`.
  - Mode `offsite` copies the final backup to `tinyassets-final-backup` and reads each object
    back against its manifest (the founder, 2026-11-09).
- [ ] **Step 11. `bundle`, `stage`, `verify`, `admit` with its deletion check.**
  - The deletion jobs compared (d3 §C4, list3 P28): the old stack's deletion jobs, finished or
    not (`tinyassets/broker/deletion_records.py`, read from the off-host authority, never a
    backup copy), against the run's bundles, by each `admit` itself, right before it
    (`i-deletion-compare.md`, `i-deletion-withhold.md`). An owner whose job was made after the
    copy is discarded (still `pending`) and withheld before any owner is admitted.
  - `verify`, which holds every imported owner's check to its bundle, runs here, while
    `IMPORT_KEY` is still set (list3 P27).
  - `admit` admits each verified owner (`tierSet`, `admissionSet`, each suspension, the `o:`
    record). One failed owner blocks every admit; going on without it is the founder's call.
  - The founder's and the canary's owners start fresh (the founder, 2026-11-04): their old data
    is exported, kept privately and proven saved (Fact 13), never imported, and their new owners
    are admitted empty. The old canary stays provisioned until the switch, since
    `deploy/deploy_fail_safe.sh` refuses a data-moving deploy without it.
- [ ] **Step 12. Manifest phase 1:** `IMPORT_KEY` removed, since a replayed admit is accepted by
  design, by the window's `close` alone, once every owner it staged is admitted or discarded
  (`i-window-close.md`); and R1, `deploy-worker.yml` deleted, so no routine deploy of the old
  proxy takes routes back (d3 §J1: the proxy ends with no routes). The live stage's entries are
  done and taken out before the window opens (step 8's end).
- [ ] **Step 13. `routes`, the handles canary, the platform's canary.** `identity.json`'s `host`
  is already `tinyassets.io` (d3 §H). Mode `routes` keeps its route record, then hands the
  routes over; the manifest disables `uptime-canary.yml` (d3 §J2), whose old canary scripts the
  platform's canary replaces rather than reworks (list3 P29). Verify: the handback's plan job
  (read-only); the control record opened for the probe owner (tester B) alone, through the
  operator path (the canary mints its own key for it each run, no key stored:
  `untangle-2026-11/canary-key.md`); and the free-tier key connected to it;
  the platform's canary with `full`, then armed (`PLATFORM_CANARY_TOKEN`). If verify fails,
  before the hold ends: `--mode handback --record <id>`, the old stack restarted on its
  untouched volumes, then `handles-canary.yml`. Writes made on the new platform since `routes`
  are lost unless exported (decided at verify).
- [ ] **The public `/connect` page,** right after `routes`, in the site-at-the-cutover PR
  (d3 §C6 F2): the page itself is the doors' (`identity.json` `apps_page`, built from
  `contract/apps.json` with the host's MCP door, one section per app; `fix/connect-page-host`,
  `untangle-2026-11/connect-page.md`), so the site's `/connect/` links or redirects to it
  rather than rebuilding a copy.
- [ ] **Step 14. The gates opened through the operator path's `control` mode** (d3 §G): canary
  owners, then everyone.
- [ ] **Step 15. Manifest phase 2, the deletion** (Direction 5): two or three PRs in one window,
  each under GitHub's 3,000-file limit and proved by the manifest's dry run (d3 §F5). It
  deletes the old stack, the import window above, the old stack's workflows (`dr-drill.yml`
  among them), its docs, rules and specs, and `docs/retiring/`: the old map and the whole Shape
  registry, S36 among its rows (#5975).
  - **Old tests leave with their code** (Direction 6): `tests/` whole, as the manifest lists
    it, once the process's tests it holds are carried out to `scripts/tests/` (the manifest's
    moves). None is skipped, quarantined or rewritten to pass. A
    structural guard (`scripts/ci_structural_guards.py` `GUARDS`) goes only once this line names
    its platform replacement or the decision that retires its principle: each of the 40 is
    named in `untangle-2026-11/b24-dry-run.md` item 6. `tests.yml` loses
    `select`, `structural-guards`, `required-tests-shard`, `affected-tests` and
    `heavy-tests`; `required-tests` keeps `platform-tests`, `platform-sizes`, `platform-app` and
    `process`.

## 10. The remaining work, in order (d3 §D)

### Process first: priority over every step below (d3 §B5)

Each in its own PR, taking the next free slot, never behind product work; the product lanes
keep running (the untangle skill's "Process first", founder 2026-11-15).

- [x] P2 in order (d3 §F4; `untangle-2026-11/p2-review-gate.md`):
  - [x] the verdict posted as a `COMMENT` PR review on the commit read, as the App's `review`
    check reads it, and each decision one new check run, never an edit of one (an edit
    GitHub refused had left a red "could not decide" on #5656); ADR-038 drafted
    (`untangle/p2-review-gate`);
  - [x] the check seen green on a real PR (`live:` #5658's head and its merge group
    `54668a171`, then #5659's, each from its PR review);
  - [x] `review` required: `docs/ops/merge-queue-ruleset.json`, with `required-checks.test.ts`
    holding a check an App posts to the workflow named for it, and `enqueue-merge.yml`
    listening to it (`untangle/p2-review-required`; `untangle-2026-11/p2-review-required.md`);
  - [x] the founder's `PUT` of that file (`live:` host-actions "Pin the context"): ruleset
    24065294 read back on 2026-11-21, requiring `Diff scope declared`, `required-tests`,
    `invariants` and `review` from App 5634948, with classic protection's required checks
    cleared (`untangle-2026-11/p2-receipt-delete.md`);
  - [x] a verdict counts only from an account that can push (GitHub's permission read, from
    every grant), and a permission it cannot read is no verdict, never a pass; lands before
    the receipt goes, which would let a read-only member's `APPROVE` pass alone
    (`untangle/p2-review-writers`; `untangle-2026-11/p2-review-writers.md`);
    - [x] its `live:` proof: `review` run 44020160475, the first after #5666 merged, decided
      #5667's merge group `dcfd9df870ae` as `APPROVE: reviewed at this head`, with the
      permission read working (`p2-review-writers.md` item 9);
  - [x] the receipt half deleted, from `land/7`'s `66d29f032` where it still applies, with
    ADR-038 accepted, superseding ADR-015's review line (`untangle/p2-receipt-delete`, after
    the `PUT`'s read-back): auto-merge alone queues the PR, so `enqueue-merge` goes, and its
    drift check moves to auto-enroll, which arms every PR at open
    (`untangle-2026-11/p2-receipt-delete.md`).
- [ ] P6, process code in one place, research first: the scripts' tests beside them, the queue
  helpers reading the platform legs, d3 §B8's three checks decided and §B9's three workflows
  measured, and the review module named for what it holds now, the review check and the
  Untangle check, with the host's landing script told (`untangle-2026-11/p2-receipt-delete.md`):
  - [x] the module is `scripts/review_checks.py`, the hotfix holds its own read of the
    check, every script a workflow names is held to exist, a lost duration stops
    `budgets.mjs`, and §B8 is decided (`untangle/p6-process-code`;
    `untangle-2026-11/p6-process-code.md`);
  - [x] the process tests beside their scripts, held by the tamper rule, and the process
    leg's watchdog 6x its slowest run (`untangle/p6-tests-beside`;
    `untangle-2026-11/p6-tests-beside.md`);
  - [x] queue-freshness and rerun-cancelled-checks deleted on their measured runs
    (`untangle/p6-queue-deletes`; `untangle-2026-11/p6-queue-deletes.md`);
  - [x] main-red and queue-attempts reading the ruleset and the jobs, not the old suite
    (`untangle/p6-queue-helpers`; `untangle-2026-11/p6-queue-helpers.md`).
- [x] P7's builder page: the untangle skill's "How this project uses it" and
  `docs/reference/executable-gates.md` hold the briefs' rules; `README.md` and
  `CONTRIBUTING.md` point at them (`untangle-2026-11/p7.md`).
- [x] P7's workflow headers, list3 T12 (`untangle-2026-11/p7-headers.md`).
- [x] P8's rest and P9's "can go now" list: the always-red watchers, the callerless scripts,
  the root leftovers, the OpenSpec prompts' copies, `setup-secure-merge-gate.sh`, the finished
  changes, `ideas/`' leftovers, the Windows hook and pre-commit installer (`untangle/p9-now`;
  what stayed and why: `untangle-2026-11/p9-now.md`).
- [x] P9: the archive and the 72 old changes no test claims an id of go, their readers
  re-pointed at main's last commit holding them, and `check_shapes.py`'s `adr-has-spec` with
  them (`untangle/p9-cleanup`; `untangle-2026-11/p9-cleanup.md`). The 13 whose ids the old
  suite's tests claim go in the window with `tests/` and `test-shape-prune.yml`
  (`platform/cutover.json`; founder, 2026-11-21: nothing is built before the cutover that it
  deletes).
- [x] `slow-tests`, which collected no test, left the ruleset and the classic branch
  protection (the founder, 2026-11-16, d3 §E4), then its job went (`untangle/slow-tests`,
  from `land/3`; `untangle-2026-11/slow-tests.md`).
- [x] The required checks' names are held four times: the ruleset, the classic branch
  protection, `docs/ops/merge-queue-ruleset.json` and `enqueue_merge.py` `REQUIRED_CHECKS`,
  and nothing ties them. One source, researched first (`untangle/required-checks`; found by
  `untangle/slow-tests`): the file; the job names and `enqueue-merge.yml` are held to it,
  `enqueue_merge.py` reads it and stops while the live rules differ; the classic copy goes
  with a host-actions row (`untangle-2026-11/required-checks.md`).
- [x] `required-tests shard 2/6` took 24 to 27 minutes of its 30-minute watchdog on
  whole-surface merge groups, and `required-tests` reported 26 to 29 minutes after the start,
  against the queue's 35: a stale durations table put both eight-minute root proofs on it.
  Each venue is packed on its own by a table refreshed from whole-surface runs only, so the
  slowest shard's tests take 569 to 621 s, about 15 minutes of job (`untangle/shard-2-time`;
  found by `untangle/required-checks`; `untangle-2026-11/shard-2-time.md`).
- [x] Whether the Python legs need cover for a runner five times slower before the cutover
  deletes them: no packing fits one (a 477 s case and the image build, 62 minutes at five
  times), and #5646's calibration is Vitest's only. Decided: no cover and no research, since
  nothing is built for the old suite that the cutover deletes (the founder, 2026-11-21;
  `untangle-2026-11/passes-after-cutover.md`); the `process` leg, which stays, has 8 minutes,
  6x its slowest run (`untangle/p6-tests-beside`; `untangle-2026-11/p6-tests-beside.md` item 6).
- [x] `main_red.py` `REQUIRED_JOB` and `queue_attempts.py` `AGGREGATE_JOB` name the Tests
  aggregate by its job name, and nothing ties them to `tests.yml`: a rename leaves main-red
  reading no job (`untangle/aggregate-name`; found by `untangle/required-checks`).
- [x] An owed item may name a `process/` or `land/` branch as well as an `untangle/` or `fix/`
  one: `review_checks.py` `_NAMES_FIX_RE` (P7's review).
- [x] The oracle image builds on the root `Dockerfile`'s digest-pinned base, read from there,
  and retries a busy registry (a 429, 5xx or stall: merge group run 44079286405) up to four
  times. `queue_attempts.py` no longer counts a job that stopped before any test ran
  (GitHub's own step, or the venue's `NO_TEST_RAN` line), which had cost #5678 a counted
  removal and #5471 its handoff (`fix/oracle-pull-retry`;
  `untangle-2026-11/oracle-pull-retry.md`).
- [x] The recorders are CI's, so a PR's build stops waiting on local recorder and suite runs:
  `platform-recorders`, a leg of `tests.yml` under `required-tests`, compares base and head in
  four shards on every pull request and merge group whose diff touches a `platform/` file but prose, and
  fails a recorder that differs unless the body's `Recorders-Differ:` line names it. Builders
  and reviewers run typecheck, the touched tests, the guards the change can break and their
  mutations, and push a draft early (`process/ci-recorders`; `untangle-2026-11/ci-recorders.md`).
- [x] Every slow runner failed tests at their budgets in suites the PR did not touch: its speed
  was read from its best round, against a reference never measured, and the 5 s floor did not
  scale. The calibration reads its median round, every budget scales with it, and the
  reference and the figures are measured from CI's reports (`untangle/ci-timeouts`;
  `untangle-2026-11/ci-timeouts.md`).
  - [x] ~~`sandbox.test.ts`'s look before the runtime ceiling waits on the host's clock: one
    test stalled 5.9 s on a usual runner, three fail under load (`untangle/sandbox-look-clock`).~~
    The three under load were the runtime's own looks, now out of the run on the tests' fake
    clock, and `:2048`'s 3 s wait is gone (#6087; `untangle-2026-11/sandbox-look-clock.md`).
  - [x] ~~`sandbox.test.ts`'s look tests stall to their timeout on CI ("renews on the last numbers
    read when the record is malformed", "is armed again when a look fails, before the edge"), not
    shown to be that race: found and fixed before a repeat fails the 5 s floor its budget now
    is (`untangle/sandbox-stall-1005`).~~ Workerd froze beside the guards' template files, in
    both (a wait on Node under either is not shown, and none is left in an own object's call
    past its test file's first: `untangle-2026-11/workerd-node-wait.md`); no
    wait in the look is shown to hang; the guards run in their own leg, unproven, its proof owed
    (#6089; `untangle-2026-11/sandbox-stall-1005.md`).
  - [x] ~~`budgets.json` re-measured over three merge-group runs (`live:` three after #6085) and
    the factor set from their usual runners' variance; again right after the cutover, whose
    edit leaves `ci/guards` a deleted test's figure (`untangle/budgets-remeasure`).~~ Every
    figure re-measured from three merge-group runs and the factor 4 to 2.75; a guard holds the
    file to one measurement; `platform-tests`, `platform-checks` and `platform-sizes`' watchdogs
    are 30, the queue's ceiling, where 6 x their slowest is more
    (`untangle-2026-11/budgets-remeasure.md`).
  - [ ] `budgets.json` re-measured right after the cutover's run, whose edit leaves `ci/guards`
    a deleted test's figure (`untangle/budgets-after-cutover`).
  - [x] ~~The memory legs and the doors' browser test keep workerd's storage on the runner's
    disk, which their time bounds (the memory legs' scaled by CPU alone, the browser test's
    fixed) do not cover, as the Vitest runs' did until `untangle/ci-runner-drift`
    (`untangle-2026-11/ci-runner-drift.md`) put theirs in memory (`untangle/legs-storage-memory`).~~
    Their storage is in the run's temp folder, chosen first (`legFolder()`, `startDoors()`),
    so in memory on Linux; no bound changed (`untangle/legs-storage-memory`;
    `untangle-2026-11/legs-storage-memory.md`).

### Step 1. Now: B25, T0b, E2

The u3 PRs, C1 and P1 have landed (#5493 to #5499), with E1, E3, S0, S1 and T0.

- [x] B25, the code mode Worker's rename (d2 B25), with d3 §O2's fixes (#5506).
- [x] T0b, the kit's binding pass-through and its guard against host secrets (d3 §M6, #5510).
- [x] E2, re-applying a live lease's network (d3 §M2, #5509), with d3 §O1's fixes,
  which take in `SandboxStart.tokens.egress_token` (d3 §M3) and `owner/src/egress.ts`'s stale
  "5-minute" and "until the sandbox slice applies it again", with the specs' copies (d3 §I, §M).

### Step 2. Research and measurements

The research for B23, B4, the operator channel, the stage, R5 and B13 is decided: d3 §K, §G, §H,
§N and §J.

- [ ] E2B resume after days paused: a paused throwaway started now (75 minutes measured,
  `sandbox-probe.md`), then 14 and 30 days, which sets how often an owner signs in again, and a
  resume with 5–10 GB of scratch (d3 §C8, list3 P15). The probe is `e2b-pause-probe.yml`
  (`start` once, `check` at 14 and 30 days, then `cleanup`); ticked at the 30-day result. It
  runs alongside and does not gate the cutover: the cutover is done when the build is done
  (the founder, 2026-11-12).
  - Started 2026-11-12 20:55 UTC (run 43305055943): `small` `ixht089rvnrcl1yty661z`, paused in
    194 ms; `scratch` `ib3ngrmhs5jv82f0mzj9j`, 5 GiB written in 24 s, paused in 589 ms.
  - Due: on or after 2026-11-26 20:55 UTC, `check` with `ids: ib3ngrmhs5jv82f0mzj9j` only, so
    `small` stays paused unbroken; on or after 2026-12-12 20:55 UTC, `check` with no ids, then
    `cleanup`, and the result into `sandbox-probe.md`.
- [x] Durable Object regional availability reviewed against Cloudflare's status history
  (d3 §C8; ADR-032; `durable-object-regions.md`). The regional incidents confirm errors in
  Western Europe and North America; the owner measurements it still needs are the next line.
- [ ] Per-region owner availability (`durable-object-regions.md`, its review): the canary checks
  one owner in one location, so an incident where other owners live raises no alarm, and
  ADR-032's two-region trigger has no per-region series. Research first (canary owners placed
  by location hint, or Cloudflare's per-location analytics for the owner namespace), then
  build it with the canary's keyed checks, which wait for `routes`.
- [x] The vendors' wake pages re-read (d3 §C8, list3 P16; `untangle-2026-11/wake-pages.md`):
  MCP Events states no plan tier (Work chats and dots; the live test tries a personal paid and a
  Business account); Grok's routine webhook confirmed, its host still unpublished; Muse has no
  wake API; `wake-kinds.json` and `apps.json` corrected.

### Step 3. This re-cut, P3, the manifest's inventory

P3 and P5 landed in #5504: no ritual body lines, no 8-file cap, the tamper check reads the
platform's tests, and `platform/deploy/` is release-critical (d3 §B2–§B4, §B7).

- [x] `.agents/activity.log` deleted (#5505).
- [x] The manifest's inventory: every path in the repo that goes, is edited or moves, and every
  live object (d3 §A10; `untangle-2026-11/b24-manifest.md`).

### Step 4. The lanes, lane T, lane R, R5, the comments and tests passes, the re-check

- [ ] The wave-2 lanes (d2 §D): lane O (O1–O5) is left, unblocked since C3 and C4 merged; the
  merged lanes' owed items and d3 §A's changes:
  - [x] B3 after T1, on the cleaned constructors (d3 §A2, §K1), as `o1_research.md`'s option (b′):
    per-module `DoorNeeds`, four widening proofs, `untangle/o1` to `o1d`
    (`docs/decisions/untangle-2026-11/o2.md`, "B3's shape").
    - [x] `untangle/o1`: `door.ts`, the placement in `Bodies`, `Archive` in `ownerStores`, the
      row step `seeded`, the tiers kept at the bind, `call.scope`, the leaf modules on
      `DoorNeeds` (`untangle-2026-11/o1.md`).
    - [x] `untangle/o1b`: the four proofs, the policy stores, the guard cut
      (`untangle-2026-11/o1b.md`).
    - [x] `untangle/o1c`: files, collections, ledger, import (`untangle-2026-11/o1c.md`).
    - [x] `untangle/o1d`: runs, launch, signins, restore; `OwnerState` deleted
      (`untangle-2026-11/o1d.md`).
  - [x] B4: the door table generates the prototype methods at module load (d3 §K4). Its generator
    reads the table one way: `contract/requests.ts`'s own `tableRows()` beside `doorTable()`
    goes (lane O; C2). Built in O2 (`untangle-2026-11/o2.md`).
  - [x] B4's contract half (`o2.md` item 9), in two PRs:
    - [x] `untangle/o2b`: `OwnerDoors` written by the generator from the table, and the services
      guard's name and arity checks as type facts (`untangle-2026-11/o2b.md`).
    - [x] `untangle/o2c`: `contract/doors.json` split from `owner/doors.json` (the runner's
      steps), the door map written by the owner (`untangle-2026-11/o2c.md`).
  - Owed to lane O by merged PRs, one line each:
    - [x] S8: the owner adopts `served()` (`s8.md`). Built in `untangle/o-owed`: every owner read
      of a CLI record is `servedRecord`, and of one that signs in, `signsIn` (`o-owed.md`).
    - [x] S9: `LiveRun`'s `lease_id` and `epoch` through `RunHost.stop` (`s9.md`). The ids were
      O1d's; `untangle/o-owed` deletes `LiveRun`: `liveRuns` answers ids, `Runs.holds` the
      lease check (`o-owed.md`).
    - [x] C4: the object parses `#bind` and `egress.ts:330` `sandboxBinding` with `BINDING_PARSERS` (O3).
      Built in `untangle/o3`: each door's binding parsed by its kind's parser, by the kinds its
      caller takes (`CALLER_BINDINGS`), and the egress copy gone (`untangle-2026-11/o3.md`).
    - [x] O2c: `caller` `none` (`owner/doors.json`) beside `UNBOUND_DOORS`, held equal by
      `stepProblems`, goes with B5's `none` binding kind, `untangle/o3` (`o2c.md` item 7). Built:
      the two steps name no caller, and the runner's `none` is `UNBOUND_DOORS`' (`o3.md`).
    - [x] C5b: `owner/guards/config.test.ts` `controlOnly` (`c5b.md`). Built in
      `untangle/o-owed`: the owner's top level is a kit `CONFIG`, `CONTROL` held by binding
      name (`o-owed.md`).
    - [x] X1: B10's literal guard over every folder, `untangle/o4c` (`o4b.md` item 6). Built:
      `deploy/guards/literals.test.ts` reads the live names from `facts.ts`; its permanent
      exceptions are its own `KEPT`, each with its reason (`untangle-2026-11/o4c.md`).
    - [x] X1b: the deploy tests and founder checklist use the configured resource names
      (`untangle-2026-11/x1b.md`).
  - [x] B12's end-of-hold list: `routes`' handover, `handback` and `h2` are on the manifest's
    hold phase, and mode `probe` is deleted, the stage's first sign-in doing its job (d3 §A5,
    §H; `b24-manifest.md`).
  - [x] B12 reshapes only the modes that stay: already built by X3 (rows, typed steps, the
    per-Worker data, the reporter) and X6 (the plan artifact); no mode but through the row
    table, and nothing of d2 B12's list left (`b24-dry-run.md` item 5).
  - [x] V2-H1's `CONNECTION` goldens re-sealed (#5543; `gateway/src/keyring.ts:58`). Built in
    `untangle/o-keyrings`: the goldens sealed again by their own commit's code for a connection
    id, and the gateway's binding takes the owner's connection ids, a doorbell's its own
    `wake.<SUBSCRIPTION_ID>` (`o-keyrings.md`).
  - [x] B14's keyring half, decided (`x5.md` item 10): not built. `scripts/platform_setup.py`,
    its tests and `deploy.test.ts` "takes the keyring the founder's setup makes" are on the
    manifest's cutover list, so the deletion PR takes them together (`o-keyrings.md`).
  - [x] B22's sweep doorbell half (O5; d3 §I). Built by R7 (`r7-rotation.md` item 4), the
    comment by #5509 and the deadline test in `gateway/test/forward.test.ts`; proved in
    `untangle/o4c` by a mutation (`o4c.md`).
  - B24: the whole cutover's manifest, in three phases, with its dry-run job (d3 §A10). Its
    platform Workers are entries in the deploy kit's `retired` list (`deploy/platform.json`),
    the one remover of a platform Worker (d3 §O2).
    - [x] Inventory the founder's one-time setup and its readers (`b24-setup-inventory.md`).
      The cutover manifest lists the form, tests, workflow and documentation changes. The
      founder's WorkOS and installed review App recovery instructions live in `docs/host-actions.md`.
    - [x] `untangle/b24-manifest`: the rest of the repository inventory, every root, workflow,
      script, doc, spec and live object, with carry-outs (`b24-manifest.md`).
    - [x] `untangle/b24-dry-run`: the dry run (`ci/dry-run.ts`, `cutover-dry-run.yml`), the
      dependencies it found declared, and each structural guard's platform replacement or
      retiring decision (`b24-dry-run.md`).
  - B26: the specs and docs follow the code, and a check that every path and identifier the
    specs name exists (d3 §C7). It reads a platform comment's "ported from `tinyassets/...`
    at <commit>" as history, which stays (`b24-manifest.md` item 1).
  - Lane O: the owner setting, off by default, that stops agent-to-agent mail past a chain
    depth (Fact 15; the coordinator, 2026-11-12, below).
  - [x] Lane G's first PR: `MISTRAL` derived from `COMPLETIONS` in `contract/src/api-rules.ts`,
    with G-H11 and G-SP5 (d3 §O5): one per-API table (`g1.md`).
- [x] Lane T: T1 on the owner before B3, T2 on the doors after D3, T3 the egress memory leg
  (d3 §K1, §K2).
  - [x] T1, the owner's tests at production's numbers through the object's one wiring, twelve
    PRs, T1a to T1e (#5515 to #5588; `t1c.md`).
    - [x] T1's last edges: the owner tests' five B23 entries in `owner/guards/rules.ts`
      (connections, export, gateway-support, holds, runs-authority), each through its Worker's
      front door (`t1-owner-edges.md`).
  - T2, the doors' tests through the owner's front door, four PRs (`t2.md`, `t2b.md`, `t2c.md`,
    `t2d.md`):
    - [x] T2a: the owner an auxiliary Worker behind the owner gate, every reach into its object
      gone, and the doors' test `OWNER` (C2b) typed as the doors' env types it; 13 of the 20
      B23 entries in `doors/guards/rules.ts`.
    - [x] T2b: the doors' real entry, its sign-in the live one by config against a fake AuthKit
      (`d2:N49`, `N50`, `N53`), and with it T1c-b's `owner-erasures-recorded` queue: the
      owner's erasure queue consumed by the doors' own entry; one B23 entry.
    - [x] T2c: the last six B23 entries, the doors' `OWED` empty: a doors test asserts an owner
      refusal by its code and the owner's suite holds the reason; `ERASE_CONFIRM` and
      `BODY_BYTES_MAX` in the contract; the fake sandbox in `ci/`; `d2:N52`, `N84`, `N85`
      (`N89` was already gone).
    - [x] T2d: the table doors' answers typed from the contract, not by hand: `callDoor` and
      `ownDoor<D>` answer `DoorAnswer<D>`, the 13 answers the doors' tests read are `DoorTypes`
      entries that `OwnerDO implements OwnerDoors` holds to the owner's, and the two #5657 left
      (`sandboxRung`, `restoreRelease`), which nothing reads, are gone.
  - [x] T3, with the egress memory leg's move: `GATEWAY_KEYRING` required
    (`gateway/src/keyring.ts`), as T0b left it (list 6, item 6i). The leg runs the real doors
    and gateway bundles (`gateway/memory/`, `npm run test:memory -w gateway`), and the
    metered path's tree is gone before its encode, which the leg found held (`t3.md`).
  - [x] A CI runner 4.5 to 5 times slower than usual fails tests at their budgets, past the
    budgets' factor of 4 and the watchdogs' 3, and `search-cpu`'s host CPU bound with them: the
    runner-variance rule (`untangle/budgets-variance`, #5640's review; `budgets-variance.md`).
- [ ] Lane R, the operator path and recovery: its nine PRs as d3 §G orders them, before real
  data arrives (d3 §F3). Its `sweep` carries the key rotations: a new kid active, then
  `owner.rewrap` (or `owner.reseal`) for every owner until a pass answers `left` 0 for every
  owner, and only then the old kid removed from `FILES_KEYRING` (or `GATEWAY_KEYRING`), no
  sooner than the off-account copy's versions under it expire (`r7-sweep.md` item 10;
  `r7-rotation.md`).
  - [x] The rotation's PR 1 (`r7-rotation.md`): `dataKeyRewrap` answers `{rewrapped, roots,
    left, kid}`, a changed root and a restore's hold counted in `left`, never refused; and
    `gatewayReseal` `{resealed, left, kid}`, resealing doorbell subscriptions' blobs
    (`wake_callbacks`) too, since an idle one otherwise broke at a gateway kid's retirement;
    the operator ops `owner.rewrap` and `owner.reseal`.
  - [x] The rotation's PR 2 (`untangle/r7-rotation-driver`): kit mode `rotation` over the
    directory's owners with its progress record in CONTROL, and mode `retire` with the
    founder's words, for `FILES_KEYRING` only after a second pass begun `KEEP_DAYS` + 1 days
    after the first copy night that followed the first (`r7-rotation.md` item 6;
    `r7-rotation-driver.md`).
  - [x] An imported owner whose admit never ran keeps its data and no `o:` record after the
    window, so no rotation reaches it: the window's `close` passes only when every bundle index
    the staging bucket holds, of any run, names an owner the directory lists, and the real
    window's pass alone deletes the doors' `IMPORT_KEY`, so `rotation`'s refusal holds until
    then (the founder's B, `r7-rotation-driver.md` item 8; `untangle/i-window-close`,
    `i-window-close.md`).
  - [x] A restore from the off-account copy between a `FILES_KEYRING` rotation's passes puts
    old-kid roots back and restarts the copy's expiry, so `retire`'s gate is read from that
    night (`r7-rotation-driver.md` item 11, `untangle/r8-retire-gate`): `retire` reads the copy's
    restore record (`deploy:offsite:restore`) and draws the gate from the first pass that swept
    and began after it, and needs no second pass (`r8-retire-gate.md`).
  - [x] R8, restore from the off-account copy and its monthly drill
    (`untangle/r8-copy-restore`): every write from the copy into R2 puts the restore record
    before its first byte, in the kit's concurrency group (`r8-retire-gate.md` item 3), and
    every erasure the copy can't show is applied before any owner is restored (`r4.md`
    item 13): mode `copyback`, one owner's namespace as its own object names it, so the doors'
    erasure records refuse an erased owner first, and only the objects a row of it names
    (`restore.names`), so nothing its own collection deleted comes back; and the monthly
    drill, read-only, on the whole bucket (`r8-copy-restore.md`).
  - [x] An erasure record that survives the account, option A (`r8-copy-restore.md` item 5):
    the files Worker marks each namespace it deletes on purpose (`e/<ns>`, no personal
    identifier) at the erasure's start and before its first delete, and nothing deletes a mark; every copy back reads the
    marks from R2 and the copy first and refuses a marked namespace, loudly when they can't be
    read, and the monthly drill reads them whole (`untangle/r8-account-loss`,
    `r8-account-loss.md`).
  - [x] Every owner after an account loss, restored from the copy: `locate` (part 0's header
    owner, read in the files Worker through its `FilesLocate` entrypoint, the operator op
    `restore.locate` addressed to the platform) and mode `recover`, the marks written back
    first and each unmarked namespace with a root written back, located and its owner's restore
    begun in the same run; and a night refuses to copy a bucket lacking a mark the copy holds,
    so no night before `recover` hides the marks (`r8-account-loss.md` item 7;
    `untangle/r8-locate`, `r8-locate.md`).
  - [x] No erasure misses an owner's namespace its object does not adopt: the files Worker's
    mark and delete take each namespace one holds (`o/<ns>/h/<held>`), `recover` holds a
    namespace whose owner is live by that owner's own (`restore.hold`) and begins none another
    holds, and `owner.admit` refuses an owner the directory records whose object is pending
    (`untangle/r8-erased-orphans`, `r8-erased-orphans.md`).
  - [x] A lost object, the account intact: the unmarked namespaces whose roots R2 holds
    located, the one naming `--owner` taken, then mode `restore` from it, every other one
    naming it held by the restored one; a live owner restored from a namespace it holds; and a
    located namespace whose owner is erased erased (`r8-account-loss.md` item 7, `r8-locate.md`
    item 7, `r8-erased-orphans.md` item 8; `untangle/r8-lost-object`, `r8-lost-object.md`).
  - [x] An erasure of a lost object marks nothing (its object and no restore record name a
    namespace): mode `erase` finds its namespaces first, and refuses while R2 holds one naming
    it, until it is restored (`r8-lost-object.md` item 8; `untangle/r8-lost-erase`).
  - [ ] Live, on the stage: a copy back of a rehearsal owner's namespace with a day's R2 write
    key, then its restore (`live:` after `untangle/r8-copy-restore`).
  - [ ] Live, on the stage: a rotation of each keyring through `retire` on a rehearsal owner
    (`live:` after `untangle/r7-rotation-driver`).
  - [x] `restore.wipe`, a live owner brought to pending and empty for a restore, the
    generation to restore pinned first, since a fresh generation's finish prunes every older
    unpinned one (`r5r.md` item 14). Restore (#5587) and owner migration 10's pin (#5589) landed;
    the wipe landed as #5607.
  - [x] Owner migration 11's pin PR, after `restore.wipe` merges (`r5w.md` item 9): #5608.
  - [x] The sweep's rotation counts a restore record's `gen` and `fresh` (a wiped or failed
    restore's object knows neither), or does not finish while any owner is held
    (`r5w.md` item 14): #5616, then counted in `left`, so a pass never ends while any owner
    is held (`r7-rotation.md`).
  - [x] Owner migration 13's pin, after the generations' sweep merges (`r7-sweep.md` item 5):
    with `owner.state` (`owner-state-op.md`).
  - [x] A restore's unnamed chunks swept: those the owner put after E have no row in the
    restored object, so nothing collects them. Two restore steps under the hold, between
    `chunks` and `clear`: `names` (every `file_chunks` row's name from `FILES.chunkNames`, in a
    Bloom filter sized for the file index's most chunk rows, one row) and `sweep`
    (`FILES.listChunks` from the last name, each name the filter says no row has deleted by
    `deleteListed`; a false positive leaks at most about 1% of them until erasure); owner
    migration 14, its pin after (`r-restore-chunks.md`, `untangle/r-restore-chunks`).
  - [x] Owner migration 14's pin PR, after the restore's chunk sweep merges
    (`r-restore-chunks.md`, `untangle/r-restore-chunks-pin14`).
  - [x] A restore's kept generations' chunks kept from early collection: the files plane
    collects early only garbage the newest generation does not name, so the fallback a
    restore loads can lose a chunk and its restore fails at its chunks step (`r5w.md`
    item 11): #5611.
  - [x] A generation's restorability by what a restore stages: `log_bytes` counts every image
    the log appended, but a restore stages only the last per key, so an owner rewriting hot
    rows (`model_spend`, `runs`, `collection_clock`) during a base pass is refused a
    generation that would fit; the capture keeps the staged size, an owner migration
    (`r-fallback-chunks.md` item 5, `untangle/r-log-staged-bytes`): the capture's peak of
    each key's last line at a segment's end (`log_staged`), the restore's own count failing its
    log step past `LOG_BYTES`, owner migration 15 (`r-log-staged-bytes.md`).
  - [x] Owner migration 15's pin PR, after the staged count merges (`r-log-staged-bytes.md`,
    `untangle/r-log-staged-bytes-pin15`).
  - [x] A restore across a migration (`r-restore-schema.md`, `untangle/r-restore-schema`): a
    generation of an older schema brought forward by each migration's declared form
    (`FORWARD`; 10–16 change no exported table, so schema 9 on restores; 7 and 9 refused,
    named), the schema recorded at begin (`owner_restore.schema`, `source`), one check failing a
    restore a migration lands under, `restoreWipe` refusing a pin it could not load,
    `restorableAt` and `adopt` reading the generation's schema; owner migration 16.
  - [x] Owner migration 16's pin PR, after the schema restore merges
    (`untangle/r-restore-schema-pin16`).
  - [ ] Live, on the stage: a rehearsal owner pinned, wiped and restored, its check equal,
    proving a synced write outlives the wipe's reset in production (`r5w.md` item 2;
    `facet-probe.md` Q8 never sampled it).
  - [x] `owner.erase`, the email route's erasure (the site's `/account`, the Play Data safety
    answers): mode `erase` asks it only with `--confirm erase-<owner>`, and the doors begin the
    owner's own erasure for an owner the directory signed up (`owner-erase-op.md`).
  - [ ] Live: `owner.erase`'s first real use, the founder's call for each request; the stage's
    end uses the owner's own door (d3 §H).
  - [x] `owner.state`, mode `owner`'s before and after: a `reserved` owner door `ownerState`
    (admission, reasons, tier, storage used) and its op in `OPERATOR_OPS`, unblocked since
    T1c merged (`r3.md` item 9).
  - [ ] The off-account copy's first live nights, after the founder's Backblaze steps
    (`checklist.md`, "The off-account copy"; `r4.md`), and not before the canary alarms on a
    missed copy night (step 5; lane X): `KEEP_DAYS` keeps the 30-day erasure promise only
    then (`deploy/offsite.ts:112`). The dark bucket copied and checked;
    rclone hiding with a key that lacks `deleteFiles`; an object deleted in a rehearsal
    namespace hidden in B2 and still among its versions; a night past the deletion limit
    hiding every deletion and then failing;
    a one-day lock and the lifecycle rule together deleting a hidden version once the lock ends.
- [ ] R5, where an action is decided (d3 §N): its six slices (`r5_research.md` §6), after B25
  and alongside lane O.
  - [x] P-shape: the policy's `actions` table and `contract/acts.json`, the doors' rows naming
    their act, a rule nothing could see refused at write; the old rule tables, `spend` and
    egress `ask` deleted; the default document and its digest anew, with owner migration 6
    (#5531; its pin, #5537).
  - [x] P-decide: the decide function and its receipts bucket; `action_request` cards and the
    once-approvals (bounded, generation-bound, swept); the owner's approve and refuse doors;
    the decide step in the runner, from the rows' `act`; a rule's `agent`, with the agent id's
    rule moved to the contract (`untangle/r5-decide`; `r5-decide.md`).
  - [x] Owner migration 17's pin, after P-decide merges: rode `untangle/r5-resume-hooks`.
  - [ ] P-decide's receipts in the export: `action_receipts` joins it with the first migration
    that builds a forward form (`schema.ts` `FORWARD`; `r5-decide.md` item 5,
    `untangle/r5-receipts-export`).
  - [x] P-resume: an approval starts the conversation's resume run; Claude's `tool_deferred`
    stop matcher in its record's `events`; a held call's digest bound to its run's
    conversation; owner migration 18 (`untangle/r5-resume-hooks`; `r5-resume-hooks.md`).
  - [x] Owner migration 18's pin, after P-resume merges (`untangle/r5-resume-pin18`).
  - [x] P-hooks: the hook helper and the run-scoped decide door; the `decide` block in
    `sources/src/schema.ts` and the five records (Kimi's holding none); the runner writes the
    root-owned files only when needed, and runs the start check; the honest note (d3 §N5):
    `policyRead` gives each rule where it holds and where it can't (`holds_at`,
    `not_enforced`), from `acts.json` and the engines' records. No engine defers: a held call
    is refused with its card on every CLI. The hook's address is only its root-owned file's,
    nothing the agent writes reaches its process, and no settings layer the agent writes is
    loaded beside it (`r5-hooks.md` items 13 and 14). After the
    protocol's expand (`untangle/r5-hooks-speaks`) (`untangle/r5-hooks`; `r5-hooks.md`).
  - [x] P-import: the census of non-default `entries`, `spend` and egress `ask` (read-only);
    the mapping, the old defaults written explicitly (d3 §N7), and the archive file
    (`policy.json`); the notice's words as data (`import/notice.json`). A spend cap refuses
    its owner (`policy_spend`) until its mapping is built from the census's numbers, if it finds
    any (`untangle/r5-import`; `r5-import.md`).
  - [ ] The notice's words approved, or rewritten, by the founder, before the real window
    (`live:` founder_batch item 6; `platform/import/notice.json`, nothing sent).
  - [ ] Later, only if an owner's rule needs it: hold-on-sync for `paths`, and asking for a
    host through web-fetch hooks.
- [ ] The comments pass and then the tests pass, one PR an area (d2 §E steps 4 and 5). The
  owner area's pass also takes its two spies that watch a class's prototype, though neither
  makes a call refuse (`owner/test/bodies.test.ts` `Files.prototype.begin`,
  `owner/test/proofs.test.ts` `Sessions.prototype.extend`). Only the parts already built
  before 2026-11-21 land before the dark redeploy; every area or part not yet started runs
  after the cutover ("After the cutover" below; `untangle-2026-11/passes-after-cutover.md`).
  - [x] The two owner regressions in list 6 item 9 now use the FILES service gate: a
    chunked agent definition changes during a run's admission, and the erasure's namespace
    delete fails before the wipe (`codex/owner-front-door-tests`;
    `untangle-2026-11/owner-front-door-tests.md`).
  - [x] `platform/sandbox/`, both passes in one PR, with `s2:N51` and the sandbox's own
    swallowed errors and retries decided (`untangle/pass-sandbox`;
    `untangle-2026-11/pass-sandbox.md`).
  - [x] `platform/files/`, both passes in one PR, with the area's list2 items and its own
    swallowed errors decided, and four checks that could never fail made to (the r2-keys
    guard's builder, prefix and exemption rules; the root rewrap's etag) (#5679;
    `untangle-2026-11/pass-files.md`).
  - [x] `platform/codemode/`, `platform/sources/`, `platform/starter/` and `platform/plugins/`,
    both passes in one PR for the four small areas, with the source records' three attack
    files made one and fifteen words of their credential and endpoint patterns that no test
    held made to fail (`untangle/pass-small`; `untangle-2026-11/pass-small.md`).
  - [x] `platform/gateway/`, both passes in one PR, with the area's list2 items and its own
    swallowed errors decided, the fake's twelve dead commands gone, and three checks that
    could never fail made to (the doorbell's echo bound, two OAuth redirect checks, a misfit
    plaintext at open) (`untangle/pass-gateway`; `untangle-2026-11/pass-gateway.md`).
  - [x] `platform/doors/`, both passes in one PR, with `d2:N56` and `d2:N57` decided and the
    app-files guard held to what the doors serve (`untangle/pass-doors`;
    `untangle-2026-11/pass-doors.md`).
  - [x] `platform/owner/`, part 1: the comments pass on `src/` and its config, and the tests
    pass's items decided, its two prototype spies kept with their reasons
    (`untangle/pass-owner`; `untangle-2026-11/pass-owner.md`).
  - [x] `platform/owner/`, part 2: the comments of `test/`, `guards/` and `memory/`, and of the
    four sources R5's hooks change once they land; the constant pins and `write-gate`'s pinned
    helper text; the spec's `CODE_ANSWER_MAX`; the swallowed errors and retries
    (`untangle/pass-owner-2`; `pass-owner.md` §4). Done (`pass-owner.md` §6) but for the four
    sources and the comments of `memory/` and of the guards but two, which part 3 owes there.
  - [x] `platform/ci/` and `platform/deploy/`, both passes in one PR for the two areas (one CI
    run), with the two ci checks that could never fail removed (the memory legs'
    `--expose-gc` text, which their header comments held) (`untangle/pass-ci-deploy`;
    `untangle-2026-11/pass-ci-deploy.md`).
- [ ] d2's problem index, with decisions for the swallowed errors (`d2:N56`), the retries
  (`d2:N57`) and `s2:N51` (d3 §A11).
  - [x] `d2:N56` and `d2:N57`, each item kept with its reason (`untangle/pass-doors`;
    `pass-doors.md` §3).
- [ ] The re-check loop (d2 §E step 6): each item below and each one
  `python scripts/review_checks.py --owed` lists done (a PR's new owed items go in its decision
  file, none here; `owed-in-decisions.md`), every `owed` list empty but the passes' items
  "After the cutover" holds, the layer guard with no exceptions, nothing worth fixing left,
  behaviour unchanged.
  - [ ] `sandbox/runner/runner.ts` `safeSignedIn` logs why a status check failed
    (`pass-sandbox.md` §4).
  - [x] `contract/src/sync-ignore.ts` `wildcard`, with no reader since `s2:S95`, deleted
    (`pass-sandbox.md` §2).
  - [x] A renewal waits for its runs' answers: the Worker gives `renew-wait` its own now as the
    deadline (`control.ts` `#renew`), and `tell` waits for an answer only to it, so no run's
    posts are drained before the pause, as `runner.ts`'s `Job` intends. Research the answer's
    bound first (`pass-sandbox.md` §2). Done: `RENEWING_MS` past the Worker's now, 700 ms,
    and never past `endAt` less the longest pause (#5680; `untangle-2026-11/renew-deadline.md`).
  - [ ] `runner.ts` `RunState.renewing`, written for the tests alone, dropped with the next
    state format (`renew-deadline.md` §4).
  - [ ] With the next change to the probes bundle: `sources/src/catalog.ts` `bundledRecords`,
    a pass-through of `RECORDS`, deleted, and `check.ts`'s `HOSTED_USE` made the one list
    `schema.ts`'s `HostedUse` is typed from (`pass-small.md` §2).
  - [ ] `gateway/src`'s surface only its tests use goes: `Hold`'s pool (every caller passes
    `gatewaySlots()`), `weighedBody`'s and `readHeld`'s nullable `hold`, the doorbell's `send`,
    `meter.ts` `sentHeaders` (its source-record check to `sources/`), and six exports nothing
    reads (`pass-gateway.md` §3).
  - [x] An overloaded owner object is answered as a contract refusal on each surface: today
    `doors.ts` `serve` answers it plain text, `429` with its own `Retry-After: 1`, the egress
    door's included, whose callers read `{error: {code, message}}` (`pass-doors.md` §3;
    `untangle/doors-overloaded`). Done: `refusalOf` reads it as `object_overloaded`
    (`untangle/recheck-doors-e2b`; `recheck-doors-e2b.md`).
  - [x] E2B's lifecycle events in one list: the kit registers `deploy.ts` `E2B_HOOK.events`,
    the doors handle `doors/src/e2b-hooks.ts` `TYPES`, and nothing holds the two equal; one
    list in the contract beside the hook's path (`identity.json`) (`pass-ci-deploy.md` §2;
    `untangle/e2b-hook-events`). Done: `contract/src/identity.ts` `E2B_HOOK_EVENTS`
    (`untangle/recheck-doors-e2b`).

### Step 5. What the cutover needs that the lanes don't hold (d3 §C)

- [x] The operator path's minimum: lane R's channel, `control` and `owner` (d3 §C2; `r3.md`),
  and `owner.state` (`owner-state-op.md`).
- [x] The manifest's dry run green (d3 §A10): every leg, the typecheck and the process leg on
  the manifest's tree (`tests.yml`'s `cutover-dry-run` jobs; `b24-dry-run.md` item 2). It
  runs on every PR, in the merge queue and hourly, and `required-tests` needs it, so a change
  that makes what stays need what goes cannot merge (`dry-run-required.md`,
  `dry-run-queue.md`).
- [x] The platform's canary and one alert path, as d3 §J2 and §J3 design them (R6; X5,
  `x5.md`). Live from `routes` (§9 step 13).
- [x] The E2B team's ceiling, told before it is reached (founder, 2026-11-28: "we will need
  a way of knowing when we hit this limit so we can upgrade then"): each start reads E2B's
  running count (`X-Total-Running`) against the control record's
  `sandbox_concurrency_ceiling`, the one place the two meet, and the sandbox line
  (`sandbox/src/slots.ts`) pages the founder through `contract/canary.json`'s pager at 80% and
  at 100% of it, and at once when E2B refuses one more running sandbox (its `429` with no
  `Retry-After`), each again daily while it holds and at once at a raised ceiling, on the pager
  queue the doors send (`doors/src/pager.ts`). The canary's alarm reads
  neither the live record nor the refusal (`untangle-2026-11/sandbox-ceiling-alert.md`).
- [ ] The canary's alerts for what is only log lines today (list3 P18):
  `sandbox_renewal_refused`, `sandbox_runner_mismatch`, `sandbox_move_stuck` (a template move
  that failed three tries in a row, `untangle-2026-11/template-move.md`), `exceededMemory`
  (`sandbox_waiting` at the ceiling pages: the item above) and the owner object's struck-lane
  loop: Lifecycle's error line each memory-limit strike ("memory-limit reset (strike n/Infinity"),
  a job retried every 300 s for good, since the object's breaker never seals
  (`untangle-2026-11/lane-purge.md`, `untangle/log-line-alerts`; `exceededMemory` does not see
  it). The sandbox Worker's
  three can page on its pager queue (`PAGES`), with no log reader; `exceededMemory` and the
  strike line are in Cloudflare's Workers logs, and reading them needs a
  read-only Cloudflare token (Workers Observability Read), not the deploy token. E2B's credit
  and spend have no API. (The off-account copy's alarm past two nights is built: `x7.md`.)
- [x] The deletion-jobs step before `admit` (§9 step 11; d3 §C4).
  - [x] `deletions` checks current off-host requests against the original owners of the
    run's bundles (`i-deletion-compare.md`).
  - [x] Withhold and discard the matching pending owners before admitting any: each `admit`
    reads the requests itself and takes its check once; the old stack stops taking requests
    before the window's backup (`live:` §9 step 10), and `routes` hands them to the doors
    (`i-deletion-withhold.md`).
- [ ] The site at the cutover, one PR (d3 §C6 F2): the site reads `identity.json`,
  `contract/apps.json` and `profiles.json`; the `/connect` page sent to the doors' (§9); the
  privacy and account-deletion pages corrected, in the founder's copy; its old public-read
  surface gone or rebuilt on a platform door (`founder-answers.md` call 18); the developers
  page's handle table and Python source path, the old stack's, rewritten. Its links to the
  deleted specs went before the window, so the window's gate can open. The site's tests, build
  and link check now run on every pull request (job `site`), and its build and link check in the
  dry run, on the cutover's tree. The check allows the static export to name the repository only
  with the strings `lib/site.ts` makes, each a path of main the tree holds, or the repository, a
  pull request or a release asset, and core-js's two bundled links; it fails on any other text
  naming the repository, GitHub or a tree route, on markup that runs, rebases or embeds a link,
  on a character reference React does not write and on a script the site's build does not
  write (`untangle/site-spec-links`, done: `site-spec-links.md` decision 3).
- [x] The mark's source is `WebSite/brand/mark.py`; the cutover manifest lists the old copy
  and the retired tray and onboarding exports and checks (d3 §C6 F4, `site-mark.md`).
- [ ] The live stage's four PRs (d3 §H), in order, as cut in `untangle-2026-11/stage.md`: the
  zone and the host, the egress host out of the identity so the pair is the same bytes on the
  stage (`untangle/stage-zone`); the kit at a host under the zone (`untangle/stage-routes`); the
  host `stage.tinyassets.io` (`untangle/stage-host`); the host back (`untangle/stage-end`).
- [ ] The two app stores' dashboards checked for anything we must follow up (a review in
  flight, an auto-release, a testing-track deadline, a policy form); the founder's sign-in
  (d3 §F2).
- [ ] **Placement: where the agent runs when** (founder, 2026-11-28: "the most impaortant
  entire point of the cut over"; ADR-040; `untangle-2026-11/placement.md`). Its first PR
  changes stored shapes, so the block lands before the window's backup. The places, in order:
  the vendor's own agent on the user's subscription, the user's device, and our sandbox last.
  Each lane runs the untangle skill and carries its own decision file.
  - [x] ADR-040, Fact 15 as sandboxes, this re-cut, and the records' terms read again by place
    (`untangle/placement-adr`).
  - [x] PL1, the stored shapes before real data, one owner migration: `CredentialKind`
    `vendor_login` (no place in the name), `runs.place`, `engine_signins` keyed `(engine,
    place)`, each record's verdicts keyed by place (ADR-040 decision 9), `TierNumbers.sandboxes`
    and admission by sandboxes, a run past them waiting (it absorbs
    `untangle/runs-wait-message`), and
    `Runs.#place` named `sourceLabel`; `limits-audit.md`'s tier row and the site's plans copy
    in the same words; the owner policy document's `places` table, whole: its schema,
    keyed by agent name, its check keeping `sandbox` last in any order, restrictions kept
    with the name through a delete, rename or recreate, and grants (a key pin, a fallback, a
    pin to a subscription the sandbox can run) cleared when the agent's `agent.json` is gone,
    a rename away included, with a notice to the owner of what went and what stays;
    `agent.json`'s `credential` and `connection` retired, refused `agent_file_invalid` with
    the owner's pin named, and with them the owner app's form fields that write them
    (`doors/app/app.js`, "Runs on" and "API key connection") and their end-to-end test
    (`doors/test/app.e2e.mjs`); the starter names neither and the importer maps none, and the
    stage's own `agent.json` files that name either get that loud refusal, acceptable before
    real data (`untangle/place-shapes`, done: `place-shapes.md`).
  - [x] PL2, the rule: `contract/placement.json`; `choose` reading PL1's `places` table
    (`order`, `default_places`, each agent's `places`, the `sources` pins and the `metered`
    fallbacks); `agent.json` `needs`; each wake record's `can`, and
    `contract/place-kinds.json` for the device's and the sandbox's; `choose` over `(source,
    place)` for the main agents and the sandbox, every subscription before any metered
    source, a key only by the owner's policy (a fallback when no plan can, a pin, or one
    "Move to…"), and an agent's move to a newly connected subscription announced; `due`; a
    limit reached waits or moves to another subscription. Its tests drive the owner object
    as a user would: an agent.json naming `pi` with a Claude plan connected and a fallback on
    runs on the plan; a run that writes its own agent.json never makes a key run; a key's
    model named with no policy runs on a connected plan, and with no plan connected waits
    with the offer; a policy order with the sandbox not last is refused, and one without it
    accepted; a fallback agent moves to a new subscription with its notice, and a pinned one
    stays; a kill switch with no fallback waits, and with one takes the key; a run that
    renames a device-only agent away and recreates its name, and a run that deletes and
    recreates it, each leave it device-only, never in the sandbox; a deleted agent's key pin
    and fallback are gone for the recreated agent of its name, with the owner told; a rename
    away clears the pin, as a delete does;
    `preview` and the notices name the place; the starter's instructions per place, with the
    steer of ADR-040 decision 5. It merges `untangle/strongest-ranking` (call 4: the same
    function and ranking file), after `untangle/main-agent-definition` (`untangle/place-rule`,
    done: `place-rule.md`; the main places' hand-off, `due` and each wake record's `can` are
    PL7's, "Move to…" PL9's, a limit reached `untangle/vendor-limit-move`'s).
  - [x] PL3, the runner split into its core (invocation, projection, sync, frames, the session
    store) and the sandbox shell (root, users, `lockDown`, envd), recorders equal, after #5857
    (`untangle/runner-core`, done: `runner-core.md`).
  - [x] PL4, the device door: pairing by a device code approved in the owner app, a `device`
    key kind on ADR-028's keys, the doors' `/device` socket to the owner object's hibernating
    socket, presence, the link's frames down it, and revoke settling the device's runs
    `unknown` (`untangle/device-door`; `device-door.md`).
  - [x] PL5, the device runner: the device shell over the core, as the user, in a workspace
    folder; its bytes fetched by digest; sign-in status only; `session_paths` sync and each
    engine's cross-place resume probed; `away` and the outbox flush; a device run's lease, and
    the egress-host doors admitting a device key plus the run's secret under it; the commands
    down the link, each with its caller; the owner's rules on the device, editable there, as
    the app says (`untangle/device-runner`, the research and the core's hook half; then
    `untangle/device-run`, `untangle/device-egress`, `untangle/device-shell`,
    `untangle/device-hooks`, `untangle/device-sync` (with `-2`, `-3` and
    `untangle/device-case`, as `device-sync.md` splits it) and `untangle/device-install` (with
    `untangle/device-signin`, `untangle/device-node` and `untangle/device-capacity`,
    as `device-install.md` splits it), as `device-runner.md`, `device-run.md` and
    `device-shell.md` split it). Done with `untangle/device-capacity` (`device-capacity.md`),
    the last branch it names.
  - [ ] PL6, the desktop app before the cutover (founder, 2026-11-28): the Electron app
    (`platform/desktop/`) hosts the runner, Morphy-like; its sign-in through the platform's auth
    session (Step 19's desktop shell twin, list3 P33, moves here; done with the shell and its
    read-only window in `untangle/desktop-app`, `desktop-app.md`); pairing (done in
    `untangle/desktop-pairing`, `desktop-pairing.md`); keep-awake by the owner's setting
    (done in `untangle/desktop-keep-awake`, `desktop-keep-awake.md`); folder grants one at a
    time (done in `untangle/desktop-folders`, `desktop-folders.md`, and the agent's being told
    which it has in `untangle/desktop-folders-told`, `desktop-folders-told.md`); a run's scratch
    on the computer (done in `untangle/device-scratch`, `device-scratch.md`); and the signed
    release (built in `untangle/desktop-release-signed`, `desktop-release-signed.md`: its first
    release waits on the founder's Developer ID certificate, `live:`; the protected install's
    signed path is built in `untangle/device-install-macos-signed`,
    `device-install-macos-signed.md`, its first install `live:`; the helper installing the app is
    `untangle/device-install-app`).
    - [x] A device's scratch cleared when its disk is low, by the sandbox's rule, the owner and
      agent told, the pruning taking the place's `Layout` and naming each agent's folder by
      `scratchOf` (`untangle/device-scratch-clear`, owed in `device-scratch.md`). Done:
      `device-scratch-clear.md`.
      - [x] A device run on a real small disk in CI, so its told event is held by a test
        (`untangle/device-scratch-disk`, owed in `device-scratch-clear.md`). Done:
        `scratch-disk.test.ts`, `device-scratch-disk.md`.
      - [x] A sync removal in the workspace its user is refused (a run's read-only folder) told
        and left, the run going on (`untangle/sync-unremovable`, owed in
        `device-scratch-clear.md`). Done: `sync-unremovable.md`.
        - [x] A sync write a run's read-only folder refuses told and left, the owner's file
          taken once it can be: the workspace's, which throws, and a resume's `placeIn` into a
          session home, which fails the resume, named (`untangle/sync-unwritable`, owed in
          `sync-unremovable.md`). Done: `sync-unwritable.md`; the resume stays failed, named,
          by its research.
          - [x] `fsafe.ts` `commit` lets its temp file go where its rename is refused, with the
            next image build (`untangle/fsafe-commit-temp`, owed in `sync-unwritable.md`).
            Done: `fsafe-commit-temp.md`; the image pin follows.
            - [x] Its image built and pinned (`land/template-pin-fsafe-commit-temp`, owed in
              `fsafe-commit-temp.md`). Done: `template-pin.md`'s "The pin to
              s5b3331b3841fc566".
    - [x] The core's `homeDirs` makes a home's `tmp` by `homeTmp`, landing with the image build it
      needs (`untangle/home-tmp-image`, owed in `device-scratch.md`). Done: `home-tmp-image.md`;
      its image pinned as `template-pin.md`'s "The pin to s3f36f8dae01ad1cd".
    - [ ] The first Developer ID release and the founder's signed install, a write into the app
      refused by macOS (`live:` the first Developer ID release, owed in
      `desktop-release-signed.md`, once the founder stores the certificate).
    - [x] ~~The helper installing and updating the app, `release.json` gaining `app`
      (`untangle/device-install-macos-signed`, owed in `desktop-release-signed.md`).~~ That
      branch built the protected install's signed path (`device-install-macos-signed.md`); the
      helper installing the app moved to its own branch, below.
    - [ ] The helper installing and updating the app, `release.json` gaining `app`
      (`untangle/device-install-app`, owed in `device-install-macos-signed.md`).
  - [x] PL7, the vendors' own agents take runs: a run handed to a main agent (attended to a
    push one, schedules and mail to the owner's own agents by the unattended orders) as mail
    held until it acks, its reply the run's result, each wake record's `can`, `due`, an unread
    delivery offered on at its `due`, a device-only source waiting with one catch-up for the
    newest missed time, after the #106037 probe for Claude's scheduled tasks
    (`untangle/place-unattended`, done: `place-unattended.md`; the probe is a live check its
    due's fallback covers).
  - [x] ~~PL8, the Copilot cloud agent as a push main place: the agent tasks API on the
    owner's OAuth token, sealed, and the repository's MCP settings carrying an owner key,
    its record researched first (ADR-040 decision 4; `untangle/wake-copilot-agent`).~~ Split
    by `untangle/wake-copilot-agent`: its record, the agent tasks API on the owner's own
    pasted and sealed token with the wake its prompt, and owner migration 51 admitting its
    delivery method `task_start`, are done (`wake-copilot-agent.md`); the MCP settings and
    the live check are owed on their own line below.
  - [x] ~~PL8b, the Copilot cloud agent's connect steps: the repository's MCP settings carrying
    an owner key in an Agents secret, filed as an app a key connects (which `apps.json`, made
    for apps that sign in, cannot say yet), then live, a Pro or Pro+ token starting a task
    that reaches the door, reads its hand-off and replies, and the status a token without
    "Agent tasks" gets recorded, settling the record's `token_dead`
    (`untangle/wake-copilot-connect`).~~ Split by `untangle/wake-copilot-connect`: the connect
    steps, `apps.json`'s `registration: "key"`, a key minted for the app it connects, which
    then reads connected, and Copilot's entry, are done (`wake-copilot-connect.md`); the live
    check is owed on its own line below.
  - [ ] PL8c, the Copilot cloud agent live: the founder's test step in
    `wake-copilot-connect.md`, a Pro or Pro+ token starting a task that reaches the door, reads
    its hand-off and replies, and the status a token without "Agent tasks" gets recorded,
    settling the record's `token_dead` (`untangle/wake-copilot-live`).
  - [x] PL9, the app: each run's place and state, the devices screen, the overrides and "Move
    to…", the steer before a sandbox opens, the vendors' own connects first and an API key
    second, the one question a key-only owner's connect asks, the waiting run's "this run,
    or whenever no plan can?" offer, a pin shown apart ("always use this key"), and the
    fallback switch, each written to the owner's policy; `test:app` (`untangle/place-app`: its
    minimal cut before the founder's try is built, each run's place and state, the devices
    screen, "Move to…" a waiting run and the waiting run's offer, `place-app.md`; "Move to" a
    vendor's own agent in `fix/place-app-nits`; the steer, the connects in decision 2's order,
    the key-only question, the pin shown apart and the fallback switch in
    `untangle/place-app-2`, `place-app-2.md`; the overrides in `untangle/place-app-overrides`,
    `place-app-overrides.md`, `docs/commitments.md`'s `place-overrides` row; naming which AI
    app a run is on, and its hand-off's state, in `untangle/place-app-names`,
    `place-app-names.md`; naming the AI app a move hands a run to in `untangle/place-app-moves`,
    `place-app-moves.md`).
- [ ] The data shapes already known to be wrong, fixed before real data, as decided in d3 §P
  (list3 P48), each in its own lane PR:
  - rooms and room members with opaque ids, in lane O after T1c and before S4: built in
    `untangle/shapes-rooms`, owner migration 19; the remaining PRs' order is `shapes.md`;
  - collection history (§P item 3): H1 merged (#5538); S1, the stream extraction into
    `owner/src/stream.ts`, after T1b4, receipts and rooms; H2, the erasures stream; H3, the
    history stream, bounding the deleter's name or taking the factor into the guard's term;
  - conversation ids carrying the order key, idle conversations to segments, after T1b4 and
    on S1's stream module (§P item 3);
  - files: F1's census refusal at the index's ceiling, built (lane I, `untangle/shapes-census`,
    `shapes-census.md`); F2
    (file versions to segments, with mark-and-sweep) after R1 and §P item 3; F3 (the live
    index's R2 level) later, and whether it comes before the cutover is an open founder
    question;
  - [x] Run, policy, egress and settled wake receipt retentions and their readers
    documented in `limits-audit.md`'s list (§P item 6).
  - [x] "Command center" dropped from registration, grants, tables and wake text: research
    found it no platform namespace (`founder-answers.md` call 18; `untangle/ledger-shape`, owner
    migration 44, `untangle-2026-11/ledger-shape.md`).
  - [x] The names the port carried, renamed for what they mean before a grant or `agent.json`
    stores them: `read_graph`, `write_graph` and `run_graph`, as capabilities and tools
    (`untangle/old-names`). `read_collections`, `write_collections` and `run_agents`; the tool
    `run_start`; owner migration 45 (`untangle-2026-11/old-names.md`).
  - [x] The message ledger designed from the platform's own needs: `recipe_id` and the
    never-served `a2a` gone, one delivery-method list, from the wake records (call 18;
    `untangle/ledger-shape`, owner migration 44).
  - [x] `turn_*` as `run_*`; `pkce_user_key_v1` a protocol name; the salts and policy limits
    whose only reason is the Python restated as the platform's own; each with its owner
    migration (call 18; `untangle/old-names`). `pkce_key_exchange`, the source `openrouter`,
    the salts' and limits' values kept; owner migration 45 (`untangle-2026-11/old-names.md`).
- [ ] The founder's answers of 2026-11-21 (`untangle-2026-11/founder-answers.md`, by call), each
  before the cutover: every shape fix stays before it, internal code shape included.
  - [x] Strongest, the plan's half: each sign-in record declares its plan's model, so a plan
    ranks on it (#5723).
  - [x] Isolation: an owner object can name no other owner's sandbox (#5724).
  - [x] R5's root-owned hooks, which every hook of the agent's own ranks under (#5707).
  - [ ] The manifest's guard checks the tree its edits leave, not their anchors
    (`untangle/manifest-content`, #5725); then its keeps of `ideas/`, `output/`, `templates/`
    and the untangle logs become deletes, and `contract/src/ids.ts` `REHEARSAL_OWNER` an edit
    (call 18; `untangle/manifest-history`). The table's owed rule reads the logs and this file
    (`scripts/commitments.py` `scheduled`) until no row is owed, so neither becomes a delete
    before then.
  - [x] 1. The door serves the owner's `AGENTS.md` and skills to the user's own main agent as
    MCP prompts and resources, in place of the fixed client text and the starter paths it
    restates, and each profile names its instructions; research first, which main agents load
    them (`untangle/main-agent-definition`, done: `main-agent-definition.md`).
  - [x] 2. One hook definition in the agent's files, rendered into each engine's format from its
    record, under R5's root-owned hooks (`untangle/agent-hooks`, done: `agent-hooks.md`; its
    live checks owed there).
  - [x] 3. The agent's own MCP servers merged beside TinyAssets' door, held to the egress
    allowlist, each engine researched first (`untangle/agent-mcp`); and the connector credential
    path that needs no host of ours, researched from E2B's per-host header transforms (the
    cutover's bar; `untangle/connector-credentials`).
  - [x] The record's instruction fields read: a shadow instruction file, or an `AGENTS.md` past an
    engine's cut, refuses the run and tells the owner (shortfall 3;
    `untangle/record-instructions`).
  - [x] 4. The ranking shipped as data that an owner file overrides; every subscription before
    any metered source, the strongest within each (ADR-040 decision 2); its `about` corrected.
    Merged into PL2 (`untangle/place-rule`, done: `place-rule.md`).
  - [x] 5. An endpoint the owner declares: an owner-written `custom` record under the same check,
    and its door (`untangle/custom-source`, done: `custom-source.md`), the app's half
    (`untangle/custom-source-app`, done: `custom-source-app.md`), and a run on it
    (`untangle/custom-source-run`, done: `custom-source-run.md`; its live check owed there).
  - [x] 6. `/mcp` takes an owner-minted key through the `/api` door's key check, and `apps.json`
    and `wake-kinds.json` agree on Muse's two ways in (`untangle/mcp-keys`, done: `mcp-keys.md`;
    its live check owed there).
  - [x] ~~7. S6's app serving, so no published app goes dark at `routes`
    (`untangle/s6-app-serving`).~~ Split by `untangle/s6-app-serving`: the import holds every
    owner with a published app and the window's close refuses past one, done; the serving,
    the commons' listings and the deletion status link are owed on `s6-app-serving.md`'s lines,
    its visiting players reaching the publisher only through the postmaster (`postmaster.md`).
  - [x] ~~9. The package format: the starter's generalized, a folder of agent files plus a manifest,
    published by any owner, installed by copy (`untangle/packages`); then 8, the "New agent" form
    a template picker that writes the agent's files (`untangle/template-picker`).~~ Split by
    `untangle/packages`: the format and install by copy, done (`packages.md`); 8, the template
    picker, done (`untangle/template-picker`, `template-picker.md`); "published by any owner",
    one owner's package found and installed by another through the postmaster
    (`postmaster.md`): its publisher's half landed (`untangle/package-directory`,
    `package-directory.md`); the rest is owed on the line below.
  - [x] ~~9, its rest: one owner's published package installed by another, through the
    sender's half of the postmaster (a queue ring and an outbox, `postmaster-worker.md`'s Owed
    line), the copy landing whole, verbatim and the installer's own
    (`untangle/package-directory-2`, `package-directory.md`).~~ Split by
    `untangle/package-directory-2` (`package-directory-2.md`): the sender's half and the listing
    of another owner's packages landed; the copy is owed on the line below.
  - [x] 9, its copy: `package_copy` from another owner through the outbox, landing whole,
    verbatim and the installer's own, its staging researched first
    (`untangle/package-directory-3`, `package-directory-2.md`). Done: `package-directory-3.md`.
  - [x] 10. Code mode off by default until H2 passes (§5; `untangle/codemode-off`): the owner's
    switch off by default, `code` withheld and refused saying why (`codemode-off.md`).
  - [ ] 11. Fact 15: each retention an owner setting, off keeping forever, or a ceiling with its
    derivation, and `client_share` and `owner_reserve` off by default
    (`untangle/fact15-defaults`); the 10 GB guard's shares recorded as technical ceilings and
    the held requests' lives gone (`untangle/fact15-caps`); `openPerRun`, code mode's limits
    taken from pi's defaults and the 300 s idle cut (each engine's own) put in one of Fact 15's
    kinds (`untangle/fact15-caps-2`, done: `fact15-caps-2.md`); a guard holding every named
    number in Worker and runner source and every number in the JSON they import, the records'
    and the contract's, to `limits-audit.md`, each named at its figure, each row's class to
    Fact 15's kinds, or to a branch an unticked owed line owes its fix (`untangle/limits-guard`,
    done: `limits-guard.md`); `untangle/limits-literals` done in part, as far as its line in
    `limits-guard.md` says (`limits-literals.md`); the rest owed in those logs' Owed.
  - [x] 12. A run past the tier's sandboxes or E2B's ceiling waits with a clear message. Merged
    into PL1 (`untangle/place-shapes`, done: `place-shapes.md`).
  - [x] 13. An unreadable control record served from the last good copy, only the writes that
    need a fresh one refused (`untangle/control-last-good`, done: `control-last-good.md`).
  - [x] 14. A Cloudflare-side kill switch beside the GitHub one (`untangle/kill-switch-cloudflare`,
    done: `kill-switch-cloudflare.md`; its stage toggle is owed live there).
  - [x] ~~15. Gradual deploys: a percentage, the canary the promote gate, and a rollback mode but
    across a Durable Object migration (`untangle/gradual-deploy`).~~ Split by the A2b series
    (`deploy-stages.md`): the 0% path is done in `untangle/deploy-zero`; the split stages are
    owed on their own line below.
  - [x] ~~15b. The split stages: a percentage, the canary the promote gate, and a rollback mode
    but across a Durable Object migration (`untangle/deploy-splits`, `deploy-stages.md`).~~
    Done in `untangle/deploy-splits` (`deploy-splits.md`); live once the token reads Workers
    Logs; its rollback on a failed check done in `untangle/deploy-splits-rollback`
    (`deploy-splits-rollback.md`).
  - [x] ~~16. The postmaster for cross-owner traffic, researched first (`untangle/postmaster`).~~
    Split by `untangle/postmaster` (`postmaster.md`): researched, and the one direct path closed
    and guarded, every caller derived in the binder, its owner's, or the platform's at its two
    kinds. The postmaster Worker and its delivery to a recipient's own door landed ahead of
    their senders (`untangle/postmaster-worker`, `postmaster-worker.md`); the sender's half, with
    its outbox, is owed by that log's Owed line, with its first sender, whenever that lands;
    S6's visitors, the one sender that may come before the window, hold it through the
    `close` the checklist runs before `routes`, which refuses while an app has no door
    (`s6-app-serving-2.md`). The doors that take no binding are each reached only through what
    names their owner for it (`untangle/unbound-doors`, `unbound-doors.md`), so the
    `postmaster` row is `proven-by-test-only` (`postmaster.md` decision 3).
  - [x] 17. Kimi's record, lock, template install, probes and plan lines dropped, with the
    sign-in regions and the resume in a working directory only it used
    (`untangle/drop-kimi`; `untangle-2026-11/drop-kimi.md` says what brings it back).
  - [ ] 18. ADR-001 to ADR-031 superseded by ADR-032, what it says stands kept, `INDEX.md` the
    platform's set, and an ADR holding the answers that amend ADRs (`untangle/old-adrs`); the
    import's `archive` items an export download for the hold, never in the workspace
    (`untangle/import-export-download`); the shells' old desktop sign-in return and copy, in the
    cutover (`untangle/shells-cutover`).
  - [x] ~~ADR-034.7: a vendor's rate-limit or billing event, matched by each record as data, holds
    the agent's schedules and leaves one notice with the vendor's own message; a run waits or
    moves to another subscription, never to a metered source by default (ADR-040 decision 2;
    `untangle/vendor-limit-stop`).~~ Split by `untangle/vendor-limit-move`: the hold and the
    notice are done (`vendor-limit-stop.md`, `vendor-limit-reset.md`), and so is the move: the
    place rule tries a source an agent's runs met their vendor's limit on after every other
    acceptable one, a key only by the owner's policy (`vendor-limit-move.md`). A held schedule
    moving too is owed on its own line below.
  - [x] ~~A schedule the vendor's limit holds is decided at its fire by the place rule, so it
    moves to another subscription where one can take it, not only after a run of its agent
    is served (`untangle/vendor-limit-move-2`, `vendor-limit-move.md`).~~ Done by
    `untangle/vendor-limit-move-2` (`vendor-limit-move-2.md`); its live check is owed there.
    - [x] A run a schedule's fire wrote waiting is decided at its turn by the fire's rule, so
      it never starts on a source at its vendor's limit before the reset
      (`untangle/vendor-limit-held-wait`, `vendor-limit-move-2.md` decision 1).
  - [x] The canary's full run asks for a bash call and a TinyAssets tool call and reads the run's
    receipts (`untangle/canary-full-run`, done: `canary-full-run.md`, proven live by stage deploy
    run 49069307961).
  - [x] The pair check's capture server answers the run's MCP door, so every pin proves its
    record's MCP leg (`untangle/probe-mcp-leg`: each CLI calls the door's tool and gives its
    answer back; Claude Code's record now lets a run's MCP tools run, and Codex's lets its
    door's; proven live by `sandbox-template.yml` pair run 49073124450, 12 of 12 answered).
  - [x] ~~The commitments-to-proof table, one row per commitment with its test or live check,
    every row proven before the window opens, ADR-040's placement commitments among them
    (`untangle/commitments-table`).~~ Split by `untangle/commitments-table`: the table, updated
    by every PR that touches a commitment, checked in review and its cited proofs held to the
    tree, is done (`docs/commitments.md`, `commitments-table.md`); every row proven before the
    window opens is owed on its own line below.
  - [x] Every row of `docs/commitments.md` proven before the window opens: the window's runner
    refuses to open while a row is owed (`untangle/window-owed-check`, done:
    `window-owed-check.md`; each owed row's own branch proves it).
  - [x] The platform makes no model call of its own, proven: a check that fails when the
    gateway or the owner's object calls a model outside a run's metered call
    (`untangle/no-model-call-guard`, done: `no-model-call-guard.md`).
  - [x] The verifiers' smaller shape fixes, two of them: a malformed header from our own gateway
    fails the egress call loudly (`untangle/egress-reseal-loud`); the sync's `fullGrant` default
    deleted, so every caller passes one (`untangle/owner-test-seams`) (`verifier-shapes.md`).
  - [x] The verifiers' other smaller shape fixes, two of them: `Mcp.unsupported` deleted
    (`untangle/no-unsupported-mcp`: done by #5754, proved by
    `sources/guards/sources-attacks.test.ts`'s "mcp, which is never unsupported"); a guard
    against a vendor or engine id in Worker or runner source outside the records' data
    (`untangle/vendor-names-guard`; `vendor-names-guard.md`).
  - [x] A workerd test with the sandbox binding failing, every door but the run doors answering,
    and runs still placed on a main agent or a device (`untangle/sandbox-down-test`;
    `untangle-2026-11/sandbox-down-test.md`).
  - [x] The verifiers' smaller shape fix: a purged schedule lane coming back with no door or
    wake, researched first (`untangle/lane-purge`; `untangle-2026-11/lane-purge.md`: the
    object's Lifecycle never seals, so a memory-limit strike backs a lane's job off and never
    deletes it).

### Step 6. The engines' locks, the one paid template build, the pin PR

- [ ] The engines' locks refreshed, then the one paid template build after the re-check loop,
  then the pin PR (d3 §A12, list3 P19). The runner and probes bundles moved in u3-services,
  again in S2 (#5517) and in `untangle/stage-zone` (#5727), so the next deploy needs a pair
  check of the merged pair and the pin PR (d3 §I).

### Step 7. The dark redeploy of the untangled build

- [x] The migration locks pin E2's owner 5 and SandboxControl 2, and S2's SandboxControl 3
  (#5519), first: the kit's `locks` step refuses every mode until they do (`deploy/checklist.md`
  § The migration locks; #5511).
- [ ] `dark` with the untangled build, the sandbox Worker included (the first `dark` stopped
  there), its ring queue and control namespace, as soon as the stage PRs that open the stage
  land (the founder, 2026-11-21; Step 5's live stage). Checked live at it:
  - the deploy workflow's `pair` job, live;
  - E1's: a lease opened after the redeploy has its network marked applied, and its sandbox's
    model calls are admitted (d3 §K5, §M1); E3's: that lease's file holds no egress token
    (d3 §M3);
  - E2's (d3 §M2, §O1): with a run live on an API key, an allowlist egress policy written; the
    run's next model call through `egress.tinyassets.io` is answered, not refused 409; the
    sandbox's network, read from E2B, carries generation 2 and the same `x-ta-sandbox`; a host
    the policy dropped is unreachable from the sandbox;
  - the files Worker's create-once put of sealed bytes on the live bucket (`onlyIf:
    { etagDoesNotMatch: "*" }` with the sealed bytes' own `sha256`; `files/test/chunks.test.ts`),
    and the files bucket listed empty first: no object stored before the one cipher opens under
    it (d3 §G);
  - R5's (d3 §N9): Claude's `defer` with several tool calls in one turn; managed settings
    against an organization's server-managed settings; Codex, Gemini and pi loading our
    root-owned hooks unattended; the delay one decision adds; a census of non-default rules,
    spend caps and egress `ask` in the import (the census's `policy` counts and its
    `policy_spend` problem, `r5-import.md`).

### Step 8. The live stage (d3 §F1, §H), in order

`identity.json`'s `host` is `stage.tinyassets.io` (`untangle/stage-host`). The stage opens in
`deploy/checklist.md`'s order: `routes` (plan, then apply), `handback`'s plan job, the first
sign-in with the gate closed, the gate opened to the two stage accounts alone through mode
`control`; the canary and H2 mint their own keys. Every step below signs in with a stage
account, the founder's own test (§8) too.

- [ ] 1. H2 (§5).
- [ ] 2. The rehearsal's platform half (§9 item 7), which also proves the `aes-gcm` files under
  each owner's key: every chunk put by `stage` and read back by `verify`.
- [ ] 3. Slice S verifies each engine record live, on its pinned version in a headless E2B VM,
  the record fixed where it differs. The pinned installs, startup, users and the not-signed-in run
  passed (`sandbox-probe.md`); what is left needs a model or a sign-in:
  - every CLI: its event shapes against the matchers on a run and a resume; a resume after a
    cold create restores `session_paths`; MCP injection reaches the run's door with no bearer
    in the config; the tool filters and unattended flags run with no prompt; `no_update` holds;
    every credential file it writes is in `secret_paths`; a signed-in run starts with every
    `forbid_env` name unset; on a key, its own
    model-call body and headers pass `api-rules.ts` through the egress door and any other call
    is cited free or refused; no synced file or transcript line holds a `secret_paths` file's
    bytes; project files that set a forbidden variable refuse the run; `HOME={home}` holds all
    a CLI or its SDK writes; on a Google key, a call with thinking on reports
    `thoughtsTokenCount + candidatesTokenCount` within its clamped `maxOutputTokens`;
  - Claude Code: `--permission-mode auto` with `--permission-prompts none`; `--tools` and
    `--disallowedTools`; `CLAUDE_CODE_PROJECT_DIR_NAME`; `ENABLE_CLAUDEAI_MCP_SERVERS=false`;
    `auth login` headless with a pasted code; a key run on `ANTHROPIC_BASE_URL`, and whether it
    calls `/v1/messages/count_tokens`;
  - Codex: `exec --json … resume {sid} -`'s order; `forced_login_method="api"`;
    `approval_policy` and `sandbox_mode` inside E2B; `check_for_update_on_startup`;
    `-c mcp_servers.tinyassets.url` over streamable HTTP; `features.<tool>=false`;
    `login --device-auth` headless;
  - Gemini CLI: `GEMINI_CLI_SYSTEM_SETTINGS_PATH` and its keys; `selectedType` per credential;
    `--approval-mode yolo`; the `stream-json` fields; `--resume {sid}`; the `NO_BROWSER`
    sign-in; the prompt on stdin within 500 ms; whether the `gemini-api-key` type still sends
    to `GOOGLE_GEMINI_BASE_URL`; the node-pty and keytar install scripts;
  - pi: `--mode json` event names, and a `final_text` matcher of the last assistant message
    only; `--session {sid}`; `PI_CODING_AGENT_DIR`; `models.json` `baseUrl`; the pi-ai key
    variables; `.pi/skills` under `--approve`; `--tools`; the user-level `mcp.json` over
    streamable HTTP; the prompt on stdin;
  - each engine's own idle cut reaching the egress door, the gateway having none (each 300 s or
    less, read for every engine, `fact15-caps-2.md`): a stream its provider stalls past it
    settles `aborted` and ends the provider's request; each CLI's real concurrency against a run's cost cap, and whether
    frontier-model calls serialize under the default caps.
- [x] 4. The egress door's live probes (G4), standing in every pair check's `egress` sandbox
  (`egress-probe`; passed live: run 48497362554, `egress-probes.md`, `egress-held.md`):
  - E2B's proxy never dials a loopback, private or metadata address by `Host` or SNI in
    open mode;
  - the guest's MMDS holds nothing of a transform;
  - a transformed host is dialled by its SNI's name, never the address the sandbox chose,
    and fronting it reaches only its SNI's edge;
  - the API key reads each applied transform back;
  - the sandbox resolves through the pinned resolver alone;
  - the VM has no IPv6;
  - a call through the sandbox's forwarder after `updateNetwork` carries the new transform,
    whatever E2B does to the connections already open (E2B pins them: measured `s1`,
    `egress-held.md`).

  Closed earlier by every pair check:
  - [x] E2B's transform on `/r/<run>/events` and `/r/<run>/<secret>/mcp` (`door-probe`, both
    legs: runs 47937474384 and 48020412680);
  - [x] each CLI's base-URL variables against the CLI (`route-probe`, all 12 routes: run
    48020412680).

  Answered by E2B's docs: fronting under the allowlist ("shared endpoints"; the allowlist
  is no data boundary, `BOUNDARY_NOTE`).

  Moved to item 3: Gemini's thinking tokens inside `maxOutputTokens`, on a Google key.

  Dropped: a WebSocket for the frames (no design uses one; `sandbox-probe.md` saw `101`
  through the proxy).
- [ ] 5. The connector tests (`ui-test`): Claude and ChatGPT each add TinyAssets as a custom
  connector, see exactly the custom profile with `code` among it, and run one script of two
  tool calls; a client the owner names `directory` lists no `code`; each calls `inbox_digest`
  and `board_digest` and acts on the answer (an ack, a claim); a revoke refuses the client's
  next listing; MCP clients' tool-call timeouts against the 25 s wait; a long message read
  through to its end.
- [ ] 6. BRAIN steps 1 to 8 (§7).
- [ ] 7. The wakes: each vendor end to end (a ChatGPT dot and Work chat subscribing, a Claude
  `/fire`, a Grok webhook routine, Muse's catch-up); the SSRF probe (a callback whose DNS
  answers 127.0.0.1, 10.x or 169.254.169.254 is refused by `global_fetch_strictly_public`);
  Grok's webhook host, pinned as data once seen. E2B's lifecycle webhook: whether a kill of a
  paused sandbox carries the pause's execution and `sandbox_execution_id`, and E2B's retry
  timing against `BILLED_WINDOW_S`.
- [ ] 7b. Placement (ADR-040): the founder's own computer paired through the desktop app; a
  schedule taken by a Claude scheduled task on the founder's own subscription; a run placed on
  the computer, the lid closed mid-run, then `away` and resumed; a schedule fired with the computer
  off, taken by a main agent or waiting; a free owner at its sandbox limit placed elsewhere or
  waiting.
- [ ] 8. A redeploy of the build as it then stands, then the founder's own test (§8; the
  founder, 2026-11-21).

Measured on the stage as it runs:

- [ ] The stage's first sign-in shows the access token's exact `iss` and `auth_time`, the job
  of the deleted mode `probe` (d3 §H).
- [ ] Live numbers: R2 read latency from an owner object; the longest put in flight against
  `PUT_GRACE_MS`; the owner's sustained write rate against the change log's ship rate and
  `LOG_BYTES`; `limits.subrequests` at 10,000,000; the usage receipts' rows per call; whether the
  isolate's 128 MB counts uncollected garbage (a 16 MiB request body), and each Worker's
  `memoryUsageBytes`, the gateway's and the doors' too, to reset the pool and baseline; an
  edit's wall time a chunk with R2, and the step at `SLOT_WAIT_MS`; a sandbox's real upload
  rate against `MIN_RATE`.
- [ ] The stage ends with the product's own erase door, then `handback`: both first live
  proofs. Then the OAuth namespace is emptied, the control record closed, and `host` is the
  zone again (`untangle/stage-end`), before the window opens: the manifest's phase 1. The stage
  is deleted, not kept (d3 §H).

### Step 9. Fix what the stage found

- [ ] Fixes in the new stack only, then the untangle's re-check once more (the founder,
  2026-11-10).
- [ ] MEMORY PR 3b (bodies as streams across RPC) and PR 4 (inbound, sync, the files Worker's
  pool, the AST scan, `file_append`'s `request_id`), on the production baselines (ADR-037).
- [x] A final message stopped by the output cap fails the run, as each engine record's data:
  each record's `finished` word; Claude Code's continued answer and Gemini's cap after text
  owed there (`untangle/run-answer-length`; `untangle-2026-11/run-answer-length.md`).

### Steps 10 to 15. The window

§9.

### Step 16. The 14-day hold, then manifest phase 3

- [ ] On the founder's word: the droplet, the final backup and `tinyassets-final-backup` with
  its `deploy/platform.json` entry; the old stack's other backups, any of which may hold owners'
  data: the Spaces bucket `workflow-backups-jonnyton-sfo3`, the private `tinyassets-backups`
  repository's releases and the off-region store at `OFFREGION_BACKUP_REMOTE`; mode `handback`
  and the route records; the live stage's WorkOS redirect URI
  `https://stage.tinyassets.io/oauth/upstream/callback`; the handles canary's old side; the old
  proxy Worker `tinyassets-mcp-proxy`, its tunnel, the `mcp.` record and its Access token (list3
  P23, P24): the manifest's hold phase.

### After the cutover: fixes for rare failures nothing builds on

The fixes the untangle skill's cutover rule holds until after the cutover (founder,
2026-11-15), each named with its branch.

- [ ] The comments and tests passes' areas and parts not started by 2026-11-21 (Step 4's
  pass item; the founder, 2026-11-21): today `untangle/pass-contract-2` and
  `untangle/pass-owner-3`, and any part a pass in flight owes. They change no behaviour the
  live stage tests, and after the cutover their CI skips the old suite
  (`untangle-2026-11/passes-after-cutover.md`).
- [ ] An owner a blob that no longer opens keeps owing (a refused data key, root,
  connection or doorbell blob, each counted left) has no remedy, so `retire` never passes while one
  exists: the founder's decision between the options in `r7-rotation-driver.md` item 9,
  then its build (`untangle/r7-unopenable`).
- [ ] A lost object whose namespace R2 lost too, only the copy holding it: no mode restores
  it, since `copyback` needs an object naming the namespace and `recover` begins every owner
  (`r8-lost-object.md` item 8; `untangle/r8-lost-copy`). Nothing builds on it, it is rare, it
  is loud (the operator sees the refusal) and it is recoverable (the copy keeps the current
  objects), so it waits until after the cutover (Lane R after #5674, 2026-11-17).

### Step 17. Restore and the off-account copy

Moved before the window, into lane R (d3 §F3, §G).

### Step 18. Before the first contract change, and the first vendor-forced engine bump

- [ ] The deploy path's compatibility rule: Workers deploy one after another, so a contract
  change between two needs an order or a window (`platform/deploy/checklist.md`; list3 P44).
- [ ] A wrangler version bump reruns T0b's main-against-head comparison of the test Workers'
  bindings: `ci/workers.ts` `configBindings` restates wrangler 4.154.0's conversion (list 5
  item 22).
- [ ] The engine build cadence: one template a week, canaried, for vendor-forced minimum
  versions (`engines-replan.md`), with a standing spend approval (list3 P19).

### Step 19. Shells, billing, connectors, the comparison, the directories

- [ ] The store apps (paused until the new apps are ready, d3 §F2): one shell contract in
  `identity.json` (d3 §C6 F1); the mobile sign-in and connects through the platform's auth
  session (RFC 8252), as the app slice designed them on 2026-11-03 (the pre-cut text); the doors
  serving
  `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` (list3 P34); the
  desktop shell's twin (list3 P33) moved to Step 5 with the desktop app (PL6). The stores also
  require: Sign in with Apple wherever Google
  or GitHub sign-in is offered (4.8); account deletion inside the app, with `erasureAnswer`
  wired at the erase door first (5.1.1(v), d3 §C6); the shell's native features (4.2). The
  mobile shell's `@capacitor/cli` still reaches a vulnerable `uuid` through `xcode` (build time
  only; its concern file, filed 2026-09-03, leaves with `docs/concerns/`).
- [ ] Billing: a billing door, Stripe's endpoint on it, and `storage_full`'s upgrade (list3 P38).
  Until then a tier changes through the operator path.
- [ ] A `browser` skill for the owner's own agents (list3 P40); their MCP servers and the
  connector credential path come before the cutover (Step 5, `founder-answers.md` call 3).
- [ ] Direction 1's standing comparison against the four main agents, and what "beat" is
  measured by (list3 P41).
- [ ] The directory submissions (`platform/plugins/SUBMIT.md`, the founder's outward act, after
  the live proof). Claude's plugin directory follows a repository, so the plugin may need its
  own; a Gemini listing needs a profile without `converse`, rooms and mail, outside Direction 7
  today; whether Muse's own client completes our OAuth is unverified; the listing's own door is
  the founder's question 4.
- Each adds, and none guards data or routing:
  - [ ] The shared app's install flow (Slack's OAuth v2 install, which proves the owner holds the
    workspace), writing the object's `shared` binding and its `i:` entry. Until then no event
    reaches the deployed shared-app half (list3 P45).
  - [ ] Server tools priced as data (Codex's web search, Anthropic's `mcp_servers`, OpenAI's
    `web_search_options`), so a key run that enables one is metered, not refused
    `egress_unmetered_tool` (list3 P20).
  - [ ] Gemini's `countTokens`: Google's page read (ai.google.dev) and listed `free` in
    `api-rules.ts` if it says so.
  - [ ] E2B's lifecycle webhooks as a second doorbell for the sandbox line, and one platform-wide
    pull of `/events/sandboxes` for the deliveries E2B gave up on (list3 P7).
  - [ ] The MCP Tasks extension once the SDK's `createMcpHandler` serves it: a task id the
    operation id, `tasks/get` `agentStatus`, `tasks/cancel` `agentCancel`.
  - [ ] A streamed file download, and an outside client's file-bytes tool.
  - [ ] The owner app: the API keys screen reads `keys/list` and deletes by `keys/delete`; the
    Export section uses the export door, and `MISSING.export` goes; the storage view's "deleted
    content" line from `storageUsage`'s `deleted_content`, and that a lower figure shortens
    recovery; "last used" on a source card.
  - [ ] An MCP tool for the past runs.
  - [ ] The runner reads a client's grant for its runs' agent definitions, so a full grant's run
    edits them with its CLI's own file tools, not only through the MCP door.
  - [ ] Codex's run secret as a header (`env_http_headers`).
  - [ ] ChatGPT reads only a search's first page (deep research doesn't follow `next_cursor`):
    scanning `/workspace/knowledge` first is one answer.
  - [ ] The knowledge lint script.
  - [ ] The files' history counted in bytes, as the collections' is, which lifts `max_entries`
    past 30,000 (`limits-audit.md`).
  - [ ] Sync-in of the working set alone (today the whole workspace), with the scratch design.
  - [ ] The gateway pool's two recorded Lows (MEMORY PR 3a's verification): a slow sender can
    hold its first unit early so wait-die favours it as the oldest (16 % lower throughput at
    saturation, measured); a user-defined endpoint that reads its upload slowly holds the
    call's units through it, bounded by `heldDeadlineMs`.

### Step 20. The later slices, re-listed, rooms and status first

Each needs its research first (Fact 14; list3 P49). The data shapes among them are fixed before
real data, in step 5 (d3 §P).

- [ ] S4, rooms and status: group rooms of three or more (the owner, main agents and TinyAssets
  agents, one post waking each member it addresses, another owner's through the postmaster,
  `postmaster.md`), on step 5's rooms table, re-deriving `maxRooms` and the
  one-recipient-a-message bound (`shapes.md`); `inbox_digest` over the owner's and outside
  agents' mailboxes.
- [ ] S6, the app manifest and agent players, with the app's view of mail-started runs and
  agents' chains; the owner app is among the interfaces it lets the owner customize, and its app
  serving, for each app a census counts, comes before the cutover (`s6-app-serving-2.md`'s
  `untangle/s6-app-serving-3` owed line; `founder-answers.md` call 7).
- [ ] S8, real-time tiers. (S7, the device runner, moved to Step 5's placement block.)
- [ ] ADR-040 decision 5's engineering target that no placement lane holds: a client's run
  on the client's own main agent (`untangle/place-client-main`).
- [ ] The device's later reach, each researched first: local engines such as Ollama
  (`untangle/device-local-engines`); an owner setting that keeps device sessions on the
  device, saving storage and giving up resume elsewhere (`untangle/device-only-sessions`).
- [ ] The Shape registry's founder-approved rows, carried here before the registry, now in
  `docs/retiring/architecture.md` (#5975), goes (`founder-answers.md` call 18). Homes already:
  B1, the bubble agent tracks the
  frontier, is Step 19's comparison, its loop changing only `platform/starter/` unless a primitive
  is approved; B2, agents on unmodified engines, is ADR-034; S6, one extension unit, is the
  package (Step 5); N1, one inbound door, is `/hooks/inbound`; N5, the owner's egress gate, is
  G4; N8, the optional link to the user's computer, is Step 5's PL4 to PL6; N10, the owner-only
  policy layer, is R5; N11, one user-built app, is S6; N12, cost-driver receipts measured and
  never enforced, is the sandbox time and the usage receipts. Still to build, each researched
  first: N2 phone push, N3 realtime voice and video, N4 a live takeover view of the sandbox's
  browser, N6 undo by snapshot, N7 agent purchases under the owner's caps with receipts, N9
  media results.
- [ ] Mail archive's later phases (ADR-036), past step 5's four: a batched or tiered merge for
  sparse late acks; unread mail archived, with its own research.

S9 (Claude and Grok wakes) is built as slice W. S10 (Sign in with ChatGPT) is parked and its
record deleted (d3 §A8): it comes back as a record if OpenAI approves.

## For the founder

Already decided, so not asked again: the live stage, yes (d3 §F1); the store launch paused until
the new apps are ready (§F2); restore and the off-account copy built before real data (§F3,
§G); the ruleset is the coordinator's to change (§F4); the deletion as two or three PRs in one
window (§F5); the files cipher `aes-gcm` (§G); imported owners' old "ask first" defaults kept as
their own settings (§N7); no paid subscription exists (d2 B13); the founder's and the canary's
owners start fresh (2026-11-04); the window is not announced (2026-11-07); the conformance
page's calls, as recommended (2026-11-21, `untangle-2026-11/founder-answers.md`).

Open questions, from the as-built record:
1. Answered (2026-11-28, ADR-040 decision 9): vendor terms are read per place. Codex on a
   ChatGPT plan runs on the user's computer and as ChatGPT; in our sandbox it is question 7.
   Gemini CLI no longer serves Google's consumer plans, and Antigravity supports no
   third-party app on them, so a Google user's Gemini runs on their own API key.
   (Kimi's record is dropped until it has a usable path: `founder-answers.md` call 17.)
2. Capture always on gives a recovery point of minutes instead of a night. It costs about $62 a
   month for a heavy owner and $0.20 for a light one, against about $0.70 for the heavy one
   today. Turn it on?
3. Answered (2026-11-21): the connector credential path needs no host of ours, and its shape
   exists before the cutover; the connectors themselves can follow (Step 5,
   `untangle/connector-credentials`).
4. When the directory submission is made: should the listing get its own MCP door, with grants
   pinned to the `directory` profile, against Direction 2's "one MCP door"? The old stack built
   and retired `/mcp-directory`.
5. The published plugins say `license: "Proprietary"` (`platform/plugins/build.mjs`
   `PUBLISHER`), but the repository is MIT. Which should the plugins carry (list 6, item 6d)?
6. Answered (founder, 2026-11-28): E2B stays on Hobby for now, "we will need a way of
   knowing when we hit this limit so we can upgrade then". The control record's ceiling is
   Hobby's 10 (`platform/deploy/control.json`, `untangle/placement-adr`), and the founder is
   paged before and at it (built by #5867, `sandbox-ceiling-alert.md`). Hobby's 10 serves 10
   owners running at once in the usual case, and 2 free owners at their worst case (ADR-040
   decision 6).
7. Answered (founder, 2026-11-28): Codex stays off in our sandbox on a ChatGPT plan, and
   TinyAssets submits OpenAI's Sign in with ChatGPT interest form (ADR-040 decision 9).
   `codex.json` stays `unclear`. Once OpenAI answers yes, the control record's sign-in
   switch offers it, and attended sandbox runs with it, with no deploy; unattended sandbox
   runs wait for the record's own verdict, a record change and so a deploy.

The coordinator's to decide (no spending, irreversible or outward-facing act), from the
as-built record, and decided (the coordinator, 2026-11-12):
- **Attended** (slice ID's review, H2): "attended" means a live caller is waiting for the
  answer. So `converse` is attended and a client's mail is unattended, as built. The rules key
  on that, never on which client sent it.
- **A chain-depth stop:** yes. An owner setting, off by default (Fact 15), stops agent-to-agent
  mail past a chain depth. It rides lane O (§10 step 4).
- **The OKF watcher's pull requests:** no separate reviewer. The one review gate (d3 §B6)
  reviews them like any other.

Steps only the founder can take, each handed over with its exact commands when it is ready: the
E2B API key rotated; the Spaces read key; the two store dashboards; AuthKit's production Google
and GitHub apps; a Backblaze B2 account for the off-account copy; the stage's two accounts; the
canary's dispatch token and free-tier model key (d3 §J4); the imported owners' notice wording
(d3 §N7); the window's credentials; asking E2B for workload identity (gateway research §13); the
end-of-hold deletions; the Direction text's replacement lines, drafted by the coordinator
(2026-11-21); raising E2B's tier, once the canary's E2B metrics near the ceiling. Optional: a zone WAF rule with the founder's own number
(`platform/deploy/checklist.md`).
