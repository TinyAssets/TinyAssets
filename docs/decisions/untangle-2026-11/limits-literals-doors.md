# limits-literals-doors as built (2026-12-20)

`untangle/limits-literals-doors`, the doors' line of `limits-literals.md` (split from the rest
line by #6163): name, or remove where no fact forces it, every literal cap the limits guard's
net (`ci/guards/limits.test.ts` `literalCaps`) finds in the doors' eleven files. Read at main
33580e163 (#6153): 27 findings in all eleven, the guard run with the doors' files taken off
every owed line (`limits-literals.md`'s and `limits-literals-frozen.md`'s). `e2b-hooks.ts`'
eight, an E2B sandbox's id's 128 among them (`limits-literals-frozen.md` decision 8), came to
this line at #6163's a86d5a104.

## Untangle check

- Hidden links fixed: a shared app's id reads the contract's width (`INBOUND_APP_CHARS`); an
  E2B sandbox's id is one frozen bound, `SANDBOX_ID_CHARS`, which the frozen-bounds guard
  holds to `sandbox_live`'s CHECK and the owner's `billedEvent` reads in its own slice; the
  doors' session cookie no longer copies a width the object owns.
- Fixed at the source (review 6166a, Fact 8): the owner's meter refuses, before it writes
  anything of it, an execution whose day's billed ms, vCPU-ms or MB-ms would pass
  `Number.MAX_SAFE_INTEGER` (decision 1).
- Fixed at the source (the review of 7a28d9854): the commitments gate holds each branch an
  owed row names to an open line, so a row fails once no open line names one of its branches
  (decision 5).
- Hidden link fixed once its other half landed (review 6166): the owner-bound guard's
  `sandbox_live` term, which cost the id at a literal 128, reads `F.SANDBOX_ID_CHARS` in its
  row and its age index since this branch's merge of `main` after #6168 (Owed, ticked).
- Surplus removed: twelve widths no fact forces (decision 2), three with a test that failed
  first. The authorization code's is dropped here and at the gateway (#6171) alike, so neither
  holds a copy of the other's (review 6166); its end-to-end test passes with #6171 merged. An
  execution's vCPUs and memory hold no doors' copy of the meter's arithmetic: the meter
  refuses at the source what it cannot keep exact (review 6166b). The event's and the
  execution's id lose the sandbox's width (review 6166c): the event's is kept nowhere, the
  execution's only as its digest, both inside `HOOK_BODY_MAX`.
- Special cases: none added; `count`, a wrapper with a bound only one caller passed, is gone.
- Left, each with its reason: the app id's class, also spelled in `ids.ts` `APP_ROUTE`
  (decision 1: folding it moves the sandbox image for no change of behaviour); `connect.ts`
  `STATE`'s exact 43 (no cap). The owner's copies of the cookie's and the E2B ids' widths sit on
  the owner's line (`untangle/limits-literals-owner`): until it lands, an event's or an
  execution's id past 128 gets the owner's plain `Error`, a loud 5xx E2B retries. (Done in
  #6173, 2026-12-27: the owner holds neither to a width, and its sandbox id to
  `SANDBOX_ID_CHARS`.)
- The diff adds none of the four kinds.

## Research (Fact 14)

Each finding, what bounds it, and the decision (numbers below):

| File:line at 33580e163 | Finding | What bounds it | Decision |
|---|---|---|---|
| `api.ts:25` | a tool's name in `/api/tools/<name>`, `{1,64}` | the key's profile: a name no tool holds is `404 no such tool`, and every name `TOOL_PATH` admits is looked up | removed (2) |
| `binder.ts:213` | a loopback IPv4 host's octets, `\d{1,3}` three times | the URL parser: a `URL`'s IPv4 host is serialized as four decimal numbers 0 to 255 (WHATWG URL, IPv4 serializer), and a part past 255 fails the parse | shape, no figure (4) |
| `binder.ts:259` | a foreign issuer's mark in its owners' names, `slice(0, 32)` | its owners' names: an owner's name is kept once minted, so the mark's width is frozen layout | named, layout (3) |
| `connect.ts:109` | a provider's authorization code, `{1,2048}` | no standard: RFC 6749 §4.1.2 leaves a code's size to its issuer ("The authorization server SHOULD document the size of any value it issues"). At 33580e163 the gateway held the code to the same 2,048 (`gateway/src/oauth.ts` `CODE`, in `authorizationGrant`), and refused a wider one `invalid_request` only after the doors' `flowFinish` had spent the flow (review 6166); #6171 (de60984cf), merged before this PR, removed it | removed (2), with the gateway's |
| `e2b-hooks.ts:56` | an event's, an execution's and a sandbox's id, `{1,128}` | a sandbox's: `sandbox_live.sandbox_id`'s frozen CHECK, 128; an execution's is kept as 8 bytes of its SHA-256 (`sandbox_billed`, `sandbox_live.digest`), an event's not at all, each inside `HOOK_BODY_MAX` | a sandbox's a frozen bound (1); the event's and the execution's removed (2, review 6166c) |
| `e2b-hooks.ts:95` | an execution's billed time, 31 days | the owner's meter, one row written a UTC day an execution ran (`owner/src/sandbox-time.ts` `billed`); E2B's longest session is 24 hours (Pro: "up to 24 hours per sandbox session", e2b.dev/pricing) | named, a technical ceiling (1) |
| `e2b-hooks.ts:96`, `:97` | an execution's vCPUs, 1,024, and memory, 16 TiB in MB | E2B's plans bound what runs (8 vCPUs and 8 GiB, 32 of each on request or on Enterprise, e2b.dev/pricing), but not what an event says. The owner's meter multiplies each by an execution's ms in a day and adds it into the day's row (`owner/src/sandbox-time.ts` `billed`, `vcpu_ms`, `mb_ms`); a day's sum past the safe integers is refused there, with nothing written (`#exactDays`, review 6166a), so the doors bound neither (review 6166b) | removed (2) |
| `e2b-hooks.ts:117` | the webhook's signature secret, at least 16 characters | the platform's own secret, which the deploy kit registers with E2B: a shorter one is a misconfiguration, refused `503` as none | named, operator (3) |
| `egress.ts:88` | a call's `Content-Length`, `{1,15}` digits | RFC 9110 §8.6: any length is valid, and a recipient must anticipate large numerals without overflow; the door compares the length with `EGRESS_BODY_MAX` | removed (2) |
| `egress.ts:387` | base64's padding, `={0,2}` | RFC 4648 §4: at most two `=` | shape, no figure (4) |
| `file-bytes.ts:36` | an upload chunk's index, `[1-9][0-9]{0,5}` | the upload's own plan: an index no chunk of it holds is `404`, and a plan holds at most `MAX_INTENT_CHUNKS` | removed (2) |
| `import/index.ts:543` | how much of a message's prefix a log line shows, 96 | nothing a user does: a log's text | named, shown (3) |
| `inbound.ts:55` | a route token, `{1,128}` | what is minted: `randomToken(32)`, 43 base64url characters, or a shared app's endpoint; any other token routes to no binding (`not_found`), hashed first | removed (2) |
| `inbound.ts:97` | a shared app's id, `{0,31}` | the contract's `INBOUND_APP_CHARS` (32), the id's width in an `i:` route (`INBOUND_ROUTE`): a twin | the contract's name (1) |
| `inbound.ts:98` | a shared app's endpoint, `{0,31}` | none: the platform's own file names it, and the door compares the path's one segment with it whole | removed (2) |
| `inbound.ts:99` | a shared app's secret's name, `{0,63}` | none: the platform's own file names it, and a name the Worker holds no secret for is refused loudly (`inbound_app_unconfigured`) | removed (2) |
| `oidc.ts:56` | how much of a foreign `iss` claim a sign-in's failure shows, 256 | nothing a user does: an error's text | named, shown (3) |
| `pages.ts:87` | the connect page's "a, b and c": `items.length < 2` | a list's arity | shape, no figure (4) |
| `session.ts:62` | the session cookie, 32 to 512 code points | what the object mints: 32 random bytes, 43 base64url characters (`owner/src/sessions.ts` `open`), held as its hash; any other value opens no session there | removed (2) |
| `session.ts:116` | a connect flow's cookie name, its digest's first 16 hex | a cookie's name, minted and read by the same function | named, layout (3) |

What else the reading found:

- **A twin across slices.** The owner's `proofOf` (`owner/src/sessions.ts`) holds a presented
  cookie to the same 32 to 512, on `untangle/limits-literals-owner`'s line. It is the object's
  own check of what it minted, so the doors' copy goes and the owner's stays that slice's.
  (Done in #6173, 2026-12-27: `proofOf` holds a cookie to no width; a cookie the object did
  not mint matches no session's hash.)
- **The doors' only pattern for an app's id** was a hand copy of the contract's route part
  (`ids.ts` `APP_ROUTE`): the same class and width, written twice.
- **The E2B ids' twin.** The owner's `billedEvent` (`owner/src/sandbox-time.ts`) holds the same
  three ids to its own 128, on the owner's line, and refuses a wider one with a plain `Error`,
  which E2B gets as a 5xx and retries; that slice reads `SANDBOX_ID_CHARS` there for the
  sandbox's id, and drops the other two's width (owed below; done in #6173, 2026-12-27).
- **The meter's day sum** (review 6166a). `billed` adds each execution's day part into the
  day's row (`vcpu_ms = vcpu_ms + excluded.vcpu_ms`, and `billed_ms`, `mb_ms` alike), so the
  doors' bound on one execution (review 6166's, dropped at 6166b) kept no day's sum exact:
  two executions, each a full day of 104,249,991 MB, on one day pass 2^53, `days` reads the
  sum back inexact, and SQLite keeps an
  integer past its range as a REAL, both silently. A CHECK would move the frozen schema (a
  migration) and could not see a sum past 2^53 that JavaScript has already rounded; a check
  before the write sees it exactly (`Number.isSafeInteger` of two safe integers' sum). It
  must run before the unit writes anything of the event: a unit that throws keeps what it
  wrote (`gate.ts` `write`), and a `sandbox_live` row written first would take the execution
  as seen, so E2B's retry would be `counted: false`, the time lost silently. A `Refusal`
  (`invalid`) crosses to the doors, which answer it `400` (`refused.ts` `asJson`); E2B treats
  a 4xx as failed and retries, 3 attempts in all (its lifecycle webhooks page), each refused
  alike and logged.
- **The owner-bound guard** (`owner/guards/owner-bound.test.ts`) costs `sandbox_live`'s row
  and its age index at a literal 128, the sandbox id's width (review 6166).
- **`connect.ts` `STATE`'s 43** and a session cookie's 43 are what 32 random bytes are in
  base64url. `STATE` is an exact quantifier, no cap the net reads; left (no width to name).

## Decisions

### 1. Caps, each the contract's name or a row of its own

- **A shared app's id** (`inbound.ts` `APP_ID`): of 1 to `INBOUND_APP_CHARS`, its `i:` route's
  width. Its class, `[a-z][a-z0-9_]*`, is still spelled in `ids.ts` `APP_ROUTE` too: building
  both of one exported part moves `ids.ts`' bytes, which the sandbox image bundles
  (`sandbox/guards/template.test.ts` `RECIPE`, `1f104491…` to `f31ae97c…`), and a rebuilt
  image is a founder-approved spend for no change of behaviour; so the width is the
  contract's name, and the class is left where it is (no cap).
- **An E2B sandbox's id** (`contract/src/limits.ts` `SANDBOX_ID_CHARS`, 128; `e2b-hooks.ts`
  `sandboxId`): a frozen bound, `sandbox_live.sandbox_id`'s CHECK, held by
  `owner/guards/frozen-bounds.test.ts` (`SPELLED`; `SHARED`'s 128 down to 2, its places' count
  one more, 916 on `main` with #6171's `MODEL_NAME_CHARS`), its row beside `HOOK_BODY_MAX`'s.
  Only the sandbox's id is held by a column; the owner's `billedEvent` reads the name for it in
  its own slice (owed below). One past it is refused `400` at the doors. `limits.ts` alone moves
  no image byte (the recipe test passes with it).
- **An execution's billed time** (`e2b-hooks.ts` `EXECUTION_MAX_MS`, 31 days): a technical
  ceiling, the owner's meter's writes a day an execution ran, held to 32.
  Test: "holds a sandbox's id and the billed time to what the owner keeps, and no other
  id".
- **A day's sums in the owner's meter** (`owner/src/sandbox-time.ts` `#exactDays`, review
  6166a): `billed` refuses an execution, with nothing of it written, when any day it ran
  would hold billed ms, vCPU-ms or MB-ms past `Number.MAX_SAFE_INTEGER` with it added; no
  figure (the safe integers' end is the language's). The day split is one function,
  `dayParts`, which the check and the write both read. Test: "keeps a day's sums exact to the
  safe integers' end, and refuses one past it, loudly and with nothing of it kept".

### 2. Removed: no fact forces them (Fact 15)

- **An event's and an execution's id** (`e2b-hooks.ts` `ID`, review 6166c): an id's
  characters, non-empty, with no width. The event's id is kept nowhere and the execution's
  only as 8 bytes of its SHA-256 (`sandbox_billed`, `sandbox_live.digest`), both inside
  `HOOK_BODY_MAX`; the 128 was the sandbox's, copied. Test: "holds a sandbox's id and the
  billed time to what the owner keeps, and no other id": an event id of 129 and an execution
  id of 512 characters are taken and handed on to the owner whole; a 129-character sandbox
  id is refused `400`. The owner's `billedEvent` still holds them to 128 with a plain
  `Error` until its slice drops the width (owed below), so they are counted once it does.
  (Done in #6173, 2026-12-27: `billedEvent` takes both at any width.)

- **An execution's vCPUs and memory** (`e2b-hooks.ts`): any whole number, as the owner's
  `billedEvent` takes them. The meter's `#exactDays` (decision 1) refuses an execution
  whose day's vCPU-ms or MB-ms it could not keep exact, so a doors' bound built of the
  meter's own arithmetic (review 6166's, dropped at review 6166b) added no refusal the owner
  lacks and would go stale with it. E2B's largest sandbox (32 vCPUs, 32 GiB) is far inside
  any day the meter refuses. Test: "hands on any whole vCPUs and memory, and answers the
  meter's refusal of a day it could not keep exact, with nothing of it counted": a full day
  of 2^40 vCPUs, or of 2^40 MB, is handed on and refused `400` with the meter's message, its
  retry alike, and the owner shows no day.

- **A tool's name** (`api.ts` `TOOL_PATH`): `[a-z_]+`. Behaviour unchanged: a name past 64 was
  `404 no such tool` before the lookup, and is now after it.
- **An authorization code** (`connect.ts` `CODE`): `[\x21-\x7e]+`, at the callback and the
  finish. No fact forces a width (RFC 6749 §4.1.2), and the gateway's own 2,048, which it
  checks only after `flowFinish` has spent the flow, goes in #6171 (`untangle/limits-literals-
  rest`). This relies on #6171 landing first, as it did (the limits PRs landed #6163, #6169,
  #6171, #6168, #6166): on a `main` without it, a code past 2,048 would spend its flow at the
  gateway. Review 6166 weighed holding the doors to the gateway's width as its twin
  until then; with #6171 first, no copy is needed. #6171 merged (de60984cf), and this branch
  merged `main` after it. A provider's code past 2,048 characters was handed on as
  `access_denied`. Test: "takes a code as wide as the provider issues it through to its
  exchange", end to end: the finish reaches the provider's token endpoint with the whole code.
  Before the merge it failed here (the gateway's `400 invalid_request`); merged, it passes.
- **A call's declared length** (`egress.ts`): any decimal `Content-Length` is read, and one past
  `EGRESS_BODY_MAX` is refused `egress_too_large` at the door, however many digits; a length
  of 16 digits or more was taken as no hint and the call opened. Test (`egress.test.ts`):
  "reserves the model the gateway's parse read through the door's callback, and refuses one
  the connection lacks, or a body too large, before any forward", its 21-digit length.
- **A chunk's index** (`file-bytes.ts` `CHUNK_PATH`): `0|[1-9][0-9]*`. An index of seven digits
  was refused as a malformed path; it is now what any index past the plan is: `404`, "the
  upload has N chunks". Test: the bytes' "no such index".
- **A route token** (`inbound.ts` `TOKEN`): `[A-Za-z0-9_-]+`. A token past 128 characters was
  `not_found` before its route was read; it is now `not_found` after, as any unknown token is.
  Behaviour unchanged.
- **A shared app's endpoint and secret's name** (`sharedApps`): `[a-z][a-z0-9_-]*` and
  `[A-Z][A-Z0-9_]*`. Only the platform's own file meets them (Slack's `slack`,
  `INBOUND_SLACK_SIGNING_SECRET`), so no request changes what they admit.
- **The session cookie's width** (`session.ts` `cookieValue`): the one value, unless empty. The
  object, which minted it and keeps its hash, refuses any other (`live`, `SESSION_REQUIRED`);
  a widening without a live session is refused there as before. Test: "the session is
  attached", a 31- and a 513-character cookie among them, and an empty one never.

### 3. Named, each in the audit's Not caps

- **operator**: `e2b-hooks.ts` `SECRET_LEAST` (16), the platform's own signature secret.
- **timing**: `e2b-hooks.ts` `DAY_MS`, a day in ms, as the owner meter's own `DAY_MS` is.
- **layout**: `binder.ts` `ISSUER_HEX` (32), a foreign issuer's mark in its owners' names;
  `session.ts` `FLOW_NAME_HEX` (16), a connect flow's cookie name's part of its digest.
- **shown**: `oidc.ts` `SHOWN_CHARS` (256), beside `REFUSAL_MAX`; `import/index.ts`
  `PREFIX_SHOWN` (96). The import's goes at the cutover with its file, so its Not caps line is
  among the names the cutover's audit edit removes (`cutover.json`), as its file's others are.

### 4. Shapes written with no figure

- `binder.ts` `LOOPBACK_V4`: `^127(?:\.\d+){3}$`, a `URL`'s IPv4 host being four decimal parts
  0 to 255 as the parser serializes it, so a width on a part bounded nothing.
- `egress.ts` `bytesOf`: base64's padding is `(?:==?)?` (RFC 4648 §4), as slice 1 wrote it in
  `inbound-proof.ts`.
- `pages.ts` `listed`: the last item, and the rest before it joined by commas; no count.

### 5. The commitments gate holds each owed branch (the review of 7a28d9854, Fact 17)

This replaces `window-owed-check.md` decision 4 ("some branch its state names stands"), which
`commitments-table.md` decision 5 cites; both now say so. Its reason was a row of its day:
`gradual` named a done branch beside its open one. That row is `proven-by-test-only` now, and no
owed row on `main` names a branch no open line names, so the reason no longer holds.

The `limits` row of `docs/commitments.md` owed this branch after this PR finished it, and
`scripts/commitments.py` passed it: an owed row held while any one branch it names was on an
open line, and the owner's was. Now each branch the row names must be named by an unticked line
of `tasks.md` or a decision log, and each one that is not is named with its row ("owed names
`<branch>`, which no open line schedules"); a row naming no branch fails as before. A line
counts by naming the branch, not by owing it: a done branch an open line mentions in passing
still passes (that matching is older than this PR). The branches read are a fix's, the prefixes
`review_checks.py` `FIX_BRANCH` holds for an owed line (`land/` among them, which the gate
missed), one constant both read. The limits guard, which reads owed lines in TypeScript, spells
them once too (`ci/guards/limits.test.ts` `FIX_PREFIXES`, `land` now among them), and its test
holds them equal to `FIX_BRANCH` as `review_checks.py` spells it (review 6166c, pre-existing).
The row owes `untangle/limits-literals-owner` alone: #6185 (`untangle/limits-guard-values`)
landed before this PR, finished its branch and `untangle/limits-guard-step`, and took both out
of the row; this branch's merge of `main` after it (2f4b177b3) keeps that. (Since #6173,
2026-12-27, the row owes nothing: `proven-by-test-only`.) Test:
`scripts/tests/test_commitments.py` "an owed row holds only while an open line schedules each
branch", a row of one scheduled and one ticked branch among its cases, which the old gate
passed, and a ticked `land/x` beside a scheduled branch; the table's own test failed on this
branch's row before the edit. Retro-check: on `main` 5d1f48fac the gate fails no row; on this
branch before the row's edit, the `limits` row alone. Of open work then, only #6185
(`untangle/limits-guard-values`) edited the table, keeping this branch in the `limits` row; it
landed first, and the merge took its row without this branch.

## Owed

- [x] ~~`untangle/limits-literals-owner`: the owner's `billedEvent` reads `SANDBOX_ID_CHARS`
  for an E2B sandbox's id only, and drops the event's and the execution's id widths, as the
  doors' `ID` does; until #6173 lands there, a wider id gets the owner's plain `Error`, a loud
  5xx E2B retries. #6173 also reconciles `owner/src/sandbox-time.ts` with `#exactDays`.~~ Done
  in #6173 (`limits-literals-owner.md`): `billedEvent` holds the sandbox's id to
  `SANDBOX_ID_CHARS` and the other two to no width; `#exactDays` kept, its `dayParts` keyed
  by `clock.ts`' `utcDay`, the one UTC-day helper.
- [x] `untangle/limits-literals-doors`, at its merge of `main` after #6163: #6163's
  `untangle/limits-literals-owner` line says `billedEvent` "takes the frozen bound the doors'
  slice makes for `ID`", the opposite of the line above, and an open owed line from `main`
  cannot be reworded. The merge closes it as `- [x] ~~<its text>~~ <what was done>`, by the
  scope-guard rule, with what is left owed on a new line that matches the one above.
  Done after the merge of `main` (51626322b): `limits-literals.md`'s owner line is closed so,
  and owed again whole on a new line whose `sandbox-time.ts` clause matches the one above.
- [x] `untangle/owner-bound-widths` (#6168, queued to land before this PR), then this branch at its
  merge of `main` after it: `owner/guards/owner-bound.test.ts`' `sandbox_live` term reads
  `F.SANDBOX_ID_CHARS` in its row (`sandbox_id`, a figure there) and its age index (`key(128)`,
  which the guard does not see, so swapped by hand). Until the swap, the guard's `unmoved` test
  fails on `SANDBOX_ID_CHARS: sandbox_live`. #6173 lands after both.
  Done: #6168 merged (bf93ea0f4) and this branch, merging `main` after it, made the swap;
  the row's 128 put back fails `unmoved` on `SANDBOX_ID_CHARS: sandbox_live`.

The E2B sandbox id's 128 is this log's `SANDBOX_ID_CHARS` (decision 1). #6171, merged before
this PR, closed `limits-literals-frozen.md`'s line with its model half done and the E2B id's
128 left on the doors' and the owner's lines in `limits-literals.md`, so it owes no line of its
own: this PR ticks the doors' line, citing this log, and takes its branch out of the limits
guard's `LITERALS`. Both edit `owner/guards/frozen-bounds.test.ts`: this adds
`SANDBOX_ID_CHARS` to `SPELLED` (`SHARED`'s 128 from 3 to 2, one place more), #6171
`MODEL_NAME_CHARS` (`SHARED`'s 256 from 10 to 3, seven places more), and #6162's migration came
between them (`SHARED`'s 64 to 315 and 4096 to 364, two places more). The merge of `main`
recomputes them: `SHARED` `{ …, 64: 315, 128: 2, 256: 3, …, 4096: 364 }`, 916 places.

## Mutations

The three behaviour tests failed first, on 33580e163 with only the tests added: the 21-digit
length (`411`, the call opened), the seven-digit index (the path's `404`), the 31- and
513-character cookies (not attached). Then each mutation alone on the built tree (9b6dfeaa9),
its test run, the file restored from git; the code's and the E2B event's rows are review
6166's, on f183e8916, each mutation the first push's code put back:

| Mutation | Result |
|---|---|
| a code's `{1,2048}` put back (on 423a7c0cb, #6171's 73fbfacc2 merged in uncommitted; again on 51626322b, `main` with #6171 merged in) | fails: "takes a code as wide as the provider issues it through to its exchange", which passes there unmutated |
| a length's `{1,15}` put back | fails: "reserves the model the gateway's parse read …, or a body too large" |
| a chunk index's `{0,5}` put back | fails: "refuses bytes that are not the declared chunk, …, and no such index" |
| the cookie's 32 to 512 put back | fails: "with a 31-character cookie", "with a 513-character cookie" |
| the empty cookie taken as a session | fails: "with an empty cookie" |
| the sandbox id's width dropped (on 9b6dfeaa9 all three's; review 6166c, `sandboxId`'s) | fails: "holds a sandbox's id and the billed time to what the owner keeps, and no other id" |
| the width put back on the event's id (review 6166c) | fails: the same test |
| the width put back on the execution's id (review 6166c) | fails: the same test |
| `EXECUTION_MAX_MS` dropped | fails: the same test |
| the vCPUs' and memory's bound of review 6166 put back (`whole(v, 0, 104_249_991)`, review 6166b) | fails: "hands on any whole vCPUs and memory, and answers the meter's refusal …" (the doors' own `400`, out of shape) |
| `SANDBOX_ID_CHARS` moved to 129 | fails: frozen-bounds "are each what every place the frozen SQL spells it says" |
| `SANDBOX_ID_CHARS` out of `SPELLED` | fails: frozen-bounds "list every frozen bound, and only those" |
| `SANDBOX_ID_CHARS`' figure moved by one | fails: limits "ties every number in Worker and runner source" |
| `EXECUTION_MAX_MS`' figure moved by one | fails: the same |
| `DAY_MS` off its Not caps line | fails: the same |
| each of `ISSUER_HEX`, `FLOW_NAME_HEX`, `SHOWN_CHARS`, `SECRET_LEAST`, `PREFIX_SHOWN` off its Not caps line, one by one | fails, each: the same |
| `PREFIX_SHOWN` out of the cutover's audit edit | fails: limits "ties them on the tree the cutover leaves" |
| the meter's day-sum check dropped (review 6166a, on 4177cd44d) | fails: "keeps a day's sums exact to the safe integers' end, and refuses one past it, loudly and with nothing of it kept" |
| the billed ms's sum unchecked | fails: the same test |
| the vCPU-ms's sum unchecked | fails: the same test |
| the MB-ms's sum unchecked | fails: the same test |
| the check run after the event's `sandbox_live` row is written | fails: the same test (the retry is `counted: false`) |
| only the first day checked (`parts.slice(0, 1)`, review 6166b) | fails: the same test (its midnight case: the earlier day written) |
| one past the safe integers let through (`> MAX_SAFE_INTEGER + 1`) | fails: the same test |
| the commitments gate's old any-branch rule put back (decision 5) | the old gate found no problem in this branch's table before the row's edit (its stale `limits` row); the rule put back fails "an owed row holds only while an open line schedules each branch" at its three rows of a scheduled and an unscheduled branch |
| `land/` out of the gate's branches (its old `_BRANCH_RE`) | fails: the same test, at its ticked `land/x` and its scheduled `land/y` |
| `land` out of the limits guard's `FIX_PREFIXES` (review 6166c, pre-existing) | fails: limits "takes the branches only unticked owed lines name, in backticks or not" (its `land/four`, and the prefixes `review_checks.py` `FIX_BRANCH` holds) |
| `sandbox_live`'s row back at its figure 128, after #6168's merge | fails: owner-bound "reads each width a frozen bound names from that bound, …", `SANDBOX_ID_CHARS: sandbox_live` |

The removals that change no answer (a tool's name, a route token, a shared app's endpoint and
secret name) have no test of their own: a name no tool or route holds answers as it did.

## Sources

- E2B's lifecycle webhooks, "E2B attempts each delivery up to 3 times in total", a 4xx or
  5xx counted failed: https://docs.e2b.dev/sandbox/lifecycle-events-webhooks (read
  2026-12-20).
- E2B's pricing, each plan's session, vCPUs and memory: https://e2b.dev/pricing (read
  2026-12-20); its sandbox page: "Sandboxes can run continuously for up to 24 hours (Pro) or 1
  hour (Hobby)", https://docs.e2b.dev/sandbox.
- RFC 6749 §4.1.2, the authorization response:
  https://www.rfc-editor.org/rfc/rfc6749#section-4.1.2.
- RFC 9110 §8.6, Content-Length: https://www.rfc-editor.org/rfc/rfc9110#section-8.6.
- RFC 4648 §4, base64's padding: https://www.rfc-editor.org/rfc/rfc4648#section-4.
- WHATWG URL Standard, the IPv4 parser and serializer:
  https://url.spec.whatwg.org/#concept-ipv4-parser.
