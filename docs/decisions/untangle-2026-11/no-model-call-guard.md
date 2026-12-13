# no-model-call-guard as built (2026-12-13)

`untangle/no-model-call-guard`: a guard that fails when our code that runs (a Worker, a
runner, a computer's app, helper or installer, or a doors page in the owner's browser) makes
a model call of its own or reaches the network where no table allows it (ADR-039 2.2: the
platform makes no model call of its own; every model call is a run of the owner's agent on
the owner's source). It is the proof the commitments table's `no-model-call` row owes
(#6065, `untangle/commitments-table`), whose one test held the gateway's HTTP door alone
(`platform/gateway/test/entry.test.ts` "serves no model call over fetch: /v1/messages is gone
with the in-object loop"). Read at main 59d510afc (#6060).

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
   our code that runs (decision 6). Three tables, each exact (an entry that no longer holds
   fails): `PI_IMPORTS` (the names each file takes of pi-ai, a namespace, default,
   `export *` or dynamic import taking every name), `CALL_SITES` (model calls by file and
   count, each handing pi-ai a `fetch`), `NETWORK_SITES` (reaches of the network by file and
   count, decision 3). Each entry carries its reason. It owes nothing, so `ci/kit/owed.ts` is
   untouched.
2. **Model calls are confirmed by the compiler.** A member named in `CALLS` (pi-ai's model
   calls; the MCP SDK's `createMessage`), read by `.name`, `["name"]` or a destructuring, counts
   only where the compiler resolves it to that package's own declaration; MCP's sampling method
   spelled counts too. In a file that reaches pi-ai or MCP, such a name read on a receiver the
   compiler cannot resolve (`any`, an unresolved import, or an undeclared member that is
   itself `any`) fails, allowed nowhere: type the receiver. A pi-ai object handed to a type of
   our own is a carrier leaving its type (decision 3). `PI_CALLS` and `PI_NOT_CALLS` are held
   to the members a `Models`, every built-in `Provider` and each adapter the gateway loads
   have at run time, so a pi-ai bump that adds a member fails until it is classified; the
   adapters (`ADAPTERS`) are held to the catalog's `PI_IMPORTS` names ending in `Api`.
3. **The network is found by the compiler's types, one mechanism for every path** (review
   6318812816; research section 7 weighs it against the name-based count every path both
   reviews found, and the names needed a patch per path). A reach is an expression (a name, a
   member or key read, a call, a shorthand property's value, an object or array literal, a
   cast (`as`, `<T>`) or `satisfies`; not a type, not a store into a field) whose value is a
   fetch whose body is not read here, called or handed on, a listed opener (`OPENERS`), or a
   value that carries one converted to a type that loses it (below). A cast or `satisfies` is
   read where it is taken, since its own type is what goes on (`viaAny(pool as Dispatcher)`;
   `pool as any` counts once, at `pool`; review 6320109502). A cast counted counts for what
   it wraps, as a literal does, so `pool as unknown as Dispatcher` is one reach, at the outer
   cast (review 6320160255). A fetch is any function that
   takes a URL's text first, answers a `Promise<Response>` (not `any`, nor a promise of `any`:
   Electron's `ipcRenderer.invoke`) and that the runtime's fetch could stand in for (TypeScript's
   `isTypeAssignableTo`): the runtime's (`fetch`, `globalThis.fetch`, `globalThis[("fetch")]`,
   `self["fetch" as const]`), a package's (Electron's `net.fetch`) or one handed to our code
   as a parameter, property or field (`this.#o.fetch`, `relay.fetch`, an install's `fetch`);
   each call of a handed fetch counts where it is. An opener (review 6319050255; research
   section 8) is what opens a connection or sends a request, called, constructed or handed
   on, on whatever value it is reached: made here, handed in, or a package's own (undici's
   global dispatcher, Node's global agent). So a class counts where its construction connects
   (a WebSocket, an event stream, undici's `WebSocketStream`, Node's `http.ClientRequest`),
   and otherwise each function and method that connects or sends: a Worker's socket, a
   page's `sendBeacon`; Node's `net`, `tls`, `http`, `https`, `http2` and `dgram`
   (`connect`, `createConnection`, `request`, `get`, `send`: a socket's connect, an agent's
   `createConnection`, a datagram's send); undici's functions and every dispatcher's
   `request`, `stream`, `pipeline`, `dispatch`, `connect` and `upgrade`; Electron's request,
   WebSocket, window load, downloads, browser open, `preconnect` and `checkForUpdates`.
   `OPENERS` holds each by name within its package or module (`keyOf`), not by a key per
   class: undici's `Agent`, `ProxyAgent`, `Pool`, `Client` and the rest each redeclare
   `dispatch` or `connect` under their own class, so a dispatcher undici adds is held too. A
   dispatcher's construction is none, its methods are, each counted where a call resolves to
   the package's own declaration. An opener is found by the value's type, or by any member of the
   union or intersection it is read on: `p.request` on `p: Dispatcher | Opener`, or on
   `pool as Dispatcher & Opener`, is one property whose declarations are undici's and ours,
   and the guard reads each (`declaredBy`; review 6319695461, research section 10.1).

   A value that carries one (reviews 6319297034, 6319695461 and 6319994863; research sections
   9, 9.1 and 10) counts where it is converted to a type that loses it. The rule, as the code
   holds it:
   - **A carrier** is a type that can open the network (`canOpen`, the one predicate the
     rule asks in `hands`, `escapes` and `calledBack`; review 6320492212): a function that
     opens (an `OPENERS` member, a pi-ai model call, or a fetch that is no binding's: undici's
     `Dispatcher['dispatch']`, which a `compose` interceptor is handed), a type with a member
     that does, or one that holds such a type as a member, an index, a union's or
     intersection's member, a type argument (an array's, a tuple's, a promise's) or a
     function's answer, however deep, an ES private member aside (nothing outside
     its class reaches it): undici's dispatchers, Node's sockets and agents, Electron's
     session, the global object, pi-ai's models. An object or array literal written with one,
     as a member, element or spread however deep (`{ a: [{ pool }] }`), is one too, read as a
     reach expression in its own right (review 6319994863): so `{ pool }` handed to `any`,
     kept as `unknown` or `Record<string, unknown>`, or handed to `console.log`'s `...any[]`
     is a carrier taken so. A literal or cast counted counts for what is written in it,
     once (`writtenIn`): `{ p: pool as unknown as Agent }` handed to `any` is one reach.
   - **The type it is taken as** (`takenAs`), at each expression: a package call's own type
     parameter, where the value is an argument after the first or written in a literal there
     (`Object.assign(ctx, { pool })`'s source, inferred as the value's own type, which says
     nothing of where it went: `loosed`); a cast's (not `as const`); a parameter of ours as
     its declaration types it; else the compiler's contextual type (an argument, a return, an
     initializer, an assignment, a literal's property or element, a method or shorthand
     property's by its name). None where its own type flows on (`const p = pool`), where a
     pattern with no type reads it, at `satisfies`, or where it is awaited.
   - **A conversion that loses it** (`escapes`): the taken type can open nothing
     (`!canOpen`: `any`, `unknown`, `{}`, our `(o: object, h: object) => boolean` for
     `dispatch`), where it is ours, or where the value itself opens (`opensItself`) if it is a
     package's, since a package's type holds what it holds as its own (a `ServerResponse`
     taken as a stream is none); or it lacks one of the value's openers, or holds it as no
     opener (an `EventEmitter` or `Object`, for a value that itself opens; a generic type
     (`generic`) with no bound, a type of ours: `{ request(o): Promise<unknown> }` for an undici
     `Agent`); or it is ours and lacks a member that carries one; or its index signature takes such
     a member as a type that loses it (`Record<string, unknown>` takes `pool` as `unknown`:
     `slotOf`); or a member of ours, a package type's type argument, or an element, index or answer
     loses one in turn; or it is a union with any member the value fits that loses one (every
     member, where it fits none: a callee may narrow to any it fits); or it is a generic type
     (`generic`) whose bound loses one; or a package hands a carrier to a callback of ours, or to a
     function written in place, whose parameter loses it (`calledBack`), a rest parameter taking
     each value from its place on (`(...a: any[]) => void` takes a `Dispatcher[]` as `any`). A
     function written in place and cast is taken as its outermost cast is (`castOuter`), so its own
     parameters are read and the hit names it: `pool.on("connect", ((o, t) => ...) as any)` is `(o:
     any, t: any) => any handed on`, and the cast is no second reach (review 6320219535). A
     package's type is read no deeper than its type arguments, since what it holds it holds as its
     own types. A pair is asked once, and past four levels a carrier counts, the side that misses
     nothing.
   - **An opt-out** (review 6320219535): an `any` or a `never` taken as a type that can open
     or hands a carrier (`canOpen`, `hands`: a `connect` listener, a `compose` interceptor, a
     `Dispatcher` parameter, or, review 6320750238, a type that opens, as `typeof fetch`)
     counts, carrying or not: `pool.on("connect", h)` for `h: any`, or `h as never`, which fits
     every type as `any` does. A `never` counts only where written or cast (`h as never`,
     `h: never`), not where a call answers it: `accountOf(...) ?? fail("closed")`, with
     `fail(): never`, hands nothing on (review 6320894978). And a value that carries nothing
     counts where it is cast down to such a type (`narrows`, review 6320990701's one rule,
     replacing round 14's list of opaque source types): the value's type as written does not fit
     the type taken (a `T` kept as `T | Agent` is no cast, review 6321262833), and the type taken
     fits the value's read as its bound (`boundOf`). The compiler allows that only
     through a cast, whatever the value's type, so it fails closed: a catch's
     `(e as typeof fetch)(url)`, and `object`, `{}`, `Object`, `Function`,
     `{ name: string }` and a `T` cast to `typeof fetch`, each count, with
     no list of types to keep. An `any` fits every type with no cast, so it stays its own
     clause; a `never` too. It is asked at the conversion's top, where the value carries
     nothing: deeper, a function's overloads are paired without their order, so undici's
     `on` listener of three parameters read as narrowed to one of two (`(pool as Dispatcher &
     Opener).request(o)` counted). Opting out of typing where a value opens or a package hands
     a carrier is a reach. A member opens only where it is a
     function or class: a field a pi-ai `Context` holds, named like a model call, opens nothing, so
     `meter.ts`'s `as unknown as Context` is none, and its options' needless `as never` is
     gone, since pi-ai's own options type takes its `fetch`.
   - **Not a conversion**: taken as a type of its own package's that declares each of its
     openers (a `Dispatcher` parameter), it keeps them, each counted where called; a
     `BrowserWindow` taken as Electron's `BaseWindow`, which lacks `loadURL`, is a conversion; cast
     back from `unknown` to `Agent`, its `request` is counted at the call.
   So `send.ts`'s `pool` handed to a function typed by our interface, or `any`, returned as
   that type, stored into such a field, handed to `(p: Dispatcher | { close() })`, or
   assigned into a context by `Object.assign`, is one reach. A generic type's use is walked
   as its declaration and arguments, so the walks end. A generic type itself (a type
   parameter, an indexed access, a conditional: `generic`) is read as its bound, the
   compiler's base constraint (`boundOf`), by every test of a type: what can open or hand
   (`canOpen`, `hands`, both through `within`), narrow (`narrows`) or take (`escapes`) a value
   typed `P extends Dispatcher`, `P["pool"]` or `Deps[K]` is what its bound can (review
   6321147021: `within` walked only unions, intersections and objects, so such a value never
   carried, and `<P extends Dispatcher>(pool: P) => viaAny(pool)`, `(pool as any).request(o)`
   or `console.log("x", { pool })` in the generic counted nothing; a carrier cast to an
   indexed access, `pool as P["f"]`, counted nothing either, since `escapes` read only a type
   parameter taken as its bound). This one rule replaces round 3's
   partial ones. The handed fetch stays, since a function handed on is the same value. The
   `any` file scope goes: an `any` holding a carrier now comes from a counted conversion or
   an untyped load, a carrier typed by a generic included, so a module opener's name on `any`
   is a record's field (`card.request`).
   Not a reach: a function of ours with a body (read where its body is: `trustedFetch`,
   `sendWith(...)`), a binding's fetch (`Fetcher.fetch`, a service or Durable Object stub: a
   Worker of ours; decision 4 holds that no config binds a `Fetcher` that is not) read off a
   value not cast to it, a request handler (it takes a `Request`,
   not a URL), and the object of a member read whose value is no function (`WebSocket.CLOSED`,
   `agent.closed`; a read that is one, `fetch.call`, hands it on). As decision 2 holds a model
   call's name, a network value the compiler never typed fails, allowed nowhere:
   - the runtime's opener (`fetch`, `WebSocket`, `EventSource`, `WebSocketStream`,
     `XMLHttpRequest`, `sendBeacon`) read on an `any` receiver (`(globalThis as any).fetch`, a
     page's undeclared `window.fetch`), or named where nothing declares it (a page's
     `XMLHttpRequest`);
   - a module loaded untyped (`untypedLoad`; review 6319695461, research section 10.3): a
     static import or re-export, not a type's, of a module that resolves to nothing; a call
     of a `require` (Node's, or what `createRequire` makes, known by its type
     `NodeJS.Require` under any name) or an `import()`, whose name is no string literal or
     whose answer is `any`, as every `require`'s is;
   - a carrier's member read by a key that could name an opener (`keyedOpener`:
     `globalThis[name]`, `models[name]`), or an `any` a call answers from one
     (`Reflect.get(globalThis, name)`);
   - a binding's fetch read off a value cast to the binding's type
     (`(globalThis as unknown as Fetcher).fetch`, the review's nit), which could be the
     runtime's.

   Not seen, each a reviewer's, as the guard's header lists them: code in a string (`eval`,
   `new Function`, a module named in code a process runs); a file the compiler does not read
   (a shell script: the installer's `tinyassets-install.sh`); what a process the runner starts
   does; each new caller of a function of ours whose body holds an allowed reach
   (`trustedFetch`, which `forward.ts` hands on), counted once where its body is; what a package
   does with a value its own type keeps; a value thrown, which a `throw` takes as no type
   (counted only where a catch casts it back to a type that can open or hands one, as
   `e as typeof fetch`: a cast to a type of ours, as our `Opener`, or `viaAny(e)`, counts nothing);
   a value of ours that holds a carrier in a member, taken as a package's type that can open nothing
   (`Object`, `EventEmitter`: a `class Tap extends EventEmitter { readonly pool = new Agent() }`
   stored in a field typed `EventEmitter`, its pool then read through `as any`; review 6320686598);
   a member narrowed by a cast of a value that itself carries the network (`x as { pool: Agent;
   f: typeof fetch }` for an `x: { pool: Agent; f: unknown }`), since a cast is read as narrowing
   only at its top (review 6320990701); a member hidden by width, a value whose type omits a
   member a package's type declares optional (one of ours typed `{}` holding a `connect`
   callback, handed as undici's options), which the compiler allows for any object type without
   a cast (round 14's opaque `{}` closed it for the empty type alone);
   a value spread into a call's arguments, which the
   compiler takes as no type (`pool.on(...(args as [string, any]))`); a value a package's own
   declaration types `any`, but a
   call's answer from a carrier; a type predicate or assertion function of ours that narrows a value
   to a type it does not fit (a cast the compiler does not mark as one); a page's HTML and
   navigation; DNS; and an allowed reach retargeted while its count stands.

   **The guard's job is this rule, as written, with an honest list of what it does not see**
   (review 6319994863's closure). A finding outside the stated rule goes to that list, not
   into a new rule, unless it is ordinary code a builder of ours would write that the stated
   rule claims to cover; then the code is brought up to the rule, as round 7's literals were.

   The name-based rule and its round-1 exceptions in the isolation kit are gone: the kit is
   main's but for three exports the guard uses (`wrapper`, `unwrapped`, and `walk`, which
   gains a one-line doc comment). The owner app's pages import one another by the path the
   doors serve them at: the mapping the doors' reads guard compiled with moves to the
   answer-reads kit (`SERVED`), built from `STATIC_PREFIX`, which moves from
   `doors/src/pages.ts` into the contract (`contract/src/identity.ts`, from `identity.json`'s
   `first_party.resource`) so the doors (`pages.ts`, and `guards/app-files.test.ts` since review
   6320750238) and the kit read its one copy (review 6320686598), and this guard compiles with it
   too. The Workers' counts stand but E2B's transport (6: its handed fetch stored, and each call)
   and `meter.ts` (1: its caller's fetch handed to pi-ai).
4. **No Worker binds Workers AI, nor a fetch that is no Worker of ours**, read from every
   config, top level and environments, in the same guard, so the doors', files' and
   sandbox's configs are held too. `NOT_OURS` names the keys: `ai`, and the bindings whose
   `Fetcher` leaves our Workers (`browser`, `dispatch_namespaces`, `mtls_certificates`;
   review 6319994863). None is bound, so decision 3's exemption of a binding's fetch holds,
   and one bound fails here loudly.
5. **What a Worker imports as data is not its code.** The first full `npm test -w ci` found 11
   fetches in `sandbox/dist/runner.mjs`: the runner bundle, which the sandbox Worker's build
   writes and `sandbox/src/runner-bytes.ts` imports as bytes (its config's `rules`, `Data`),
   present once a workerd test has built it, absent on a fresh checkout. A build's output, it
   is no source, so the guard drops each file a Worker's `rules` import as data, read from the
   config, never a path of its own; the runner it is built from is our code, read from its
   sources (decision 6). Its first test spelled the bundle's name,
   and CI's `sandbox/guards/template.test.ts` (the bundles' names only in `pair.ts`) caught
   it: the test now proves the glob reading on made-up paths and names no build's file.
6. **What is read** (reviews 6318701799 and 6318812816): every Worker's bundle; each non-test
   module the compiler reads (`KINDS`: `.ts`, `.mts`, `.cts`, `.tsx`, `.js`, `.mjs`, `.cjs`,
   `.jsx`) under `OUTSIDE`, so not the installer's shell script (decision 3's list): the sandbox's
   runner (`sandbox/runner/`), a computer's app with its page and preload (`desktop/app/`), helper
   (`desktop/helper/`), installer (`desktop/install/`) and runner (`desktop/runner/`), and the
   doors' pages in the owner's browser (`doors/app/`: a call they make to our doors would be
   the platform's); and every module those reach by relative specifiers (`contract/src/device.ts`
   among them), through the kit's `walk`. Not read: operator tools, which run neither on a
   Worker nor on the owner's computer (a computer's build scripts, `desktop/build/`, at a
   release, on CI; the deploy kit, `deploy/`, from a manual workflow; the cutover's importer,
   `import/`, run by an operator in the window) but one an `OUTSIDE` script reaches (the
   installer's release builder reaches `desktop/build/runner.mjs`), tests, and what a Worker
   imports as data (decision 5). `NETWORK_SITES` names each of 39 files' reaches with its
   reason: the Workers' 8, the sandbox runner's 11 (undici's pool under the loader's trust,
   the decide hook, an install's handed fetch, the door and egress probes, the loopback
   forwarder, the job channel, the hook's stdio), the computer's runner's 6 (`net.fetch`
   handed on, the relay's fetch and its socket's lines, the device's handed fetch, the run's
   doors, the link's socket, the hook's stdio), its helper's 1 (the token's poll and each
   relayed fetch) and installer's 3 (an engine's packages, the
   pinned runtime, a release's files and attestation), the app's 7 (its API, sign-in and
   pairing, pages opened in the owner's browser, the window's loads and its folder picker's
   parent window, the link's socket, the helper's local socket) and the doors' 3 pages (calls to the
   doors' own origin; `api.js`'s 3 since round 3, its `WebSocket.CLOSED` and `WebSocket.CONNECTING`
   reads no longer counted). The sandbox runner's egress probe stayed at 5 in round 3: its datagram
   socket's `send` counts where `createSocket` did. Round 5's taint rule (decision 3) adds 15 sites,
   each a value Node types as a socket taken as a stream: the two hook entries' stdin, stdout and
   stderr handed to their commands (6 each, new rows), and a local socket read as lines by the
   egress probe (now 6), the computer's runner's `helped.ts` (2) and the helper (5): 12 and 3.
   Round 6 adds none. Its untyped-load rule found 5 loads, each fixed at its source: the
   owner app's 4 imports by served path, which now resolve (`SERVED`, decision 3), and
   `desktop/build/runner.mjs`'s `createRequire(platform)("esbuild")`, now
   `import * as esbuild from "esbuild"`, the same module from that folder. Round 10's merge of
   main adds 1: #6079's `dialog.showOpenDialog(asking, options)` in `desktop/app/window.ts`
   hands the asking window to Electron as a `BaseWindow`, which lacks `loadURL`, so it counts
   under the rule as written and `NETWORK_SITES` names it (4 to 5). Round 10's own rules add
   none. Round 15's cast rule (decision 3) finds one: the helper's `runner.stdio[3] as Socket`,
   a child's stdio pipe cast down to a network socket. Nothing opened there (the pipe was a
   counted site where it was read as lines), so it is a false count in substance, fixed at its
   source: the pipe is typed as the `Duplex` it is used as, and the helper's count goes from 5
   to 4. Round 16's generic reading (decision 3) adds none: the tree test passes with every
   count as it was. Compiling and
   typing all of it takes 18 to 31 s on a loaded four-core host,
   past the ci/guards medium budget (4 x 3,883 ms), so the tree test is tagged large
   (`ci/classes.ts`), as the doors' answer reads are, and runs in the sizes leg; the probes
   compile one file each, 1 to 4 s.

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

