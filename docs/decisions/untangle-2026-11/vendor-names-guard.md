# vendor-names-guard as built (2026-12-13)

`untangle/vendor-names-guard`, one of the verifiers' smaller shape fixes (`tasks.md`, Step 5):
a guard against a vendor's or an engine's id in Worker or runner source outside the records'
data (Direction 2). Read at main 144f95eba (#6056).

## Research (Fact 14), before the build

### Where the vendors and engines are data

- **The source records**, `platform/sources/records/*.json`, one per source: an API-key
  source's `id`, `display_name`, `provider` (pi-ai's provider id) and `apis[].api` (pi-ai's
  API id, a wire protocol); a CLI engine's `id`, `display_name`, `cli.install.bin` and
  `cli.api_key_env` (the providers it takes a key of). The engines are the CLI records
  (`claude-code`, `codex`, `gemini`, `pi`); an API source names the engines that run on its
  key (`engines`).
- **The engines' locks**, `platform/sources/locks/<id>/`, and the two lists `npm run generate`
  writes from those folders, `sources/src/records.ts` and `sources/src/locks.ts`
  (`write-records.ts`; `ci/guards/generated.test.ts` keeps them current). A Worker's bundle
  has no filesystem, so each list is code that imports every record or lock by its name.
  These two are the guard's homes, and the only ones.
- **The APIs' table**, `platform/contract/src/api-rules.ts`, is not a home. It is handwritten,
  and beside its frozen rows (one per API id a record names) it holds the logic every metered
  call runs (`freeCall`, `paidTool`, `fallbackModels`, `aliased`, `tierMultiplier`, the stream
  parser), so the guard reads it as it reads any source (review 6317582596). It spells
  `anthropic` 4 times and `claude` twice: the Messages API's own header names
  (`anthropic-version`, `anthropic-beta`), and two rows keyed by a provider as well as the API
  (the free token count, `free`, and the absent `service_tier`'s default,
  `default_when_absent`), each with that provider's page (`platform.claude.com`). Those six
  are in `KEPT`, by count, so any new spelling there fails, naming the file and the id. Since
  hosts are read (below), the two pages' host is found as `claude-code` ×2 and one page's
  path (`build-with-claude`) as `claude` ×1, in place of `claude` ×2.
  Moving the two rows into the Anthropic record instead was weighed and not taken: the sealed
  scope reads them by its source's provider (`egress-scope.ts` `freeCall`,
  `gateway/src/meter.ts`), so the record's rows would have to ride the sealed scope to the
  gateway, a contract change well past this guard, and the two header names are the API's own
  and stay in its row whatever is done with the rows.

### What the existing ceiling counts

`scripts/check_shapes.py`'s `vendor-names` ceiling (`VENDOR_FILE_CEILING = 145`) counts the
files of the old stack (`tinyassets/**/*.py`) that name a vendor anywhere, comments included.
It reads no file under `platform/`, so it covers no part of this rule, and it goes when the
old stack does: `platform/cutover.json` deletes `scripts/check_shapes.py`. So the new guard
neither replaces it nor sits beside it on the same files. Each tree has one rule, and the old
one leaves with its tree.

### The existing guards

The platform's tree-wide guards are vitest files under `platform/ci/guards/`, run by
`npm run test -w ci`. A guard that can land before the fixes that make it pass uses the
`owed` ratchet (`ci/kit/owed.ts`): each workspace's `guards/rules.ts` lists in `OWED` what it
still owes, under a B-item fix. The guard fails on any finding nobody owes, and on any entry
that no longer holds, so a list can only shrink and never goes stale. The literal guard
(`deploy/guards/literals.test.ts`) adds a `KEPT` list beside it for permanent exceptions, each
with its reason. This guard is built the same way, and its findings are counted per file and
id, so a line moved by another PR's edit never breaks an entry. It lands owing nothing.

### The route probe's fake sign-in (`sandbox/runner/probes.ts`)

