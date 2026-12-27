# limits-literals-rest-2 as built (2026-12-20)

Slice 2 of `untangle/limits-literals-rest` (`limits-literals.md`, the line #6163 split by
workspace): the literal caps the limits guard's net (`ci/guards/limits.test.ts`
`literalCaps`) finds in the contract's three files it names, the gateway's three and the
sources' two. On main 4fc1107c6 the net finds 99 there: `contract/src/acts.ts` 2,
`contract/src/binding.ts` 1, `contract/src/gateway.ts` 1, `gateway/src/forward.ts` 1,
`gateway/src/meter.ts` 1, `gateway/src/oauth.ts` 3, `sources/src/check.ts` 86 and
`sources/src/signin.ts` 4. Slice 1 is `limits-literals-rest.md` (#6153).

## Research (Fact 14), before the build

Each claim about our code read at main 4fc1107c6; each outside fact cited under Sources.

### The contract's three

- **`acts.ts` `TOOL_MATCHER`, a server's 64 and a tool's 128.** A matcher is a glob an
  owner writes in a policy rule (`policy-document.ts`) or an agent's own hook
  (`agent-definition.ts` `hookMatch`), and `serverName` holds an agent's `mcp.json` server
  names to it. What the widths would mirror:
  - the MCP specification (2025-11-25, "Tool Names") says a tool's name SHOULD be 1 to 128
    characters; it says nothing of a server's name;
  - no engine bounds a server's name alone: each joins it into the tool name it hands its
    model (`mcp__<server>__<tool>` for Claude Code), and the model API bounds that whole
    name (the Anthropic API's 64 characters, reported in Claude Code's issues as
    `tools.N.custom.name: String should have at most 64 characters`), so a 64-character
    server name already fails there with any tool, and a short one passes;
  - a pattern can match a shorter name because each `*` can match an empty string. The
    tier's storage bounds the file holding the pattern (`POLICY` or the agent's `hooks.json`);
  - before #6176, the widths did not bound a match's cost. `toolPatterns` turned each `*`
    into `.*` and the engine and dispatcher (`sandbox/runner/core/hooks.ts`) matched with a
    backtracking `RegExp`. In Node 22, `mcp__` and `*a` repeated 6 times, then `b__.*`,
    against a 60-character name took 636 ms, and 8 times (16 characters, far inside the 64)
    36 s. #6176 replaced that matcher.
  So no fact forces either width (Fact 15): both go. `agent-definition.test.ts`'s "a name past
  64 characters" refused is that test's copy of the width, and becomes a name of any width
  taken.
- **`binding.ts` an MCP client's `ref`, 512.** It is `token.clientId` from the OAuth provider
  (`doors/src/binder.ts`), `@cloudflare/workers-oauth-provider` 1.2.4 (`doors/package.json`),
  with client id metadata documents on (`doors/src/oauth.ts`): a registered client's id is
  `generateRandomString(16)`, a CIMD client's its document's https URL, which the provider
  checks for whitespace and controls only (`isClientIdMetadataDocumentUrl`; its 5 KiB,
  `CIMD_MAX_SIZE_BYTES`, is the document's, not the URL's). The ref is kept on the owner's
  registry rows (`outside_agents.source_ref`, `agent_cards.source_ref`, columns of no width),
  so its width is a share of the owner's database: a technical ceiling, room for a CIMD URL
  (Claude's is 51 characters). One name, `limits.ts` `CLIENT_REF_CHARS`; the owner's
  ledger spells the same 512 for `source_ref` (`printable(ref, 512, ...)`), a file of the
  owner's slice, which reads the name there. The owner-bound guard counts each of those
  rows' ref at 64 bytes, not 512: owed below.
- **`gateway.ts` `MODEL_NAME`'s 256.** A model id or a tier option a call names and a
  reservation keeps. The owner's frozen SQL spells it at seven places: `runs.model` (made four
  times, migrations 1, 36, 38 and 40), `model_reservations.model`,
  `egress_reservations.served` and `connection_records.model`, which the frozen-bounds guard
  counts in `SHARED`'s 256 (ten, the other three an origin's). A frozen bound, as
  `limits-literals.md`'s line says: `limits.ts` `MODEL_NAME_CHARS` in the frozen section,
  `SPELLED` at those seven places, `SHARED`'s 256 down to 3.

