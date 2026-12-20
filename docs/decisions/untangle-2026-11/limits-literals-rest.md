# limits-literals-rest as built (2026-12-19)

Slice 1 of `untangle/limits-literals-rest` (`limits-literals.md`): the literal caps the limits
guard's net (`ci/guards/limits.test.ts` `literalCaps`) finds in the contract's source. The
brief's slice was the contract's, the gateway's and the sources' source (but
`contract/src/run-events.ts`, the frozen widths' and `sources/src/ranking.ts`); its findings
are past a reviewable PR, so the contract's, one coherent part, lands here: 71 findings on main
1b148735d, four left, in three files, each owed by name; all left is 210 findings in 49 files
at this PR's 6a630f8e7, the contract's four in three among them. Each figure is the count
at the commit it names; the guard, not this log, holds the files at each later merge.
The gateway's (5, on 1b148735d) and the sources' (`sources/src/check.ts`,
`sources/src/signin.ts`) are owed anew with the rest, on the new open
`untangle/limits-literals-rest` line in `limits-literals.md`.

## Untangle check

- Hidden links fixed, each twin one name now:
  - a DNS label: `contract/src/policy-document.ts`' and `contract/src/wake-records.ts`' own
    `LABEL` patterns, twins, are one, `egress-scope.ts` `DNS_LABEL`, placed beside
    `outsideHost`, of `limits.ts` `DNS_LABEL_MAX`;
  - a wake room's name is a collection's (`wake-kinds.ts`, `text.ts` `NAME_CHARS`);
  - a doorbell subscription's hex is one width where it is minted and where it is read
    (`wake-kinds.ts` `subscriptionId`, `ids.ts` `SUBSCRIPTION_ID`: `SUBSCRIPTION_HEX`);
  - the native agent's ledger id is as wide as the frozen schema's column
    (`binding.ts` `nativeId`, `limits.ts` `NATIVE_ID_CHARS`), its 16 a copy of 19 less `ta_`;
  - an agent definition's engine record is a source id (`agent-definition.ts` `RECORD`,
    `SOURCE_ID_CHARS`); an envelope's kid pattern reads `KID_MAX`, which it copied;
  - a model's id and name, and the sources' attacks test, read `NAME_UNITS`
    (`model-record.ts`; `sources/guards/sources-attacks.test.ts` `PATTERN`);
  - every refusal and error built from a named width says it by its name: a connection's host
    (`doors/src/connect.ts`, `SOURCE_ID_CHARS`), an import's run (`RUN_CHARS`), a
    placeholder's random part; their texts are unchanged (an agent id's, by
    `AGENT_ID_CHARS`, is #6150's);
  - a sealed route's most (`routing-mac.ts` `routeMax`) reads `ROUTING_BYTES`, the token's
    twin, and `SHA256_HEX`, a client authority's width (review 6153a). A client's id is a
    SHA-256 as hex, so its 64 is the hash's, no bound: `ids.ts` names it once, builds
    `HEX64`, `AUTHORITY`, the inbound routes and the import's content parts
    (`import-message.ts` `HASHED_PART`) from it, and the wire test holds it to
    `sha256Hex`'s output (review 6153d); a backup part's and a segment's entry
    (`limits.ts` `PART_ENTRY`, `SEGMENT_ENTRY`) and the order-free digest's width
    (`import-message.ts` `rowsSum`, whose modulus is its sum's last `SHA256_HEX` digits)
    read it too, and `NO_ROWS`, a literal since a module-level call is state the
    module-state guard refuses, is held to it by the window guard (reviews 6153e, 6153f);
    the owner's frozen SQL checks it as a hash's length, `SHARED`'s reason, now naming the
    client's columns (reviews 6153b, 6153c);
  - the device test parsed `SOURCE_ID`'s source for its width; it now holds the pattern to
    `SOURCE_ID_CHARS` by what it takes (`contract/guards/device.test.ts`).
- Surplus removed: six widths no fact forces, in five removals (decision 2), and the device
  test's third capture, which only the old `SOURCE_ID` spelling needed.
- Special cases: none added. Every pattern a width now builds is a `RegExp` of one template,
  so the module-state guard reads it as immutable, as it does a literal (decision 5).
- Left, owed (each on the new open `untangle/limits-literals-rest` line): `acts.ts`
  `TOOL_MATCHER`'s 64 and 128, `binding.ts`' `ref` 512 (a twin of `owner/src/ledger.ts`'
  `source_ref`), `gateway.ts` `MODEL_NAME`'s 256 (a frozen bound, which #6150
  (`untangle/limits-literals-frozen`, merged) owed to this branch on its log's open line, with
  an E2B sandbox id's 128 in `doors/src/e2b-hooks.ts`, which #6163 owes to the doors' line,
  its copy to the owner's). Each needs research this slice did not
  do (Fact 14): the MCP specification's names and each engine's bound on them; what bounds an
  OAuth client's id; which of the ids an E2B `ID` bounds a fact forces, and each frozen twin's
  columns.
- The diff adds none of the four kinds.

## Decisions

### 1. Caps, each tied by its row (`limits-audit.md`)

- **The names and ids a caller gives.** `text.ts` now names the width it spelled for a
  name: `NAME_CHARS` (256, a collection's, row's or writer's name), beside
  `SOURCE_ID_CHARS` (64), and `model-record.ts` exports `NAME_UNITS` (200). The row
  "names and ids a caller gives" ties each with its marker, for the reason it already gave:
  each is a column the owner's frozen SQL or its object's rows hold, and a caller's own
  records stay under the tier's storage. Two widths this branch first named in `text.ts`
  are frozen bounds with their own rows, named once in `limits.ts`: an agent's id's 128,
  #6150's `AGENT_ID_CHARS`, and a principal's 512, #6143's `PRINCIPAL_CHARS`. Since each
  merge, what read the `text.ts` name reads the `limits.ts` one (`text.ts`,
  `routing-mac.ts` and the wire guard), its marker in that row alone.
- **A DNS label.** `limits.ts` `DNS_LABEL_MAX` (63), on `HOST_MAX`'s row: a label is at most
  63 octets (RFC 1035 §2.3.4), as a host is 253 characters. Outside `limits.ts`' frozen
  section, which the owner's frozen-bounds guard holds.
- **The egress scope's widths.** `egress-scope.ts` `ID_CHARS`, `HEADER_CHARS`,
  `SCHEME_CHARS`, `API_PATH_MAX`, `CLIENT_ID_MAX`, `KEY_MAX` and `FIELD_KEYS_MAX`, on the
  egress scope's row with its other bounds: the owner writes the scope, so each is a cap on
  their record, for the row's reason (a scope is one sealed record, `SCOPE_MAX`).

### 2. Removed: no fact forces them (Fact 15)

Three had a test fail first and pass after (the user code's, the level value's and the
query's, under Mutations). The other two change no behaviour: the inputs' arity is held by
the each-once test, and the parse's expiry width by `owner/test/network.test.ts`' mint
expiries.

- **A typed user code's 32** (`device.ts` `userCodeOf`). The code is cleaned of separators and
  case before it is matched, and the match is exact (`USER_CODE_LENGTH`), so a longer typing
  of the same code (spaces, dashes) was refused for no reason. Test: a padded `wdjb … mjht`
  reads `WDJBMJHT`.
- **A thinking level's provider value, 64** (`model-record.ts` `LEVEL_VALUE`). The record
  as a whole is bounded (`MODEL_RECORD_MAX`, and the connection's sealed blob); a value is
  a printable word, no width of its own. Test: a 65-character value is taken, `two words`
  is refused.
- **A model's inputs, at most 2** (`model-record.ts`). Each input is `text` or `image` and
  none twice, which already bounds the list; the arity was a second copy. `INPUTS` names
  the two. Behaviour unchanged; test: each once, a repeat and a third kind refused.
- **The query's digit widths** (`api-rules.ts`: `client_version`'s `{1,6}` per part,
  `limit`'s `{1,4}`). The rules check the query's shape before the gateway forwards it to the
  vendor, which reads the numbers and holds them to its own limits (Fact 15: a vendor's
  limits stand); our width on the digits refused `limit=00010`, and a version part of seven
  digits, for no reason of ours. Test: "the query a call may carry".
- **A token's expiry width in the parse** (`routing-mac.ts` `TOKEN`). `mintToken` holds an
  expiry to 10 or 11 digits or `ROW_LIVED`, and the MAC covers the expiry, so a token read
  back holds what was minted; the parse's own `{9,10}` was a copy. The mint's check is now
  its digit count against `EXPIRY_DIGITS_LEAST` and `EXPIRY_DIGITS_MOST`, the same values.

### 3. Shapes and the platform's own records (the audit's Not caps)

- **operator**, the platform's own records, which no user writes: `acts.ts`
  `TABLE_NAME_CHARS`; `apps.ts` `APP_ID_CHARS`, `MATCH_NAME_CHARS`; `canary.ts`
  `PUSHOVER_TITLE_MAX`, `PUSHOVER_MESSAGE_MAX` (Pushover's own lengths, which the canary's
  page is cut to: "Messages are currently limited to 1024 UTF-8 characters … with a title
  of up to 250 characters"); `doors.ts` `DOOR_NAME_CHARS`; `ids.ts` `INBOUND_APP_CHARS`;
  `import-message.ts` `RUN_CHARS`, `PAGE_DIGITS`; `operator-message.ts` `OP_CHARS`,
  `ARG_CHARS`; `signin.ts` `UPSTREAM_CLIENT_ID_CHARS`; `wake-records.ts` `ID_CHARS`,
  `HEADER_CHARS`, `EVENT_NAME_CHARS`, `BODY_LEAST_BYTES`; `gateway.ts` `EVENT_ID_CHARS`,
  the room a ring's wake id (`webhook-id`) is given above the 37 characters the owner's
  object mints (`wake_` and 32 hex, `owner/src/ledger.ts`), which no user writes (review
  6153: not the minted id's layout). The operator kind's text names each new source.
- **layout**, a value's fixed shape: `device.ts` `FINGERPRINT_BYTES` (80 bits, 16 base32
  characters); `egress.ts` `GENERATION_DIGITS` (every 15-digit number is below 2^53, so a
  generation reads back as written), `PLACEHOLDER_HEX_LEAST`, `PLACEHOLDER_HEX_MOST`;
  `ids.ts` `SUBSCRIPTION_HEX`, `SHA256_HEX` (a SHA-256 as hex); `import-message.ts`
  `REHEARSAL_HEX`; `routing-mac.ts` `EXPIRY_DIGITS_LEAST`, `EXPIRY_DIGITS_MOST`.
- **protocol**: `model-record.ts` `JPEG_QUALITY_MAX` (100, the top of a JPEG encoder's
  quality scale, which a resize's `jpegQuality` is on).
- **derived**: `routing-mac.ts` `ROUTING_BYTES`, `ROUTING_CHARS`, a token's routing part at
  its widest, worked out from `PRINCIPAL_CHARS` (4 bytes a code point, base64's 4 characters
  for each 3 bytes begun): 2732, the figure it spelled.
- **shown**: `control.ts` `UNREAD_KEY_SHOWN`, how much of an unread key a refusal shows.
- **tuning**: `sync-ignore.ts` `SLICED_LEAST`, V8's shortest sliced string
  (`SlicedString::kMinLength`, `src/objects/string.h`), under which a slice is a copy.

`import-message.ts` goes at the cutover (`cutover.json`), so its Not caps lines are among the
names its audit edit removes, as its other entries are.

### 4. Shapes written with no figure

- `inbound-proof.ts`: base64's padding is `(?:==?)?` (RFC 4648 §4: at most two `=`), not a
  range of `{0,2}`.
- `egress.ts` `egressDoor`: a model door's path is "some segment after the two it names"
  (`segments.length > 0`), not `rest.length >= 3`.

### 5. How a width builds a pattern

A pattern of a named width is `new RegExp` of one template, since the guard counts a number
in a constant's initializer it cannot work out (`${X - 1}`) as unnamed, and the module-state
guard reads only a literal or a template's pattern as immutable. A width of a class after a
fixed first character is a lookahead (`^(?=.{1,${X}}$)[a-z][a-z0-9-]*$`), not `{0,${X - 1}}`;
a longer pattern is built of named template parts (`ids.ts` `INBOUND_ROUTE`,
`import-message.ts` `PART`, `routing-mac.ts` `TOKEN`). `ROUTING_CHARS` is worked out with
`%`, not `Math.ceil`, which the module-state guard reads as a call. Every rewritten pattern
was compared with the literal it replaced on strings at and past each edge (every width from
0 to 140 of each class's characters and some not in it): all equal.

### 6. The image moves, and the runner with it

The engines' install bundle, which the image bakes in, reads `contract/src/text.ts`,
`contract/src/limits.ts` and, through `limits.ts`' import of `SHA256_HEX`,
`contract/src/ids.ts`, so the built `SOURCE_ID` (a `RegExp` of a template, no longer a
literal) moves its bytes though no behaviour changes: `sandbox/guards/template.test.ts`
`RECIPE` moves from main's `9802d1ba…` (#6150's, at 303d1606f): at this PR's 69b6e1e47 it is
`1f104491…`, once `limits.ts` `PART_ENTRY` and `SEGMENT_ENTRY` read `SHA256_HEX`. The test
holds `RECIPE` alone at each later merge and prints the new figure when one moves the
bundle; the image's tag is the owed build's to print.
The recipe passes at the base and fails on this tree until moved, so it is this PR's.
Keeping the literal would keep an unnamed cap, which the guard fails. The runner bundles more
of the contract, so the runner's bytes, and the sandbox pair, move too. As every recipe change
has, the build and the pin follow on `main` (owed below); until then the deploy kit plans and
refuses an apply. Main's own build of #6150's recipe (run 50562968932) and its pin PR are
not this branch's: its `passed.json`, `E2B_TEMPLATE` and pin lines are left to them, and
this branch's image rides a later build (`land/template-pin-limits-literals`).

## Mutations

The tests failed first, before the build: the device test's user code (a padded code read as
null), the model record's level value (65 characters refused), the query test (`100000` and
`1.2345678.0` refused). Then each mutation on the built tree, restored after.

The ties, in one run of the limits guard, each mutation caught by a finding of its own:

| Mutation | Result |
|---|---|
| each of the 30 new Not caps names before review 6153b taken out of its line, one by one in the same run (`TABLE_NAME_CHARS` … `BODY_LEAST_BYTES`, `ROUTING_BYTES` and `ROUTING_CHARS` among them) | fails, 30 findings: `platform/contract/src/<file>:<line>: <NAME> is <figure>, in no row of the limits audit and not listed as no cap` |
| each of this PR's 9 new markers' figures moved by one (`NAME_CHARS`, `DNS_LABEL_MAX`, and the egress scope's `ID_CHARS`, `HEADER_CHARS`, `SCHEME_CHARS`, `API_PATH_MAX`, `CLIENT_ID_MAX`, `KEY_MAX`, `FIELD_KEYS_MAX`) | fails, a finding each, naming its marker (run on the base with two more, `AGENT_ID_CHARS` and `PRINCIPAL_CHARS`, whose markers are #6150's and #6143's rows' since the merges) |
| the DNS label's twin written back in `policy-document.ts` | fails: `61 bounds a quantifier {0,61}` |
| the DNS label's twin written back in `wake-records.ts` | fails: `61 bounds a quantifier {0,61}` |
| `doors/src/connect.ts`' refusal spelling 64 again | fails: `a text spells 64, SOURCE_ID_CHARS's figure` |

The removals and rewritten checks, each alone, its test run:

| Mutation | Result |
|---|---|
| a typed user code's `typed.length > 32` put back | fails: "is read as typed, its grouping dropped however wide, and shown in two halves" |
| a level value's `{1,64}` put back | fails: "takes a thinking level's value of any width, its record bounding it" |
| the inputs' each-once check dropped (what bounds the arity now) | fails: "takes text and image as inputs, each once, and nothing else" |
| the inputs' kind check dropped | fails: the same test |
| the query `limit`'s `{1,4}` put back | fails: "takes a whole number or a version of any width, the vendor answering past its own" |
| `client_version`'s `{1,6}` put back | fails: the same test |
| the mint's least expiry digits dropped | fails: `owner/test/network.test.ts` "names its owner, expiry and kid, …", by its new bad expiry `999_999_999` (without it, this mutation survived) |
| the mint's most expiry digits dropped | fails: the same test, by `99_999_999_999_999` |
| the parse's expiry width `{9,10}` put back | passes, as it should: the mint holds the width and the MAC covers the expiry, so no token the doors read differs ("is refused forged, altered (its expiry and kid too)" holds an altered expiry) |

The open owed line, on the merge with main 2be6b0f09 (review 6153), in one run of the limits guard:

| Mutation | Result |
|---|---|
| `sandbox/runner/core/frames.ts` put back on the line (#6145 named its 128) | fails: `platform/sandbox/runner/core/frames.ts: an open owed line of untangle/limits-literals-rest names it, but it holds no literal cap` |
| `owner/src/wakes.ts` taken off the line | fails: `platform/owner/src/wakes.ts:190: 15 bounds a quantifier {1,15}: name it, …` |

The sealed route's figure (review 6153a), `contract/guards/wire.test.ts`:

| Mutation | Result |
|---|---|
| `PRINCIPAL_CHARS` raised to 1024 with `routeMax` spelling `512 * 4 + 64` again | fails: "fits the longest owner and authority in the shape the sandbox Worker takes", its owner now `PRINCIPAL_CHARS` four-byte code points |
| `PRINCIPAL_CHARS` raised to 1024, `routeMax` as built | passes: the route follows the name |
| `SHA256_HEX`, the thirty-first, taken off its audit line (review 6153c) | fails: `platform/contract/src/ids.ts: SHA256_HEX is 64, in no row of the limits audit and not listed as no cap` |
| `SHA256_HEX` moved to 65 (review 6153c) | fails: "takes a client's id as the hash makes it", a minted client's 64 refused, and "read back every URL the contract makes for a run, a sign-in and a connection" |
| `rowsSum` without its `.slice(-SHA256_HEX)` (review 6153f) | fails: `import/guards/window.test.ts` "sums two digests mod 2^256, in any order, as wide as a digest" |
| `NO_ROWS` one zero short (review 6153g) | fails: `import/guards/window.test.ts` "sums two digests mod 2^256, in any order, as wide as a digest" |

## Owed

On the open lines `limits-literals.md` now holds, the one this slice left split by workspace
(#6163): the contract's four left, in three files (Untangle check), the gateway's and the
sources' on `untangle/limits-literals-rest`; the doors', the owner's and the sandbox's on
`untangle/limits-literals-doors`, `-owner` and `-sandbox`. The E2B id's 128 went to the doors'
line (its `ID`) and the owner's (its copy). And the image (decision 6):

- [x] ~~`sandbox-template.yml mode=build` on `main`, a build after #6150's (run 50562968932),
  builds the tree's image tag at this PR's merge, or a later recipe's, and passes its standing
  checks; then its `passed-json` artifact, byte for byte, as `template/passed.json`'s new entry,
  the pin in `sandbox/wrangler.jsonc`, and the next `deploy/platform.json` `forward.changes`
  entry naming the sandbox, in `template-pin.md`'s section for it
  (`land/template-pin-limits-literals`). The build runs on `main` alone with the `production`
  environment's E2B key, and spends: a founder-approved dispatch, which one build can share with
  any other recipe change merged before it. (#6149's image was built in run 50562968932 and
  pinned by #6155, so no pin of it is owed.)~~ Done: run 50580121913 on main 33580e163 built
  `tinyassets-sandbox:s5a015cb6e45fe005`, pinned in `template-pin.md`'s "The pin to
  s5a015cb6e45fe005".

## Sources

- Pushover's API, message limits: https://pushover.net/api (read 2026-12-19).
- RFC 1035 §2.3.4, size limits: https://www.rfc-editor.org/rfc/rfc1035#section-2.3.4.
- RFC 4648 §4, base64's padding: https://www.rfc-editor.org/rfc/rfc4648#section-4.
- V8, `SlicedString::kMinLength`: `src/objects/string.h`
  (https://chromium.googlesource.com/v8/v8/+/refs/heads/main/src/objects/string.h).
- JPEG quality, 1 to 100: the libjpeg scale (`jpeg_set_quality`), which encoders' quality
  settings follow.
