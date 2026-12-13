/**
 * The no-model-call guard (ADR-039 2.2): the platform makes no model call of its own; every
 * model call is a run of the owner's agent on the owner's source. The one model request that
 * leaves a Worker is a sandbox's own, forwarded by the gateway (`gateway/src/forward.ts`).
 *
 * - **The sources** are our code that runs, tests aside: every Worker's bundle (`closure` of
 *   each Worker's `src/`, so a module outside `src/` that a Worker bundles, `sandbox/e2b/`,
 *   is read too), and the runners', the sandbox's (`sandbox/runner/`) and a computer's
 *   (`desktop/runner/`), as the vendor-name guard reads them. What a Worker imports as data
 *   (its config's `rules`) is none: the sandbox Worker's is the runner's bundle, built from the
 *   runner's sources, which are read as themselves.
 * - **pi-ai's imports**: each value a file takes of pi-ai, by name (a namespace, default or
 *   `export *` takes every name, `*`). A type import runs nothing.
 * - **Model calls**: each reference to a member that asks a model (`CALLS`: pi-ai's, held to
 *   the members its objects have; MCP's sampling request), found by name and kept only where
 *   the compiler resolves it to that package's own declaration, so `rules.stream` or the
 *   redaction's `stream` is none; the sampling request's method spelled; and in a file that
 *   reaches one of those packages, a member of such a name read on a receiver the compiler
 *   cannot resolve (`any`, an unresolved import), which no table allows. A call the guard
 *   allows hands pi-ai a `fetch` of ours, so it reaches no network.
 * - **The network**: each reach of the runtime's `fetch` or `WebSocket` (`globalThis.fetch`
 *   and an alias of the global object among them; a member's own or a type not;
 *   `ci/kit/imports.ts`), each import of a module that opens a connection
 *   (`cloudflare:sockets`, `undici`, Node's `dgram`, `http`, `http2`, `https`, `net` and
 *   `tls`), and each name taken of Electron's network (`net`, whose `net.fetch` the computer's
 *   runner calls, and `session`).
 * - **Workers AI**: no Worker's config binds `ai`, at top level or in an environment.
 *
 * Each finding is allowed in its file with its reason (`PI_IMPORTS`, `CALL_SITES`,
 * `NETWORK_SITES`), exactly: one no table names fails with its lines, and so does an entry
 * that no longer holds. A provider's host is named nowhere here: a fetch to one read from the
 * source records is found by where the fetch is, and one spelled in code is the vendor-name
 * guard's (`vendor-names.test.ts`). What it does not see, each a reviewer's: a member read by
 * a computed key (`models[name]()`), a pi-ai object handed to a type of our own and called
 * through it, a module named in a string of code a process runs, what a process the runner
 * starts does (the engine, the owner's own), and an allowed reach retargeted while its count
 * stands.
 */
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { googleGenerativeAIApi } from "@earendil-works/pi-ai/api/google-generative-ai.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { createModels } from "@earendil-works/pi-ai/models";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { extname } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readerProgram } from "../kit/answer-reads";
import {
  closure, type ImportRules, isolationProblems, relativeLoads, unwrapped, wrapper,
} from "../kit/imports";
import { KINDS, parse, platformConfigs, treeFiles, workerSources } from "../kit/sources";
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

