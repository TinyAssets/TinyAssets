# vendor-limit-reset as built (2026-12-08)

`untangle/vendor-limit-reset`, part 1 of 2: the expand step. The research
(`vendor-limit-fallbacks.research.md`, the coordinator's, not in the repo, section 7, PR order
step 2) read main 014f40305 (#5959), four stage deploy runs' `apply` logs and OpenRouter's public
docs (`api_reference/limits`, `errors-and-debugging`, `routing/model-fallbacks`, the free
variant page, the FAQ); no key, and nothing called on stage, production or a vendor.

## Why

On stage, 2026-12-08, three canary full runs on the canary owner's free OpenRouter key ended
`vendor_limit` (429). OpenRouter refuses a free key for two kinds of limit that look the same in
the body ("Rate limit exceeded", `error_type: rate_limit_exceeded`): its own free-model limits
(20 a minute, 50 a day under 10 credits, per account, the day UTC's), and an upstream provider's
busy pool. Only its own carry `X-RateLimit-Reset`, "the reset time in milliseconds since the
Unix epoch" (limits page). pi's record states no reset, so `#hold` stopped each cron of the agent
until its owner ran it by hand, for a limit that lifts within a minute or at 00:00Z, and the
canary's line said neither what refused nor when it lifts.

## The design: the reset is record data, read by the trusted side

- **Record data** (Direction 2): which header states a vendor's reset, and in what unit, is the
  vendor's difference, so it is in its source record (`limit_reset`), beside `credit.refused`
  and `fallbacks`; no vendor is named in code. A source that states none carries none.
- **Read by the trusted side:** the gateway sees the vendor's status and headers on every
  metered call and settles each one through the doors (`egress_settle`); the engine's report is
  the untrusted sandbox's, and pi-ai's error text carries no headers. The settle already carries
  the status, so the reset rides the same settle, and the owner keeps it on the run.
- **One reset a run:** its engine's stated reset or its egress door's, whichever is later
  (`runs.ts` `latest`). The hold and the notice read it, whichever lands first.

Rejected:

- **A per-kind code set read from the body** (`free-models-per-day`,
  `upstream_provider_shared_pool`): the documented body does not tell the kinds apart, so it
  would rest on undocumented vendor strings.
  - Reversed by part 7: the vendor's API reference says to branch on `limit_source`, and its
    blog names its values; the record maps them, never code.
- **Matching vendor text in the engine's record:** it puts a vendor's words in an engine's
  record, copied into every engine on that vendor, and reads the untrusted sandbox's report.
- **The canary reading the key endpoint** (`GET /api/v1/key`'s `free_model_daily_requests`):
  it needs a record path, a number in the gateway's credit answer and a migration, covers the
  day alone, and says how much is left, not when it resets. Left as a measurement option.

## As built (part 1)

- **Record:** `schema.ts` `LimitReset` `{header, unit, cite}`, checked by `check.ts`
  `limitResetSpec`: the header by the gateway's own header-name rule (`egress-scope.ts`
  `HEADER`, now exported), the unit `s` or `ms` (seconds or milliseconds since the epoch: `s`
  is the platform's own unit, which a record may state as is), the cite an https page.
  OpenRouter's: `x-ratelimit-reset`, `ms`, citing its limits page. Nothing reads it until
  part 2.
- **Handed shape:** `handed.json` `spend_ended.dropped: ["reset"]`, taken and not yet handed:
  the gateway deploys before the owner, so the owner's version before must never be handed it
  (`deploy/handed.ts`; the research wrote `optional`, which the guard refuses until the stage
  serves this owner). `MeterOutcome`'s `failed` gains `reset`. The owner's `spendOutcome`
  takes a whole number of seconds from 0 to `RESET_LATEST_S`, on a `failed` spend alone, and
  refuses anything else `invalid`.
  `RESET_LATEST_S` (`limits.ts`, its reason there) was `run-events.ts`'s private `LATEST_S`,
  the engine's bound: one bound now holds both sides.
- **Settle:** migration 48 adds `runs.vendor_reset`, the latest reset stated for the run
  (exported with the run; `FORWARD`'s `RUNS_RESET`, declared before the cutover, when no owner
  keeps a generation; its capture triggers rebuilt to image it). The settle door hands a
  stated reset to `Runs.vendorReset`.
- **Hold:** `events` holds a run that brings the limit to `latest(vendor_reset, the batch's)`,
  as before from the batch; `vendorReset` keeps a later reset and, where the run already
  settled the limit into its code, holds again and sets the notice's reset, as a later batch
  stating one does. `#limited` is the hold and its notice, the one place both paths call.
- **Probe:** `probeState` takes the run it reads (`run_id`) and answers `run: {refused, reset}`
  or null: each status outside 2xx its calls were settled with and how many
  (`Egress.refusedOf`, the egress ledger), and the run's reset. `canary.state` takes the run's
  id, as `canary.move` does, and the doors hand it on.
- **Canary:** the failed line's owner state ends `run: refused=429x4 reset=+53s` (or
  `refused=none`, `reset=none`), through the line's own printers (`count`, `since`); `?` for
  anything else. Codes, counts and times alone (`canary-codes-only.md`).
- **Drift fixed:** `vendor-limit-stop.md` decision 4 said the hold comes from the batch alone;
  corrected in place.

## Decided past the research

1. **The run's column holds the latest reset from either side**, not the egress door's alone.
   The notice keeps only its newest reset, so a settle that states an earlier reset than the
   engine's batch would have shown the earlier one; one column read through `latest` keeps
   both orders the same. The probe's reset may then be an engine's (Claude Code's `resetsAt`):
   the sandbox's report, which the canary already takes for its run's outcome, so it gives the
   sandbox no power it lacks.
2. **`probeState` names its run by id.** It took none; the canary knows its failed run's id. The
   door table takes `run_id` optional, the request omitted, while the doors' version before
   calls with none (the owner deploys first); owed below.
3. **The statuses are the vendor's, through the door** (`canary-codes-only.md`'s owed "the
   egress door's refusals for it", as the research's section 3(b) reads it); the door's own
   refusal codes (`egress_*`) are not added.

## Problems found (untangle step 2)

- The reset bound was a private copy the settle would have needed again: one constant.
- The hold and its notice were inline in `events`, and the settle needs both: `#limited`.
- The header-name rule was private to `egress-scope.ts`; the record check reuses it.

## The tests that fail first

- `owner/test/runs.test.ts` "holds an agent's schedules until the reset its vendor stated at
  the gateway, where its engine states none, whichever of the two lands first": a pi run on a
  key, a call its vendor answered, then a 429 settle with `reset` and pi's `auto_retry_end`
  report, in both orders: the cron's
  `next_at` is its first 07:00 UTC at or after the reset, the one notice's reset is it, and the
  probe reads `{refused: [{status: 429, count: 1}], reset}`. On main the settle is refused
  `invalid` and the cron stops (`next_at` null).
- `owner/test/egress.test.ts` "keep the reset a refused call's vendor stated on its run ...":
  a negative, fractional, text, null, past-bound or unknown-outcome reset is refused; later
  calls move it only later. On main every reset is refused.
- `sources/guards/sources.test.ts` "say when a vendor's limit resets only as ...": OpenRouter's
  is read; a bad header, unit or cite, a missing field, or a CLI record's is refused. On main
  the record carries none and any `limit_reset` is refused.
- `deploy/guards/canary.test.ts`: the failed line prints `run: refused=429x4 reset=+NNs`, and
  `?` for anything else. On main it prints no run.
- `doors/test/operator.test.ts` "canary.state reads ... with the run it names": the doors hand
  the owner the run's id.

## As built (part 2)

`untangle/vendor-limit-reset-gateway`, the research's PR order step 3, after #5965 merged.

- **Gateway:** a metered call its vendor answered outside 2xx settles `failed` with the reset
  the header its provider's record names states (`forward.ts` `statedReset`): a plain decimal
  number in the record's unit, `ms` divided by 1000, rounded up to whole seconds since the
  epoch so no hold ends before the vendor's reset. No header, a value that is no plain
  number (`1e15`, `-1000`, `0x10`, two values joined), a call it served, or a provider whose
  record names none: `failed` with no reset, as before.
- **One bound, both sides:** `contract/src/gateway.ts` `vendorReset` is the reset a settle
  carries, whole seconds from 0 to `RESET_LATEST_S`. The owner's `spendOutcome` refuses a
  settle outside it (`invalid`), and the gateway states none outside it, so a vendor's past-bound
  header costs the call its reset, never its settle.
- **The record by its provider:** the gateway knows a key's sealed upstream, not its source,
  as a run knows its key's provider and not its source. `catalog.ts` `providerVendor` (once
  `providerFallbacks`) answers the fields a vendor states the same for each record of its
  provider, `schema.ts` `VENDOR_KEYS` (`fallbacks`, `limit_reset`; part 7 adds
  `limit_class`), and `checkedTogether` holds
  each of them to one value a provider. The runner reads its `fallbacks`, the gateway its
  `limit_reset`.
- **Handed shape:** `spend_ended.reset` moves from `dropped` to `optional`: the owner on main
  takes it (#5965), and the gateway now hands it.

## Decided past the research (part 2)

1. **The record is found by the key's provider**, through the one lookup the runner already
   used for `fallbacks`, made general; the research said the gateway reads it "as it reads the
   record's `credit` and `fallbacks`", but the gateway is handed `credit` by the owner and never
   read `fallbacks`. Handing it with the reservation instead would change `metering`'s shape
   for data the gateway already bundles.
2. **Rounded up, not down:** a reset in milliseconds, or a fractional second, holds to the
   next whole second, so the owner never runs a schedule before the vendor's limit lifts.
3. **Any status outside 2xx**, not 429 alone: the record names the header, and a vendor that
   states one on another refusal states when that call may go again.

## Carried from #5965's review

- **The late settle.** A run that ended `vendor_limit` whose last refused call settles, with a
  reset, after a later run of the same agent and client was served re-holds that agent's
  schedules to the stated reset (`Runs.vendorReset`, where the run's code is `vendor_limit`).
  It stands: the settle is a refusal the vendor answered, with its own reset, so the hold
  ends at that reset or at the next served run. Part 2 keeps it rare: the egress door settles a
  refused call once its answer ends, as its engine reads the refusal, well before its run can
  end and a later one be served (`doors/src/egress.ts`, step 4); a settle that does not land
  then, after its one retry, is settled `lost` by the owner, with no reset.
- **The kit and doors order.** A canary ahead of the doors' version is refused `invalid` for
  `canary.state`'s `run_id`, and its failed line omits the owner's state (`unread`) until the
  doors serve the version.

## Problems found (untangle step 2, part 2)

- The reset bound was spelled out in `spendOutcome` and would have been again in the gateway:
  one predicate, `vendorReset`.
- Finding a vendor's field by provider was a function and a check for `fallbacks` alone; a
  second field would have copied both: `VENDOR_KEYS` and `providerVendor`.

## The tests that fail first (part 2)

- `gateway/test/entry.test.ts` "settles a call its vendor refused with the reset the header its
  source's record names states ...": OpenRouter's 429 with `x-ratelimit-reset` in milliseconds
  settles `failed` with its reset in whole seconds, rounded up, and at `RESET_LATEST_S`; no
  header, a value that is no plain number or past the bound, a 200, and OpenAI's (whose record
  names none) give none; a record in seconds reads the number as is. On main every refused call
  settles `{"state": "failed"}`.
- `sources/guards/sources.test.ts` "say when a vendor's limit resets only as ...": a provider's
  records that state two `limit_reset`s are refused, and the provider's is read by its
  provider. On main the two load.

## As built (part 3)

`untangle/vendor-limit-reset-body`. The research (`vendor-reset-body.research.md`, the
coordinator's, not in the repo) read main 9a1322d5c (#5966), the `apply` logs of five stage
deploys of 2026-12-08, OpenRouter's public docs and blog, and public third-party captures; no
key, and nothing called on stage, production or a vendor.

**Why.** Stage deploy 48065105146, the first whose gateway read the header, still printed
`refused=429x4 reset=none`: the same 923-byte refusal, four times over 3.5 hours. OpenRouter's
API reference puts its account limit's reset in an `X-RateLimit-Reset` header alone, but its
blog ("LLM API Rate Limits", 2026-11-11) and every third-party body capture since 2025 show a
copy in the refused body, at `error.metadata.headers["X-RateLimit-Reset"]`, as milliseconds
written as text. An upstream provider's 429 carries neither. Whether the account limit met
inside a `models` fallback walk keeps the header is undocumented; the canary's calls carry
`models`. So the gateway reads the body's copy too.

- **Record:** `limit_reset` takes `path` beside `header`, each optional and at least one
  (`check.ts` `limitResetSpec`); the path by the gateway's own rule for a path through a
  vendor's JSON answer (`egress-scope.ts` `answerPath`, now exported), as `credit` and
  `listing` paths are. OpenRouter's adds `["error", "metadata", "headers",
  "X-RateLimit-Reset"]` and cites the blog, the one vendor page that shows both carriers.
- **Gateway:** on a refused metered call, the header is read first (`statedReset`). Where it
  states none and the record names a `path`, the refusal is teed, as the 2xx branch tees its
  meters: the caller's branch goes on unchanged, and the other is read by `boundedJson` to
  `REFUSAL_ANSWER_MAX` (16 KiB, its reason beside it) and the value at the path taken
  (`answeredReset`). Both carriers go through one parse (`resetOf`): a plain decimal number as
  text, or a safe integer, in the record's unit, rounded up, held to `vendorReset`. A body past
  the bound, not JSON, with no number at the path, or whose read fails (the caller's cancel
  aborts the request) states none, and the call still settles `failed`. Only the integer
  leaves the read; no vendor text is kept or printed.
- **What it costs:** at most 16 KiB and a chunk buffered per refused call while its caller
  reads, one parse of at most 16 KiB, no slots, no handed-shape change (`spend_ended.reset` is
  already optional).
- **Comments corrected:** `answer.ts` (a refusal is read, from a branch, to its bound) and
  `forward.ts`'s header.

Rejected:

- **A `limit_kind` code** (reversed by part 7, `limit_class`: the hold differs by it): a
  stated reset or none already is the kind (the account's limits
  state one, an upstream refusal none; per-minute or daily is its distance), and nothing would
  read a kind differently from its reset.
- **Reading `limit_source`** (reversed by part 7: an upstream refusal holds nothing, so the
  kind is acted on): documented in a blog post alone, not the API reference, and only
  the reset is acted on.
- **An upstream `Retry-After` as a reset:** `limit_reset` is the account limiter's own
  carriers; a retry hint would make the canary wait on busy pools.

## Decided past the research (part 3)

1. **The path's rule is the gateway's answer path** (`answerPath`: 1 to 8 keys of letters,
   digits, `_` and `-`), not `fallbacks.path`'s request body key, which the research named and
   which refuses the hyphen in `X-RateLimit-Reset`.
2. **The doors' read-to-the-end link** (`doors/src/egress.ts` `finish`: the gateway's outcome
   was read only for a `complete` end) was held by a test here, not changed: a client that
   left a refusal before its end settled `unknown`, its reset dropped and its reservation
   kept whole for a call that cost nothing. Part 5 changed it after its own research: a
   refusal's outcome is read on every end (`refusedStatus`).

## The tests that fail first (part 3)

- `gateway/test/entry.test.ts` "settles a refused call with the reset its record's body path
  states ...": OpenRouter's 429 with no header and the body's reset, as text or as a number,
  settles `failed` with it in whole seconds; a header's is read first; a body past 16 KiB, not
  JSON, a value that is no plain number or no safe integer, or no field gives none; the
  caller's body is the vendor's byte for byte; a caller that leaves mid-refusal ends the
  provider's request and settles `failed`. On main every case settles `{"state": "failed"}`.
- `sources/guards/sources.test.ts` "say when a vendor's limit resets only as ... header or
  answer path ...": OpenRouter's `path` is read, either carrier alone is read, neither is
  refused, and an empty, non-array, non-string or past-8 path is refused. On main `path` is
  refused as an unknown key.
- `doors/test/egress.test.ts` "hands the owner a refused call's stated reset only when its
  client read the refusal to its end ...": it pins the doors' link above, which this PR does
  not change, so it passes on main; its mutation shows it can fail.

## As built (part 4, the reason line)

`untangle/refusal-reset-reason`: the research's diagnostic (A) (`reset-lost.research.md`, the
coordinator's, not in the repo, section 5 and its recommendation). It read main e33188343
(#5968), the `apply` log of stage deploy 48085808251, pi-ai 1.6.0's published `dist` and
OpenRouter's docs; no key, and nothing called on stage, production or a vendor.

**Why.** Every stage full run since 09:37Z ends `vendor_limit` with `refused=429x4 reset=none`,
also after parts 2 and 3. The research proved the owner received four real vendor 429s with no
reset: the reset was never stated (the leading cause: the refusal pi meets inside a `models`
walk carries neither carrier) or was lost inside the gateway, and nothing shows which. More
lastingly, a record's `limit_reset` can drift from what its vendor answers, and every refusal
then settles with no reset, silently: a hidden link between vendor data and the record. This
line makes it visible, as `logDropped` does for a header its rules lack.

- **The line:** one `console.warn` per refused metered call (`forward.ts` `logRefused`),
  `a metered <api> call its provider refused (<status>) read its reset: <how>`, and, where the
  body was read, ` (<bytes> bytes of <media>)`, the media type as `application/json`,
  `text/event-stream` or `other`. `<how>` is `header`, `body`, or why none: `no path` (the
  record names no path and no header stated one), `no body` (none, or empty), `past bound`
  (`REFUSAL_ANSWER_MAX`), `not JSON`, `read failed`, `path reached <d> of <n>` (the JSON holds
  the path's first `d` keys in turn), or `value refused` (all `n`, and the value is no reset).
  Codes and counts only: no vendor text, value or header value. No settle, handed shape, door
  or other Worker changes.
- **The reason's source:** the bounded reader says why it found no JSON (`answer.ts`
  `boundedRead`, `Unread`); `boundedJson` is its value alone, for its five callers that read no
  reason. `answeredReset` returns the reset and its reason together (`ResetRead`); the depth is
  read by `valueAtPath` itself, prefix by prefix, so it follows the one answer-path rule.
- **How it is read:** the deploy kit's `logs` mode (`inputs[mode]=logs`, `worker=gateway`,
  `filter=read its reset`) once the founder adds Workers Observability Read to the deploy
  token (`platform/deploy/checklist.md`, mode `logs`; run 48090022672 is still refused, 403);
  meanwhile, in the Cloudflare dashboard's Workers Logs for the gateway. What it then says:
  `path reached 2 of 4` on OpenRouter's refusal means it states no reset (the founder's credits
  or the key's counter, not the record, is the way out); `read failed` is a loss on our side.
- **The race (research row 1g):** the doors' `finish` closes the gateway's `stop` once its
  caller read the refusal to its end, which aborts the provider's request while the reset's
  branch may still drain. Pinned, not changed: with the stop closed once the caller holds the
  refusal's last byte, the body's reset is still read and settled. So 1g is no loss in
  workerd. The pin's stop once the caller holds the first chunk was the same case: the fake
  answered the refusal in one chunk (#5971's review). In two chunks, that stop ends the read
  before the rest arrives (`read failed`, no reset; part 5, decided past the research, 3).

## The tests that fail first (part 4)

- `gateway/test/entry.test.ts` "says how a refused call's reset was read, one line of codes and
  counts ...": OpenRouter's documented body warns `path reached 2 of 4`, a lowercase copy
  `path reached 3 of 4`, a refused value `value refused`, a body copy `body`, a header
  `header`, text `not JSON`, an empty body `no body`, a padded one `past bound`, a caller that
  leaves mid-refusal `read failed`, and OpenAI's record `no path`, each exactly one line. On
  main nothing is logged, so each fails. The race cases above pass on main: they are the pin.

## As built (part 5, the refused settle)

`untangle/egress-refused-settle`: the research's option (b′) (`egress-refused-settle.research.md`,
the coordinator's, not in the repo). It read main 4241231e6 (#5971), the prior research and the
public SDK and CLI sources; no key, and nothing called on stage, production or a vendor.

**Why.** A client that left a refused call's answer before its end settled `unknown`: its
stated reset dropped, and its hold (up to the model's whole context at its dearest rate) kept
in the owner's caps for a call that cost nothing. Both major SDKs (`@anthropic-ai/sdk`,
`openai`, by default) cancel a retried refusal's body unread, so users' own clients do it.

- **The rule** (`contract/src/gateway.ts` `refusedStatus`, outside 2xx): a refusal's outcome
  is decided by its status before its body, however much of it its caller then reads; a
  served answer's is its whole read's. The gateway's refusal branch meters by it (no behaviour
  change), and the doors' `finish` reads the gateway's line on a `complete` end or on any end
  of a refusal whose status it holds. The door hands on the gateway's word, never the status,
  so the gateway's own 502 or 504 after a fetch that may have reached the provider stays
  `unknown`. No owner, handed-shape or deploy-order change.
- **Rejected:** reading the line on every end (option a: it trusts a cut 2xx's meter);
  settling `failed` from the door's status (c: it frees the gateway's own 502 or 504); reading
  it on `aborted` alone (b: a refusal's `deadline`, `ended` and `failed` ends lose the same).
- **Corrected in place:** the doors' header step 4, `OUTCOME_WAIT_MS` and the comment at the
  rule; the gateway spec's scenario "A stream pi-ai cannot read to its end", and `pass-doors.md`
  §3, which #5386 and its pass left stating the `complete`-only rule.

## Decided past the research (part 5)

1. **The real-gateway test's reset is in OpenRouter's header**, not its body: a held body's
   reset cannot be read once its client cancels (item 3). The header is read before any body,
   so the test still proves the gateway's outcome is read after its answer's body is
   cancelled over RPC.
2. **The null-body `no body` case is a 304** (#5971's review asked a 429): workerd's `fetch`
   hands the gateway an empty body for a 429 sent with none, so only a null-body status
   reaches that default, and 304 is the one outside 2xx.
3. **The race pin's first-chunk case, on a refusal in two chunks** (#5971's review), settles
   `failed` with no reset and says `read failed`: the stop ends the read before the rest
   arrives. The fake holds the second chunk until the provider's request is cut (#5972's
   review), so the order is the test's, not a timing. Part 4's claim held for a one-chunk
   refusal alone; corrected there. Reading a refusal's bounded body past its caller's stop
   changes when the gateway aborts a provider's request, so it is owed to its own research
   below.

## The tests that fail first (part 5)

- `doors/test/egress.test.ts` "hands the owner a refused call's outcome and reset however its
  client's read ended" (part 3's pin, rewritten): a 429 read whole, cut by its client and ended
  by its run each settle `failed` with the reset, at cost 0. On main the last two are `unknown`.
- "settles a refusal its client left mid-answer through the real gateway ...": OpenRouter's
  429, cancelled after its first chunk, settles `aborted`, `failed` at 0, its run's reset the
  vendor's. On main `unknown`, with no reset.
- "keeps the whole charge of the gateway's own refusal its client left ..." and "trusts the
  meter only for an answer that completed ..." pass on main: they pin options (c) and (a) out.

## As built (part 6, the halted settle)

`untangle/halted-settle`: the recommendation for its line in `refusal-read-past-stop.research.md`
(the coordinator's, not in the repo), which read #5972's head and no vendor. Doors only, but
for one gateway comment and these docs; no owner, contract, handed-shape or deploy-order
change.

**Why.** A call the door stopped before it held the gateway's answer settled `unknown` at once,
whatever the gateway then said: `finish` read the spend from variables the door's flow had not
set yet. Where the reserve committed (in flight at the stop, or committed before the fetch),
the gateway answers its own 499 `aborted`, `failed`, yet the hold stayed in the owner's caps
for a call never sent.

- **The rule:** the spend is the gateway's answer, whenever it comes (`spendOf`, one
  `OUTCOME_WAIT_MS` for the answer and its line together), by part 5's predicate. The
  settle's `status` stays what the client was answered, null on a stopped call: the late 499
  is the gateway's, not the vendor's, so `Connections.refused` and the probe never count it.
- **The research's optional step, taken:** `finish` settles after the reserve the door sent,
  so it settles the charge that reserve held whatever order the two calls reach the object
  in; that held before only because calls on one stub arrive in order. The real gateway's
  test needs it, its reserve held at the gate.
- **Corrected in place:** the gateway's comment at the reserve ("the door settles a stopped
  call `unknown`"), `pass-doors.md` §3 ("nothing was sent for it"), the doors' header step 4
  and `OUTCOME_WAIT_MS`.
- **Fixed on its review (Fact 17):** a client that left during the door's awaits (its
  caller's check, `egressOpen`) had fired its signal before the door's listener was set, so
  its call was reserved and sent to the vendor. The door now stops a call whose signal has
  already aborted, through the same `stop`: never sent, `failed` at no cost.

**The tests that fail first** (`doors/test/egress.test.ts`, "settlement"): "settles a call
stopped before its answer by the gateway's word ..." (a stub's 499 `failed` after its reserve,
the call `aborted` and `ended`) is `unknown` on main; "settles a call stopped while the owner's
object held its reserve through the real gateway ..." is, on main, settled before the held
reserve, which the object then refuses. "keeps the whole charge of a stopped call the gateway
may have sent" (502 `unknown`), "... whose late answer was served" (200, its line claiming
`succeeded`) and "settles unknown when the gateway never answers the stop" (the fake clock past
`OUTCOME_WAIT_MS`) pass on main: they pin the rule's other sides and the bound.

## As built (part 7, whose limit)

`untangle/vendor-limit-class`, part 1 of 3: the expand step. The research
(`vendor-upstream.research.md`, the coordinator's, not in the repo) read main 86bcfd3da (#5974),
the `apply` logs of stage deploy 48196134474 and, for field sizes alone, 47991718128, and
OpenRouter's public docs and blog; no key, and nothing called on stage, production or a vendor.

**Why.** Stage's full runs still end `vendor_limit`, `refused=429x4 reset=none`: on 2026-12-09
the key's first call of the UTC day, 9.5 hours idle and 31 minutes after the daily reset, was
refused at its first try. That is most likely an upstream provider's busy pool, not the key's
account limit (leading, not proven: part 4's line or the key's `used` counter settles it). For
a free-only owner, `#hold` then stopped every cron of the agent until the owner ran it by hand,
and the notice told them to clear a limit or billing that is not theirs: untrue, and a limit
the platform made (Fact 15). OpenRouter names the limiter in its refused body,
`error.metadata.limit_source` (`upstream_provider_shared_pool` on a live upstream body; its blog
lists `openrouter_free_tier_per_minute` and `openrouter_free_tier_daily` for its own), and its
API reference says to branch on `limit_source`. Part 3's rejection of both is reversed here.

- **Record:** `limit_class {path, account, upstream, cite}` (`schema.ts` `LimitClass`, `check.ts`
  `limitClassSpec`): the path by the gateway's answer-path rule, each list one to eight values
  of printable ASCII, each once, no value in both lists, the cite an https page. One a provider
  (`VENDOR_KEYS`). OpenRouter's cites its blog. Nothing reads it until part 2.
- **Handed shape:** `spend_ended.dropped: ["limit"]`, taken and not yet handed (decided past the
  research, 1). `MeterOutcome`'s `failed` gains `limit`, `account` or `upstream`
  (`contract/src/gateway.ts` `VENDOR_LIMITS`, `vendorLimit`). `spendOutcome` takes it on a
  `failed` spend alone and refuses anything else `invalid`: `unknown` is a run's, never a call's.
- **Kept:** migration 50 adds `egress_reservations.limit_class`, which the settle sets (exported;
  `FORWARD`'s `CALLS_LIMITED`, declared before the cutover, when no owner keeps a generation;
  its capture triggers rebuilt to image it). `Egress.limitOf(run)` is the run's `RunLimit`: null
  where none of its calls was refused (as `refusedOf` counts them), else `account` where any
  refused call says so, else `unknown` where any names none (another vendor's, an older
  gateway's, an unmapped value), else `upstream`. Changed by `vendor-limit-move-2.md`
  (decision 2): the run keeps it (`runs.vendor_limit`), folded in at each refused call's
  settle, so the receipts' prune changes nothing of it, and `Egress.limitOf` is gone.
- **Hold by limit** (`runs.ts` `#limited`): `upstream` holds nothing, and lets go (`#lift`) a
  hold a batch made before its calls' limit settled; `account` and `unknown` hold as before. The
  run settles `failed`, `vendor_limit`, in every class (Fact 8). The egress door hands every
  refused settle to `Runs.vendorRefused` (once `vendorReset`, for a stated reset alone), so a
  settle that names or changes the limit after the batch decides the hold again, in either
  order.
- **Notice:** one an agent, sandbox, engine and credential, as before. `upstream`'s says its
  vendor said the model's provider was busy, not a limit of the key or its billing, so nothing
  needs clearing and its schedules keep their times; `account` and `unknown` keep their words.
  Each limit's words let the other's go (`Notices.outdated`, through `RunHost.noticeOutdated`),
  so the notice never tells of a hold that is not there.
- **Probe and receipt:** `ProbedRun.limit`, and a single run's receipt (`run_status`, and every
  door that answers one run), carry the run's `RunLimit` or null. A run list leaves it out, as it
  leaves out the result.

Rejected:

- **`provider_name`** (non-null on upstream refusals): a proxy for the vendor's stated class.
- **A cross-source re-place on an upstream refusal** (Direction 4): a design of its own, which
  needs research first (Fact 14).

## Decided past the research (part 7)

1. **`dropped`, not `optional`**, as part 1 found for `reset`: the gateway deploys before the
   owner, and the handed guard refuses `optional` while the stage serves an owner that does not
   take it (`deploy/guards/handed.test.ts`, run on this tree). Part 2 moves it to `optional`.
2. **Every refused settle decides a `vendor_limit` run's hold again**, not only one that states
   a reset: any refused call can change the run's limit (one that names none makes it
   `unknown`). It holds what it held, to the same times, and dates the one notice again.
3. **The other limit's notice is let go.** In the settle-after order the batch tells the hold
   first; `Notices.outdated`, the versions rule `definition.ts` uses, keeps one of the two.
   Across engines and credentials of one agent and authority, the hold decides: `#hold` lets
   go every upstream notice of theirs ("its schedules keep their times" is untrue once they
   are held), and `#lift` every holding one (decision 4), each by `Notices.saidGone`.
4. **`upstream` lets go every hold of the agent and authority**, as a served run does, an
   earlier run's account hold among them: a hold names no run, and a table of holds is past this
   PR. The next account refusal holds again. Every notice of a holding limit of that agent and
   authority goes with the holds (`#lift`, `Notices.saidGone`), whichever engine and credential
   it names: before #5984's review a served run let go the schedules of a plan's hold and kept
   its notice, which still said no scheduled run starts before the reset.
5. **A run's limit reads its refused calls by status** (outside 2xx), as `refusedOf` does, so a
   refusal the gateway settled `unknown` names none, and the run's limit is `unknown`: it holds.
6. **No limit on a run list's rows:** `limitOf` reads the reservations once a run, and a page is
   up to `MAX_LIST` runs.

## Problems found (untangle step 2, part 7)

- The notice's subject (agent, sandbox, engine, credential) was inline in its one wording; two
  wordings would have copied it: `vendorSubject`.
- The settle door handed the run its reset alone; a second field would have made a second call:
  one `vendorRefused`, for every refused call.

## The tests that fail first (part 7)

- `sources/guards/sources.test.ts` "say which limit a vendor refused a call for only as ...":
  OpenRouter's is read; a value in both lists, an empty list, a bad value, path or cite, or a
  missing field is refused; a provider's records state one. On main the record has none.
- `owner/test/egress.test.ts` "keep the limit a refused call's vendor stated on its row ...": a
  `limit` on a served or unknown spend, or any other value, is `invalid`; each row keeps its
  limit, and the run's follows the precedence. On main every settle with `limit` is `invalid`.
- `owner/test/runs.test.ts` "an upstream-refused vendor_limit run holds no schedule ...", in
  both orders, for each limit: `upstream` keeps the cron's `next_at` and says its provider was
  busy; `account` and `unknown` hold as before. On main the settle is `invalid`, and `next_at`
  goes null. Its sibling's probe now reads `limit: "unknown"`.
- `owner/test/connections.test.ts` "names the limit its vendor refused the run's calls for ...":
  null, then `upstream`, then `account`. On main the probe's run has no `limit`.
- From #5984's review: `owner/test/runs.test.ts` "lets go the notice of a hold a later run
  lifts ...": a plan's hold to a stated reset, then a run on a key served or refused upstream;
  at the reviewed head the plan's notice stayed. `owner/guards/migrations.test.ts` "names in a
  refusal only the migration that refuses ...": at the reviewed head a reason that wrote the
  wrong number (`migration 50` in migration 49's) passed every test; the reasons now write
  none, and the refusal names the migration by its place (`unforwardable`).
- From #5984's second review (of b0e2e126d): `owner/test/runs.test.ts` "lets go an upstream
  notice of the agent once a later run's limit holds its schedules ...": `main` refused upstream
  on key A (pi), then held for its account limit on key B (Claude Code); at the reviewed head
  the upstream notice stayed beside the holding one.
- From #5984's third review (of 3e643dd59): the migrations guard "names in a refusal only the
  migration that refuses ..." read only the floor's reason; it now reads every reason for a
  migration's or a schema's number. At the reviewed head `SESSIONS_PLACED` rewritten
  "migration 50 adds ..." passed; it fails now, and `UNREPLAYABLE` and `LEASE_SYNC_MARKED` name
  what they refer to by what it did.
- From #5984's fourth review (of 6e95aa792): the same guard's pattern missed the plural, so
  `UNREPLAYABLE` rewritten "comes at or before migrations 7 and 9, which ..." passed; it now
  reads `migrations N` and `schemas N` too, and that rewrite fails.

## As built (part 7's part 2, the gateway reads whose limit)

`untangle/vendor-limit-class` part 2, the Owed line below, once part 1's owner served the stage
(deploy 48244386536). No research of its own: part 7's, read against main 1cb1a5dd0 (#5984);
nothing called on stage, production or a vendor.

- **The read:** a refused metered call's body is teed and read to `REFUSAL_ANSWER_MAX`
  whenever its provider's record names a path into it, `limit_reset.path` or `limit_class`
  (`forward.ts`), whether or not a header stated a reset; before, only where none did. One read
  serves both (`answeredReset`, `refusalRead`): the reset as before, a header's first, and the
  class, the value at `limit_class.path` found in the record's `account` or `upstream` list (by
  `VENDOR_LIMITS`, so the classes are named once), else none. A value it maps to neither
  (another case, not text, a list) is none: the run's limit is then `unknown`, and it holds.
- **The settle** hands `{"state": "failed", "reset"?, "limit"?}`; `handed.json`
  `spend_ended.limit` moves from `dropped` to `optional` (the stage's owner takes it, #5984).
- **The line** (`logRefused`) adds `, class <code>` after the reset's: `account`, `upstream`,
  or why none in the reset's own words (`no path`, `no body`, `past bound`, `not JSON`,
  `read failed`, `path reached d of n`, `value refused`), never the value. The deploy kit's
  `logs` filter, `read its reset`, still finds it.
- **A failed read keeps a header's reset:** a caller that leaves mid-refusal cuts the read
  (`read failed`), and the call settles with the header's reset and no class.
- **Corrected in place (Fact 17):** `REFUSAL_ANSWER_MAX`'s comment called the 923 bytes stage's
  canary saw OpenRouter's account refusal; they were pi's error, most likely for an upstream
  provider's refusal.

## Decided past the research (part 7's part 2)

1. **The body is read wherever the record names a path, for either field**, the Owed line's
   rule, so a header's reset beside it changes nothing; OpenRouter's record names both.
2. **One vocabulary for why none.** The class's reasons are the reset's (`Unstated`), found by
   one walk of the answer path (`bodyValue`): `value refused` is, for the class, a value the
   record maps to neither list.
3. **The handed listing is held by its sender's test.** Nothing tied what the gateway hands to
   `handed.json`: `limit` put back to `dropped` passed every check, as a parser takes both
   alike. The new test holds each refused settle to the fields `spend_ended` lists as handed;
   the check for every sender is owed below.

## Problems found (untangle step 2, part 7's part 2)

- The refused branch built a `ResetRead` in two places (inline where nothing was read, and in
  `answeredReset`): one function now, handed `null` where no body is read.
- The answer path's walk (`path reached d of n`) was inline in the reset's read, and the class
  needed it again: `bodyValue`.
- No sender is held to `handed.json`'s handed fields, only parsers read it (`taken`): owed.
- Left, measured: a refusal its client cancels before its body arrived reads
  `class read failed`, and its run's limit is then `unknown`, which holds, as its body's reset
  is lost; `untangle/refusal-read-past-stop` (closed) names a `read failed` on a real vendor's
  refusal as the trigger to research again.

## The tests that fail first (part 7's part 2)

- `gateway/test/entry.test.ts` "settles a refused call with whose limit its record's body path
  names ...": OpenRouter's `upstream_provider_shared_pool` settles `limit: "upstream"`; its
  daily limit with its body's reset, `account` and the reset; its per-minute one with a
  header's reset, `account`, the body read beside the header; a value it maps to neither, in
  another case, a number, null, a list or none, no class and the reset kept; a read its caller
  cuts keeps the header's reset; OpenAI's record states none; and every settle hands only
  `spend_ended`'s handed fields. On main no settle has `limit`.
- "says how a refused call's reset and whose limit it was were read ..." (part 4's, rewritten):
  each line adds `, class <code>`: `upstream`, `account` beside a header's reset, `value
  refused` for an unmapped value, `path reached 2 of 3` for OpenRouter's documented body, the
  read's own reasons, and `no path` for OpenAI's. On main no line names a class.

## Owed

- [x] `untangle/vendor-limit-class` part 2 (part 7's, once this owner serves the stage): the
  gateway's refused branch (`gateway/src/forward.ts`) tees and reads the body whenever the
  record names a `limit_reset.path` or a `limit_class.path` (today only where no header stated
  a reset); `answeredReset` returns the class beside the reset, the settle hands `limit`, and
  `logRefused` adds `class <code>`, never the value; `spend_ended.limit` moves from `dropped`
  to `optional`; and `REFUSAL_ANSWER_MAX`'s comment, which calls 923 bytes OpenRouter's account
  refusal (it is pi's error, and most likely an upstream one), is corrected (Fact 17). Its
  failing-first tests are `gateway/test/entry.test.ts`'s (the research's list). Done in its
  branch (part 7's part 2 above).
- [x] `untangle/canary-upstream-wait` (part 7's part 3, after this, beside part 2): the run's
  line prints `limit=`; an `upstream` `vendor_limit` waits, exit 0, never a pass, within a day of
  its record's `unproven_since`, and fails, exit 13, past it; `unknown` fails, exit 13. It
  reverses `canary-codes-only.md` and `canary-vendor-wait.md` for an upstream refusal in place.
  Done (`canary-upstream-wait.md`).
- [x] live: once parts 2 and 3 serve the stage, a refused full run prints `limit=upstream`,
  `limit=account reset=+Ns` or `limit=unknown`, which says whose limit refused it.
  Done: stage deploy run 48259648598 (main b1ed10060, 2026-12-09T08:27Z) printed
  `run: refused=429x4 reset=none limit=upstream` on its refused full run.
- [x] `untangle/handed-senders`: no sender is held to `handed.json`'s handed fields; only
  parsers read it (`taken`), so a sender that hands a field listed `dropped` passes every check,
  and the deploy guard then allows the step that stops taking it. Part 7's part 2 holds
  `spend_ended`'s refused settles alone, in the gateway's test.
  - Done (`handed-senders.md`): every sender of every shape hands it through `hand`, held to
    what its listing says a sender hands, and the contract's guard holds each shape handed by
    name where its sender runs; the gateway test's check for `spend_ended` alone went.

- [x] `untangle/vendor-limit-reset-gateway` (part 2): the gateway reads the record's
  `limit_reset` header on a refused call (`gateway/src/forward.ts`, the branch for a status
  outside 2xx) and settles `{"state": "failed", "reset": <s>}`, with its failing-first test
  (`gateway/test/entry.test.ts`: a 429 with the header, without it, a 2xx and a header that is
  no number), and `spend_ended`'s `reset` moves from `dropped` to `optional`. It lands once
  this part's owner serves the stage. live: the next `vendor_limit`
  full run on stage prints `reset=+Ns` or `reset=none`, which says whether its refusal was the
  account's own limit. Done in its branch, but for its live wait, open below.
- [x] live: the next `vendor_limit` full run on stage prints `reset=+Ns` or `reset=none`, which
  says whether its refusal was the account's own limit. Done: stage deploy 48244386536's canary
  printed `run: refused=429x4 reset=none`.
  `none` does not say whose limit it was: an upstream provider's 429 carries no reset, and
  whether the account limit met inside a `models` walk, as the canary's calls are, keeps one is
  undocumented (part 3's Why); part 7's Why calls an upstream refusal "leading, not proven".
  The open line `limit=upstream`, `limit=account` or `limit=unknown` (part 7's live wait,
  above) answers that.
- [x] `untangle/canary-vendor-wait` (the research's step 4, after part 2): a full run that
  ended `vendor_limit` with a stated reset waits, exit 0, saying the answer path is unproven,
  its held record due at the reset; with none it fails, exit 13. It reverses
  `canary-codes-only.md`'s "`vendor_limit` stays a failure" in place for that case. Done (#5969).
- [x] live: once the stage serves this doors, `probeState`'s `run_id` is required and its
  request no longer omitted (`contract/doors.json`).
  - Closed, not done (`untangle/probe-run-required`, after stage deploy 48051708497 served
    these doors). The door table has no `always` step (`deploy/handed.ts`): the guard reads the
    base's `run_id` as optional, so it refuses a required one for as long as any release lists
    it optional. A probe that names no run answers `run: null`, which is true. A new table step
    for one internal door would cost more than it buys, so the field stays optional. The guard
    holds one other route with no new code: a door of a new name that requires `run_id`, with
    `probeState` marked `dropped` until the stage serves no doors version that calls it, then
    removed. It was not taken either: it renames one internal door across contract, owner and
    doors for no change in what the canary reads.
- [x] live: the next `vendor_limit` full run on stage, once its gateway reads the refusal's
  body (part 3), prints `reset=+Ns` or `reset=none`: N about the seconds to the next 00:00Z
  means the daily limit, 60 or less the per-minute one, and `none` an upstream refusal. Done:
  stage deploy 48244386536, whose gateway reads the body, printed `reset=none`.
  `none` does not say whose limit it was: an upstream provider's 429 carries no reset, and
  whether the account limit met inside a `models` walk, as the canary's calls are, keeps one is
  undocumented (part 3's Why); part 7's Why calls an upstream refusal "leading, not proven".
  The open line `limit=upstream`, `limit=account` or `limit=unknown` (part 7's live wait,
  above) answers that.
- [x] `untangle/egress-refused-settle` (research first, Fact 14): a client that leaves a
  refused call's answer before its end settles `unknown` (`doors/src/egress.ts` `finish`), its
  stated reset dropped and its reservation kept whole; the gateway's outcome is read on a
  `complete` end alone (part 3, decided past the research, 2).
  - Done (part 5): the doors read the gateway's outcome on a `complete` end and on every end
    of a refusal (`refusedStatus`, outside 2xx), whose outcome is its status's however much of
    it was read; a served answer's is still read only once it completed.
- [x] `untangle/halted-settle` (research first, Fact 14): a call the door stops before its
  answer (the `halted` race: its client leaves during the upload or the reserve, its
  `deadline`, or `ended`) settles `unknown` (`doors/src/egress.ts`), its hold kept whole even
  where the gateway reports `failed` because nothing was sent; releasing it needs the door to
  read the late `sent`'s line after answering its client (part 5).
  - Done (part 6): a stopped call's spend is the gateway's answer whenever it comes within
    `OUTCOME_WAIT_MS` (`spendOf`), by part 5's rule: its line on a `complete` end or on any
    end of a refusal, the gateway's own 499 `failed` among them; its 502 or 504 and a late 2xx
    stay `unknown`. The settle's `status` stays null on a stopped call.
- [x] `untangle/refusal-read-past-stop` (research first, Fact 14): a refusal whose client
  leaves before its body arrived loses the reset its body states: the caller's stop aborts the
  provider's request, which ends the gateway's read (`gateway/src/forward.ts` `abortable`,
  `read failed`); it settles `failed` at no cost, with no reset (part 5, decided past the
  research, 3).
  - Closed, not done (its research, 2026-12-08). Since #5972 it loses only a reset, never
    money: the call settles `failed` at no cost. It reaches only a refusal whose record states
    its reset in the body alone (OpenRouter's forwarded upstream errors), and an SDK that
    cancels a retried refusal still reads its last attempt's body, so the run's latest reset
    is kept. Both fixes cost more than they buy: draining the read past the stop does gateway
    work for a client that has left, its bound tied to the doors' `OUTCOME_WAIT_MS`; reading
    the refusal before the caller's copy delays every such refusal's headers. It is measured
    live: `logRefused` prints `read failed`. A `read failed` on a real vendor's refusal is the
    trigger to research again and build option (b), the refusal read before the caller's
    copy, in the gateway alone, after these doors (part 6) serve stage and production.
