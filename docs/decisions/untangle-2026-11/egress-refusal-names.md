# egress-refusal-names as built (2026-12-07)

`untangle/egress-refusal-names`. Stage deploy run 47831654548 (main 3da9f63a5): the canary's
full run ended `failed (engine_error): 403 {"error":{"code":"egress_endpoint_refused",
"message":"egress_endpoint_refused"},"receipt":"33ad…"}`. The refusal named no call. The
research (`egress-endpoint.research.md`, the coordinator's, not in the repo) could not settle
the cause from code, and the Workers' logs cannot be read yet. So the refusal now names what
it refused, and the next canary run shows the cause.

## Research this builds on

- The door hands the owner object `door.path + url.search`: the path after
  `/r/<run>/<secret>/c/<conn>`, with its query (`doors/src/egress.ts`). The object refuses
  `egress_endpoint_refused` when `egressTarget(scope, method, path)` is null, or when a
  connector's host is one the owner's egress policy does not let out (`owner/src/egress.ts`
  `open`). Both answered the code alone.
- What each pinned engine sends, run against a stub door: pi on OpenRouter's chat completions
  `POST /api/v1/chat/completions`; pi on OpenRouter's Claude `POST /api/v1/messages?beta=true`;
  pi and Claude Code on Anthropic `POST /v1/messages?beta=true`; pi on xAI
  `POST /v1/responses`; Gemini CLI on Google
  `POST /v1beta/models/<model>:streamGenerateContent?alt=sse`.
- The candidates, each told apart by the refused path: `/api/v1/v1/messages` (1, a Claude
  model given the chat base); `/api/v1/messages` with a sealed list that lacks it (1, a scope
  sealed before #5837); `…%3Fbeta=true` (2, the `?` encoded in transit); `count_tokens` or
  `models` (3, pi sending an unsealed path live).

## Decided

- **The object's refusal carries its message (`EgressRefusal.message`).** It is what a
  `Refusal`'s message is: the code, unless the refusal names more. The door answers with it
  (`asEgress(new Refusal(code, message), receipt)`) on both the open and the reserve, so no
  door builds text of its own and no code is read from it. Only the object can name what the
  scope seals; the door holds no scope. The door table's `egressOpen` and `egressReserve`
  answers list `message` (`contract/doors.json`, `requests.ts` regenerated).
- **`egress_endpoint_refused` names the call and what the scope seals.** `refusedCall`
  (`contract/src/egress-scope.ts`, beside `egressTarget`) gives `METHOD path?name=…` and the
  scope's endpoints at its origin, `METHODS paths` each: for example `POST
  /api/v1/v1/messages?beta=… is not a call this connection is sealed for (POST
  /api/v1/chat/completions /api/v1/messages; GET /api/v1/models/user /api/v1/benchmarks
  /api/v1/key)`. A path not sealed reads apart from a query or method not allowed, and a
  pre-#5837 scope shows its missing `/api/v1/messages`. A connector whose host the policy does
  not let out is its own message (`POST /mcp/: the owner's egress policy does not let out
  <host>`). The code is unchanged, and so are its status and `refusal.ts`.
- **What is shown, and what never is.** The path as the door handed it on, `%3F` and all.
  Query values are hidden, their names kept, since a vendor may read a key from one
  (`CREDENTIAL_PARAMS`). No header, token, run secret or body is read. No allowed source puts a
  secret in a path: a key is sealed and sent as a header (`AuthTemplate`), the sandbox holds a
  placeholder for it, the run secret is in the prefix the door strips, and a connector's path
  is its server URL, written in the agent's own files (`network.ts` `connectorsOf`). So no path
  redaction rule exists to follow, and none is added. The call and the sealed list are each
  bounded at 256 characters, so the run's error (`ERROR_BYTES`, 1024) keeps the call, which
  comes first, and the canary prints it whole (`deploy/canary.ts` `failedLine`).
  - Reversed by `canary-codes-only.md`: the run's error is the sandbox's text, and the
    canary's line is a public log, so the line prints the error's size alone. The refused
    call stays in the run's receipt, which the canary owner reads.
- **An encoded query is refused (`%3Fbeta=true`).** `%3F` is a `?` inside a path segment. The
  provider would read the path as sent, so it is not the sealed call with a query. Admitting
  it would mean the door rewrites the request into one the client did not make. If E2B's
  transform encodes the `?` (candidate 2), the fix is the door reading the raw request URL, not
  a looser check. The refusal now shows the `%3F` path, which is that candidate's signature.
- **One guard sends each engine's real call through the door's check** (`owner/test/
  egress.test.ts`, "an engine's model call"). Each row is the research's recorded request, on
  a connection committed from the platform's own source record (`sealedSource`, sealed and
  verified by the real gateway, as `connect` does), opened through the object's `egressOpen`:
  admitted and metered. A refusal shows its message. The `%3F` row is refused, naming its path.
  The test's hand copies of OpenRouter's and Google's records, which had drifted from the
  records (OpenRouter's lacked `/api/v1/key` and `/api/v1/benchmarks`), are now the records.

## Item 3: what the canary's key place should pick (reported, not built)

- The canary owner's key is recorded as a free tier's OpenRouter key (`canary-key-choice.md`,
  from `x5.md` 2 and 3). OpenRouter's `/api/v1/key` answers such a key `is_free_tier: true`,
  which the record's `credit.none_when` reads (`sources/records/openrouter.json:57`), so
  `paysBy` (`contract/src/egress-scope.ts:559`) gives `false`, kept by `Connections.#pays`
  (`owner/src/connections.ts:1366`). Then `pickable` (`sources/src/ranking.ts:57`) admits only
  `credit.free`'s `*:free` models, and the key place (`owner/src/runs.ts:1999-2008`) should
  pick the top-ranked `:free` model: pi on chat completions, `POST /api/v1/chat/completions`.
- It picked `anthropic/claude-fable-5.2`, so `pays` was not `false`. The key place and
  `pickable` do what they say: `null` (not known) or `true` lets any model be taken. Which
  state stage holds is unread. Each has its own answer:
  - `null`, its reads failing (`#credited` keeps `pays` on a failed read, `:1304`): by the
    module's design (`connections.ts:61-72`) the first paid call's 402 marks the key free
    (`refused`, `:1385`), and the next run picks a free model. Not a code bug; the canary
    fails once per failed-read spell.
  - `true`: a bug in the record's data. `none_when` reads the account's `is_free_tier` and the
    key's own `limit_remaining`. An account that once bought credit, now empty, with no
    per-key limit, reads as paying. Each 402 marks it free, and each recheck marks it paying
    again, so a paid model is picked after every recheck.
  - `null` from a blob that reaches no credit read (`reached`, `:285`; sealed before #5819) was
    ruled out here as "also before #5837, so it lists no Claude model to pick". That is wrong
    (corrected by `sealed-scope-forward.md`): a connection's models are what the lane last
    kept, or its commit's records, never the blob's catalog read now, and a listing only
    filters records, never adds one. So a connection from before #5837 still held pi-ai 1.4.0's
    `~anthropic/claude-fable-latest` on chat completions. Stage run 47862672335 was this case.

## Left

- The route probe's verdict, held to `egressTarget` with a source's real endpoints (the
  research's "build anyway"), would catch an engine whose live request drifts from the rows
  above. It is in `platform/sandbox/runner/`, which another open lane holds
  (`untangle/engine-trust-resume`), so it is owed to its own branch.

## Owed

- [x] live: the next stage canary's full run line names the refused path in
  `egress_endpoint_refused`'s message, and so confirms which research cause it was:
  `/api/v1/v1/messages` (1, wrong base), `/api/v1/messages` with a sealed list lacking it
  (1, old scope), `/api/v1/messages%3Fbeta=true` (2, transit), or `count_tokens` or
  `models` (3, pi). Stage run 47862672335: `/api/v1/v1/messages?beta=…`, its sealed list
  lacking `/api/v1/messages`: cause 1, its wrong base and its old scope both
  (`sealed-scope-forward.md`).
- [x] live: read stage's `connection_credit.pays` for the canary owner's OpenRouter
  connection: `null` needs nothing beyond the 402 the next run gets; `true` lands the
  record's `credit.none_when` fix on `untangle/canary-key-credit`. Answered by run 47862672335's
  sealed list, which lacks `/api/v1/key`: its credit read is `endpoint_refused`, kept as `null`
  with no read due, and the 402 never came, since the door refused the call first. Its read once
  the blob is brought forward is `sealed-scope-forward.md`'s live line.
- [ ] untangle/route-probe-endpoints: the route probe holds each captured model request to
  `egressTarget` on its provider's sealed scope with the record's real endpoints, once
  `platform/sandbox/runner/` is free.
