# import-host-pending as built (2026-12-19)

The import window's census failed live (workflow "Import window (manual)", run 50516604422,
mode census, run `reh2`). `host.py ensure` made the Droplet. `wait_active` read it `active`,
and then the reserved IP's assign got `HTTP 422: id=unprocessable_entity; message=Droplet
already has a pending event.` `active` does not say whether the Droplet's own actions are
done. The fake account never had a pending event, so the guard tests passed.

## Research (read 2026-12-19)

- DigitalOcean API reference, Droplet Actions, introduction
  (https://docs.digitalocean.com/reference/api/reference/droplet-actions/): "If a Droplet
  action is uncompleted it may block the creation of a subsequent action for that Droplet,
  the locked attribute of the Droplet will be true and attempts to create a Droplet action
  will fail with a status of 422."
- The same reference, Droplets (https://docs.digitalocean.com/reference/api/reference/droplets/):
  `locked` is a required boolean on every Droplet. Create answers 202, which "does not indicate
  the success or failure of the operation".
- The same reference, Reserved IP Actions
  (https://docs.digitalocean.com/reference/api/reference/reserved-ip-actions/): an assign
  names the Droplet, and the reference lists no 422. The live run shows that an assign meets
  the Droplet's lock.
- DigitalOcean's Terraform provider (`digitalocean/droplet/resource_droplet.go` on `main`)
  waits for `locked` to be `false` before it destroys a Droplet, and its status wait skips any
  read that shows the Droplet locked.

The research named a better signal than listing `GET /v2/droplets/{id}/actions` for none
`in-progress`. `locked` is on the Droplet read that host.py already makes, and DigitalOcean
documents it as the state that makes a new action fail with 422. Listing actions would also
need pagination.

## As built

1. **One rule for a request that is an event on the Droplet** (`host.py` `on_droplet`). The
   request is made once the Droplet is made (not `new`) and reads `locked: false`. It is made
   again only while DigitalOcean answers 422 with "pending event", because the lock can lag the
   event, as it did live. Every attempt shares one bound: 60 reads, 10 seconds apart (ten
   minutes), the bound `wait_active` had. Any other error is raised as before, so a 422 of
   another kind refuses at once (Fact 8). Running out of time refuses as `Droplet <id> still
   had an event pending after ten minutes`.
   - `wait_active` is gone. Census's assign waits through `on_droplet`.
2. **destroy has the same race, so it uses the same rule** (Fact 17). A `clean` soon after a
   census, or one run while DigitalOcean is acting on the host, could get the same 422 for its
   delete. If the Droplet stays locked past the bound, destroy reports it as a failed delete:
   `::error::` names the Droplet, says it may still be billing, and exits 1.
   - The other calls have no such race. Create comes before any Droplet exists. The listings
     and the reserved IP reads are reads. Tags are set at create, and a delete unassigns the
     reserved IP, so host.py makes no tag or unassign call.
3. **Departure: a census no longer waits for `active` before it assigns.** It waits for "not
   `new`, and unlocked", which `destroy` needs too: a powered-off host must still be
   destroyable. An import host that census finds `off` would now get its reserved IP, and `pin`
   then refuses it loudly when no key answers. host.py never powers a host off.
4. **The fake account has a pending event** (`guards/fake_do.py`). A Droplet's `pending` is how
   many reads its event has left, and every read of the Droplet counts one down, so the fake's
   clock is its reads. Until then the Droplet reads `locked`, unless `lock_lags` is set (the
   case seen live). An assign to it, or its delete, answers DigitalOcean's 422 with the live
   message. `make_pending` gives these fields to the Droplet census makes, and `refuse` gives
   any call a 422 of another kind.

## Tests and mutations

`guards/host.test.ts`, "the Droplet's own pending event", adds three cases. Against main's
`host.py`, all three fail and the other 20 pass.

Each mutation of `host.py`, and the cases that fail on it:

- The wait removed (`if True:` in place of the `new`/`locked` check): census asks once, and
  destroy deletes once.
- The retry removed (every 422 raised): census with a lagging lock, the never-ending event
  (the wrong refusal), and destroy.
- Any 422 retried (the "pending event" check dropped): another 422 refuses at once.
- destroy's delete made directly, as before: destroy deletes once it ends.

## Checked and left

- `.github/workflows/droplet-resize.yml` posts Droplet actions to the old stack's production
  Droplet. Its resize follows a shutdown from inside the OS, so no Droplet action is pending
  then. Its power-on, after a resize that timed out, could meet the lock, but it fails the step
  loudly. That workflow is the retiring stack's (fixes only) and acts on a production system,
  which this lane may not touch, so the coordinator decides on it.
