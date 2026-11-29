# sandbox-ceiling-alert as built (2026-11-28)

The founder keeps E2B on Hobby (2026-11-28): "we will need a way of knowing when we hit this
limit so we can upgrade then". The control record's `sandbox_concurrency_ceiling` is Hobby's
10 (`untangle/placement-adr`, ADR-040 "Consequences"). The `tasks.md` Step 5 line asked for the
canary's alarm (`platform/deploy/alarm.ts`) to read the team's live sandboxes against that
ceiling, to page at 80% and 100%, and to page at once when E2B refuses a create for
concurrency. The research below moved where the reading happens. The page goes through the
same pager.

## Research (Fact 14), 2026-11-28

Sources: E2B's OpenAPI document (`e2b-dev/infra` `spec/openapi.yml`) and its API server's
source, both read on `main` at `75d4fae5065c4a0ebf3a2c4dfeb28f79d8fd9d99`; the repo's live
probes (`openspec/changes/clean-sheet-platform/sandbox-probe.md`). No E2B call was made.

1. **The team's concurrent sandboxes: two APIs, and one is enough.**
   - `GET /teams/{teamID}/metrics/max?metric=concurrent_sandboxes&start=&end=` exists. It
     takes the project's API key (`ApiKeyAuth`, `X-API-Key`), the credential we hold. Its
     `start` and `end` are Unix seconds (by default the last 7 days), and it answers
     `{timestampUnix, value}`: the most sandboxes running at once in the window, a count.
     The handler (`handlers/team_metrics_max.go`) reads ClickHouse, which the API fills from
     samples exported every 5 s (`metrics/team.go` `ExportPeriod`). So it lags the moment.
     It needs the team's id in its path (a UUID or `prj_` id), and the handler answers `403`
     when the id is not the key's team. Nothing we hold names the team: the list's
     `clientID` is a fixed compatibility value (`sandboxes_list.go`), and no `ApiKeyAuth`
     call returns the team's id. Using it would mean a new configured value.
   - `GET /v2/sandboxes?state=running` answers `X-Total-Running`: "Number of running
     sandboxes matching the filters, before pagination is applied" (the `XTotalRunning`
     header). With no other filter, that is the team's count, now. The live probes saw it
     (`sandbox-probe.md`). The sandbox Worker already reads it at every admission
     (`sandbox/src/e2b.ts` `running`, `limit=1`), so it costs one call it already makes.
   - Rate limits: E2B limits a team's list calls per second by its plan (`TeamLimits`
     `apiTeamRpsList`, `middleware/ratelimit/ratelimit.go`), and other routes by flag
     configuration. Neither publishes a number. The admission's one list call a start is far
     below either.
   - **Chosen: the count at each admission.** Every start that needs one more running
     sandbox reads the count and holds it against the ceiling (`control.ts` `#ensure`).
     Every rise the platform causes goes through that admission, so a reading taken there
     misses no rise that matters. A sandbox outside the platform (a template check's) is
     seen at the next start, which is the first moment it can block one. `metrics/max` would
     see peaks between two looks, but nothing looks except a start, and it needs an id we
     don't hold.
2. **What E2B answers when a create or resume hits the limit.** `429`, with the body
   `{"code": 429, "message": "you have reached the maximum number of concurrent E2B
   sandboxes (<limit>). If you need more, please visit 'https://e2b.dev/docs/billing'"}` and
   no `error_code` (`orchestrator/create_join.go` `reserveStart`;
   `apierrors/httperror` omits an empty `error_code`). A resume (`POST
   /v2/sandboxes/{id}/connect`) reserves its start the same way, so it answers the same.
   E2B's API rate limiter also answers `429` (`"Rate limit exceeded"`), and it always sets
   `Retry-After` with `RateLimit-*` (`middleware/ratelimit/ratelimit.go` `writeRateLimitResult`).
   The concurrency refusal sets no `Retry-After`; the only other handler that does is the
   pause's. So `Retry-After` tells the two apart. (The first push said only the message text
   did; #5867's review of `b4ab0e1c4` found the header.)
   `503` and `sandbox_capacity_unavailable` mean E2B has no capacity to place a sandbox.
   That is E2B's own outage, not our plan, so it makes the run wait but sends no page.
3. **Where the refusal is seen.** In the sandbox Worker's admission, `control.ts`
   `#ensure`: its `catch` takes E2B's no-room answer (`noRoom`) and puts the run in the line
   (`slots.ts`). Nothing else sees it. The refusal is one log-free fact, so it reaches the
   pager with no log reader.
4. **The canary's alarm cannot read either half.**
   - The live ceiling is the control record in KV, which `mode control` edits with no
     deploy. The canary's workflow holds no Cloudflare token (`canary.ts`: "the workflow
     holds no Cloudflare token to read the record"; the kit passes `--closed` for that
     reason). `platform/deploy/control.json` is only the dark record the first deploy
     writes. After the founder raises the ceiling with `mode control`, as the page asks,
     that file would still say 10.
   - The refusal happens inside the sandbox Worker, which GitHub's runners can't reach.
   - So the alarm would need a second copy of the ceiling, kept by hand, and it still could
     not see the refusal.
   - The one place where the live count, the live ceiling and the refusal all meet is the
     admission, which runs on every start.