/** A file's count of one kind of finding, and why each is allowed. */
interface Site {
  readonly file: string;
  readonly count: number;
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
  { file: "sandbox/e2b/transport.ts", count: 1, reason: "E2B's API" },
  // The runners: the sandbox's, and a computer's. A run is the owner's engine; these are ours.
  { file: "sandbox/runner/send.ts", count: 3,
    reason: "the runner's send to the egress host: undici's pool (`fetch`, `undici`) under the " +
            "loader's trust, whose CAs `node:tls` sets" },
  { file: "sandbox/runner/core/decide.ts", count: 2,
    reason: "the decide hook's calls to the owner's decide door, its tools and an act" },
  { file: "sandbox/runner/core/install.ts", count: 2,
    reason: "its parameter `fetch`, declared and called: the fetch it is handed, for a pinned " +
            "CLI's package from its lock's registry" },
  { file: "sandbox/runner/door-probe.ts", count: 1,
    reason: "the probe's MCP `initialize` through the loopback forwarder" },
  { file: "sandbox/runner/core/forwarder.ts", count: 1,
    reason: "`node:http`: the loopback forwarder's server, a run's calls on to its doors" },
  { file: "sandbox/runner/probes.ts", count: 1,
    reason: "`node:http`: a probe's local server, the CLI's model upstream for the probe" },
  { file: "sandbox/runner/egress-probe.ts", count: 3,
    reason: "the egress probe's dials (`node:dgram`, `node:net`, `node:tls`): the pinned " +
            "resolver, the stage door, and the names E2B must refuse" },
  { file: "sandbox/runner/runner.ts", count: 1,
    reason: "`node:net`: the job channel's local socket, and the forwarder's port on loopback" },
  { file: "desktop/runner/main.ts", count: 1,
    reason: "Electron's `net`: `net.fetch`, each call to the doors by Chromium's network" },
  { file: "desktop/runner/link.ts", count: 1,
    reason: "the device's link to its owner's object, a WebSocket to the doors" },
  { file: "desktop/runner/run.ts", count: 2,
    reason: "the decide door's tools and a check at a run's start" },
  { file: "desktop/runner/confine.ts", count: 1,
    reason: "`node:net`: a Unix socket in a temporary folder, the confinement's self-check" },
  { file: "desktop/runner/helped.ts", count: 1,
    reason: "`node:net`: the pipe to the helper, file descriptor 3" },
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

/** The runners' folders, from the repository root: the sandbox's and a computer's. */
const RUNNERS: readonly string[] = Object.freeze(["platform/sandbox/runner",
                                                  "platform/desktop/runner"]);

/** Our code that runs, by path from `platform/`: every Worker's bundle and the runners'. */
let SOURCES: ReadonlyMap<string, string> | null = null;
function sources(): ReadonlyMap<string, string> {
  if (SOURCES === null) {
    const runners = [...treeFiles([...RUNNERS])]
      .filter(([path]) => extname(path) in KINDS
                          && !/(?:^|\/)test\/|\.test\.[cm]?[jt]sx?$/.test(path))
      .map(([path, text]) => [path.slice("platform/".length), text] as const);
    SOURCES = new Map([...bundles(), ...runners]);
  }
  return SOURCES;
}

/**
 * Whether a module `path` reaches by relative imports in `all`, itself among them, names one
 * of `CALLS`' packages: only there can the compiler resolve a member to that package's own.
 */
function reachesCalls(path: string, all: ReadonlyMap<string, string>): boolean {
  const seen = new Set<string>();
  const queue = [path];
  while (queue.length > 0) {
    const at = queue.pop()!;
    const text = all.get(at);
    if (seen.has(at) || text === undefined) {
      continue;
    }
    seen.add(at);
    if ([...CALLS.keys()].some((name) => text.includes(name))) {
      return true;
    }
    queue.push(...relativeLoads(at, text, (each) => all.has(each)));
  }
  return false;
}

/** One finding: where, and what (a name taken, a member called). */
interface Hit {
  readonly file: string;
  readonly line: number;
  readonly what: string;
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

/** The node naming a member `NAMES` holds, read from an object, or null. */
function memberRead(node: ts.Node): ts.Node | null {
  if (ts.isPropertyAccessExpression(node) && NAMES.has(node.name.text)) {
    return node.name;
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && NAMES.has(node.argumentExpression.text)) {
    return node.argumentExpression;
  }
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name;
    if ((ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && NAMES.has(key.text)) {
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

/**
 * Each model call in `files`: a member `CALLS` names that the compiler resolves to its
 * package's own declaration, one of such a name read on a receiver it cannot resolve
 * (`UNRESOLVED`), and each spelling of MCP's sampling request. Only the files that read a
 * member of such a name and reach a `CALLS` package are compiled, `overlay` (paths from
 * `platform/`) read as given.
 */
function modelCalls(files: ReadonlyMap<string, string>,
                    overlay: Readonly<Record<string, string>> = {}): Call[] {
  const calls: Call[] = [];
  const candidates: string[] = [];
  const all = new Map([...sources(), ...files]);
  for (const [path, text] of files) {
    const file = parsed(path, text);
    let read = false;
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) && node.text === SAMPLING) {
        calls.push({ file: path, line: lineOf(file, node), what: SAMPLING, pkg: "sampling",
                     handsFetch: false });
      }
      read ||= memberRead(node) !== null;
      ts.forEachChild(node, visit);
    };
    visit(file);
    if (read && reachesCalls(path, all)) {
      candidates.push(path);
    }
  }
  if (candidates.length === 0) {
    return calls;
  }
  const program = readerProgram(candidates, {}, overlay);
  const checker = program.getTypeChecker();
  for (const path of candidates) {
    const file = program.getSourceFiles().find((each) =>
      each.fileName.split("\\").join("/").endsWith(`/platform/${path}`));
    if (file === undefined) {
      throw new Error(`${path} is not in the program it was compiled in`);
    }
    const visit = (node: ts.Node): void => {
      const read = memberRead(node);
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
        } else if (any(checker.getTypeAtLocation(receiver))
                   || (symbol === undefined && any(checker.getTypeAtLocation(node)))) {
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

/** What `isolationProblems` says of a reach of the network, after what it found. */
const REACH = "reaches the network";
const NETWORK_RULES: ImportRules = Object.freeze({
  worker: "", called: "our code",
  banned: Object.freeze([
    { pattern: /^(?:fetch|WebSocket)$/, global: true, says: `%s: ${REACH}` },
    // Matched by the `node:` spelling, which the kit holds an import's bare one to.
    { pattern: /^(?:cloudflare:sockets|undici|node:(?:dgram|http|http2|https|net|tls))$/,
      says: `%s: ${REACH}` },
  ]) });

/** Electron's network, by the names a file takes of it (`*` for every name). */
const ELECTRON_NET: readonly string[] = Object.freeze(["net", "session", "*"]);

/**
 * Each reach of the network in `files`: the runtime's `fetch` or `WebSocket` (an alias of the
 * global object, which hides one, among them), a module that opens a connection, and a name
 * taken of Electron's network.
 */
function reaches(files: ReadonlyMap<string, string>): Hit[] {
  const found = [...files].flatMap(([path, text]) => isolationProblems(NETWORK_RULES, path, text)
    .filter((problem) => problem.endsWith(`: ${REACH}`))
    .map((problem) => {
      const [line = "", ...what] = problem.slice(path.length + 1, -`: ${REACH}`.length)
        .split(": ");
      return { file: path, line: Number(line),
               what: what.join(": ").replace(/, which hides .*$/, "") };
    }));
  return [...found, ...taken(files, "electron").filter((hit) => ELECTRON_NET.includes(hit.what))
    .map((hit) => ({ ...hit, what: `electron's ${hit.what}` }))];
}

const where = (hits: readonly Hit[]): string[] =>
  hits.map((hit) => `${hit.file}:${hit.line}: ${hit.what}`);

/**
 * Every way `hits` and `allowed` disagree: a file's finding no entry allows, with its lines,
 * and an entry that no longer holds. `table` names the list, `kind` the finding.
 */
function siteProblems(hits: readonly Hit[], allowed: readonly Site[], table: string,
                      kind: string): string[] {
  const byFile = Map.groupBy(hits, (hit) => hit.file);
  const problems: string[] = [];
  for (const [file, found] of byFile) {
    const entry = allowed.find((each) => each.file === file);
    if (entry?.count !== found.length) {
      problems.push(`${file}: ${found.length} ${kind}, ${table} allows ${entry?.count ?? 0} ` +
                    "(name each with its reason, or remove it)", ...where(found));
    }
  }
  return [...problems, ...allowed.filter((each) => !byFile.has(each.file))
    .map((each) => `${table} allows ${each.count} ${kind} in ${each.file}, which no longer ` +
                   "holds: delete or correct the entry")];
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
function problems(files: ReadonlyMap<string, string>,
                  overlay: Readonly<Record<string, string>> = {}): string[] {
  const calls = modelCalls(files, overlay);
  const resolved = calls.filter((call) => call.pkg !== UNRESOLVED);
  return [
    ...importProblems(taken(files, PI_AI), PI_IMPORTS),
    ...siteProblems(resolved, CALL_SITES, "CALL_SITES", "model calls"),
    ...where(resolved.filter((call) => call.pkg === PI_AI && !call.handsFetch))
      .map((line) => `${line}, called without a fetch of ours: it would reach the network`),
    ...where(calls.filter((call) => call.pkg === UNRESOLVED))
      .map((line) => `${line}, a model call's name read on a receiver the compiler cannot ` +
                     "resolve: type the receiver"),
    ...siteProblems(reaches(files), NETWORK_SITES, "NETWORK_SITES", "reaches of the network"),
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
  it("finds a model call, a pi-ai value and a network reach only where a table allows", () => {
    expect(problems(sources())).toEqual([]);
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

  it("reads every Worker's bundle and both runners, a module outside a src/ among them, and " +
     "no test nor a file imported as data", () => {
    const files = [...sources().keys()];
    for (const each of ["owner/src/", "gateway/src/", "doors/src/", "codemode/src/",
                        "files/src/", "sandbox/src/", "sandbox/e2b/", "sandbox/runner/core/",
                        "desktop/runner/"]) {
      expect(files.some((file) => file.startsWith(each)), each).toBe(true);
    }
    expect(files.filter((file) => /\.test\.|\/test\//.test(file))).toEqual([]);
    const data = workerFolders().flatMap(dataFiles);
    expect(data.length).toBeGreaterThan(0);
    expect(files.filter((file) => data.some((pattern) => pattern.test(file)))).toEqual([]);
    const glob = globPattern("**/out/a*.js");
    expect(["w/out/a.js", "w/out/ab.js", "out/a.js", "w/out/b.js", "w/out/x/a.js", "w/out/a.jsx"]
      .map((path) => glob.test(path))).toEqual([true, true, true, false, false, false]);
  });

  it("binds Workers AI in no Worker's config, at top level or in an environment", () => {
    const binding = [...platformConfigs()].flatMap(([worker, config]) =>
      [["", config], ...Object.entries((config as { env?: Record<string, object> }).env ?? {})]
        .filter(([, scope]) => Object.hasOwn(scope as object, "ai"))
        .map(([env]) => `${worker}${env === "" ? "" : ` env ${String(env)}`}`));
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
    const calls = modelCalls(new Map(Object.entries(overlay)), overlay);
    expect(calls.map((call) => `${call.file}:${call.line}: ${call.what} ${call.handsFetch}`))
      .toEqual([
        "doors/src/probe-sampling.ts:4: sampling/createMessage false",
        "gateway/src/probe-calls.ts:8: completeSimple false",
        "gateway/src/probe-calls.ts:9: streamSimple false",
        "gateway/src/probe-calls.ts:10: classify false",
        "gateway/src/probe-calls.ts:10: stream false",
        "gateway/src/probe-calls.ts:11: streamSimple true",
        "gateway/src/probe-calls.ts:12: complete false",
        "gateway/src/probe-calls.ts:12: stream false",
        "gateway/src/probe-calls.ts:13: classify false",
        "doors/src/probe-sampling.ts:3: createMessage false",
      ]);
    expect(calls.map((call) => call.pkg)).toEqual([
      "sampling", PI_AI, PI_AI, PI_AI, PI_AI, PI_AI, UNRESOLVED, UNRESOLVED, UNRESOLVED,
      "@modelcontextprotocol/"]);
  });

  it("finds each reach of the network: the runtime's fetch or WebSocket, an alias of the " +
     "global object, a module that connects and Electron's net; no member's own nor a type",
     () => {
    const files = new Map([
      ["owner/src/a.ts", [
        "await fetch('https://a.example');",
        "const send = globalThis.fetch; const g = globalThis;",
        "await this.files.fetch([]); const handler = { fetch: () => null };",
        "export class W { async fetch() { return null; } }",
        "new WebSocket('wss://a.example'); let t: WebSocket; type F = typeof fetch;",
        "import { connect } from 'cloudflare:sockets'; import { request } from 'https';",
        "import { net as n, app } from 'electron'; import { fetch as f } from 'undici';",
        "class S extends WebSocket implements Base<WebSocket> {}",
      ].join("\n")],
    ]);
    expect(where(reaches(files))).toEqual([
      "owner/src/a.ts:1: fetch", "owner/src/a.ts:2: fetch",
      "owner/src/a.ts:2: globalThis, an alias of the global object",
      "owner/src/a.ts:5: WebSocket", "owner/src/a.ts:6: cloudflare:sockets",
      "owner/src/a.ts:6: node:https", "owner/src/a.ts:7: fetch", "owner/src/a.ts:7: undici",
      "owner/src/a.ts:8: WebSocket", "owner/src/a.ts:7: electron's net"]);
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
