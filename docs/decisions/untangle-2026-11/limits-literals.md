# limits-literals as built (2026-12-19)

`untangle/limits-literals`, the first owed line of `limits-guard.md`: "name each caller-facing
literal cap, in a call, a comparison, a parameter's default or a regular expression's
quantifier (which the guard reads none of), as a module constant, so this guard ties it".
Owed by the commitments table's `limits` row and `tasks.md` Step 5 item 11. Read at main
94b08afa8 (#6069).

## Research (Fact 14), in short

What decided the build, each claim about our code read at that commit:

- **The line is a cut of a wider set.** A scan of Worker and runner source for numbers in a
  call, a comparison, a default or a quantifier found about 800, mostly shapes, statuses and
  ids. About 40 are caller-facing widths the line names; more of the same kind sit beside
  them, several spelled again in the owner's frozen SQL (`run_schedules.last_error` 256,
  `conversations.session_id` 256, `owner_notices.type` 64, a ticket's `grant_id` 128, a lease's
  `holder` 128, a connection's `display_name` 128), which `owner/guards/frozen-bounds.test.ts`
  counts in `SHARED` as code bounds with no constant.
- **Copies.** The attacks test (`sources/guards/sources-attacks.test.ts`) built its widest
  record from its own copies of `check.ts`'s widths, so a width changed in the checker left
  the test holding the old one. The doors and the owner each held an
  event id to 256 and the owner an event time to `999_999_999_999`, twice; a proof token was
  held to a literal copy of `INBOUND_SECRET_MAX`.
- **Caps with no reason (Fact 15).** An inbound event's id, an installation's identity, a
  setup challenge and an event's time had widths no platform fact forces: each is inside a
  request the doors already bound (`HEADER_VALUE_MAX`, `EGRESS_BODY_MAX`), and is hashed,
  echoed or carried in mail the ledger bounds. The validators' literal `max` defaults were
  the same: `contract/src/checks.ts` `text`'s every caller holds a pattern that bounds its
  own width; `contract/src/apps.ts`'s id and dates were held by their patterns already.
- **How others do it.** Kubernetes keeps a width a named constant and the shape a pattern
  with no width of its own (`apimachinery` `pkg/util/validation/validation.go`,
  https://github.com/kubernetes/apimachinery/blob/master/pkg/util/validation/validation.go,
  read 2026-12-19); ESLint's `no-magic-numbers` fails a literal in a default unless told
  otherwise (https://eslint.org/docs/latest/rules/no-magic-numbers, read 2026-12-19); JSON
  Schema keeps `maxLength` apart from `pattern`
  (https://json-schema.org/understanding-json-schema/reference/string, read 2026-12-19). One
  number, one place.
- **A key's least.** RFC 2104 §3 (https://www.rfc-editor.org/rfc/rfc2104#section-3, read
  2026-12-19): a key "less than L bytes is strongly discouraged as it would decrease the
  security strength of the function". The secret's least, `INBOUND_SECRET_LEAST`, is a
  ceiling with that reason.

## What was built

- **The source record, as first built** (`sources/src/check.ts`): `TEXT_MAX`, `REASON_MAX`,
  `MODEL_PATTERNS_MAX` (`credit.free`, each router's `models` and `to`,
  `not_interactive`), `STATUSES_MAX`, `ROUTERS_MAX`, `LIMIT_VALUE_MAX` and
  `LIMIT_VALUES_MAX`, each read by the check and its refusal, which names the width (a
  name, a reason and a citation by the checker's `chars`, its text built by `prose(max)`).
  One row of `limits-audit.md`, beside `SOURCE_RECORD_MAX`'s: each is a technical ceiling,
  its field's share of that file's `SOURCE_RECORD_MAX`. The attacks test imports them and builds its
  widest record and each one-more case from them, so a width changed moves the test with it.
  Then #6120 (`untangle/custom-source-run`) took from an owner's record every field only the
  platform's records carry (`catalog.ts` `PLATFORM_ONLY`, `VENDOR_KEYS`), so on merging it the
  row keeps `TEXT_MAX` and `MODEL_PATTERNS_MAX` (`display_name`, `not_interactive`), and
  `REASON_MAX`, `STATUSES_MAX`, `ROUTERS_MAX`, `LIMIT_VALUE_MAX` and `LIMIT_VALUES_MAX` are
  listed operator, the audit's operator kind naming those fields. The attacks test is main's,
  its name and patterns read from the constants, and holds a platform record's one more
  status and router to the refusals naming `STATUSES_MAX` and `ROUTERS_MAX`.
  `CITATION_MAX` and `compiles`' `PATTERN_MAX` are a CLI record's, which an owner's
  record cannot hold (`ownerRecord`), so they are listed `operator` beside `TEMPLATE_MAX`.
  A record's `fallbacks.path` loses its 4 keys and `BODY_KEY`'s 64 characters a key: the
  path must equal one every API the source speaks lists (`contract/src/api-rules.ts`), so
  no count or width of its own bounds anything those lists do not, and a path past them is
  refused as one no API lists (`sources.test.ts`).
- **The validators' defaults.** `contract/src/checks.ts` `text` takes `max` only where its
  caller names one (`Number.MAX_SAFE_INTEGER` otherwise, as `whole` and its siblings do).
  `contract/src/apps.ts` names `APP_TEXT_MAX`, `APP_URL_MAX` and `APP_NAME_MAX`, listed
  `operator` (the platform's own `apps.json`); its id's 32 and its dates' 10 go, their
  patterns holding them.
- **The inbound door.** `doors/src/inbound.ts` and `owner/src/inbound.ts` drop the widths of
  an event id, an installation's identity, a setup challenge and an event's time: an event's
  time is a whole number JavaScript holds exactly (`whole`), its stamp digits alone. The
  profile's widths are named in `contract/src/inbound-proof.ts` (`PROOF_HEADER_MAX`,
  `PREFIX_MAX`, `VERSION_MAX`), a technical ceiling: a profile at every width at once,
  its prefix all escapes, fits its column's 1,024 (`owner/test/admit.test.ts` holds it). A
  token is held to `INBOUND_SECRET_MAX`, the secret it is, not a copy. The secret's least is
  `INBOUND_SECRET_LEAST` in `contract/src/limits.ts`, with its own row.
- **Spelled figures** (review of #6122 at e57a8ec01). The `authorize_params` refusal still
  spelled `TEXT_MAX`'s figure beside it, a copy that reads true only until the constant changes;
  it now reads `${TEXT_MAX}`. Every refusal `sources/src/check.ts` gives for a width or count
  a constant holds names that constant (`display_name`, the reasons, `credit.refused`,
  `routers`, the limit values; an MCP entry's and a door's fixed text and a login's patterns
  since review 6122j), as `inbound-proof.ts`' do (a profile's header, prefix and version);
  `contract/src/checks.ts` `text` refuses with the bare code `invalid_source`, which spells
  no figure. The limits guard's `spelledFigures` fails a refusal's text in Worker and runner
  source that spells, as a literal figure, the value of a constant its module defines or
  reads, directly or through a constant built from it (`LIMIT_VALUE`, a pattern of
  `LIMIT_VALUE_MAX`). Its first run, a function's scope, found four more copies, fixed here
  (Fact 17): `contract/src/envelope.ts` (a data key's width, `KEY_BYTES`),
  `contract/src/paths.ts` (`MAX_PATH_BYTES`, `MAX_NAME_BYTES`) and
  `owner/src/files.ts` (an inline write's width, `INLINE_BYTES`).
- **The rule at a module's scope** (review 6122a at 5d9fe9809). A function's scope missed a
  message built apart from its check (`ringText`'s, beside `parseRing`'s `KIDS_MAX`) and a
  constant a refusal throws, so the rule reads the whole module, a refusal's text only (a
  query's `LIMIT 3` and a command's `2>&1` are none), and a figure with a hyphenated unit
  (`32-byte`); a width in hex is an id's shape, which its pattern holds. Review 6122b added a
  function's result a refusal throws (`throw new Error(said(w))`) and an answer's `refused`,
  `why` or `error` field (`sandbox/src/slots.ts`), which found none more. The module's
  scope found nine refusals more, ten copied figures (`ringText` holds two), fixed here (Fact 17):
  `contract/src/envelope.ts` `ringText` (`KIDS_MAX`, `KEY_BYTES`),
  `owner/src/files.ts` (a conflict copy's width, `MAX_PATH_BYTES`; a chunk read's count,
  `BATCH_CHUNKS` here, a copy of the files plane's `GET_READS` (`contract/src/limits.ts`,
  moved from `contract/src/files.ts` by #6173), which the owner's door and the runner's sync
  read since `limits-literals-sandbox.md` (#6169), `BATCH_CHUNKS` removed),
  `owner/src/sandbox-time.ts` (a days read's most, `DAYS_KEPT`, its check too), and five
  unnamed CLI-record caps in `sources/src/check.ts`, now `CLI_FILES_MAX`,
  `INERT_SCRIPTS_MAX`, `MATCHERS_MAX` and `MATCH_PATHS_MAX`, listed operator (an owner's
  record holds no `cli`, `ownerRecord`).
- **The guard's owed exit.** `LITERALS` (`ci/guards/limits.test.ts`), the branch whose owed
  line a row declaring `a literal, owed its name: ` must name its files on, is now
  `untangle/limits-literals-rest`, the line that owes the rest of the literals; no row
  declares one today.

## Decisions

1. **Cut to what one PR can prove** (the brief: "the cut if the work is too big"). The widths
   with a frozen SQL twin are a frozen bound each, held where the SQL spells them (`SPELLED`),
   a different mechanism; they go to `untangle/limits-literals-frozen`. The rest of the line's
   sites go to `untangle/limits-literals-rest`. Owed below.
2. **A free text's width is the checker's parameter; a shape's is built into its pattern.**
   `check.chars(value, max, what)` takes the width, so its refusal names it ("1 to `max`
   characters, none a control character"); a free text calls it with its constant
   (`TEXT_MAX`, `REASON_MAX`, `CITATION_MAX`), or tests `prose(max)`, the pattern it builds, and
   names the constant itself (an authorize param). The sources checker's
   `check.text(value, pattern, what)` keeps only shapes and has no width of its own;
   `contract/src/checks.ts` `text`, whose `max` defaulted to a literal, takes one only where its
   caller names one (`Number.MAX_SAFE_INTEGER` otherwise). A shape's pattern is built
   from its width (`LIMIT_VALUE` from `LIMIT_VALUE_MAX`, `inbound-proof.ts`' `HEADER` from
   `PROOF_HEADER_MAX`), so it holds no literal, its refusal reads the constant, and the
   constant is tied.
3. **A cap with no reason goes, not named** (Fact 15). The event's id, identity, challenge and
   time widths are removed, and the tests send each wider than the old cap and see it taken.
4. **`fallbacks.path`'s 4 and `BODY_KEY`'s 64 go** (Fact 15). The path must equal one the
   API rules list, so both were surplus. First left to the rest's line, since
   `untangle/fallbacks-vendor-limit` edited the lines beside them; that merged (#6116)
   before this PR's review, so they land here (Fact 17). No other site was left for a
   conflict. The same holds for `engines`' 16, a count on a field an owner's record holds
   (review 6122e, after #6120 left an owner `engines`): each engine must be a CLI record that
   runs a key of the record's provider, once (`catalog.ts` `catalogOf`, and the repeat check
   beside it), so the list is never longer than those records, and 8 or 64 changed nothing;
   it goes, and the attacks test sends 17 distinct engines, refused by that rule. `connect`'s
   2 goes too: it is a shape, api_key and oauth or cli alone, each once, which the check
   beside it states whole. `check.strings` takes a count only where its caller names one. A
   sweep of `check.ts` finds no other bare count on a field `ownerRecord` admits.
5. **`ranking.ts`'s 256 waits on its matcher.** A model pattern is matched by a backtracking
   `RegExp` of `.*`s (`sources/src/ranking.ts`), so the width is the only thing bounding its
   cost; it is decided once the match is linear (`untangle/model-pattern-match`). Corrected
   there (`model-pattern-match.md`): the width bounded nothing, an 18-character pattern taking
   29 s, so with the match linear the 256 went.
6. **The module-state rule takes a pattern built from text** (`ci/kit/module-state.ts`). It
   took a literal pattern without `g` or `y` and refused `new RegExp`, so building a pattern
   from its width would have needed an exemption a pattern. A `new RegExp` of a string or
   template, its flags a string without `g` or `y`, is the same object a literal makes; one
   built from another pattern (whose flags it copies) or from flags it cannot read is still
   refused (`module-state.test.ts`).
7. **A copied figure fails by source, not by a changed value.** A test that rebuilt each
   constant's messages at another value needs the checker's constants rebound (a module
   loaded twice, or every width passed in), a refactor for one test; and it holds only the
   messages its cases reach. The source rule holds every refusal's text in the module of the
   constant it copies, whoever writes it next, at the value it has. A module is its scope, not
   a function, so a message built apart from its check is held; a refusal's text only, so a
   query's or a command's figures are not. A refusal is an error's, a `Refusal`'s or a
   `fail`'s argument, an answer's `refused`, `why` or `error` field, or a constant or a
   function's returned text one of those names. 0 and 1, every range's ends, are no figure of a cap,
   nor is a width in hex (an id's shape). Outside it, owed to `untangle/limits-literals-guard`
   (since `limits-literals-guard.md`, to `untangle/limits-guard-bounds`):
   a figure in a converted unit (`4 KiB` for 4,096), a figure in JSON, a constant read only
   in another module (a message built from a width its module never names), and an answer's
   refusal in another field (`{ message: ... }`, an `answer(400, ...)` body's own keys).
8. **A new literal cap is still the reviewer's to find** until the guard reads literal
   positions, whose net (which positions, which numbers ignored) is its own research
   (`untangle/limits-literals-guard`; built, `limits-literals-guard.md`).

## Mutations

The tests failed first, before the build: the attacks test 40 of 164 (its cases built from the
names, which did not exist), the checkers' `text` 1, the owner's admit 2, the doors' inbound 2,
the limits guard on each new constant, and the module-state guard on the six patterns built
from a constant. Then each mutation, run once on the built tree, restored by `sed` after:

| Mutation | Result |
|---|---|
| `TEXT_MAX` widened to 256 | fails: the limits guard, `limits-audit.md:306: sources/src/check.ts TEXT_MAX is 256, so its figure reads 256, not 128` |
| `checks.ts` `text`'s `max = 1024` default back | fails: `checkers.test.ts`, `text` takes a value its pattern alone bounds |
| the doors' capability event id held to 256 again | fails: `doors-live.test.ts`, "takes an event's id and time as wide as its request holds them" |
| the doors' setup challenge held to 1,024 again | fails: `doors-live.test.ts`, "echoes a challenge and takes an install's identity ..." |
| the owner's event time held to `999_999_999_999` again | fails: `admit.test.ts`, "takes an event's id and time as wide as the doors hand them" |
| a token held one under `INBOUND_SECRET_MAX` | fails: `admit.test.ts`, "holds a profile's fields, a token and a secret to their named widths" |
| the secret's least taken one under `INBOUND_SECRET_LEAST` | fails: the same test, a secret of 15 taken |
| `PREFIX_MAX` widened to 600 | fails: the same test, `expected 1608 to be less than or equal to 1024` |
| `credit.refused` taking `STATUSES_MAX + 1` | fails: `sources-attacks.test.ts`, "refuses it with one more refused status" (since #6120, "holds a platform record's one more refused status to its named count") |
| the module-state rule taking a built pattern's `g` flag | fails: `module-state.test.ts`, "sees const built = new RegExp(..., 'gu')" |
| the `apps.ts` Not caps entry taken out | fails: the limits guard, `APP_TEXT_MAX is 1024, in no row of the limits audit and not listed as no cap` |
| `LITERALS` back to `untangle/limits-literals` | fails: the limits guard's own test of the owed exit |
| `authorize_params`' refusal back to "128", and `paths.ts`' to "4096" | fails: the limits guard, `check.ts:128: a text spells 128, TEXT_MAX's figure, which its module reads` and `paths.ts:116: ... 4096, MAX_PATH_BYTES's figure` |
| `spelledFigures` reading no constant through one built from it | fails: the guard's own test, `NAME_MAX` through `NAME` unfound |
| the `routers` refusal naming no width again | fails: `sources-attacks.test.ts`, "refuses it with one more router" (since #6120, "holds a platform record's one more router to its named count") |
| `spelledFigures` holding no constant a refusal throws (`refusal`'s `named` dropped) | fails: the guard's own test, `SAID`'s 128 (line 4) unfound |
| `refusal` taking a constant whose text is another call's argument | fails: the guard's own test, `spawn('mount', ['hidepid=128'])` found (line 20) |
| `FIGURE_IN_TEXT` passing a figure a hyphen follows again | fails: the guard's own test, `a 128-byte name` (line 15) unfound |
| `ringText`'s refusal back to "64 kids" | fails: the limits guard, `envelope.ts:170: a text spells 64, KIDS_MAX's figure, which its module reads` |
| `refusal` taking no function's returned text a refusal names | fails: the guard's own test, `said`'s and `told`'s 128 (lines 21, 22) unfound |
| `refusal` taking no answer's `refused` field | fails: the guard's own test, `refused: 'a name past 128'` (line 24) unfound |
| `engines` held to 16 again | fails: `sources-attacks.test.ts`, "holds its engines by the catalog's rule, not a count": `engines is a list of at most 16 valid strings` |
| `fallbacks.path` held to 4 keys of `BODY_KEY`'s 64 again | fails: `sources.test.ts`, "say where a vendor reads a request's fallback models ...": `fallbacks.path is a list of at most 4 valid strings` |
| the MCP entry's and the door's refusals without `${REASON_MAX}` | fails: `sources.test.ts`, "bound an MCP entry's and a door's fixed text at REASON_MAX code points, each refusal naming the width": `expected 'source record "claude-code": cli.mcp.…' to contain '1 to 512 characters, none a control c…'` |
| `url_pattern`'s refusal without `${PATTERN_MAX}` | fails: `sources.test.ts`, "bound a login's patterns at PATTERN_MAX units, the refusal naming the width" |

## Owed

- [x] ~~`untangle/limits-literals-frozen`: name, as frozen bounds in `contract/src/limits.ts`
  held by `owner/guards/frozen-bounds.test.ts` (`SPELLED`, `SHARED` shrinking), the widths the
  owner's frozen SQL also spells: `contract/src/run-events.ts` (a session id's 256),
  `owner/src/runs.ts` (an error's 256), `owner/src/notices.ts` (64), `owner/src/relay.ts` and
  `owner/src/tickets.ts` (a grant id's 128), `owner/src/files.ts` (a lease holder's 128),
  `owner/src/connections.ts` (a connection's name, 128), and any other `SHARED` then shows;
  each with its row, or removed where no fact forces it.~~ Re-scoped by
  `limits-literals-guard.md` (review 6140): the limits guard reads each source path an
  open line of this branch names as a file it owes, and fails one that holds no literal
  cap, so the place the widths go is named in words, owed anew:
- [x] ~~`untangle/limits-literals-frozen`: name, as frozen bounds in the contract's limits
  module, held by `owner/guards/frozen-bounds.test.ts` (`SPELLED`, `SHARED` shrinking), the
  widths the owner's frozen SQL also spells: `contract/src/run-events.ts` (a session id's
  256), `owner/src/runs.ts` (an error's 256), `owner/src/notices.ts` (64),
  `owner/src/relay.ts` and `owner/src/tickets.ts` (a grant id's 128), `owner/src/files.ts`
  (a lease holder's 128), `owner/src/connections.ts` (a connection's name, 128), and any
  other `SHARED` then shows; each with its row, or removed where no fact forces it.~~ Done in
  part (`limits-literals-frozen.md`): a session id's, a schedule's last error's, a grant id's,
  a connection's name's and an agent id's widths named, each a frozen bound with its row; a
  notice's type's and a lease holder's code caps removed (the object's own names, which only
  their columns bound); an E2B sandbox's id, which `SHARED` then showed, and a model's 256,
  each a width in a file the rest's line named then, owed anew in that log to
  `untangle/limits-literals-rest` (#6163 owes them anew by file on the split lines below).
- [x] ~~`untangle/limits-literals-rest`: name, or remove where no fact forces it, the rest of
  the line: `owner/src/export.ts` (128), `contract/src/binding.ts` and `owner/src/ledger.ts`
  (512, one twin of the other), `contract/src/device.ts` (32),
  `sandbox/runner/core/frames.ts` (128), `owner/src/ledger.ts` (a display name's 80, a dead
  cut), the validators' widths (`contract/src/text.ts`, `owner/src/ledger.ts`,
  `owner/src/grants.ts`, `owner/src/collections.ts`, `owner/src/policy.ts`,
  `owner/src/sessions.ts`, `doors/src/session.ts`, `contract/src/wake-kinds.ts`),
  `contract/src/model-record.ts` (`MODEL_ID`'s and `NAME`'s 200, copies of `NAME_UNITS`, and
  the attacks test's `PATTERN = 200` with them), every literal count or width
  `sources/src/check.ts` still spells (each on a platform record, as `limits-guard.md`'s
  `untangle/limits-literals` line says; for example `cli.secret_paths`' count, an
  `argv(..., max)`, `CLIENT_ID`'s width and a `{home}` path's), a route token's width
  (`doors/src/inbound.ts` `TOKEN`, against what `randomToken` mints), and the names row of
  `limits-audit.md` tying each. Done when the guard `untangle/limits-literals-guard` builds
  finds no unnamed literal cap in `sources/src/check.ts` nor in the files above, so this lands
  after that branch; no list or pattern here defines what is left.~~ Re-scoped by
  `limits-literals-guard.md`: the guard is built, so
  what is left is the guard's findings in the files the next line names, owed anew.
- [x] ~~`untangle/limits-literals-rest`: name, or remove where no fact forces it, every literal
  cap the limits guard's net (`limits-literals-guard.md`) finds in these files: a cap with its
  row, as a constant the guard ties; a shape (a digest's prefix, a date's parts, an address's
  octets, a list's arity) as a constant the audit's Not caps lists under its kind, or written
  with no figure. Among them, the caps first owed here: `owner/src/export.ts` (128),
  `contract/src/binding.ts` and `owner/src/ledger.ts` (512, one twin of the other),
  `contract/src/device.ts` (32), `sandbox/runner/core/frames.ts` (128), `owner/src/ledger.ts`
  (a display name's 80, a dead cut), the validators' widths (`contract/src/text.ts`,
  `owner/src/grants.ts`, `owner/src/collections.ts`, `owner/src/policy.ts`,
  `owner/src/sessions.ts`, `doors/src/session.ts`, `contract/src/wake-kinds.ts`),
  `contract/src/model-record.ts` (`MODEL_ID`'s and `NAME`'s 200, copies of `NAME_UNITS`, and
  the attacks test's `PATTERN = 200` with them), every literal count or width
  `sources/src/check.ts` still spells (each on a platform record, as `limits-guard.md`'s
  `untangle/limits-literals` line says: `cli.secret_paths`' count, `argv`'s and
  `check.strings`' counts, `CLIENT_ID`'s width, a `{home}` path's), a route token's width
  (`doors/src/inbound.ts` `TOKEN`, against what `randomToken` mints). The two caps of the
  owner's files module the net cannot see are owed in `limits-literals-guard.md` (decision
  4), not here, where the guard would clear them with the file. The rest the net
  finds, on main 41cc0dc6e 281 in 72 files: `contract/src/acts.ts`,
  `contract/src/agent-definition.ts`, `contract/src/api-rules.ts`, `contract/src/apps.ts`,
  `contract/src/canary.ts`, `contract/src/control.ts`, `contract/src/doors.ts`,
  `contract/src/egress-scope.ts`, `contract/src/egress.ts`, `contract/src/envelope.ts`,
  `contract/src/gateway.ts`, `contract/src/ids.ts`, `contract/src/import-message.ts`,
  `contract/src/inbound-proof.ts`, `contract/src/operator-message.ts`,
  `contract/src/policy-document.ts`, `contract/src/routing-mac.ts`, `contract/src/signin.ts`,
  `contract/src/sync-ignore.ts`, `contract/src/wake-records.ts`, `doors/src/api.ts`,
  `doors/src/binder.ts`, `doors/src/connect.ts`, `doors/src/e2b-hooks.ts`,
  `doors/src/egress.ts`, `doors/src/file-bytes.ts`, `doors/src/import/index.ts`,
  `doors/src/inbound.ts`, `doors/src/oidc.ts`, `doors/src/pages.ts`, `gateway/src/forward.ts`,
  `gateway/src/meter.ts`, `gateway/src/oauth.ts`, `owner/src/actions.ts`,
  `owner/src/archive.ts`, `owner/src/backup.ts`, `owner/src/connections.ts`,
  `owner/src/cron.ts`, `owner/src/erase.ts`, `owner/src/file-search.ts`, `owner/src/files.ts`,
  `owner/src/money.ts`, `owner/src/ordered.ts`, `owner/src/pages.ts`, `owner/src/runs.ts`,
  `owner/src/sandbox-time.ts`, `owner/src/sandbox.ts`, `owner/src/wakes.ts`,
  `sandbox/runner/core/decide.ts`, `sandbox/runner/core/guards.ts`,
  `sandbox/runner/core/pid-lock.ts`,
  `sandbox/runner/core/install.ts`, `sandbox/runner/core/sync.ts`,
  `sandbox/runner/egress-probe.ts`, `sandbox/runner/runner.ts`, `sandbox/src/control.ts`,
  `sandbox/src/e2b.ts`, `sources/src/signin.ts`. Done when the guard's "finds no literal cap
  in Worker and runner source" passes with this line ticked and its branch out of `LITERALS`
  (`ci/guards/limits.test.ts`); the guard, not this list, says what is left.~~ Done in
  part by `untangle/claude-cap-continuation` (review 6145): the runner's frames file's 128 is
  `MATCH_TEXT_MAX`, listed under the audit's Not caps; the rest owed anew.
- [x] ~~`untangle/limits-literals-rest`: name, or remove where no fact forces it, every literal
  cap the limits guard's net (`limits-literals-guard.md`) finds in these files: a cap with its
  row, as a constant the guard ties; a shape (a digest's prefix, a date's parts, an address's
  octets, a list's arity) as a constant the audit's Not caps lists under its kind, or written
  with no figure. Among them, the caps first owed here: `owner/src/export.ts` (128),
  `contract/src/binding.ts` and `owner/src/ledger.ts` (512, one twin of the other),
  `contract/src/device.ts` (32), `owner/src/ledger.ts`
  (a display name's 80, a dead cut), the validators' widths (`contract/src/text.ts`,
  `owner/src/grants.ts`, `owner/src/collections.ts`, `owner/src/policy.ts`,
  `owner/src/sessions.ts`, `doors/src/session.ts`, `contract/src/wake-kinds.ts`),
  `contract/src/model-record.ts` (`MODEL_ID`'s and `NAME`'s 200, copies of `NAME_UNITS`, and
  the attacks test's `PATTERN = 200` with them), every literal count or width
  `sources/src/check.ts` still spells (each on a platform record, as `limits-guard.md`'s
  `untangle/limits-literals` line says: `cli.secret_paths`' count, `argv`'s and
  `check.strings`' counts, `CLIENT_ID`'s width, a `{home}` path's), a route token's width
  (`doors/src/inbound.ts` `TOKEN`, against what `randomToken` mints). The two caps of the
  owner's files module the net cannot see are owed in `limits-literals-guard.md` (decision
  4), not here, where the guard would clear them with the file. The rest the net
  finds, on main 41cc0dc6e 281 in 72 files: `contract/src/acts.ts`,
  `contract/src/agent-definition.ts`, `contract/src/api-rules.ts`, `contract/src/apps.ts`,
  `contract/src/canary.ts`, `contract/src/control.ts`, `contract/src/doors.ts`,
  `contract/src/egress-scope.ts`, `contract/src/egress.ts`, `contract/src/envelope.ts`,
  `contract/src/gateway.ts`, `contract/src/ids.ts`, `contract/src/import-message.ts`,
  `contract/src/inbound-proof.ts`, `contract/src/operator-message.ts`,
  `contract/src/policy-document.ts`, `contract/src/routing-mac.ts`, `contract/src/signin.ts`,
  `contract/src/sync-ignore.ts`, `contract/src/wake-records.ts`, `doors/src/api.ts`,
  `doors/src/binder.ts`, `doors/src/connect.ts`, `doors/src/e2b-hooks.ts`,
  `doors/src/egress.ts`, `doors/src/file-bytes.ts`, `doors/src/import/index.ts`,
  `doors/src/inbound.ts`, `doors/src/oidc.ts`, `doors/src/pages.ts`, `gateway/src/forward.ts`,
  `gateway/src/meter.ts`, `gateway/src/oauth.ts`, `owner/src/actions.ts`,
  `owner/src/archive.ts`, `owner/src/backup.ts`, `owner/src/connections.ts`,
  `owner/src/cron.ts`, `owner/src/erase.ts`, `owner/src/file-search.ts`, `owner/src/files.ts`,
  `owner/src/money.ts`, `owner/src/ordered.ts`, `owner/src/pages.ts`, `owner/src/runs.ts`,
  `owner/src/sandbox-time.ts`, `owner/src/sandbox.ts`, `owner/src/wakes.ts`,
  `sandbox/runner/core/decide.ts`, `sandbox/runner/core/guards.ts`,
  `sandbox/runner/core/pid-lock.ts`,
  `sandbox/runner/core/install.ts`, `sandbox/runner/core/sync.ts`,
  `sandbox/runner/egress-probe.ts`, `sandbox/runner/runner.ts`, `sandbox/src/control.ts`,
  `sandbox/src/e2b.ts`, `sources/src/signin.ts`. Done when the guard's "finds no literal cap
  in Worker and runner source" passes with this line ticked and its branch out of `LITERALS`
  (`ci/guards/limits.test.ts`); the guard, not this list, says what is left.~~ Done in part
  (`limits-literals-rest.md`, slice 1): every finding in the contract's source but four
  findings, in three files, named or removed, each with its row or its Not caps kind; those
  four, the gateway's and the sources' owed anew with the rest:
- [x] ~~`untangle/limits-literals-rest`: name, or remove where no fact forces it, every literal
  cap the limits guard's net (`limits-literals-guard.md`) finds in these files: a cap with its
  row, as a constant the guard ties; a shape (a digest's prefix, a date's parts, an address's
  octets, a list's arity) as a constant the audit's Not caps lists under its kind, or written
  with no figure. All left, 210 in 49 files at slice 1's 6a630f8e7, the contract's four in
  three among them (the next slice the gateway's and the sources'):
  `contract/src/acts.ts` (`TOOL_MATCHER`'s 64 and 128, a server's and a tool's name: the MCP
  specification's tool names and each engine's bound on a server's, read first),
  `contract/src/binding.ts` (an MCP client's `ref`, 512, a twin of `owner/src/ledger.ts`'
  `source_ref`: one name, with what bounds the OAuth provider's client ids),
  `contract/src/gateway.ts` (`MODEL_NAME`'s 256, a model's width the owner's frozen SQL spells:
  a frozen bound, as `limits-literals-frozen.md`'s owed line says), `doors/src/api.ts`,
  `doors/src/binder.ts`, `doors/src/connect.ts`, `doors/src/e2b-hooks.ts` (an E2B sandbox's id's
  128, a frozen bound too, which also bounds an event's and an execution's id, as its copy in
  `owner/src/sandbox-time.ts` does), `doors/src/egress.ts`, `doors/src/file-bytes.ts`,
  `doors/src/import/index.ts`, `doors/src/inbound.ts` (an app's id, a twin of the contract's
  `INBOUND_APP_CHARS`, and a route token's width, `TOKEN`, against what `randomToken` mints),
  `doors/src/oidc.ts`, `doors/src/pages.ts`, `doors/src/session.ts`, `gateway/src/forward.ts`,
  `gateway/src/meter.ts`, `gateway/src/oauth.ts`, `owner/src/actions.ts`,
  `owner/src/archive.ts`, `owner/src/backup.ts`, `owner/src/collections.ts`,
  `owner/src/connections.ts`, `owner/src/cron.ts`, `owner/src/erase.ts`, `owner/src/export.ts`
  (128), `owner/src/file-search.ts`, `owner/src/files.ts`, `owner/src/grants.ts`,
  `owner/src/ledger.ts` (the `source_ref` twin above, and a display name's 80, a dead cut),
  `owner/src/money.ts`, `owner/src/ordered.ts`, `owner/src/pages.ts`, `owner/src/policy.ts`,
  `owner/src/runs.ts`, `owner/src/sandbox-time.ts`, `owner/src/sandbox.ts`,
  `owner/src/sessions.ts`, `owner/src/wakes.ts`, `sandbox/runner/core/decide.ts`,
  `sandbox/runner/core/guards.ts`, `sandbox/runner/core/install.ts`,
  `sandbox/runner/core/pid-lock.ts`, `sandbox/runner/core/sync.ts`,
  `sandbox/runner/egress-probe.ts`, `sandbox/runner/runner.ts`, `sandbox/src/control.ts`,
  `sandbox/src/e2b.ts`, `sources/src/check.ts` (every literal count or width it still spells,
  each on a platform record: `cli.secret_paths`' count, `argv`'s and `check.strings`' counts,
  `CLIENT_ID`'s width, a `{home}` path's), `sources/src/signin.ts`. The validators' widths among
  them (`owner/src/grants.ts`, `owner/src/collections.ts`, `owner/src/policy.ts`,
  `owner/src/sessions.ts`, `doors/src/session.ts`) take the contract's names where one holds the
  same thing (`NAME_CHARS`, `PRINCIPAL_CHARS`, `AGENT_ID_CHARS`). Done when the guard's "finds
  no literal cap in Worker and runner source" passes with this line ticked and its branch out of
  `LITERALS` (`ci/guards/limits.test.ts`); the guard, not this list, says what is left. The two
  caps of the owner's files module the net cannot see are owed in `limits-literals-guard.md`
  (decision 4), not here, where the guard would clear them with the file.~~ Split by
  workspace into the four lines below, each its own branch of the guard's `LITERALS`, so
  each slice lands apart:
- [x] ~~`untangle/limits-literals-rest`: name, or remove where no fact forces it, every literal cap
  the limits guard's net finds in these files, as follows: a cap with its row, as a constant the
  guard ties; a shape (a digest's prefix, a date's parts, an address's octets, a list's arity) as a
  constant the audit's Not caps lists under its kind, or written with no figure. A twin in another
  slice's file is named there without a code span, so each file is owed on one line:
  `contract/src/acts.ts` (`TOOL_MATCHER`'s 64 and 128, a server's and a tool's name: the MCP
  specification's tool names and each engine's bound on a server's, read first),
  `contract/src/binding.ts` (an MCP client's `ref`, 512, a twin of the owner's ledger's
  `source_ref`: one name, with what bounds the OAuth provider's client ids),
  `contract/src/gateway.ts` (`MODEL_NAME`'s 256, the width of `runs.model`,
  `model_reservations.model`, `egress_reservations.served` and `connection_records.model`: a frozen
  bound in the contract's limits module held by the frozen-bounds guard (`SPELLED`, out of
  `SHARED`), or its cap removed where no fact forces it), `gateway/src/forward.ts`,
  `gateway/src/meter.ts`, `gateway/src/oauth.ts`, `sources/src/check.ts` (every literal count or
  width it still spells, each on a platform record: `cli.secret_paths`' count, `argv`'s and
  `check.strings`' counts, `CLIENT_ID`'s width, a `{home}` path's), `sources/src/signin.ts`. Done
  when the guard's "finds no literal cap in Worker and runner source" passes with this line ticked
  and its branch out of `LITERALS` (`ci/guards/limits.test.ts`); the guard, not this list, says what
  is left.~~ Done in #6171 (`limits-literals-rest-2.md`).
- [x] `untangle/limits-literals-doors`: name, or remove where no fact forces it, every literal cap
  the limits guard's net finds in these files, as follows: a cap with its row, as a constant the
  guard ties; a shape (a digest's prefix, a date's parts, an address's octets, a list's arity) as a
  constant the audit's Not caps lists under its kind, or written with no figure. A twin in another
  slice's file is named there without a code span, so each file is owed on one line:
  `doors/src/api.ts`, `doors/src/binder.ts`, `doors/src/connect.ts`, `doors/src/e2b-hooks.ts` (`ID`,
  an E2B sandbox's id's 128, `sandbox_live.sandbox_id`, which also bounds an event's and an
  execution's id: a frozen bound in the contract's limits module held by the frozen-bounds guard
  (`SPELLED`, out of `SHARED`), or its cap removed where no fact forces it; the owner's sandbox-time
  copy takes the same name), `doors/src/egress.ts`, `doors/src/file-bytes.ts`,
  `doors/src/import/index.ts`, `doors/src/inbound.ts` (an app's id, a twin of the contract's
  `INBOUND_APP_CHARS`, and a route token's width, `TOKEN`, against what `randomToken` mints),
  `doors/src/oidc.ts`, `doors/src/pages.ts`, `doors/src/session.ts` (a validator's width: the
  contract's name where one holds the same thing, `NAME_CHARS`, `PRINCIPAL_CHARS`,
  `AGENT_ID_CHARS`). Done when the guard's "finds no literal cap in Worker and runner source" passes
  with this line ticked and its branch out of `LITERALS` (`ci/guards/limits.test.ts`); the guard,
  not this list, says what is left.
  Done in #6166 (`limits-literals-doors.md`): the doors' 27 findings named or removed, none
  left; an E2B sandbox's id is the frozen `SANDBOX_ID_CHARS`, an event's and an execution's id
  hold no width; the branch is out of `LITERALS`. The owner's copy is on the owner's line.
- [x] ~~`untangle/limits-literals-owner`: name, or remove where no fact forces it, every literal cap
  the limits guard's net finds in these files, as follows: a cap with its row, as a constant the
  guard ties; a shape (a digest's prefix, a date's parts, an address's octets, a list's arity) as a
  constant the audit's Not caps lists under its kind, or written with no figure. A twin in another
  slice's file is named there without a code span, so each file is owed on one line:
  `owner/src/actions.ts`, `owner/src/archive.ts`, `owner/src/backup.ts`, `owner/src/collections.ts`,
  `owner/src/connections.ts`, `owner/src/cron.ts`, `owner/src/erase.ts`, `owner/src/export.ts`
  (128), `owner/src/file-search.ts`, `owner/src/files.ts`, `owner/src/grants.ts`,
  `owner/src/ledger.ts` (a twin of the contract's binding `ref`, and a display name's 80, a dead
  cut), `owner/src/money.ts`, `owner/src/ordered.ts`, `owner/src/pages.ts`, `owner/src/policy.ts`,
  `owner/src/runs.ts`, `owner/src/sandbox-time.ts` (`billedEvent`'s copy of the E2B id's 128, which
  also bound an event's and an execution's id, kept by no column: it takes the frozen bound the
  doors' slice makes for `ID`), `owner/src/sandbox.ts`, `owner/src/sessions.ts`,
  `owner/src/wakes.ts`. The validators' widths among them (`owner/src/grants.ts`,
  `owner/src/collections.ts`, `owner/src/policy.ts`, `owner/src/sessions.ts`) take the contract's
  names where one holds the same thing (`NAME_CHARS`, `PRINCIPAL_CHARS`, `AGENT_ID_CHARS`). The two
  caps of the owner's files module the net cannot see are owed in `limits-literals-guard.md`
  (decision 4), not here. Done when the guard's "finds no literal cap in Worker and runner source"
  passes with this line ticked and its branch out of `LITERALS` (`ci/guards/limits.test.ts`); the
  guard, not this list, says what is left.~~ Done in part in #6173
  (`limits-literals-owner.md`): every cap the net finds in these files named or removed
  but `billedEvent`'s sandbox id, owed below.
- [x] ~~`untangle/limits-literals-owner`: the one literal cap left of the line above,
  `owner/src/sandbox-time.ts` (`billedEvent`'s E2B sandbox id's 128, the one id a frozen
  column holds), read as the frozen bound the doors' slice (#6166) names for `ID` once that
  lands. Done when the guard's "finds no literal cap in Worker and runner source" passes with
  this line ticked and its branch out of `LITERALS` (`ci/guards/limits.test.ts`).~~ Done in
  #6173 (`limits-literals-owner.md`): `billedEvent` holds a sandbox's id to
  `SANDBOX_ID_CHARS` and an event's and an execution's id to no width, as #6166's doors do;
  #6166's re-owed line for the twenty-one files is closed below, the other twenty holding no
  cap; the branch is out of `LITERALS`, which is empty.
- [x] ~~`untangle/limits-literals-owner`: name, or remove where no fact forces it, every literal cap
  the limits guard's net finds in these files, as follows: a cap with its row, as a constant the
  guard ties; a shape (a digest's prefix, a date's parts, an address's octets, a list's arity) as a
  constant the audit's Not caps lists under its kind, or written with no figure. A twin in another
  slice's file is named there without a code span, so each file is owed on one line:
  `owner/src/actions.ts`, `owner/src/archive.ts`, `owner/src/backup.ts`, `owner/src/collections.ts`,
  `owner/src/connections.ts`, `owner/src/cron.ts`, `owner/src/erase.ts`, `owner/src/export.ts`
  (128), `owner/src/file-search.ts`, `owner/src/files.ts`, `owner/src/grants.ts`,
  `owner/src/ledger.ts` (a twin of the contract's binding `ref`, and a display name's 80, a dead
  cut), `owner/src/money.ts`, `owner/src/ordered.ts`, `owner/src/pages.ts`, `owner/src/policy.ts`,
  `owner/src/runs.ts`, `owner/src/sandbox-time.ts` (`billedEvent`'s copy of the E2B ids' 128: an
  E2B sandbox's id reads `SANDBOX_ID_CHARS`, and an event's and an execution's id, kept by no
  column, lose the width, as the doors' `ID` did), `owner/src/sandbox.ts`, `owner/src/sessions.ts`,
  `owner/src/wakes.ts`. The validators' widths among them (`owner/src/grants.ts`,
  `owner/src/collections.ts`, `owner/src/policy.ts`, `owner/src/sessions.ts`) take the contract's
  names where one holds the same thing (`NAME_CHARS`, `PRINCIPAL_CHARS`, `AGENT_ID_CHARS`). The two
  caps of the owner's files module the net cannot see are owed in `limits-literals-guard.md`
  (decision 4), not here. Done when the guard's "finds no literal cap in Worker and runner source"
  passes with this line ticked and its branch out of `LITERALS` (`ci/guards/limits.test.ts`); the
  guard, not this list, says what is left.~~ Done in #6173
  (`limits-literals-owner.md`), at its merge of #6166: every cap of these files named or
  removed, as the two owner lines above say, so none of the twenty-one holds one.
- [x] ~~`untangle/limits-literals-sandbox`: name, or remove where no fact forces it, every literal
  cap the limits guard's net finds in these files, as follows: a cap with its row, as a constant the
  guard ties; a shape (a digest's prefix, a date's parts, an address's octets, a list's arity) as a
  constant the audit's Not caps lists under its kind, or written with no figure. A twin in another
  slice's file is named there without a code span, so each file is owed on one line:
  `sandbox/runner/core/decide.ts`, `sandbox/runner/core/guards.ts`,
  `sandbox/runner/core/install.ts`, `sandbox/runner/core/pid-lock.ts`,
  `sandbox/runner/core/sync.ts`, `sandbox/runner/egress-probe.ts`, `sandbox/runner/runner.ts`,
  `sandbox/src/control.ts`, `sandbox/src/e2b.ts`. Done when the guard's "finds no literal cap in
  Worker and runner source" passes with this line ticked and its branch out of `LITERALS`
  (`ci/guards/limits.test.ts`); the guard, not this list, says what is left.~~
  Done (`limits-literals-sandbox.md`, #6169): the 21 findings named or removed, none left;
  a chunk read's most is the files plane's `GET_READS`, `BATCH_CHUNKS` removed as its copy;
  the branch is out of `LITERALS`. Owed anew there: `untangle/limits-guard-step`, and the
  image's build and pin (`land/template-pin-limits-literals-sandbox`).
- [x] ~~`untangle/model-pattern-match`: a model pattern matched in linear time, no backtracking
  `RegExp` of `.*`s (`sources/src/ranking.ts`), then its 256 removed or given its reason.~~
  Done (`model-pattern-match.md`): `matcher` takes each part between `*`s at its first place
  after the one before, reading the id once; the 256 is removed, a pattern's width its file's
  (`ADMITTED_FILE_BYTES`), and the branch is out of the guard's `LITERALS`.
- [x] ~~`untangle/limits-literals-guard`: research first (Fact 14) on the limits guard reading
  the literal positions (a call, a comparison, a default, a quantifier: its net and the numbers
  it ignores), then the guard failing an unnamed literal cap in any file, so a new one is no
  longer the reviewer's to find; and `spelledFigures`' bounds (decision 7): a figure in a
  converted unit (`4 KiB`), a figure in JSON, a constant read only in another module, and an
  answer's refusal in a field other than `refused`, `why` or `error`. It lands before
  `untangle/limits-literals-rest`, whose done is this guard finding no unnamed literal cap in
  `sources/src/check.ts` and the files that line names.~~ Done in part
  (`limits-literals-guard.md`): the research and the net, which fails a literal cap in any
  file no open line of its `LITERALS` owes; `spelledFigures`' bounds and the net's own are
  owed anew to `untangle/limits-guard-bounds` there.