The probe seeded one JSON blob in every engine's secret paths, a union of the engines' sign-in
shapes (`access_token`, Codex's `tokens`, Claude Code's `claudeAiOauth`), and fails if its
marker reaches a request. The question: does any engine need to parse it, so that it would
send its token? No engine is ever handed it. The store is root's alone (`core/session.ts`,
0700); a key run's home takes no secret path from it (`makeHome`, `signedIn: false`); the
store's one other read is a resume's session files (`sessionFile`, `resume_paths`); and a
turn whose home holds any secret path fails before its CLI starts (the probe's `carried`). So
the vendor shapes guarded nothing: the probe now writes the marker alone, and a request
carrying its bytes still fails (`routeVerdict`). No record field is needed, since a fake
shape per engine would be data nothing reads.

## What counts, and how the guard works (`platform/ci/guards/vendor-names.test.ts`)

- **An id** is any one of these spelled in a record: its id, its display name, its provider,
  its CLI's binary, or a provider its CLI takes a key of. The ids are read from the record files
  each run and never copied. The guard finds only what the records name or hold: a branch on
  a vendor or model family no record names, or on a host merely beside a recorded one
  (`x.googleapis.com`), passes, and is the reviewer's to find (Direction 2). An API id
  (`anthropic-messages`, `openai-completions`) names a wire protocol, and the code that speaks
  a protocol (the gateway's adapters, the runner's encoders) is keyed by that API id, so it is
  taken out of a spelling before the guard looks for ids.
- **A vendor's host** is found too (review 6318075629): `googleapis` never spells `google`,
  and `api.x.ai` splits where the id `xai` has no cut, so a branch on
  `host.endsWith(".googleapis.com")` or `host === "api.x.ai"` passed. The hosts are read from
  the records alone, each as its record's vendor's: `apis[].base_url`, `endpoints[].origin`,
  `verify_url`, `help_url`, `cli.hosts.login` and `cli.hosts.provider`, never `cli.hosts.registry`
  (`registry.npmjs.org`, the package registry every CLI installs from). A spelling's dotted run
  (`[A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+`) is found as the first record naming a host it is, is
  under (a host's subdomain is its vendor's by DNS delegation), or is a suffix of at a dot, of
  two labels or more: `api.x.ai` and `us-east-1.api.x.ai` are `xai`, `.googleapis.com` is
  `gemini`, and `platform.claude.com` is `claude-code`. A found host is taken out of the
  spelling, so it is one finding, under its record's id, and the rest is read for ids as before.
  - The shape, researched first (Fact 14): a registrable-domain match (any host under
    `googleapis.com`, so `x.googleapis.com`) was weighed and not taken. Without a public-suffix
    list, which no record holds, a registrable domain is a guess at two labels, and it reaches
    hosts no vendor owns: a record host on a shared platform (`*.workers.dev`, `*.pages.dev`,
    `*.amazonaws.com`, a `*.co.uk`) would find every host there, our own Workers' among them.
    Under `googleapis.com` alone it reaches Google services that are no model source
    (`storage.googleapis.com`, `fonts.googleapis.com`). The rule finds a host a record names,
    each suffix of it and each host under it (review 6318153366: a host's subdomain is its
    vendor's by delegation), so it catches both failing cases and nothing beside a recorded
    host; `x.googleapis.com` passes as a host no record names or holds, the reviewer's to
    find. Run on main, the registrable-domain rule found nothing the suffix rule does not, so
    the choice changes no finding today.
  - On main it finds the two `platform.claude.com` citations in `contract/src/api-rules.ts`,
    which were `claude` ×2: they are now `claude-code` ×2 (the host, which the Claude Code
    record names) and `claude` ×1 (the token-counting page's path, `build-with-claude`), both in
    `KEPT`. Nothing else.
- **pi's libraries are not the pi engine.** The platform is built on two packages whose names
  spell `pi`: `@earendil-works/pi-ai`, the model library the Workers call every model source
  through, and `@earendil-works/pi-codemode`, the codemode sandbox. Each is named once in
  `LIBRARIES`, with its reason, and its name, with or without its scope, is taken out of a
  spelling as an API id is. So what follows it is still read:
  `@earendil-works/pi-ai/api/anthropic-messages.lazy` passes (an API id), while
  `@earendil-works/pi-ai/providers/anthropic` spells `anthropic`. Pinning each import in
  `KEPT` instead was weighed and not taken: 16 imports in 8 files today, and every new import
  of the library would need a new entry (review 6317860673).
- **A model id is out of scope.** A model id or family is the catalog's (pi-ai's), not a
  record's id: the records name one default model per CLI sign-in (`cli.login.model.id`) and no
  family. Taking those defaults as ids would find only that exact string, and a family list
  would be a copy the guard is built not to hold. So a family is found only where its name
  spells a record's id: `model.startsWith("claude-opus-")` is found as `claude`, and `gemini-`
  as `gemini`, while a branch on `gpt-`, `grok-` or `o3` passes. That branch is the reviewer's
  to find (Direction 2).
- **The sources** are every Worker project's `src/` (the kit's `workerSources`: codemode,
  contract, doors, files, gateway, owner, sandbox, sources) and both runners
  (`sandbox/runner/`, `desktop/runner/`). Their tests are left out.
- **What is read** is what code compares, sends or writes: every string, template and regular
  expression, a module specifier among them, and every property's name. A specifier is read
  like any other string, so a Worker or runner importing a vendor's SDK (`@anthropic-ai/sdk`,
  `openai`, `@google/genai`, all resolvable, since pi-ai's dependencies are hoisted) fails;
  until review 6317860673 every specifier was skipped, and that import passed. Comments are
  skipped: a comment about a vendor describes the world outside, which is what the untangle
  skill keeps comments for. A binding's name is skipped as well, since the bundle erases it.
- **A spelling** is a run of whole words whose letters and digits, in any case, are an id's. A
  word is a run of letters and digits split at its camel-case humps, so a hump may split an id
  anywhere (`claudeAiOauth`, `openRouterKey`, `OpenAIKey`, `xAIKey`, `chatGPTPlan`), while any
  other character may stand only where the id has one (`claude_code` is `claude-code`, `p-i`
  is not `pi`). The longest run from each word is taken, as a pattern's leftmost longest
  match is, so `claude-code` is one finding, not two. `CLAUDE.md` is a spelling of `claude`,
  and `pi-ai` would be one of `pi`, but is a library's name, taken out above.
- **The homes** (`HOMES`) are the records' data generated as code: `sources/src/records.ts`
  and `sources/src/locks.ts`. Any finding outside them is either kept for good (`KEPT`, each
  with its count and reason) or owed by its workspace (`OWED`, under its fix). A finding that
  is neither fails, naming its file, line and id. For example:
  `platform/owner/src/ledger.ts: "codex" ×1: owed by no one (...)` followed by
  `platform/owner/src/ledger.ts:3749: codex` (a planted id, run once and reverted). An entry
  in either list that no longer holds fails too.
- **The probes** test the rule itself. One plants an id in each place the guard reads (a string, a
  template, a regular expression, a property's name in an object, an access or a destructuring, an
  id with its own humps followed by another word, a vendor SDK's import, re-export and dynamic
  import, a provider's module under pi-ai, and a record's host as a whole string, in a URL in any
  case, as a host under it and as a dotted suffix: `api.x.ai`, `https://API.X.AI/v1`,
  `us-east-1.api.x.ai`, `.googleapis.com`, `platform.claude.com`) and checks the guard finds each
  one with its file, line and id. Another passes a comment, a binding's name, an API id (with
  `anthropic` among the probe's ids, so the strip is what passes it), both libraries' specifiers
  and pi-ai's bare name, a word that merely contains an id, an id split by a separator it has not,
  a host no record names (`x.googleapis.com`, `storage.googleapis.com`, `x.ai.example.com`,
  `.com`), and every home. A third checks that a finding no one owes fails with its lines, and
  that a kept or owed entry that no longer holds fails as well. The records' test checks the hosts
  read from the live records (`api.x.ai` is `xai`, `registry.npmjs.org` is no vendor's) and, on a
  made-up record, that its login and provider hosts are read and its registry is not.

## Every current hit, and its disposition

| where | id | what it is | done |
| --- | --- | --- | --- |
| `sources/src/records.ts`, `sources/src/locks.ts` | every record id | the lists generated from the folders | homes |
| `contract/src/api-rules.ts` ×4, ×2, ×1 | anthropic, claude-code, claude | the Messages API's header names; the provider-keyed free call and default; their citations' host (`platform.claude.com`) and one citation's path (`build-with-claude`) | kept, by count (above) |
| `desktop/runner/confine.ts:122,126` | codex | citations of Codex's macOS profile written into the seatbelt profile's text | **fixed**: moved into TS comments; the profile allows the same |
| `sandbox/runner/core/plugin.ts:38` | claude | `.claude-plugin/plugin.json`, the plugin manifest's path, the Claude Code plugin format | **fixed**: the record's `cli.definition.skills.plugin.manifest`, taken by the schema and checker (a file in its dir, outside its `skills/`), and `pluginFiles` writes `join(dir, plugin.manifest)` |
| `sandbox/runner/probes.ts:394` | claude | `claudeAiOauth`, Claude Code's field in the route probe's fake sign-in, written into every engine's secret paths | **fixed**: the marker alone (research above) |
| `owner/src/schema.ts` ×8 | openrouter | a deployed migration renaming the retired source id `openrouter_user_models_v1` in stored rows, pinned by its digest (`owner/migrations.json`) | kept: history, never edited |
| `sandbox/runner/egress-probe.ts:92` | google | `metadata.google.internal`, the cloud metadata name that E2B's proxy must never dial | kept: an internal host, not a model source |
| `sources/src/check.ts:622` | pi | `pi-ai`, the model library, named in the checker's message | passes: a library's name (`LIBRARIES`) |
| 8 files' imports of `@earendil-works/pi-ai` and `@earendil-works/pi-codemode` | pi | the libraries' module specifiers, read since review 6317860673 | passes: a library's name (`LIBRARIES`) |

Retro-check (Fact 17), at main 144f95eba: the guard's own `findings`, run on the Worker and
runner sources each open PR touches (#6034, #6057, #6058, #6059, #6061; #5343, #5692, #6054,
#6055 and #6062 touch none), at its merge base and its head, finds nothing new. #6057's one
finding is `probes.ts`'s `claudeAiOauth` seed, unchanged from main and removed here, and
#6057 merges with this branch cleanly (`git merge-tree`). Rerun with the hosts read (review
6318075629), at main f93879519 (#6062 merged): #6057, #6058, #6059, #6061 and #6034 touch
Worker or runner source, #6063, #5343 and #5692 none; nothing new, the same one finding in
#6057. Rerun with hosts under a recorded one and `help_url`'s hosts (21ac3f739), at main
d0697b72f (#6057, #6058 and #6061 merged): of the open PRs, #6034 (`owner/src/backup.ts`) and
#6059 (`owner/src/launch.ts`, `owner/src/signins.ts`) touch Worker or runner source, and
#6063, #6064, #6065, #6066, #5343 and #5692 none; nothing at either's merge base or head.
Main's own tree holds `KEPT` unchanged.

No `OWED` entry is added. #6057 (`untangle/probe-mcp-leg`) edits `probes.ts`,
`sources/src/schema.ts`, `check.ts`, `records/claude-code.json` and `sources.test.ts` in
other hunks than these, and not `sandbox/runner/core/plugin.ts`; the `probes.ts` hunk here is
the seeding's write and its comment alone, so either merges after the other.

`tasks.md`: this PR ticks the "other smaller shape fixes" line #6058 split out, for its own
clause and `untangle/no-unsupported-mcp`'s, which was already done on main: #5754 (d7fbb0519)
deleted `Mcp.unsupported`, and `sources/guards/sources-attacks.test.ts`'s "mcp, which is never
unsupported" proves it. `untangle/sandbox-down-test`, the line's third clause, went to a line
of its own, which #6059 ticked when it landed.