Review round 2's (`no-model-call-guard.mutations3.log`), the network by type: the round-1
rows above re-run under it fail the same way, but the kit's two, now gone (the kit counts
nothing for this guard).

- The app's `account.ts` adds `net.fetch(.../v1/messages)` (the review's case): 2 reaches,
  1 allowed, each `electron:Electron.Net.fetch`.
- The computer's runner's `device.ts` adds `this.#o.fetch(.../v1/messages)` (the review's
  case): 5 reaches, 4 allowed, each `a fetch handed in`.
- The sandbox runner's `send.ts` adds a `poolFetch(u)`: 2 reaches, 1 allowed
  (`undici:fetch`).
- The owner's `money.ts` reads `globalThis[("fetch")]` and `self["fetch" as const]` (the
  review's nit): 2 reaches, 0 allowed.
- A doors page, `doors/app/view.js`, fetches: 1 reach, 0 allowed.
- The app's `main.ts` takes Electron's `net` and calls `net.request`: 1 reach, 0 allowed.
- The owner's `money.ts` calls a fetch handed in as a parameter: 1 reach (`a fetch handed
  in`), 0 allowed.
- The sandbox runner's `core/engine.ts` calls Node's `https.request` (imported as `get`), or
  undici's `request`: 1 reach each, by declaration.
- The guard counts a binding's fetch: the doors' assets and stubs (`pages.ts`, `device.ts`,
  `app.ts`) fail.
- The guard counts a function of ours with a body: `meter.ts`'s `capture` and `replay`,
  E2B's, the runner's `forward.ts` and `probes.ts` fail.
- The guard takes a promise of `any` for a fetch's answer: the app's `preload.cjs`'s 18
  `ipcRenderer.invoke` fail.
- The guard reads the Workers' bundles alone: each `OUTSIDE` entry no longer holds.

Review round 3's (`no-model-call-guard.mutations4.log`), openers by name and unresolved ones:

- The sandbox runner's `send.ts` calls its undici `Agent`'s `request` (the review's case): 2
  reaches, 1 allowed (`undici:Dispatcher.request`).
- `send.ts` dispatches through `getGlobalDispatcher()`, constructed nowhere of ours: 2
  reaches, 1 allowed (`undici:Dispatcher.dispatch`).
- The sandbox runner's `core/engine.ts` builds Node's `http.ClientRequest` (the review's
  case), or opens a socket through `https.globalAgent.createConnection`: 1 reach each.
- The app's `main.ts` checks for updates and preconnects: 2 reaches, 0 allowed.
- A page reads `WebSocket.OPEN`: passes, a constant is no reach.
- The guard counts a constant read off an opener: `api.js`'s 5 against 3.
- The owner's `money.ts` fetches through `(globalThis as any).fetch` (the review's nit), and
  a page opens an `XMLHttpRequest` and fetches off its undeclared `window`: each fails, a
  network opener's name the compiler cannot resolve.
- `send.ts`, which imports undici, reads `request` on an `any` receiver: fails the same way.
- The guard holds the module names on every `any` receiver: the app page's records
  (`card.request`, `record.connect`, 9 reads in `doors/app/app.js`) fail.
- The guard leaves `dispatch` out of undici's names: the network probe misses
  `getGlobalDispatcher().dispatch`.

Review round 5's (`no-model-call-guard.mutations5.log`), a carrier leaving its type:

- The sandbox runner's `send.ts` hands its `Agent` to a new `core/x.ts` function typed by our
  interface, `{ request(o): Promise<unknown> }` (the review's case), or whose parameter is
  `any` (the review's case), returns one from its function as that type, or stores its pool
  into a field of that type: each 2 reaches, 1 allowed (`Agent handed on`).
- undici hands `send.ts`'s `connect` callback its dispatchers as `any`: 2 reaches, 1 allowed.
- `send.ts` returns its `Agent` as `unknown`: 2 reaches, 1 allowed.
- `send.ts` returns its `Agent` as undici's `Dispatcher`: passes, it keeps its openers.
- `send.ts` reads `request` on an `any` that holds no carrier: passes, the file scope gone.
- The owner's `money.ts` fetches through `(globalThis as unknown as Fetcher).fetch` (the
  review's nit): fails "type it", and the global object cast to `unknown` is 1 reach.
- `money.ts` reads the global object by a key through `Reflect.get`: fails "type it".
- The guard counts no carrier leaving its type: the taint probe misses all 9 of its lines.
- The guard lets a type take an opener as none: the probe misses `unknown` and the
  `EventEmitter`.
- The guard reads no callback's parameters: the probe misses undici's `connect` callback.
- The guard looks into no type a carrier holds: the probe misses `IncomingMessage` taken as
  a type of ours without its `socket`.
- The guard reads an ES private member as reachable: the gateway's `Meters`, the egress
  probe's `SocketConn`, and the app's `HelperStore`, `HelperLink` and `RunnerHost` fail.
- The guard trusts a binding's fetch off a cast: the blind probe misses both casts.

Review round 6's (`no-model-call-guard.mutations6.log`), unions, a package's own type
parameter and untyped loads:

- `send.ts` hands its `Agent` to `(p: Dispatcher | { close(): Promise<void> })`, a union
  member of ours it fits that lacks `request`: 2 reaches, 1 allowed (`Agent handed on`).
- `send.ts` calls `request` on `p: Dispatcher | Opener`, `Opener` ours (the review's case):
  2 reaches, 1 allowed (`undici:Dispatcher.request`).
- `send.ts` calls `request` on `pool as Dispatcher & Opener` (the review's case): the same.
- `send.ts` writes `Object.assign(ctx, { pool })` (the review's case), or hands `pool` inside
  a literal's element (`[{ p: pool }]`): 2 reaches, 1 allowed (`Agent handed on`), each.
- `send.ts` loads `require(n)`, `createRequire(import.meta.url)("undici")` or `import(n)`:
  fails "type it", each.
- The guard asks whether every fitting member of a union loses an opener: the taint probe
  misses the union hand-off.
- The guard reads an opener by the value's own type alone: the probe misses the union's and
  the intersection's `request`.
- The guard takes a package call's own type parameter as the value's own type: the probe
  misses `Object.assign`.
- The guard reads no module load: the blind probe misses all five loads.
- The guard keys Node's `require` as `NodeJS.Require` (round 6's first cut): the blind
  probe misses the three `require` calls.

Review round 7's (`no-model-call-guard.mutations7.log`), a literal written with a carrier:

- `send.ts` hands `{ pool }` to a function of ours whose parameter is `any` (the review's
  case), keeps it as `unknown` or as `Record<string, unknown>` (the review's case), returns
  `{ a: [{ pool }] }` as `unknown`, or hands `{ pool }` to `console.log` (the review's
  `...any[]` case): 2 reaches, 1 allowed, each.
- The code-mode Worker binds Browser Rendering: the config test fails, `codemode: browser`.
- The guard reads no literal as a reach: the taint probe misses lines 25 to 29, and line 24
  is counted at `pool` again.
- The guard reads no index signature's type: the probe misses `Record<string, unknown>`.
- The guard counts a counted literal's members again: the probe counts line 24 twice.

Review 6320109502's (`no-model-call-guard.mutations8.log`), a cast or `satisfies` read where
it is taken:

- `send.ts` hands `pool as Dispatcher`, or `{ pool } satisfies { pool: Agent }`, to a
  function of ours whose parameter is `any` (the review's cases): 2 reaches, 1 allowed, each.
- `send.ts` hands `pool as any` to it: 2 reaches, 1 allowed (`Agent handed on`), counted once.
- The guard reads no cast or `satisfies` as a reach: the taint probe misses lines 30 to 32
  (`as`, `satisfies`, `<T>`); line 33 (`as any`) is counted at `pool` either way.

Review 6320160255's (`no-model-call-guard.mutations9.log`), a counted cast covering what it
wraps: the guard climbs no cast in `writtenIn`, and the taint probe counts lines 34
(`pool as unknown as Dispatcher`) and 35 (`{ p: pool as unknown as Agent }`) a second time,
at `pool` taken as `unknown`.

Review 6320219535's (`no-model-call-guard.mutations10.log`), an `any`, `unknown` or `never`
handed where a package hands a carrier:

- `send.ts` hands `pool.on("connect", ...)` a written listener cast `as any` that calls
  `t[0].request` (the review's case), or cast `as unknown as DispatcherEvents["connect"]` (the
  review's case): 2 reaches, 1 allowed, each naming the listener (`(o: any, t: any) => ...
  handed on`).
- `send.ts` hands it a listener typed `any`, a function of ours typed `(...a: any[]) =>
  void`, or an `unknown` cast `as never`; or returns an `any` as a `Dispatcher`: each counted
  (`any`, `never`, or the function's type, `handed on`).
- `send.ts` spreads `args as [any, any]` into `pool.on`: passes, a spread argument is taken
  as no type, and the header names it as not seen.
- The guard counts no `any`, `unknown` or `never` so handed: the taint probe misses lines 39
  (`h: any`) and 40 (`h as never`).
- The guard takes a cast written function as its own cast, not its outermost cast's: the
  probe misses lines 36 (`as any`) and 38 (`as unknown as`).
- The guard reads a rest parameter as one parameter: the probe misses line 41.

Review 6320492212's (`no-model-call-guard.mutations11.log`), a function that opens carries the
network (`canOpen`):

- A new `core/tap.ts` interceptor takes `dispatch` as `any` and sends `/v1/messages` through
  it; `send.ts` composes it onto an `Agent` (the review's case): 2 reaches, 1 allowed
  (`(dispatch: any) => ... handed on`).
- `send.ts` composes `h as any` (the review's case), or an interceptor whose parameter is our
  own `(o: object, h: object) => boolean` (the review's case): 2 reaches, 1 allowed, each.
- `send.ts` throws its pool: passes, a `throw` takes it as no type, named as not seen.
- `canOpen` drops its function branch: the taint probe misses lines 42 (the interceptor typed
  `any`), 45 (our function type) and 47 (the tap pair). Line 43 (`h as any`) stays counted:
  an interceptor hands its handler's upgrade socket too.
- `escapes` asks `any` or `unknown` of the taken type, not `canOpen`: the probe misses line 45.
- `escapes` counts a package's type that can open nothing whatever the value: the tree fails
  on `forwarder.ts`'s `ServerResponse` piped as a stream, which a package's type holds as its
  own.

Review 6320750238's (`no-model-call-guard.mutations13.log`), an opaque value taken as a type
that can open:

- `send.ts` calls a catch's binding cast `as typeof fetch` (the review's case): 2 reaches, 1
  allowed (`unknown handed on`).
- `escapes` counts an `any`, `unknown` or `never` only where taken as a type that hands: the
  taint probe misses line 49 (the catch's cast) and line 42's `any` returned as a `Dispatch`.
- `opening` reads a member named like a model call as one, whatever its type: the tree counts
  `meter.ts`'s `as unknown as Context`.

Review 6320894978's (`no-model-call-guard.mutations14.log`), one definition of opaque, and a
`never` only where written or cast:

- `send.ts` calls a catch's binding cast to `object`, then to `typeof fetch` (the review's
  case): 2 reaches, 1 allowed (`object handed on`).
- `send.ts` answers an `Agent` with `maybe ?? fail("closed")`, `fail(): never` (the review's
  case): passes. With a `never` counted whatever answers it, it fails, 2 reaches, 1 allowed
  (`never handed on`), and the taint probe counts line 51.
- `writtenNever` reads casts only, not a declared `never`: the probe misses line 52.
- `opaque` without `object`: the probe misses lines 53 and 56 (`T extends object`).
- `opaque` without a type parameter: the probe misses lines 55 and 56.
- `opaque` without an object type that has no member, signature or index: the probe misses
  line 54 (`{}`).
- `opaque` reads an empty literal's type as `{}`: the reaches probe counts
  `http.globalAgent.createConnection({})` (line 26).
- `escapes` reads round 13's opaque sources (`any`, `unknown`, `never`): the probe misses lines
  53 to 56.

Review 6320990701's (`no-model-call-guard.mutations15.log`), a cast down counted whatever the
value's type:

- `send.ts` calls a catch's binding cast to `Function`, then to `typeof fetch` (the review's
  case): 2 reaches, 1 allowed (`Function handed on`); cast to `Object`, the same
  (`Object handed on`).
- `escapes` counts no cast down (the rule removed): the taint probe misses lines 49 and 53 to
  59.
- `escapes` asks `narrows` at every depth, not the conversion's top: the probe counts line 23
  (`(pool as Dispatcher & Opener).request(o)`) a second time.
- `narrows` reads a type parameter as itself, not its bound: the probe misses lines 55 and 56.
- The helper casts its runner's stdio pipe to net's `Socket` again: 6 reaches, 4 allowed
  (`Readable | Writable handed on` at the cast, `Socket handed on` where it is read as lines).

Review 6321147021's (`no-model-call-guard.mutations16.log`), a generic type read as its bound
(`boundOf`) by every test of a type:

- M129: a new `core/relay.ts` generic hands its `P extends Dispatcher` to a function of ours
  whose parameter is `any`, which sends `/v1/messages`; `send.ts` calls it with its pool (the
  review's case): fails, `relay.ts` 1 reach, 0 allowed (`P handed on`).
- M130: `send.ts` casts a `P extends Agent` `as any` and calls `request` (the review's case):
  2 reaches, 1 allowed (`P handed on`).
- M131: `send.ts` logs `{ p }` for a `P extends Agent` (the review's case): 2 reaches, 1
  allowed (`{ p: P; } handed on`).
- M132: `send.ts` hands a `D["pool"]` to a function written in place taking `any`: fails,
  `D["pool"] handed on`, and the written call's `any` answer counts as "type it".
- M133: `within` walks a generic type as itself, not its bound (the fix removed): the taint
  probe misses lines 60 to 67.
- M134: `escapes` reads only a type parameter taken as its bound: the probe misses line 68
  (`pool as P["f"]`).
- M135: `narrows` reads only a type parameter as its bound (round 15's line): the probe misses
  line 72 (an unbound `T`'s `T[K]` cast down). Line 70 (`P["f"]` cast down, its bound `object`)
  stays counted: the compiler reads an indexed access by its constraint itself.
- M136: `generic` is a type parameter alone: the probe misses lines 63, 65, 67, 68 and 72.

The tree test passes on the head with every count as it was (the baseline of that log).

Review 6321262833's nits (`no-model-call-guard.mutations16b.log`), round 16b. `narrows` counted
an unbound generic whatever it was taken as, so inside `<T>(x: T)`, `const slot: T | Agent = x`
counted `T handed on` though the compiler takes it with no cast. `narrows` now first asks that
the value's type as written does not fit the type taken, which also stands for round 15's check
that its bound does not (a generic fits wherever its bound does). The probe's line 73 still
counted after that: `defined` dropped `null` and `undefined` from every union, and the compiler
answers a generic member so as `T & {}`, which `T` does not fit, so `escapes`' union branch
asked every member and `narrows(T, Agent)` counted. A union holding a generic member
(`generic`) is now read as written; its `null` or `undefined` member opens nothing.

- M137: `narrows` asks no assignability of the value's type as written: the taint probe counts
  line 73 (`T handed on`).
- M138: `defined` drops `null` and `undefined` from every union again: the probe counts line 73.

The tree test passes on that head with every count as it was.

## Retro-check (Fact 17)

Open PRs at 59d510afc: #6065 (the commitments table: docs and scripts), #6034
(`owner/src/backup.ts`: no fetch, no pi-ai in its diff), #5692 (starter, plugins), #5343 (the
old stack). None touches the gateway, the owner's money or egress, or code mode. Branches being
built, not yet pushed: `untangle/place-app-2` (`doors/app/`, browser pages outside every
bundle), `untangle/limits-guard` (its own ci guard), `untangle/custom-source` (the records, the
gateway, a door): if it adds a pi-ai import or a fetch to the gateway, this guard fails until
its table names the new site with its reason, whichever lands second.

Review round 2, open PRs at main 1eb34e9d2: #6067, #6069, #6070 (`doors/app/app.js`, now read),
#6071, #6072 and #6073. None adds a fetch, an opener or a pi-ai value to a file the guard
reads (each one's non-test diff, read for them).

Review round 3, open PRs at main 32c9b7f2e: #6069, #6072, #6073, #6074, #6075, #6076 (its
`doors/app/app.js` adds copy), #6077 and the older three. None adds an opener under round 3's
rule, an `any` read of an opener's name or a pi-ai value to a file the guard reads.

Review round 5, open PRs at main 32c9b7f2e: the same, and #6078 to #6082, opened since
round 3. Each one's non-test diff was read for a network package, `globalThis`, `as any`,
`: any`, `require(`, a WebSocket, a fetch and an `Agent`. #6079 adds Electron's
`dialog.showOpenDialog(asking, options)` to `desktop/app/window.ts`, a `BrowserWindow` taken
as Electron's own parameter, which keeps its type. None hands a carrier into a type of ours or
`any`. If one does on its next push, this guard fails until its table names the site,
whichever lands second.

Review round 6, open PRs at main e660ecb91: the same but the merged #6073 and #6081, and
#6084 and #6085, opened since. Each one's non-test diff under `platform/` was read for
`require(`, `createRequire`, `import(`, an import by an absolute path, `Object.assign`,
`Dispatcher`, undici and Node's network modules: none has one. #6085 changes the test
budgets (`ci/classes.ts`), which the tree test's `large` tag reads, not its rule.

Review rounds 7 to 10, open PRs at main 5e06ed312 (#6083 and #6084 merged): #6082, #6080,
#6078, #6077, #6075, #6074, #6072, #6069, #6034, #5692 and #5343. Each one's non-test diff
under `platform/` was read for a literal or cast holding a network value, an `any` or
`unknown` handed where a carrier is handed (`as any`, `as unknown`, `as never`, `: any`, an
`.on(` listener, a spread), and a config binding `browser`, `dispatch_namespaces` or
`mtls_certificates`, and each that merges cleanly was merged here uncommitted and the tree test
run on it (`no-model-call-guard.retro10.log`): #6080, #6078, #6075, #6074, #6072 (its
binder's `stub as unknown as BoundStub`, a Durable Object stub, which carries nothing), #6069
and #6034 pass. #6082 and #5692 conflict with main: #6082's `Agent` is our type, and
#5692 changes the starter's files. #6077 merged after (main 224ccdc05): it changes the deploy
kit, which is not read, and the guard passes on the merge. None binds those keys. Round 5's line
read #6079's `dialog.showOpenDialog(asking, options)` as keeping its type; merged into main, it
counts, and this PR names it (decision 6).

Review 6320492212 (`canOpen`), open PRs at main 94a2d93f8 (#6082 merged): #6087, #6086, #6080,
#6078, #6075, #6074, #6069 and #6034 merge cleanly, and the tree test passes on each
(`no-model-call-guard.retro11.log`); #6072 and #5692 conflict with main, and neither diff
composes a dispatcher or names `dispatch`. #6087 changes the gateway's `forward.ts` and E2B's
transport, both read, with no count changed.

Review 6321147021 (a generic type read as its bound), open PRs at main 83ce8e494: #6090,
#6089, #6088, #6086, #6078, #6072, #6069, #6034 and #5692. Each one's non-test diff under
`platform/` was read for a type parameter, an indexed access by a generic key or a conditional
type: only #6072 adds any, in the doors' binder (`K extends Built`, `B extends Binding`, over
bindings, which carry nothing), and the tree test passes on it merged here
(`no-model-call-guard.retro16.log`).

## Owed

- [x] The commitments table's `no-model-call` row moved to `proven-by-test-only`, citing
  `platform/ci/guards/model-calls.test.ts` "finds a model call, a pi-ai value and a network
  reach only where a table allows" (renamed in review round 1, so the whole name fits one
  source line and the cite is whole), decision 3's counts in its log updated and the
  `tasks.md` line naming `untangle/no-model-call-guard` ticked: done in this PR, after #6065
  merged.
