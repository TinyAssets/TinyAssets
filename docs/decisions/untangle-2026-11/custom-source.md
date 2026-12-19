# custom-source as built (2026-12-13)

Founder call 5 (`founder-answers.md`): "An endpoint the owner declares is a model source. It is
an owner-written `custom` record (`curated: false`), held by the same record check, with a door
to add it. The gateway already seals one."

## Research first

- **The records.** The platform's are JSON files in `platform/sources/records/`, checked whole
  by `sourceRecord` (`sources/src/check.ts`) and together by `checkedTogether`, served by
  `catalogOf`. A `custom` record already passed that check, and `curated: false` was allowed,
  but no record was owner-written and nothing read one from the owner's files.
- **The gateway.** It seals a declared endpoint: provider `custom`, one declared API, its own
  model records (`contract/src/egress-scope.ts` `modelUpstream`). It serves the endpoint through
  pi-ai's adapter at the sealed base (`gateway/src/catalog.ts`), and meters it by those models'
  own prices. The owner object already treats a connection whose source has no platform record
  as a declared list (`owner/src/connections.ts` `#runnable`). What was missing: a record the
  owner writes, and a door that seals it.
- **The gap found.** A record, or a connector's URL, could name `localhost`, a `.local`,
  `.internal` or `.arpa` name such as `metadata.google.internal`, or a single label, and the
  record check and the gateway took it (probe in the research; our zone is decision 5's). Only
  IP literals were refused. The rule that refuses those names existed once, for a wake's
  callback alone (`wake-records.ts`).
- **No run uses one yet.** A key run's engine comes from its source record's `engines`, and no
  engine record maps provider `custom` (`pi.json` `api_key_env`). pi would also need the
  endpoint's API and models in its own `models.json`. That is the next slice.

## Decisions

1. **The record is the owner's own file**, `/workspace/sources/<id>.json`
   (`contract/src/paths.ts` `SOURCES_DIR`, `sourceFile`), one record a file, named by its id
   (Direction 3: an ability is an editable file). The alternative, a new route taking the record
   in its body, would have kept the record only in the seal and needed a form to edit it.
   `SOURCES_DIR` is one of `OWNER_TREES`: the file says where a pasted key goes, so a grant the
   owner narrowed changes nothing there, and the owner's app writes it only in its live session.
2. **The same check.** `ownerRecord` (`sources/src/catalog.ts`) runs `catalogOf` over the
   platform's records and the owner's, so it is the record check and the catalog rules, and an
   id a platform record has is refused. It then requires what an owner's record is: its file's
   id, `curated: false`, provider `custom`. It throws a `SourceRecordError` saying why.
3. **One origin.** A record the platform does not curate sends its key to one origin
   (`check.ts`), so the place a key may go is one the owner can name.
4. **The door is `connections/key`.** It already takes a pasted key, so no new route was added.
   A source no platform record has is read from the owner's file through the object
   (`fileRead`), and refused when it is not there (404) or does not fit (400, the check's own
   words). Its body names `origin`, which must be the record's one origin, as the connector door
   takes its URL from the owner. The owner's own agents can write the file, so where the key
   goes is the owner's word in its session. A platform record's body is unchanged, and `origin`
   is refused there. The key then goes the same way as any pasted key: prepare, `GATEWAY.seal`,
   `GATEWAY.verify` (the declared models listed), commit.
5. **One host rule for every outside URL** (Fact 17, found here). `outsideHost`
   (`contract/src/egress-scope.ts`) refuses a single label, `localhost`, `.local`, `.internal`
   and `.arpa`. The gateway's URL grammar (`httpsUrl`) holds every sealed URL to it, at the
   record check, at seal and at open, and the connector door gets it through `serviceSource`.
   A wake's callback (`wake-records.ts`) now calls the same function, in place of its own copy,
   and refuses our own zone beside it. Our zone is not part of the shared rule: the sandbox's
   runner and probes carry `egress-scope.ts` and must not carry the doors' identity
   (`sandbox/guards/template.test.ts`, CI's first run). A URL sealed to our zone would only
   take the owner's own key to our public doors, as any client of theirs could. `workers.dev`
   is refused nowhere, the callback included, where the old copy refused it as "where our
   Workers answer": none does (each Worker sets `workers_dev: false`, held by its config
   guard), and an owner's own MCP server often lives there (review of #6067). A public name
   that resolves to a private address is still refused by the gateway's strictly public
   fetch, and in the sandbox by E2B's CIDR filter.
6. **Place rule and ranking: unchanged.** A custom connection is a key. It comes after every
   plan (`owner/src/auto.ts` `ranked`, keys after plans), and runs only when the owner chose
   keys (a pin, the one-run move, the fallback). Its models rank as any key's do: every
   `model-ranking.json` entry is any provider's (`"provider": "*"`), so a declared id the
   ranking names takes that entry's tier, and an unnamed one sorts by its score, then the
   output price the record declares. A key run on it takes the engine the owner's record
   names, read at admission (`custom-source-run.md`; before it, no record gave one an engine,
   so a key run on it was dropped unless pinned).

## Owed

- [x] A run on an owner's record: research pi's file for a provider it does not ship (and each
  key engine's) at the pinned version, then map provider `custom` on an engine record and take
  the run's engine from the owner's record, read at admission as the ranking is; and decide
  how an owner-declared model id and price rank, since a declared id the ranking names takes
  its tier and an unnamed one sorts by the price the owner wrote (`untangle/custom-source-run`,
  done: `custom-source-run.md`; pi maps `custom`, the record is read at admission, the ranking
  is unchanged).
- [x] The owner app lists the owner's records beside the platform's, and its key form sends
  `origin`, after `untangle/place-app-2` rebuilds that screen (`untangle/custom-source-app`).
  The form shows the origin and the owner confirms or types it, never filled from the file
  unseen: the owner's agents and a client under a full grant can write the file, so an origin
  copied from it would let them choose where the pasted key is sealed (decision 4).
