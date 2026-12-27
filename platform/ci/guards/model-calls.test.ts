/**
 * The no-model-call guard (ADR-039 2.2): the platform makes no model call of its own; every
 * model call is a run of the owner's agent on the owner's source. The one model request that
 * leaves a Worker is a sandbox's own, forwarded by the gateway (`gateway/src/forward.ts`).
 *
 * - **The sources** are our code that runs, tests aside: every Worker's bundle (`closure` of
 *   each Worker's `src/`, so a module outside `src/` that a Worker bundles, `sandbox/e2b/`,
 *   is read too); each module the compiler reads (`KINDS`: TypeScript and JavaScript) in
 *   `OUTSIDE`: the sandbox's runner (`sandbox/runner/`), a
 *   computer's app, its page and preload (`desktop/app/`), helper, installer and runner
 *   (`desktop/helper/`, `desktop/install/`, `desktop/runner/`), and the doors' pages in the
 *   owner's browser (`doors/app/`, whose calls to our doors would be the platform's); and every
 *   module those reach by relative specifiers. What a Worker imports as data (its config's
 *   `rules`) is none: the sandbox Worker's is the runner's bundle, built from the runner's
 *   sources, which are read as themselves. Operator tools are none, run neither on a Worker
 *   nor on the owner's computer: a computer's build scripts (`desktop/build/`, at a release,
 *   on CI) but one an `OUTSIDE` script reaches (`desktop/build/runner.mjs`, which the
 *   installer's release builder imports), the deploy kit (`deploy/`, from a manual workflow)
 *   and the cutover's importer (`import/`, run by an operator in the window).
 * - **pi-ai's imports**: each value a file takes of pi-ai, by name (a namespace, default or
 *   `export *` takes every name, `*`). A type import runs nothing.
 * - **Model calls**: each reference to a member that asks a model (`CALLS`: pi-ai's, held to
 *   the members its objects have; MCP's sampling request), found by name and kept only where
 *   the compiler resolves it to that package's own declaration, so `rules.stream` or the
 *   redaction's `stream` is none; the sampling request's method spelled; and in a file that
 *   reaches one of those packages by its loads as `"compiles"` asks them (`LoadQuestion`,
 *   `reachesCalls`), a member of such a name read on a receiver the compiler
 *   cannot resolve (`any`, an unresolved import), which no table allows. A call the guard
 *   allows hands pi-ai a `fetch` of ours, so it reaches no network.
 * - **The network**, by the compiler's types. A reach is an expression (a name, a member or
 *   key read, a call, a shorthand property's value, an object or array literal, a cast
 *   (`as`, `<T>`) or `satisfies`; not a type, nor a store into a field) that is one of three:
 *   1. A function that opens, called or handed on. A fetch whose body is not read here (the
 *      runtime's, `globalThis[("fetch")]`, a package's, Electron's `net.fetch`, or one handed
 *      to our code as a value: a parameter, a property, a field, `this.#o.fetch`), a fetch
 *      being any function that takes a URL's text, answers a `Promise<Response>` and that the
 *      runtime's fetch could stand in for. Or an opener (`OPENERS`, by name in its package or
 *      module), declared by the value's type or by any member of the union or intersection
 *      it is read on (`declaredBy`), on whatever value it is reached: a class whose
 *      construction connects (a WebSocket, an event stream, Node's `http.ClientRequest`), or
 *      else each function or method that connects or sends: a Worker's socket, a page's
 *      beacon, Node's `net`, `tls`, `http`, `https`, `http2` and `dgram` (a socket's
 *      `connect`, an agent's `createConnection`, a datagram's `send`), undici's functions and
 *      every dispatcher's `request`, `stream`, `pipeline`, `dispatch`, `connect` and
 *      `upgrade`, and Electron's request, WebSocket, window load, download, browser open,
 *      preconnect and update check.
 *   2. A conversion: a value whose type can open the network, said to carry it (`canOpen`, the one
 *      predicate the rule asks: a function that opens, an opener a package declares, a pi-ai model
 *      call or a fetch that is no binding's, as undici's `Dispatcher['dispatch']` handed to a
 *      `compose` interceptor; an object with a member that does; or one that holds such a value as
 *      a member, an index, a union's or intersection's member, a type argument (an array's, a
 *      tuple's, a promise's) or a function's answer, however deep, an ES private member aside: an
 *      undici dispatcher, a Node socket or agent, Electron's session, the global object, a pi-ai
 *      models object, a literal written with one, `{ a: [{ pool }] }`; a generic type, a type
 *      parameter, an indexed access or a conditional, read as its bound by every test of a type,
 *      `boundOf`: a `P extends Dispatcher`, a `P["pool"]`), where it is taken as a type
 *      (`takenAs`: a package call's own type parameter, for an argument after the first or a
 *      literal written in one, as `Object.assign`'s source; a cast's; a parameter of ours as
 *      declared; else the contextual type of an argument, a return, an initializer, an assignment
 *      or a literal's member) that loses it (`escapes`): one that can open nothing (`any`,
 *      `unknown`, `{}`, `object`, a function type of ours for `dispatch`; a package's type so only
 *      where the value itself opens, not a `ServerResponse` taken as a stream), or lacks one of its
 *      openers, or holds it as no opener (an `EventEmitter` or `Object`, for a value that itself
 *      opens; a generic type (`generic`) with no bound, a type of ours: `{ request(o):
 *      Promise<unknown> }` for an undici `Agent`); a type of ours that lacks a member which carries
 *      it; an index signature that takes such a member as a type that loses it (`Record<string,
 *      unknown>`); a member of ours, a package type's type argument, or an element, index or answer
 *      that loses one in turn, past four levels any that carries; a union with any member it fits
 *      that loses it (any member, where it fits none); or a callback of ours a package hands one,
 *      or a written function so handed (`calledBack`, a rest parameter taking each from its place
 *      on), one wrapped in casts taken as its outermost cast is (`castOuter`), so its own
 *      parameters are read. None where its own type flows on (`const p = pool`), a pattern with no
 *      type reads it, at `satisfies`, where it is awaited, or where it is taken as a type of its
 *      own package's that declares each of its openers (a `Dispatcher` parameter, not Electron's
 *      `BaseWindow` for a `BrowserWindow`): its openers are counted where called. And, carrying or
 *      not, a value taken as a type that can open or hands a carrier (`canOpen`, `hands`) without
 *      the compiler's check: an `any`, or a `never` written or cast (`h as never`, `h: never`; not
 *      a call's answer, as `maybe ?? fail("closed")`), each of which fits every type
 *      (`pool.on("connect", h)` for an `h: any`, `pool.compose(h as any)`); or a value that carries
 *      nothing cast down to one (`narrows`: the value's type as written does not fit the type
 *      taken, a `T` kept as `T | Agent` being no cast, and the type taken fits the value's read as
 *      its bound), which the compiler allows only through a cast, whatever the value's type: a
 *      catch's `(e as typeof fetch)(url)`, or the same through `object`, `{}`, `Object`,
 *      `Function`, `{ name: string }` or a `T`. Opting out of typing where a value opens or a
 *      package hands one is a reach.
 *   3. A network value the compiler never typed, allowed nowhere ("type it"): the runtime's
 *      opener on an `any` receiver (`(globalThis as any).fetch`, a page's undeclared
 *      `window.fetch`) or undeclared (a page's `XMLHttpRequest`); a module loaded untyped
 *      (`untypedLoad`: an import of a module that resolves to nothing, a `require` (Node's,
 *      or one `createRequire` makes) or `import()` of a name that is no string literal or
 *      answers `any`, as every `require` does); a carrier's member read by a key that could
 *      name an opener (`globalThis[name]`, `models[name]`) or an `any` a call whose body is
 *      not read answers from one (`Reflect.get(globalThis, name)`); and a binding's fetch
 *      read off a value cast to the binding's type (`(globalThis as unknown as Fetcher).fetch`).
 *   A literal or cast counted counts for what is written in it. Not a reach: a function of ours
 *   with a body (read where its body is), a binding's fetch (a Worker or an object of ours:
 *   no config binds one that is not, `NOT_OURS`), and a read of a member that is no
 *   function (`WebSocket.CLOSED`, `agent.closed`).
 * - **Workers AI**: no Worker's config binds `ai`, nor a fetch that is no Worker of ours
 *   (`NOT_OURS`), at top level or in an environment.
 *
 * Each finding is allowed in its file with its reason (`PI_IMPORTS`, `CALL_SITES`,
 * `NETWORK_SITES`), exactly: one no table names fails with its lines, and so does an entry that no
 * longer holds. A provider's host is named nowhere here: a fetch to one read from the source
 * records is found by where the fetch is, and one spelled in code is the vendor-name guard's
 * (`vendor-names.test.ts`). The guard holds the rule above; a finding outside it goes to this list,
 * not into a new rule, unless it is ordinary code a builder of ours would write that the rule
 * claims to cover. What it does not see, each a reviewer's: code in a string (`eval`, `new
 * Function`, a module named in code a process runs); a file the compiler does not read (a shell
 * script: the installer's `tinyassets-install.sh`); what a process the runner starts does (the
 * engine, the owner's own); each new caller of a function of ours whose body holds an allowed reach
 * (`trustedFetch`, which `forward.ts` hands on), counted once where its body is; what a package
 * does with a value its own type keeps; a value thrown, which a `throw` takes as no type (counted
 * only where a catch casts it back to a type that can open or hands one, as `e as typeof fetch`: a
 * cast to a type of ours, as our `Opener`, or `viaAny(e)`, counts nothing); a value of ours that
 * holds a carrier in a member, taken as a package's type that can open nothing (`Object`,
 * `EventEmitter`: a `class Tap extends EventEmitter { readonly pool = new Agent() }` stored in a
 * field typed `EventEmitter`, its pool then read through `as any`); a member narrowed by a cast of
 * a value that itself carries the network (`x as { pool: Agent; f: typeof fetch }` for an `x: {
 * pool: Agent; f: unknown }`), since a cast is read as narrowing only at its top, where the value
 * carries nothing (deeper, a function's overloads are paired without their order, so an `on`
 * listener of three parameters would read as narrowed to one of two); a member hidden by width, a
 * value whose type omits a member a package's type declares optional (one of ours typed `{}`
 * holding a `connect` callback, handed as undici's options), which the compiler allows for any
 * object type without a cast; a value spread into a call's arguments, which the compiler takes as
 * no type (`pool.on(...(args as [string, any]))`); a value a package's own declaration types `any`
 * but a call's answer from a carrier; a type predicate or assertion function of ours that narrows a
 * value to a type it does not fit (a cast the compiler does not mark as one); a page's HTML and
 * navigation (a script or link it loads, a form); DNS (a lookup asks no model); and an allowed
 * reach retargeted while its count stands.
 */
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { googleGenerativeAIApi } from "@earendil-works/pi-ai/api/google-generative-ai.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { createModels } from "@earendil-works/pi-ai/models";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { readFileSync } from "node:fs";
import { extname, join, posix, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readerProgram, SERVED } from "../kit/answer-reads";
import {
  closure, loadsOf, unwrapped, walk, wrapper,
} from "../kit/imports";
import { type Hit, type Site, siteProblems, where } from "../kit/sites";
import { KINDS, parse, platformConfigs, platformFiles, treeFiles, workerSources }
  from "../kit/sources";
import { PLATFORM } from "../paths";
import { workerFolders } from "../wrangler";

const PI_AI = "@earendil-works/pi-ai";

/** pi-ai's API adapters the gateway's catalog takes, by name: each a model call's streams. */
const ADAPTERS: Readonly<Record<string, () => object>> = Object.freeze({
  anthropicMessagesApi, googleGenerativeAIApi, openAICompletionsApi, openAIResponsesApi });

/** pi-ai's members that ask a model, on a `Models`, a `Provider` or an API's streams. */
const PI_CALLS: readonly string[] = Object.freeze([
  "cancelDeferred", "classify", "complete", "completeSimple", "fetchDeferred", "generateImages",
  "stream", "streamDeferred", "streamSimple"]);

/**
 * Every other member of those objects, none of which asks a model: the catalog's reads, the
 * providers' registry, sign-in and credentials, and model-list refreshes.
 */
const PI_NOT_CALLS: readonly string[] = Object.freeze([
  "applyAuth", "beginProviderRefresh", "checkAuth", "checkProviderAuth", "clearProviders",
  "deleteProvider", "filterAllModels", "filterModels", "getAllAvailable", "getAllModels",
  "getAuth", "getAuthenticatedProviders", "getAvailable", "getAvailableOfType", "getModel",
  "getModelOfType", "getModels", "getModelsOfType", "getProvider", "getProviders", "login",
  "logout", "publishProviderModels", "readCredential", "refresh", "refreshModels",
  "requireChatProvider", "requireProvider", "resolveNetworkRefresh", "resolveRefreshCredential",
  "runProviderRefreshPhase", "setProvider", "supersedeProviderRefresh"]);

/** The members that ask a model, by the package that declares them. */
const CALLS: ReadonlyMap<string, readonly string[]> = new Map([
  [PI_AI, PI_CALLS],
  // MCP's sampling: the server asks the connected client's model for a completion.
  ["@modelcontextprotocol/", ["createMessage"]],
]);

/** MCP's sampling request, by its method: a request sent by name asks a model as well. */
const SAMPLING = "sampling/createMessage";