### The gateway's three

- **`forward.ts`, a metered call's `content-length` of 1 to 15 digits.** The value is then
  held to `EGRESS_BODY_MAX`, so the digits' width is a copy: a longer run of digits is a
  number past it (refused the same) or one written with leading zeros, which RFC 9110 §8.6
  allows (`1*DIGIT`). It goes; the shape is digits. Its twin, the doors' sandbox egress
  `LENGTH` (doors/src/egress.ts, `{1,15}` too, past `EGRESS_BODY_MAX` refused 413), is the
  doors' slice's: #6166 (`untangle/limits-literals-doors`), which lands after this PR,
  writes it as digits alone.
- **`meter.ts`, `segments.length > 2`.** The path split at the model's mark: the mark at most
  once, a list's arity, written as the marks' count.
- **`oauth.ts` `CODE`'s 2,048.** An authorization code is the provider's, of no size RFC 6749
  fixes (§4.1.2: the server "SHOULD document the size of any value it issues"; Appendix A.11,
  `1*VSCHAR`). It reaches the gateway from the doors' callback, a URL the doors already bound,
  and is sent once to the source's token endpoint. No fact forces 2,048: it goes. Its twin is
  the doors' connect `CODE` (doors/src/connect.ts, 2,048 too, read at the callback and at
  `connections/oauth/finish`), which refuses first, so the gateway's going is safe but takes
  no wider code from a user until the doors' goes too. That file is owed on
  `limits-literals.md`'s `untangle/limits-literals-doors` line (after #6163's split): the
  doors keep their width until the gateway's is gone, and #6166, which lands after this PR,
  drops the doors' copy.
- **`oauth.ts` `VERIFIER`'s 43 to 128.** RFC 7636 §4.1: a code verifier is 43 to 128
  unreserved characters. The owner's lane mints it (`connections.ts`, 32 random bytes, 43
  characters), so no user is refused: protocol, `VERIFIER_LEAST` and `VERIFIER_MOST`.

### The sources' two

- **`check.ts`, 86 findings, every one on a field only the platform's records carry.** An
  owner's record is a declared endpoint (`catalog.ts` `ownerRecord`): no `oauth`, no `cli`, no
  `PLATFORM_ONLY` or `VENDOR_KEYS` field. What it may hold is checked by `TEXT_MAX`,
  `MODEL_PATTERNS_MAX`, `URL_MAX` and the gateway's own check, none of them a finding. So each
  finding is the audit's operator kind (bounds on the platform's own records), or a shape:
  - copies, each one name now: the `oauth.client_id` width is the gateway's own
    `CLIENT_ID_MAX` (`egress-scope.ts`), which `sealedSource` checks the same field against; a
    host is `limits.ts` `HOST_MAX` and its labels `DNS_LABEL_MAX` (RFC 1035 §2.3.4); a CLI's
    `--model` id is a model's id, `model-record.ts` `NAME_UNITS` (it was 128, a model's
    widest elsewhere 200); `markers.dirs`' `{home}/` and 500 is a home path, which
    `homePath` holds to its width the line after;
  - shapes, written with no figure: `.` or `..` (`\.\.?`, four patterns), a flag's one or two
    dashes (`--?`), a top-level domain's two letters or more (`[a-z][a-z]+`), a choice
    list's two values or more (`> 1`), `cli.credential`'s two kinds (each once, the check
    beside it, so its count was a copy), a folder's grant's two arguments (a flag then the
    folder, or the two in one: main's shape check beside it read only the first two, so
    `["--add-dir", "{folder}", "--yolo"]` passed it and the count alone refused it; the
    length moves into the shape check, `each.length !== 2`, found in the build, Untangle
    check);
  - protocol: an HTTP error status, 400 to 599 (RFC 9110 §15: 4xx client errors, 5xx server
    errors), `HTTP_ERROR_LEAST`, `HTTP_ERROR_MOST`;
  - the rest, operator: a width or count on a CLI's, an OAuth client's or a login page's
    field, room for what the platform's own records write, no owner refused. One frozen
    record, `RECORD_BOUNDS`, names them, each by the field it bounds, so a record carries no
    figure of its own and the audit lists them in one line. Each `{home}` path, the brief's
    example, is 512 characters (`RECORD_BOUNDS.homePath`); Linux's `PATH_MAX` is 4,096 and a
    name 255 (`NAME_MAX`), so neither is a fact these follow: room, not a ceiling.
