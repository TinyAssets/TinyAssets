# no-model-call-guard as built (2026-12-13)

`untangle/no-model-call-guard`: a guard that fails when our code, a Worker or a runner, makes
a model call of its own (ADR-039 2.2: the platform makes no model call of its own; every
model call is a run of the owner's agent on the owner's source). It is the proof the commitments table's `no-model-call`
row owes (#6065, `untangle/commitments-table`), whose one test held the gateway's HTTP door
alone (`platform/gateway/test/entry.test.ts` "serves no model call over fetch: /v1/messages is
gone with the in-object loop"). Read at main 59d510afc (#6060).

## Research (Fact 14), before the build

### Every way a Worker reaches a model

The Workers' bundles (the six Workers' `closure`s, `ci/kit/imports.ts`): 201 files, three of
them outside any `src/` (`sandbox/e2b/transport.ts`, `sandbox/e2b/install.ts`,
`sandbox/runner/protocol.ts`), so a guard reading `workerSources()` alone misses E2B's fetch.

- **pi-ai** (1.6.0) has no top-level `stream` or `complete`: its model calls are methods of a
  `Models` (`createModels`: `stream`, `complete`, their `Simple` forms, the deferred calls,
  `generateImages`, `classify`), a `Provider` (`builtinProviders`, `createProvider`: `stream`,
  `streamSimple`) and an API's streams (each lazy adapter: the same two). Three files take a
  value of pi-ai: `gateway/src/catalog.ts` builds the provider of a sealed upstream and
  returns it (`providerFor`, exported); `gateway/src/meter.ts` makes a `Models` in `run` and
  calls `streamSimple` with a fetch of ours, which records the request and answers 400
  (`learnMeter`) or hands back the answer the gateway already holds (`meteredUsage`);
  `owner/src/money.ts` takes `calculateCost`, arithmetic. So the one pi-ai model call in
  Worker source reaches no network: it learns and reads the run's own metered call, which
  `forward.ts` forwards. `gateway/test/meter.test.ts` "learns the %s call through the fetch it
  hands pi-ai, never the global one" proves at run time that pi-ai sends through the fetch it
  is handed (`api-rules.ts` says so of every API with a row).
  A platform call would be a new import (the owner taking `createModels`) or a model method on
  an object the gateway already has: a `Provider` from `providerFor` in `forward.ts`, which
  imports `catalog.ts`, needs no pi-ai import of its own.
- **The runtime's fetch**: 13 reaches in 7 files, the gateway's (the forwarded call, the key
  check and the sealed reads in `forward.ts`; OAuth in `oauth.ts`; the doorbell's verification
  and wake in `doorbell.ts`), the doors' (the identity provider, the pager, the canary's
  dispatch) and E2B's. The owner, files and codemode Workers reach none.
- **Workers AI** (`ai`): every Worker's config is a key allow-list; three config tests probe
  `ai`, three do not.
- **MCP sampling** (`Server.createMessage`, `sampling/createMessage`): the doors' SDK can ask
  the connected client's model for a completion. None in source.
- **Code mode**: pi-codemode depends on `quickjs-wasi` alone, so a script's VM has no network
  and reaches only the owner's tools; its Worker imports no pi-ai and reaches no fetch.

Provider hosts are data in the source records (`sources/records/*.json`, generated as
`sources/src/records.ts`); `vendor-names.test.ts` already finds one spelled in Worker source.
A host read from the records at run time is spelled nowhere, so a raw fetch to one is found by
where the fetch is.

### Designs weighed

- **Static: imports and call sites, each allowed in named files with its reason.** Catches a
  new import, a model method on any pi-ai object wherever it flows, a fetch anywhere new, and
  a metered call handed the global fetch or none. Misses a member read by a computed key and an
  allowed fetch retargeted while its count stands. Finding `stream` by name alone would flag
  the redaction's `redacted.stream` (`forward.ts`) and `rules.stream` (`meter.ts`,
  `api-rules.ts`), so the compiler decides; compiling every Worker file took 6.5 s here, so
  only files that read such a member and reach a package that declares one are compiled.