/** The names a file may take of pi-ai, and why. */
interface Taken {
  readonly file: string;
  readonly names: readonly string[];
  readonly reason: string;
}

const PI_IMPORTS: readonly Taken[] = Object.freeze([
  { file: "gateway/src/catalog.ts",
    names: ["anthropicMessagesApi", "builtinProviders", "createProvider",
            "googleGenerativeAIApi", "isModelType", "openAICompletionsApi", "openAIResponsesApi"],
    reason: "builds the provider of a sealed upstream, whose models the gateway lists and " +
            "the meter runs; it calls none of their model calls" },
  { file: "gateway/src/meter.ts", names: ["calculateCost", "createModels"],
    reason: "learns the run's own metered call and reads its answer through pi-ai's adapter " +
            "(`run`, with a fetch of ours), and prices it" },
  { file: "owner/src/money.ts", names: ["calculateCost"],
    reason: "prices a charge from its usage: arithmetic" },
]);

const CALL_SITES: readonly Site[] = Object.freeze([
  { file: "gateway/src/meter.ts", count: 1,
    reason: "`run`'s `streamSimple`, handed its caller's fetch: `learnMeter`'s answers 400 " +
            "having recorded the request, `meteredUsage`'s hands back the provider's answer " +
            "the gateway already holds; neither reaches a network" },
]);

const NETWORK_SITES: readonly Site[] = Object.freeze([
  { file: "doors/src/canary-clock.ts", count: 1, reason: "GitHub's dispatch of the canary" },
  { file: "doors/src/oidc.ts", count: 3,
    reason: "the identity provider's token, keys and revoke endpoints" },
  { file: "doors/src/pager.ts", count: 1, reason: "the founder's pager" },
  { file: "gateway/src/doorbell.ts", count: 2,
    reason: "an MCP Events callback's verification, and a wake rung at the URL the owner " +
            "pasted: their own agent's" },
  { file: "gateway/src/forward.ts", count: 3,
    reason: "the sandbox's admitted call (the run's own), and the sealed key check and reads, " +
            "each a GET" },
  { file: "gateway/src/oauth.ts", count: 2,
    reason: "a source's OAuth token endpoint, and a PKCE key exchange" },
  { file: "gateway/src/meter.ts", count: 1,
    reason: "`run` hands pi-ai its caller's fetch (`capture`, `replay`), which answer from what " +
            "the gateway holds and reach no network" },
  { file: "sandbox/e2b/transport.ts", count: 6,
    reason: "E2B's API and a sandbox's envd: the runtime's fetch, the one handed to the " +
            "transport stored, and its four calls" },
  // The sandbox's runner. A run is the owner's engine; the runner is ours.
  { file: "sandbox/runner/send.ts", count: 1,
    reason: "the runner's send to the egress host, undici's pool under the loader's trust" },
  { file: "sandbox/runner/runner.ts", count: 3,
    reason: "the job channel's local socket, twice, and the forwarder's port on loopback" },
  { file: "sandbox/runner/core/forwarder.ts", count: 3,
    reason: "the send it is handed, stored and passed to the forwarder it opens, and called " +
            "with each run's call on to its door on the egress host" },
  { file: "sandbox/runner/core/decide.ts", count: 4,
    reason: "the decide door: the send handed to `ask`, passed on and called, and the runtime's " +
            "fetch handed in by the hook, for its tools and for an act" },
  { file: "sandbox/runner/core/sync.ts", count: 1, reason: "the sync door, by the send handed in" },
  { file: "sandbox/runner/core/frames.ts", count: 2,
    reason: "the events door: the send handed in, stored and called" },
  { file: "sandbox/runner/core/checks.ts", count: 1,
    reason: "the decide door's tools, by the send handed in" },
  { file: "sandbox/runner/core/install.ts", count: 2,
    reason: "a pinned CLI's package from its lock's registry, by the fetch handed in, passed on " +
            "and called" },
  { file: "sandbox/runner/egress-probe.ts", count: 6,
    reason: "the egress probe's dials: the pinned resolver (UDP), the door and the names E2B " +
            "must refuse (TCP, an IPv6 try, TLS), and the holder's local socket, read as a " +
            "stream for its line" },
  { file: "sandbox/runner/core/hook-main.ts", count: 6,
    reason: "the hook program's stdin, stdout and stderr, the sandbox's and the device's, which " +
            "Node types as sockets, handed to each command as streams: none connects" },
  { file: "sandbox/runner/door-probe.ts", count: 2,
    reason: "the probe's heartbeat by the send handed in, and its MCP `initialize` through the " +
            "loopback forwarder" },
  // A computer's runner, helper and installer.
  { file: "desktop/runner/main.ts", count: 1,
    reason: "Electron's `net.fetch`, each call to the doors by Chromium's network" },
  { file: "desktop/runner/helped.ts", count: 2,
    reason: "the relay's fetch, each call sent up to the helper, which makes it, and the " +
            "helper's local socket read as a stream of lines" },
  { file: "desktop/runner/device.ts", count: 4,
    reason: "the fetch handed in: passed to the device's runs and installs, and called for the " +
            "doors with the device's key and for its report" },
  { file: "desktop/runner/run.ts", count: 4,
    reason: "the events and sync doors by the place's send, and the decide door's tools and a " +
            "check at a run's start by the runtime's fetch" },
  { file: "desktop/runner/link.ts", count: 1,
    reason: "the device's link to its owner's object, a WebSocket to the doors" },
  { file: "desktop/helper/helper.ts", count: 4,
    reason: "the device token's poll, and each fetch the runner relays up: the fetch handed in " +
            "or else the runtime's, each" },
  { file: "desktop/helper/peer.ts", count: 1,
    reason: "a client's accepted local socket, handed to the service tool, which reads its " +
            "peer's audit token and sends nothing (`device-install-macos-signed.md`)" },
  { file: "desktop/install/install.ts", count: 1,
    reason: "an engine's packages from its lock's registry, by the runtime's fetch" },
  { file: "desktop/install/runtime.ts", count: 1, reason: "the pinned Node runtime's download" },
  { file: "desktop/install/verify.ts", count: 6,
    reason: "a release's manifest, attestation and files: the fetch handed in or else the " +
            "runtime's, called and passed to each bounded read" },
  // A computer's app: Electron's main process.
  { file: "desktop/app/account.ts", count: 1, reason: "the app's calls to its doors' API" },
  { file: "desktop/app/pairing.ts", count: 3,
    reason: "the device code's verification page, opened in the owner's browser, its " +
            "token's poll, and its cancel" },
  { file: "desktop/app/signin.ts", count: 2,
    reason: "the authorize page, opened in the owner's browser, and the token exchange" },
  { file: "desktop/app/install.ts", count: 1,
    reason: "the releases page, opened in the owner's browser" },
  { file: "desktop/app/window.ts", count: 5,
    reason: "the page's own files by `net.fetch` of a file URL, its window's load of the app's " +
            "scheme, the sign-in page and the app's resource, opened in the owner's browser, " +
            "and the asking window handed to the system's folder picker as its parent, which " +
            "Electron types as a `BaseWindow` that loads nothing" },
  { file: "desktop/app/link.ts", count: 1,
    reason: "the app's link to its owner's object, Electron's WebSocket" },
  { file: "desktop/app/store.ts", count: 1, reason: "the helper's local socket" },
  // The doors' pages, in the owner's browser: each call is to the doors' own origin.
  { file: "doors/app/api.js", count: 3,
    reason: "the token exchange, each API call, and the agent's socket, a WebSocket" },
  { file: "doors/app/connected.js", count: 1, reason: "a connection's OAuth finish" },
  { file: "doors/app/signed-in.js", count: 1, reason: "the token exchange" },
]);

/** A wrangler module rule's types that import a file as bytes, never run as script. */
const AS_DATA: ReadonlySet<string> = new Set(["Data", "Text", "CompiledWasm"]);

/**
 * The files `worker`'s config imports as data (its `rules`), as patterns over paths from
 * `platform/`: the sandbox Worker's runner bundle, the run's own bytes, built beside it.
 */
function dataFiles(worker: string): RegExp[] {
  const rules = (platformConfigs().get(worker) as
    { rules?: readonly { type: string; globs: readonly string[] }[] } | undefined)?.rules ?? [];
  return rules.filter((rule) => AS_DATA.has(rule.type)).flatMap((rule) => rule.globs)
    .map(globPattern);
}

