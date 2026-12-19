# import-host-pending as built (2026-12-19)

The import window's census failed live (workflow "Import window (manual)", run 50516604422,
mode census, run `reh2`). `host.py ensure` made the Droplet. `wait_active` read its `status`
alone and saw `active`. Then the reserved IP's assign got `HTTP 422:
id=unprocessable_entity; message=Droplet already has a pending event.` That is all the run
observed. It never read `locked` or the Droplet's actions. The fake account never had a
pending event, so the guard tests passed.

## Research (DigitalOcean API reference, read 2026-12-19)

- Droplet Actions, introduction
  (https://docs.digitalocean.com/reference/api/reference/droplet-actions/): "If a Droplet
  action is uncompleted it may block the creation of a subsequent action for that Droplet,
  the locked attribute of the Droplet will be true and attempts to create a Droplet action
  will fail with a status of 422."
- Droplet Actions, "List Actions for a Droplet" (`GET /v2/droplets/{id}/actions`):
  - It lists every action run on the Droplet, each with a `status` of `in-progress`,
    `completed` or `errored`, and a `type`. Its example is the Droplet's own `create`
    (`resource_type: droplet`).
  - It pages with `per_page` (at most 200) and `links.pages`, and says nothing of order.
  - Initiating an action answers 201.
- Droplets (https://docs.digitalocean.com/reference/api/reference/droplets/):
  - Every Droplet has `locked`.
  - Create answers 202, which "does not indicate the success or failure of the operation".
  - Create's `links.actions` names the create action (`rel: create`).
- Reserved IP Actions
  (https://docs.digitalocean.com/reference/api/reference/reserved-ip-actions/): an assign
  names its Droplet, and the reference lists no 422. The live run shows an assign meeting the
  Droplet's pending event.
- DigitalOcean's Terraform provider (`digitalocean/droplet/resource_droplet.go` on `main`)
  waits for `locked` to be `false` before it destroys a Droplet.

The docs say an uncompleted action "may block" a new one and that `locked` "will be true".
They do not say `locked` alone covers every action in progress. The actions list does report
each of the Droplet's own actions, its `create` among them. So the wait reads all three
structured signals and no message text.

## As built

1. **A request that acts on the Droplet waits until the Droplet is idle** (`host.py` `idle`,
   `on_droplet`). Idle means past `new`, `locked: false`, and no `in-progress` entry among its
   actions.
   - It reads them in that order, at most 10 seconds apart, until ten minutes have passed by
     the clock (`rounds`), the length `wait_active` had as 60 reads. The wait is timed, not
     counted (review of fad98c4): each DigitalOcean request is bounded by
     `do_api_request.py`'s 30-second timeout on each socket operation, and a slow request
     shortens the wait instead of stretching it. A pause never runs past the deadline, so the
     wait ends at most one round's requests after ten minutes.
   - `rounds` is every wait in host.py: the assign's (5 minutes) and `pin`'s two (15 minutes
     each, its `ssh-keyscan -T 10` and `ssh` bounded) were counts of rounds too.
   - Then the request is made once, and any error from it is raised. So every 422 refuses
     (Fact 8), the live run's included.
   - An actions list longer than one page refuses too, because what is past the page could be
     in progress. That check and `import_hosts`'s are now one helper, `one_page`, so the copy
     of it is gone.
   - Running out of time refuses as `Droplet <id> still had an event of its own pending
     after ten minutes`.
   - `wait_active` is gone. Census's assign waits through `on_droplet`.
2. **destroy has the same race, so it uses the same wait** (Fact 17). A `clean` soon after a
   census, or one run while DigitalOcean is acting on the host, could meet the same 422 on its
   delete. If the wait runs out, or the delete fails, destroy reports a failed delete: the
   `::error::` names the Droplet, says it may still be billing, and exits 1.
   - The other calls have no such race. Create comes before any Droplet exists. The listings
     and the reserved IP reads are reads. Tags are set at create, and a delete unassigns the
     reserved IP, so host.py makes no tag or unassign call.
3. **Departure: census no longer waits for `active`; it waits for idle.** `destroy` needs
   the same wait, and a powered-off host must stay destroyable. An `off` import host that
   census finds would get its reserved IP, and `pin` would then refuse it loudly when no key
   answers. host.py never powers a host off.
4. **The fake account has the Droplet's own event** (`guards/fake_do.py`).
   - The event is three counts of reads left: `new` (it reads `new`), `locked` (it reads
     `locked`) and `pending` (its actions list a `create` in progress).
   - Each read of the Droplet counts all three down.
   - The fake's clock (`now`) moves by each sleep and by `latency`, the seconds every request
     takes, so a wait's length is the fake clock's.
   - While any count is left, an assign to the Droplet or its delete answers 422 with the
     live message.
   - A made Droplet reads `new` once and takes `make_pending`'s counts. `more_actions` gives
     its actions list a next page. `refuse` gives any call a 422.

## Tests and mutations

`guards/host.test.ts`, "the Droplet's own pending event", has four cases:

- Census, with each signal alone (`new`, `locked`, `pending`), assigns once that signal clears,
  and asks only once.
- Census refuses an event that never ends, the live run's 422 met once the Droplet reads idle
  (one attempt), and an actions list longer than one page.
- Destroy, with each signal alone, deletes once. When the event never ends, it names the
  Droplet and deletes nothing.
- Census's wait ends on time however slow each request is. At 400 s a request, an event that
  never ends is refused after at most two reads (a count of rounds made 60). At 100 s a
  request, an event that ends within the ten minutes is still assigned, once.

The first three were written first. Against this PR's first head (which read `locked` alone
and retried on message text) and against main's `host.py`, all three fail and the other 20
pass. Each
mutation of `host.py` below fails at least one case:

- `new` unread: census and destroy.
- `locked` unread: all three.
- The actions list unread: all three.
- The page check dropped: census's refusals.
- destroy's delete made directly, as before: destroy.
- `rounds` counting 10-second rounds, as main's waits did: the slow-request case.

## The resize workflow's power-on (Fact 17)

`.github/workflows/droplet-resize.yml`'s "Power on, ALWAYS" step exists so that a failed
resize never leaves the production Droplet off. On main it ran under `bash -e` with `curl -sf`.
A resize that timed out could still be running, and a `power_on` then gets 422. curl exits 22
with no message, the step dies, and the Droplet stays off. The status loop and its
`MANUAL RECOVERY NEEDED` line never run.

- The step now tracks only the actions this workflow started, never the Droplet's history.
  `GET /v2/droplets/{id}/actions` lists every action the Droplet ever had, unfiltered and in
  no documented order. A first version of this PR listed it and refused a second page. That
  would have kept production's Droplet, which has a long history, off without ever asking
  `power_on` (review of 526cc62).
  - The resize step writes its action's id (`RESIZE_ACTION`) to `$GITHUB_ENV` before it polls,
    so a resize that times out still hands its id on.
  - The power-on step, run without `-e`, polls `GET /v2/actions/<id>` until that action is no
    longer `in-progress`. Then it reads the Droplet and asks `power_on` only when the Droplet
    is `off` and `locked: false`.
  - It tracks the `power_on` it asked by that action's own id, so it never asks again while
    one runs. It asks again only if one ends with the Droplet still off.
  - With no resize id (the resize request failed, or gave none), it waits on `locked` alone.
- Its bound is 30 minutes by the clock (`deadline=$((SECONDS + 1800))`), not a count of
  rounds (review of fad98c4). With a count, a slow failure repeated: a 504 after a gateway's
  60 s, or a 000 after Linux's 127 s of SYN retries, 180 times, ran for hours. The job's
  360-minute limit could then kill it before its refusal printed.
  - Every curl in the workflow has `--connect-timeout 10 --max-time 30`, so no request runs
    past 30 s. The shutdown's `ssh` has `timeout 300`.
  - The pause between rounds is at most 10 s and never runs past the deadline. The last
    round's requests (a read of the action, of the Droplet and a `power_on`, 30 s each at
    most) can carry the step at most 90 s past 30 minutes, and then the refusal prints.
  - The workflow's other waits are timed the same way: the wait for `off` (10 minutes), the
    resize's poll (30 minutes) and the public-surface probe (10 minutes).
  - The job has no `timeout-minutes`, so GitHub's 360 minutes hold it. Every step is now
    bounded, so the worst case adds up to about 95 minutes:
    - identify, 30 s;
    - shut down, 5 minutes;
    - wait for `off`, 11 minutes;
    - resize, 31 minutes;
    - power on, 32 minutes;
    - report, 12 minutes.
- A read (the action's or the Droplet's) that answers 000 (nothing came back), 429
  (DigitalOcean's rate limit) or 5xx (its own outage) is asked again next round, until the
  bound. A single blip while the resize finishes no longer ends the recovery (review of
  5c8571a). Any other answer to a read but 200 refuses at once.
- Every refusal prints `::error::<what> — MANUAL RECOVERY NEEDED`: a read refused at once
  names its HTTP status, a 422 (or any answer but 201) to `power_on` refuses at once as
  before, and the bound's refusal names the last failed read, if the last read failed.
- The workflow's other DigitalOcean reads and its resize request use `curl -sSf` in place of
  `-sf`, so a refused request prints its HTTP status instead of exiting 22 with no message.
  The resize request keeps no wait of its own. If it is refused, the step fails with curl's
  message, and the power-on step after it brings the Droplet back.
- The step is `bash scripts/droplet_power_on.sh`, no longer inline (review of 1698a0190).
  Its body moved unchanged, its 30 minutes and 30 s written in it. A first version read both
  from the environment, which only the test set, a binding for a test alone; the test now
  supplies time instead, on a fake clock (review of 7df611dd). The other steps' waits stay
  inline: they share none of its helpers.
  - The job checks out first, before the shutdown, so the script is there whenever the
    Droplet can be off. A failed checkout stops the job before it shuts anything down.
  - `platform/cutover.json` deletes the script with the old stack, as it does the workflow and
    the `tests` suite.
- `tests/test_droplet_power_on.py` holds it, in the old stack's suite, which
  `affected_tests.py` selects whenever the script or the workflow changes (they are named in
  its text). Before this it was checked locally and never committed, so a later edit could
  have brought back `-e` or dropped `--max-time` with CI still green.
  - It runs the workflow's own step text as the runner runs it (`bash -e`, from the checkout)
    on a fake clock, with the script's own 30 minutes and 30 s. `curl` and `sleep` are bash
    functions handed to the step in its environment (`BASH_FUNC_curl%%`), so the script's
    own words call them. Each asks the test's server, over bash's `/dev/tcp`, as its case.
    `curl` records how long each request took: its delay or, past the `--max-time` read from
    its own arguments, that limit, then 000. `sleep N` moves the case's clock by N and the
    requests' time since the last pause, and sets the script's `SECONDS` to it. `pause` and
    the loop read `SECONDS` in the script's main shell, so the function moves the clock they
    read.
  - No assertion reads wall time, so a loaded runner only slows it. The file takes about 5 s
    of CPU (the real `jq`, 180 rounds a bound case). Three runs beside `scripts/tests` and
    four busy loops on four cores (load 6 to 10) passed, in 13 to 19 s. The file is not on
    `.github/heavy-test-files.txt`, so the required gate runs it.
  - That fake answers 422 to a `power_on` while the Droplet reads locked, the resize runs, or
    another `power_on` runs. Its history, if read, has a next page. Its reads can answer a
    failure once or every time, can be slow (past `--max-time` they end as curl's do, with
    000), and can answer 200 with a body that is not JSON.
  - Twenty-one cases:
    - no resize id, locked then idle;
    - the resize in progress, then completed;
    - a history longer than one page (never read);
    - a `power_on` that ends errored (asked again);
    - already active;
    - `power_on` answering 422 (refused at once);
    - a 503 once on the Droplet's read, a 429 once on the action's, and no answer once (each
      recovers);
    - a 503 on the Droplet's read, a 500 on the action's, and no answer, each until the bound
      (refused then, naming the last);
    - a 404 on the Droplet's read and on the action's (refused at once, after one read);
    - locked for the whole bound;
    - a resize that never ends;
    - a 200 that is not JSON on every read (refused after the bound, naming the recovery);
    - a slow failure (20 s, then 504) on every read, and a read that hangs every time (cut at
      `--max-time`, 000), each refused by the clock, naming the last;
    - a slow failure once and a hang once, each then answering (recovers).
  - On the clock, no request runs past 30 s, and every run ends within 30 minutes and a
    pause. Only a case whose reads take time (slow or hung) may add its last round's three
    requests, so a deadline moved past 30 minutes fails (review of 7377e095a). Each refused
    at the bound waited the whole 30 minutes. Each refusal's last line holds `MANUAL
    RECOVERY NEEDED`, and the history is never read. One more test holds the wiring: the
    step runs the script `if: always()`, and the checkout comes first.
  - The resize step's handoff is held too (review of 7377e095a). Its own run text, against
    the same fake, with a resize that outlasts its 30 minutes: it refuses "resize timed out"
    at 30 minutes on the clock, with `RESIZE_ACTION=7` in `$GITHUB_ENV`. And cancelled
    mid-poll (its third read never answers, and its process group is killed there): the id
    is already handed on. That is why the line comes before the loop: after it, a timed-out
    resize would still hand it on, but a cancelled job's power-on step would wait on
    `locked` alone.
  - The tests claim `uptime-and-alarms:A Resize Never Leaves The Production Droplet Off
    Silently`, a requirement this PR adds to `openspec/specs/uptime-and-alarms/spec.md` with
    four scenarios. "Layered Bounded Host Recovery", claimed first, is the on-box watchdogs'
    (review of 7df611dd). `openspec/specs/` is the retiring stack's as-built record
    (`openspec/config.yaml`), not frozen; the cutover deletes it with `tests/` and the
    workflow. No `docs/commitments.md` row: that table holds the Direction's and the ADRs'
    commitments, and its proofs must outlast the cutover, which deletes this test.
  - Each mutation of the script or the workflow fails the committed test (of 23):
    - the loop by count, not the clock: 2 fail;
    - the deadline 1880, not 1800: 6;
    - `request`'s `--max-time` dropped: 2;
    - `--max-time` 60, not 30: 2;
    - a 000, 429 or 5xx read refused at once: 10;
    - every failed read asked again: 2;
    - the resize's action not waited out: 5;
    - `locked` unread: 2;
    - the `power_on`'s own action untracked: 1;
    - `-e` brought back: 1 (the body that is not JSON ends the step with no refusal);
    - the resize step's `RESIZE_ACTION` line moved after its poll loop: 1 (the cancelled run);
    - that line dropped: 1.
  - Checked locally besides: `actionlint`, `yaml.safe_load`, and `bash -n` on every step.
    Before the move, the same cases (in a local harness, then twenty) failed eight against
    fad98c4: each bound case ran its 180 rounds past the bound, and the slow failure and both
    hangs were killed at 40 s with no refusal printed.
