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
- **An owner's record's vendor fields** (found by #6116). An owner's record could carry
  `fallbacks`, `limit_reset` and `limit_class`, and `credit`, `listing` and `routers` too. The
  gateway and the runner read the vendor facts by the key's provider, and the key's lane reads
  credit and listing from its platform record, so they ignored the owner's; the pick reads
  `fallbacks`, `routers` and `credit.free` from the key's own record, so it would have used
  them (re-checked after #6116, decision 4). The gateway knows a sealed key by its upstream's
  provider, and a declared one's is `custom`, never its source, so reading the owner's would
  mean sealing them into the key's blob. Nothing a declared endpoint serves needs them: a fallback list, a limit's
  reset and class, a free tier and a router are each one vendor's wire facts, cited from its
  pages.

## Decisions

1. **pi maps `custom`, as data.** `pi.json` `cli.api_key_env.custom`: its key variable, no
   base-URL variable, and a file part of its own (`files`, new on a provider's entry, written
   only on that provider's runs, `sources/src/run-files.ts`): `models.json`'s
   `providers.{provider}` with `apiKey: "$CUSTOM_API_KEY"` and `models: ["{model_record}"]`,
   joined with the record's own part, which gives `baseUrl`. The check takes
   `{model_record}` only there, as a whole JSON string value, and a credential-shaped key in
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
   place on that key, in the check's words. As first built, `withOwnerRecords` threw that
   refusal from `get`, and the pick's `keysAt` asks `get` of every key it ranks, so one misfit
   record refused every key run, a key the ranking puts above it too (review of #6120). Now
   `Sources.refused` holds it apart and `get` reads it as no record, so no reader can throw it
   by asking: a reader that ignores `refused` only skips that one key. The pick offers that
   key on each engine that runs a key of its provider (a record that fits may name no other),
   and `first` answers its refusal only where that offer is the one placed. A plan, or a key
   ranked above it, runs as it would beside no declared key; ranked first, it still refuses,
   never quietly passing the run to a weaker source (Fact 8). `#pick` itself throws nothing:
   it answers that refusal (`Misfit`), which a run's turn throws (`choose`), a preview gives
   as that mode's answer and the owner's choices take as that kind's absence, so one mode or
   kind no longer fails the whole read (review 6120a). A preview's refused mode is its own
   shape, `{ refused, code }`, never a wait, so the app's agent page draws it as refused
   (`modelLine`), as the run it previews is (review 6120b). Where no key may be used, the wait
   names the refusal in place of the key's offer, and `ids()` lists only the ids `get`
   answers.
4. **An owner's record carries none of the fields only the platform's records carry**
   (`catalog.ts` `PLATFORM_ONLY` (`credit`, `listing`, `routers`) and `VENDOR_KEYS`
   (`fallbacks`, `limit_reset`, `limit_class`)): one is
   refused at the check, saying so, never kept unread (Fact 8). A declared key's run gets no
   fallbacks. The ceiling's note, its audit row and the widest-record test
   (`sources-attacks.test.ts`) now measure what an owner's record may hold: 57,471 bytes at its
   widest beside a full blob. `SOURCE_RECORD_MAX` stays 256 KiB, which leaves room for one
   written indented. Re-checked after #6116 merged: the pick now caps fallbacks by
   `fallbacksMost` of the key's record in `Ask.sources`, the owner's own among them, and
   prices and joins mates, and judges a free tier, by its `routers` and `credit.free`
   (`runs.ts` `#pick`: `heldAtMost`, `joins`, `pickable`), while the owner's egress check, the
   gateway and the runner read the platform's records alone. An owner-written `fallbacks`,
   `routers` or `credit` would steer the pick past what the call is then held to, so the
   refusal is still needed: every reader that takes these from a key's record finds none in
   an owner's. #6116's
   past-safe-integer `fallbacks.most` case moved to the platform-record test
   (`sources.test.ts`), where a `fallbacks` block is still checked.
5. **The route probe** seals `custom` with its own declared endpoint (`probes.ts`
   `declaredEndpoint`, checked by `ownerRecord`), so the template's pair run runs pi on a
   declared endpoint through the door.
6. **Ranking: unchanged.** A declared id ranks as any key's model (`custom-source.md` decision 6).
7. **The vendor-name guard leaves out `DECLARED_PROVIDER`** from the ids it finds
   (`ci/guards/vendor-names.test.ts` `namesOf`): it is the platform's own name for an endpoint an
   owner declares, which pi now takes a key of, not a vendor's.

Rejected: deriving a declared key's engines from every engine mapping `custom` (the owner's
`engines` read by nothing; only a misfit record, which has no `engines` to read, is offered so,
to refuse where it would be placed); `get` throwing a misfit record's refusal (one reader's
missing catch refuses every key); a misfit key left out of the pick (the run quietly goes to a
weaker source, or waits with no word of why); keeping engines on the connection at connect (a
migration, and the file stops being the owner's word); a protocol field for the model record (a
two-deploy change for what the environment carries); a `<PROVIDER>_MODEL` variable.

## Untangle

Fixed in scope: the three copies of `"custom"` are one constant; the fields only the
platform's records carry are refused in an owner's (`PLATFORM_ONLY`, `VENDOR_KEYS`); the pick's
records are the admission's one read, as the ranking is. The diff adds no shim, alias or
special case: the declared provider's difference is `pi.json` data and one environment variable. The provider's own `models.json` part names its
provider by `{provider}`, as the record's own part does, and its model by `{model_record}`, the
run's own name for that value (`EngineRun.model_record`), first spelled `{declared_model}`.

## Owed

- [ ] #6096 (`untangle/vendor-limit-move-2`) adds `Runs.held` on `Ask`'s shape: whichever of it
  and this branch merges second passes `sources: read.sources` there and fixes
  `commitments-table.md` decision 3's counts.
- [ ] `live:` the template's pair run on this tree (`sandbox-template.yml`), its route probe of pi
  on the declared endpoint passing: the `custom-source` row's live check.