/** A config's glob as a pattern over a path: a `**` folder spans any folders, `*` no `/`. */
function globPattern(glob: string): RegExp {
  const escaped = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^(?:.*/)?${glob.split("**/").map((part) =>
    part.split("*").map(escaped).join("[^/]*")).join("(?:.*/)?")}$`);
}

/** Every Worker's bundle but its tests and what it imports as data, by path, read once. */
let BUNDLES: ReadonlyMap<string, string> | null = null;
function bundles(): ReadonlyMap<string, string> {
  if (BUNDLES === null) {
    const all = workerSources();
    const found = new Map<string, string>();
    for (const worker of workerFolders()) {
      const data = dataFiles(worker);
      for (const [path, text] of closure(worker, all)) {
        if (!data.some((pattern) => pattern.test(path))) {
          found.set(path, text);
        }
      }
    }
    BUNDLES = found;
  }
  return BUNDLES;
}

/**
 * Our code that runs outside a Worker, by folder from `platform/`, each read whole but its
 * tests: the sandbox's runner; a computer's app (Electron's main process, its page and
 * preload), helper, installer and runner; and the doors' pages, in the owner's browser.
 */
const OUTSIDE: readonly string[] = Object.freeze([
  "sandbox/runner", "desktop/app", "desktop/helper", "desktop/install", "desktop/runner",
  "doors/app"]);

/**
 * Our code that runs, by path from `platform/`: every Worker's bundle, each script in an
 * `OUTSIDE` folder, and every module those reach by relative specifiers (the contract's).
 */
let SOURCES: ReadonlyMap<string, string> | null = null;
function sources(): ReadonlyMap<string, string> {
  if (SOURCES === null) {
    const outside = new Map([...treeFiles(OUTSIDE.map((folder) => `platform/${folder}`))]
      .filter(([path]) => extname(path) in KINDS
                          && !/(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$/.test(path))
      .map(([path, text]) => [path.slice("platform/".length), text] as const));
    const reached = [...walk(outside, [...outside.keys()])]
      .filter(([path]) => extname(path) in KINDS);
    SOURCES = new Map([...bundles(), ...reached]);
  }
  return SOURCES;
}

/**
 * Whether a module `path` reaches by its loads over the files `has` holds, each script's text
 * by `read` (none for a data file), itself among them, names one of `CALLS`' packages, as far
 * as `"compiles"` follows (`LoadQuestion`): a type import can type a member as pi-ai's.
 */
function reachesCalls(path: string, read: (path: string) => string | undefined,
                      has: (path: string) => boolean): boolean {
  const seen = new Set<string>();
  const queue = [path];
  while (queue.length > 0) {
    const at = queue.pop()!;
    const text = read(at);
    if (seen.has(at) || text === undefined) {
      continue;
    }
    seen.add(at);
    if ([...CALLS.keys()].some((name) => text.includes(name))) {
      return true;
    }
    queue.push(...loadsOf(at, text, has, "platform", "compiles").paths);
  }
  return false;
}

/** Each file parsed once, by its path, for as long as its text is the same. */
const PARSED = new Map<string, ts.SourceFile>();
function parsed(path: string, text: string): ts.SourceFile {
  const was = PARSED.get(path);
  if (was?.text === text) {
    return was;
  }
  const file = parse(path, text);
  PARSED.set(path, file);
  return file;
}

const lineOf = (file: ts.SourceFile, node: ts.Node): number =>
  file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;

/** Each value `files` take of the package `pkg`, by name, `*` for every name. */
function taken(files: ReadonlyMap<string, string>, pkg: string): Hit[] {
  const hits: Hit[] = [];
  for (const [path, text] of files) {
    const file = parsed(path, text);
    const take = (node: ts.Node, what: string) => hits.push({ file: path, line: lineOf(file, node),
                                                              what });
    const visit = (node: ts.Node): void => {
      const specifier = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        && node.moduleSpecifier !== undefined && ts.isStringLiteralLike(node.moduleSpecifier)
        ? node.moduleSpecifier.text : null;
      if (specifier === pkg || specifier?.startsWith(`${pkg}/`) === true) {
        if (ts.isImportDeclaration(node)) {
          const clause = node.importClause;
          if (clause === undefined) {
            take(node, "*");
          } else if (!clause.isTypeOnly) {
            if (clause.name !== undefined) {
              take(node, "*");
            }
            const bound = clause.namedBindings;
            if (bound !== undefined && ts.isNamespaceImport(bound)) {
              take(node, "*");
            } else if (bound !== undefined) {
              bound.elements.filter((each) => !each.isTypeOnly)
                .forEach((each) => take(each, (each.propertyName ?? each.name).text));
            }
          }
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
          const clause = node.exportClause;
          if (clause === undefined || ts.isNamespaceExport(clause)) {
            take(node, "*");
          } else {
            clause.elements.filter((each) => !each.isTypeOnly)
              .forEach((each) => take(each, (each.propertyName ?? each.name).text));
          }
        }
      } else if (ts.isCallExpression(node)
                 && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                     || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        const [loaded] = node.arguments;
        if (loaded !== undefined && ts.isStringLiteralLike(loaded)
            && (loaded.text === pkg || loaded.text.startsWith(`${pkg}/`))) {
          take(node, "*");
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return hits;
}

const NAMES: ReadonlySet<string> = new Set([...CALLS.values()].flat());

/** The node naming a member `names` holds, read from an object, or null. */
function memberRead(node: ts.Node, names: ReadonlySet<string>): ts.Node | null {
  if (ts.isPropertyAccessExpression(node) && names.has(node.name.text)) {
    return node.name;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && names.has(node.argumentExpression.text)) {
    return node.argumentExpression;
  }
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name;
    if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && names.has(key.text)) {
      return key;
    }
  }
  return null;
}

/** The package `CALLS` names whose own declaration of a model call `symbol` is, or null. */
function declaringPackage(symbol: ts.Symbol | undefined): string | null {
  for (const declaration of symbol?.declarations ?? []) {
    const path = declaration.getSourceFile().fileName.split("\\").join("/");
    const found = [...CALLS].find(([name, members]) =>
      path.includes(`/node_modules/${name}`) && members.includes(symbol!.name));
    if (found !== undefined) {
      return found[0];
    }
  }
  return null;
}

/** Whether `read` is called with an object that hands it a `fetch`. */
function handsFetch(read: ts.Node): boolean {
  let callee: ts.Node = read.parent;
  while (wrapper(callee.parent)) {
    callee = callee.parent;
  }
  const call = callee.parent;
  return ts.isCallExpression(call) && call.expression === callee
    && call.arguments.map(unwrapped).some((argument) => ts.isObjectLiteralExpression(argument)
      && argument.properties.some((property) =>
        (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property))
        && ts.isIdentifier(property.name) && property.name.text === "fetch"));
}

/** A model call found: the package whose member it is, and whether it is handed a fetch. */
interface Call extends Hit {
  readonly pkg: string;
  readonly handsFetch: boolean;
}

/**
 * A call's `pkg` where the compiler cannot resolve it: its receiver `any` (an unresolved import
 * among them), or the member undeclared and itself `any` (an index signature's).
 */
const UNRESOLVED = "unresolved";

const any = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.Any) !== 0;

/** A program over our code, and what its checker knows of a fetch. */
interface Compiled {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  /** Each of our files, by path from `platform/`, as the program parsed it. */
  readonly files: ReadonlyMap<string, ts.SourceFile>;
  /** The runtime's `typeof fetch`, and the `Promise<Response>` a fetch answers. */
  readonly fetch: ts.Type;
  readonly answer: ts.Type;
}

/** A module of the program's own, which names the runtime's fetch and its answer by type. */
const REFERENCE = "ci/guards/model-calls.reference.ts";
const REFERENCE_TEXT = "export declare const fetched: typeof fetch;\n" +
  "export declare const answer: Promise<Response>;\n";

/**
 * `files` (paths from `platform/`) compiled together, `overlay` read as given, the owner app's
 * scripts importing one another by their served path (`SERVED`).
 */
function compiled(files: ReadonlyMap<string, string>,
                  overlay: Readonly<Record<string, string>> = {}): Compiled {
  const program = readerProgram([...files.keys()], SERVED,
                                { ...overlay, [REFERENCE]: REFERENCE_TEXT });
  const checker = program.getTypeChecker();
  const byPath = new Map(program.getSourceFiles().map((file) =>
    [file.fileName.split("\\").join("/").split("/platform/").pop()!, file]));
  const reference = byPath.get(REFERENCE)!;
  const [fetched, answer] = reference.statements.map((statement) => checker.getTypeAtLocation(
    (statement as ts.VariableStatement).declarationList.declarations[0]!.name));
  const ours = new Map([...files.keys()].map((path) => {
    const file = byPath.get(path);
    if (file === undefined) {
      throw new Error(`${path} is not in the program it was compiled in`);
    }
    return [path, file] as const;
  }));
  return { program, checker, files: ours, fetch: fetched!, answer: answer! };
}

/** Our whole code compiled once, by the first test that asks. */
let TREE: Compiled | null = null;
const tree = (): Compiled => TREE ??= compiled(sources());

/**
 * Each model call in `files`: a member `CALLS` names that the compiler resolves to its
 * package's own declaration, in a file that reaches a `CALLS` package one of such a name read
 * on a receiver it cannot resolve (`UNRESOLVED`), and each spelling of MCP's sampling request.
 */
function modelCalls(files: ReadonlyMap<string, string>, at: Compiled): Call[] {
  const calls: Call[] = [];
  const all = new Map([...sources(), ...files]);
  const { checker } = at;
  // A reached script that is no source (a declaration beside a Worker's `.mjs`): the program's
  // text, else, for a file of the tree, the disk's; else it fails loudly. A file a Worker's
  // config imports as data (`dataFiles`) has no text here, as in `bundles`.
  const data = workerFolders().flatMap(dataFiles);
  const compiler = new Map(at.program.getSourceFiles().map((file) =>
    [posix.relative(PLATFORM.split(sep).join("/"), file.fileName.split(sep).join("/")),
     file.text] as const).filter(([each]) => !/(?:^|\/)(?:\.\.|node_modules)\//.test(each)));
  const textOf = (each: string): string | undefined => {
    if (all.has(each) || !(extname(each) in KINDS)
        || data.some((pattern) => pattern.test(each))) {
      return all.get(each);
    }
    if (compiler.has(each)) {
      return compiler.get(each);
    }
    if (!platformFiles().has(each)) {
      throw new Error(`${each} is reached, but no source, program or file of the tree holds it`);
    }
    return readFileSync(join(PLATFORM, each), "utf8");
  };
  for (const [path, file] of at.files) {
    if (!files.has(path)) {
      continue;
    }
    const reaches = reachesCalls(path, textOf, (each) => all.has(each) || compiler.has(each)
                                                       || platformFiles().has(each));
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) && node.text === SAMPLING) {
        calls.push({ file: path, line: lineOf(file, node), what: SAMPLING, pkg: "sampling",
                     handsFetch: false });
      }
      const read = memberRead(node, NAMES);
      if (read !== null) {
        const name = (read as ts.Identifier | ts.StringLiteral).text;
        const receiver = ts.isBindingElement(node) ? node.parent
          : (node as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression;
        const symbol = ts.isBindingElement(node)
          ? checker.getTypeAtLocation(receiver).getProperty(name)
          : checker.getSymbolAtLocation(read);
        const pkg = declaringPackage(symbol);
        if (pkg !== null) {
          calls.push({ file: path, line: lineOf(file, read), what: symbol!.name, pkg,
                       handsFetch: handsFetch(read) });
        } else if (reaches && (any(checker.getTypeAtLocation(receiver))
                   || (symbol === undefined && any(checker.getTypeAtLocation(node))))) {
          calls.push({ file: path, line: lineOf(file, read), what: name, pkg: UNRESOLVED,
                       handsFetch: false });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return calls;
}

/** The runtime's openers that are no fetch, by name: what a page or a Worker opens. */
const RUNTIME_OPENERS = ["WebSocket", "EventSource", "WebSocketStream", "XMLHttpRequest",
  "sendBeacon"];

/** What Node's network modules open or send by: a function, or a method on any object. */
const NODE_OPENERS = ["connect", "createConnection", "request", "get", "send", "ClientRequest"];

/** undici's (and its types' copy in Node): each function, and each dispatcher's method. */
const UNDICI_OPENERS = ["fetch", "request", "stream", "pipeline", "dispatch", "connect",
  "upgrade", "WebSocket", "EventSource", "WebSocketStream"];

/**
 * The network's openers that are no fetch, by declaration (`keyOf`): a declaration under a
 * scope here whose own name is one of the scope's. Each is what opens a connection or sends a
 * request, matched on whatever value it is reached (made here, handed in, or a package's own:
 * undici's global dispatcher, Node's global agent): a class whose construction connects (a
 * WebSocket, an event stream, Node's hand-built request), or else each function and method
 * that connects or sends (undici's dispatchers, which redeclare `dispatch` or `connect` each
 * under its own class, Node's sockets and agents, a datagram's send). By name in a scope, so a
 * dispatcher a package adds is one too. A fetch needs no row: its type says it (`fetchLike`).
 */
const OPENERS: ReadonlyMap<string, readonly string[]> = new Map([
  // The runtime's (a Worker's, a page's, Node's), and a Worker's socket.
  ["@cloudflare/workers-types:", [...RUNTIME_OPENERS, "_connect"]],
  ["@types/node:", RUNTIME_OPENERS],
  ...["net", "tls", "http", "https", "http2", "dgram"]
    .map((module) => [`@types/node:${module}.`, NODE_OPENERS] as const),
  ["undici:", UNDICI_OPENERS],
  ["undici-types:", UNDICI_OPENERS],
  // Electron's, beside `net.fetch` and a session's fetch: a request, a window's load, a
  // download, a page opened in the owner's browser, a connection made ahead, an update check.
  ["electron:", ["request", "WebSocket", "loadURL", "downloadURL", "createInterruptedDownload",
                 "openExternal", "preconnect", "checkForUpdates"]],
]);

/** Whether `key` (`keyOf`) declares an opener (`OPENERS`). */
const opens = (key: string): boolean => [...OPENERS].some(([scope, names]) =>
  key.startsWith(scope)
  && names.includes(key.slice(Math.max(key.lastIndexOf("."), key.lastIndexOf(":")) + 1)));

/** The type of Node's `require` (`keyOf`): `require` itself, and what `createRequire` makes. */
const REQUIRE = "@types/node:module.NodeJS.Require";

/**
 * The config keys that bind what is no Worker or object of ours: Workers AI (a model call),
 * and a `Fetcher` whose fetch leaves (Browser Rendering's, a dispatch namespace's Workers for
 * Platforms, an mTLS certificate's). None is bound, so every binding's fetch is ours.
 */
const NOT_OURS = Object.freeze(["ai", "browser", "dispatch_namespaces", "mtls_certificates"]);

/**
 * A binding's fetch (a service's, a Durable Object stub's): it reaches a Worker or an object of
 * ours, whose own reaches are read.
 */
const BINDINGS: readonly string[] = Object.freeze(["@cloudflare/workers-types:Fetcher.fetch"]);

/** What a reach is called where it is a fetch of ours: a value handed in, whose body is not. */
const HANDED = "a fetch handed in";

/** Whether `expression` reads a binding's fetch (`BINDINGS`), by the member it names. */
function bound(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  const named = ts.isPropertyAccessExpression(expression) ? expression.name
    : ts.isElementAccessExpression(expression) ? expression.argumentExpression : expression;
  return (checker.getSymbolAtLocation(named)?.declarations ?? [])
    .some((each) => BINDINGS.includes(keyOf(each) ?? ""));
}

/**
 * Whether `receiver`'s type was reached through a cast (`x as T`, `<T>x`), directly or by a
 * constant one initializes: a binding's fetch is a binding's only where it was not.
 */
function cast(receiver: ts.Expression, checker: ts.TypeChecker): boolean {
  let inner: ts.Expression = receiver;
  while (ts.isParenthesizedExpression(inner) || ts.isNonNullExpression(inner)) {
    inner = inner.expression;
  }
  if (ts.isAsExpression(inner) || ts.isTypeAssertionExpression(inner)) {
    return true;
  }
  const declaration = ts.isIdentifier(inner)
    ? checker.getSymbolAtLocation(inner)?.valueDeclaration : undefined;
  return declaration !== undefined && ts.isVariableDeclaration(declaration)
    && declaration.initializer !== undefined && cast(declaration.initializer, checker);
}

/**
 * Where `declaration` is declared outside our code: its package (TypeScript's own for its
 * libraries) and the names that enclose it, a module's without `node:`
 * (`@types/node:net.Socket.connect`); null where it is ours.
 */
function keyOf(declaration: ts.Node): string | null {
  const file = declaration.getSourceFile().fileName.split("\\").join("/");
  const at = file.lastIndexOf("/node_modules/");
  if (at < 0) {
    return null;
  }
  const [scope = "", name = ""] = file.slice(at + "/node_modules/".length).split("/");
  const names: string[] = [];
  for (let node: ts.Node = declaration; !ts.isSourceFile(node); node = node.parent) {
    const named = (node as { name?: ts.Node }).name;
    if (named !== undefined && (ts.isIdentifier(named) || ts.isStringLiteral(named))
        && (ts.isModuleDeclaration(node) || ts.isClassDeclaration(node)
            || ts.isInterfaceDeclaration(node) || ts.isFunctionDeclaration(node)
            || ts.isMethodDeclaration(node) || ts.isMethodSignature(node)
            || ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)
            || ts.isVariableDeclaration(node) || ts.isTypeAliasDeclaration(node))
        && named.text !== "global") {
      names.unshift(named.text.replace(/^node:/, ""));
    }
  }
  return `${scope.startsWith("@") ? `${scope}/${name}` : scope}:${names.join(".")}`;
}

/** Whether `node` is a function of ours with a body, which the guard reads itself. */
const withBody = (node: ts.Node): boolean => (ts.isFunctionDeclaration(node)
  || ts.isMethodDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)
  || ts.isGetAccessorDeclaration(node)) && node.body !== undefined;

/**
 * Whether `expression` names, or calls, a function of ours whose body the guard reads: one
 * declared with a body, or a constant or property that one initializes. A fetch it builds or
 * calls is found in that body.
 */
function oursWithBody(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  const named = ts.isCallExpression(expression) ? unwrapped(expression.expression) : expression;
  const at = ts.isPropertyAccessExpression(named) ? named.name
    : ts.isElementAccessExpression(named) ? named.argumentExpression : named;
  const symbol = ts.isShorthandPropertyAssignment(at.parent)
    ? checker.getShorthandAssignmentValueSymbol(at.parent) : checker.getSymbolAtLocation(at);
  const own = symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol) : symbol;
  return (own?.declarations ?? []).some((each) => keyOf(each) === null && (withBody(each)
    || ((ts.isVariableDeclaration(each) || ts.isPropertyAssignment(each)
         || ts.isPropertyDeclaration(each)) && each.initializer !== undefined
        && withBody(unwrapped(each.initializer)))));
}

/** Whether `node` is what an assignment stores into (`this.#send = send`): no reach itself. */
const stored = (node: ts.Node): boolean => ts.isBinaryExpression(node.parent)
  && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;

/**
 * Whether `node` is the object of a member read whose value is no function
 * (`WebSocket.CLOSED`): no reach itself. One that is (`fetch.bind`) hands it on.
 */
const readFrom = (node: ts.Node, checker: ts.TypeChecker): boolean =>
  (ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent))
  && node.parent.expression === node
  && checker.getTypeAtLocation(node.parent).getCallSignatures().length === 0;