5. **The pager, and the one way out.**
   - The canary's pager is Pushover: `contract/canary.json` `pager`, through
     `contract/src/canary.ts` `pageForm`. `deploy/alarm.ts` sends to it (the `platform-down`
     issue, then the ladder), and so does the doors' clock when its dispatch fails
     (`doors/src/canary-clock.ts`, twice an hour, high priority).
   - The pager's keys are the doors' optional secrets (`deploy/platform.json` `clock`, the
     kit's `CLOCK_SECRETS`).
   - The sandbox Worker reaches E2B and nothing else (`sandbox/guards/config.test.ts`, which
     keeps the Worker that holds the E2B key and the egress tokens' custody off every other
     host). So it cannot page itself without widening that.
   - Its one way to another Worker is a queue to the doors. The ring queue is already there
     (`RING`, `{owner}`).

## Decided

1. **The admission's reading.** `#ensure` works out what is taken (`taken`): E2B's count
   plus the slots that renewals hold (`reserved`), plus 1 once the start has its own
   sandbox. It gives that to the line (`SlotLine.read`) at three points:
   - when it waits at the ceiling;
   - after a resume or create goes through;
   - when E2B refuses one more running sandbox.
   `E2b.create` and `E2b.connect` throw E2B's `429` with no `Retry-After` as `AtLimit`
   (`E2bError.retryAfter`, read from every answer in `transport.ts` `api`). So a `429` from
   any other call, such as the list, or E2B's rate limit on a create, is not taken for a
   refusal: the run still waits (`noRoom`), unpaged.
   A failed reading is logged and never fails the start, as `#took` is.
2. **The line tells the founder** (`slots.ts` `read`; the `told` table, migration 2,
   pinned). It tells one of three things:
   - `near`: at least 80% of the ceiling is taken (`taken * 5 >= ceiling * 4`, 8 of 10);
   - `full`: the whole ceiling is taken, so the next start waits;
   - `refused`: E2B refused, whatever the count.
   Each is told once a day while starts still read it (`RETELL_MS`), and at once at a
   raised ceiling. The row keeps the ceiling and the time it was told at. So a raised
   ceiling, the act every page asks for, arms each one again; a lasting need is told daily,
   which tells it apart from a one-off spike; and nothing pages every tick.
   - Only a raise tells it again at once, never a fall. Each owner's object reads the
     control record from KV through its edge cache (about 60 s), so for about a minute after
     a change starts read the old and the new ceiling in turn. A rule of "any other ceiling"
     paged at every alternating start (#5867's review of `2412af20e`). A fall is left to the
     daily retell: it never needs the founder sooner.
   - Why daily, not "once a ceiling" as first built: the line cannot learn whether
     Pushover took a page. The doors send it, the sandbox Worker reaches nothing else, and
     no channel comes back. Told once forever, a page lost on the way (the doors deployed
     with no pager keys, as production is today, or Pushover down past the queue's retries)
     would never fire again at that ceiling (#5867's review of `b4ab0e1c4`, Important 1).
     Told daily, a lost page is told again the next day the room is still that full.
   - The row is claimed before the send, since the send lets another call into the object:
     however many starts read at once, one page goes. A send the queue refuses gives the
     claim back, so the next reading tries again.
   - `full` also marks `near` as told, because falling back to 80% after 100% is not news.
   - An unknown count (`null`) tells nothing, except a refusal.
   - The pages are Pushover's high priority, as the clock's are. They are a capacity
     warning, not the alarm's emergency ladder.
3. **What each page says to do:** "Upgrade the E2B plan, then raise
   sandbox_concurrency_ceiling to the new plan's limit with the deploy kit's mode control
   (platform/deploy/checklist.md)." It also gives the count and the ceiling, so the founder
   can see which page it is.
4. **The pager queue** (`PAGES`, `tinyassets-pager`) carries a `contract/src/canary.ts`
   `Page`.
   - The sandbox Worker is its one producer (`sandbox/guards/rules.ts`). The doors are its
     one consumer (`doors/src/pager.ts` `pagerQueue`, by `QUEUES.PAGES`).
   - The doors read each message strictly (`pageOf`) and send it with the pager's keys they
     already hold.
   - A page out of shape is dropped loudly. A page with no keys to send it, or one
     Pushover refuses, fails loudly: logged and retried by the queue, which keeps one it
     gives up on in the consumer's dead-letter queue (`tinyassets-pager-dlq`), to be seen.
   - The deploy kit makes the queue and its dead-letter queue from the configs, as it
     makes every other queue (`deploy/facts.ts`).
   - **A forward change names the doors** (`deploy/platform.json` `forward`): the queue is
     an edge outside the binding graph, and the doors' version before throw on its every
     batch. A rollback past this change stops at the doors, as it stops at the sandbox
     Worker for its line's migration 2 (#5867's review, Important 3).
   - One pager, two senders in the doors. The clock's page and the queue's go through one
     function, `pageFounder`, so the doors now have one way to the pager instead of two
     copies of the key reads and the fetch.
5. **The canary's alarm (`alarm.ts`) is unchanged.** It reads neither half (Research 4).
   This uses the same pager, its keys and its form, with no second alert system: no issue
   and no ladder for a warning that needs one act.

## Untangle

- Found and fixed: the doors' clock held its own copy of the pager call (the key reads, the
  form and the fetch). It and the pager queue now share `pager.ts` `pageFounder`.
- Found and fixed: the `tasks.md` line named `alarm.ts` and `/teams/{id}/metrics/max`, both
  of which the research ruled out. The line is ticked as built. The P18 item below it said
  every log-only alert needs a Cloudflare log token. Of its four, that is no longer true of
  the sandbox Worker's three (`sandbox_renewal_refused`, `sandbox_runner_mismatch`,
  `sandbox_move_stuck`): they can page on `PAGES`. The fourth, `exceededMemory`, is
  Cloudflare's. The item now says so and stays open, and `sandbox_waiting` at the ceiling is
  this item's.
- Kept: `noRoom` still treats every `429` and `503` as no room, so a start waits. Only a
  create's or a resume's `429` (`AtLimit`) pages.
- Found and fixed: the first push said E2B's two `429`s could not be told apart and paged
  both as a refusal. `Retry-After` tells them apart (Research 2), and only the concurrency
  one pages.
- Found and fixed: `owner/guards/rules.ts`'s hold said a bound queue's consumer "reaches no
  owner"; the ring's reaches one, and grants nothing. It says so now.

## Tests

- `sandbox/test/sandbox.test.ts` "the founder's pages of the room", in workerd against the
  fake E2B. The fake is now the pager queue's consumer too, and records each page.
  - Three starts at a ceiling of 105, with 103 other sandboxes running, page at 104 of 105
    (80%) and at 105 of 105. The third start waits and pages nothing new the same day.
  - Raising the ceiling to 106 in the record pages once more. The queue's order proves that
    nothing more was sent at 105.
  - These tests go through starts to the one line of the platform, so their ceilings (105 to
    108) are above every other the test file reads: a told page stands a day against any
    ceiling at or below its own.
  - E2B's `429` on a create pages at once ("E2B refused a sandbox"), and the run waits.
  - E2B's rate-limit `429` (with `Retry-After`) makes the run wait and pages nothing: the
    later concurrency refusal's page is the only one, and names its own reading.
  - On a line of its own, eight reads at once send one page, the same reading a moment
    later none, and a day on (the fake clock) one more.
  - On a line of its own, readings at a ceiling, then a raised one, then the old one again
    (the edge cache's stale read) send two pages, not three, for `near` and for `full`.
  - Each page asks for the upgrade and the raise.
- `doors/test/pager.test.ts`, through the doors' queue entry:
  - each page reaches Pushover with the keys, at high priority;
  - five pages out of shape are dropped and sent nowhere;
  - with no keys, a page fails loudly and is retried, for the dead-letter queue to keep;
  - when Pushover answers `500`, the page is retried.
- `doors/test/canary-clock.test.ts` is unchanged and passes, so the clock's page goes
  through `pageFounder` as before.
