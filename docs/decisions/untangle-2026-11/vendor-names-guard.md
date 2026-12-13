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
- **The APIs' table**, `platform/contract/src/api-rules.ts`: one row per API id a record names,
  the rules a metered call must meet. Its rows are data, frozen, and no code branches on them.
  Two of them are keyed by a provider as well (`free`, `default_when_absent`), each citing that
  provider's page, so a citation covers no other source of the same API.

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
id, so a line moved by another PR's edit never breaks an entry.

## What counts, and how the guard works (`platform/ci/guards/vendor-names.test.ts`)

- **An id** is any one of these spelled in a record: its id, its display name, its provider,
  its CLI's binary, or a provider its CLI takes a key of. The ids are read from the record files
  each run and never copied. A vendor that no record names has no id the platform could branch
  on. An API id (`anthropic-messages`, `openai-completions`) names a wire protocol that several
  vendors serve (`openai-completions`: Cerebras, Groq, OpenRouter). So it is not a vendor's id,
  and it is taken out of a spelling before the guard looks for ids. The code that speaks a
  protocol (the gateway's adapters, the runner's encoders) is keyed by that API id.
- **The sources** are every Worker project's `src/` (the kit's `workerSources`: codemode,
  contract, doors, files, gateway, owner, sandbox, sources) and both runners
  (`sandbox/runner/`, `desktop/runner/`). Their tests are left out.
- **What is read** is what code compares, sends or writes: every string, template and regular
  expression, and every property's name. Module specifiers are skipped, since each names a
  dependency (`@earendil-works/pi-ai`). Comments are skipped too: a comment about a vendor
  describes the world outside, which is what the untangle skill keeps comments for. A
  binding's name is skipped as well, since the bundle erases it.
- **A spelling** is an id with no letter or digit touching it, in any case. The guard checks
  the text as written and again with its camel-case humps split, so `claudeAiOauth` is a
  spelling of `claude`, `CLAUDE.md` is one, and `pi-ai` is one of `pi`.
- **The homes** (`HOMES`) are the records' data written as code: `sources/src/records.ts`,
  `sources/src/locks.ts` and `contract/src/api-rules.ts`. Any finding outside them is either
  kept for good (`KEPT`, each with its reason) or owed by its workspace (`OWED`, under its fix).
  A finding that is neither fails, naming its file, line and id. For example:
  `platform/owner/src/ledger.ts: "codex" ×1: owed by no one (...)` followed by
  `platform/owner/src/ledger.ts:3749: codex` (a planted id, run once and reverted). An entry
  in either list that no longer holds fails too.
- **The probes** test the rule itself. One plants an id in each place the guard reads (a
  string, a template, a regular expression, a property's name in an object, an access or a
  destructuring) and checks the guard finds each one with its file, line and id. Another
  passes a comment, a binding's name, a module specifier, an API id, a word that merely
  contains an id, and every home. A third checks that a finding no one owes fails with its
  lines, and that a kept or owed entry that no longer holds fails as well.

## Every current hit, and its disposition

| where | id | what it is | done |
| --- | --- | --- | --- |
| `contract/src/api-rules.ts` | anthropic, claude, google, mistral | the APIs' table: the provider-keyed free call and default, their citations, the Messages API's headers, the rows' names | a home |
| `sources/src/records.ts`, `sources/src/locks.ts` | every record id | the lists generated from the folders | homes |
| `desktop/runner/confine.ts:122,126` | codex | citations of Codex's macOS profile written into the seatbelt profile's text | **fixed**: moved into TS comments; the profile allows the same |
| `owner/src/schema.ts` ×8 | openrouter | a deployed migration renaming the retired source id `openrouter_user_models_v1` in stored rows, pinned by its digest (`owner/migrations.json`) | kept: history, never edited |
| `sandbox/runner/egress-probe.ts:92` | google | `metadata.google.internal`, the cloud metadata name that E2B's proxy must never dial | kept: an internal host, not a model source |
| `sources/src/check.ts:622` | pi | `pi-ai`, the model library, named in the checker's message | kept: the library, not the engine |
| `sandbox/runner/core/plugin.ts:38` | claude | `.claude-plugin/plugin.json`, the plugin manifest's path, which is the Claude Code plugin format | owed (B2), below |
| `sandbox/runner/probes.ts:394` | claude | `claudeAiOauth`, Claude Code's field in the route probe's fake sign-in, written into every engine's secret paths | owed (B2), below |

The two owed hits are in `platform/sandbox/runner/`, and so is one of their fixes'
counterparts in `platform/sources/` (the schema and checker). Both trees belong to another
open PR. They are carried in `platform/sandbox/guards/rules.ts`'s `OWED`, which the guard
checks still hold:

- [ ] `untangle/runner-vendor-data`: the plugin manifest's path becomes the record's. The
  record's `DefinitionSkills.plugin` (`claude-code.json`, `cli.definition.skills.plugin`)
  gains `manifest: ".claude-plugin/plugin.json"`, the schema and checker take it
  (`sources/src/schema.ts`, `check.ts`), and `pluginFiles` writes `join(dir, plugin.manifest)`.
  Its `OWED` entry is then deleted.
- [ ] `untangle/runner-vendor-data`: the route probe's fake sign-in becomes the record's.
  Research comes first (Fact 14): does the probe need an engine to parse the fake sign-in, so
  that the engine sends its token? If so, each CLI record's kept secrets state the fake file a
  probe seeds, as a template filled with the marker. If not, the probe writes the marker
  alone. Its `OWED` entry is then deleted.
