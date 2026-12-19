# untangle/gemini-update-setting as built (2026-12-19)

Review of #6144 found Gemini CLI warning on every recorded template run since
`s17d0baa06d4a3de1` (`platform/sandbox/template/passed.json`, each gemini route's `stderr`):
"The system configuration contains deprecated settings: [general.disableAutoUpdate]. These
could not be migrated automatically as system settings are read-only." The setting came from
the record's `mcp.template` (`platform/sources/records/gemini.json`), the system settings file
every gemini run writes.

## Found (research, read 2026-12-19, at the pinned `@google/gemini-cli` 0.66.0)

- **The name 0.66.0 reads is `general.enableAutoUpdate`** (boolean, default `true`) [G1, G2],
  read as `settings.merged.general.enableAutoUpdate` where the CLI decides to update [G3].
  `disableAutoUpdate` is a deprecated name: `migrateDeprecatedSettings` [G4], which
  `loadSettings` runs on every start, moves it to `enableAutoUpdate`, inverted, and, for a
  read-only scope (the system file), warns as above instead of rewriting the file.
- **Auto-update stayed off at 0.66.0.** The migration sets the inverted value in memory for the
  read-only scope too (`LoadedSettings.setValue` updates the scope's settings and the merged
  view, and only skips the save) [G4], so the warning was the whole effect: a line on every
  run's stderr, and a switch held up only by a vendor migration shim that a later pin may
  drop. The rule it serves stands (`engines-replan.md` "Facts": an engine's binary is pinned,
  its auto-update off).
- **No other key in the template is deprecated at 0.66.0.** The migration map [G4] holds
  `general.disableAutoUpdate`, `general.disableUpdateNag`, `ui.accessibility.*LoadingPhrases`,
  `context.fileFiltering.disableFuzzySearch`, `tools.approvalMode` and `experimental.*`; the
  template's others are current schema keys: `context.fileName`, `telemetry.enabled`,
  `general.sessionRetention.enabled`, `security.folderTrust.enabled` [G1]. The warning named
  only `general.disableAutoUpdate`, though the file also carries the hooks and decide
  templates' keys (`hooksConfig`, `hooks`, `advanced.ignoreLocalEnv`, `mcpServers`,
  `mcp.allowed`).

## As built

1. **The record's `mcp.template` sets `general.enableAutoUpdate: false`** in place of
   `disableAutoUpdate: true`: the one place the setting lives; engine differences stay data
   (Direction 2). `cli.mcp` carries no `cite`/`read` (its checker, `mcpSpec`, takes none), so
   the cite is here.
2. **The runner test that reads the settings file as the fake CLI saw it** ("gives Gemini its
   system settings ... with folder trust and auto-update off") asserts `enableAutoUpdate:
   false` and no `disableAutoUpdate`. Written first: it failed on `main`'s record
   (`expected { disableAutoUpdate: true, ... } to match object { enableAutoUpdate: false }`),
   and passes with the change.
3. **The planning docs that state the switch as current truth** name the new key:
   `openspec/changes/clean-sheet-platform/engines-replan.md` ("Facts") and
   `subscription-engines.md` (`no_update`). `fact15-defaults-2.md` is a log of what was built
   then, and stays.
4. **The image does not move.** The image's build stages each engine's install record only
   (`template/engines.ts`), never `mcp`, and the template guard (`sandbox/guards/template.test.ts`,
   its `RECIPE` and tag checks) passes on this tree: no template build, no pin PR. The runner
   bundles the records (`runner.ts` imports `served`) and writes the file from them, so the
   runner bundle and with it the pair tag (`template/pair.ts` `pairTag`) move, as every runner
   change does: the next sandbox deploy's `pair` job checks the new runner on the pinned
   image, and its gemini routes are the live proof.

## Untangle check

- Hidden links: the vendor's key name was copied into two planning docs as current truth;
  both now name the new key, and the record is the one source. Nothing in code names it.
- Special cases: none added. Considered and left: a guard reading `passed.json`'s stderr for
  the vendor's deprecation wording would be vendor text in code (Direction 2), and the runner
  test now holds the name.
- The diff adds no shim, alias, copied value, one-caller parameter, test-only hook, optional
  binding or special case.

## Owed

- [ ] live: the next pair check of a runner carrying this record (the deploy's `pair` job, or
  a template run recorded in `passed.json`) shows no "deprecated settings:
  [general.disableAutoUpdate]" line in its gemini routes' `stderr`.

## Sources (read 2026-12-19)

- [G1] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/packages/cli/src/config/settingsSchema.ts
  (`general.enableAutoUpdate`, line 256; `sessionRetention` 389, `context.fileName` 1395,
  `security.folderTrust` 1906)
- [G2] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/docs/reference/configuration.md
  (`general.enableAutoUpdate`, line 148)
- [G3] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/packages/cli/src/utils/handleAutoUpdate.ts
  (lines 118, 139)
- [G4] https://github.com/google-gemini/gemini-cli/blob/v0.66.0/packages/cli/src/config/settings.ts
  (`loadSettings` calls `migrateDeprecatedSettings`, line 1169; the map, 1181-1366; the
  read-only warning, 1383-1401; `setValue`, 485-517)
