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
   - It reads them in that order, every 10 seconds, for at most ten minutes: 60 reads, the
     bound `wait_active` had.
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
   - Each read of the Droplet counts all three down, so the fake's clock is its reads.
   - While any count is left, an assign to the Droplet or its delete answers 422 with the
     live message.
   - A made Droplet reads `new` once and takes `make_pending`'s counts. `more_actions` gives
     its actions list a next page. `refuse` gives any call a 422.

## Tests and mutations

`guards/host.test.ts`, "the Droplet's own pending event", has three cases:

- Census, with each signal alone (`new`, `locked`, `pending`), assigns once that signal clears,
  and asks only once.
- Census refuses an event that never ends, the live run's 422 met once the Droplet reads idle
  (one attempt), and an actions list longer than one page.
- Destroy, with each signal alone, deletes once. When the event never ends, it names the
  Droplet and deletes nothing.

They were written first. Against this PR's first head (which read `locked` alone and retried
on message text) and against main's `host.py`, all three fail and the other 20 pass. Each
mutation of `host.py` below fails at least one case:

- `new` unread: census and destroy.
- `locked` unread: all three.
- The actions list unread: all three.
- The page check dropped: census's refusals.
- destroy's delete made directly, as before: destroy.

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
- Its bound is 30 minutes, the resize step's own.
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
- Checked locally, not committed: `actionlint` and `yaml.safe_load` pass, and `bash -n` passes
  on the extracted step. The step was also run, as the runner runs it, against a fake `curl`.
  That fake answers 422 to a `power_on` while the Droplet reads locked, the resize runs, or
  another `power_on` runs. Its history, if read, has a next page. Its reads can answer a
  failure once, or every time.
  - Sixteen cases:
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
    - a resize that never ends.
  - The new step passes all sixteen and never reads the history.
  - This PR's previous head (5c8571a) fails the six cases with a failed read, refusing at the
    first one.
  - Each mutation fails at least one case:
    - a 000, 429 or 5xx read refused at once: 6 fail;
    - every failed read asked again: 2;
    - the resize's action not waited out: 5;
    - `locked` unread: 2;
    - the `power_on`'s own action untracked: 1.
  - The resize step, run with a stub `curl`, writes `RESIZE_ACTION=7` for an action with id 7,
    and nothing for an answer with no id (the round before).
