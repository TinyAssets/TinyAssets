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
  holds to `sandbox_live`'s CHECK (the owner's copy is that slice's, by the same name); the
  doors' session cookie no longer copies a width the object owns.
- Hidden links held, each named and owed where its other half is another slice's (review
  6166): an authorization code's width, `connect.ts` `CODE_CHARS`, the twin of the gateway's
  own `CODE` (its slice's file, on the rest's line), so the doors never spend a flow on a code
  the gateway refuses; an E2B event's and execution's id, held to the owner's `billedEvent`
  width (`SANDBOX_ID_CHARS`, that slice's name for its copy), so the doors never hand on an
  event the object refuses with a 5xx; the owner-bound guard's `sandbox_live` term, which
  still costs the id at a literal 128 (owed below, to `untangle/owner-bound-widths`).
- Surplus removed: eight widths no fact forces (decision 2), three with a test that failed
  first.
- Special cases: none added; `count`, a wrapper with a bound only one caller passed, is gone.
- Left, each with its reason: the app id's class, also spelled in `ids.ts` `APP_ROUTE`
  (decision 1: folding it moves the sandbox image for no change of behaviour); `connect.ts`
  `STATE`'s exact 43 (no cap). The owner's copies of the cookie's and the E2B ids' widths sit on
  the owner's line (`untangle/limits-literals-owner`); a day's sum of many executions in the
  owner's meter is that slice's (decision 1).
- The diff adds none of the four kinds.

## Research (Fact 14)

Each finding, what bounds it, and the decision (numbers below):

| File:line at 33580e163 | Finding | What bounds it | Decision |
|---|---|---|---|
| `api.ts:25` | a tool's name in `/api/tools/<name>`, `{1,64}` | the key's profile: a name no tool holds is `404 no such tool`, and every name `TOOL_PATH` admits is looked up | removed (2) |
| `binder.ts:213` | a loopback IPv4 host's octets, `\d{1,3}` three times | the URL parser: a `URL`'s IPv4 host is serialized as four decimal numbers 0 to 255 (WHATWG URL, IPv4 serializer), and a part past 255 fails the parse | shape, no figure (4) |
| `binder.ts:259` | a foreign issuer's mark in its owners' names, `slice(0, 32)` | its owners' names: an owner's name is kept once minted, so the mark's width is frozen layout | named, layout (3) |
| `connect.ts:109` | a provider's authorization code, `{1,2048}` | no standard: RFC 6749 §4.1.2 leaves a code's size to its issuer ("The authorization server SHOULD document the size of any value it issues"). But the gateway holds the code to the same 2,048 (`gateway/src/oauth.ts` `CODE`, in `authorizationGrant`), and refuses a wider one `invalid_request` only after the doors' `flowFinish` has spent the flow (review 6166) | named, the gateway's twin, owed (1) |
| `e2b-hooks.ts:56` | an event's, an execution's and a sandbox's id, `{1,128}` | a sandbox's: `sandbox_live.sandbox_id`'s frozen CHECK, 128; an execution's is kept as 8 bytes of its SHA-256 (`sandbox_billed`, `sandbox_live.digest`), an event's not at all, each inside `HOOK_BODY_MAX` | a sandbox's a frozen bound (1); the others held to the owner's width until it drops it (2) |
| `e2b-hooks.ts:95` | an execution's billed time, 31 days | the owner's meter, one row written a UTC day an execution ran (`owner/src/sandbox-time.ts` `billed`); E2B's longest session is 24 hours (Pro: "up to 24 hours per sandbox session", e2b.dev/pricing) | named, a technical ceiling (1) |
| `e2b-hooks.ts:96`, `:97` | an execution's vCPUs, 1,024, and memory, 16 TiB in MB | E2B's plans bound what runs (8 vCPUs and 8 GiB, 32 of each on request or on Enterprise, e2b.dev/pricing), but not what an event says. The owner's meter multiplies each by an execution's ms in a day, at most 86,400,000 (`owner/src/sandbox-time.ts` `billed`, `vcpu_ms`, `mb_ms`): past 104,249,991 the product leaves the safe integers, and is written inexact with no error (Fact 8; review 6166) | named, a technical ceiling (1) |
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
- **The doors' only pattern for an app's id** was a hand copy of the contract's route part
  (`ids.ts` `APP_ROUTE`): the same class and width, written twice.
- **The E2B ids' twin.** The owner's `billedEvent` (`owner/src/sandbox-time.ts`) holds the same
  three ids to its own 128, on the owner's line, and refuses a wider one with a plain `Error`,
  which E2B gets as a 5xx and retries; that slice reads `SANDBOX_ID_CHARS` there.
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
- **An E2B sandbox's id** (`contract/src/limits.ts` `SANDBOX_ID_CHARS`, 128): a frozen bound,
  `sandbox_live.sandbox_id`'s CHECK, held by `owner/guards/frozen-bounds.test.ts` (`SPELLED`;
  `SHARED`'s 128 down to 2, its places' count to 907), its row beside `HOOK_BODY_MAX`'s. The
  owner's copy takes the same name in its own slice. `limits.ts` alone moves no image byte
  (the recipe test passes with it).