- **Runtime: the gateway's outbound fetch only ever the forwarded request.** Catches any
  spelling on a path a suite drives; misses every path no test drives, the doors and code mode,
  and needs a marker telling a forwarded request from the gateway's own that the code under
  test could copy.
- **Both**: the runtime half that matters already stands (the meter test, the static guard's
  premise).

Chosen: the static guard, with the meter test as its premise's proof. A per-workspace banned
`fetch` (`import/guards/rules.ts`'s shape) was set aside: one commitment in six `rules.ts`
files, counting no sites. The layer table's `names` was set aside: per layer and per repo path,
so it cannot single out `meter.ts`.

## Decisions

1. **One guard, `platform/ci/guards/model-calls.test.ts`**, beside the vendor-name guard, over
   our code that runs: every Worker's bundle and both runners' sources (decision 6). Three
   tables, each exact (an entry that no longer holds fails): `PI_IMPORTS` (the names each file
   takes of pi-ai, a namespace, default, `export *` or dynamic import taking every name),
   `CALL_SITES` (model calls by file and count, each handing pi-ai a `fetch`), `NETWORK_SITES`
   (reaches of the network by file and count, decision 3). Each entry carries its reason. It
   owes nothing, so `ci/kit/owed.ts` is untouched.
2. **Model calls are confirmed by the compiler.** A member named in `CALLS` (pi-ai's model
   calls; the MCP SDK's `createMessage`), read by `.name`, `["name"]` or a destructuring, counts
   only where the compiler resolves it to that package's own declaration; MCP's sampling method
   spelled counts too. In a file that reaches pi-ai or MCP, such a name read on a receiver the
   compiler cannot resolve (`any`, an unresolved import, or an undeclared member that is
   itself `any`) fails, allowed nowhere: type the receiver. A pi-ai object handed to a type of
   our own and called through it is not seen (no flow analysis), named in the guard's header.
   `PI_CALLS` and `PI_NOT_CALLS` are held to the members a `Models`, every built-in `Provider`
   and each adapter the gateway loads have at run time, so a pi-ai bump that adds a member
   fails until it is classified; the adapters (`ADAPTERS`) are held to the catalog's
   `PI_IMPORTS` names ending in `Api`.
3. **The network is found by the isolation kit's own rules** (`isolationProblems`), not a
   copy of them: the runtime's `fetch` and `WebSocket` by its `global` rule (`globalThis.fetch`
   and an alias of the global object count, a member's own `fetch`, `this.#files.fetch` or a
   handler, does not), and a module that opens a connection by its `node:` spelling
   (`cloudflare:sockets`, `undici`, Node's `dgram`, `http`, `http2`, `https`, `net`, `tls`);
   beside them, each name taken of Electron's network (`net`, whose `net.fetch` the computer's
   runner calls, `session`, or every name). The kit's `global` rule no longer counts a type
   (`ws: WebSocket`, `typeof fetch`; a class's `extends` still counts) nor text (a message's
   `type: "fetch"`; `globalThis["fetch"]` still counts): neither reads a global, and without
   it the Workers' `WebSocket` types and the runners' message types were false finds. The
   Workers' counts did not move. The guard uses the kit's `wrapper` and `unwrapped`, now
   exported, rather than its own.
4. **No Worker binds Workers AI**, read from every config, top level and environments, in the
   same guard, so the doors', files' and sandbox's configs are held too.
5. **What a Worker imports as data is not its code.** The first full `npm test -w ci` found 11
   fetches in `sandbox/dist/runner.mjs`: the runner bundle, which the sandbox Worker's build
   writes and `sandbox/src/runner-bytes.ts` imports as bytes (its config's `rules`, `Data`),
   present once a workerd test has built it, absent on a fresh checkout. A build's output, it
   is no source, so the guard drops each file a Worker's `rules` import as data, read from the
   config, never a path of its own; the runner it is built from is our code, read from its
   sources (decision 6). Its first test spelled the bundle's name,
   and CI's `sandbox/guards/template.test.ts` (the bundles' names only in `pair.ts`) caught
   it: the test now proves the glob reading on made-up paths and names no build's file.
6. **The runners are our code** (review 6318701799): the run is the owner's engine, but the
   sandbox's runner (`sandbox/runner/`) and a computer's (`desktop/runner/`) are ours, and
   both reach the network. The guard reads their non-test sources as `vendor-names.test.ts`
   `sources()` does, and `NETWORK_SITES` names each runner reach with its reason: the sandbox
   runner's send (undici's pool under the loader's trust, `send.ts`), the decide hook, an
   install's handed fetch (a shadowing parameter, counted: the kit reads no scopes, and the
   runner's source stays as it is, its bundle's digest the template's pin), the door probe,
   the loopback forwarder's and a probe's local servers, the egress probe's dials and the job
   channel's socket; the computer's runner's `net.fetch`, its link's WebSocket, the decide
   door, the confinement's self-check socket and the helper's pipe.

Mutation proofs, each run once and restored by `sed` (mutation, then what the guard says):

- None, the allowed metered call: passes.
- The owner's `money.ts` imports `createModels` and calls `.stream`: the import not allowed;
  1 model call, 0 allowed; called without a fetch.
- `meter.ts` adds a `completeSimple`, no new import: 2 model calls, 1 allowed; called
  without a fetch.
- `forward.ts` calls `providerFor(...).streamSimple`, no pi-ai import there: 1 model call,
  0 allowed; called without a fetch.
- The owner's `money.ts` fetches `${base}/chat/completions`: 1 reach of the fetch, 0 allowed.
- `forward.ts` adds a fourth fetch: 4 reaches, 3 allowed.
- `meter.ts`'s `run` hands pi-ai `globalThis.fetch`: 1 reach of the fetch there, 0 allowed.
- `meter.ts`'s `run` hands pi-ai no fetch: called without a fetch.
- The doors call `server.createMessage`: 1 model call, 0 allowed.
- The codemode config binds `ai`: `codemode`.

Review round 1's (`no-model-call-guard.mutations2.log` in the work folder):

- The sandbox runner's `core/engine.ts` calls the runtime's fetch: 1 reach, 0 allowed.
- The computer's runner's `device.ts` takes Electron's `net` and calls `net.fetch`: 1 reach
  (`electron's net`), 0 allowed.
- The owner's `money.ts` opens a `new WebSocket(url)`: 1 reach, 0 allowed.
- `meter.ts` imports `cloudflare:sockets`: 1 reach, 0 allowed.
- `meter.ts` calls `complete` on an `any` parameter: a model call's name on a receiver the
  compiler cannot resolve.
- The sandbox runner's `core/engine.ts` imports `undici`: 1 reach, 0 allowed.
- The computer's runner's `layout.ts` imports `https`, bare: 1 reach (`node:https`).
- `ADAPTERS` leaves out `openAIResponsesApi`: the members test fails, the catalog's name
  missing.
- The kit counts a global in a type again: `owner-do.ts`'s 3 and `doors/src/device.ts`'s 2
  `WebSocket` types fail.
- The kit counts a global's name in text again: `relay.ts`'s and `runner.ts`'s message types
  fail.

## Retro-check (Fact 17)

Open PRs at 59d510afc: #6065 (the commitments table: docs and scripts), #6034
(`owner/src/backup.ts`: no fetch, no pi-ai in its diff), #5692 (starter, plugins), #5343 (the
old stack). None touches the gateway, the owner's money or egress, or code mode. Branches being
built, not yet pushed: `untangle/place-app-2` (`doors/app/`, browser pages outside every
bundle), `untangle/limits-guard` (its own ci guard), `untangle/custom-source` (the records, the
gateway, a door): if it adds a pi-ai import or a fetch to the gateway, this guard fails until
its table names the new site with its reason, whichever lands second.

## Owed

- [x] The commitments table's `no-model-call` row moved to `proven-by-test-only`, citing
  `platform/ci/guards/model-calls.test.ts` "finds a model call, a pi-ai value and a network
  reach only where a table allows" (renamed in review round 1, so the whole name fits one
  source line and the cite is whole), decision 3's counts in its log updated and the
  `tasks.md` line naming `untangle/no-model-call-guard` ticked: done in this PR, after #6065
  merged.