- **`signin.ts` `UNRESERVED`'s 128.** A free parameter's value in a vendor's sign-in URL (a
  state, a PKCE challenge, a user code), which the URL's own width already bounds
  (`SIGNIN_URL_MAX`, 8,000, RFC 9110 §4.1). A vendor minting a longer state (a signed one)
  would be refused for no reason: it goes.
- **`signin.ts` `JWT`'s `{8,}` three times.** The least a part must be to read as a JSON Web
  Token's: a heuristic's threshold, so a short dotted word is never taken for a credential:
  tuning, `JWT_PART_LEAST`.

## Decisions

### 1. Removed: no fact forces them (Fact 15)

Each with a test that failed first and passes after (Mutations):

- `TOOL_MATCHER`'s server and tool widths (`acts.ts`): a server's name of any width, and a
  rule's tool matcher of any width, are taken. The owner stores these rules in
  `owner_policy.document`. On every read, `Policy.read` validates the saved JSON again.
  The previous validator rejects a server over 64 characters or a tool over 128, making
  the entire policy unreadable after rollback. The Owner entry in `platform.json`'s
  `forward.changes` keeps that version from serving newly written policies.
- a metered call's `content-length` digits (`forward.ts`): the declared length alone bounds it.
- an authorization code's width (`oauth.ts`): the gateway exchanges a code of any width. End
  to end, from the provider to the gateway, that holds once the doors' twin (connect.ts's
  `CODE`, the doors' line) goes too: #6166 lands after this PR and drops it.
- a sign-in URL's free value's width (`signin.ts`): any width the URL's holds.
- `markers.dirs`' 500 (`check.ts`): `homePath`'s width alone.

- `cli.credential`'s count of 2 (`check.ts`): three kinds hold one twice, refused still, by
  the each-once check beside it, which already held it; `sources.test.ts` "take a login's
  model as wide as a model's id, and each credential once" pins that check's reason.
- `cli.folders.argv_each`'s count of 2 (`check.ts`): not held elsewhere on main, whose
  shape check read only the first two arguments; the length moves into the shape check
  (`each.length !== 2`), so a flag more riding a grant is refused still, and
  `sources.test.ts` "refuse a flag more riding each folder's grant…" pins its reason.

### 2. Caps with a row

- `limits.ts` `CLIENT_REF_CHARS` (512), an MCP client's ref, its row a technical ceiling:
  the registry's rows keep it.
- `limits.ts` `MODEL_NAME_CHARS` (256), frozen: `MODEL_NAME` is built from it, the
  frozen-bounds guard holds it at its seven places, and its row is a technical ceiling of the
  owner's database.

### 3. Not caps

- **operator**: `check.ts` `RECORD_BOUNDS`.
- **protocol**: `check.ts` `HTTP_ERROR_LEAST`, `HTTP_ERROR_MOST`; `oauth.ts`
  `VERIFIER_LEAST`, `VERIFIER_MOST`.
- **tuning**: `signin.ts` `JWT_PART_LEAST`.