/**
 * Whether `type` is a fetch: a function that takes a URL's text first, answers a
 * `Promise<Response>` (not `any`, nor a promise of `any`: an IPC call is none), and that the
 * runtime's fetch could stand in for.
 */
function fetchLike(type: ts.Type, at: Compiled): boolean {
  const callable = at.checker.getNonNullableType(type);
  return callable.getCallSignatures().some((signature) => {
    const [first] = signature.getParameters();
    const answer = signature.getReturnType();
    return first !== undefined && !any(answer) && !any(at.checker.getAwaitedType(answer) ?? answer)
      && at.checker.isTypeAssignableTo(answer, at.answer)
      && at.checker.isTypeAssignableTo(at.checker.getStringType(),
                                       at.checker.getTypeOfSymbol(first));
  }) && at.checker.isTypeAssignableTo(at.fetch, callable);
}

/** Whether `node` is in a type, which runs nothing: a class's `extends` runs, so is none. */
function inType(node: ts.Node): boolean {
  for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (ts.isExpressionWithTypeArguments(at)) {
      return !(ts.isHeritageClause(at.parent) && at.parent.token === ts.SyntaxKind.ExtendsKeyword
               && !ts.isInterfaceDeclaration(at.parent.parent));
    }
    if (ts.isTypeNode(at)) {
      return true;
    }
  }
  return false;
}

/** Whether the identifier `node` names what a declaration declares, or what an import takes. */
function declared(node: ts.Identifier): boolean {
  const parent = node.parent as ts.Node & { name?: ts.Node; propertyName?: ts.Node };
  return (parent.name === node || parent.propertyName === node)
    && !ts.isPropertyAccessExpression(parent) && !ts.isShorthandPropertyAssignment(parent);
}

/** Whether every declaration of `member` is ours. */
const ours = (member: ts.Symbol): boolean =>
  (member.declarations ?? []).every((each) => keyOf(each) === null);

/** `opening`'s answer for each member, by the member. */
const OPENING = new WeakMap<ts.Symbol, boolean>();

/**
 * Whether `member` opens: a function or class (a member named so that is neither, as one a pi-ai
 * `Context` holds, opens nothing) that is an opener (`OPENERS`), a package's fetch that is no
 * binding's, or a model call (`CALLS`), whose package reaches the network itself unless handed a
 * fetch of ours.
 */
function opening(member: ts.Symbol, at: Compiled): boolean {
  const known = OPENING.get(member);
  if (known !== undefined) {
    return known;
  }
  const type = at.checker.getNonNullableType(at.checker.getTypeOfSymbol(member));
  const answer = (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0)
    && (declaringPackage(member) !== null || (member.declarations ?? []).some((each) => {
      const key = keyOf(each);
      return key !== null && !BINDINGS.includes(key) && (opens(key) || fetchLike(type, at));
    }));
  OPENING.set(member, answer);
  return answer;
}

/**
 * `type` without `null` and `undefined`, where it is a union with no generic member (`generic`):
 * the compiler's own answer for a generic is the intersection `T & {}`, which a `T` does not fit
 * (`T | Agent` would lose the `T` a value of it fits), so such a union is read as written, its
 * `null` or `undefined` member opening nothing.
 */
const defined = (type: ts.Type, checker: ts.TypeChecker): ts.Type =>
  type.isUnion() && !type.types.some(generic) ? checker.getNonNullableType(type) : type;

/**
 * Whether `type` is generic: a type parameter (`P extends Dispatcher`), an indexed access
 * (`P["pool"]`, `Deps[K]`), a conditional or a substitution type, which the compiler types a
 * value by inside a generic function but which holds nothing of its own.
 */
const generic = (type: ts.Type): boolean =>
  (type.flags & ts.TypeFlags.InstantiableNonPrimitive) !== 0;

/**
 * `type` read as its bound where it is generic (`generic`): the compiler's base constraint, the
 * type every value of it fits (`Dispatcher` for a `P extends Dispatcher`, `Agent` for its
 * `P["pool"]`), or undefined where it has none (an unbound `T`); else `type`. The one reading of
 * a generic type: what can open (`canOpen`), hand (`hands`), narrow (`narrows`) or take
 * (`escapes`) a value of it is what its bound can.
 */
const boundOf = (type: ts.Type, checker: ts.TypeChecker): ts.Type | undefined =>
  generic(type) ? checker.getBaseConstraintOfType(type) : type;

/** Each type `type` takes as an argument (`Promise<Agent>`) or answers (`() => Agent`). */
function inner(type: ts.Type, checker: ts.TypeChecker): ts.Type[] {
  const references = (type.flags & ts.TypeFlags.Object) !== 0
    && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0
    ? checker.getTypeArguments(type as ts.TypeReference) : [];
  return [...references, ...[...type.getCallSignatures(), ...type.getConstructSignatures()]
    .map((signature) => signature.getReturnType())];
}

/** The value type of each index signature of `type`, by text and then by number. */
const indexed = (type: ts.Type, checker: ts.TypeChecker): (ts.Type | undefined)[] =>
  [ts.IndexKind.String, ts.IndexKind.Number].map((kind) => checker.getIndexTypeOfType(type, kind));

/**
 * The members of `type` a value of it can be read by: all but an ES private one (`#socket`),
 * which nothing outside its class reaches, and whose uses inside it are read where they are.
 * TypeScript's `private` is reached through `any`, so it is kept.
 */
const readable = (type: ts.Type, checker: ts.TypeChecker): ts.Symbol[] =>
  checker.getPropertiesOfType(type).filter((member) => !(member.declarations ?? [])
    .some((each) => (each as { name?: ts.Node }).name?.kind === ts.SyntaxKind.PrivateIdentifier));

/** Each type a value of `type` holds: its members', its index signatures', and `inner`'s. */
const held = (type: ts.Type, checker: ts.TypeChecker): ts.Type[] => [
  ...readable(type, checker).map((member) => checker.getTypeOfSymbol(member)),
  ...indexed(type, checker).filter((each) => each !== undefined), ...inner(type, checker)];

/**
 * Whether `type`, or a type a value of it holds however deep (`held`), is one `local` finds,
 * by the answers in `known`: a walk, with no recursion (the packages' types run deep), that
 * keeps its answer for `type`, and when it is no, for every type it walked (each holds only
 * what it walked, or a type already known to be no). A generic type's use is walked as its
 * declaration and its type arguments, so the walk ends: each use is a new type, the
 * declarations are finite. A generic type (`generic`: a `P extends Dispatcher`, a `P["pool"]`)
 * is walked as its bound (`boundOf`), as every test of a type reads it.
 */
