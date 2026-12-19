# custom-source-run as built (2026-12-19)

The run `custom-source.md` owed: a key to an endpoint the owner declares (founder call 5) runs,
end to end, on an engine the owner's own record names. The research, in short, is below.

## Research first

- **Why it never ran.** The pick read a key's engines from the platform's records alone
  (`owner/src/runs.ts` `keysAt`, `bundledSources()`), so a key to an owner's record had none and
  was dropped unless pinned; and no engine record mapped provider `custom`, so the catalog's rule
  refused an owner's record naming one (`sources/src/catalog.ts`, "a CLI record that runs on an
  API key of provider").
- **What an engine needs of a declared endpoint.** pi 1.6.0 (the pinned version) takes a
  provider it does not ship from `models.json`, its `baseUrl`, an `api` and its own `models`,
  with `apiKey` as `$NAME`; an entry whose id matches a shipped model replaces it, so the part is
  written only for that provider (pi `docs/models-configuration.md`, `docs/models.md`, read
  2026-12-19). pi speaks every API a declared endpoint may (`contract/src/api-rules.ts`); Codex,
  Claude Code and Gemini CLI speak their own vendor's. Claude Code reads `ANTHROPIC_MODEL`, so a
  model is never handed under `<PROVIDER>_MODEL`.
- **Market leaders.** Codex (`model_providers`), Cline ("OpenAI Compatible") and pi each take a
  custom endpoint as its API plus the model's facts in the agent's own config, read 2026-12-19:
  the same facts the gateway already serves a declared endpoint by (`gateway/src/catalog.ts`
  `declaredProvider`).
- **Fallbacks.** The pick read a key's `fallbacks.most` from its source record, while the runner
  and the gateway read it by the key's provider (`providerVendor`): a declared key's own record
  could have given a list nobody writes.

## Decisions

1. **pi maps `custom`, as data.** `pi.json` `cli.api_key_env.custom`: its key variable, no
   base-URL variable, and a file part of its own (`files`, new on a provider's entry, written
   only on that provider's runs, `sources/src/run-files.ts`): `models.json`'s
   `providers.{provider}` with `apiKey: "$CUSTOM_API_KEY"` and `models: ["{declared_model}"]`,
   joined with the record's own part, which gives `baseUrl`. The check takes
   `{declared_model}` only there, as a whole JSON string value, and a credential-shaped key in
   a provider's own file only when its value is that provider's own `$<key variable>`.
2. **The run carries its model's record.** `sandboxEnv` sets `TA_DECLARED_MODEL` for the
   declared provider (`DECLARED_PROVIDER`, now one constant in `contract/src/egress-scope.ts`):
   the record the connection keeps, with its API, base64 so the runner's template fill never
   reads the owner's text as a placeholder. The launcher hands the record it already finds for
   the run's API (`launch.ts` `#runModel`); a declared run without one is refused.
3. **The engine is the owner's record's, read at admission.** `#readAgent` reads the record file
   of each declared endpoint an active key connects (`#ownRecords`, the key door's check), and the
   pick reads one catalog (`Ask.sources`, `withOwnerRecords`). No file: no record, so the key runs
   on no engine and the run waits. A file that no longer fits refuses only a run the pick would
   place on that key, in the check's words.
4. **Fallbacks by provider in the pick too** (the key's source's provider, over the platform's
   records), as the runner and the gateway read them: a declared key gets none.
5. **The route probe** seals `custom` with its own declared endpoint (`probes.ts`
   `declaredEndpoint`, checked by `ownerRecord`), so the template's pair run runs pi on a
   declared endpoint through the door.
6. **Ranking: unchanged.** A declared id ranks as any key's model (`custom-source.md` decision 6).
7. **The vendor-name guard leaves out `DECLARED_PROVIDER`** from the ids it finds
   (`ci/guards/vendor-names.test.ts` `namesOf`): it is the platform's own name for an endpoint an
   owner declares, which pi now takes a key of, not a vendor's.

Rejected: deriving a declared key's engines from every engine mapping `custom` (the owner's
`engines` read by nothing); keeping engines on the connection at connect (a migration, and the
file stops being the owner's word); a protocol field for the model record (a two-deploy change
for what the environment carries); a `<PROVIDER>_MODEL` variable.

## Untangle

Fixed in scope: the three copies of `"custom"` are one constant; the pick's fallbacks read the
way the runner and the gateway read them; the pick's records are the admission's one read, as the
ranking is. The diff adds no shim, alias or special case: the declared provider's difference is
`pi.json` data and one environment variable.

## Owed

- [ ] An owner's record's fields no reader takes from it (`credit`, `listing`, `routers`,
  `fallbacks`, `limit_reset`, `limit_class`) refused by `ownerRecord`, after #6069
  (`untangle/custom-source-fields`).
- [ ] #6096 (`untangle/vendor-limit-move-2`) adds `Runs.held` on `Ask`'s shape: whichever of it
  and this branch merges second passes `sources: read.sources` there and fixes
  `commitments-table.md` decision 3's counts.
- [ ] `live:` the template's pair run on this tree (`sandbox-template.yml`), its route probe of pi
  on the declared endpoint passing: the `custom-source` row's live check.