`egress-scope.ts` exports `CLIENT_ID_MAX` (already on the egress scope's row) for the sources'
check to read.

## Untangle check

- **Hidden links, fixed.** Four copies of a value now read the one name: the sources'
  `oauth.client_id` width (`CLIENT_ID_MAX`, which `egress-scope.ts` now exports), a host's
  and its labels' widths (`HOST_MAX`, `DNS_LABEL_MAX`), a CLI login's model id (`NAME_UNITS`,
  128 before, so a model's id 129 to 200 wide was refused there alone) and `markers.dirs`'
  width (`homePath`'s). In the build, `check.ts` read `RECORD_BOUNDS` through a one-letter
  alias, which the limits guard's spelling check does not follow: with the alias gone, it
  found five refusals spelling 2 ("ADR-033 decision 2") where the folder grant's count read
  2, and that count went (Decisions 1).
- **Surplus, removed.** The widths and counts in Decisions 1, each a copy of a bound already
  held, or a bound no fact forces.
- **Special cases.** None found or added.
- **The diff adds none of the four kinds.** Its new names are `limits.ts`' two constants, each
  read where its figure was; `RECORD_BOUNDS` and the protocol and tuning constants, each
  read where its figure was; and four pattern parts (`HOST_LABEL`, `DOTTED_KEY`,
  `RESUME_UNIT`, `SHARED_SEGMENT`) that keep each pattern one template, which the
  module-state guard reads as immutable (a `+` of two templates it does not). No shim,
  alias, test-only hook, optional binding or one-caller parameter.

## Mutations

Each behaviour change or name undone alone, the file restored from its text after; each run
the test named failed. M1 to M4 and M8 to M13 on the tree of 0a2c2a681, M5 to M7 and M14 on
the tree of 94dc56768.

| # | Mutation | Failed |
|---|---|---|
| M1 | `TOOL_MATCHER`'s widths back (`{1,64}`, `{1,128}`) | `agent-definition.test.ts`: "takes a server's name of any width", "reads hooks by event…"; `owner/test/policy.test.ts`: "accepts every hostname the Python accepted…" |
| M2 | `forward.ts` content-length `{1,15}` back | `gateway/test/entry.test.ts`: "reserves a model call for the model and tier its one parse read…" |
| M3 | `oauth.ts` `CODE`'s `{1,2048}` back | `gateway/test/oauth.test.ts`: "exchanges a code of any width the provider issues…" |
| M4 | `signin.ts` `UNRESERVED`'s `{1,128}` back | `sources.test.ts`: "pin Codex's sign-in at a device…" |
| M5 | `markers.dirs`' `.{1,500}` back | `sources.test.ts`: "hold a session folder's marker folders to a home path's width…" |
| M6 | a login's model id at 128, not `NAME_UNITS` | `sources.test.ts`: "take a login's model as wide as a model's id…" |
| M7 | `cli.credential`'s count of 2 back | the same test, its each-once reason |
| M14 | `argv_each`'s count of 2 back | `sources.test.ts`: "refuse a flag more riding each folder's grant…" |
| M8 | `CLIENT_REF_CHARS` 511 | `limits.test.ts`: "ties every number…" and three more (the row's figure reads 512) |
| M9 | `MODEL_NAME_CHARS` 255 | `frozen-bounds.test.ts`: 4 of 7; `limits.test.ts`: "ties every number…" and three more |
| M10 | the audit's `RECORD_BOUNDS` Not caps entry renamed | `limits.test.ts`: "ties every number…" and three more |
| M11 | `VERIFIER_MOST` off its Not caps entry | the same |
| M12 | the audit's `JWT_PART_LEAST` entry renamed | the same |
| M13 | `HTTP_ERROR_MOST` off its Not caps entry | the same |

The meter's change is a name for the marks' count (`inPath`), behaviour unchanged.

The patterns rewritten, against main 4fc1107c6's literals:

- **Widened on purpose (2 in `check.ts`):** a login's `MODEL_ID` (128 to `NAME_UNITS`, M6)
  and `markers.dirs` (`.{1,500}` to `.+`, `homePath` bounding it, M5); outside it, the
  removals of Decisions 1 (`TOOL_MATCHER`, forward's content-length, `CODE`, `UNRESERVED`),
  M1 to M4.
- **Form changed, equal in language (14):** `HOST`, `ENV_NAME`, `FORBID`, `DOTTED`,
  `SEGMENT`, `RESUME_SEGMENT`, `NATIVE_KEY`, `PARAM_NAME`, `BIN`, `PIP`, `PAGE_PATH`,
  `SHARED_PATH`, `FLAG` and `markers.file` (`\.{1,2}` to `\.\.?`): each source differs
  from its literal. The first 13 were compared in the run below; `markers.file` was not,
  and was run alone afterwards, 16,801 strings, no difference.
- **Compared though only a figure became a name (3):** `MODEL_NAME`, `CLIENT_ID` and
  `JWT` (its part a template of `JWT_PART_LEAST`).
- **Only a figure became a name, not compared:** every other pattern in the eight files
  (`PARAM`, `ARG`, the `{home}` paths' `HOME_PATH`, `TOOL_NAME`, `NAME_PART`, `SHELL_ARG`,
  `VERIFIER` and the rest), each the same source once its name reads its figure.

The run compared 16 patterns, main 4fc1107c6's literal against the form 0a2c2a681 holds,
on 27,846 strings at and past each edge, with no difference: `HOST`, `ENV_NAME`,
`FORBID`, `DOTTED`, `SEGMENT`, `RESUME_SEGMENT`, `NATIVE_KEY`, `PARAM_NAME`, `BIN`, `PIP`,
`PAGE_PATH`, `SHARED_PATH`, `MODEL_NAME`, `CLIENT_ID`, `JWT`, `FLAG`. String equality then
compared only the four split in 94dc56768 (`HOST`, `DOTTED`, `RESUME_SEGMENT`,
`SHARED_PATH`, each one template of named parts) with 0a2c2a681's concatenations.

## Owed

- [x] ~~`untangle/tool-matcher-linear`: an owner's tool matcher (`contract/src/acts.ts`
  `toolPatterns`) matched in linear time, as `model-pattern-match.md` made a model pattern's:
  each `*` a backtracking `.*` today, in the engine's hook matcher, the runner's dispatcher
  and the owner's `owner/src/actions.ts` `decideTool`, which compiles each `actTools` pattern
  into a `RegExp` on every hook decide inside the owner's Durable Object: 8 stars against a
  60-character name took 36 s (research above), CPU the owner's object spends.~~
  Done in #6176.
- [x] ~~`untangle/owner-bound-widths` (#6168): the owner-bound guard
  (`owner/guards/owner-bound.test.ts`) counts an outside agent's row and an agent card's ref
  at its true width, the most the binder hands, not 64 bytes: #6168 lands after this PR and
  makes its terms read `F.CLIENT_REF_CHARS`. The owner's ledger's own copy of
  the width is the owner slice's, on its line in `limits-literals.md`.~~ Done in #6168
  (`owner-bound-widths.md`, "Main merged"): `outside_agents` and `agent_cards` read
  `4 * F.CLIENT_REF_CHARS`, and the runs', served and kept models `F.MODEL_NAME_CHARS`.

## Sources

- MCP specification 2025-11-25, Tools, "Tool Names":
  https://modelcontextprotocol.io/specification/2025-11-25/server/tools (read 2026-12-20).
- Claude Code's MCP tool names and the API's 64:
  https://github.com/anthropics/claude-code/issues/2485 and the reports it links (read
  2026-12-20).
- `@cloudflare/workers-oauth-provider` 1.2.4, `dist/oauth-provider.js` from the npm registry:
  `generateRandomString(16)` for a registered client, `isClientIdMetadataDocumentUrl`,
  `CIMD_MAX_SIZE_BYTES` (read 2026-12-20).
- RFC 6749 §4.1.2 and Appendix A.11: https://www.rfc-editor.org/rfc/rfc6749.
- RFC 7636 §4.1: https://www.rfc-editor.org/rfc/rfc7636#section-4.1.
- RFC 9110 §4.1, §8.6 and §15: https://www.rfc-editor.org/rfc/rfc9110.
- RFC 1035 §2.3.4: https://www.rfc-editor.org/rfc/rfc1035#section-2.3.4.