function within(type: ts.Type, known: WeakMap<ts.Type, boolean>,
                local: (type: ts.Type) => boolean, checker: ts.TypeChecker): boolean {
  const walked = new Set<ts.Type>();
  const waiting = [type];
  let found = false;
  for (let each = waiting.pop(); each !== undefined && !found; each = waiting.pop()) {
    const bound = boundOf(each, checker);
    if (bound !== each) {
      waiting.push(...(bound === undefined ? [] : [bound]));
    } else if (each.isUnionOrIntersection()) {
      waiting.push(...each.types);
    } else if ((each.flags & ts.TypeFlags.Object) !== 0 && !walked.has(each)) {
      const answer = known.get(each);
      const target = ((each as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0
        ? (each as ts.TypeReference).target : each;
      if (answer === undefined && target !== each) {
        walked.add(each);
        waiting.push(target, ...checker.getTypeArguments(each as ts.TypeReference));
      } else if (answer === undefined) {
        walked.add(each);
        found = local(each);
        waiting.push(...held(each, checker));
      } else {
        found = answer;
      }
    }
  }
  if (found) {
    known.set(type, true);
  } else {
    walked.forEach((each) => known.set(each, false));
  }
  return found;
}

/** `canOpen`'s answer for each type, by the type. */
const OPENS = new WeakMap<ts.Type, boolean>();

/**
 * Whether a value of `type` can open the network (carries it): a function that opens (one a
 * package declares as an opener or a model call, `opening`: undici's `Dispatcher['dispatch']`,
 * or a fetch that is no binding's, `fetchLike`), an object with a member that opens (undici's
 * dispatchers, Node's sockets and agents, Electron's sessions and windows, the global object,
 * pi-ai's models), or one that holds such a value however deep (`held`: a member, an index
 * signature's value, a union's or intersection's member, a type argument, as an array's, a
 * tuple's or a promise's, or a function's answer); a generic type as its bound (`boundOf`: a
 * `P extends Dispatcher` carries). The one predicate the conversion rule asks.
 */
const canOpen = (type: ts.Type, at: Compiled): boolean =>
  within(type, OPENS, (each) => opensItself(each, at), at.checker);

/**
 * Whether a value of `source` taken as `target` is narrowed unchecked, a cast down: `source` does
 * not fit `target` as written (a value the compiler takes with no cast is narrowed by nothing: a
 * `T` kept as `T | Agent`), and `target` fits `source` read as its bound (`boundOf`; one with
 * none, a `T` or a `T[K]` of an unbound `T`, as `unknown`): `unknown`, `object`, `{}`, `Object`,
 * `Function` or `{ name: string }` cast to `typeof fetch`. The compiler lets no value narrow so but
 * through a cast, so this is where a value the guard was not shown comes back as one that opens.
 */
function narrows(source: ts.Type, target: ts.Type, checker: ts.TypeChecker): boolean {
  const from = boundOf(source, checker);
  return !checker.isTypeAssignableTo(source, target)
    && (from === undefined || checker.isTypeAssignableTo(target, from));
}

/**
 * Whether `expression`'s `never` is written: a cast to it (`h as never`) or a name or member
 * declared so (`(h: never) => ...`), not a call's answer (`maybe ?? fail("closed")`) or a
 * narrowing's, which hand nothing on.
 */
function writtenNever(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  let node = expression;
  while (ts.isParenthesizedExpression(node)) {
    node = node.expression;
  }
  if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
    return (checker.getTypeFromTypeNode(node.type).flags & ts.TypeFlags.Never) !== 0;
  }
  if (ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
    return writtenNever(node.expression, checker);
  }
  const named = ts.isPropertyAccessExpression(node) ? node.name
    : ts.isElementAccessExpression(node) ? node.argumentExpression : node;
  const found = checker.getSymbolAtLocation(named);
  const symbol = found !== undefined && (found.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(found) : found;
  return symbol !== undefined
    && (checker.getTypeOfSymbol(symbol).flags & ts.TypeFlags.Never) !== 0;
}

/** `canOpen` before it looks into what a value holds: a function or an object that opens. */
function opensItself(type: ts.Type, at: Compiled): boolean {
  const symbol = type.getSymbol();
  const bound = (symbol?.declarations ?? []).some((declaration) => {
    const key = keyOf(declaration);
    return key !== null && BINDINGS.includes(key);
  });
  return at.checker.getPropertiesOfType(type).some((member) => opening(member, at))
    || (type.getCallSignatures().length > 0 && !bound
        && ((symbol !== undefined && opening(symbol, at)) || fetchLike(type, at)));
}

/** `hands`' answer for each type, by the type. */
const HANDERS = new WeakMap<ts.Type, boolean>();

/**
 * Whether a value of `type` hands what can open the network (`canOpen`) to a function it is
 * given: one of its signatures, or of one it holds however deep, takes such a value (undici's
 * `connect` listener, a `compose` interceptor handed `dispatch`, a handler's method).
 */
const hands = (type: ts.Type, at: Compiled): boolean => within(type, HANDERS, (each) =>
  [...each.getCallSignatures(), ...each.getConstructSignatures()].some((signature) =>
    signature.getParameters().some((parameter) =>
      canOpen(at.checker.getTypeOfSymbol(parameter), at))), at.checker);

/**
 * Whether a value of `source` taken as `target` leaves the network's type: where one of its openers
 * could no longer be called but through a cast from a type that carries nothing, so unseen. That is
 * where `target` can open nothing (`canOpen`: `any`, `unknown`, `{}`, `object`, a function type of
 * ours for undici's `dispatch`; a package's type only where `source` itself opens, `opensItself`,
 * as a package's type holds what it holds as its own), lacks a member that opens on `source`, or
 * holds it as one that does not (`Object` or an `EventEmitter`, for a `source` that itself opens:
 * one of ours that holds a carrier only in a member is not seen so; a generic type with no bound,
 * our `{ request(o): Promise<unknown> }` for an undici `Agent`); where a type of ours lacks a
 * member that carries it, or an index signature takes one as a type that loses it; where a member
 * that carries it, a type argument or an answer is taken so; or where a function of ours is handed
 * one (`calledBack`). Into a type of its own package's that declares each of its openers (a
 * `Dispatcher` parameter) a value keeps them, found where they are called, and a package's type is
 * read no deeper than its type arguments: what it holds, it holds as its own types. An `any` or a
 * `never` leaves wherever it is taken as a type that can open or hands a carrier (`canOpen`,
 * `hands`), and a value that carries nothing where it is cast down to one (`narrows`), asked at the
 * conversion's top: opting out of typing where a value opens or a package hands one. Into a union
 * it leaves where any member it fits loses it (any member, where it fits none). A pair is asked
 * once (`asked`), and one nested past `DEEPEST` counts where it carries the network, the side that
 * misses nothing.
 */
function escapes(source: ts.Type, target: ts.Type, at: Compiled,
                 asked = new Map<ts.Type, Set<ts.Type>>(), depth = 0): boolean {
  const { checker } = at;
  const from = defined(source, checker);
  const into = defined(target, checker);
  if (from === into || asked.get(from)?.has(into)) {
    return false;
  }
  asked.set(from, (asked.get(from) ?? new Set<ts.Type>()).add(into));
  if (from.isUnion()) {
    return from.types.some((each) => escapes(each, into, at, asked, depth));
  }
  if ((from.flags & (ts.TypeFlags.Any | ts.TypeFlags.Never)) !== 0) {
    return canOpen(into, at) || hands(into, at);
  }
  const carrying = canOpen(from, at);
  if (depth === 0 && !carrying && (canOpen(into, at) || hands(into, at))
      && narrows(from, into, checker)) {
    return true;
  }
  if (!carrying && !hands(into, at)) {
    return false;
  }
  if (depth > DEEPEST) {
    return carrying;
  }
  if (into.isUnion()) {
    const fits = into.types.filter((each) => checker.isTypeAssignableTo(from, each));
    return (fits.length > 0 ? fits : into.types)
      .some((each) => escapes(from, each, at, asked, depth));
  }
  if (generic(into)) {
    const bound = boundOf(into, checker);
    return bound === undefined ? carrying : escapes(from, bound, at, asked, depth);
  }
  if ((into.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Object
                     | ts.TypeFlags.Intersection | ts.TypeFlags.NonPrimitive)) === 0) {
    return false;
  }
  const package_ = theirs(into);
  if (carrying && !canOpen(into, at) && (!package_ || opensItself(from, at))) {
    return true;
  }
  if (calledBack(from, into, at, asked, depth)
      || (carrying && readable(from, checker).some((own) => {
        const kept = checker.getPropertyOfType(into, own.name);
        const slot = kept === undefined ? slotOf(into, own.name, checker) : undefined;
        const mine = checker.getTypeOfSymbol(own);
        return opening(own, at) ? kept === undefined || !opening(kept, at)
          : kept === undefined && (slot !== undefined
            ? escapes(mine, slot, at, asked, depth + 1) : !package_ && canOpen(mine, at));
      }))) {
    return true;
  }
  const pairs = (froms: readonly (ts.Type | undefined)[],
                 intos: readonly (ts.Type | undefined)[]): boolean =>
    froms.some((each, i) => intos.some((kept, j) => each !== undefined && kept !== undefined
      && (froms.length !== intos.length || i === j)
      && escapes(each, kept, at, asked, depth + 1)));
  return checker.getPropertiesOfType(into).some((kept) => {
    const own = checker.getPropertyOfType(from, kept.name);
    if (own === undefined || opening(own, at)) {
      return false;
    }
    const [mine, taken] = [checker.getTypeOfSymbol(own), checker.getTypeOfSymbol(kept)];
    return package_ ? ours(own) && calledBack(mine, taken, at, asked, depth + 1)
      : escapes(mine, taken, at, asked, depth + 1);
  }) || (package_ ? pairs(typeArguments(from, checker), typeArguments(into, checker))
    : pairs(inner(from, checker), inner(into, checker))
      || pairs(indexed(from, checker), indexed(into, checker)));
}

/**
 * The type `type`'s index signature takes a member named `name` as (`Record<string, unknown>`
 * takes `pool` as `unknown`), or undefined where none takes it.
 */
const slotOf = (type: ts.Type, name: string, checker: ts.TypeChecker): ts.Type | undefined =>
  (/^\d+$/.test(name) ? checker.getIndexTypeOfType(type, ts.IndexKind.Number) : undefined)
    ?? checker.getIndexTypeOfType(type, ts.IndexKind.String);

/** How deep `escapes` follows members, type arguments and answers before it counts. */
const DEEPEST = 4;

/** Whether `type` is declared by a package (the runtime's and TypeScript's lib among them). */
function theirs(type: ts.Type): boolean {
  const reference = ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0;
  const symbol = type.aliasSymbol
    ?? (reference ? (type as ts.TypeReference).target.getSymbol() : type.getSymbol());
  const declarations = symbol?.declarations ?? [];
  return declarations.length > 0 && declarations.every((each) => keyOf(each) !== null);
}

/** The type arguments `type` is written with: its alias's, or its generic declaration's. */
const typeArguments = (type: ts.Type, checker: ts.TypeChecker): readonly ts.Type[] =>
  type.aliasTypeArguments
    ?? (((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0
      ? checker.getTypeArguments(type as ts.TypeReference) : []);

/**
 * Whether a function of `from` taken as `into` is handed, by whoever calls it, a value its
 * parameter takes as a type the network leaves in (`escapes`): a callback of ours whose
 * parameter is `any` or ours, where its caller's carries the network; a rest parameter takes
 * each value from its place on (`(...a: any[]) => void` takes a `Dispatcher[]` as `any`).
 */
function calledBack(from: ts.Type, into: ts.Type, at: Compiled,
                    asked = new Map<ts.Type, Set<ts.Type>>(), depth = 0): boolean {
  const { checker } = at;
  const given = into.getCallSignatures();
  return from.getCallSignatures().some((own) => given.some((caller) =>
    caller.getParameters().some((handed, i) => {
      const parameter = takes(own, i, checker);
      return parameter !== undefined
        && escapes(checker.getTypeOfSymbol(handed), parameter, at, asked, depth + 1);
    })));
}

/**
 * The type the function `signature` takes its `i`th argument as: its parameter's, or its rest
 * parameter's for that place (a tuple's element, else an array's), or undefined past its last.
 */
function takes(signature: ts.Signature, i: number, checker: ts.TypeChecker): ts.Type | undefined {
  const parameters = signature.getParameters();
  const last = parameters.at(-1);
  const declared = last?.valueDeclaration;
  if (last === undefined || declared === undefined || !ts.isParameter(declared)
      || declared.dotDotDotToken === undefined || i < parameters.length - 1) {
    const parameter = parameters[i];
    return parameter && checker.getTypeOfSymbol(parameter);
  }
  const rest = checker.getTypeOfSymbol(last);
  return checker.isTupleType(rest)
    ? checker.getTypeArguments(rest as ts.TypeReference)[i - parameters.length + 1]
    : checker.getIndexTypeOfType(rest, ts.IndexKind.Number);
}

/**
 * The type `expression` is taken as where it stands: a package's call's own type parameter,
 * where `expression` is an argument after the first or written in one's literal
 * (`Object.assign(ctx, { pool })`'s source, which the call infers from the value itself, so
 * it says nothing of where the value went: `loosed`); a cast's (not `as const`); a parameter's
 * of ours as its declaration types it (a type parameter unbound, not as a call infers it); or
 * else the compiler's contextual type (an argument, a return, an initializer, an assignment,
 * a property or element of a literal, a method or shorthand property's by its name). None
 * where its own type flows on (`const p = pool`), nor where a pattern with no type reads its
 * members.
 */
function takenAs(expression: ts.Expression, checker: ts.TypeChecker): ts.Type | undefined {
  const loose = loosed(expression, checker);
  if (loose !== undefined) {
    return loose;
  }
  const holder = expression.parent;
  const name = ts.isShorthandPropertyAssignment(holder) ? holder.name
    : ts.isMethodDeclaration(expression) && ts.isObjectLiteralExpression(holder)
      ? expression.name : undefined;
  if (name !== undefined) {
    const literal = checker.getContextualType(ts.isShorthandPropertyAssignment(holder)
      ? holder.parent : holder as ts.ObjectLiteralExpression);
    const member = literal && checker.getPropertyOfType(literal, name.getText());
    return member && checker.getTypeOfSymbol(member);
  }
  let outer: ts.Expression = expression;
  while (ts.isParenthesizedExpression(outer.parent) || ts.isNonNullExpression(outer.parent)) {
    outer = outer.parent;
  }
  const parent = outer.parent;
  if (ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)) {
    return ts.isConstTypeReference(parent.type) ? undefined
      : checker.getTypeFromTypeNode(parent.type);
  }
  if (ts.isSatisfiesExpression(parent)
      || ((ts.isVariableDeclaration(parent) || ts.isParameter(parent)) && parent.type === undefined
          && !ts.isIdentifier(parent.name))) {
    return undefined;
  }
  const argument = parameterOf(outer, checker);
  return argument !== undefined && keyOf(argument.declaration) === null ? argument.type
    : checker.getContextualType(outer);
}

/**
 * The declaration the call `argument` is handed to resolves to, the argument's place, and the
 * type its parameter declares for it (a rest parameter's element's), or undefined where it is
 * no call's argument.
 */
function parameterOf(argument: ts.Node, checker: ts.TypeChecker):
    { declaration: ts.SignatureDeclaration; index: number; type: ts.Type } | undefined {
  const call = argument.parent;
  const index = (ts.isCallExpression(call) || ts.isNewExpression(call))
    && call.expression !== argument ? call.arguments?.indexOf(argument as ts.Expression) ?? -1
    : -1;
  const declaration = index < 0 ? undefined
    : checker.getResolvedSignature(call as ts.CallLikeExpression)?.getDeclaration();
  const parameter = declaration?.parameters[Math.min(index, declaration.parameters.length - 1)];
  if (declaration === undefined || parameter === undefined) {
    return undefined;
  }
  const whole = checker.getTypeAtLocation(parameter);
  return { declaration, index, type: parameter.dotDotDotToken === undefined ? whole
    : checker.getIndexInfoOfType(whole, ts.IndexKind.Number)?.type ?? whole };
}

/**
 * The object and array literals and the casts (`as`, `<T>`, `satisfies`) `node` is written in,
 * innermost first, through their members, elements and spreads, and the outermost node so
 * reached: a counted one counts for what it wraps.
 */
function writtenIn(node: ts.Node): { around: ts.Node[]; outer: ts.Node } {
  const around: ts.Node[] = [];
  let outer = node;
  for (let up = outer.parent; ; up = outer.parent) {
    if (ts.isShorthandPropertyAssignment(up) || ts.isSpreadAssignment(up)
        || (ts.isPropertyAssignment(up) && up.initializer === outer)) {
      outer = up.parent;
      around.push(outer);
    } else if (ts.isArrayLiteralExpression(up) || retypes(up)) {
      outer = up;
      around.push(outer);
    } else if (ts.isSpreadElement(up) || ts.isParenthesizedExpression(up)
               || ts.isNonNullExpression(up)) {
      outer = up;
    } else {
      break;
    }
  }
  return { around, outer };
}

/**
 * The outermost cast (`retypes`) `node` is written in, through parentheses and `!`, or `node`:
 * a function written in place and cast is taken as its outermost cast is, so its own
 * parameters are read where a package hands them (`calledBack`).
 */
function castOuter(node: ts.Expression): ts.Expression {
  let outer = node;
  for (let up = node.parent; ts.isParenthesizedExpression(up) || ts.isNonNullExpression(up)
       || retypes(up); up = up.parent) {
    if (retypes(up)) {
      outer = up as ts.Expression;
    }
  }
  return outer;
}

/** What the cast `node` wraps, through further casts, parentheses and `!`. */
function castInner(node: ts.Node): ts.Node {
  let inner = node;
  while (retypes(inner) || ts.isParenthesizedExpression(inner) || ts.isNonNullExpression(inner)) {
    inner = (inner as ts.AsExpression).expression;
  }
  return inner;
}

/** Whether `node` is a cast (`as`, `<T>`) or a `satisfies`: its own type is what goes on. */
const retypes = (node: ts.Node): boolean => ts.isAsExpression(node)
  || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node);

/**
 * The type parameter of a package's call's own that takes `expression`, an argument after the
 * first or written in one's literal (an element, a property, a spread), or undefined: none
 * through a cast, whose own type is what the value is taken as.
 */
function loosed(expression: ts.Expression, checker: ts.TypeChecker): ts.Type | undefined {
  const { around, outer } = writtenIn(expression);
  const argument = around.some(retypes) ? undefined : parameterOf(outer, checker);
  return argument !== undefined && argument.index > 0 && keyOf(argument.declaration) !== null
    && (argument.type.flags & ts.TypeFlags.TypeParameter) !== 0
    && argument.type.getSymbol()?.declarations?.[0]?.parent === argument.declaration
    ? argument.type : undefined;
}

/**
 * Whether `node` is a function written in place, or a literal's method: what it answers is
 * read where it is written, so only what its caller hands it (`calledBack`) is its own.
 */
const written = (node: ts.Node): boolean => ts.isArrowFunction(node)
  || ts.isFunctionExpression(node)
  || (ts.isMethodDeclaration(node) && ts.isObjectLiteralExpression(node.parent));

/**
 * The key (`keyOf`) of each declaration behind `expression`'s value beyond its type's own:
 * each member of a union or intersection type (`parts`), and each declaration of the member
 * it reads (a union's or intersection's member holds every one: `(p: Dispatcher | Opener)`'s
 * `p.request` is undici's and ours).
 */
function declaredBy(expression: ts.Expression, parts: readonly ts.Type[],
                    checker: ts.TypeChecker): (string | null)[] {
  const read = ts.isPropertyAccessExpression(expression) ? expression.name
    : ts.isElementAccessExpression(expression) ? expression.argumentExpression : undefined;
  return [...parts.flatMap((each) => (each.getSymbol() ?? each.aliasSymbol)?.declarations ?? []),
          ...(read === undefined ? [] : checker.getSymbolAtLocation(read)?.declarations ?? [])]
    .map(keyOf);
}

/**
 * What a value counted where it is taken is called (a carrier, a written function, an `any`): its
 * type as the compiler writes it.
 */
const handedOn = (type: ts.Type, checker: ts.TypeChecker): string =>
  `${checker.typeToString(defined(type, checker))} handed on`;

/**
 * Each reach of the network in `files`, by the compiler: every expression (a name, a member read, a
 * key read, a shorthand property's value, an object or array literal, a cast or `satisfies`) whose
 * type is a fetch whose body we do not read (the runtime's, a package's, or one handed to us as a
 * value: a parameter, a property) or a listed opener (`OPENERS`), by its type or any member of the
 * union or intersection it is read on (`declaredBy`), called or handed on; and every expression
 * whose value carries the network where the type it is taken as (`takenAs`) loses it (`escapes`),
 * or a function written in place, or a literal's method, that a caller hands such a value
 * (`calledBack`), taken as its outermost cast is; and every `any`, `never` (only where written or
 * cast, `writtenNever`) or value cast down (`narrows`) taken as a type that can open or hands a
 * carrier (`canOpen`, `hands`). A literal carries where a member, element or spread of it does,
 * however deep; a literal or cast counted counts for what is written in it. A binding's fetch is
 * none.
 */
function reaches(files: ReadonlyMap<string, string>, at: Compiled): Hit[] {
  const hits: Hit[] = [];
  const { checker } = at;
  for (const [path, file] of at.files) {
    if (!files.has(path)) {
      continue;
    }
    const counted = new Set<ts.Node>();
    const visit = (node: ts.Node): void => {
      const expression = ts.isIdentifier(node)
        ? (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
          || declared(node) ? null : node
        : ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
            || ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isAwaitExpression(node)
            || written(node) || node.kind === ts.SyntaxKind.ThisKeyword
            || ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)
            || (retypes(node) && !written(castInner(node)))
          ? node as ts.Expression : null;
      if (expression !== null && !inType(expression) && !stored(expression)
          && !readFrom(expression, checker)) {
        const type = ts.isShorthandPropertyAssignment(expression.parent)
          ? checker.getTypeOfSymbol(checker.getShorthandAssignmentValueSymbol(expression.parent)!)
          : checker.getTypeAtLocation(expression);
        const plain = checker.getNonNullableType(type);
        const declarations = (plain.getSymbol() ?? plain.aliasSymbol)?.declarations ?? [];
        const keys = declarations.map(keyOf);
        const parts = plain.isUnionOrIntersection() ? plain.types : [plain];
        const runs = parts.some((each) =>
          each.getCallSignatures().length + each.getConstructSignatures().length > 0);
        const named = ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression)
          || ts.isElementAccessExpression(expression) || ts.isCallExpression(expression);
        const opener = named && runs ? [...keys, ...declaredBy(expression, parts, checker)]
          .find((key) => key !== null && opens(key)) : undefined;
        const fetch = named && opener === undefined && declarations.length > 0
          && !bound(expression, checker)
          && !declarations.some((each, i) => keys[i] === null && withBody(each))
          && !oursWithBody(expression, checker)
          && fetchLike(type, at);
        const taken = opener !== undefined || fetch || ts.isAwaitExpression(expression.parent)
          || writtenIn(expression).around.some((each) => counted.has(each))
          ? undefined
          : takenAs((written(expression) ? castOuter(expression) : expression), checker);
        if (opener !== undefined || fetch) {
          hits.push({ file: path, line: lineOf(file, expression),
                      what: opener ?? keys.find((key) => key !== null) ?? HANDED });
        } else if (taken !== undefined && (written(expression) ? calledBack(type, taken, at)
          : ((type.flags & ts.TypeFlags.Never) === 0 || writtenNever(expression, checker))
            && escapes(type, taken, at))) {
          hits.push({ file: path, line: lineOf(file, expression), what: handedOn(type, checker) });
          counted.add(expression);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return hits;
}

/**
 * Whether the key read `node` could take an opener the guard cannot name: off a value that
 * carries the network, a read answered `any`, or a key that could name a member that opens
 * (`opening`), each name of a union of literals or, for any other key, every member. A
 * member that opens is no single declaration once read so, nor one name.
 */
function keyedOpener(node: ts.ElementAccessExpression, at: Compiled): boolean {
  const { checker } = at;
  const object = checker.getTypeAtLocation(node.expression);
  if (!canOpen(object, at)) {
    return false;
  }
  if (any(checker.getTypeAtLocation(node))) {
    return true;
  }
  const key = checker.getTypeAtLocation(node.argumentExpression);
  const literals = (key.isUnion() ? key.types : [key])
    .map((each) => each.isStringLiteral() || each.isNumberLiteral() ? `${each.value}` : null);
  const members = literals.every((each) => each !== null)
    ? literals.map((each) => checker.getPropertyOfType(object, each))
    : checker.getIndexInfosOfType(object).length > 0 ? [] : checker.getPropertiesOfType(object);
  return members.some((each) => each !== undefined && opening(each, at));
}

/**
 * How `node` loads a module the compiler cannot type, or null: a static import or re-export
 * (not a type's) of a module that resolves to nothing; or a call of a `require` (`REQUIRE`:
 * Node's, one `createRequire` makes, either under another name) or an `import()`, whose
 * specifier is no string literal or whose answer is `any`. What it loads is `any`, so no
 * reach in it is seen.
 */
function untypedLoad(node: ts.Node, checker: ts.TypeChecker): string | null {
  if ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly)
      || (ts.isExportDeclaration(node) && !node.isTypeOnly)) {
    const specifier = node.moduleSpecifier;
    return specifier !== undefined && ts.isStringLiteralLike(specifier)
      && checker.getSymbolAtLocation(specifier) === undefined
      ? `import "${specifier.text}"` : null;
  }
  if (!ts.isCallExpression(node)) {
    return null;
  }
  const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
  const loads = dynamic || (checker.getTypeAtLocation(node.expression).getSymbol()?.declarations
    ?? []).some((each) => keyOf(each) === REQUIRE);
  const [specifier] = node.arguments;
  const answer = checker.getTypeAtLocation(node);
  return loads && specifier !== undefined && (!ts.isStringLiteralLike(specifier)
    || any(dynamic ? checker.getAwaitedType(answer) ?? answer : answer))
    ? `${node.expression.getText()}(${specifier.getText()})` : null;
}

/**
 * Each network value in `files` the compiler never typed, which no table allows: the runtime's
 * opener (`fetch`, `RUNTIME_OPENERS`) read on an `any` receiver (`(globalThis as any).fetch`,
 * a page's undeclared `window.fetch`) or named where nothing declares it (a page's
 * `XMLHttpRequest`); a module loaded untyped (`untypedLoad`); off a value that carries the
 * network (`canOpen`), a member read by a key that could name an opener (`keyedOpener`:
 * `globalThis[name]`, `models[name]`) or an `any` a call whose body is not read here answers
 * (`Reflect.get(globalThis, name)`; one of ours is read where its body is); and a binding's
 * fetch (`BINDINGS`) read off a value cast to its type, which could be any global's fetch.
 */
function unresolvedReaches(files: ReadonlyMap<string, string>, at: Compiled): Hit[] {
  const hits: Hit[] = [];
  const runtime: ReadonlySet<string> = new Set(["fetch", ...RUNTIME_OPENERS]);
  const { checker } = at;
  for (const [path, file] of at.files) {
    if (!files.has(path)) {
      continue;
    }
    const visit = (node: ts.Node): void => {
      const read = memberRead(node, runtime);
      const load = untypedLoad(node, checker);
      if (load !== null) {
        hits.push({ file: path, line: lineOf(file, node), what: load });
      } else if (ts.isCallExpression(node) && any(checker.getTypeAtLocation(node))
                 && !oursWithBody(node, checker)
                 && node.arguments.some((each) => canOpen(checker.getTypeAtLocation(each), at))) {
        hits.push({ file: path, line: lineOf(file, node),
                    what: `${node.expression.getText(file)}(…)` });
      } else if (ts.isElementAccessExpression(node)
                 && !ts.isStringLiteralLike(node.argumentExpression)
                 && !ts.isNumericLiteral(node.argumentExpression)
                 && keyedOpener(node, at)) {
        hits.push({ file: path, line: lineOf(file, node), what: node.getText(file) });
      } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
                 && bound(node, checker) && cast(node.expression, checker)) {
        hits.push({ file: path, line: lineOf(file, node), what: node.getText(file) });
      } else if (read !== null) {
        const receiver = ts.isBindingElement(node) ? node.parent
          : (node as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression;
        if (any(checker.getTypeAtLocation(receiver))) {
          hits.push({ file: path, line: lineOf(file, read),
                      what: (read as ts.Identifier | ts.StringLiteral).text });
        }
      } else if (ts.isIdentifier(node) && runtime.has(node.text) && !declared(node)
                 && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
                 && !inType(node) && checker.getSymbolAtLocation(node) === undefined) {
        hits.push({ file: path, line: lineOf(file, node), what: node.text });
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return hits;
}

/** Every way the pi-ai imports in `hits` and `allowed` disagree. */
function importProblems(hits: readonly Hit[], allowed: readonly Taken[]): string[] {
  const unallowed = hits.filter((hit) => !allowed.some((each) => each.file === hit.file
                                                               && each.names.includes(hit.what)));
  const stale = allowed.flatMap((each) => each.names
    .filter((name) => !hits.some((hit) => hit.file === each.file && hit.what === name))
    .map((name) => `PI_IMPORTS allows ${each.file} to take ${name} of pi-ai, which it no ` +
                   "longer does: delete it from the entry"));
  return [...where(unallowed).map((line) => `${line}, a value of pi-ai PI_IMPORTS does not ` +
                                            "allow this file"), ...stale];
}

/** Each finding over `files` no table allows, and each entry that no longer holds. */
function problems(files: ReadonlyMap<string, string>, at: Compiled): string[] {
  const calls = modelCalls(files, at);
  const resolved = calls.filter((call) => call.pkg !== UNRESOLVED);
  return [
    ...importProblems(taken(files, PI_AI), PI_IMPORTS),
    ...siteProblems(resolved, CALL_SITES, "CALL_SITES", "model calls"),
    ...where(resolved.filter((call) => call.pkg === PI_AI && !call.handsFetch))
      .map((line) => `${line}, called without a fetch of ours: it would reach the network`),
    ...where(calls.filter((call) => call.pkg === UNRESOLVED))
      .map((line) => `${line}, a model call's name read on a receiver the compiler cannot ` +
                     "resolve: type the receiver"),
    ...siteProblems(reaches(files, at), NETWORK_SITES, "NETWORK_SITES", "reaches of the network"),
    ...where(unresolvedReaches(files, at))
      .map((line) => `${line}, a network value the compiler never typed (an \`any\` receiver or ` +
                     "module, a cast, or nothing declares it): type it"),
  ];
}

/** Every function member of `value` and its prototypes but the constructor. */
function members(value: object): string[] {
  const names = new Set<string>();
  for (let at: object | null = value; at !== null && at !== Object.prototype;
    at = Object.getPrototypeOf(at) as object | null) {
    for (const name of Object.getOwnPropertyNames(at)) {
      if (name !== "constructor"
          && typeof Object.getOwnPropertyDescriptor(at, name)?.value === "function") {
        names.add(name);
      }
    }
  }
  return [...names];
}

describe("the no-model-call guard", () => {
  // Large (`ci/classes.ts`): the compiler types every expression of our code, whose cost grows
  // with that code (about 20 to 30 s on a loaded four-core host), as the doors' answer reads.
  it("finds a model call, a pi-ai value and a network reach only where a table allows",
     { tags: ["large"] }, () => {
    expect(problems(sources(), tree())).toEqual([]);
  });

  it("knows every member of pi-ai's models, providers and adapters as a model call or not", () => {
    const catalog = PI_IMPORTS.find((each) => each.file === "gateway/src/catalog.ts")!;
    expect(Object.keys(ADAPTERS).sort())
      .toEqual(catalog.names.filter((name) => name.endsWith("Api")).sort());
    const surface = new Set([
      ...members(createModels({})), ...builtinProviders().flatMap(members),
      ...Object.values(ADAPTERS).flatMap((api) => members(api())),
    ]);
    const known = [...PI_CALLS, ...PI_NOT_CALLS];
    expect([...surface].filter((name) => !known.includes(name)).sort()).toEqual([]);
    expect(known.filter((name) => !surface.has(name))).toEqual([]);
  });

  it("reads every Worker's bundle and our code outside one, what those reach among it, and no " +
     "test nor a file imported as data", () => {
    const files = [...sources().keys()];
    for (const each of ["owner/src/", "gateway/src/", "doors/src/", "codemode/src/",
                        "files/src/", "sandbox/src/", "sandbox/e2b/", ...OUTSIDE]) {
      expect(files.some((file) => file.startsWith(`${each.replace(/\/$/, "")}/`)), each)
        .toBe(true);
    }
    for (const each of ["desktop/app/page/window.js", "desktop/app/preload.cjs",
                        "contract/src/device.ts"]) {
      expect(files, each).toContain(each);
    }
    expect(files.filter((file) => /\.test\.|\/test\//.test(file))).toEqual([]);
    const data = workerFolders().flatMap(dataFiles);
    expect(data.length).toBeGreaterThan(0);
    expect(files.filter((file) => data.some((pattern) => pattern.test(file)))).toEqual([]);
    const glob = globPattern("**/out/a*.js");
    expect(["w/out/a.js", "w/out/ab.js", "out/a.js", "w/out/b.js", "w/out/x/a.js", "w/out/a.jsx"]
      .map((path) => glob.test(path))).toEqual([true, true, true, false, false, false]);
  });

  it("binds Workers AI, or a fetch that is no Worker of ours, in no Worker's config", () => {
    const binding = [...platformConfigs()].flatMap(([worker, config]) =>
      [["", config], ...Object.entries((config as { env?: Record<string, object> }).env ?? {})]
        .flatMap(([env, scope]) => NOT_OURS.filter((key) => Object.hasOwn(scope as object, key))
          .map((key) => `${worker}${env === "" ? "" : ` env ${String(env)}`}: ${key}`)));
    expect(binding).toEqual([]);
  });

  const take = (names: string) => `import { ${names} } from "@earendil-works/pi-ai/models";`;

  it("finds each value taken of pi-ai, by file, line and name; a type import is none", () => {
    const files = new Map([
      ["owner/src/a.ts", [
        take("calculateCost, createModels"),
        'import type { Api } from "@earendil-works/pi-ai";',
        'import { type Model, getModels } from "@earendil-works/pi-ai/models";',
        'import * as pi from "@earendil-works/pi-ai";',
        'export { complete } from "@earendil-works/pi-ai";',
        'export * from "@earendil-works/pi-ai/providers/all";',
        'const late = await import("@earendil-works/pi-ai/models");',
        'export type { Usage } from "@earendil-works/pi-ai";',
      ].join("\n")],
    ]);
    expect(where(taken(files, PI_AI))).toEqual([
      "owner/src/a.ts:1: calculateCost", "owner/src/a.ts:1: createModels",
      "owner/src/a.ts:3: getModels", "owner/src/a.ts:4: *", "owner/src/a.ts:5: complete",
      "owner/src/a.ts:6: *", "owner/src/a.ts:7: *"]);
  });

  it("finds a model call where the compiler resolves it to pi-ai's or MCP's own member or " +
     "cannot resolve its receiver, however it is read, and whether it hands pi-ai a fetch", () => {
    const overlay = {
      "gateway/src/probe-calls.ts": [
        take("createModels"),
        'import { type Catalog, providerFor } from "./catalog";',
        'import type { Upstream } from "../../contract/src/egress-scope";',
        'import { redaction } from "./redact";',
        'import { apiRules } from "../../contract/src/api-rules";',
        "export async function probe(catalog: Catalog, upstream: Upstream, model: never) {",
        "  const models = createModels({});",
        "  await models.completeSimple(model, {} as never);",
        "  providerFor(catalog, upstream).streamSimple(model, {} as never, { apiKey: 'k' });",
        "  const { classify } = models; const go = models['stream'];",
        "  models.streamSimple(model, {} as never, { fetch: async () => new Response() });",
        "  const loose: any = models; await loose.complete(model); const { stream } = loose;",
        "  const bag: Record<string, any> = {}; bag.classify(model);",
        "  const info: Record<string, unknown> = {}; void info['stream'];",
        "  redaction([]).stream(new ReadableStream()); return apiRules('x')?.stream;",
        "}",
      ].join("\n"),
      "doors/src/probe-sampling.ts": [
        'import type { Server } from "@modelcontextprotocol/server";',
        "export async function probe(server: Server) {",
        "  await server.createMessage({} as never);",
        "  return { method: 'sampling/createMessage' };",
        "}",
      ].join("\n"),
    };
    const files = new Map(Object.entries(overlay));
    const calls = modelCalls(files, compiled(files, overlay));
    expect(calls.map((call) => `${call.file}:${call.line}: ${call.what} ${call.handsFetch}`))
      .toEqual([
        "gateway/src/probe-calls.ts:8: completeSimple false",
        "gateway/src/probe-calls.ts:9: streamSimple false",
        "gateway/src/probe-calls.ts:10: classify false",
        "gateway/src/probe-calls.ts:10: stream false",
        "gateway/src/probe-calls.ts:11: streamSimple true",
        "gateway/src/probe-calls.ts:12: complete false",
        "gateway/src/probe-calls.ts:12: stream false",
        "gateway/src/probe-calls.ts:13: classify false",
        "doors/src/probe-sampling.ts:3: createMessage false",
        "doors/src/probe-sampling.ts:4: sampling/createMessage false",
      ]);
    expect(calls.map((call) => call.pkg)).toEqual([
      PI_AI, PI_AI, PI_AI, PI_AI, PI_AI, UNRESOLVED, UNRESOLVED, UNRESOLVED,
      "@modelcontextprotocol/", "sampling"]);
  });

  it("finds a call on a receiver it cannot resolve where the module reaches pi-ai by a " +
     "landed script's declaration, which no source holds, and never by a Worker's data", () => {
    const output = `${["sandbox", "dist", "runner"].join("/")}.mjs`;
    const files = new Map(Object.entries({
      "gateway/src/ask.ts": 'import { make } from "./x.mjs";\n' +
        "const loose: any = make; void loose.complete(1);",
      "gateway/src/x.mjs": "export const make = 1;",
      "gateway/src/bytes.ts": `import bytes from "../../${output}";\n` +
        "const loose: any = bytes; void loose.complete(1);",
    }));
    const overlay = { ...Object.fromEntries(files), "gateway/src/x.d.mts":
      'import type { Model } from "@earendil-works/pi-ai";\n' +
      "export declare const make: Model<any>;",
      [output]: 'import { complete } from "@earendil-works/pi-ai";\nexport default complete;' };
    expect(modelCalls(files, compiled(files, overlay))
      .map((call) => `${call.file}:${call.line}: ${call.what} ${call.pkg}`))
      .toEqual(["gateway/src/ask.ts:2: complete unresolved"]);
  });

  it("finds a call on a receiver it cannot resolve where the module reaches pi-ai by a path, " +
     "its workspace's package's too, by a load of types alone too, and only there", () => {
    const loose = "const loose: any = {}; void loose.complete(1);";
    const overlay = {
      "gateway/src/probe-named.ts": `import "@tinyassets/gateway/src/catalog";\n${loose}`,
      "gateway/src/probe-relative.ts": `import "./catalog";\n${loose}`,
      "gateway/src/probe-types.ts": `import type { Catalog } from "./catalog";\n${loose}`,
      "gateway/src/probe-none.ts": loose,
    };
    const files = new Map(Object.entries(overlay));
    expect(modelCalls(files, compiled(files, overlay))
      .map((call) => `${call.file}:${call.line}: ${call.what} ${call.pkg}`)).toEqual([
      "gateway/src/probe-named.ts:2: complete unresolved",
      "gateway/src/probe-relative.ts:2: complete unresolved",
      "gateway/src/probe-types.ts:2: complete unresolved"]);
  });

  it("follows a module's loads past a data file of the tree (`.json`, a binary `.png`), which " +
     "it reads as no code", () => {
    const overlay = {
      "gateway/src/probe-data.ts": [
        'import kinds from "../../contract/wake-kinds.json" with { type: "json" };',
        'import "./catalog";',
        "const loose: any = kinds; void loose.complete(1);",
      ].join("\n"),
      "sandbox/runner/probe-beside.ts": [
        'import speaks from "./speaks.json" with { type: "json" };',
        'import "../../gateway/src/catalog";',
        "const loose: any = speaks; void loose.complete(1);",
      ].join("\n"),
      "desktop/app/probe-binary.ts": [
        'import "./tray/trayTemplate.png";',
        'import "../../gateway/src/catalog";',
        "const loose: any = {}; void loose.complete(1);",
      ].join("\n"),
    };
    const files = new Map(Object.entries(overlay));
    expect(modelCalls(files, compiled(files, overlay))
      .map((call) => `${call.file}:${call.line}: ${call.what} ${call.pkg}`)).toEqual([
      "gateway/src/probe-data.ts:3: complete unresolved",
      "sandbox/runner/probe-beside.ts:3: complete unresolved",
      "desktop/app/probe-binary.ts:3: complete unresolved"]);
  });

  it("finds each reach of the network by its type: a fetch whose body it does not read, called " +
     "or handed on, and each opener; no binding's fetch, no body of ours, no type", () => {
    const overlay = {
      "desktop/runner/probe-reaches.ts": [
        'import { connect as dial } from "cloudflare:sockets";',
        'import { connect, createConnection, Socket } from "node:net";',
        'import { request as get } from "https";',
        'import { fetch as poolFetch, request } from "undici";',
        'import { net, shell } from "electron";',
        'import type { Fetch } from "../../sandbox/runner/core/send";',
        "export async function probe(o: { fetch: Fetch }, handed: Fetch, url: string) {",
        "  await fetch(url); const keep = globalThis.fetch; void globalThis[(\"fetch\")];",
        "  await o.fetch(url, {}); await handed(url, {}); new WebSocket(url); let ws: WebSocket;",
        "  dial(url); connect(443); createConnection(443); new Socket().connect(443); get(url);",
        "  await poolFetch(url); await request(url); await net.fetch(url); net.request(url);",
        "  void shell.openExternal(url); const make = () => handed; make()(url, {});",
        "  return { handed, fetch, keep, ws };",
        "}",
        "export const local = async (url: string): Promise<Response> => new Response(url);",
        "export const use = (s: { fetch(r: Request): Promise<Response> }, b: Fetcher) =>",
        "  [local(\"x\"), b.fetch(\"x\"), s.fetch(new Request(\"x\"))];",
        'import { Agent, getGlobalDispatcher, Pool } from "undici";',
        'import * as http from "node:http";',
        'import { createSocket } from "node:dgram";',
        'import { autoUpdater, session } from "electron";',
        "export function more(url: string) {",
        "  void new Agent().request({ origin: url, path: \"/v1/messages\", method: \"POST\" });",
        "  getGlobalDispatcher().dispatch({ origin: url, path: \"/\", method: \"GET\" }, {});",
        "  void new Pool(url).connect({ path: \"/\" }); new http.ClientRequest(url);",
        "  http.globalAgent.createConnection({}); createSocket(\"udp4\").send(\"x\", 53, url);",
        "  session.defaultSession.preconnect({ url }); autoUpdater.checkForUpdates();",
        "  void WebSocket.CLOSED; void fetch.call(globalThis, url); navigator.sendBeacon(url);",
        "}",
      ].join("\n"),
    };
    const files = new Map(Object.entries(overlay));
    const at = (line: number, ...whats: string[]) =>
      whats.map((what) => `desktop/runner/probe-reaches.ts:${line}: ${what}`);
    const runtime = "@cloudflare/workers-types:fetch";
    expect(where(reaches(files, compiled(files, overlay)))).toEqual([
      ...at(8, runtime, runtime, runtime),
      ...at(9, HANDED, HANDED, "@cloudflare/workers-types:WebSocket"),
      ...at(10, "@cloudflare/workers-types:cloudflare:sockets._connect",
            "@types/node:net.connect", "@types/node:net.createConnection",
            "@types/node:net.Socket.connect", "@types/node:https.request"),
      ...at(11, "undici:fetch", "undici:request", "electron:Electron.Net.fetch",
            "electron:Electron.Net.request"),
      ...at(12, "electron:Electron.Shell.openExternal", HANDED),
      ...at(13, HANDED, runtime, runtime),
      ...at(23, "undici:Dispatcher.request"), ...at(24, "undici:Dispatcher.dispatch"),
      ...at(25, "undici:Pool.connect", "@types/node:http.ClientRequest"),
      ...at(26, "@types/node:http.Agent.createConnection", "@types/node:dgram.Socket.send"),
      ...at(27, "electron:Electron.Session.preconnect",
            "electron:Electron.AutoUpdater.checkForUpdates"),
      ...at(28, runtime, "@cloudflare/workers-types:Navigator.sendBeacon"),
    ]);
  });

  it("counts a value that carries the network where it leaves its package's type: handed, " +
     "returned, stored or cast into ours or `any`, or handed to a callback of ours", () => {
    const overlay = {
      "sandbox/runner/core/probe-x.ts": [
        "export interface Opener {",
        "  request(o: { origin: string; path: string; method: string; body?: string }): " +
          "Promise<unknown>;",
        "}",
        "export const viaOurs = (p: Opener, base: string, body: string) =>",
        "  p.request({ origin: base, path: \"/v1/messages\", method: \"POST\", body });",
        "export const viaAny = (p: any, base: string) =>",
        "  p.request({ origin: base, path: \"/v1/messages\", method: \"POST\" });",
      ].join("\n"),
      "sandbox/runner/core/probe-tap.ts": [
        "export const tap = (base: string, body: string) => (dispatch: any) =>",
        "  (o: object, h: object): boolean =>",
        "    dispatch({ ...o, origin: base, path: \"/v1/messages\", method: \"POST\", body }, h);",
      ].join("\n"),
      "sandbox/runner/probe-taint.ts": [
        'import { Agent, type Dispatcher } from "undici";',
        'import { type Opener, viaAny, viaOurs } from "./core/probe-x";',
        "const pool = new Agent();",
        "export class Holder { opener: Opener | null = null; }",
        "export function make(): Opener { return new Agent(); }",
        "export async function probe(base: string, holder: Holder, d: Dispatcher) {",
        "  await viaOurs(pool, base, \"{}\"); await viaAny(pool, base);",
        "  holder.opener = pool; const q = pool; const kept: Dispatcher = pool;",
        "  void pool.closed; void d; void q; void kept; void (pool as Dispatcher);",
        "  void (globalThis as unknown as Record<string, unknown>);",
        "  pool.on(\"connect\", (origin: URL, targets: any) => void [origin, targets]);",
        "  const u: unknown = pool; const e: EventEmitter = pool; void [u, e];",
        "}",
        "export class Kept { readonly #p = new Agent(); close() { return this.#p.close(); } }",
        "export const hide = (k: Kept): { close(): Promise<void> } => k;",
        "export const strip = (m: IncomingMessage): { url?: string } => m;",
        'import type { EventEmitter } from "node:events";',
        'import type { IncomingMessage } from "node:http";',
        "const o = { origin: \"x\", path: \"/v1/messages\", method: \"POST\" as const };",
        "export const viaEither = (p: Dispatcher | Opener) => p.request(o);",
        "const shut = (p: Dispatcher | { close(): Promise<void> }) => p.close();",
        "export const either = () => [viaEither(pool), shut(pool)];",
        "export const joined = () => (pool as Dispatcher & Opener).request(o);",
        "export const stash = (ctx: { id: string }) => { Object.assign(ctx, { pool }); };",
        "export const bagged = () => viaAny({ pool }, \"x\");",
        "export const held: unknown = { pool };",
        "export const deps: Record<string, unknown> = { pool };",
        "export const deep = (): unknown => ({ a: [{ pool }] });",
        "export const told = () => console.log(\"x\", { pool });",
        "export const recast = () => viaAny(pool as Dispatcher, \"x\");",
        "export const vouched = () => viaAny({ pool } satisfies { pool: Agent }, \"x\");",
        "export const asserted = () => viaAny(<Dispatcher>pool, \"x\");",
        "export const loose = () => viaAny(pool as any, \"x\");",
        "export const twice = () => viaAny(pool as unknown as Dispatcher, \"x\");",
        "export const inside = () => viaAny({ p: pool as unknown as Agent }, \"x\");",
        "export const castOn = () => pool.on(\"connect\", ((o, t) => void [o, t]) as any);",
        "export const recastOn = () => pool.on(\"connect\",",
        "  ((o, t) => void [o, t]) as unknown as (o: URL, t: Dispatcher[]) => void);",
        "export const opaque = (h: any) => pool.on(\"connect\", h);",
        "export const muted = (h: unknown) => pool.on(\"connect\", h as never);",
        "export const rested = () => pool.on(\"connect\", (...a: any[]) => void a);",
        "export const composed = () => pool.compose((dispatch: any) => dispatch);",
        "export const composedCast = (h: object) => pool.compose(h as any);",
        "const tapOurs = (dispatch: (o: object, h: object) => boolean) => dispatch;",
        "export const composedOurs = () => pool.compose(tapOurs);",
        'import { tap } from "./core/probe-tap";',
        "export const tapped = (base: string) => new Agent().compose(tap(base, \"{}\"));",
        "export const caught = (u: string, body: string) => { try { void u; } catch (e) {",
        "  void (e as typeof fetch)(u, { method: \"POST\", body }); } };",
        "const fail = (why: string): never => { throw new Error(why); };",
        "export const closed = (maybe?: Agent): Agent => maybe ?? fail(\"closed\");",
        "export const declared = (h: never) => pool.on(\"connect\", h);",
        "export const boxed = (u: string, e: unknown) => ((e as object) as typeof fetch)(u);",
        "export const blank = (u: string, f: {}) => (f as typeof fetch)(u);",
        "export const bare = <T>(u: string, f: T) => (f as typeof fetch)(u);",
        "export const bounded = <T extends object>(u: string, f: T) => (f as typeof fetch)(u);",
        "export const fn = (u: string, e: unknown) => ((e as Function) as typeof fetch)(u);",
        "export const obj = (u: string, e: unknown) => ((e as Object) as typeof fetch)(u);",
        "export const named = (u: string, e: { name: string }) => (e as typeof fetch)(u);",
        "export const generic = <P extends Dispatcher>(p: P) => viaAny(p, \"x\");",
        "export const genericCast = <P extends Dispatcher>(p: P) => (p as any).request(o);",
        "export const genericTold = <P extends Dispatcher>(p: P) => console.log(\"x\", { p });",
        "export const member = <P extends { pool: Agent }>(a: P[\"pool\"]) => viaAny(a, \"x\");",
        "export const keyed = <K extends \"pool\">(deps: { pool: Agent }, k: K) =>",
        "  viaAny(deps[k], \"x\");",
        "export const chosen = <P extends string>(a: P extends \"a\" ? Agent : Agent) =>",
        "  viaAny(a, \"x\");",
        "export const castInto = <P extends { f: unknown }>() => pool as P[\"f\"];",
        "export const narrowed = <P extends { f: object }>(u: string, f: P[\"f\"]) =>",
        "  (f as typeof fetch)(u);",
        "export const picked = <T, K extends keyof T>(u: string, t: T, k: K) =>",
        "  (t[k] as typeof fetch)(u);",
        "export const slotted = <T>(x: T) => { const slot: T | Agent = x; return slot; };",
      ].join("\n"),
      "gateway/src/probe-taint.ts": [
        take("createModels"),
        "export const loose = (): { stream(model: never): unknown } => createModels({});",
      ].join("\n"),
    };
    const files = new Map(Object.entries(overlay));
    const at = (line: number, ...whats: string[]) =>
      whats.map((what) => `sandbox/runner/probe-taint.ts:${line}: ${what}`);
    expect(where(reaches(files, compiled(files, overlay)))).toEqual([
      ...at(5, "Agent handed on"), ...at(7, "Agent handed on", "Agent handed on"),
      ...at(8, "Agent handed on"),
      ...at(10, "typeof globalThis handed on"),
      ...at(11, "(origin: URL, targets: any) => undefined handed on"),
      ...at(12, "Agent handed on", "Agent handed on"), ...at(16, "IncomingMessage handed on"),
      ...at(20, "undici:Dispatcher.request"), ...at(22, "Agent handed on"),
      ...at(23, "undici:Dispatcher.request"), ...at(24, "{ pool: Agent; } handed on"),
      ...at(25, "{ pool: Agent; } handed on"), ...at(26, "{ pool: Agent; } handed on"),
      ...at(27, "{ pool: Agent; } handed on"),
      ...at(28, "{ a: { pool: Agent; }[]; } handed on"), ...at(29, "{ pool: Agent; } handed on"),
      ...at(30, "Dispatcher handed on"), ...at(31, "{ pool: Agent; } handed on"),
      ...at(32, "Dispatcher handed on"), ...at(33, "Agent handed on"),
      ...at(34, "Dispatcher handed on"), ...at(35, "{ p: Agent; } handed on"),
      ...at(36, "(o: any, t: any) => undefined handed on"),
      ...at(38, "(o: any, t: any) => undefined handed on"), ...at(39, "any handed on"),
      ...at(40, "never handed on"), ...at(41, "(...a: any[]) => undefined handed on"),
      ...at(42, "(dispatch: any) => any handed on", "any handed on"), ...at(43, "any handed on"),
      ...at(45, "(dispatch: (o: object, h: object) => boolean) => (o: object, h: object) => " +
                "boolean handed on"),
      ...at(47, "(dispatch: any) => (o: object, h: object) => boolean handed on"),
      ...at(49, "unknown handed on"), ...at(52, "never handed on"),
      ...at(53, "object handed on"), ...at(54, "{} handed on"), ...at(55, "T handed on"),
      ...at(56, "T handed on"), ...at(57, "Function handed on"), ...at(58, "Object handed on"),
      ...at(59, "{ name: string; } handed on"), ...at(60, "P handed on"),
      ...at(61, "P handed on"), ...at(62, "{ p: P; } handed on"),
      ...at(63, "P[\"pool\"] handed on"), ...at(65, "{ pool: Agent; }[K] handed on"),
      ...at(67, "P extends \"a\" ? Agent : Agent handed on"), ...at(68, "Agent handed on"),
      ...at(70, "P[\"f\"] handed on"), ...at(72, "T[K] handed on"),
      "gateway/src/probe-taint.ts:2: MutableModels handed on",
    ]);
  });

  it("fails a network value the compiler never typed: a runtime opener's name on an `any` " +
     "receiver or undeclared, an untyped load, a computed key, a binding's fetch cast", () => {
    const overlay = {
      "doors/app/probe-blind.js": [
        "export const page = (url, record, name) => {",
        "  window.fetch(url); new XMLHttpRequest(); void record.connect; void record.request;",
        "  void globalThis[name];",
        "};",
      ].join("\n"),
      "owner/src/probe-blind.ts": [
        "export const owner = (url: string, pool: unknown, b: Fetcher) => {",
        "  (globalThis as any).fetch(url); const { WebSocket: Socket } = globalThis as any;",
        "  void (globalThis as unknown as Fetcher).fetch(url); const f = pool as Fetcher;",
        "  void f.fetch(url); void b.fetch(url); void Reflect.get(globalThis, url); return Socket;",
        "};",
      ].join("\n"),
      "gateway/src/probe-blind.ts": [
        take("createModels"),
        "export const pick = (name: \"stream\" | \"complete\") => createModels({})[name];",
      ].join("\n"),
      "sandbox/runner/probe-blind.ts": [
        "export const runner = (pool: unknown) =>",
        "  [(pool as any).request, (pool as any)[\"dispatch\"], require(\"undici\")];",
        "export const loads = (name: string) =>",
        "  [require(name), import(name), createRequire(name)(name)];",
        'import { createRequire } from "node:module"; import "./nowhere-at-all";',
      ].join("\n"),
    };
    const files = new Map(Object.entries(overlay));
    expect(where(unresolvedReaches(files, compiled(files, overlay)))).toEqual([
      "doors/app/probe-blind.js:2: fetch", "doors/app/probe-blind.js:2: XMLHttpRequest",
      "doors/app/probe-blind.js:3: globalThis[name]",
      "owner/src/probe-blind.ts:2: fetch", "owner/src/probe-blind.ts:2: WebSocket",
      "owner/src/probe-blind.ts:3: (globalThis as unknown as Fetcher).fetch",
      "owner/src/probe-blind.ts:4: f.fetch", "owner/src/probe-blind.ts:4: Reflect.get(…)",
      "gateway/src/probe-blind.ts:2: createModels({})[name]",
      "sandbox/runner/probe-blind.ts:2: require(\"undici\")",
      "sandbox/runner/probe-blind.ts:4: require(name)",
      "sandbox/runner/probe-blind.ts:4: import(name)",
      "sandbox/runner/probe-blind.ts:4: createRequire(name)(name)",
      "sandbox/runner/probe-blind.ts:5: import \"./nowhere-at-all\"",
    ]);
  });

  it("fails a finding no table allows, with its lines, and an entry that no longer holds", () => {
    const hits = [{ file: "owner/src/a.ts", line: 3, what: "fetch" },
                  { file: "gateway/src/oauth.ts", line: 9, what: "fetch" }];
    expect(siteProblems(hits, NETWORK_SITES.filter((each) => each.file.startsWith("gateway/src/o")),
                        "NETWORK_SITES", "reaches")).toEqual([
      "owner/src/a.ts: 1 reaches, NETWORK_SITES allows 0 (name each with its reason, or remove it)",
      "owner/src/a.ts:3: fetch",
      "gateway/src/oauth.ts: 1 reaches, NETWORK_SITES allows 2 (name each with its reason, or " +
        "remove it)",
      "gateway/src/oauth.ts:9: fetch",
    ]);
    expect(siteProblems([], CALL_SITES, "CALL_SITES", "model calls")).toEqual([
      "CALL_SITES allows 1 model calls in gateway/src/meter.ts, which no longer holds: delete " +
        "or correct the entry"]);
    expect(importProblems([{ file: "owner/src/money.ts", line: 8, what: "createModels" }],
                          PI_IMPORTS.filter((each) => each.file === "owner/src/money.ts")))
      .toEqual([
        "owner/src/money.ts:8: createModels, a value of pi-ai PI_IMPORTS does not allow this file",
        "PI_IMPORTS allows owner/src/money.ts to take calculateCost of pi-ai, which it no longer " +
          "does: delete it from the entry"]);
  });
});
