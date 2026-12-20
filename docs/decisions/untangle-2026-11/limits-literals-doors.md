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
- Surplus removed: eleven widths no fact forces (decision 2), five with a test that failed
  first.
- Special cases: none added. `count`'s bound is optional, as `whole`'s is: only an
  execution's time has one.
- Left, each with its reason: the app id's class, also spelled in `ids.ts` `APP_ROUTE`
  (decision 1: folding it moves the sandbox image for no change of behaviour); `connect.ts`
  `STATE`'s exact 43 (no cap). The owner's copies of the cookie's and the E2B ids' widths sit on
  the owner's line (`untangle/limits-literals-owner`).
- The diff adds none of the four kinds.

## Research (Fact 14)

Each finding, what bounds it, and the decision (numbers below):

| File:line at 33580e163 | Finding | What bounds it | Decision |
|---|---|---|---|
| `api.ts:25` | a tool's name in `/api/tools/<name>`, `{1,64}` | the key's profile: a name no tool holds is `404 no such tool`, and every name `TOOL_PATH` admits is looked up | removed (2) |
| `binder.ts:213` | a loopback IPv4 host's octets, `\d{1,3}` three times | the URL parser: a `URL`'s IPv4 host is serialized as four decimal numbers 0 to 255 (WHATWG URL, IPv4 serializer), and a part past 255 fails the parse | shape, no figure (4) |
| `binder.ts:259` | a foreign issuer's mark in its owners' names, `slice(0, 32)` | its owners' names: an owner's name is kept once minted, so the mark's width is frozen layout | named, layout (3) |
| `connect.ts:109` | a provider's authorization code, `{1,2048}` | none of ours: RFC 6749 §4.1.2 leaves a code's size undefined ("The authorization server SHOULD document the size of any value it issues"); the callback's URL and the finish's body are bounded already (Cloudflare's URL limit, `EGRESS_BODY_MAX`) | removed (2) |
| `e2b-hooks.ts:56` | an event's, an execution's and a sandbox's id, `{1,128}` | a sandbox's: `sandbox_live.sandbox_id`'s frozen CHECK, 128; an execution's is kept as 8 bytes of its SHA-256 (`sandbox_billed`, `sandbox_live.digest`), an event's not at all, each inside `HOOK_BODY_MAX` | a sandbox's a frozen bound (1); the others removed (2) |
| `e2b-hooks.ts:95` | an execution's billed time, 31 days | the owner's meter, one row written a UTC day an execution ran (`owner/src/sandbox-time.ts` `billed`); E2B's longest session is 24 hours (Pro: "up to 24 hours per sandbox session", e2b.dev/pricing) | named, a technical ceiling (1) |
| `e2b-hooks.ts:96`, `:97` | an execution's vCPUs, 1,024, and memory, 16 TiB in MB | E2B's plans (8 vCPUs and 8 GiB, 32 of each on request or on Enterprise, e2b.dev/pricing): what E2B bills is what ran; the meter only adds | removed (2) |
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
  three ids to its own 128, on the owner's line; that slice reads `SANDBOX_ID_CHARS` for the
  sandbox's id there (the coordinator's call).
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

### 2. Removed: no fact forces them (Fact 15)

- **A tool's name** (`api.ts` `TOOL_PATH`): `[a-z_]+`. Behaviour unchanged: a name past 64 was
  `404 no such tool` before the lookup, and is now after it.
- **An authorization code** (`connect.ts` `CODE`): `[\x21-\x7e]+`. A provider issuing a code past
  2,048 characters had its sign-in handed on as `access_denied`. Test: "hands on a code as wide
  as the provider issues it".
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
- **An event's and an execution's id, vCPUs and memory** (`e2b-hooks.ts`): an id is
  `[A-Za-z0-9._:-]+`, a count any whole number. Each was refused `400` past its literal. Test:
  "takes an event's and an execution's id, vCPUs and memory as E2B bills them". Until the
  owner's slice drops its copy's 128 on the event's and execution's ids, one wider would be
  refused there instead, loudly; E2B's ids are far shorter (a UUID's 36).
- **The session cookie's width** (`session.ts` `cookieValue`): the one value, unless empty. The
  object, which minted it and keeps its hash, refuses any other (`live`, `SESSION_REQUIRED`);
  a widening without a live session is refused there as before. Test: "the session is
  attached", a 31- and a 513-character cookie among them, and an empty one never.

### 3. Named, each in the audit's Not caps

- **operator**: `e2b-hooks.ts` `SECRET_LEAST` (16), the platform's own signature secret.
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

## Mutations

The five behaviour tests failed first, on 33580e163 with only the tests and the two new names
(`SANDBOX_ID_CHARS`, `EXECUTION_MAX_MS`) added: the long code (handed on as `access_denied`),
the 21-digit length (`411`, the call opened), the seven-digit index (the path's `404`), the
31- and 513-character cookies (not attached), the wide E2B event (`null`). Then each mutation
alone on the built tree (9b6dfeaa9), its test run, the file restored from git:

| Mutation | Result |
|---|---|
| a code's `{1,2048}` put back | fails: "hands on a code as wide as the provider issues it" |
| a length's `{1,15}` put back | fails: "reserves the model the gateway's parse read …, or a body too large" |
| a chunk index's `{0,5}` put back | fails: "refuses bytes that are not the declared chunk, …, and no such index" |
| the cookie's 32 to 512 put back | fails: "with a 31-character cookie", "with a 513-character cookie" |
| the empty cookie taken as a session | fails: "with an empty cookie" |
| the E2B ids' `{1,128}` put back | fails: "takes an event's and an execution's id, vCPUs and memory as E2B bills them" |
| the sandbox id's `SANDBOX_ID_CHARS` check dropped | fails: the same test |
| the vCPUs' 1,024 put back | fails: the same test |
| the memory's 16 TiB put back | fails: the same test |
| `EXECUTION_MAX_MS` dropped | fails: the same test |
| `SANDBOX_ID_CHARS` moved to 129 | fails: frozen-bounds "are each what every place the frozen SQL spells it says" |
| `SANDBOX_ID_CHARS` out of `SPELLED` | fails: frozen-bounds "list every frozen bound, and only those" |
| `SANDBOX_ID_CHARS`' figure moved by one | fails: limits "ties every number in Worker and runner source" |
| `EXECUTION_MAX_MS`' figure moved by one | fails: the same |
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