- **An execution's billed time** (`e2b-hooks.ts` `EXECUTION_MAX_MS`, 31 days): a technical
  ceiling, the owner's meter's writes a day an execution ran, held to 32.
- **An execution's vCPUs and memory** (`e2b-hooks.ts` `BILLED_UNITS_MAX`, 104,249,991 vCPUs
  or MB): a technical ceiling, beside `EXECUTION_MAX_MS`: each times a day's ms
  (`DAY_MS`, the meter's own day) stays a safe integer, so the meter's `vcpu_ms` and `mb_ms`
  for one execution's day are exact. E2B's largest sandbox (32 vCPUs, 32 GiB) is far inside.
  A day's sum over many executions is the owner meter's own (its slice's line). Test: "holds
  an event's ids, vCPUs and memory to what the owner's meter keeps exact".
- **An authorization code** (`connect.ts` `CODE_CHARS`, 2,048): the gateway's own bound
  (`gateway/src/oauth.ts` `CODE`), which it checks only after the doors spend the flow, so the
  doors hold the code to it first, as a twin: its row's class `none (owed to
  untangle/limits-literals-rest)`. No fact forces either (RFC 6749 §4.1.2), and #6171
  (`untangle/limits-literals-rest`, open) drops the gateway's. Chosen so the doors hold
  whichever of the two merges first: until the gateway's width is gone, a code wider than it
  takes never spends a flow; once both are on `main`, the second to land drops this twin,
  its row and its test's wider half (owed below). Removing it here instead would spend flows
  until #6171 lands; one name both read would name a bound #6171 shows no fact forces.
  Test: "takes a code as wide as the gateway's bound to its exchange, and refuses a wider one
  before the flow is spent".

### 2. Removed: no fact forces them (Fact 15)

- **A tool's name** (`api.ts` `TOOL_PATH`): `[a-z_]+`. Behaviour unchanged: a name past 64 was
  `404 no such tool` before the lookup, and is now after it.
- **A call's declared length** (`egress.ts`): any decimal `Content-Length` is read, and one past
  `EGRESS_BODY_MAX` is refused `egress_too_large` at the door, however many digits; a length
  of 16 digits or more was taken as no hint and the call opened. Test: "refuses a declared
  length past the bound however many digits it has".
- **A chunk's index** (`file-bytes.ts` `CHUNK_PATH`): `0|[1-9][0-9]*`. An index of seven digits
  was refused as a malformed path; it is now what any index past the plan is: `404`, "the
  upload has N chunks". Test: the bytes' "no such index".
- **A route token** (`inbound.ts` `TOKEN`): `[A-Za-z0-9_-]+`. A token past 128 characters was
  `not_found` before its route was read; it is now `not_found` after, as any unknown token is.
  Behaviour unchanged.
- **A shared app's endpoint and secret's name** (`sharedApps`): `[a-z][a-z0-9_-]*` and
  `[A-Z][A-Z0-9_]*`. Only the platform's own file meets them (Slack's `slack`,
  `INBOUND_SLACK_SIGNING_SECRET`), so no request changes what they admit.
- **An event's and an execution's id**: no fact forces a width (the execution's is kept as its
  hash's 8 bytes, the event's not at all), but the owner's `billedEvent` still holds both to
  128 and answers a wider one with a 5xx E2B retries. So the doors hold all three ids to the
  owner's width, `SANDBOX_ID_CHARS`, and refuse a wider one `400`, out of shape, until the
  owner's slice drops its width on the two; both drop together (owed below). Behaviour
  unchanged from main; the test holds the agreement end to end: an event of ids at the width
  is counted by the object, one past it is refused at the doors.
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

## Owed

- [ ] `untangle/limits-literals-rest`: #6171 drops the gateway's authorization code width (its
  oauth module's `CODE`), no fact forcing it (RFC 6749 §4.1.2); whichever of #6171 and #6166
  lands second drops the doors' twin too (the connect module's `CODE_CHARS`, its audit row and
  its test's wider half), so a provider's wider code reaches its exchange.
- [ ] `untangle/limits-literals-owner`: when the owner's `billedEvent` drops its width on an
  E2B event's and execution's id, the doors' lifecycle hook drops it too (its `ID`, held to
  `SANDBOX_ID_CHARS` for now), in the same change.
- [ ] `untangle/owner-bound-widths`: `owner/guards/owner-bound.test.ts`' `sandbox_live` term reads
  `SANDBOX_ID_CHARS` (#6168's `F.SANDBOX_ID_CHARS`) in its row (`ROW + 128 + 8 + NUMBER`) and its
  age index (`key(128)`). #6168 is open: whichever of #6166 and #6168 lands second makes the
  term read the bound.

The E2B sandbox id's 128, which #6171 owes anew on a line of its own for this branch (closing
`limits-literals-frozen.md`'s line in part, its model half done there), is this log's
`SANDBOX_ID_CHARS` (decision 1). Whichever of #6166 and #6171 lands second ticks that new line,
or, if #6166 lands first, `limits-literals-frozen.md`'s line itself, citing this log. Both also
edit `owner/guards/frozen-bounds.test.ts`: this adds `SANDBOX_ID_CHARS` to `SPELLED`
(`SHARED`'s 128 to 2, places 906 to 907), #6171 `MODEL_NAME_CHARS` (`SHARED`'s 256, places
906 to 913); the second to land recomputes them.

## Mutations

The three behaviour tests failed first, on 33580e163 with only the tests added: the 21-digit
length (`411`, the call opened), the seven-digit index (the path's `404`), the 31- and
513-character cookies (not attached). Then each mutation alone on the built tree (9b6dfeaa9),
its test run, the file restored from git; the code's and the E2B event's rows are review
6166's, on f183e8916, each mutation the first push's code put back:

| Mutation | Result |
|---|---|
| the doors' code width dropped, as 9b6dfeaa9 had it | fails: "takes a code as wide as the gateway's bound to its exchange, and refuses a wider one before the flow is spent" (the flow spent) |
| a length's `{1,15}` put back | fails: "reserves the model the gateway's parse read …, or a body too large" |
| a chunk index's `{0,5}` put back | fails: "refuses bytes that are not the declared chunk, …, and no such index" |
| the cookie's 32 to 512 put back | fails: "with a 31-character cookie", "with a 513-character cookie" |
| the empty cookie taken as a session | fails: "with an empty cookie" |
| the E2B ids' width dropped, as 9b6dfeaa9 had it | fails: "holds an event's ids, vCPUs and memory to what the owner's meter keeps exact" |
| the vCPUs' bound dropped, as 9b6dfeaa9 had it | fails: the same test |
| the memory's bound dropped, as 9b6dfeaa9 had it | fails: the same test |
| `EXECUTION_MAX_MS` dropped | fails: the same test |
| `BILLED_UNITS_MAX` one past the safe products | fails: the same test |
| `SANDBOX_ID_CHARS` moved to 129 | fails: frozen-bounds "are each what every place the frozen SQL spells it says" |
| `SANDBOX_ID_CHARS` out of `SPELLED` | fails: frozen-bounds "list every frozen bound, and only those" |
| `SANDBOX_ID_CHARS`' figure moved by one | fails: limits "ties every number in Worker and runner source" |
| `EXECUTION_MAX_MS`' figure moved by one | fails: the same |
| `BILLED_UNITS_MAX`' figure moved by one | fails: the same |
| `CODE_CHARS`' figure moved by one | fails: the same |
| `DAY_MS` off its Not caps line | fails: the same |
| each of `ISSUER_HEX`, `FLOW_NAME_HEX`, `SHOWN_CHARS`, `SECRET_LEAST`, `PREFIX_SHOWN` off its Not caps line, one by one | fails, each: the same |
| `PREFIX_SHOWN` out of the cutover's audit edit | fails: limits "ties them on the tree the cutover leaves" |

The removals that change no answer (a tool's name, a route token, a shared app's endpoint and
secret name) have no test of their own: a name no tool or route holds answers as it did.

## Sources

- E2B's pricing, each plan's session, vCPUs and memory: https://e2b.dev/pricing (read
  2026-12-20); its sandbox page: "Sandboxes can run continuously for up to 24 hours (Pro) or 1
  hour (Hobby)", https://docs.e2b.dev/sandbox.

- RFC 6749 §4.1.2, the authorization response:
  https://www.rfc-editor.org/rfc/rfc6749#section-4.1.2.
- RFC 9110 §8.6, Content-Length: https://www.rfc-editor.org/rfc/rfc9110#section-8.6.
- RFC 4648 §4, base64's padding: https://www.rfc-editor.org/rfc/rfc4648#section-4.
- WHATWG URL Standard, the IPv4 parser and serializer:
  https://url.spec.whatwg.org/#concept-ipv4-parser.
